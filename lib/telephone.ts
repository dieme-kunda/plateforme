// Numéros de téléphone avec indicatif (demande du président du 29/12 : « mettre les indicatifs au début ; la France en priorité,
// mais on peut le changer : Belgique, Afrique… Il ne faut pas qu'il y ait de problème »).
// - Stockage : format international E.164 (« +221701234567 ») pour tout nouveau numéro saisi.
// - Les anciens numéros enregistrés « 06 12 34 56 78 » ne sont jamais réécrits en masse : ils sont lus comme français (+33)
//   seulement à l'affichage, pour le lien « Appeler » et pour WhatsApp. Un ancien numéro sans indicatif qui n'a pas la forme
//   française (0 + 9 chiffres) reste montré tel quel (on ne devine pas son pays).
// - Validation par longueur plausible : bloquante seulement pour les pays dont la longueur est sûre (France, Belgique,
//   Sénégal, Mali…), sinon un simple avertissement (en cas de doute, on accepte).
// Pur (aucune dépendance) : testé par node --test lib/telephone.test.ts.

export type PaysTel = {
  iso: string; nom: string; code: string;
  /** longueurs plausibles du numéro national significatif (sans indicatif ni 0 de tête) */
  min: number; max: number;
  /** le 0 national (« 06… ») s'enlève derrière l'indicatif */
  zero: boolean;
  /** longueurs sûres : une longueur hors bornes est refusée (sinon simple avertissement) */
  sur: boolean;
};

