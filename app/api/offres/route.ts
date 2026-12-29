// Offres de stage, d'alternance et d'emploi venues des services publics (page publique /emploi et espace membre).
// France Travail (offres d'emploi v2) et La bonne alternance : les clés sont dans Vercel, jamais dans le code.
// Sans clé, la route répond « indisponible » et l'espace propose les liens directs.
import { NextResponse, type NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export type OffreExterne = { id: string; source: 'France Travail' | 'La bonne alternance'; titre: string; structure: string | null; lieu: string | null; contrat: string | null; date: string | null; lien: string | null; candidature_spontanee?: boolean };

let jetonFT: { valeur: string; expire: number } | null = null;
/** « sans_acces » tant que France Travail n'a pas ouvert l'API à notre application (jeton refusé). */
let etatFT: 'ok' | 'sans_acces' | 'panne' = 'ok';

/** « Infirmier / Infirmière (IDE) » → « infirmier » : France Travail attend des mots simples séparés par des virgules. */
function motsSimples(t?: string | null) {
  const base = (t ?? '').split('/')[0].replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim();
  return base.split(/\s+/).filter((m) => m.length > 2).slice(0, 3).join(',');
}

async function tokenFranceTravail(): Promise<string | null> {
  const id = process.env.FT_CLIENT_ID, secret = process.env.FT_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (jetonFT && jetonFT.expire > Date.now() + 30_000) return jetonFT.valeur;
  const r = await fetch('https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'api_offresdemploiv2 o2dsoffre' }),
    cache: 'no-store',
  });
  if (!r.ok) { etatFT = r.status >= 500 ? 'panne' : 'sans_acces'; return null; }
  const j = await r.json();
  jetonFT = { valeur: j.access_token, expire: Date.now() + (Number(j.expires_in) || 1200) * 1000 };
  return jetonFT.valeur;
}

async function franceTravail(p: URLSearchParams): Promise<OffreExterne[] | null> {
  const jeton = await tokenFranceTravail();
  if (!jeton) return null;
  const q = new URLSearchParams({ range: '0-19', sort: '1' });
  const romes = (p.get('romes') ?? '').split(',').filter((c) => /^[A-N]\d{4}$/.test(c)).slice(0, 5);
  if (romes.length) q.set('codeROME', romes.join(','));
  else { const mots = motsSimples(p.get('mots')); if (mots) q.set('motsCles', mots); }
  if (p.get('type') === 'stage' || p.get('type') === 'stage_observation') q.set('motsCles', [q.get('motsCles'), 'stage'].filter(Boolean).join(','));
  const dept = p.get('dept');
  if (dept && dept !== '99' && /^(\d{2}|2A|2B|97\d)$/.test(dept)) q.set('departement', dept); // 99 : hors de France
  if (p.get('type') === 'alternance') q.set('natureContrat', 'E2,FS');
  if (p.get('type') === 'job') q.set('tempsPlein', 'false');
  const r = await fetch(`https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?${q}`, { headers: { Authorization: `Bearer ${jeton}`, Accept: 'application/json' }, cache: 'no-store' });
  if (r.status === 204) { etatFT = 'ok'; return []; }
  if (!r.ok && r.status !== 206) { etatFT = r.status === 401 || r.status === 403 ? 'sans_acces' : 'panne'; return null; }
  etatFT = 'ok';
  const j = await r.json();
  return ((j.resultats ?? []) as any[]).map((o) => ({
    id: `ft-${o.id}`, source: 'France Travail', titre: o.intitule, structure: o.entreprise?.nom ?? null, lieu: o.lieuTravail?.libelle ?? null,
    contrat: [o.typeContratLibelle, o.dureeTravailLibelleConverti].filter(Boolean).join(' · ') || null, date: o.dateCreation ?? null,
    lien: o.origineOffre?.urlOrigine ?? `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`,
  }));
}

async function bonneAlternance(p: URLSearchParams): Promise<OffreExterne[] | null> {
  const cle = process.env.LBA_API_KEY;
  if (!cle) return null;
  const lat = Number(p.get('lat')), lon = Number(p.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat) return [];
  const q = new URLSearchParams({ latitude: String(lat), longitude: String(lon), radius: '30' });
  const romes = (p.get('romes') ?? '').split(',').filter((c) => /^[A-N]\d{4}$/.test(c)).slice(0, 10);
  if (romes.length) q.set('romes', romes.join(','));
  const r = await fetch(`https://api.apprentissage.beta.gouv.fr/api/job/v1/search?${q}`, { headers: { Authorization: `Bearer ${cle}`, Accept: 'application/json' }, cache: 'no-store' });
  if (!r.ok) return null;
  const j = await r.json();
  const mots = romes.length ? [] : motsSimples(p.get('mots')).toLowerCase().split(',').filter(Boolean);
  const garde = (t: string) => !mots.length || mots.some((m) => t.toLowerCase().includes(m));
  const offres: OffreExterne[] = ((j.jobs ?? []) as any[]).filter((o) => garde(`${o.offer?.title ?? ''} ${o.offer?.description ?? ''}`)).slice(0, 20).map((o) => ({
    id: `lba-${o.identifier?.id}`, source: 'La bonne alternance', titre: o.offer?.title ?? 'Offre en alternance', structure: o.workplace?.name ?? o.workplace?.brand ?? null,
    lieu: o.workplace?.location?.address ?? null, contrat: (o.contract?.type ?? []).join(', ') || 'Alternance', date: o.offer?.publication?.creation ?? null, lien: o.apply?.url ?? null,
  }));
  const spontanees: OffreExterne[] = ((j.recruiters ?? []) as any[]).slice(0, 8).map((o) => ({
    id: `lbar-${o.identifier?.id ?? o.workplace?.siret}`, source: 'La bonne alternance', titre: `Candidature spontanée : ${o.workplace?.name ?? o.workplace?.brand ?? 'entreprise'}`,
    structure: o.workplace?.name ?? null, lieu: o.workplace?.location?.address ?? null, contrat: 'Entreprise qui recrute des alternants', date: null, lien: o.apply?.url ?? null, candidature_spontanee: true,
  }));
  return [...offres, ...spontanees];
}

export async function GET(req: NextRequest) {
  // Page publique /emploi : pas de compte exigé (condition de France Travail). Les réponses sont mises en cache
  // 15 minutes par recherche, pour ménager les services publics.
  const p = req.nextUrl.searchParams;
  const type = p.get('type') ?? '';
  const [ft, lba] = await Promise.all([
    franceTravail(p).catch(() => null),
    type === 'alternance' || type === 'emploi' ? bonneAlternance(p).catch(() => null) : Promise.resolve([] as OffreExterne[]),
  ]);
  // Une même offre peut venir deux fois (deux partenaires) : on ne la montre qu'une fois
  const vues = new Set<string>();
  const offres = [...(lba ?? []), ...(ft ?? [])].filter((o) => {
    const k = `${o.titre}|${o.structure ?? ''}|${o.lieu ?? ''}`.toLowerCase();
    if (vues.has(k)) return false; vues.add(k); return true;
  });
  const enPanne = ft === null && !!process.env.FT_CLIENT_ID && etatFT === 'panne';
  return NextResponse.json({
    offres, sources: { franceTravail: ft !== null, bonneAlternance: lba !== null }, enPanne,
  }, { headers: { 'Cache-Control': offres.length ? 'public, s-maxage=900, max-age=300' : 'no-store' } });
}
