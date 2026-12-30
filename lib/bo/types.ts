// Socle du nouveau back-office (bo1_socle.sql) : types des données renvoyées par les fonctions de la base.
// La base décide ; l'écran suit. Aucun calcul de droit ou de « prochaine chose » côté écran.
// Contrat complet : /home/claude/acteurs/BO-REFONTE/CONTRAT-SOCLE.md

export type Uuid = string;
export type Horodatage = string; // ISO 8601
export type Jour = string;       // AAAA-MM-JJ

/** Clé du code couleur (table bo_types) : une couleur + une icône + un mot. */
export type TypeChose = 'urgence' | 'point_suivi' | 'rdv' | 'orienter' | 'relais' | 'mobiliser' | 'lire' | 'expliquer';

/** Les 3 états d'une demande. */
export type EtatDemande = 'recue' | 'suivie' | 'terminee';
/** « C'est à qui ». */
export type CestA = 'nous' | 'famille' | 'pole' | 'organisme';
export type Issue = 'reglee' | 'orientee' | 'sans_nouvelles' | 'annulee' | 'hors_champ';
export type Niveau = 'complet' | 'supervision' | 'resume';

export type RegleProchaine =
  | 'urgence_sans_contact' | 'sans_referent' | 'plan_a_valider' | 'famille_a_repondu' | 'prefere_appel' | 'premiere_reponse'
  | 'famille_bloquee' | 'point_du_jour' | 'famille_a_avance' | 'tache_due' | 'tout_regle' | 'attente_relais'
  | 'attente_organisme' | 'tache_a_venir' | 'attente_famille' | 'sans_date' | 'terminee'
  /** demandes_defauts : un message relu la nuit attend 8 h (rien à refaire). */
  | 'message_programme';

export type EtatBesoin = 'a_traiter' | 'en_cours' | 'regle' | 'oriente' | 'abandonne';
export type ResultatBesoin = 'abouti_aide' | 'fait_seule' | 'regle' | 'oriente_ailleurs' | 'plus_besoin' | 'pas_abouti';
export type EtatDemarche = 'a_faire' | 'en_cours' | 'fait' | 'bloque' | 'plus_tard';
export type TypeAccompagnement = 'expliquer' | 'orienter' | 'point_suivi' | 'mobiliser' | 'relais' | 'rdv' | 'appel' | 'deplacement';
export type EtatAccompagnement = 'propose' | 'si_besoin' | 'a_faire' | 'fait' | 'annule';
export type StatutRelais = 'envoye' | 'accepte' | 'pas_possible' | 'fait';
export type NiveauOrientation = 'informer' | 'diriger' | 'accompagner' | 'faire_avec';
export type ResultatTache = 'fait' | 'en_attente' | 'accorde' | 'refuse' | 'non_eligible' | 'delai_trop_long' | 'injoignable'
  | 'coordonnees_fausses' | 'personne_refuse' | 'sans_objet';
export type ResultatAppel = 'jointe' | 'pas_jointe' | 'message_laisse';
export type BonneNouvelle = 'presentations' | 'date_mariage' | 'mariage' | 'naissance' | 'bapteme' | 'resultat';
export type EtatAnnonce = 'demandee' | 'a_relire' | 'validee' | 'publiee' | 'retiree';
export type ObjetAccord = 'partage_pole' | 'annonce' | 'temoignage' | 'appel_service' | 'prevenir_anciens';
export type MoyenAccord = 'appel' | 'ecrit' | 'sur_place' | 'espace';
export type ResultatBilan = 'regle' | 'en_partie' | 'confie' | 'pas_abouti' | 'plus_besoin';
export type Avis = 'content' | 'moyen' | 'pas_content';
export type NatureTemps = 'accompagnement' | 'reponse_ecrite' | 'permanence_deces' | 'permanence' | 'bureau' | 'forum' | 'autre' | 'cours' | 'sortie';
export type StatutTemps = 'compte' | 'a_valider' | 'valide' | 'refuse';
export type NatureFrais = 'transport' | 'impression' | 'fournitures' | 'repas' | 'telephone' | 'autre';
export type StatutFrais = 'en_attente' | 'ticket_demande' | 'valide' | 'rembourse' | 'refuse';
export type TypeJournal = 'recue' | 'prise' | 'confiee' | 'besoin' | 'demarche' | 'point' | 'point_manque' | 'aide' | 'relais'
  | 'orientation' | 'message_envoye' | 'reponse_famille' | 'annonce' | 'bilan' | 'avis' | 'temoignage' | 'etat' | 'plan';
