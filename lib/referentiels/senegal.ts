// Lieux hors de France proposés avec les villes : Sénégal (14 régions, 46 départements, villes et communes de Casamance
// les plus citées), Gambie et Guinée-Bissau (villes principales). Découpage administratif du Sénégal (ANSD ; régions et
// départements recoupés avec GeoNames, CC BY 4.0, et la création du département de Keur Massar en 2021).
// Liste de départ, à compléter par le pôle Culture & Patrimoine. Les villages restent dans leur propre liste (ref villages).
// @ts-ignore — extension .ts demandée par Node pour les tests (node --test) ; Next la résout aussi
import { jetons, motsRecherche, noter, type Jeton, type Suggestion } from './texte.ts';

/** Région → départements (Sénégal). */
export const REGIONS_SENEGAL: [string, string[]][] = [
  ['Dakar', ['Dakar', 'Guédiawaye', 'Keur Massar', 'Pikine', 'Rufisque']],
  ['Diourbel', ['Bambey', 'Diourbel', 'Mbacké']],
  ['Fatick', ['Fatick', 'Foundiougne', 'Gossas']],
  ['Kaffrine', ['Birkelane', 'Kaffrine', 'Koungheul', 'Malem-Hodar']],
  ['Kaolack', ['Guinguinéo', 'Kaolack', 'Nioro du Rip']],
  ['Kédougou', ['Kédougou', 'Salémata', 'Saraya']],
  ['Kolda', ['Kolda', 'Médina Yoro Foulah', 'Vélingara']],
  ['Louga', ['Kébémer', 'Linguère', 'Louga']],
  ['Matam', ['Kanel', 'Matam', 'Ranérou-Ferlo']],
  ['Saint-Louis', ['Dagana', 'Podor', 'Saint-Louis']],
  ['Sédhiou', ['Bounkiling', 'Goudomp', 'Sédhiou']],
  ['Tambacounda', ['Bakel', 'Goudiry', 'Koumpentoum', 'Tambacounda']],
  ['Thiès', ['Mbour', 'Thiès', 'Tivaouane']],
  ['Ziguinchor', ['Bignona', 'Oussouye', 'Ziguinchor']],
];

/** Communes et villes (Sénégal) : [nom, département]. */
const COMMUNES_SENEGAL: [string, string][] = [
  // Casamance, région de Ziguinchor
  ['Adéane', 'Ziguinchor'], ['Boutoupa-Camaracounda', 'Ziguinchor'], ['Enampore', 'Ziguinchor'], ['Niaguis', 'Ziguinchor'], ['Nyassia', 'Ziguinchor'],
  ['Diembéring', 'Oussouye'], ['Mlomp', 'Oussouye'], ['Oukout', 'Oussouye'], ['Santhiaba Manjacque', 'Oussouye'],
  ['Thionck-Essyl', 'Bignona'], ['Diouloulou', 'Bignona'], ['Kafountine', 'Bignona'], ['Kataba 1', 'Bignona'], ['Djinaky', 'Bignona'], ['Sindian', 'Bignona'],
  ['Suelle', 'Bignona'], ['Ouonck', 'Bignona'], ['Coubalan', 'Bignona'], ['Niamone', 'Bignona'], ['Tenghory', 'Bignona'], ['Balingore', 'Bignona'],
  ['Diégoune', 'Bignona'], ['Kartiack', 'Bignona'], ['Mangagoulack', 'Bignona'], ['Tendouck', 'Bignona'], ['Oulampane', 'Bignona'], ['Djibidione', 'Bignona'],
  // Sédhiou et Kolda
  ['Marsassoum', 'Sédhiou'], ['Tanaff', 'Goudomp'], ['Samine', 'Goudomp'],
  // Grandes villes
  ['Touba', 'Mbacké'], ['Saly Portudal', 'Mbour'], ['Joal-Fadiouth', 'Mbour'], ['Richard-Toll', 'Dagana'], ['Thiaroye', 'Pikine'], ['Bargny', 'Rufisque'],
  ['Diamniadio', 'Rufisque'], ['Mékhé', 'Tivaouane'], ['Kayar', 'Thiès'],
];

const AUTRES_PAYS: [string, string, string][] = [
  ['Banjul', 'Gambie', 'capitale'], ['Serrekunda', 'Gambie', ''], ['Brikama', 'Gambie', ''], ['Bakau', 'Gambie', ''], ['Farafenni', 'Gambie', ''],
  ['Bissau', 'Guinée-Bissau', 'capitale'], ['São Domingos', 'Guinée-Bissau', 'région de Cacheu'], ['Cacheu', 'Guinée-Bissau', 'région de Cacheu'],
  ['Canchungo', 'Guinée-Bissau', 'région de Cacheu'], ['Bafatá', 'Guinée-Bissau', ''], ['Gabú', 'Guinée-Bissau', ''],
];

type Lieu = { nom: string; detail: string; pays: string; region: string; js: Jeton[]; poids: number };
let index: Lieu[] | null = null;
function construire(): Lieu[] {
  const out: Lieu[] = [];
  const regionDe = (dep: string) => REGIONS_SENEGAL.find(([, ds]) => ds.includes(dep))?.[0] ?? '';
  for (const [region, deps] of REGIONS_SENEGAL) {
    for (const d of deps) out.push({ nom: d, detail: d === region ? `Sénégal · chef-lieu de région` : `Sénégal · région de ${region}`, pays: 'Sénégal', region, js: jetons(d), poids: d === region ? 4 : 3 });
  }
  for (const [region] of REGIONS_SENEGAL) out.push({ nom: `Région de ${region}`, detail: 'Sénégal · région', pays: 'Sénégal', region, js: jetons(region), poids: 1 });
  for (const [c, d] of COMMUNES_SENEGAL) out.push({ nom: c, detail: `Sénégal · ${regionDe(d) === 'Ziguinchor' || regionDe(d) === 'Sédhiou' || regionDe(d) === 'Kolda' ? 'Casamance, ' : ''}département de ${d}`, pays: 'Sénégal', region: regionDe(d), js: jetons(c), poids: 2 });
  for (const [v, p, d] of AUTRES_PAYS) out.push({ nom: v, detail: [p, d].filter(Boolean).join(' · '), pays: p, region: '', js: jetons(v), poids: 2 });
  return out;
}

/** Villes et lieux hors de France correspondant à la recherche (vide si rien). */
export function chercherLieuxAfrique(q: string, n = 4): Suggestion[] {
  const mots = motsRecherche(q);
  if (!mots.length || /^\d+$/.test(q.trim())) return [];
  if (!index) index = construire();
  return index
    .map((l) => ({ l, note: noter(l.nom, mots, l.js) + l.poids }))
    .filter((x) => x.note >= 10 * mots.length)
    .sort((a, b) => b.note - a.note).slice(0, n)
    .map(({ l }) => ({ cle: `af-${l.pays}-${l.nom}`, titre: l.nom, detail: l.detail, valeur: l.nom.replace(/^Région de /, ''),
      donnees: { pays: l.pays, region: l.region, departement: '99' } }));
}
