// Coffre confidentiel des demandes (coffre_pieces.sql, décision du président du 29/12 : « recevoir, mais contrôlé »).
// Côté écran, on PRÉVIENT (avertissement doux) ; c'est la base qui protège : elle range les numéros au coffre, refuse le numéro
// de carte bancaire et le montant de la dot (famille ET équipe, notifications comprises). Les règles ci-dessous suivent la base
// (_coffre_reperer, _coffre_dot_montant, _coffre_question_interdite) ; en cas d'écart, la base a le dernier mot.

const sansAccents = (t: string) => (t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe');

const LONGUEUR_IBAN: Record<string, number> = { FR: 27, MC: 27, SN: 28, CI: 28, ML: 28, BF: 28, BJ: 28, NE: 28, TG: 28, GW: 25, MR: 27, CM: 27,
  GA: 27, CG: 27, TD: 27, CF: 27, GQ: 27, MA: 28, DZ: 26, TN: 24, BE: 16, DE: 22, ES: 24, IT: 27, PT: 25, GB: 22, IE: 22, NL: 18, LU: 20,
  CH: 21, AT: 20, DK: 18, SE: 24, NO: 15, FI: 18, PL: 28, GR: 27, RO: 24, CZ: 24, HU: 28, SK: 24, SI: 19, HR: 21, BG: 22, EE: 20, LV: 21,
  LT: 20, CY: 28, MT: 31, IS: 26, LI: 21, SM: 27, AD: 24 };

function mod97(chiffres: string): number {
  let r = 0;
  for (const c of chiffres) r = (r * 10 + Number(c)) % 97;
  return r;
}
function ibanOk(x: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(x) || x.replace(/\D/g, '').length < 12) return false;
  const r = (x.slice(4) + x.slice(0, 4)).split('').map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join('');
  return mod97(r) === 1;
}
function luhn(d: string): boolean {
  let s = 0;
  for (let i = 0; i < d.length; i++) {
    let x = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) { x *= 2; if (x > 9) x -= 9; }
    s += x;
  }
  return s % 10 === 0;
}
/** Toute suite de 13 à 19 chiffres valide au contrôle de Luhn qui commence par 2 à 6 (Visa, Mastercard, Maestro, Bancontact,
 *  Diners, Mir, Amex, CB…) ; 13 chiffres seulement si Visa, 14 seulement si Diners (un SIRET ou un n° fiscal n'est pas une carte). */
function carteOk(d: string): boolean {
  const n = d.length;
  if (!/^[2-6]\d{12,18}$/.test(d)) return false;
  if (n === 13 && !/^4/.test(d)) return false;
  if (n === 14 && !/^3(0[0-5]|[689])/.test(d)) return false;
  return luhn(d);
}
/** Séparateurs permis dans un numéro : espace, point, tiret, « / », tabulation, saut de ligne, espaces insécables, invisibles. */
const SEP = '[ ./\\t\\n\\r\\u00a0\\u00ad\\u200b\\u200c\\u200d\\u202f\\u2060\\ufeff-]';
const NIR = /^[12]\d{2}(0[1-9]|1[0-2]|20|3\d|4[0-2])(\d{2}|2A|2B)\d{6}$/;
function nirOk(x: string): boolean {
  if (x.length === 13) return NIR.test(x);
  if (x.length !== 15 || !NIR.test(x.slice(0, 13)) || !/^\d{2}$/.test(x.slice(13))) return false;
  const base = Number(x.slice(0, 13).replace('2A', '19').replace('2B', '18'));
  return 97 - (base % 97) === Number(x.slice(13));
}

export type Repere = { genre: 'iban' | 'rib' | 'nir' | 'carte'; valeur: string; brut: string };

