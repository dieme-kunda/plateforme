// L'avocate de l'organisation (lot L2b) : vocabulaire partagé (espace membre, back-office).
// Aucun nom n'est écrit ici : tout vient du réglage (fonction avocate()), affiché seulement si « affiché » est activé.
import { createClient } from '@/lib/supabase/client';

export type Avocate = {
  affiche: boolean; moi?: boolean; prenom?: string | null; nom_exercice?: string | null; barreau?: string | null; titre?: string | null;
  presentation?: string | null; domaines?: string[] | null; modalites?: 'sur_demande' | 'creneaux'; creneaux?: string | null;
  transmission_contrats?: string | null; photo_url?: string | null; site_web?: string | null; instagram?: string | null; disponible?: boolean;
};
export type DemandeAvocat = {
  id: string; numero?: string | null; type: 'rdv' | 'contrat'; domaine?: string | null; type_contrat?: string | null; libelle: string;
  statut: string; creneau?: string | null; message_avocate?: string | null; jours?: string[]; moments?: string[];
  contact_mode?: string | null; contact?: string | null; proposee?: boolean; prenom?: string; nom?: string; cree_le: string; maj_le: string;
};

/** Lecture de la fiche de l'avocate ; repli propre si la base n'est pas encore à jour (rien n'est affiché). */
export async function lireAvocate(sb: ReturnType<typeof createClient>): Promise<Avocate> {
  const { data, error } = await sb.rpc('avocate');
  if (error || !data) return { affiche: false };
  return data as Avocate;
}

/** Nom affiché : « Jessica » ou « l'avocate de l'organisation » si le réglage n'est pas affiché. */
export const nomCourt = (a?: Avocate | null) => (a?.affiche && a.prenom ? a.prenom : 'l’avocate de l’organisation');
export const instagramUrl = (h?: string | null) => (h ? `https://www.instagram.com/${h.replace(/^@/, '')}/` : null);

/** Domaines du formulaire (président, 27/12 12 h 11). Jamais de « pénal » : la personne choisit « Autre » et en parle directement avec l'avocate. */
export const DOMAINES: [string, string][] = [
  ['entreprise', 'Création d’entreprise et affaires'], ['travail', 'Travail'], ['etrangers', 'Étrangers et nationalité'],
  ['famille', 'Famille (mariage, divorce, filiation)'], ['contrat', 'Contrat'], ['autre', 'Autre'],
];
export const CONTRATS: [string, string][] = [
  ['bail', 'Bail (location)'], ['travail', 'Contrat de travail'], ['achat', 'Achat ou vente'], ['pret', 'Prêt'], ['autre', 'Autre contrat'],
];
export const JOURS: [string, string][] = [['lundi', 'Lundi'], ['mardi', 'Mardi'], ['mercredi', 'Mercredi'], ['jeudi', 'Jeudi'], ['vendredi', 'Vendredi'], ['samedi', 'Samedi']];
export const MOMENTS: [string, string][] = [['matin', 'Le matin'], ['apres_midi', 'L’après-midi'], ['soir', 'Le soir']];
export const CONTACTS: [string, string][] = [['appel', 'Par téléphone'], ['message', 'Par message (SMS, WhatsApp)'], ['email', 'Par e-mail']];

export const STATUTS_AVOCAT: Record<string, { l: string; ton: string; d: string }> = {
  proposee: { l: 'À confirmer', ton: 'att', d: 'Le pôle Juridique vous propose ce rendez-vous : indiquez vos disponibilités pour l’envoyer.' },
  demandee: { l: 'Envoyée', ton: 'att', d: 'L’avocate a reçu votre demande. Elle vous répondra directement.' },
  creneau_propose: { l: 'Créneau proposé', ton: 'att', d: 'L’avocate vous propose un rendez-vous : dites-lui s’il vous convient.' },
  acceptee: { l: 'Acceptée', ton: 'ok', d: 'L’avocate a accepté. Elle vous contacte comme vous l’avez choisi.' },
  orientee: { l: 'Orientée', ton: '', d: 'L’avocate vous a orienté vers un autre interlocuteur.' },
  close: { l: 'Close', ton: '', d: 'Cette demande est terminée.' },
  annulee: { l: 'Annulée', ton: '', d: 'Vous avez annulé cette demande.' },
};
export const ouverte = (s: string) => ['proposee', 'demandee', 'creneau_propose', 'acceptee'].includes(s);
export const libListe = (l: [string, string][], v?: string[] | null) => (v ?? []).map((k) => l.find(([c]) => c === k)?.[1] ?? k).join(', ');

/* ---- Inclus pour les membres / Prestation de l'avocate (décision du président, 27/12 11 h 35) ---- */
export const INCLUS: string[] = [
  'Comprendre un courrier, un droit, une démarche',
  'Être orienté vers le bon organisme (CAF, ADIL, point-justice…)',
  'Aide pour remplir un dossier : CAF, retraite, logement, papiers',
  'Permanences, fiches pratiques et conseils',
];
export const PRESTATION: string[] = [
  'Être défendu ou représenté (tribunal, procédure)',
  'Divorce, séparation, garde des enfants',
  'Faire valoir vos droits face à un employeur, un propriétaire, une administration',
  'Faire rédiger ou relire un contrat (bail, travail, achat, prêt)',
];

/** Garde-fous affichés au moment de demander (à faire valider par l'avocate). Aucun tarif, aucune promesse de gratuité. */
export const GARDE_FOUS: string[] = [
  'L’avocate facture directement la famille. Ses honoraires font l’objet d’une convention d’honoraires entre elle et vous, présentée avant tout engagement. L’organisation ne perçoit rien.',
  'Vous restez libre de choisir un autre avocat.',
  'Si l’autre partie est aussi de la famille (par exemple un divorce entre deux membres), l’avocate ne peut pas défendre les deux : elle orientera l’une des deux personnes vers un confrère.',
];
export const NE_PAS_RACONTER = 'Ne racontez pas votre affaire ici : vous en parlerez directement avec l’avocate.';