export type GroupeListe = 'urgent' | 'heure_fixe' | 'points_du_jour' | 'bloquees' | 'ont_avance' | 'a_nous' | 'pour_la_maison'
  | 'plus_tard' | 'a_prendre' | 'terminees'
  /** qui_fait_quoi : sans référent depuis plus de 24 h (direction du pôle ; 48 h : présidence) */
  | 'sans_referent';
export type VueListe = 'a_moi' | 'mon_pole' | 'a_prendre' | 'toutes' | 'terminees';
export type BlocReponse = 'salutation' | 'ouverture' | 'dit' | 'nous_faisons' | 'vous_faites' | 'prochain_contact' | 'corps' | 'signature';
export type ModeleReponse = 'bo:accuse' | 'bo:appelez-moi' | 'bo:recapitulatif' | 'bo:pas-joint' | 'bo:document' | 'bo:relance-douce'
  | 'bo:relance-2' | 'bo:orientation' | 'bo:relais' | 'bo:bonne-nouvelle' | 'bo:cloture' | 'bo:sans-nouvelles' | 'bo:hors-champ';

export type Personne = { id: Uuid; prenom: string | null };

/** Masquage des petits nombres : `valeur` vaut null sous le seuil, `texte` dit « moins de 3 ». */
export type Masque = { valeur: number | null; texte: string } | null;

// ---------- La prochaine chose ----------
export type CompteElle = { total: number; faites: number; en_cours: number; bloquees: number; bloquee?: string | null };
export type CompteNous = { a_faire: number; faites: number; proposees: number; en_retard: number; prochaine?: string | null };

export type ProchaineChose = {
  demande_id: Uuid; numero: string; etat: EtatDemande; etat_mot: string; suivie_par: Personne | null;
  urgent: boolean; deuil: boolean; elle_doit: CompteElle; nous_devons: CompteNous;
  regle: RegleProchaine; titre: string; raison: string | null; bouton: string; type: TypeChose;
  c_est_a: CestA | null; c_est_a_mot: string | null; cible_id?: Uuid | null; echeance?: Horodatage | null; en_retard_jours?: number | null;
  /** presidence_prendre : la base dit si la personne connectée peut la prendre (« Je m'en occupe ») et la confier.
   *  Absent (base d'avant) : l'écran fait comme avant. */
  peut_prendre?: boolean; peut_confier?: boolean;
  /** qui_fait_quoi : LA règle « qui doit agir » (mêmes mots que la famille), depuis quand elle attend, quand la famille a écrit */
  qui_agit?: QuiAgit; attente_h?: number; famille_a_ecrit_le?: Horodatage;
};

/** qui_fait_quoi : un rendez-vous tel que la famille le lit (« Yaya passe vous voir demain à 14 h, Champigny »). */
export type ModeRendezVous = 'appel' | 'visite' | 'visio' | 'sur_place';
export type RendezVous = { id: Uuid; type: TypeAccompagnement; mode: ModeRendezVous; le: Horodatage; jour: string; heure: string;
  qui?: string; role?: string; lieu?: string; libelle?: string; objet?: string; phrase: string };
/** qui_fait_quoi : qui doit agir (_qui_agit), calculé par la base sur l'état réel. */
export type QuiAgit = {
  cote: 'personne' | 'famille' | 'pole' | 'maison' | null;
  /** ce que lit la famille : « Personne ne l'a encore prise », « À vous de jouer », « Nous nous en occupons »… */
  famille?: string; equipe?: string; detail?: string; depuis?: string; attente_h?: number;
  echeance?: Horodatage; echeance_mots?: string; en_retard?: boolean; rendez_vous?: RendezVous;
  accompagnant?: string; role?: string; du_role?: string; pole_nom?: string; tache?: string;
  relance?: { possible: boolean; des: Horodatage; des_mots?: string };
};

