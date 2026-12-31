// Types du moteur des demandes (moteur = 2), côté écran.
// Source : MOTEUR-DEMANDES-CONCEPTION.md v2, § 1 (catalogue), § 2.2 (tables), § 2.11 (fonctions).
// Ce fichier et lib/moteur/api.ts sont les SEULS endroits à aligner sur le contrat d'API du développeur SQL (MOTEUR-API.md).
// Aucun texte d'aide ici : tout ce qui se lit à l'écran vient du catalogue en base ou de la demande.

export type Uuid = string;
export type Niveau = 'rouge' | 'orange' | 'vert';
export type EtatAide = 'recue' | 'en_cours' | 'terminee';
export type Issue = 'reglee' | 'confiee' | 'plus_besoin' | 'pas_abouti' | 'suite';
export type Qui = 'vous' | 'nous';
export type Tour = 'vous' | 'nous' | 'organisme' | 'fini';
export type Avis = 'oui' | 'un_peu' | 'pas_vraiment';
export type NiveauLecture = 'famille' | 'suivi' | 'equipe' | 'relais' | 'presidence_sante' | 'supervision' | 'resume' | 'aucun';

/* ------------------------------------------------------------------ Catalogue de dépôt : catalogue_depot() */
export type ChoixTri = {
  index?: number; texte: string; fiche: string; variante?: string | null; a_preciser?: boolean; titre_min?: string | null;
  /** Calculé par la base pour la personne : vrai si elle peut déposer cette aide (carte valable, ou aide sans carte). */
  ouverte?: boolean;
};
export type Tuile = {
  id: string; titre: string; sous_titre?: string | null; service?: string | null;
  fiche?: string | null; titre_min?: string | null;
  tri?: { question: string; choix: ChoixTri[] } | null;
  sans_carte?: boolean; sante?: boolean;
  /** La fiche minimale pose « Est-ce urgent ? » pour cette tuile (réponse sous la clé « urgent »). */
  question_urgente?: boolean;
  /** Carte d'orientation livrée dans la tuile (contrat v1 : orientation_carte). */
  orientation_carte?: Partial<FicheFamille> | null;
  /** circuit : le deuil ouvre le formulaire existant ; la carte garde son ancien circuit ; orientation = carte sans envoi (PA0). */
  circuit?: string | null;
  orientation?: string | null;
  /** Calculé par la base : la personne peut ouvrir cette tuile. */
  ouverte?: boolean;
};
export type PoleDepot = { id: string; affiche: string; sous_titre?: string | null; tuiles: Tuile[] };
export type NumeroUtile = { numero: string; texte: string; tel?: string | null };
export type CatalogueDepot = {
  version: number;
  carte_valable: boolean;
  poles: PoleDepot[];
  /** Numéros visibles sans carte, avant les pôles (§ 4). Absents : l'écran garde le bloc d'urgence existant. */
  numeros?: NumeroUtile[] | null;
};

/* ------------------------------------------------------------------ Fiche, partie A (famille) : fiche_famille(p_cle) */
export type Condition = { question: string; valeurs: string[] };
export type QuestionDepot = { id: string; texte: string; choix?: string[] | null; saisie?: 'texte' | string | null; si?: Condition | null; facultative?: boolean; plusieurs?: boolean };
export type EtapeFiche = { id: string; nom: string; palier?: number | null; tranche?: string | null; message?: string | null };
export type VarianteFiche = { id: string; titre?: string | null; etapes: EtapeFiche[] };
export type FicheFamille = {
  cle: string; version: number; type?: 'fiche' | 'fiche_minimale' | 'orientation' | null;
  titre: string | null; phrase?: string | null; pole?: string | null; pole_affiche?: string | null;
  sante?: boolean; barre?: boolean; sans_carte?: boolean;
  depot: {
    questions: QuestionDepot[];
    piece?: { texte?: string | null; facultative?: boolean; ligne?: string | null; aucune?: boolean; consigne?: string | null } | null;
    saisie_libre?: { texte?: string | null; modes?: string[] } | null;
    contact?: boolean;
    est_ce_urgent?: { texte: string; choix?: string[] | null; seulement_tuiles?: string[] | null } | null;
    /** Carte d'accord santé (MIN_SANTE) : son texte vient du catalogue. */
    accord?: { texte: string; bouton?: string | null } | null;
  };
  variantes?: VarianteFiche[];
  /** Carte d'orientation (PA0) : texte au format léger (gras, liens), sans question ni envoi. */
  carte?: { titre?: string | null; texte?: string | null; lignes?: string[] | null }[] | null;
  boutons?: { texte: string; lien?: string | null; tel?: string | null }[] | null;
};

