// « Les talents de la famille » (coups_de_main.sql, 30/12) : le nom de la rubrique et les textes fixes, en un seul endroit.
// Les textes marqués À VALIDER attendent la relecture de Maître Afula avant l'ouverture aux familles.

/** Le nom de la rubrique : changer ici change le menu, le titre et les liens. */
export const TALENTS = {
  menu: 'Talents',
  titre: 'Les talents de la famille',
  description: 'Ce que chacun sait faire : bricolage, plats, garde d’enfants, cours… Solliciter un membre de la famille.',
  moi: 'Ce que je sais faire',
} as const;

export type Groupe = 'maison' | 'famille' | 'savoirs' | 'services' | 'autre';
export const GROUPES_TALENTS: [Groupe, string][] = [
  ['maison', 'Maison et bricolage'],
  ['famille', 'Famille et maison'],
  ['savoirs', 'Savoirs'],
  ['services', 'Services'],
];
export const MANIERES: [string, string][] = [['gratuit', 'Gratuitement'], ['participation', 'Contre participation (à voir entre vous)']];
export const ZONES: [string, string][] = [['ville', 'Près de chez moi'], ['distance', 'À distance'], ['les_deux', 'Les deux']];
/** Talents où l'on précise (langue, matière, instrument…) ; métier et « autre » ont leur propre champ. */
export const AVEC_PRECISION: Record<string, string> = { langues: 'Quelle langue ?', cours: 'Quelle matière ?', musique: 'Quel instrument ?', sport: 'Quel sport ?' };

export type RefTalent = { code: string; groupe: Groupe; libelle: string; phrase: string; ordre: number; interdit_mineur: boolean };
export type MonTalent = { id?: string; code: string; precision?: string | null; maniere: string; zone: string; statut?: string; motif?: string | null };
export type CarteTalent = {
  id: string; prenom: string; initiale: string | null; lien: string; ville: string | null; mineur: boolean; via_parent: boolean; mon_enfant: boolean;
  talents: { id: string; code: string; libelle: string; precision: string | null; maniere: string; zone: string; cherche: boolean }[];
};

export const zoneTexte = (zone: string, ville?: string | null) =>
  zone === 'distance' ? 'À distance' : zone === 'les_deux' ? `${ville ? `À ${ville}` : 'Près de chez lui'} et à distance` : ville ? `À ${ville}` : 'Près de chez lui';

/* ---------------------------------------------------------------- Textes fixes (écrits par la maison, pas par une IA) */
/** Sous « Solliciter », à chaque mise en relation. */
export const LIGNE_DON = 'La maison vous met en relation. En échange, un petit don du montant que vous voulez (1 €, 2 €, 3 €…) l’aide à continuer.';
/** Mention en pied de rubrique. À VALIDER par Maître Afula. */
export const MENTION_ACCORD = 'La maison met en relation ; l’accord, l’assurance et la déclaration des revenus restent entre vous.';
/** Rappel neutre sur la garde d'enfants. À VALIDER par Maître Afula. */
export const MENTION_GARDE = 'Bon à savoir : garder des enfants chez soi de façon régulière et contre de l’argent peut demander un agrément (assistante maternelle) auprès du département. Un coup de main ponctuel en famille n’est pas concerné.';
/** Message pré-rempli : la personne le relit et le change avant l'envoi. */
export function messagePrerempli(c: CarteTalent, libelle: string, monPrenom?: string | null) {
  const signe = monPrenom ? `\n${monPrenom}` : '';
  if (c.via_parent) return `Bonjour, je vous écris depuis « ${TALENTS.titre} ». ${c.prenom} propose « ${libelle} ». Avec votre accord, est-ce qu’il ou elle pourrait nous aider ? Merci !${signe}`;
  return `Bonjour ${c.prenom}, je vous écris depuis « ${TALENTS.titre} » : vous proposez « ${libelle} ». Est-ce que vous pourriez m’aider ? Dites-moi quand cela vous arrange. Merci !${signe}`;
}
export const MOTIFS_SIGNALEMENT: [string, string][] = [
  ['faux', 'Ce n’est pas vrai'], ['arnaque', 'Arnaque ou vente'], ['mineur', 'Un enfant est concerné'], ['blessant', 'Blessant'], ['autre', 'Autre raison'],
];