// ---------- La fiche d'une demande ----------
export type Demarche = {
  id: Uuid; besoin_id: Uuid; ordre: number; libelle: string; comment_faire?: string; a_dire?: string; ne_rien_noter?: string;
  question?: string; options?: string[]; reponse?: string; etat: EtatDemarche; bloque_motif?: string; guichet?: string; lien?: string;
  bonne_nouvelle?: BonneNouvelle; coche_le?: Horodatage; coche_source?: 'famille' | 'equipe' | 'point'; coche_par?: string;
  fiche?: { cle: string; titre: string; lien: string };
  service?: { id: Uuid; nom: string; telephone?: string; site?: string; adresse?: string; horaires?: string; a_apporter?: string[] };
  visible_famille?: boolean;
  annonce?: { id: Uuid; etat: EtatAnnonce };   // espace famille seulement
};

export type Accompagnement = {
  id: Uuid; besoin_id?: Uuid; type: TypeAccompagnement; libelle: string; etat: EtatAccompagnement;
  responsable?: Personne; echeance?: Horodatage; pole_relais?: string; relais_statut?: StatutRelais; fait_le?: Horodatage;
  // niveau « complet » seulement :
  detail?: string; libelle_famille?: string; visible_famille?: boolean; condition?: string; creneau?: string; question?: string;
  fiche_cle?: string; service?: { id: Uuid; nom: string }; niveau_orientation?: NiveauOrientation; retour_prevu_le?: Jour;
  pole_relais_nom?: string; relais_reponse?: string; relais_motif?: string; lieu?: string; rdv_le?: Horodatage;
  exceptionnel_motif?: string; personnes?: number; duree_min?: number; resultat?: ResultatTache; compte_rendu?: string;
  fait_par?: string; proposee?: boolean; en_retard?: boolean;
  /** qui_fait_quoi : rendez-vous planifié (appel, visite, visio, sur place) */
  mode?: ModeRendezVous;
};

export type Besoin = {
  id: Uuid; cle: string; libelle: string; sous_titre?: string; etat: EtatBesoin; regle_quand: string; a_savoir?: string;
  a_la_maison: boolean; resultat?: ResultatBesoin; progression: { faites: number; total: number };
  demarches?: Demarche[];            // absent en lecture restreinte
  accompagnement: Accompagnement[];
  annonces?: { id: Uuid; nature: BonneNouvelle; etat: EtatAnnonce; publiee_le?: Horodatage }[];
};

export type LigneChronologie = { le: Horodatage; type: TypeJournal; acteur: 'famille' | 'equipe' | 'systeme'; qui?: string; resume: string; objet_id?: Uuid };

export type PointSuivi = { id: Uuid; le: Horodatage; resultat: ResultatAppel; essai: number; duree_min: number | null; phrase: string | null;
  aide: string | null; par: string | null; prochain_point_le: Horodatage | null };

export type Bilan = {
  id: Uuid; demande_id: Uuid; resultat: ResultatBilan; issue: Issue | null; chiffres: ChiffresDemande; chiffres_corriges: boolean;
  personnes_aidees: number | null; phrase: string | null; ce_qu_on_retient: string | null; histoire_proposee: boolean;
  premiere_reponse_h: number | null; avis: Avis | null; avis_le: Horodatage | null; avis_mot: string | null; clos_le: Horodatage;
};

export type FicheDemande = {
  niveau: Niveau;
  demande: { id: Uuid; numero: string; motif: string; service_id: string; pole_id: string; pole_nom: string; urgente: boolean; sante: boolean;
    deuil: boolean; deuil_dossier_id?: Uuid; created_at: Horodatage; statut: string; issue?: Issue; premiere_reponse_le?: Horodatage;
    objectif_h: number; canal_prefere?: 'appel' | 'message'; creneau_prefere?: string };
  personne: { prenom: string | null; profil_id?: Uuid; ville?: string; aine?: boolean; pour?: string };
  pastilles: { prefere_appel: boolean; coche_elle_meme: boolean; partage_poles: boolean };
  prochaine: ProchaineChose;
  besoins: Besoin[];
  hors_besoin: Accompagnement[];
  chronologie: LigneChronologie[];
  // complet seulement
  dit?: string; reponses?: Record<string, unknown>; description?: string | null; points?: PointSuivi[];
  accords?: { objet: ObjetAccord; precision?: string; moyen: MoyenAccord; donne_le: Horodatage }[];
  bilan?: Bilan | null;
  /** demandes_defauts : messages relus la nuit, qui partent à 8 h (modifiables, annulables). */
  programmes?: MessageProgramme[];
  /** demandes_defauts : ce qui est parti AVEC les messages (carte sous le message). */
  objets?: ObjetJoint[];
  // lecture restreinte seulement
  echanges?: string;
};