// iso|nom|indicatif|min|max|options (0 = zéro national ; s = longueur sûre)
const TABLE = `FR|France|33|9|9|0s
BE|Belgique|32|8|9|0s
SN|Sénégal|221|9|9|s
CI|Côte d’Ivoire|225|8|10|s
ML|Mali|223|8|8|s
GM|Gambie|220|7|7|s
GW|Guinée-Bissau|245|7|9|s
GN|Guinée|224|8|9|s
MR|Mauritanie|222|8|8|s
ES|Espagne|34|9|9|s
IT|Italie|39|6|11|
GB|Royaume-Uni|44|9|10|0s
DE|Allemagne|49|6|13|0
CH|Suisse|41|9|9|0s
US|Canada / États-Unis|1|10|10|s
MA|Maroc|212|9|9|0s
AF|Afghanistan|93|9|9|0
ZA|Afrique du Sud|27|9|9|0
AL|Albanie|355|8|9|0
DZ|Algérie|213|8|9|0
AD|Andorre|376|6|9|
AO|Angola|244|9|9|
AG|Antigua-et-Barbuda|1|10|10|
SA|Arabie saoudite|966|8|9|0
AR|Argentine|54|10|11|0
AM|Arménie|374|8|8|0
AU|Australie|61|9|9|0
AT|Autriche|43|4|13|0
AZ|Azerbaïdjan|994|9|9|0
BS|Bahamas|1|10|10|
BH|Bahreïn|973|8|8|
BD|Bangladesh|880|8|10|0
BB|Barbade|1|10|10|
BZ|Belize|501|7|7|
BJ|Bénin|229|8|10|
BT|Bhoutan|975|7|8|
BY|Biélorussie|375|9|10|
MM|Birmanie|95|7|10|0
BO|Bolivie|591|8|8|
BA|Bosnie-Herzégovine|387|8|9|0
BW|Botswana|267|7|8|
BR|Brésil|55|10|11|0
BN|Brunei|673|7|7|
BG|Bulgarie|359|7|9|0
BF|Burkina Faso|226|8|8|
BI|Burundi|257|8|8|
KH|Cambodge|855|8|9|0
CM|Cameroun|237|8|9|
CV|Cap-Vert|238|7|7|
CF|Centrafrique|236|8|8|
CL|Chili|56|9|9|
CN|Chine|86|10|11|0
CY|Chypre|357|8|8|
CO|Colombie|57|10|10|
KM|Comores|269|7|7|
CG|Congo|242|9|9|
CD|Congo (RD)|243|9|9|0
KP|Corée du Nord|850|8|10|0
KR|Corée du Sud|82|9|10|0
CR|Costa Rica|506|8|8|
HR|Croatie|385|8|9|0
CU|Cuba|53|8|8|0
DK|Danemark|45|8|8|
DJ|Djibouti|253|8|8|
DM|Dominique|1|10|10|
EG|Égypte|20|9|10|0
AE|Émirats arabes unis|971|8|9|0
EC|Équateur|593|8|9|0
ER|Érythrée|291|7|7|0
EE|Estonie|372|7|8|
SZ|Eswatini|268|8|8|
ET|Éthiopie|251|9|9|0
FJ|Fidji|679|7|7|
FI|Finlande|358|6|11|0
GA|Gabon|241|7|9|
GE|Géorgie|995|9|9|0
GH|Ghana|233|9|9|0
GR|Grèce|30|10|10|
GD|Grenade|1|10|10|
GP|Guadeloupe, Saint-Martin, Saint-Barthélemy|590|9|9|0s
GT|Guatemala|502|8|8|
GQ|Guinée équatoriale|240|9|9|
GY|Guyana|592|7|7|
GF|Guyane|594|9|9|0s
HT|Haïti|509|8|8|
HN|Honduras|504|8|8|
HK|Hong Kong|852|8|8|
HU|Hongrie|36|8|9|
IN|Inde|91|10|10|0
ID|Indonésie|62|9|12|0
IQ|Irak|964|8|10|0
IR|Iran|98|10|10|0
IE|Irlande|353|7|9|0
IS|Islande|354|7|7|
IL|Israël|972|8|9|0
JM|Jamaïque|1|10|10|
JP|Japon|81|9|10|0
JO|Jordanie|962|8|9|0
KZ|Kazakhstan|7|10|10|
KE|Kenya|254|9|9|0
KG|Kirghizistan|996|9|9|0
KI|Kiribati|686|5|8|
XK|Kosovo|383|8|9|0
KW|Koweït|965|8|8|
RE|La Réunion|262|9|9|0s
LA|Laos|856|8|10|0
LS|Lesotho|266|8|8|
LV|Lettonie|371|8|8|
LB|Liban|961|7|8|0
LR|Liberia|231|7|9|0
LY|Libye|218|9|9|0
LI|Liechtenstein|423|7|9|
LT|Lituanie|370|8|8|
LU|Luxembourg|352|4|11|
MK|Macédoine du Nord|389|8|8|0
MG|Madagascar|261|9|9|0
MY|Malaisie|60|8|10|0
MW|Malawi|265|7|9|0
MV|Maldives|960|7|7|
MT|Malte|356|8|8|
MQ|Martinique|596|9|9|0s
MU|Maurice|230|7|8|
YT|Mayotte|262|9|9|0s
MX|Mexique|52|10|10|
MD|Moldavie|373|8|8|0
MC|Monaco|377|8|9|
MN|Mongolie|976|8|8|
ME|Monténégro|382|8|8|0
MZ|Mozambique|258|8|9|
NA|Namibie|264|8|9|0
NP|Népal|977|8|10|0
NI|Nicaragua|505|8|8|
NE|Niger|227|8|8|
NG|Nigeria|234|8|10|0
NO|Norvège|47|8|8|
NC|Nouvelle-Calédonie|687|6|6|
NZ|Nouvelle-Zélande|64|8|10|0
OM|Oman|968|8|8|
UG|Ouganda|256|9|9|0
UZ|Ouzbékistan|998|9|9|
PK|Pakistan|92|9|10|0
PS|Palestine|970|8|9|0
PA|Panama|507|7|8|
PG|Papouasie-Nouvelle-Guinée|675|7|8|
PY|Paraguay|595|9|9|0
NL|Pays-Bas|31|9|9|0s
PE|Pérou|51|8|9|0
PH|Philippines|63|8|10|0
PL|Pologne|48|9|9|
PF|Polynésie française|689|6|8|
PT|Portugal|351|9|9|s
QA|Qatar|974|8|8|
RO|Roumanie|40|9|9|0
RU|Russie|7|10|10|
RW|Rwanda|250|9|9|0
PM|Saint-Pierre-et-Miquelon|508|6|6|0
SM|Saint-Marin|378|6|10|
LC|Sainte-Lucie|1|10|10|
SV|Salvador|503|8|8|
WS|Samoa|685|5|7|
ST|São Tomé-et-Principe|239|7|7|
RS|Serbie|381|8|9|0
SC|Seychelles|248|7|7|
SL|Sierra Leone|232|8|8|0
SG|Singapour|65|8|8|
SK|Slovaquie|421|9|9|0
SI|Slovénie|386|8|8|0
SO|Somalie|252|7|9|0
SD|Soudan|249|9|9|0
SS|Soudan du Sud|211|9|9|0
LK|Sri Lanka|94|9|9|0
SE|Suède|46|7|9|0
SR|Suriname|597|6|7|
SY|Syrie|963|8|9|0
TJ|Tadjikistan|992|9|9|
TW|Taïwan|886|8|9|0
TZ|Tanzanie|255|9|9|0
TD|Tchad|235|8|8|
CZ|Tchéquie|420|9|9|
TH|Thaïlande|66|8|9|0
TL|Timor oriental|670|7|8|
TG|Togo|228|8|8|
TO|Tonga|676|5|7|
TT|Trinité-et-Tobago|1|10|10|
TN|Tunisie|216|8|8|
TM|Turkménistan|993|8|8|
TR|Turquie|90|10|10|0
UA|Ukraine|380|9|9|0
UY|Uruguay|598|8|8|0
VU|Vanuatu|678|5|7|
VA|Vatican|39|6|11|
VE|Venezuela|58|10|10|0
VN|Viêt Nam|84|9|10|0
WF|Wallis-et-Futuna|681|6|6|
YE|Yémen|967|7|9|0
ZM|Zambie|260|9|9|0
ZW|Zimbabwe|263|9|9|0
MO|Macao|853|8|8|
GI|Gibraltar|350|8|8|
CW|Curaçao|599|7|8|
AW|Aruba|297|7|7|
GL|Groenland|299|6|6|
FO|Îles Féroé|298|6|6|`;

