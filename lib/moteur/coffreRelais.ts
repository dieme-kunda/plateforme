// Pièces d'une aide côté équipe, et le pôle relais (décision du président du 31/12, lot coffre_relais) : le pôle qui reçoit une aide
// en relais ouvre les pièces de CETTE aide, après avoir signé l'engagement de confidentialité. La base décide (coffre_ouvrir,
// espace_moteur) ; l'écran ne fait que montrer le bon geste. Règles pures (testées par coffreRelais.test.ts).

type Ligne = { aide_id: string; ligne_id: string; piece_id?: string | null; [k: string]: unknown };
type Piece = { id?: string; aide_id?: string | null; ligne_id?: string | null; remplacee?: boolean | null; created_at?: string | null; [k: string]: unknown };

/** Chaque ligne du dossier reçoit la pièce non remplacée de SA ligne (même aide, même ligne) quand la base ne donne pas `piece_id`
 *  (espace_moteur ne le donne pas : sans cela, « Voir » ne s'affichait jamais sur une ligne reçue). La plus récente fait foi. */
export function lignesAvecPiece<L extends Ligne>(lignes: L[], pieces: Piece[]): L[] {
  return lignes.map((l) => {
    if (l.piece_id) return l;
    const p = pieces
      .filter((x) => x.aide_id === l.aide_id && x.ligne_id === l.ligne_id && !x.remplacee)
      .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
    return p?.id ? { ...l, piece_id: p.id } : l;
  });
}

/** Ce que l'écran propose pour les pièces d'une aide : les ouvrir, signer d'abord l'engagement, ou rien.
 *  Pôle relais : ce que dit espace_moteur (coffre 'relais' ou 'engagement').
 *  Accompagnante et direction (essai du 31/12, B1) : espace_moteur ne dit pas si l'engagement est signé ; l'écran le lit comme le
 *  panneau « Coffre » (coffre_contenu : acces 'equipe' | 'engagement' | 'aucun'), passé en `coffreLu`. 'engagement' : signer
 *  d'abord (sans signature, la base ne donne même pas la liste des pièces du coffre). Lecture absente ou en échec : les boutons,
 *  la base contrôle à chaque ouverture. */
export function accesPiecesAide(e: { niveau: string; coffre?: string | null }, coffreLu?: string | null): 'ouvrir' | 'signer' | 'aucun' {
  if (e.niveau === 'relais') return e.coffre === 'relais' ? 'ouvrir' : e.coffre === 'engagement' ? 'signer' : 'aucun';
  if (e.niveau !== 'suivi' && e.niveau !== 'presidence_sante') return 'aucun';
  return coffreLu === 'engagement' ? 'signer' : 'ouvrir';
}

/** Les pièces d'une aide (jamais celles d'une autre aide du fil). */
export function piecesDeLAide<P extends Piece>(pieces: P[], aide: string): P[] {
  return pieces.filter((x) => x.aide_id === aide);
}

export const PHRASE_ENGAGEMENT_RELAIS =
  'Votre pôle suit cette aide en relais : vous pouvez ouvrir ses papiers, et seulement ceux-là, après avoir signé l’engagement de confidentialité ci-dessous. Chaque ouverture est notée : la famille voit qui a ouvert ses papiers, et quand.';

/** L'accompagnante (ou la direction) qui n'a pas encore signé l'engagement : pourquoi « Voir » n'est pas là, et comment l'avoir. */
export const PHRASE_ENGAGEMENT_SUIVI =
  'Des papiers de cette demande sont au coffre. Pour les voir, signez une fois l’engagement de confidentialité ci-dessous : « Voir » et « Télécharger » apparaissent aussitôt. Chaque ouverture est notée : la famille voit qui a ouvert ses papiers, et quand.';