/** demandes_defauts : un objet joint à un message (guide de famille, fiche démarche, service). */
export type ObjetJoint = { message_id?: Uuid; accompagnement_id?: Uuid; type: 'guide' | 'fiche' | 'service'; ref: string; titre: string;
  detail?: { nom?: string; adresse?: string; horaires?: string; telephone?: string; site?: string; a_apporter?: string[] } };
export type GuideFamille = { cle: string; titre: string; intro?: string; a_savoir?: string; version: number; maj_le: Horodatage;
  etapes: { n: number; titre: string; comment_faire?: string; a_dire?: string; a_noter?: string }[] };
export type MessageProgramme = { id: Uuid; contenu: string; part_le: Horodatage; cree_le: Horodatage; par: string | null; a_moi: boolean;
  peut_modifier: boolean; objets: ObjetJoint[] };

// ---------- Liste et Ma journée ----------
export type LigneDemande = {
  demande_id: Uuid; numero: string; prenom: string | null; pour?: string; motif: string; ville?: string; pole_id: string; pole_nom: string;
  etat: EtatDemande; etat_mot: string; suivie_par: Personne | null; c_est_a: CestA | null; c_est_a_mot: string | null; elle_doit: CompteElle;
  prochaine: { regle: RegleProchaine; type: TypeChose; titre: string; raison?: string; bouton: string; cible_id?: Uuid; echeance?: Horodatage;
    /** presidence_prendre (voir ProchaineChose) */ peut_prendre?: boolean; peut_confier?: boolean };
  urgent: boolean; /** bo2 : un deuil (le mot « Deuil » plutôt que « Urgent ») */ deuil?: boolean; en_retard_jours?: number; groupe: GroupeListe; cree_le: Horodatage;
  /** qui_fait_quoi : sans référent, depuis combien d'heures elle attend ; quand la famille a écrit (depuis le dernier geste de l'équipe) */
  attente_h?: number; famille_a_ecrit_le?: Horodatage;
};
export type GroupeDemandes = { cle: GroupeListe; titre: string; aide: string; nombre: number; lignes: LigneDemande[] };
export type ListeDemandes = {
  vue: VueListe; compteurs: { a_moi: number; mon_pole: number; a_prendre: number; toutes: number | null };
  groupes: GroupeDemandes[]; resume: { ouvertes: number; bloquees: number; en_retard: number };
};
export type FiltresListe = { pole?: string; service_id?: string; c_est_a?: CestA; en_retard?: boolean };

export type ElementJournee = {
  type: TypeChose; genre?: 'annonce' | 'relais'; accompagnement_id?: Uuid; annonce_id?: Uuid; demande_id: Uuid; numero?: string;
  titre: string; raison?: string; prenom?: string; quand?: Horodatage; heure?: string; lieu?: string; bouton?: string;
  nature?: BonneNouvelle; etat?: string; relais_statut?: StatutRelais; demande_par?: string;
};
export type GroupeJournee =
  | (GroupeDemandes & { items?: undefined })
  | { cle: 'heure_fixe' | 'pour_la_maison'; titre: string; aide: string; nombre: number; items: ElementJournee[]; lignes?: undefined };
export type MaJournee = {
  prenom: string | null; jour: string; groupes: GroupeJournee[];
  plus_tard: { nombre: number; prochaines: { libelle: string; echeance: Horodatage; numero: string }[] };
  bureau: { a_repartir: number; nouveaux_inscrits: number; /** qui_fait_quoi */ sans_referent_24h?: number } | null;
  arrivees: number;
  /** bo2 : les cartes d'arrivée (arrivees_recentes), sans second appel */
  arrivees_liste?: Arrivee[];
  engagement: { minutes: number; familles: number; points: number };
};

export type RelaisRecu = {
  id: Uuid; demande_id: Uuid; numero: string; prenom: string | null; motif: string; pole_origine: string; pole_origine_nom: string;
  pole_relais: string; besoin: string | null; libelle: string; question: string | null; echeance: Horodatage; relais_statut: StatutRelais;
  responsable_id: Uuid | null; responsable: string | null; demande_par: string | null;
};