/* ------------------------------------------------------------------ Fiche complète (équipe) : fiches_route.contenu */
export type CartePremierRetour = { id: string; texte: string; sert?: string | null; saisie?: string | null; choix?: string[] | null; attente_relecture?: string | null };
export type DetailAction = { rubrique?: string | null; texte: string };
export type ActionFiche = {
  id: string; titre: string; precision_md?: string | null; details?: DetailAction[]; liens?: (string | { url?: string; lien?: string; href?: string; verifie_le?: string })[]; lien?: string | null;
  verifie_le?: string | null; qui?: string | null; attente_relecture?: string | null; relecture_motif?: string | null;
  procuration?: { utilise_md?: string | null; attente_relecture?: string | null; en_attendant?: string | null } | null;
};
export type BlocFiche = {
  id: string; famille: string; titre?: string | null; nom_md?: string | null; texte: string | null;
  action?: string | null; etape?: string | null; champs_a_remplir?: string[] | null; champs?: string[] | null;
  attente_relecture?: string | null; relecture_motif?: string | null;
  /** Texte à employer la nuit, le week-end ou un jour férié (contrat v2 : espace_moteur.nuit). */
  texte_nuit?: string | null;
};
export type LigneFiche = {
  id: string; nom: string; pourquoi?: string | null; ou?: string | null; va: 'M' | 'S' | 'aucun' | string;
  obligatoire?: boolean; compte?: boolean; nature?: string | null; consigne?: string | null; preuve_de?: string | null;
  attente_relecture?: string | null;
};
export type EtapeEquipe = EtapeFiche & { preuve?: string[] | null; action?: string | null; facultative?: boolean };
export type VarianteEquipe = { id: string; titre?: string | null; etapes: EtapeEquipe[] };
export type FicheEquipe = Omit<FicheFamille, 'variantes'> & {
  notes_equipe?: string[] | null;
  variantes?: VarianteEquipe[];
  premier_retour?: { cartes: CartePremierRetour[]; a_l_appel?: CartePremierRetour[] | null } | null;
  appel?: { dit?: string[] | null; verifie?: string[] | null; note?: string[] | null; jamais?: string[] | null; compte_rendu?: string | null } | null;
  dossier?: LigneFiche[];
  actions?: ActionFiche[];
  blocs?: BlocFiche[];
  cloture?: { criteres_md?: string | null; message?: string | null } | null;
  passage_main?: { situation: string; vers?: { fiche?: string | null; entree?: string | null; numero?: string | null; orientation?: string | null } | null; message?: string | null }[] | null;
};

