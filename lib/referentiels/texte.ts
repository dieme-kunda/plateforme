// Outils de texte partagés par les référentiels (serveur et navigateur) : sans accent, découpage en mots, rangement.
export type Suggestion = { cle: string; titre: string; detail?: string; valeur: string; donnees?: Record<string, string> };

export const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase().trim();

const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'en', 'et', 'a', 'au', 'aux', 'un', 'une', 'pour', 'sur']);

/** Mots d'une recherche : sans accent, sans mots vides (sauf s'il ne reste rien), 6 au plus. */
export function motsRecherche(q: string): string[] {
  const mots = sansAccent(q).replace(/[’'`´]/g, ' ').replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/).filter(Boolean);
  const utiles = mots.filter((m) => !MOTS_VIDES.has(m));
  return (utiles.length ? utiles : mots).slice(0, 6);
}

/** Jetons d'un libellé : chaque mot, et pour un mot composé (« e-commerce », « aide-soignant »), ses morceaux.
 *  `debut` : le jeton commence un mot (un morceau après un tiret ne commence pas un mot). */
export type Jeton = { t: string; debut: boolean; rang: number };
export function jetons(libelle: string): Jeton[] {
  const out: Jeton[] = [];
  const mots = sansAccent(libelle).replace(/[’'`´]/g, ' ').replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
  mots.forEach((m, rang) => {
    const morceaux = m.split('-').filter(Boolean);
    out.push({ t: morceaux.join(''), debut: true, rang });
    morceaux.forEach((p, i) => out.push({ t: p, debut: i === 0, rang }));
  });
  return out;
}

/** Note d'un libellé pour une recherche (−1 : ne correspond pas). Chaque mot cherché doit commencer un jeton.
 *  Plus haut : le premier mot cherché ouvre le libellé, tous les mots trouvés en début de mot, libellé court. */
export function noter(libelle: string, mots: string[], js: Jeton[] = jetons(libelle)): number {
  if (!mots.length) return -1;
  let note = 0;
  for (let i = 0; i < mots.length; i++) {
    const m = mots[i];
    let meilleur = -1;
    for (const j of js) {
      if (!j.t.startsWith(m)) continue;
      const n = (j.debut ? 10 : 3) + (j.t === m ? 2 : 0) + (i === 0 && j.rang === 0 && j.debut ? 20 : 0);
      if (n > meilleur) meilleur = n;
    }
    if (meilleur < 0) return -1;
    note += meilleur;
  }
  return note - libelle.length / 25;
}

/** Les deux formes d'un libellé ROME « Masculin / Féminin complément » : « Agent / Agente de sécurité »
 *  → « Agent de sécurité » et « Agente de sécurité ». Sans « / » : le libellé seul. */
export function formes(libelle: string): { masculin: string; feminin: string } {
  const i = libelle.indexOf(' / ');
  if (i < 0) return { masculin: libelle, feminin: libelle };
  const m = libelle.slice(0, i).trim(), f = libelle.slice(i + 3).trim();
  const n = m.split(/\s+/).length;
  const reste = f.split(/\s+/).slice(n).join(' ');
  return { masculin: reste ? `${m} ${reste}` : m, feminin: f };
}

/** Valeur gardée dans la fiche : le libellé complet s'il tient, sinon une seule forme (la plus courte). */
export function valeurCourte(libelle: string, max: number): string {
  if (libelle.length <= max) return libelle;
  const { masculin, feminin } = formes(libelle);
  const c = masculin.length <= feminin.length ? masculin : feminin;
  return c.length <= max ? c : `${c.slice(0, max - 1).trimEnd()}…`;
}

export const couper = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);