// ---------- Espace famille ----------
export type EspaceDemande = {
  demande: { id: Uuid; numero: string; titre: string; pole_nom: string; statut: string; etat_mot: string; c_est_a?: string;
    accompagnant?: string; /** qui_fait_quoi : « président de la maison », « pôle Juridique » */ accompagnant_role?: string;
    prochain_point?: { le: Horodatage; mots: string; creneau?: string; jour?: string; heure?: string } };
  /** qui_fait_quoi : qui doit agir, et les rendez-vous à venir (même sans démarche) */
  qui_agit?: QuiAgit; rendez_vous?: RendezVous[];
  besoins: { id: Uuid; libelle: string; sous_titre?: string; a_savoir?: string; a_la_maison: boolean; etat: EtatBesoin;
    progression: { faites: number; total: number }; demarches: Demarche[] }[];
  accompagnement: { id: Uuid; type: TypeAccompagnement; libelle: string; etat: 'a_faire' | 'fait'; quand: Horodatage; mots: string; objet?: ObjetJoint;
    /** qui_fait_quoi : un rendez-vous à venir (déjà dans « Vos prochains rendez-vous ») */ rendez_vous?: boolean }[];
  annonces: { id: Uuid; nature: BonneNouvelle; etat: EtatAnnonce; niveau: 'prenoms' | 'prenoms_village'; texte?: string; titre?: string;
    date_evenement?: Jour; heure?: string; lieu_large?: string; publiee_le?: Horodatage }[];
  bilan?: { resultat: ResultatBilan; phrase?: string; avis?: Avis; avis_le?: Horodatage; avis_a_donner: boolean; deuil: boolean };
  temoignage?: { id: Uuid; statut: string; forme: 'anonyme' | 'prenom'; texte: string };
  chronologie: LigneChronologie[];
};

// ---------- Faire le point ----------
export type AideDuPoint =
  | { type: 'relais'; pole: string; libelle: string; question?: string; besoin_id?: Uuid; echeance?: Horodatage; libelle_famille?: string }
  | { type: 'expliquer' | 'orienter' | 'mobiliser' | 'point_suivi'; libelle: string; besoin_id?: Uuid; echeance?: Horodatage;
      libelle_famille?: string; responsable_id?: Uuid };
export type FaireLePoint = {
  resultat: ResultatAppel; duree_min?: number; canal?: 'telephone' | 'sur_place' | 'visio'; accompagnement_id?: Uuid;
  demarches?: { id: Uuid; etat: EtatDemarche; motif?: string }[]; reponses?: { id: Uuid; reponse: string | null }[];
  aides?: AideDuPoint[]; aide?: string; accords?: ObjetAccord[];
  prochain_point_le?: Horodatage; prochain_creneau?: string; phrase?: string;
};
export type ResultatPoint = { point_id: Uuid; resultat: ResultatAppel; essai: number; demarches_a_jour: number; aides: Uuid[];
  prochain_point_id: Uuid | null; prochain_point_le: Horodatage | null };

export type NouvelAccompagnement = {
  type: Exclude<TypeAccompagnement, 'relais'>; libelle: string; besoin_id?: Uuid; detail?: string; libelle_famille?: string;
  visible_famille?: boolean; responsable_id?: Uuid; echeance?: Horodatage; creneau?: string; question?: string; fiche_cle?: string;
  service_id?: Uuid; niveau_orientation?: NiveauOrientation; retour_prevu_le?: Jour; lieu?: string; rdv_le?: Horodatage;
  exceptionnel_motif?: string; accord_famille?: boolean; personnes?: number;
};
export type NouveauRelais = { pole: string; libelle: string; question?: string; besoin_id?: Uuid; echeance?: Horodatage; libelle_famille?: string; profil_id?: Uuid };
export type Orientation = { besoin_id?: Uuid; service_id?: Uuid; fiche_cle?: string; niveau?: NiveauOrientation; libelle?: string; libelle_famille?: string;
  detail?: string; retour_le?: Jour; question_retour?: string;
  demarches?: { libelle: string; libelle_famille?: string; comment_faire?: string; guichet?: string; lien?: string; fiche_cle?: string }[] };