/* ------------------------------------------------------------------ La demande : espace_moteur(p_demande) */
export type Segment = { id: string; nom: string; palier: number; fait: number };
export type Aide = {
  id: Uuid; demande_id: Uuid; fiche_cle: string; fiche_version: number; variante?: string | null; tuile_id: string;
  /** Titre lisible, calculé par la base (titre de la fiche, ou titre_min de la tuile pour MIN). */
  titre: string; pole_affiche?: string | null;
  a_preciser?: boolean; etat: EtatAide; issue?: Issue | null;
  niveau_urgence: Niveau; objectif_reponse_le?: string | null; objectif_mots?: string | null; premiere_reponse_le?: string | null;
  /** NULL pour MIN et MIN_SANTE (pas de barre). */
  pct: number | null; pct_phrase?: string | null; segments?: Segment[] | null;
  tour?: Tour | null; tour_texte?: string | null;
  prochaine_action?: string | null; prochaine_qui?: Qui | null; prochaine_le?: string | null; attente_de?: string | null;
  terminee_le?: string | null; phrase_fin?: string | null; avis?: Avis | null; suite_de?: Uuid | null; ajoutee_le: string;
  sante?: boolean;
  /** v3 : aide relayée à un autre pôle. Vue du fil : {pole, statut, par} ; vue du pôle relais : true. */
  relais?: boolean | { pole?: string | null; statut?: 'propose' | 'pas_maintenant' | 'envoye' | 'accepte' | string | null; par?: string | null } | null;
};
export type EtatLigne = 'attendue' | 'recue' | 'a_refaire' | 'faite_famille' | 'notee' | 'sans_objet';
export type LigneDossier = {
  aide_id: Uuid; ligne_id: string; nom: string; pourquoi?: string | null; va: 'M' | 'S' | 'aucun' | string;
  compte?: boolean; obligatoire?: boolean; demandee: boolean; dans_liste?: boolean; etat: EtatLigne;
  piece_id?: Uuid | null; raison?: 'illisible' | 'coupee' | 'trop_ancienne' | 'pas_le_bon' | null; consigne?: string | null;
  attente_relecture?: string | null;
};
export type Carte = {
  id: Uuid; aide_id?: Uuid | null; genre: 'question' | 'confirmation' | 'rdv' | 'avis' | 'relais'; ref?: string | null;
  texte: string; choix: string[]; ordre?: number; visible: boolean; reponse?: string | null; repondue_le?: string | null; creee_le: string;
  /** 'piece' : la carte demande un papier (il part au coffre, puis la carte est répondue). */
  saisie?: 'texte' | 'piece' | null;
};
export type MessageMoteur = {
  id: Uuid; auteur_id?: Uuid | null; auteur_nom?: string | null; contenu: string; created_at: string;
  aide_id?: Uuid | null; genre?: 'message' | 'famille' | 'accuse' | 'compte_rendu' | 'auto' | 'fin' | null; blocs?: string[] | null;
};
export type PieceMoteur = {
  id: Uuid; aide_id?: Uuid | null; ligne_id?: string | null; nom_fichier?: string | null; libelle?: string | null; chemin?: string | null;
  type_mime?: string | null; taille?: number | null; confidentiel?: boolean; remplacee?: boolean; created_at?: string; auteur_id?: Uuid | null;
};
export type Differe = { aide_id: Uuid; auteur_id: Uuid; auteur_prenom?: string | null; acte: 'premier_retour' | 'compose' | 'compte_rendu'; part_le: string; apercu?: string | null };
export type EspaceMoteur = {
  niveau: NiveauLecture;
  /** Vrai la nuit, le week-end ou un jour férié : les blocs prennent leur texte_nuit (contrat v2). */
  nuit?: boolean;
  /** Nombre de cartes qui suivront la carte visible. */
  cartes_en_attente?: number | null;
  demande: {
    id: Uuid; numero?: string | null; statut: string; sante: boolean; moteur: 2;
    pole_id?: string | null; pole_affiche?: string | null; niveau_urgence?: Niveau | null; objectif_reponse_le?: string | null;
    accompagnante?: { id: Uuid; prenom: string } | null; personne_prenom?: string | null; auteur_id?: Uuid | null; created_at: string;
    canal_prefere?: string | null; creneau_prefere?: string | null;
  };
  aides: Aide[];
  dossier: LigneDossier[];
  cartes: Carte[];
  messages: MessageMoteur[];
  pieces?: PieceMoteur[];
  /** Niveau « equipe » : le nombre de pièces au coffre, jamais leur nom (MD47). */
  nb_pieces_coffre?: number | null;
  differes?: Differe[];
  /** Accès au coffre côté équipe ('equipe' | 'engagement' | 'aucun'), comme coffre_contenu ; vue relais : 'relais' (engagement signé,
   *  pièces de l'aide relayée) ou 'engagement' (à signer d'abord). */
  coffre?: string | null;
  /** Vue relais sans engagement signé : le texte et la version de l'engagement de confidentialité (engagement_confidentialite). */
  engagement?: { version: string; texte: string; signe_le?: string | null } | null;
};

/* ------------------------------------------------------------------ Ma journée : ma_journee_moteur() */
export type LigneJournee = {
  relais?: boolean;
  url?: string | null; en_retard?: boolean;
  demande_id: Uuid; numero?: string | null; aide_id: Uuid; prenom: string; aide_titre: string;
  quoi: 'premier_retour' | 'rappeler' | 'repondre' | 'piece_recue' | 'rien_n_a_bouge' | 'programmee' | string;
  quoi_mots?: string | null; depuis?: string | null; niveau_urgence?: Niveau | null; objectif_reponse_le?: string | null;
  /** presidence_partout : la ligne d'un pôle dont la présidence n'est pas (son nom), et remontée à la présidence (objectif dépassé). */
  pole?: string | null; escaladee?: boolean;
};

/* ------------------------------------------------------------------ Actes */
export type ResultatEnvoi = { differe?: boolean; part_le?: string | null; message_id?: Uuid | null };
export type ResultatDepot = {
  demande_id: Uuid; aide_id: Uuid; numero?: string | null; rejoint?: boolean; accompagnante?: string | null;
  niveau_urgence?: Niveau | null; objectif_mots?: string | null; ligne_piece?: string | null;
  /** Le message d'arrivée rédigé par la base (contrat v1). */
  message?: string | null; objectif_le?: string | null;
};
export type Prochaine = { action: string; qui: Qui; le: string };
export type BlocCoche = { id: string; champs: Record<string, string> };
