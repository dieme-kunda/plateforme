// Règle unique du double accord (fin1_droits_double_accord.sql), côté écran : qui doit encore accorder, et si la personne
// connectée peut le faire. La base décide toujours (decider_sortie) ; l'écran ne montre que les boutons qu'elle acceptera.
//  - Deux accords (au profit d'une famille, ou à partir du seuil) : une personne de la présidence ET la trésorière.
//    L'accord de celui qui propose compte pour son rôle ; personne ne donne les deux.
//  - Une petite dépense sans famille : un accord de la trésorière ou de la présidence, jamais de celui qui l'a saisie.

export type Place = 'presidence' | 'tresorerie' | null;
export type Attente = 'presidence' | 'tresorerie' | 'presidence_tresorerie' | 'une' | null;

/** Place d'une fonction au bureau dans le double accord. */
export const placeArgent = (fonction?: string | null): Place =>
  fonction === 'president' || fonction === 'vice_president' ? 'presidence'
    : fonction === 'tresorier' || fonction === 'tresorier_adjoint' ? 'tresorerie' : null;

export type Sortie = {
  enAttente: boolean;             // pas encore décidée, refusée ni annulée
  double: boolean;                // deux accords exigés
  propose?: string | null;        // qui a proposé (ou saisi)
  presidence?: string | boolean | null; // accord de la présidence (identifiant, ou vrai/faux quand la base ne donne pas l'identifiant)
  tresorerie?: string | boolean | null;
};

export function attenteDe(s: Sortie): Attente {
  if (!s.enAttente) return null;
  if (!s.double) return 'une';
  if (!s.presidence && !s.tresorerie) return 'presidence_tresorerie';
  if (!s.presidence) return 'presidence';
  if (!s.tresorerie) return 'tresorerie';
  return null;
}

/** La personne connectée peut-elle accorder (et refuser) cette sortie ? */
export function peutDecider(s: Sortie, moi: { id?: string | null; fonction_bureau?: string | null }): boolean {
  const place = placeArgent(moi.fonction_bureau);
  if (!s.enAttente || !place || !moi.id || s.propose === moi.id) return false;
  if (s.presidence === moi.id || s.tresorerie === moi.id) return false;
  if (!s.double) return true;
  return place === 'presidence' ? !s.presidence : !s.tresorerie;
}

const NOM: Record<string, string> = { presidence: 'la présidence', tresorerie: 'la trésorière' };

/** Phrase d'état : « En attente de l'accord de la présidence », précédée, pour qui a proposé, de ce que vaut sa proposition. */
export function texteAttente(s: Sortie, moi: { id?: string | null; fonction_bureau?: string | null }): string {
  const a = attenteDe(s);
  if (!a) return '';
  const lui = a === 'une' ? 'En attente d’un accord (la trésorière ou la présidence)'
    : a === 'presidence_tresorerie' ? 'En attente de l’accord de la présidence et de la trésorière'
    : `En attente de l’accord de ${NOM[a]}`;
  if (s.propose && s.propose === moi.id) {
    const p = placeArgent(moi.fonction_bureau);
    if (s.double && p && (p === 'presidence' ? s.presidence : s.tresorerie)) return `Votre proposition vaut l’accord de ${p === 'presidence' ? 'la présidence' : 'la trésorerie'}. ${lui}.`;
    return `Vous l’avez proposée. ${lui}.`;
  }
  return `${lui}.`;
}
