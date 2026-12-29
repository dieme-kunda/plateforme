// Services publics interrogés par la route /api/referentiels (jamais depuis le téléphone) :
//  - communes : API Découpage administratif (geo.api.gouv.fr, DINUM / Etalab), données INSEE et La Poste, Licence Ouverte ;
//  - adresses : Géoplateforme IGN, géocodage de la Base Adresse Nationale (data.geopf.fr/geocodage), Licence Ouverte ;
//  - écoles, collèges, lycées : Annuaire de l'Éducation nationale (data.education.gouv.fr, fr-en-annuaire-education), Licence Ouverte 2.0 ;
//  - enseignement supérieur et formations : Cartographie des formations Parcoursup (data.enseignementsup-recherche.gouv.fr,
//    fr-esr-cartographie_formations_parcoursup, mise à jour quotidienne), Licence Ouverte 2.0 ;
//  - entreprises et organismes (employeur, structure) : API Recherche d'entreprises (recherche-entreprises.api.gouv.fr, DINUM,
//    Sirene INSEE et RNE INPI), Licence Ouverte 2.0 : nom et commune seulement, jamais les dirigeants.
// Seul le texte tapé part (avec un département quand il sert à classer) : ni nom, ni compte, ni adresse IP de la personne.
// Les fonctions « url… » et « lire… » sont pures (testées avec des réponses enregistrées).
// @ts-ignore — extension .ts demandée par Node pour les tests (node --test) ; Next la résout aussi
import { couper, motsRecherche, noter, sansAccent, type Suggestion } from './texte.ts';