const coll = new Intl.Collator('fr', { sensitivity: 'base' });
export const PAYS_TEL: PaysTel[] = TABLE.split('\n').map((l) => {
  const [iso, nom, code, min, max, o = ''] = l.split('|');
  return { iso, nom, code, min: Number(min), max: Number(max), zero: o.includes('0'), sur: o.includes('s') };
}).sort((a, b) => coll.compare(a.nom, b.nom));

/** Les pays proposés en tête du choix, dans cet ordre (France par défaut). */
export const EN_TETE_TEL = ['FR', 'BE', 'SN', 'CI', 'ML', 'GM', 'GW', 'GN', 'MR', 'ES', 'IT', 'GB', 'DE', 'CH', 'US', 'MA'];
export const PAYS_DEFAUT_TEL = 'FR';

const PAR_ISO = new Map(PAYS_TEL.map((p) => [p.iso, p]));
/** Indicatif partagé : le pays retenu quand rien d'autre ne permet de trancher. */
const PRINCIPAL: Record<string, string> = { '1': 'US', '7': 'RU', '39': 'IT', '262': 'RE', '590': 'GP', '44': 'GB' };
const PAR_CODE = new Map<string, PaysTel>();
for (const p of PAYS_TEL) if (!PAR_CODE.has(p.code) || PRINCIPAL[p.code] === p.iso) PAR_CODE.set(p.code, p);

/** Indicatif qui n'est pas dans la liste : le numéro est gardé en entier (pseudo-pays, jamais proposé dans le choix). */
export const HORS_LISTE: PaysTel = { iso: 'ZZ', nom: 'indicatif hors de la liste', code: '', min: 6, max: 14, zero: false, sur: false };
export const paysTel = (iso?: string | null): PaysTel => PAR_ISO.get((iso ?? '').toUpperCase()) ?? PAR_ISO.get(PAYS_DEFAUT_TEL)!;

const sansAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'-]/g, ' ').replace(/\s+/g, ' ').trim();
const ALIAS: Record<string, string> = { 'etats unis': 'US', canada: 'US', 'cote d ivoire': 'CI', 'reunion': 'RE', 'la reunion': 'RE', guadeloupe: 'GP',
  'saint martin': 'GP', 'saint barthelemy': 'GP', 'republique democratique du congo': 'CD', 'congo rd': 'CD', 'rd congo': 'CD', angleterre: 'GB' };
/** Code ISO d'un pays écrit en français (pays de résidence de la fiche), ou null. */
export function isoDuPays(nom?: string | null): string | null {
  const n = sansAccents(nom ?? '');
  if (!n) return null;
  if (ALIAS[n]) return ALIAS[n];
  const p = PAYS_TEL.find((x) => sansAccents(x.nom) === n);
  return p ? p.iso : null;
}

