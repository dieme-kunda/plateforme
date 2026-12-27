// Courrier avec l'extérieur (lot L13) : types et petits outils partagés par les écrans du back-office et de la famille.
export type PieceCourrier = { id?: string; chemin?: string; nom: string; taille?: number | null; type?: string | null };
export type MessageCourrier = {
  id: string; sens: 'sortant' | 'entrant'; statut: 'brouillon' | 'a_envoyer' | 'envoye' | 'echec' | 'recu' | 'a_trier' | 'ecarte';
  service_nom?: string | null; de_nom?: string | null; de_adresse?: string | null; a_adresses?: string[] | null;
  objet?: string | null; corps?: string | null; tri?: string | null; erreur?: string | null; le: string;
  lu?: boolean; transmis?: boolean; par?: string | null; pieces: PieceCourrier[];
};
export type FilCourrier = {
  demande_id: string; numero: string; pole_id: string; sante: boolean; ouverte: boolean; accord: boolean;
  accord_note?: { le: string; moyen: string; par?: string | null } | null;
  adresse_dossier: string | null; expediteur: { nom: string; email: string; a_trier: string };
  messages: MessageCourrier[]; pieces_dossier: { id: string; nom: string; fichier?: string | null; nature?: string; taille?: number | null; etat?: string }[];
};
export type Contact = { id: string; source: 'carnet' | 'service'; nom: string; type: string; email: string; statut: string };

export const TYPES_CONTACT: [string, string][] = [
  ['caf', 'CAF'], ['prefecture', 'Préfecture'], ['consulat', 'Consulat'], ['mairie', 'Mairie'], ['notaire', 'Notaire'],
  ['france_travail', 'France Travail'], ['impots', 'Impôts'], ['bailleur', 'Bailleur'], ['ecole', 'École'], ['tribunal', 'Tribunal'],
  ['avocat', 'Avocat'], ['assurance_maladie', 'Assurance maladie'], ['hopital', 'Hôpital'], ['mdph', 'MDPH'], ['autre', 'Autre service'],
];
/** Types de services de santé : seulement depuis le pôle Solidarité (la base refuse aussi). */
export const TYPES_SANTE = new Set(['assurance_maladie', 'hopital', 'mdph']);
export const libType = (t?: string | null) => TYPES_CONTACT.find(([k]) => k === t)?.[1] ?? 'Service';

export const MOYENS_ACCORD: [string, string][] = [
  ['telephone', 'Par téléphone'], ['echanges', 'Dans les échanges du dossier'], ['sur_place', 'Sur place, à la permanence'], ['ecrit', 'Par écrit'],
];
export const libMoyen = (m?: string | null) => MOYENS_ACCORD.find(([k]) => k === m)?.[1]?.toLowerCase() ?? '';

export const TRI: Record<string, string> = {
  jeton: 'rangé par l’adresse du dossier', numero: 'rangé par le numéro DOS', expediteur: 'rangé par l’expéditeur', manuel: 'rangé à la main',
};

export function taille(n?: number | null) {
  if (!n) return '';
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  return `${(n / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

/** Erreur de la base → phrase pour l'équipe (les fonctions SQL écrivent déjà en français simple). */
export function erreurCourrier(e: { message?: string; code?: string; hint?: string } | null | undefined, repli = 'Rien n’est parti. Vérifiez la connexion, puis réessayez.') {
  if (!e) return repli;
  if (e.code === 'PGRST202' || e.code === '42883') return 'Le courrier extérieur n’est pas encore installé dans la base.';
  const m = (e.message ?? '').replace(/^.*ERROR:\s*/, '').trim();
  return /^[A-ZÀ-Ü]/.test(m) && !/permission denied|violates|syntax/i.test(m) ? m : repli;
}
export const absente = (e?: { code?: string } | null) => !!e && (e.code === 'PGRST202' || e.code === '42883');