const echapper = (s: string) => s.replace(/["\\]/g, ' ').trim();

/* ------------------------------------------------------------------ Communes (France) */
export function urlCommunes(q: string): string {
  const t = q.trim();
  const cp = /^\d{5}$/.test(t);
  const p = new URLSearchParams(cp ? { codePostal: t } : { nom: t, boost: 'population' });
  p.set('fields', 'nom,code,codesPostaux,codeDepartement,departement,population');
  p.set('limit', cp ? '10' : '7');
  return `https://geo.api.gouv.fr/communes?${p}`;
}
export function lireCommunes(json: unknown, q: string): Suggestion[] {
  const cp = /^\d{5}$/.test(q.trim()) ? q.trim() : '';
  return (Array.isArray(json) ? json : []).filter((c: any) => c && typeof c.nom === 'string').map((c: any) => {
    const code = cp || (Array.isArray(c.codesPostaux) ? String(c.codesPostaux[0] ?? '') : '');
    return {
      cle: `c-${c.code}-${code}`, titre: c.nom, valeur: c.nom,
      detail: [code, c.departement?.nom ?? c.codeDepartement].filter(Boolean).join(' · '),
      donnees: { departement: String(c.codeDepartement ?? ''), code_postal: code, insee: String(c.code ?? ''), pays: 'France' },
    };
  });
}

/* ------------------------------------------------------------------ Adresses (Base Adresse Nationale) */
export function urlAdresses(q: string): string {
  const p = new URLSearchParams({ q: q.trim(), autocomplete: '1', limit: '6', index: 'address' });
  return `https://data.geopf.fr/geocodage/search?${p}`;
}
export function lireAdresses(json: any): Suggestion[] {
  return ((json?.features ?? []) as any[]).filter((f) => f?.properties?.label).map((f) => {
    const p = f.properties;
    const dep = String(p.context ?? '').split(',')[0]?.trim() ?? '';
    const rue = p.type === 'municipality' ? '' : String(p.name ?? '');
    return {
      cle: `a-${p.id ?? p.label}`, titre: rue || p.label, valeur: p.label,
      detail: [p.postcode, p.city].filter(Boolean).join(' '),
      donnees: {
        rue, code_postal: String(p.postcode ?? ''), ville: String(p.city ?? ''), insee: String(p.citycode ?? ''), departement: dep,
        lat: String(f.geometry?.coordinates?.[1] ?? ''), lon: String(f.geometry?.coordinates?.[0] ?? ''), type: String(p.type ?? ''),
      },
    };
  });
}

/* ------------------------------------------------------------------ Écoles, collèges, lycées */
const ODS_EDUC = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/records';
/** Préfixe de code postal d'un département : 62 → 62, 2A/2B → 20, 971 → 971. */
export const prefixeCP = (dep?: string | null) => (!dep || dep === '99' ? '' : /^2[AB]$/i.test(dep) ? '20' : /^(\d{2}|97\d)$/.test(dep) ? dep : '');
/** Chaque mot doit se trouver dans le nom, le type (« collège ») ou la commune (« Lens ») : « collège Lens » trouve
 *  tous les collèges de Lens, même si « Lens » n'est pas dans leur nom. `dep` : ne garder que ce département. */
export function urlEcoles(q: string, dep?: string | null): string | null {
  const mots = motsRecherche(q).filter((m) => m.length > 1).slice(0, 5);
  if (!mots.length) return null;
  const conds = mots.map((m) => `search(nom_etablissement, type_etablissement, nom_commune, "${echapper(m)}")`);
  const cp = prefixeCP(dep);
  if (cp) conds.push(`startswith(code_postal, "${cp}")`);
  const p = new URLSearchParams({
    select: 'identifiant_de_l_etablissement,nom_etablissement,type_etablissement,nom_commune,code_postal',
    where: conds.join(' and '), limit: '20',
  });
  return `${ODS_EDUC}?${p}`;
}
export function lireEcoles(json: any, q: string): Suggestion[] {
  const mots = motsRecherche(q);
  return ((json?.results ?? []) as any[]).filter((e) => e?.nom_etablissement).map((e) => {
    const nom = String(e.nom_etablissement), ville = String(e.nom_commune ?? '');
    // classement : mots trouvés dans le nom d'abord, puis commune exacte (« lens » ≠ « lens-lestang »)
    const n = Math.max(noter(`${nom} ${e.type_etablissement ?? ''} ${ville}`, mots), 0) + (mots.some((m) => sansAccent(ville) === m) ? 15 : 0);
    return {
      note: n,
      s: {
        cle: `e-${e.identifiant_de_l_etablissement ?? `${nom}-${e.code_postal}`}`, titre: nom,
        valeur: couper(ville && !sansAccent(nom).includes(sansAccent(ville)) ? `${nom}, ${ville}` : nom, 120),
        detail: [e.type_etablissement, [e.code_postal, ville].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
        donnees: { ville, code_postal: String(e.code_postal ?? ''), uai: String(e.identifiant_de_l_etablissement ?? ''), niveau: 'scolaire' },
      } as Suggestion,
    };
  }).sort((a, b) => b.note - a.note).map((x) => x.s);
}

/* ------------------------------------------------------------------ Supérieur et formations (Parcoursup) */
const ODS_PSUP = 'https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-cartographie_formations_parcoursup/records';
/** Sessions gardées : l'année en cours et la précédente (la nouvelle session se remplit jusqu'à la mi-janvier). */
export function sessionsParcoursup(d = new Date()): string[] {
  const a = d.getMonth() >= 1 ? d.getFullYear() : d.getFullYear() - 1;
  return [String(a), String(a - 1)];
}
const condSessions = (d?: Date) => `(${sessionsParcoursup(d).map((a) => `annee="${a}"`).join(' or ')})`;

export function urlSuperieur(q: string, d?: Date): string | null {
  const mots = motsRecherche(q).filter((m) => m.length > 1).slice(0, 5);
  if (!mots.length) return null;
  const conds = [condSessions(d), ...mots.map((m) => `search(etab_nom, commune, "${echapper(m)}")`)];
  const p = new URLSearchParams({ select: 'etab_uai,etab_nom,commune,departement', where: conds.join(' and '), limit: '40' });
  return `${ODS_PSUP}?${p}`;
}
export function lireSuperieur(json: any): Suggestion[] {
  const vus = new Set<string>(), out: Suggestion[] = [];
  for (const e of (json?.results ?? []) as any[]) {
    const nom = String(e?.etab_nom ?? '').trim();
    if (!nom) continue;
    const k = e.etab_uai || `${nom}|${e.commune}`;
    if (vus.has(k)) continue;
    vus.add(k);
    const ville = String(e.commune ?? '');
    out.push({
      cle: `s-${k}`, titre: nom, valeur: couper(ville && !sansAccent(nom).includes(sansAccent(ville)) ? `${nom}, ${ville}` : nom, 120),
      detail: ['Études supérieures', [ville, e.departement ? `(${e.departement})` : ''].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
      donnees: { ville, uai: String(e.etab_uai ?? ''), niveau: 'superieur' },
    });
  }
  return out;
}

export function urlFormations(q: string, d?: Date): string | null {
  const mots = motsRecherche(q).filter((m) => m.length > 1).slice(0, 5);
  if (!mots.length) return null;
  const conds = [condSessions(d), ...mots.map((m) => `search(nm, fl, tf, "${echapper(m)}")`)];
  const p = new URLSearchParams({ select: 'nm,fl,tf', where: conds.join(' and '), limit: '60' });
  return `${ODS_PSUP}?${p}`;
}
const premier = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '').trim();
export function lireFormations(json: any, q: string): Suggestion[] {
  const mots = motsRecherche(q);
  const vus = new Map<string, { s: Suggestion; note: number; nb: number }>();
  for (const r of (json?.results ?? []) as any[]) {
    const nom = premier(r?.fl) || premier(r?.nm);
    if (!nom) continue;
    const k = sansAccent(nom);
    const deja = vus.get(k);
    if (deja) { deja.nb++; continue; }
    const type = premier(r?.tf);
    vus.set(k, { nb: 1, note: Math.max(noter(nom, mots), 0), s: {
      cle: `p-${k}`, titre: nom, detail: [type, 'Parcoursup'].filter(Boolean).join(' · '), valeur: couper(nom, 120), donnees: { niveau: type, source: 'parcoursup' },
    } });
  }
  return [...vus.values()].sort((a, b) => b.note - a.note || b.nb - a.nb).map((x) => x.s);
}

/* ------------------------------------------------------------------ Entreprises et organismes (API Recherche d'entreprises) */
// recherche-entreprises.api.gouv.fr (DINUM, données INSEE Sirene et INPI RNE), publique, sans clé, Licence Ouverte 2.0.
// On ne demande que le siège et les établissements qui correspondent (jamais `dirigeants`) ; on ne garde que le NOM et la COMMUNE.
// Écartés : les entreprises fermées, les entrepreneurs individuels (nature juridique 1xxx : leur nom est celui d'une personne)
// et les unités non diffusibles (statut_diffusion ≠ « O »).
const API_ENTREPRISES = 'https://recherche-entreprises.api.gouv.fr/search';
export function urlEntreprises(q: string): string | null {
  const t = q.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (t.length < 3) return null;
  const p = new URLSearchParams({ q: t, per_page: '10', page: '1', minimal: 'true', include: 'siege,matching_etablissements', etat_administratif: 'A' });
  return `${API_ENTREPRISES}?${p}`;
}
const titreCommune = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
  .replace(/\b(Sur|Sous|Les|La|Le|De|Des|Du|En|Et|Aux)\b/g, (m, _x, i: number) => (i === 0 ? m : m.toLowerCase()));
export function lireEntreprises(json: any): Suggestion[] {
  const vus = new Set<string>(), out: Suggestion[] = [];
  for (const e of (json?.results ?? []) as any[]) {
    const nom = String(e?.nom_complet ?? e?.nom_raison_sociale ?? '').replace(/\s+/g, ' ').trim();
    if (!nom || /non[- ]diffusible/i.test(nom)) continue;
    if (String(e?.nature_juridique ?? '').startsWith('1')) continue;              // entrepreneur individuel : nom d'une personne
    if (e?.statut_diffusion && e.statut_diffusion !== 'O') continue;
    if (e?.etat_administratif && e.etat_administratif !== 'A') continue;
    // commune : un établissement ouvert qui correspond à la recherche (« carrefour montreuil »), sinon le siège
    const etab = ((e?.matching_etablissements ?? []) as any[]).find((m) => m?.etat_administratif === 'A' && m?.libelle_commune);
    const brut = String(etab?.libelle_commune ?? e?.siege?.libelle_commune ?? '').trim();
    const commune = brut ? titreCommune(brut) : '';
    const k = `${sansAccent(nom)}|${sansAccent(commune)}`;
    if (vus.has(k)) continue;
    vus.add(k);
    out.push({
      cle: `n-${e?.siren ?? k}-${sansAccent(commune)}`, titre: nom, valeur: couper(nom, 120),
      detail: [commune, 'Entreprise ou organisme'].filter(Boolean).join(' · '),
      donnees: { ville: commune, source: 'entreprises' },
    });
  }
  return out.slice(0, 8);
}

/* ------------------------------------------------------------------ Appel avec délai */
export async function lireJson(url: string, ms = 3500): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json', 'User-Agent': 'DiemeKunda-referentiels/1.0' }, cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