/** Les numéros d'un texte (mêmes règles que la base, en plus simple : séparateurs espace, point, tiret). */
export function reperer(texte: string, ibanMaison = ''): Repere[] {
  const t = texte ?? '';
  if (t.replace(/\D/g, '').length < 12) return [];
  const maison = ibanMaison.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const out: Repere[] = [];
  // IBAN
  // (pas de « lookbehind » : il casse les anciens iPhone)
  // (contre-vérification, B1) une lettre juste avant est permise (« IBANFR76… ») : pays, longueur et clé 97 restent exigés
  for (const m of t.matchAll(new RegExp(`(^|[^0-9])([A-Za-z]{2}\\d{2}(?:${SEP}{0,4}[A-Za-z0-9]){8,30})`, 'g'))) {
    const brut = m[2].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const n = LONGUEUR_IBAN[brut.slice(0, 2)];
    if (n && brut.length >= n && ibanOk(brut.slice(0, n)) && brut.slice(0, n) !== maison) out.push({ genre: 'iban', valeur: brut.slice(0, n), brut: m[2] });
  }
  // Suites de chiffres
  for (const m of t.matchAll(new RegExp(`(^|\\D)(\\d(?:${SEP}{0,4}[\\dAB]){11,22})(?!\\d)`, 'gi'))) {
    if (m[1] === '+') continue;   // (vérification 3, I1) juste après « + » : un téléphone (indicatif), ni carte ni n° de sécurité sociale
    const brut = m[2].replace(/[^0-9AB]/gi, '').toUpperCase();
    const bornes = new Map<number, number>();   // nombre de chiffres -> fin du groupe dans m[2]
    let n = 0;
    for (let i = 0; i < m[2].length; i++) {
      if (/[0-9AB]/i.test(m[2][i])) { n++; if (i + 1 < m[2].length && new RegExp(SEP).test(m[2][i + 1])) bornes.set(n, i + 1); }
    }
    bornes.set(n, m[2].length);
    const fin = (m.index ?? 0) + m[1].length + m[2].length;
    const suite = new RegExp(`^${SEP}{1,4}\\d`).test(t.slice(fin, fin + 6));
    const groupes = (l: number) => { const g: number[] = []; let p = 0; for (const b of [...bornes.keys()].sort((a, c) => a - c)) if (b <= l) { g.push(b - p); p = b; } return g.join('-'); };
    // (vérification finale, m1) un RIB s'écrit en un bloc ou en 5-5-11-2 : deux téléphones accolés n'en sont pas un
    // (contre-vérification, B1) un RIB recopié groupé par 4 (4-4-4-4-4-3) est reconnu aussi
    if (brut.length === 23 && /^\d+$/.test(brut) && ['23', '5-5-11-2', '4-4-4-4-4-3'].includes(groupes(23))) {
      const ok = (89 * Number(brut.slice(0, 5)) + 15 * Number(brut.slice(5, 10)) + 3 * Number(brut.slice(10, 21)) + Number(brut.slice(21))) % 97 === 0;
      if (ok) { out.push({ genre: 'rib', valeur: brut, brut: m[2] }); continue; }
    }
    if ((brut.length === 13 || brut.length === 15) && nirOk(brut)) { out.push({ genre: 'nir', valeur: brut, brut: m[2] }); continue; }
    // (contre-vérification, I3) la suite entière aussi doit être groupée comme une carte (deux numéros nationaux accolés n'en sont pas une)
    const groupeCarte = (l: number) => {
      const g = groupes(l).split('-').map(Number);
      return g.length === 1 || ['4-6-5', '4-6-4'].includes(g.join('-')) || (g[g.length - 1] >= 1 && g[g.length - 1] <= 4 && g.slice(0, -1).every((x) => x === 4));
    };
    if (carteOk(brut) && groupeCarte(brut.length)) { out.push({ genre: 'carte', valeur: brut, brut: m[2] }); continue; }
    // (vérification 2, E1) la suite entière n'est rien : essayer les débuts qui finissent à une frontière de groupe (carte suivie
    // de la date d'expiration ou du cryptogramme, n° de sécurité sociale suivi d'un téléphone). Même ordre que la base.
    // (vérification 3, I1) le début doit être GROUPÉ comme le numéro qu'il prétend être (n° de sécurité sociale en un bloc, en
    // 1-2-2-2-3-3(-2) ou 13 + 2 ; carte en un bloc, en groupes de 4, en 4-6-5 ou 4-6-4), et une carte n'est suivie que de 7
    // chiffres au plus (date, cryptogramme). Deux téléphones côte à côte ne sont donc pas une carte.
    const essai = (l: number) => (l < brut.length && bornes.has(l) ? brut.slice(0, l) : null);
    let trouve: Repere | null = null;
    for (const l of [15, 13]) {
      const v = essai(l);
      if (!trouve && v && nirOk(v) && [String(l), '1-2-2-2-3-3', '1-2-2-2-3-3-2', '13-2'].includes(groupes(l))) trouve = { genre: 'nir', valeur: v, brut: m[2].slice(0, bornes.get(l)) };
    }
    for (let l = 19; l >= 13 && !trouve && !suite; l--) {
      const v = essai(l);
      if (!v || brut.length - l > 7 || !carteOk(v)) continue;
      if (groupeCarte(l)) trouve = { genre: 'carte', valeur: v, brut: m[2].slice(0, bornes.get(l)) };
    }
    if (trouve) out.push(trouve);
  }
  return out;
}

