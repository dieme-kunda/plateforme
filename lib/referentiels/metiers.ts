// Métiers (ROME 4.0, France Travail, Licence Ouverte) : ~14 300 appellations, des domaines larges et quelques mots
// de tous les jours. Recherche côté serveur (le fichier n'est jamais envoyé en entier au téléphone).
// Règle de rangement : un domaine large passe avant les métiers précis (« commerce » → « Commerce, vente… » avant
// « Responsable e-commerce ») ; seul un métier dont le nom est exactement le mot tapé passe devant (« boulanger »).
// Module pur (sans le fichier) : la route serveur lui passe lib/referentiels/donnees/metiers.json, les tests aussi.
// @ts-ignore — extension .ts demandée par Node pour les tests (node --test) ; Next la résout aussi
import { formes, jetons, motsRecherche, noter, sansAccent, valeurCourte, type Jeton, type Suggestion } from './texte.ts';

export type RefMetiers = { appellations: [string, string][]; domaines: [string, string[]][]; alias: [string, number][] };
type Entree = { libelle: string; rome: string; js: Jeton[]; exacts: Set<string>; alias?: string };

/** Forme comparée pour « exactement le mot tapé » : sans accent, apostrophes droites ou courbes confondues. */
const exact = (s: string) => sansAccent(s).replace(/[’`´]/g, "'").replace(/\s+/g, ' ');

/** Longueur maximale gardée dans une fiche (profils.metier : 80 caractères). */
export const MAX_METIER = 80;

function construire(ref: RefMetiers) {
  const metiers: Entree[] = ref.appellations.map(([libelle, rome]) => {
    const { masculin, feminin } = formes(libelle);
    return { libelle, rome, js: jetons(libelle), exacts: new Set([exact(masculin), exact(feminin), exact(libelle)]) };
  });
  for (const [mot, i] of ref.alias) {
    const cible = ref.appellations[i];
    if (!cible) continue;
    metiers.push({ libelle: cible[0], rome: cible[1], js: jetons(mot), exacts: new Set([exact(mot)]), alias: mot });
  }
  const domaines = ref.domaines.map(([libelle, romes]) => ({ libelle, romes, js: jetons(libelle) }));
  return { metiers, domaines };
}

/** Prépare l'index une fois (≈ 14 000 libellés) et renvoie la fonction de recherche. */
export function creerChercheurMetiers(ref: RefMetiers) {
  let index: ReturnType<typeof construire> | null = null;
  return function chercherMetiers(q: string, n = 8): Suggestion[] {
  const mots = motsRecherche(q);
  if (!mots.length || mots.join('').length < 2) return [];
  if (!index) index = construire(ref);
  const brut = exact(q);

  const doms = index.domaines
    .map((d) => ({ d, note: noter(d.libelle, mots, d.js) }))
    // un domaine n'est proposé que si chaque mot tapé ouvre un mot du domaine (pas « commerce » dans « e-commerce »)
    .filter((x) => x.note >= 10 * mots.length)
    .sort((a, b) => b.note - a.note).slice(0, 2)
    .map(({ d }) => ({ cle: `d-${d.libelle}`, titre: d.libelle, detail: 'Domaine', valeur: valeurCourte(d.libelle, MAX_METIER), donnees: { romes: d.romes.slice(0, 10).join(','), type: 'domaine' } }));

  const vus = new Set<string>();
  const notes = index.metiers
    .map((e) => ({ e, note: noter(e.alias ?? e.libelle, mots, e.js) + (e.exacts.has(brut) ? 60 : 0) - (e.alias ? 5 : 0) }))
    .filter((x) => x.note >= 0)
    .sort((a, b) => b.note - a.note || a.e.libelle.length - b.e.libelle.length);
  const mets: (Suggestion & { exact: boolean })[] = [];
  for (const { e } of notes) {
    if (vus.has(e.libelle)) continue;
    vus.add(e.libelle);
    mets.push({
      cle: `m-${e.rome}-${e.libelle}`, titre: e.libelle,
      detail: e.alias ? `Métier · on dit aussi « ${e.alias} »` : 'Métier',
      valeur: valeurCourte(e.libelle, MAX_METIER), donnees: { romes: e.rome, type: 'metier' }, exact: e.exacts.has(brut),
    });
    if (mets.length >= n) break;
  }
  const exacts = mets.filter((m) => m.exact), autres = mets.filter((m) => !m.exact);
  const net = (l: (Suggestion & { exact: boolean })[]): Suggestion[] => l.map(({ exact: _e, ...s }) => s);
  return [...net(exacts), ...doms, ...net(autres)].slice(0, n);
}
}
