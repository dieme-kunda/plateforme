// Dossier de la personne (back-office) : types du jsonb renvoyé par la base et petits outils d'affichage.
// La base décide de tout ce que chacun voit (dossier_personne, chercher_personne, liste_demandes_bo) :
// une rubrique absente du jsonb n'est jamais affichée, le front ne filtre rien lui-même.
// SQL : /home/claude/plateforme-migrations/backoffice_dossier.sql (+ BACKOFFICE_CONTRAT.md, qui fait foi).

export type NiveauDemande = 'aucun' | 'famille' | 'confidentiel' | 'resume' | 'supervision' | 'complet';

export type DroitsDossier = {
  registre?: boolean; finances?: boolean; contact?: boolean; sante?: boolean; commission?: boolean;
  supervision?: boolean; peut_noter?: boolean; peut_encaisser?: boolean;
};

export type IdentiteDossier = {
  personne_id: string; profil_id?: string; est_membre?: boolean;
  prenom?: string; nom?: string; nom_usage?: string; age?: number; mineur?: boolean;
  ville?: string; pays?: string; village?: string; numero_membre?: string; membre_depuis?: string;
  carte?: { statut?: string; valide?: boolean };
  activite?: string; classe?: string; etablissement?: string; besoins?: string[]; photo?: string;
  /** Diplôme ou formation : renvoyé seulement aux pôles Éducation et Entrepreneuriat (adresse_postale.sql). */
  formation?: string;
  telephone?: string; email?: string; decede?: boolean; saisi_par?: string; consentement_poles?: boolean;
};

export type MessageFil = { id?: string; le: string; qui?: string; interne?: boolean; de?: 'famille' | 'equipe' | 'systeme'; texte?: string };
export type PieceDossier = { id: string; nature?: string; libelle?: string; etat?: string; motif?: string; nom_fichier?: string; chemin?: string; le?: string };

export type DemandeDossier = {
  id: string; numero?: string; niveau: NiveauDemande; service?: string; pole_id?: string; pole?: string;
  statut: string; urgente?: boolean; sante?: boolean; created_at: string; updated_at?: string;
  personne_id?: string; en_retard?: boolean; referent_id?: string; referent?: string; objet?: string; motif?: string;
  auteur?: string; par_un_proche?: boolean; description?: string; reponses?: unknown;
  nb_messages?: number; dernier_echange?: { le: string; de: 'famille' | 'equipe' };
  pieces?: PieceDossier[]; nb_pieces?: number; fil?: MessageFil[];
};

export type MembreFoyer = { personne_id: string; prenom?: string; nom?: string; role?: string; age?: number; est_membre?: boolean; ouvrable?: boolean; dossiers_ouverts?: number; numero_membre?: string };
export type FoyerDossier = { foyer_id: string; mon_role?: string; membres: MembreFoyer[] };

export type ActiviteDossier = { evenement_id: string; titre?: string; le?: string; pole_id?: string; present?: boolean; annulee?: boolean; paye?: boolean; prix?: number; inscrit_par?: string };

export type FinancesDossier = {
  formule?: string; carte_jusquau?: string; cotisation_jusquau?: string; cotisation_a_jour?: boolean; virement_permanent_le?: string;
  paiements?: { id: string; numero_recu?: string; objet?: string; montant?: number; moyen?: string; sens?: string; le: string; depose?: boolean }[];
  en_ligne?: { objet?: string; montant?: number; statut?: string; echeances?: number; fin_echeancier?: string; le: string; pour?: string }[];
};

export type RapportSuivi = { id: string; le: string; type?: string; etat?: string; auteur?: string; demande_id?: string; prochaine_le?: string; fait?: string; pas_fait?: string; texte?: string };
export type NotePersonne = { id: string; le: string; pole_id?: string | null; auteur?: string; texte: string; sensible?: boolean; demande_id?: string };
export type EngagementsDossier = { fonction_bureau?: string; poles?: { pole_id: string; fonction: string }[]; benevole?: boolean; intervenant?: boolean; accompagnateur?: boolean; sorties_accompagnees?: number };
export type LigneChrono = { le: string; type: string; ref?: string; texte: string };

