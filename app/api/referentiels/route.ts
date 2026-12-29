// Suggestions pendant la saisie (comme un GPS) : villes, adresses, écoles et établissements, formations, métiers, entreprises.
// GET  /api/referentiels?t=commune|metier&q=…   (villes et métiers : données publiques, cache partagé)
// POST /api/referentiels  { "t": "adresse"|"etablissement"|"formation"|"entreprise", "q": "…", "dep"?: "62", "niveau"?: "BTS" }
//      ce qui peut concerner un enfant, un domicile ou un employeur ne passe jamais dans une URL (ni journaux d'accès, ni cache partagé)
// - Seul le texte tapé est transmis aux services publics, depuis ce serveur : jamais le nom, le compte ni l'adresse IP de la personne.
// - Rien n'est enregistré ni journalisé. Les adresses ne vont dans aucun cache partagé ni dans la mémoire du serveur.
// - Débit : 30 recherches par 10 secondes et par appareil (adresse réseau + numéro d'appareil tiré par la page ; au-delà : liste vide, le champ reste
//   libre). Une personne qui tape en fait au plus 3 à 5 par seconde ; au forum, chaque téléphone a sa propre limite. Les réponses
//   déjà en mémoire (10 minutes) ne comptent pas. Contre les abus : pare-feu Vercel (outils/referentiels/REGLE-PARE-FEU-VERCEL.txt).
// - Une source muette ne bloque jamais : la réponse est { items: [] } et le champ reste un champ texte ordinaire.
import { NextResponse, type NextRequest } from 'next/server';
import donneesMetiers from '@/lib/referentiels/donnees/metiers.json';
import { creerChercheurMetiers, type RefMetiers } from '@/lib/referentiels/metiers';
import { chercherFormationsLocales, type Niveau, FORMATIONS } from '@/lib/referentiels/formations';
import { chercherLieuxAfrique } from '@/lib/referentiels/senegal';
import {
  lireAdresses, lireCommunes, lireEcoles, lireEntreprises, lireFormations, lireJson, lireSuperieur, urlAdresses, urlCommunes, urlEcoles, urlEntreprises, urlFormations, urlSuperieur,
} from '@/lib/referentiels/distants';
import { sansAccent, type Suggestion } from '@/lib/referentiels/texte';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TYPES = ['commune', 'adresse', 'etablissement', 'formation', 'metier', 'entreprise'] as const;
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
const LIMITE_10S = 30;
function tropDeRecherches(req: NextRequest): boolean {
  // sur Vercel, x-forwarded-for est réécrit par la plateforme. Pour distinguer les téléphones d'un même Wi-Fi : le numéro
  // d'appareil tiré au hasard par la page (X-Appareil, sans lien avec la personne), sinon le navigateur.
  const appareil = (req.headers.get('x-appareil') ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 16) || (req.headers.get('user-agent') ?? '').slice(0, 160);
  const ip = `${(req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'inconnu'}|${appareil}`;
  const maintenant = Date.now();
  const l = (debits.get(ip) ?? []).filter((t) => maintenant - t < 10_000);
  l.push(maintenant);
  debits.set(ip, l);
  if (debits.size > 5000) debits.delete(debits.keys().next().value as string);
  return l.length > LIMITE_10S;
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
    case 'entreprise': {
      // nom et commune seulement (jamais les dirigeants) ; entrepreneurs individuels écartés (nom d'une personne)
      const u = urlEntreprises(q);
      return u ? sur(lireJson(u).then(lireEntreprises), []) : [];
    }
  }
}

/** Types qui peuvent concerner un enfant, un domicile ou un employeur : seulement en POST (corps de requête), jamais dans
 *  une URL, donc jamais dans les journaux d'accès de l'hébergeur ni dans un cache partagé. */
const EN_POST = new Set<Type>(['adresse', 'etablissement', 'formation', 'entreprise']);
/** Une adresse tapée n'est gardée nulle part, même en mémoire courte (les écoles et formations, publiques, peuvent l'être). */
const JAMAIS_GARDE = new Set<Type>(['adresse']);

async function repondre(req: NextRequest, p: { t?: unknown; q?: unknown; dep?: unknown; niveau?: unknown }, enPost: boolean) {
  const t = String(p.t ?? '') as Type;
  // texte tapé : 2 à 100 caractères, sans caractères de contrôle
  const q = String(p.q ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const depBrut = String(p.dep ?? '').toUpperCase();
  const dep = /^(\d{2}|2A|2B|97\d)$/.test(depBrut) && depBrut !== '99' ? depBrut : '';
  const nivBrut = String(p.niveau ?? '');
  const niveau = NIVEAUX.has(nivBrut as Niveau) ? (nivBrut as Niveau) : null;
  const sansCache = { 'Cache-Control': 'no-store' };
  const entetes = enPost ? { 'Cache-Control': 'private, no-store' } : { 'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' };
  // un autre site ne peut pas se servir de cette route depuis le navigateur de ses visiteurs
  if (req.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ items: [] }, { status: 403, headers: sansCache });
  // adresse, établissement, formation, entreprise : POST seulement ; ville et métier : GET seulement
  if (!TYPES.includes(t) || EN_POST.has(t) !== enPost) return NextResponse.json({ items: [] }, { status: 400, headers: sansCache });
  if (q.length < 2) return NextResponse.json({ items: [] }, { headers: entetes });

  const k = `${t}|${sansAccent(q)}|${dep}|${niveau ?? ''}`;
  const garde = JAMAIS_GARDE.has(t) ? null : lireMemoire(k);
  // une réponse déjà en mémoire ne coûte rien aux services publics : elle ne compte pas dans la limite
  if (garde) return NextResponse.json({ items: garde }, { headers: entetes });
  if (tropDeRecherches(req)) return NextResponse.json({ items: [], limite: true }, { status: 429, headers: { ...sansCache, 'Retry-After': '10' } });

  let items: Suggestion[];
  try { items = await chercher(t, q, dep, niveau); } catch { items = []; }
  if (items.length && !JAMAIS_GARDE.has(t)) garder(k, items);
  return NextResponse.json({ items }, { headers: items.length ? entetes : sansCache });
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  return repondre(req, { t: p.get('t'), q: p.get('q'), dep: p.get('dep'), niveau: p.get('niveau') }, false);
}

/** Lit au plus `max` octets du corps, sans jamais charger plus en mémoire (null si trop long ou illisible). */
async function lireCorps(req: NextRequest, max = 2000): Promise<string | null> {
  const annonce = Number(req.headers.get('content-length') ?? '0');
  if (annonce > max) return null;
  const lecteur = req.body?.getReader();
  if (!lecteur) return '';
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await lecteur.cancel().catch(() => {}); return null; }
    morceaux.push(value);
  }
  const tout = new Uint8Array(total);
  let i = 0;
  for (const m of morceaux) { tout.set(m, i); i += m.byteLength; }
  return new TextDecoder().decode(tout);
}

export async function POST(req: NextRequest) {
  const texte = await lireCorps(req).catch(() => null);
  if (texte === null) return NextResponse.json({ items: [] }, { status: 413, headers: { 'Cache-Control': 'no-store' } });
  let corps: any = null;
  try { corps = JSON.parse(texte); } catch { /* corps illisible */ }
  return repondre(req, corps && typeof corps === 'object' ? corps : {}, true);
}
