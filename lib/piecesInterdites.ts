// Pièces que la maison ne demande jamais — coffre_pieces.sql (décision du président, 29/12 : « recevoir, mais contrôlé »).
// RIB, IBAN, attestation de sécurité sociale / carte Vitale, titre de séjour, récépissé, documents de préfecture, nationalité…
// SE DEMANDENT désormais : ils vont au coffre de la demande (référent et responsable du pôle, ou à défaut son adjoint, seulement, ouvertures journalisées,
// effacement après la clôture). Restent refusés : casier judiciaire (interdit aux associations, même avec accord), mot de passe
// ou code, religion, numéro / code de carte bancaire, et hors demande de santé les documents médicaux.
// MÊME règle qu'en base : _coffre_piece_refusee(libelle, sante). Le libellé est normalisé avant le test :
// minuscules, sans accents, points retirés (« R.I.B. » -> « rib »), autre ponctuation -> espace, lettres isolées recollées
// (« r i b »), puis une version sans aucun espace pour les expressions.

const REFUS_COLLE = /(casier|motdepasse|codedacces|codeacces|codepin|codesecret|codeconfidentiel|cryptogramme|numerodecarte|cartebancaire|cartedecredit|cartebleue)/;
const REFUS_MOTS = /\b(religions?|religieux|religieuses?|confessions?|cvv)\b/;
const MEDICAL = /(medic|medecin|ordonnance|hospitalis|resultatsdanalyse|resultatdanalyse|analysesdesang|analysedesang|bilansanguin|arretdetravail|arretmaladie|avisdarret|carnetdesante)/;
const DIAG_PERMIS = /(diagnosticsimmobiliers?|diagnosticimmobilier|diagnosticdeperformance|diagnosticsdeperformance|performanceenergetique|diagnostictechnique)/;

export function normaliserLibelle(libelle: string): { mots: string; colle: string } {
  const t = (libelle ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe').replace(/’/g, '').replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  return { mots: t.replace(/\b([a-z]) (?=[a-z]\b)/g, '$1'), colle: t.replace(/ /g, '') };
}

/** Message commun (écrans « Demander une pièce », « Prochaine étape »). */
export const MESSAGE_PIECE_INTERDITE = 'La maison ne demande jamais ce document : casier judiciaire, mot de passe ou code, religion, numéro de carte bancaire, ni (hors demande de santé) document médical. Un RIB, une carte Vitale ou un titre de séjour peuvent être demandés : ils vont au coffre.';

/** Vrai si la maison ne doit jamais demander ce document. `sante` : demande du pôle Solidarité (les documents médicaux y sont permis). */
export function pieceInterdite(libelle?: string | null, opts: { sante?: boolean } = {}): boolean {
  if (!libelle) return false;
  const { mots, colle } = normaliserLibelle(libelle);
  return REFUS_COLLE.test(colle) || REFUS_MOTS.test(mots)
    || (!opts.sante && (MEDICAL.test(colle) || (/diagnostic/.test(colle) && !DIAG_PERMIS.test(colle))));
}

/** Démarches pour lesquelles la base accepte une pièce d'identité (même liste que _demande_papiers). */
export const DEMARCHES_PIECE_IDENTITE = 'les démarches administratives, le mariage, la naissance, le baptême, fonder un foyer, le deuil, l’hospitalisation, l’emploi et le stage, l’entreprise et le financement, le séjour et le projet au village';

/** Message clair quand la base refuse une pièce d'identité (son ancien texte parle encore de « démarche de papiers »). */
export function clarifierRefusPiece(message: string): string {
  if (!/pi[eè]ce d.identit/i.test(message) || !/ne se demande que/i.test(message)) return message;
  return `La pièce d’identité n’a pas été demandée : pour ce type de demande, la base ne l’accepte pas. Elle est possible pour ${DEMARCHES_PIECE_IDENTITE}. Si la demande en relève, vérifiez son motif (ou son parcours), puis réessayez.`;
}
