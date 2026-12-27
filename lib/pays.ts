// Pays de RÉSIDENCE (et localisation d'un village) : noms français usuels. Jamais une nationalité.
// Afrique de l'Ouest et France en tête, puis ordre alphabétique.
export const PAYS_EN_TETE = ['Sénégal', 'Gambie', 'Guinée-Bissau', 'France', 'Mali', 'Guinée', 'Mauritanie', 'Cap-Vert'];

export const PAYS: string[] = [
  'Afghanistan', 'Afrique du Sud', 'Albanie', 'Algérie', 'Allemagne', 'Andorre', 'Angola', 'Antigua-et-Barbuda', 'Arabie saoudite',
  'Argentine', 'Arménie', 'Australie', 'Autriche', 'Azerbaïdjan', 'Bahamas', 'Bahreïn', 'Bangladesh', 'Barbade', 'Belgique', 'Belize',
  'Bénin', 'Bhoutan', 'Biélorussie', 'Birmanie', 'Bolivie', 'Bosnie-Herzégovine', 'Botswana', 'Brésil', 'Brunei', 'Bulgarie',
  'Burkina Faso', 'Burundi', 'Cambodge', 'Cameroun', 'Canada', 'Cap-Vert', 'Centrafrique', 'Chili', 'Chine', 'Chypre', 'Colombie',
  'Comores', 'Congo', 'Congo (RD)', 'Corée du Nord', 'Corée du Sud', 'Costa Rica', 'Côte d’Ivoire', 'Croatie', 'Cuba', 'Danemark',
  'Djibouti', 'Dominique', 'Égypte', 'Émirats arabes unis', 'Équateur', 'Érythrée', 'Espagne', 'Estonie', 'Eswatini', 'États-Unis',
  'Éthiopie', 'Fidji', 'Finlande', 'France', 'Gabon', 'Gambie', 'Géorgie', 'Ghana', 'Grèce', 'Grenade', 'Guatemala', 'Guinée',
  'Guinée équatoriale', 'Guinée-Bissau', 'Guyana', 'Haïti', 'Honduras', 'Hongrie', 'Inde', 'Indonésie', 'Irak', 'Iran', 'Irlande',
  'Islande', 'Israël', 'Italie', 'Jamaïque', 'Japon', 'Jordanie', 'Kazakhstan', 'Kenya', 'Kirghizistan', 'Kiribati', 'Kosovo', 'Koweït',
  'Laos', 'Lesotho', 'Lettonie', 'Liban', 'Liberia', 'Libye', 'Liechtenstein', 'Lituanie', 'Luxembourg', 'Macédoine du Nord',
  'Madagascar', 'Malaisie', 'Malawi', 'Maldives', 'Mali', 'Malte', 'Maroc', 'Maurice', 'Mauritanie', 'Mexique', 'Moldavie', 'Monaco',
  'Mongolie', 'Monténégro', 'Mozambique', 'Namibie', 'Népal', 'Nicaragua', 'Niger', 'Nigeria', 'Norvège', 'Nouvelle-Zélande', 'Oman',
  'Ouganda', 'Ouzbékistan', 'Pakistan', 'Palestine', 'Panama', 'Papouasie-Nouvelle-Guinée', 'Paraguay', 'Pays-Bas', 'Pérou',
  'Philippines', 'Pologne', 'Portugal', 'Qatar', 'Roumanie', 'Royaume-Uni', 'Russie', 'Rwanda', 'Saint-Marin', 'Sainte-Lucie',
  'Salvador', 'Samoa', 'São Tomé-et-Principe', 'Sénégal', 'Serbie', 'Seychelles', 'Sierra Leone', 'Singapour', 'Slovaquie', 'Slovénie',
  'Somalie', 'Soudan', 'Soudan du Sud', 'Sri Lanka', 'Suède', 'Suisse', 'Suriname', 'Syrie', 'Tadjikistan', 'Tanzanie', 'Tchad',
  'Tchéquie', 'Thaïlande', 'Timor oriental', 'Togo', 'Tonga', 'Trinité-et-Tobago', 'Tunisie', 'Turkménistan', 'Turquie', 'Ukraine',
  'Uruguay', 'Vanuatu', 'Vatican', 'Venezuela', 'Viêt Nam', 'Yémen', 'Zambie', 'Zimbabwe',
];

/** Autres écritures courantes (sans accent, anglais, anciens noms) → nom de la liste. */
const ALIAS_PAYS: Record<string, string> = {
  senegal: 'Sénégal', gambia: 'Gambie', 'the gambia': 'Gambie', bissau: 'Guinée-Bissau', 'guinee bissau': 'Guinée-Bissau', 'guinea bissau': 'Guinée-Bissau',
  conakry: 'Guinée', 'cap vert': 'Cap-Vert', 'cabo verde': 'Cap-Vert', usa: 'États-Unis', 'etats unis': 'États-Unis', amerique: 'États-Unis',
  angleterre: 'Royaume-Uni', uk: 'Royaume-Uni', 'grande bretagne': 'Royaume-Uni', hollande: 'Pays-Bas', 'ivory coast': 'Côte d’Ivoire',
  'cote divoire': 'Côte d’Ivoire', zaire: 'Congo (RD)', kinshasa: 'Congo (RD)', brazzaville: 'Congo', 'rdc': 'Congo (RD)', birmanie: 'Birmanie',
  myanmar: 'Birmanie', vietnam: 'Viêt Nam', 'republique tcheque': 'Tchéquie', swaziland: 'Eswatini',
};

const cle = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'-]/g, ' ').replace(/\s+/g, ' ').trim();

/** Pays dont le nom (ou une autre écriture) contient la saisie ; ceux qui commencent par la saisie d'abord, l'Afrique de l'Ouest avant. */
export function chercherPaysListe(q: string, n = 8): string[] {
  const k = cle(q);
  if (!k) return PAYS_EN_TETE.slice(0, n);
  const alias = Object.entries(ALIAS_PAYS).filter(([a]) => a.startsWith(k)).map(([, p]) => p);
  const rang = (p: string) => (cle(p).startsWith(k) ? 0 : 1) * 2 + (PAYS_EN_TETE.includes(p) ? 0 : 1);
  const trouves = PAYS.filter((p) => cle(p).includes(k)).sort((a, b) => rang(a) - rang(b) || a.localeCompare(b, 'fr'));
  return [...new Set([...alias, ...trouves])].slice(0, n);
}

/** Nom officiel de la liste si la saisie correspond exactement (ou par alias), sinon null. */
export function paysConnu(q: string): string | null {
  const k = cle(q);
  return PAYS.find((p) => cle(p) === k) ?? ALIAS_PAYS[k] ?? null;
}