// ---------- Réponse à la famille ----------
export type ReponseComposee = {
  modele: ModeleReponse; titre: string; statut_modele: 'propose' | 'valide' | 'a_reverifier' | 'archive';
  blocs: { ordre: number; bloc: BlocReponse; titre: string; texte: string | null; vide: boolean }[];
  texte: string; a_completer: number; mots: number; secondes: number; trop_long: boolean; nuit: boolean; aine_sans_forme: boolean;
  /** demandes_defauts : un message part déjà à 8 h pour cette demande (un second envoi est refusé : le modifier). */
  deja_programme?: { id: Uuid; part_le: Horodatage; par: string | null } | null;
  en_meme_temps: {
    /** Seulement les tâches qui ont un objet à joindre : l'objet part avec le message. */
    expliquer_a_envoyer: { id: Uuid; libelle: string; objet: { type: ObjetJoint['type']; ref: string; titre: string } }[];
    /** Tâches « expliquer / orienter » sans objet : rien n'est promis ni marqué « envoyé ». */
    sans_objet?: { id: Uuid; libelle: string }[];
    prochain_point: { id: Uuid; le: Horodatage; mots: string } | null };
};

// ---------- Bilan ----------
export type ChiffresDemande = {
  demarches_abouties: number; demarches_total: number; guides_envoyes: number; orientations: number; orientations_vers: string[];
  points_suivi: number; points_minutes: number; appels_manques: number; relais: number; relais_poles: string[]; personnes_mobilisees: number;
  membres_presents: number; annonces: number; minutes: number; benevoles: number; premiere_reponse_h: number | null; objectif_h: number;
};
export type ClotureBilan = {
  besoins: { id: Uuid; resultat: ResultatBesoin; note?: string }[]; personnes_aidees?: number; phrase?: string; retenu?: string;
  histoire?: boolean; corrections?: Partial<ChiffresDemande>; issue?: Issue;
};

// ---------- Mon engagement, Finances ----------
export type MonEngagement = {
  prenom: string | null; taux: number;
  /** bo2 : la fonction au bureau, les pôles et le rôle en clair (« Trésorerie · Bénévole du pôle Solidarité ») */
  fonction?: string | null; poles?: { id: string; nom: string; fonction: string }[]; role?: string | null;
  mois: { debut: Jour; minutes: number; valeur: number }; exercice: { libelle: string; debut: Jour; minutes: number; valeur: number };
  compteurs: { depuis: Jour; familles: number; appels: number; points_suivi: number };
  pointage: { id?: Uuid; libelle: string; nature: NatureTemps; minutes: number; le: Jour; source: 'auto' | 'manuel'; statut: StatutTemps; lignes?: number }[];
  frais: { id: Uuid; le: Jour; montant: number; libelle: string; statut: StatutFrais; nature: NatureFrais; justificatif: boolean; rembourse_le: Jour | null; motif: string | null }[];
  du: number; a_valider: number;
};
export type FinancesBenevolat = {
  du: Jour; au: Jour; exercice: string; taux: number; minutes: number; valeur: number; personnes: number; dont_bureau: number;
  equipe: { profil_id: Uuid; nom: string; fonction: string | null; pole: string | null; minutes_mois: number; minutes_exercice: number;
    valeur: number; a_valider: number; a_valider_ids: Uuid[] }[];
  par_pole: { pole: string; minutes: number }[];
  comptes: { '864': number; '875': number; note: string };
  frais: { id: Uuid; nom: string; profil_id: Uuid; le: Jour; montant: number; libelle: string; justificatif: string | null; statut: StatutFrais;
    nature: NatureFrais; pole_id: string | null; demande_id: Uuid | null; depense_id: Uuid | null;
    /** bo2 : la dépense née du frais (déjà accordée avec les accords du frais) */ depense?: { id: Uuid; accordee: boolean; annulee: boolean } | null;
    /** Vérif. 28/12 : à partir du seuil (150 €), deux accords : présidence ET trésorerie, jamais deux fois du même côté. */
    deux_accords: boolean; premier_accord?: { id: Uuid; prenom: string | null; le: Horodatage } }[];
  frais_a_rembourser: number; methode: string;
};
export type Attestation = { profil_id: Uuid; nom: string; du: Jour; au: Jour; minutes: number; par_nature: Partial<Record<NatureTemps, number>>;
  poles: string[]; signataire: string | null; mention: string };

