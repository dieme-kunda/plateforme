// Suggestions pendant la saisie (comme un GPS) : villes, adresses, écoles et établissements, formations, métiers.
// GET  /api/referentiels?t=commune|etablissement|formation|metier&q=…[&dep=62][&niveau=BTS]   (données publiques, cache partagé)
// POST /api/referentiels  { "t": "adresse", "q": "12 rue…" }  : une adresse tapée ne passe jamais dans une URL (ni journaux, ni cache)
// - Seul le texte tapé est transmis aux services publics, depuis ce serveur : jamais le nom, le compte ni l'adresse IP de la personne.
// - Rien n'est enregistré ni journalisé. Les adresses ne vont dans aucun cache partagé ni dans la mémoire du serveur.
// - Débit : 120 recherches par 10 secondes et par adresse réseau (un lieu partagé, comme le forum, reste servi) (au-delà : liste vide, le champ reste libre) ; mémoire de 10 minutes
//   pour ne pas solliciter deux fois les services publics avec la même recherche.
// - Une source muette ne bloque jamais : la réponse est { items: [] } et le champ reste un champ texte ordinaire.
import { NextResponse, type NextRequest } from 'next/server';
import donneesMetiers from '@/lib/referentiels/donnees/metiers.json';
import { creerChercheurMetiers, type RefMetiers } from '@/lib/referentiels/metiers';
import { chercherFormationsLocales, type Niveau, FORMATIONS } from '@/lib/referentiels/formations';
import { chercherLieuxAfrique } from '@/lib/referentiels/senegal';
import {
  lireAdresses, lireCommunes, lireEcoles, lireFormations, lireJson, lireSuperieur, urlAdresses, urlCommunes, urlEcoles, urlFormations, urlSuperieur,
} from '@/lib/referentiels/distants';
import { sansAccent, type Suggestion } from '@/lib/referentiels/texte';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TYPES = ['commune', 'adresse', 'etablissement', 'formation', 'metier'] as const;
type Type = (typeof TYPES)[number];
const chercherMetiers = creerChercheurMetiers(donneesMetiers as unknown as RefMetiers);
const NIVEAUX = new Set(FORMATIONS.map(([, n]) => n));

/* ---------- mémoire courte (par instance) ---------- */
const memoire = new Map<string, { t: number; items: Suggestion[] }>();
const DUREE = 10 * 60_000;
function lireMemoire(k: string) {
  const m = memoire.get(k);
  if (!m) return null;
  if (Date.now() - m.t > DUREE) { memoire.delete(k); return null; }
  return m.items;
}
function garder(k: string, items: Suggestion[]) {
  if (memoire.size > 800) memoire.delete(memoire.keys().next().value as string);
  memoire.set(k, { t: Date.now(), items });
}

/* ---------- débit par appareil (au mieux : une instance serveur à la fois) ---------- */
const debits = new Map<string, number[]>();
function tropDeRecherches(req: NextRequest): boolean {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'inconnu';
  const maintenant = Date.now();
  const l = (debits.get(ip) ?? []).filter((t) => maintenant - t < 10_000);
  l.push(maintenant);
  debits.set(ip, l);
  if (debits.size > 5000) debits.delete(debits.keys().next().value as string);
  return l.length > 120;
}

const fusion = (...listes: Suggestion[][]) => {
  const vus = new Set<string>(), out: Suggestion[] = [];
  for (const l of listes) for (const s of l) {
    const k = sansAccent(s.valeur);
    if (vus.has(k)) continue;
    vus.add(k); out.push(s);
  }
  return out;
};
const sur = async <T,>(p: Promise<T>, defaut: T): Promise<T> => { try { return await p; } catch { return defaut; } };

const MOTS_SUP = /\b(universite|univ|iut|fac|faculte|institut|insa|inspe|ifsi|sciences po|iep|ecole superieure|ens|cpge|prepa|bts|but)\b/;