export type Dossier = {
  droits: DroitsDossier;
  identite: IdentiteDossier;
  dossiers?: DemandeDossier[];
  demandes_pour_proches?: DemandeDossier[];
  foyers?: FoyerDossier[];
  activites?: ActiviteDossier[];
  finances?: FinancesDossier;
  avenir?: { id: string; numero?: string; titre?: string; statut?: string; depose_le?: string }[];
  suivi?: RapportSuivi[];
  notes?: NotePersonne[];
  engagements?: EngagementsDossier;
  journal?: { le: string; qui?: string; action?: string; objet?: string; details?: unknown }[];
  chronologie?: LigneChrono[];
};

/** Une ligne de chercher_personne(p_q, p_limite). */
export type PersonneTrouvee = {
  personne_id: string; profil_id: string | null; prenom: string | null; nom: string | null; numero_membre: string | null;
  ville: string | null; age: number | null; telephone: string | null; est_membre: boolean; dossiers_ouverts: number; dossiers_total: number;
};

export const ROLES_FOYER: Record<string, string> = { responsable: 'Responsable du foyer', conjoint: 'Conjoint ou conjointe', enfant: 'Enfant', ascendant: 'Parent ou grand-parent', autre: 'Autre' };
export const FONCTIONS_BUREAU: Record<string, string> = { president: 'Président', vice_president: 'Vice-président', secretaire: 'Secrétaire', secretaire_adjoint: 'Secrétaire adjoint', tresorier: 'Trésorier', tresorier_adjoint: 'Trésorier adjoint' };
export const OUVERTES = ['nouvelle', 'prise_en_charge', 'en_cours'];
export const estOuverte = (statut?: string) => OUVERTES.includes(statut ?? '');

export const nomPersonne = (x?: { prenom?: string | null; nom?: string | null; nom_usage?: string | null } | null) =>
  (x ? [x.prenom, x.nom_usage || x.nom].filter(Boolean).join(' ') : '') || 'Sans nom';
export const prenomDe = (x?: { prenom?: string | null } | null) => (x?.prenom ?? '').trim().split(/\s+/)[0] || '';

/**
 * Adresse du dossier dans le back-office (#dossier/…) :
 *  - « <personne> » : fiche personne (membre ou proche sans compte) ;
 *  - « m/<profil> » : compte d'un membre (la base retrouve sa fiche personne) ;
 *  - suivi de « /<demande> » : la demande d'où l'on vient (mise en avant, bouton « Retour à la demande »).
 */
export function paramDossier(c: { personne?: string | null; profil?: string | null; demande?: string | null }): string | null {
  const base = c.personne ? c.personne : c.profil ? `m/${c.profil}` : null;
  return base ? `${base}${c.demande ? `/${c.demande}` : ''}` : null;
}
export function lireParamDossier(p?: string): { personne?: string; profil?: string; demande?: string } {
  const s = (p ?? '').split('/').filter(Boolean);
  if (s[0] === 'm') return { profil: s[1], demande: s[2] };
  return { personne: s[0], demande: s[1] };
}

/** Message d'erreur des RPC du dossier : une fonction absente (base pas encore mise à jour) est dite clairement. */
export function erreurDossier(e: { code?: string; message?: string } | null | undefined, repli: string) {
  const m = String(e?.message ?? '');
  if (e?.code === 'PGRST202' || e?.code === '42883' || /could not find the function|does not exist/i.test(m))
    return 'Cette partie du back-office attend la mise à jour de la base (dossier de la personne). Elle s’ouvrira dès que le président l’aura validée.';
  if (/non accessible|introuvable/i.test(m)) return 'Ce dossier n’est pas accessible avec vos droits, ou il n’existe plus.';
  return m && !/^[A-Z0-9]{5}$/.test(m) ? m : repli;
}