// ---------- Bilan de la maison, chiffres publics ----------
export type BilanMaison = {
  du: Jour; au: Jour; pole: string | null;
  chiffres: { familles_orientees: Masque; demarches_abouties: { n: number; sur: number }; familles_mobilisees: Masque; minutes: number;
    valeur: number | null; points_suivi: number; guides_envoyes: number; annonces: number; avis: { content: number; moyen: number; total: number };
    familles_accompagnees: Masque; demandes_recues: number; nouveaux_membres: number | null; benevoles: number; premiere_reponse_mediane_h: number | null };
  fiabilite: { bilans: number; terminees: number };
  par_pole: { pole: string; nom: string; minutes: number; familles: Masque }[];
  moins_bien: { genre: 'premiere_reponse' | 'bloquees' | 'sans_bilan' | 'points_en_retard' | 'avis_negatif'; texte: string; nombre?: number;
    demande_id?: Uuid; numero?: string; pole?: string; suivie_par?: string | null }[];
};
export type MaisonEnChiffres = {
  mis_a_jour_le: Horodatage | null; jusqu_au: Jour | null; depuis: Jour;
  familles_accompagnees: number | null; familles_orientees: number | null; demarches_abouties_sur_10: number | null;
  familles_mobilisees: number | null; heures: number | null; benevoles: number | null; valeur_euros: number | null;
  satisfaction_sur_10: number | null; deuils_annee: number | null; nouveaux_membres_annee: number | null;
  demandes_les_plus_frequentes: string[]; temoignage: { texte: string; forme: 'anonyme' | 'prenom' } | null; methode: string;
};

// ---------- Annonces ----------
export type PreparationAnnonce = { prenoms?: string; famille_de?: string; niveau?: 'prenoms' | 'prenoms_village'; village?: string;
  date_evenement?: Jour; heure?: string; lieu_large?: string; photo_accord?: boolean; texte?: string };
export type AnnoncePreparee = { id: Uuid; etat: EtatAnnonce; titre: string; texte: string; niveau: string; date_evenement: Jour | null;
  heure: string | null; lieu_large: string | null };

// ---------- Arrivées ----------
export type Arrivee = { profil_id: Uuid; prenom: string; nom?: string; famille?: string; village?: string; arrive_le: Horodatage;
  coucou_fait: boolean; peut_ecrire: boolean };
/** Décision du président (28/12, 2 h 23) : l'arrivée n'est plus un choix. annoncer et montrer_* valent toujours true ;
 *  nom_rempli dit si la carte part (un adulte est annoncé dès que son prénom et son nom sont remplis ; un mineur, à sa famille seulement). */
export type MonArrivee = { annoncer: true; montrer_nom: true; montrer_famille: true; montrer_village: true;
  arrive_le: Horodatage | null; mineur: boolean; nom_rempli: boolean; coucous_recus?: number };
export type Coucou = { de: Uuid; prenom: string | null; nom: string; le: Horodatage; canal_id: Uuid | null };

// ---------- bo2_complements.sql ----------
/** L'avocate, pour proposer le relais nominatif (sans données sensibles). */
export type AvocateRelais = { profil_id?: Uuid; prenom?: string; nom: string; role: string; pole: 'juridique'; a_un_compte: boolean };
/** Une bonne nouvelle sur l'accueil de l'espace (bonnes_nouvelles()). */
export type BonneNouvelleAccueil = {
  id: Uuid; nature: string; titre: string; texte: string | null; publie_le: Horodatage; publication_id?: Uuid;
  evenement?: { id: Uuid; slug: string | null; titre: string; lieu: string | null; debut: Horodatage; fin: Horodatage | null; accroche: string | null };
  inscrit: boolean; felicitations: number; felicite: boolean; de_ma_famille: boolean; peut_feliciter: boolean;
};
export type RemboursementAttente = {
  id: Uuid; paiement_id: Uuid; numero_recu: string; objet: string; montant: number; moyen: string; motif: string; propose_par: string | null;
  propose_le: Horodatage; accord_presidence: boolean; accord_tresorerie: boolean; a_moi: boolean;
};
export type ReponseEnAttente = { id: Uuid; contenu: string; part_le: Horodatage; par: string | null; a_moi: boolean };
export type CompteurInscriptions = { evenement_id: Uuid; personnes: number; payees: number; presents: number };