async function chercher(t: Type, q: string, dep: string, niveau: Niveau | null): Promise<Suggestion[]> {
  switch (t) {
    case 'metier': return chercherMetiers(q, 8);
    case 'commune': {
      const [fr, af] = await Promise.all([
        q.length >= 2 ? sur(lireJson(urlCommunes(q)).then((j) => lireCommunes(j, q)), []) : Promise.resolve([]),
        Promise.resolve(chercherLieuxAfrique(q, 3)),
      ]);
      // une ville africaine exactement tapée (« Ziguinchor ») passe devant ; sinon la France d'abord
      const exactAf = af.filter((s) => sansAccent(s.titre) === sansAccent(q));
      return fusion(exactAf, fr.slice(0, 6), af).slice(0, 8);
    }
    case 'adresse': return q.length >= 3 ? lireAdresses(await lireJson(urlAdresses(q))).slice(0, 6) : [];
    case 'etablissement': {
      const k = sansAccent(q);
      const uLocal = dep ? urlEcoles(q, dep) : null, uTout = urlEcoles(q), uSup = urlSuperieur(q);
      const [local, tout, sup] = await Promise.all([
        uLocal ? sur(lireJson(uLocal).then((j) => lireEcoles(j, q)), []) : Promise.resolve([]),
        uTout ? sur(lireJson(uTout).then((j) => lireEcoles(j, q)), []) : Promise.resolve([]),
        uSup ? sur(lireJson(uSup).then(lireSuperieur), []) : Promise.resolve([]),
      ]);
      const ecoles = fusion(local.slice(0, 4), tout);
      return (MOTS_SUP.test(k) ? fusion(sup.slice(0, 5), ecoles) : fusion(ecoles.slice(0, 6), sup)).slice(0, 8);
    }
    case 'formation': {
      const locales = chercherFormationsLocales(q, niveau, 6);
      const u = q.length >= 3 ? urlFormations(q) : null;
      const psup = u ? await sur(lireJson(u).then((j) => lireFormations(j, q)), []) : [];
      return fusion(locales.slice(0, 4), psup.slice(0, 4), locales.slice(4)).slice(0, 8);
    }
  }
}

async function repondre(req: NextRequest, p: { t?: unknown; q?: unknown; dep?: unknown; niveau?: unknown }, prive: boolean) {
  const t = String(p.t ?? '') as Type;
  // texte tapé : 2 à 100 caractères, sans caractères de contrôle
  const q = String(p.q ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const depBrut = String(p.dep ?? '').toUpperCase();
  const dep = /^(\d{2}|2A|2B|97\d)$/.test(depBrut) && depBrut !== '99' ? depBrut : '';
  const nivBrut = String(p.niveau ?? '');
  const niveau = NIVEAUX.has(nivBrut as Niveau) ? (nivBrut as Niveau) : null;
  const entetes = { 'Cache-Control': prive ? 'private, no-store' : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' };
  // l'adresse ne s'accepte qu'en POST (corps de requête), le reste qu'en GET
  if (!TYPES.includes(t) || (t === 'adresse') !== prive) return NextResponse.json({ items: [] }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  if (q.length < 2) return NextResponse.json({ items: [] }, { headers: entetes });
  if (tropDeRecherches(req)) return NextResponse.json({ items: [], limite: true }, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '10' } });

  const k = `${t}|${sansAccent(q)}|${dep}|${niveau ?? ''}`;
  // une adresse tapée n'est jamais gardée, même en mémoire courte
  let items = prive ? null : lireMemoire(k);
  if (!items) {
    try { items = await chercher(t, q, dep, niveau); } catch { items = []; }
    if (items.length && !prive) garder(k, items);
  }
  return NextResponse.json({ items }, { headers: items.length ? entetes : { 'Cache-Control': 'no-store' } });
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  return repondre(req, { t: p.get('t'), q: p.get('q'), dep: p.get('dep'), niveau: p.get('niveau') }, false);
}

export async function POST(req: NextRequest) {
  let corps: any = null;
  try { corps = JSON.parse((await req.text()).slice(0, 2000)); } catch { /* corps illisible */ }
  return repondre(req, corps && typeof corps === 'object' ? corps : {}, true);
}