/** Le MONTANT de la dot (même règle que la base, _coffre_dot_montant) : monnaie, multiplicateur ou montant en lettres à 8 mots
 *  au plus du mot « dot » (€, $, euros, FCFA, F, mille, million, « 50k », « 1500 balles », « cinq briques ») ; nombre nu d'au
 *  moins 3 chiffres juste après « dot » ou annoncé par « sera / est / vaut… ». Ne comptent pas : téléphone, code postal, n° de
 *  rue, n° de dossier, année, heure, date, numéros repérés, nombre suivi d'une unité (150 personnes, 120 km) ou précédé de
 *  salle / appartement / porte / bus / code / n°… Rend le passage en cause (pour le surligner), ou null. */
export function dotMontantPassage(texte: string): string | null {
  if (!/dot/i.test(texte ?? '')) return null;
  let brut = texte;
  for (const r of reperer(texte)) brut = brut.split(r.brut).join(' '.repeat(r.brut.length));   // IBAN, RIB… : pas des montants
  let s = sansAccents(brut);
  if (!/\bdots?\b/.test(s)) return null;
  s = s.replace(/\bdos-\d{4}-\d{4}\b/g, ' ').replace(/(\+|00)\d{2,3}([ .-]?\d{1,3}){3,6}/g, ' ').replace(/\b0[1-9]([ .-]?\d{2}){4}\b/g, ' ')
    .replace(/\b\d{5}\s+(?=[a-z])/g, ' ').replace(/\(\s*\d{5}\s*\)/g, ' ')
    .replace(/\b\d{1,4}\s*(bis|ter)?\s*,?\s*(rue|avenue|av|bd|boulevard|place|chemin|allee|impasse|route|quai|cours|square|residence|bat|batiment)\b/g, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ').replace(/\b\d{1,2}\s*(h|:)\s*\d{0,2}\b/g, ' ').replace(/\b\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?\b/g, ' ')
    .replace(/(\d) (?=\d{3}\b)/g, '$1').replace(/(\d)\.(?=\d{3}\b)/g, '$1').replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/€/g, ' € ').replace(/\$/g, ' $ ');
  const m = s.replace(/[^a-z0-9€$]+/g, ' ').trim().split(' ');
  const NOMBRES = /^(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|vingts|trente|quarante|cinquante|soixante|cent|cents)$/;
  const MONNAIES = ['€', '$', 'euro', 'euros', 'eur', 'fcfa', 'cfa', 'xof', 'franc', 'francs', 'dollar', 'dollars', 'usd', 'mille', 'milles', 'million', 'millions', 'milliard', 'milliards'];
  const ARGOT = ['k', 'balles', 'balle', 'briques', 'brique', 'patates', 'batons'];
  const LIENS = ['de', 'd', 'du', 'est', 'sera', 'serait', 'a', 's', 'eleve', 'elevera', 'fixee', 'fixe', 'fait', 'vaut', 'montant', 'la', 'le', 'ce', 'c', 'environ', 'egale', 'egal'];
  const ANNONCES = ['sera', 'est', 'serait', 'vaut', 'fait', 'fera', 'montant', 'somme', 'etait'];
  const UNITES = ['personnes', 'personne', 'invites', 'invitees', 'convives', 'gens', 'km', 'kilometres', 'metres', 'm', 'm2', 'ans', 'an', 'places', 'minutes', 'min', 'jours', 'mois', 'familles', 'enfants', 'chaises', 'tables', 'kg', 'grammes', 'litres', 'pages', 'heures', 'h', 'eme', 'e', 'er', 'ere'];
  const PREFIXES = ['salle', 'appartement', 'appart', 'appt', 'apt', 'porte', 'bus', 'code', 'n', 'no', 'num', 'numero', 'ligne', 'chambre', 'bureau', 'etage', 'batiment', 'bat', 'lot', 'escalier', 'tram', 'metro', 'rn', 'rd', 'route', 'boite', 'bp', 'cs', 'vol', 'train', 'quai', 'voie', 'digicode', 'interphone', 'poste', 'tel', 'telephone', 'dossier', 'reference', 'ref', 'km'];
  // (vérification 3) un montant qui chiffre AUTRE CHOSE (« facture de 150 euros pour la salle de la dot ») ne compte pas
  const FRAIS = ['facture', 'factures', 'loyer', 'location', 'salle', 'traiteur', 'repas', 'billet', 'billets', 'transport', 'transports', 'robe', 'tenue', 'tenues', 'essence', 'taxi', 'avion', 'hotel', 'nourriture', 'boissons', 'musique', 'dj', 'photographe', 'decoration', 'courses', 'cadeau', 'cadeaux', 'bus', 'train'];
  const autreFrais = (i: number, j: number) => m.slice(Math.min(i, j) + 1, Math.max(i, j)).some((x) => FRAIS.includes(x)) || m.slice(Math.max(i - 3, 0), i).some((x) => FRAIS.includes(x));
  const dots = m.flatMap((w, i) => (w === 'dot' ? [i] : []));   // « dots » (polka dots) ne compte pas
  if (!dots.length) return null;
  const estNombre = (w: string) => /^\d+$/.test(w);
  for (let i = 0; i < m.length; i++) {
    const w = m[i], prev = i > 0 ? m[i - 1] : '', prev2 = i > 1 ? m[i - 2] : '', suiv = i + 1 < m.length ? m[i + 1] : '';
    const fort = MONNAIES.includes(w) || (ARGOT.includes(w) && (estNombre(prev) || NOMBRES.test(prev)))
      || (w === 'f' && (estNombre(prev) || NOMBRES.test(prev) || ['mille', 'million', 'millions'].includes(prev)))
      || ((w === 'cent' || w === 'cents') && (NOMBRES.test(prev) || estNombre(prev)));
    if (fort && dots.some((j) => Math.abs(i - j) <= 8 && !autreFrais(i, j))) return estNombre(prev) ? prev : (w === '€' || w === '$' ? prev || w : w);
    if (/^\d{3,}$/.test(w) && !UNITES.includes(suiv) && !PREFIXES.includes(prev) && !(PREFIXES.includes(prev2) && ANNONCES.includes(prev))) {
      if (dots.some((j) => j < i && i - j <= 4 && m.slice(j + 1, i).every((x) => LIENS.includes(x)))) return w;
      if (ANNONCES.includes(prev)) return w;
    }
  }
  return null;
}
/** Retrouve dans le texte d'origine un passage lu par les règles (« 1500 » pour « 1 500 », « 300000 » pour « 300.000 »). */
export function retrouver(texte: string, passage: string): string {
  if (!passage) return passage;
  const i = (texte ?? '').indexOf(passage);
  if (i >= 0) return passage;
  if (/^\d+$/.test(passage)) {
    const m = (texte ?? '').match(new RegExp(passage.split('').join('[  .\\u202f]?')));
    if (m) return m[0];
  }
  const j = sansAccents(texte).indexOf(passage);
  return j >= 0 ? texte.slice(j, j + passage.length) : passage;
}
export const dotMontant = (texte: string): boolean => dotMontantPassage(texte) !== null;

