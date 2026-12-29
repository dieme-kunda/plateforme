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
function carteOk(d: string): boolean {
  const n = d.length;
  if (!/^\d{13,19}$/.test(d)) return false;
  const reseau = (/^4/.test(d) && [13, 16, 19].includes(n))
    || (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720)/.test(d) && n === 16)
    || (/^3[47]/.test(d) && n === 15)
    || (/^(6011|65|64[4-9]|62)/.test(d) && n >= 16)
    || (/^35(2[89]|[3-8]\d)/.test(d) && n >= 16);
  return reseau && luhn(d);
}
const NIR = /^[12]\d{2}(0[1-9]|1[0-2]|20|3\d|4[0-2])(\d{2}|2A|2B)\d{6}$/;
function nirOk(x: string): boolean {
  if (x.length === 13) return NIR.test(x);
  if (x.length !== 15 || !NIR.test(x.slice(0, 13)) || !/^\d{2}$/.test(x.slice(13))) return false;
  const base = Number(x.slice(0, 13).replace('2A', '19').replace('2B', '18'));
  return 97 - (base % 97) === Number(x.slice(13));
}

export type Repere = { genre: 'iban' | 'rib' | 'nir' | 'carte'; valeur: string };

/** Les numéros d'un texte (mêmes règles que la base, en plus simple : séparateurs espace, point, tiret). */
export function reperer(texte: string, ibanMaison = ''): Repere[] {
  const t = texte ?? '';
  if (t.replace(/\D/g, '').length < 12) return [];
  const maison = ibanMaison.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const out: Repere[] = [];
  // IBAN
  // (pas de « lookbehind » : il casse les anciens iPhone)
  for (const m of t.matchAll(/(^|[^A-Za-z0-9])([A-Za-z]{2}\d{2}(?:[ .\-\u00a0]{0,3}[A-Za-z0-9]){8,30})/g)) {
    const brut = m[2].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const n = LONGUEUR_IBAN[brut.slice(0, 2)];
    if (n && brut.length >= n && ibanOk(brut.slice(0, n)) && brut.slice(0, n) !== maison) out.push({ genre: 'iban', valeur: brut.slice(0, n) });
  }
  // Suites de chiffres
  for (const m of t.matchAll(/(^|\D)(\d(?:[ .\-\u00a0]{0,3}[\dAB]){11,22})(?!\d)/gi)) {
    const brut = m[2].replace(/[^0-9AB]/gi, '').toUpperCase();
    if (brut.length === 23 && /^\d+$/.test(brut)) {
      const ok = (89 * Number(brut.slice(0, 5)) + 15 * Number(brut.slice(5, 10)) + 3 * Number(brut.slice(10, 21)) + Number(brut.slice(21))) % 97 === 0;
      if (ok) { out.push({ genre: 'rib', valeur: brut }); continue; }
    }
    if ((brut.length === 13 || brut.length === 15) && nirOk(brut)) { out.push({ genre: 'nir', valeur: brut }); continue; }
    if (carteOk(brut)) out.push({ genre: 'carte', valeur: brut });
  }
  return out;
}

/** Le montant de la dot (règle de la maison) : « dot » avec une monnaie, « montant », ou un nombre d'au moins 3 chiffres (hors année). */
export function dotMontant(texte: string): boolean {
  const s = sansAccents(texte);
  if (!/\bdots?\b/.test(s)) return false;
  const sansAnnee = s.replace(/\b(19|20)\d{2}\b/g, ' ');
  return /(€|\beuros?\b|\beur\b|\bf ?cfa\b|\bcfa\b|\bxof\b|\bfrancs?\b|\bmontant|\bsommes?\b|\bprix\b)/.test(s)
    || /\d{3,}/.test(sansAnnee) || /\d{1,3}([ .]\d{3})+/.test(sansAnnee);
}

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
export function texteRefuse(texte: string): string | null {
  if (reperer(texte).some((r) => r.genre === 'carte')) return 'Ce message contient un numéro de carte bancaire : la maison ne le note jamais. Retirez-le.';
  if (dotMontant(texte)) return 'La dot reste l’affaire des familles : son montant n’est jamais noté dans l’application.';
  if (questionInterdite(texte)) return MESSAGE_QUESTION;
  return null;
}

export type Avis = { ton: 'info' | 'err'; texte: string };

/** Avertissements doux sous une zone de saisie. `sante` : la demande est déjà au pôle Solidarité (confidentielle). */
export function avisTexte(texte: string, opts: { sante?: boolean; equipe?: boolean } = {}): Avis[] {
  if (!texte || texte.trim().length < 6) return [];
  const r = reperer(texte);
  const a: Avis[] = [];
  if (r.some((x) => x.genre === 'carte')) a.push({ ton: 'err', texte: MESSAGE_CARTE });
  if (dotMontant(texte)) a.push({ ton: 'err', texte: MESSAGE_DOT });
  const protege = r.filter((x) => x.genre !== 'carte');
  if (protege.length) {
    const quoi = protege.some((x) => x.genre === 'nir') ? (protege.some((x) => x.genre !== 'nir') ? 'Ces numéros seront protégés' : 'Ce numéro de sécurité sociale sera protégé')
      : 'Ce numéro de compte sera protégé';
    a.push({ ton: 'info', texte: opts.equipe
      ? `${quoi} dans le coffre de la demande : retiré du texte, lisible seulement par la personne qui suit la demande et le responsable du pôle.`
      : `${quoi} dans le coffre : il sera retiré du texte, et seuls la personne qui suit votre demande et le responsable du pôle pourront le voir. Vous verrez chaque fois qu’ils l’ouvrent.` });
  }
  if (!opts.sante && !opts.equipe && detailSante(texte)) {
    a.push({ ton: 'info', texte: 'Pas besoin de détail de santé ici : dites seulement ce dont vous avez besoin. Pour parler santé, faites une demande « Santé, présence » : seul le pôle Solidarité la lit.' });
  }
  if (opts.equipe && questionInterdite(texte)) a.push({ ton: 'err', texte: MESSAGE_QUESTION });
  return a;
}

export const LIB_ACTION: Record<string, string> = {
  ouverture: 'a ouvert', telechargement: 'a téléchargé', affichage_numero: 'a affiché', retrait: 'a retiré',
  masquage: 'a masqué un passage', effacement_equipe: 'a effacé', effacement_auto: 'effacé après la clôture',
};

/** Filigrane conseillé pour une copie de pièce d'identité (service de l'État, rien n'est gardé). */
export const FILIGRANE_URL = 'https://filigrane.beta.gouv.fr';