/** Drapeau (lettres régionales) ; une police sans drapeaux montre les deux lettres, ce qui reste lisible. */
export const drapeau = (iso: string) => (/^[A-Z]{2}$/.test(iso) ? String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');

// Outre-mer : un numéro français « 0690… » est un numéro de Guadeloupe (+590 690…), pas un +33.
const DOM_FR = ['FR', 'GP', 'GF', 'MQ', 'RE', 'YT'];
const OUTRE_MER: [RegExp, string][] = [[/^(590|69[01])/, 'GP'], [/^(594|694)/, 'GF'], [/^(596|69[67])/, 'MQ'], [/^(262|69[23])/, 'RE'], [/^(269|639)/, 'YT']];

export type EtatTel = 'vide' | 'ok' | 'court' | 'long' | 'invalide' | 'special';
export type Analyse = {
  etat: EtatTel; pays: PaysTel; nsn: string; e164: string | null;
  /** écrit avec un indicatif (+… ou 00…) */
  international: boolean;
  /** pourquoi le numéro est sûrement faux (message à montrer), quand on le sait */
  raison?: string;
};

function etatLongueur(p: PaysTel, nsn: string): EtatTel {
  if (!nsn) return 'vide';
  if (p.code.length + nsn.length > 15) return 'invalide';
  return nsn.length < p.min ? 'court' : nsn.length > p.max ? 'long' : 'ok';
}

/**
 * Lit un numéro tapé ou collé. `isoDefaut` : le pays choisi devant le champ (France par défaut).
 * « +221 77… », « 00221 77… », « (+33) 6… », « +33 (0)6… » : l'indicatif écrit l'emporte sur le pays choisi.
 * `court` : numéros courts des services (3949, 115…) acceptés tels quels.
 */
export function analyser(brut: string | null | undefined, isoDefaut: string = PAYS_DEFAUT_TEL, opts: { court?: boolean } = {}): Analyse {
  const s = (brut ?? '').trim();
  const defaut = paysTel(isoDefaut);
  let d = s.replace(/\D/g, '');
  if (!d) return { etat: 'vide', pays: defaut, nsn: '', e164: null, international: s.includes('+') };
  const plus = /^[^\d]*\+/.test(s);
  const international = plus || d.startsWith('00');
  if (international) {
    if (!plus || d.startsWith('00')) d = d.slice(2);   // « 0033… » comme « +0033… »
    // aucun indicatif ne commence par 0 : « +06 12… » est un numéro national précédé d'un + par erreur
    if (d.startsWith('0')) return { etat: 'invalide', pays: defaut, nsn: d, e164: null, international,
      raison: 'Aucun indicatif ne commence par 0 : retirez le +, ou mettez l’indicatif du pays (ex. +33 6 12 34 56 78).' };
    let p: PaysTel | undefined;
    let code = '';
    for (let n = 1; n <= 3 && !p; n++) {
      code = d.slice(0, n);
      if (defaut.code === code) p = defaut; else p = PAR_CODE.get(code);
    }
    // indicatif absent de la liste (+672, +681…) : accepté tel quel avec un avertissement, jamais refusé
    // (tous les indicatifs à 1 ou 2 chiffres sont dans la liste : un indicatif inconnu a 3 chiffres)
    if (!p) return d.length < 7 || d.length > 15 ? { etat: d.length < 4 ? 'court' : 'invalide', pays: defaut, nsn: d, e164: null, international }
      : { etat: 'ok', pays: { ...HORS_LISTE, code: d.slice(0, 3) }, nsn: d.slice(3), e164: `+${d}`, international };
    let nsn = d.slice(p.code.length);
    if (p.zero && nsn.startsWith('0')) nsn = nsn.slice(1);   // « +33 (0)6… », « +44 07… »
    // Indicatif partagé (+1, +7, +262, +590…) : le pays choisi est gardé s'il a le même indicatif (boucle ci-dessus)
    if (p.code === '262' && p.iso !== 'YT' && /^(269|639)/.test(nsn)) p = paysTel('YT');
    // Amérique du Nord : l'indicatif régional ne commence jamais par 0 ni par 1
    if (p.code === '1' && /^[01]/.test(nsn)) return { etat: 'invalide', pays: p, nsn, e164: null, international,
      raison: 'Après +1, le numéro commence par l’indicatif régional (2 à 9). Un numéro « 06… » est français : mettez +33.' };
    const etat = etatLongueur(p, nsn);
    return { etat, pays: p, nsn, e164: nsn ? `+${p.code}${nsn}` : null, international };
  }
  // Numéro national : pays choisi
  let p = defaut;
  if (opts.court && d.length >= 2 && d.length <= 6 && d === s.replace(/[\s.-]/g, '')) return { etat: 'special', pays: p, nsn: d, e164: null, international: false };
  let nsn = d;
  const avecZero = nsn.startsWith('0');
  if (p.zero && avecZero) nsn = nsn.slice(1);
  else if (p.iso === 'US' && nsn.length === 11 && nsn.startsWith('1')) nsn = nsn.slice(1);
  else if ((p.iso === 'RU' || p.iso === 'KZ') && nsn.length === 11 && nsn.startsWith('8')) nsn = nsn.slice(1);
  else if (p.sur && nsn.startsWith(p.code) && nsn.length - p.code.length >= p.min && nsn.length - p.code.length <= p.max && nsn.length > p.max) {
    nsn = nsn.slice(p.code.length);   // « 221771234567 » tapé sans le + avec le Sénégal choisi
    if (p.zero && nsn.startsWith('0')) nsn = nsn.slice(1);
  }
  // (06 39 98 xx xx : plage réservée par l'ARCEP aux fictions et aux données d'essai, reste française)
  // France ou outre-mer choisis : le territoire se recalcule sur chaque numéro complet (0690… → +590, 06 12… → +33)
  if (DOM_FR.includes(p.iso) && avecZero && nsn.length === 9) {
    const om = nsn.startsWith('63998') ? undefined : OUTRE_MER.find(([r]) => r.test(nsn));
    p = paysTel(om ? om[1] : 'FR');
  }
  const etat = etatLongueur(p, nsn);
  return { etat, pays: p, nsn, e164: nsn ? `+${p.code}${nsn}` : null, international: false };
}

/** Valeur à enregistrer : E.164 (« +33612345678 »), le numéro court tel quel, '' si vide ; un texte illisible est gardé nettoyé. */
export function normaliser(brut: string | null | undefined, isoDefaut: string = PAYS_DEFAUT_TEL, opts: { court?: boolean } = {}): string {
  const a = analyser(brut, isoDefaut, opts);
  if (a.etat === 'vide') return '';
  if (a.etat === 'special') return a.nsn;
  return a.e164 ?? (brut ?? '').trim().replace(/[^\d+ ]/g, '').slice(0, 30);
}

/** Code ISO d'un pays donné en code (« SN ») ou en nom français (« Sénégal »), ou null. */
export function isoDe(pays?: string | null): string | null {
  const t = (pays ?? '').trim();
  if (!t) return null;
  if (/^[A-Za-z]{2}$/.test(t)) return PAR_ISO.has(t.toUpperCase()) ? t.toUpperCase() : null;
  return isoDuPays(t);
}

// Villes de la diaspora → pays (seulement quand la fiche n'a pas de pays : membre hors de France, département « 99 »)
const VILLES: Record<string, string> = Object.fromEntries(([
  ['SN', 'dakar guediawaye pikine rufisque keur massar thies mbour tivaouane saint louis ziguinchor bignona oussouye kolda sedhiou goudomp bounkiling kaolack touba mbacke diourbel louga matam tambacounda kedougou fatick kaffrine velingara thionck essyl diouloulou kafountine marsassoum tanaff saly joal fadiouth richard toll thiaroye bargny diamniadio'],
  ['GM', 'banjul serrekunda serekunda brikama bakau farafenni'], ['GW', 'bissau sao domingos cacheu canchungo bafata gabu'],
  ['ML', 'bamako kayes sikasso segou mopti'], ['CI', 'abidjan bouake yamoussoukro'], ['GN', 'conakry'], ['MR', 'nouakchott nouadhibou'],
  ['BE', 'bruxelles liege anvers charleroi namur'], ['ES', 'madrid barcelone barcelona seville valence'], ['IT', 'rome milan turin'],
  ['GB', 'londres london manchester'], ['DE', 'berlin hambourg munich'], ['CH', 'geneve lausanne zurich berne'], ['MA', 'casablanca rabat marrakech'],
  ['US', 'new york montreal toronto'],
] as [string, string][]).flatMap(([iso, villes]) => villes.split(' ').map((v) => [v, iso])));
const VILLES_COMPOSEES: [string, string][] = [['saint louis', 'SN'], ['keur massar', 'SN'], ['thionck essyl', 'SN'], ['joal fadiouth', 'SN'], ['richard toll', 'SN'],
  ['sao domingos', 'GW'], ['new york', 'US']];
/** Pays probable d'un membre pour lire ses anciens numéros sans indicatif : pays de la fiche, sinon France si un département
 *  français est renseigné, sinon la ville (Dakar → Sénégal…). null si on ne sait pas (le numéro sera lu en France). */
export function paysProbable(f?: { pays?: string | null; departement?: string | null; ville?: string | null } | null): string | null {
  if (!f) return null;
  const p = isoDe(f.pays);
  if (p) return p;
  if (f.departement && f.departement !== '99') return 'FR';
  const v = sansAccents(f.ville ?? '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!v) return null;
  const compose = VILLES_COMPOSEES.find(([n]) => v === n || v.startsWith(`${n} `));
  if (compose) return f.departement === '99' || compose[1] !== 'SN' || compose[0] !== 'saint louis' ? compose[1] : null;
  return VILLES[v] ?? VILLES[v.split(' ')[0]] ?? null;
}

/**
 * Lecture d'un numéro DÉJÀ ENREGISTRÉ (affichage, « Appeler », WhatsApp, recherche) :
 * - avec indicatif (+…, 00…) : lu tel quel ;
 * - ancien numéro national sans indicatif : lu dans le PAYS DU MEMBRE s'il est connu (pays de la fiche : « 77 123 45 67 » d'un
 *   membre du Sénégal → +221 77 123 45 67) ; à défaut, ou si la longueur ne va pas pour ce pays, lu en France (+33 ; outre-mer
 *   compris). Le numéro lu est affiché avec son indicatif : le membre voit l'interprétation et peut la corriger.
 * - rien de plausible (ni dans son pays, ni en France) : null (montré tel quel, pas de lien WhatsApp cassé).
 * Rien n'est réécrit en base.
 */
export function lireStocke(v: string | null | undefined, pays?: string | null): Analyse | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  const d = s.replace(/\D/g, '');
  if (!d) return null;
  if (/^[^\d]*\+/.test(s) || d.startsWith('00')) { const a = analyser(s); return a.e164 ? a : null; }
  const iso = isoDe(pays);
  // forme française « 0 + 9 chiffres » : +33 (outre-mer compris), sauf si elle suit EXACTEMENT le plan du pays de la fiche
  if (/^0[1-9]\d{8}$/.test(d)) {
    if (iso && PLAN_10[iso]?.test(d)) { const a = analyser(d, iso); if (a.etat === 'ok' && a.e164) return a; }
    const fr = analyser(d, 'FR');
    return fr.etat === 'ok' && fr.e164 ? fr : null;
  }
  // autre forme sans indicatif : seulement dans le pays de la fiche (jamais lue en France sans son 0)
  if (iso && iso !== 'FR') { const a = analyser(d, iso); if (a.etat === 'ok' && a.e164) return a; }
  return null;
}

/** Pays dont le plan national a aussi des numéros « 0 + 9 chiffres » : la forme exacte qui leur appartient. */
const PLAN_10: Record<string, RegExp> = {
  BE: /^04[5-9]\d{7}$/,                                                        // portables belges 04xx xx xx xx
  // Suisse : sans 061/062, qui ressemblent aux portables français 06 (bien plus fréquents dans la famille)
  CH: /^0(2[1-7]|3[1-4]|4[134]|5[2568]|7[5-9]|8[01]|91)\d{7}$/,
  CI: /^(01|05|07|21|25|27)\d{8}$/,                                           // Côte d'Ivoire (10 chiffres depuis 2021)
  MA: /^05\d{8}$/,                                                            // Maroc : fixes 05 ; 06/07 restent lus français
  GP: /^0(590|69[01])\d{6}$/, GF: /^0(594|694)\d{6}$/, MQ: /^0(596|69[67])\d{6}$/, RE: /^0(262|69[23])\d{6}$/, YT: /^0(269|639)\d{6}$/,
};

// Groupes d'affichage du numéro national significatif, par pays et par longueur (défaut : paires, 3 en tête si impair).
const GROUPES: Record<string, Record<number, number[]>> = {
  FR: { 9: [1, 2, 2, 2, 2] }, MA: { 9: [1, 2, 2, 2, 2] }, NL: { 9: [1, 2, 2, 2, 2] },
  BE: { 9: [3, 2, 2, 2], 8: [1, 3, 2, 2] }, CH: { 9: [2, 3, 2, 2] }, SN: { 9: [2, 3, 2, 2] }, GN: { 9: [3, 2, 2, 2] },
  GM: { 7: [3, 4] }, GW: { 9: [3, 3, 3], 7: [3, 4] }, ES: { 9: [3, 3, 3] }, PT: { 9: [3, 3, 3] }, US: { 10: [3, 3, 4] },
  GB: { 10: [4, 6], 9: [4, 5] }, IT: { 10: [3, 3, 4] }, GP: { 9: [3, 2, 2, 2] }, GF: { 9: [3, 2, 2, 2] }, MQ: { 9: [3, 2, 2, 2] },
  RE: { 9: [3, 2, 2, 2] }, YT: { 9: [3, 2, 2, 2] },
};
function grouper(nsn: string, iso: string, zero = false): string {
  const g = GROUPES[iso]?.[nsn.length];
  const tranches: string[] = [];
  if (g) { let i = 0; for (const n of g) { tranches.push(nsn.slice(i, i + n)); i += n; } }
  else { let i = nsn.length % 2 && nsn.length > 3 ? 3 : 2; tranches.push(nsn.slice(0, i)); for (; i < nsn.length; i += 2) tranches.push(nsn.slice(i, i + 2)); }
  if (zero) tranches[0] = `0${tranches[0]}`;
  return tranches.filter(Boolean).join(' ');
}

/** Forme nationale lisible (pour le champ, derrière le choix de l'indicatif) : « 06 12 34 56 78 », « 77 123 45 67 ». */
export const telNational = (a: Pick<Analyse, 'nsn' | 'pays'>) => (a.nsn ? grouper(a.nsn, a.pays.iso, a.pays.zero) : '');

/** Affichage d'un numéro enregistré : « +33 6 12 34 56 78 », « +221 77 123 45 67 » ; un ancien numéro illisible reste tel quel. */
export function telLisible(v: string | null | undefined, pays?: string | null): string {
  const a = lireStocke(v, pays);
  if (!a || !a.nsn) return (v ?? '').trim();
  if (a.pays.iso === 'ZZ') return `+${a.pays.code} ${grouper(a.nsn, 'ZZ')}`;
  return `+${a.pays.code} ${grouper(a.nsn, a.pays.iso)}`;
}

/** Pour un tableur (CSV) : forme lisible, jamais réinterprétée en nombre ni en formule (tabulation de tête invisible). */
export function telCsv(v: string | null | undefined, pays?: string | null): string {
  const l = telLisible(v, pays);
  return /^[+=\-@\d]/.test(l) ? `\t${l}` : l;
}

/** Lien « Appeler » : tel:+33612345678 (les deux formats marchent, depuis la France comme de l'étranger). */
export function telHref(v: string | null | undefined, pays?: string | null): string {
  const a = lireStocke(v, pays);
  if (a?.e164) return `tel:${a.e164}`;
  const n = (v ?? '').replace(/[^\d+]/g, '');
  return n ? `tel:${n}` : '';
}
/** Numéro pour tel: / sms: sans le préfixe. */
export const telComposer = (v: string | null | undefined, pays?: string | null) => telHref(v, pays).replace(/^tel:/, '');

/** Lien WhatsApp (chiffres internationaux sans +) ; '' si on ne peut pas le construire sûrement. */
export function telWhatsapp(v: string | null | undefined, pays?: string | null): string {
  const a = lireStocke(v, pays);
  return a?.e164 ? `https://wa.me/${a.e164.slice(1)}` : '';   // jamais un wa.me sans indicatif (lien cassé)
}

/**
 * Vérification avant d'enregistrer (null = bon). Bloque seulement ce qui est sûrement faux : un numéro trop court ou trop long
 * pour un pays dont la longueur est sûre, un indicatif inconnu, plus de 15 chiffres. Ailleurs, en cas de doute, on accepte.
 */
export function telErreur(v: string | null | undefined, opts: { requis?: boolean; court?: boolean; pays?: string | null } = {}): string | null {
  const s = (v ?? '').trim();
  if (!s) return opts.requis ? 'Indiquez un numéro de téléphone.' : null;
  const d = s.replace(/\D/g, '');
  if (opts.court && !s.includes('+') && d.length >= 2 && d.length <= 6) return null;
  const a = lireStocke(s, opts.pays) ?? analyser(s, isoDe(opts.pays) ?? PAYS_DEFAUT_TEL, opts);
  if (a.raison) return a.raison;
  if (a.etat === 'invalide') return a.e164 ? 'Ce numéro a trop de chiffres : vérifiez-le.' : 'Cet indicatif n’existe pas : vérifiez le début du numéro (+33, +221…).';
  if (a.nsn.length < 4) return 'Ce numéro est trop court : vérifiez-le.';
  if (a.pays.sur && a.etat === 'court') return `Il manque des chiffres : il en faut ${longueurs(a.pays)} après +${a.pays.code} (${a.pays.nom})${a.pays.zero ? ', sans compter le 0 du début' : ''}.`;
  if (a.pays.sur && a.etat === 'long') return `Il y a trop de chiffres pour +${a.pays.code} (${a.pays.nom}) : vérifiez le numéro, ou changez le pays devant le numéro.`;
  return null;
}
/** Avertissement doux (longueur inhabituelle pour un pays dont on n'est pas sûr), jamais bloquant. */
export function telAvertissement(v: string | null | undefined): string | null {
  const a = lireStocke(v) ?? (v ? analyser(v) : null);
  if (a?.pays.iso === 'ZZ') return 'Indicatif peu courant : vérifiez le début du numéro.';
  const sug = telSuggestion(v);
  if (sug) return sug.message;
  if (!a || a.pays.sur || (a.etat !== 'court' && a.etat !== 'long')) return null;
  return `Longueur inhabituelle pour +${a.pays.code} (${a.pays.nom}) : vérifiez le numéro.`;
}
/** « +33 6 90… » : un numéro d'outre-mer écrit avec +33. Rend le territoire à proposer (Guadeloupe +590…), ou null. */
export function telSuggestion(v: string | null | undefined): { iso: string; message: string } | null {
  const a = lireStocke(v);
  // Belgique choisie et « 06… » / « 07… » : les numéros belges à 9 chiffres commencent par 4 ; c'est un portable français
  if (a && a.pays.iso === 'BE' && /^[67]\d{8}$/.test(a.nsn)) return { iso: 'FR', message: 'Ce numéro ressemble à un portable français : son indicatif est +33, pas +32.' };
  if (!a || a.pays.iso !== 'FR' || !a.international || a.nsn.length !== 9 || a.nsn.startsWith('63998')) return null;
  const om = OUTRE_MER.find(([r]) => r.test(a.nsn));
  if (!om) return null;
  const p = paysTel(om[1]);
  return { iso: p.iso, message: `Ce numéro ressemble à un numéro de ${p.nom} : son indicatif est +${p.code}, pas +33.` };
}
const longueurs = (p: PaysTel) => (p.min === p.max ? `${p.min}` : `${p.min} à ${p.max}`);

/** Formes de chiffres sous lesquelles un numéro peut être cherché (« 0612… », « 33612… », « 612… »). */
export function telVariantes(v: string | null | undefined, pays?: string | null): string[] {
  const d = (v ?? '').replace(/\D/g, '');
  if (!d) return [];
  const out = new Set([d]);
  const a = lireStocke(v, pays);
  if (a?.e164) { out.add(a.e164.slice(1)); out.add(a.nsn); out.add(`${a.pays.zero ? '0' : ''}${a.nsn}`); out.add(`00${a.e164.slice(1)}`); }
  return [...out];
}

/** La recherche `q` vise-t-elle ce numéro ? (« 06 12 34 », « +33 6 12 », « 0033 6… », « 77 123 » ; au moins 4 chiffres.) */
export function telCorrespond(q: string, v: string | null | undefined): boolean {
  const t = (q ?? '').trim();
  if (!/^[\d\s+().\-/]+$/.test(t)) return false;
  let qd = t.replace(/\D/g, '');
  if (qd.length < 4 || !v) return false;
  const vs = telVariantes(v);
  const formes = new Set([qd]);
  const lu = /^[^\d]*\+/.test(t) || qd.startsWith('00') ? analyser(t) : null;
  if (lu?.e164) { formes.add(lu.e164.slice(1)); }
  if (qd.startsWith('00')) formes.add(qd.slice(2));
  if (qd.startsWith('0')) { qd = qd.slice(1); if (qd.length >= 4) formes.add(qd); }
  return vs.some((x) => [...formes].some((f) => x.includes(f)));
}