/** Questions qui ne se posent jamais : mot de passe / code, religion, nationalité. */
export function questionInterdite(texte: string): boolean {
  const mots = sansAccents(texte).replace(/’/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
  const colle = mots.replace(/[ ']/g, '');
  return /\breligions?\b/.test(mots)
    || /\b(votre|vos|ta|tes|ton|sa|ses|leur|leurs) nationalites?\b/.test(mots)
    || /\bquelles? (est |sont )?(votre |ta |vos |tes )?nationalites?\b/.test(mots)
    || /(codepin|codesecret|codeconfidentiel|codedacces|cryptogramme)/.test(colle)
    || /(envoy|donn|communiqu|transmet|indiqu|ecriv|precis|dites|confirm|rappel)[a-z]{0,6}(nous|moi)?(votre|vos|ton|tes)mots?depasse/.test(colle)
    || /quel(le)?s?(est|sont)(votre|vos|ton|tes)mots?depasse/.test(colle);
}

/** Détail de santé dans un texte (avertissement doux seulement, jamais un refus). */
export function detailSante(texte: string): boolean {
  const s = sansAccents(texte);
  return /\b(operer|opere|chirurgi|malad|cancer|diabet|hospitalis|medicament|ordonnance|enceinte|grossesse|depression|psychiatr|dialyse|chimio|vih|sida|avc|infarctus)\w*/.test(s);
}

export const MESSAGE_CARTE = 'Ne donnez jamais un numéro de carte bancaire : la maison ne le demande jamais, ni ici, ni par message, ni au téléphone. Il sera refusé.';
export const MESSAGE_DOT = 'La dot reste l’affaire des familles : son montant ne s’écrit pas dans l’application. Il sera refusé.';
export const MESSAGE_QUESTION = 'Cette question ne se pose jamais : mot de passe ou code, religion, nationalité. Reformulez sans la poser.';

/** Côté équipe : ce qui est refusé dans un message à la famille (null = rien). « carte Vitale », « RIB », « préfecture »… passent. */
/** Le passage à surligner (numéro de carte, montant de la dot) dans le texte d'origine, ou null. */
export function passageEnCause(texte: string): string | null {
  const c = reperer(texte).find((r) => r.genre === 'carte');
  if (c) return c.brut;
  const d = dotMontantPassage(texte);
  return d ? retrouver(texte, d) : null;   // retrouvé dans le texte d'origine (« 1 500 » pour « 1500 »)
}
/** Un numéro qui semble coupé (début d'IBAN ou longue suite de chiffres non reconnue) : on conseille de l'écrire en entier. */
export function numeroIncomplet(texte: string): boolean {
  if (reperer(texte).length) return false;
  return /\b[A-Za-z]{2}\d{2}(?:[ .-]?\d{4}){1,5}\s*$/.test(texte.trim()) || /\d(?:[ .\-]?\d){7,}\s*$/.test(texte.trim()) && !/\b0[1-9]([ .-]?\d{2}){4}\s*$/.test(texte.trim());
}

export function texteRefuse(texte: string): string | null {
  if (reperer(texte).some((r) => r.genre === 'carte')) return 'Ce message contient un numéro de carte bancaire : la maison ne le note jamais. Retirez-le.';
  if (dotMontant(texte)) return 'La dot reste l’affaire des familles : son montant n’est jamais noté dans l’application.';
  if (questionInterdite(texte)) return MESSAGE_QUESTION;
  return null;
}

export type Avis = { ton: 'info' | 'err'; texte: string; passage?: string | null };

export const MESSAGE_NUMERO_LIBRE = 'Un numéro de compte ou de sécurité sociale ne s’écrit pas ici : il sera refusé. Joignez plutôt la pièce (RIB, attestation) au coffre de la demande.';

/** Avertissements doux sous une zone de saisie. `sante` : la demande est déjà au pôle Solidarité (confidentielle).
 *  `libre` : texte libre de l'équipe ou d'un partenaire (mot de l'avocate, compte rendu, motif « à refaire », courrier
 *  extérieur, tâche…) où la base REFUSE aussi les numéros de compte et de sécurité sociale (_coffre_garde_libre). */
export function avisTexte(texte: string, opts: { sante?: boolean; equipe?: boolean; libre?: boolean } = {}): Avis[] {
  if (!texte || texte.trim().length < 6) return [];
  const r = reperer(texte);
  const a: Avis[] = [];
  const carte = r.find((x) => x.genre === 'carte');
  if (carte) a.push({ ton: 'err', texte: MESSAGE_CARTE, passage: carte.brut });
  const dot = dotMontantPassage(texte);
  if (dot) a.push({ ton: 'err', texte: MESSAGE_DOT, passage: retrouver(texte, dot) });
  if (!opts.equipe && numeroIncomplet(texte)) a.push({ ton: 'info', texte: 'Si c’est un numéro de compte ou de sécurité sociale, écrivez-le en entier dans un seul message : il sera alors protégé dans le coffre.' });
  const protege = r.filter((x) => x.genre !== 'carte');
  if (protege.length && opts.libre) a.push({ ton: 'err', texte: MESSAGE_NUMERO_LIBRE, passage: protege[0].brut });
  else if (protege.length) {
    const quoi = protege.some((x) => x.genre === 'nir') ? (protege.some((x) => x.genre !== 'nir') ? 'Ces numéros seront protégés' : 'Ce numéro de sécurité sociale sera protégé')
      : 'Ce numéro de compte sera protégé';
    a.push({ ton: 'info', texte: opts.equipe
      ? `${quoi} dans le coffre de la demande : retiré du texte, lisible seulement par la personne qui suit la demande et le responsable du pôle, ou à défaut son adjoint.`
      : `${quoi} dans le coffre : il sera retiré du texte, et seuls la personne qui suit votre demande et le responsable du pôle, ou à défaut son adjoint, pourront le voir. Vous verrez chaque fois qu’ils l’ouvrent.` });
  }
  if (!opts.sante && !opts.equipe && detailSante(texte)) {
    a.push({ ton: 'info', texte: 'Pas besoin de détail de santé ici : dites seulement ce dont vous avez besoin. Pour parler santé, faites une demande « Santé, présence » : seul le pôle Solidarité la lit.' });
  }
  if ((opts.equipe || opts.libre) && questionInterdite(texte)) {
    const q = sansAccents(texte).match(/religions?|nationalites?|mots? de passe|code pin|code secret|code confidentiel|code d.acces|cryptogramme/);
    a.push({ ton: 'err', texte: MESSAGE_QUESTION, passage: q ? texte.slice(q.index!, q.index! + q[0].length) : null });
  }
  return a;
}

export const LIB_ACTION: Record<string, string> = {
  ouverture: 'a ouvert', telechargement: 'a téléchargé', affichage_numero: 'a affiché', retrait: 'a retiré',
  masquage: 'a masqué un passage', effacement_equipe: 'a effacé', effacement_auto: 'effacé après la clôture', envoi_organisme: 'a envoyé',
};

/** Filigrane conseillé pour une copie de pièce d'identité (service de l'État, rien n'est gardé). */
export const FILIGRANE_URL = 'https://filigrane.beta.gouv.fr';
