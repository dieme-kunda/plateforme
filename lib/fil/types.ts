// Le fil de la maison : une seule source pour Aujourd'hui, Nouvelles (et les dates de l'accueil). PROPOSITION.md § 5.1.
// Ce fichier ne contient que des types : regles.ts reste une fonction pure (testée sans navigateur ni base).

export type R = Record<string, any>;

/** Ce qu'est un élément du fil, une fois les sources réunies. */
export type TypeFil = 'deuil' | 'bonne_nouvelle' | 'arrivees' | 'activite' | 'annonce' | 'ressource' | 'offre';

/** Les 5 filtres de Nouvelles. */
export type Filtre = 'tout' | 'pour_vous' | 'famille' | 'rendez_vous' | 'bons_plans';

/** Un contenu du fil d'actualités tel que lireActualites() le donne (forme de components/actualites/actualites.ts, sans en dépendre). */
export type ActuEntree = {
  cle: string; genre: 'evenement' | 'annonce' | 'ressource' | 'offre'; id: string; titre: string; texte?: string | null; quand?: string;
  lieu?: string | null; image?: string | null; pole?: string | null; rubrique: string; slug?: string | null; lien?: string | null;
  lienLibelle?: string | null; une: boolean; ordre: number | null; uneJusquau?: string | null; membres: boolean; date: number; src: R; demo?: boolean;
};

/** Toutes les lectures, telles quelles (lire.ts) : regles.ts les réunit. Une source absente vaut une liste vide. */
export type Sources = {
  maintenant: number;
  actualites: ActuEntree[];
  /** deuils_espace() : role 'famille' | 'capitaine' | 'membre', a_relire, diffuse_le */
  deuils: R[];
  /** bonnes_nouvelles() (bo2) : id (annonce), publication_id, evenement {id, debut…}, inscrit, felicite, peut_feliciter, de_ma_famille */
  bonnesNouvelles: R[];
  /** arrivees_recentes() : profil_id, prenom, nom, arrive_le, coucou_fait */
  arrivees: R[];
  /** pour_moi() : id (ressource), titre, vu, le */
  pourMoi: R[];
  /** mes_sollicitations() : evenement_id, slug, titre, debut, raison, nouvelle */
  sollicitations: R[];
  /** evenements_demo() (déjà marqués demo, titre sans « Essai · ») */
  evenementsDemo: R[];
  /** identifiants des activités où je suis inscrit */
  inscriptions: string[];
};

/** Une chose à faire de la personne (« à vous de jouer ») : elle entre dans le choix de la chose mise en avant et dans « Aussi pour vous ». */
export type ActionPerso = {
  cle: string; titre: string; texte?: string; bouton: string;
  /** 2 : une demande où c'est à moi ; 3 : la carte (activer, renouveler, cotisation) ; 5 : rapport, suivi ; 6 : fiche, famille, notifications */
  priorite: number;
  icone?: string;
  /** qui_fait_quoi : l'étiquette au-dessus du titre (« Nous nous en occupons », « Personne ne l'a encore prise ») ; défaut « À vous de jouer ». */
  lab?: string;
  /** Vague 5 (P27-1) : un second geste sur place (« Refuser » à côté de « Confirmer »). */
  bouton2?: string;
};

export type ElementFil = {
  /** Clé de groupe (§ 5.2) : un contenu = une clé, une page ne montre jamais deux fois la même clé. */
  cle: string;
  type: TypeFil;
  titre: string;
  texte?: string | null;
  /** Date de publication (ms) : range Nouvelles. */
  publieLe: number;
  /** Date de l'événement (ms), s'il y en a une : range les dates. */
  date?: number | null;
  lieu?: string | null;
  image?: string | null;
  pole?: string | null;
  rubrique?: string;
  slug?: string | null;
  lien?: string | null;
  lienLibelle?: string | null;
  une: boolean;
  ordreUne: number | null;
  /** Envoyé à moi (bon plan) ou pensé pour moi (sollicitation). */
  pourMoi: boolean;
  /** Ce qui me revient (deuil de ma famille, avis à relire). */
  aMoi: boolean;
  demo: boolean;
  inscrit: boolean;
  nouveau: boolean;
  /** Ce qui a été réuni sous cette clé (pour les tests et le relevé). */
  sources: string[];
  /** Identifiants utiles aux gestes : deuil, annonce, evenement, publication, ressource, arrivees (liste)… */
  ref: R;
};

export type Aujourdhui = {
  uneChose: { genre: 'element'; el: ElementFil } | { genre: 'action'; a: ActionPerso } | null;
  aussiPourVous: ({ genre: 'element'; el: ElementFil } | { genre: 'action'; a: ActionPerso })[];
  dansLaFamille: ElementFil[];
  prochainesDates: ElementFil[];
  nouvelles: ElementFil[];
};
