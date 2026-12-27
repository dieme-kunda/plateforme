// Pièces que la maison ne demande jamais (V5, I6) : RIB / IBAN / relevé bancaire, sécurité sociale / NIR / carte Vitale /
// CPAM, tout document médical, casier judiciaire, mot de passe / code d'accès ; V6-corrections (I4) : tout ce qui touche
// au statut administratif d'étranger (titre / carte de séjour, récépissé, préfecture, asile, OQTF, régularisation,
// naturalisation…), la nationalité et la religion (MÊME règle qu'en base : _statut_etranger(), parcours_reponse_v2.sql).
// Une pièce d'identité se demande pour toute démarche faite pour la famille (v9_piece_identite_demarches.sql, 27/12) :
// démarches administratives, mariage, naissance, baptême, fonder un foyer, deuil, hospitalisation, emploi et stage,
// entreprise et financement, séjour et projet au village. Contrôle fait par la base (_demande_papiers : elle seule connaît le motif).
// MÊME règle qu'en base : _piece_interdite() (backoffice_fiches.sql, section 11). Le libellé est normalisé avant le test :
// minuscules, sans accents, points retirés (« R.I.B. » -> « rib »), autre ponctuation -> espace, lettres isolées recollées
// (« r i b »), puis une version sans aucun espace pour les expressions (« relevé d'identité bancaire » -> « identitebancaire »).

const MOTS = /\b(ribs?|iban|nir|secu|cpam|ameli)\b/;
const COLLE = new RegExp('(identitebancaire|relevesbancaires?|relevesdecompte|relevedecompte|coordonneesbancaires|ibanfr'
  + '|securitesociale|numerodesecu|vitale|carnetdesante'
  + '|medic|medecin|ordonnance|hospitalis|resultatsdanalyse|resultatdanalyse|analysesdesang|analysedesang|bilansanguin'
  + '|arretdetravail|arretmaladie|avisdarret|casier|motdepasse|codedacces|codeacces|codepin|codesecret|codeconfidentiel)');
const STATUT_MOTS = /\b(oqtf|ofpra|cnda|ofii|asile|apatrides?|religions?|religieux|religieuses?|confessions?|nationalites?|naturalisations?|regularisations?)\b/;
const STATUT_COLLE = new RegExp('(cartedesejour|cartesdesejour|titredesejour|titresdesejour|droitdesejour|autorisationdesejour|autorisationprovisoiredesejour'
  + '|visadelongsejour|cartederesident|cartesderesident|recepisse|prefecture|statutadministratif|situationadministrative'
  + '|statutdetranger|titredetranger|regularis|sanspapier|naturalis|demandedasile|demandeurdasile|droitdasile'
  + '|obligationdequitter|nationalit|religio)');
const DIAG_PERMIS = /(diagnosticsimmobiliers?|diagnosticimmobilier|diagnosticdeperformance|diagnosticsdeperformance|performanceenergetique|diagnostictechnique)/;

export function normaliserLibelle(libelle: string): { mots: string; colle: string } {
  const t = (libelle ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe').replace(/’/g, '').replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  return { mots: t.replace(/\b([a-z]) (?=[a-z]\b)/g, '$1'), colle: t.replace(/ /g, '') };
}

/** Vrai si la maison ne doit jamais demander ce document. */
/** Message commun (écrans « Demander une pièce », « Prochaine étape »). */
export const MESSAGE_PIECE_INTERDITE = 'La maison ne demande jamais ce document ni cette information (RIB, IBAN, numéro de sécurité sociale, casier judiciaire, document médical, mot de passe, titre de séjour, statut administratif, nationalité, religion).';

export function pieceInterdite(libelle?: string | null): boolean {
  if (!libelle) return false;
  const { mots, colle } = normaliserLibelle(libelle);
  return MOTS.test(mots) || COLLE.test(colle) || (/diagnostic/.test(colle) && !DIAG_PERMIS.test(colle))
    || STATUT_MOTS.test(mots) || STATUT_COLLE.test(colle);
}

/** Démarches pour lesquelles la base accepte une pièce d'identité (même liste que _demande_papiers). */
export const DEMARCHES_PIECE_IDENTITE = 'les démarches administratives, le mariage, la naissance, le baptême, fonder un foyer, le deuil, l’hospitalisation, l’emploi et le stage, l’entreprise et le financement, le séjour et le projet au village';

/** Message clair quand la base refuse une pièce d'identité (son ancien texte parle encore de « démarche de papiers »). */
export function clarifierRefusPiece(message: string): string {
  if (!/pi[eè]ce d.identit/i.test(message) || !/ne se demande que/i.test(message)) return message;
  return `La pièce d’identité n’a pas été demandée : pour ce type de demande, la base ne l’accepte pas. Elle est possible pour ${DEMARCHES_PIECE_IDENTITE}. Si la demande en relève, vérifiez son motif (ou son parcours), puis réessayez.`;
}
