// Pièces que la maison ne demande jamais (V5, I6) : RIB / IBAN / relevé bancaire, sécurité sociale / NIR / carte Vitale /
// CPAM, tout document médical, casier judiciaire, mot de passe / code d'accès.
// MÊME règle qu'en base : _piece_interdite() (backoffice_fiches.sql, section 11). Le libellé est normalisé avant le test :
// minuscules, sans accents, points retirés (« R.I.B. » -> « rib »), autre ponctuation -> espace, lettres isolées recollées
// (« r i b »), puis une version sans aucun espace pour les expressions (« relevé d'identité bancaire » -> « identitebancaire »).

const MOTS = /\b(ribs?|iban|nir|secu|cpam|ameli)\b/;
const COLLE = new RegExp('(identitebancaire|relevesbancaires?|relevesdecompte|relevedecompte|coordonneesbancaires|ibanfr'
  + '|securitesociale|numerodesecu|vitale|carnetdesante'
  + '|medic|medecin|ordonnance|hospitalis|resultatsdanalyse|resultatdanalyse|analysesdesang|analysedesang|bilansanguin'
  + '|arretdetravail|arretmaladie|avisdarret|casier|motdepasse|codedacces|codeacces|codepin|codesecret|codeconfidentiel)');
const DIAG_PERMIS = /(diagnosticsimmobiliers?|diagnosticimmobilier|diagnosticdeperformance|diagnosticsdeperformance|performanceenergetique|diagnostictechnique)/;

export function normaliserLibelle(libelle: string): { mots: string; colle: string } {
  const t = (libelle ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe').replace(/’/g, '').replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  return { mots: t.replace(/\b([a-z]) (?=[a-z]\b)/g, '$1'), colle: t.replace(/ /g, '') };
}

/** Vrai si la maison ne doit jamais demander ce document. */
export function pieceInterdite(libelle?: string | null): boolean {
  if (!libelle) return false;
  const { mots, colle } = normaliserLibelle(libelle);
  return MOTS.test(mots) || COLLE.test(colle) || (/diagnostic/.test(colle) && !DIAG_PERMIS.test(colle));
}
