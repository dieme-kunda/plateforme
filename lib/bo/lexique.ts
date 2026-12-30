// Le lexique du back-office (04-REDACTION.md, § 1) : un mot = une seule chose, et le même mot des deux côtés.
// Côté famille, on garde le mot et on change le pronom.
import type {
  EtatDemande, CestA, Issue, EtatBesoin, ResultatBesoin, EtatDemarche, TypeAccompagnement, EtatAccompagnement, StatutRelais,
  NiveauOrientation, ResultatTache, ResultatAppel, BonneNouvelle, EtatAnnonce, ResultatBilan, Avis, NatureTemps, StatutTemps,
  NatureFrais, StatutFrais, ObjetAccord, GroupeListe, VueListe, ModeleReponse,
} from './types';

export const ETATS: Record<EtatDemande, string> = { recue: 'Reçue', suivie: 'Suivie', terminee: 'Terminée' };
export const ISSUES: Record<Issue, string> = {
  reglee: 'Réglée', orientee: 'Fermée : orientée ailleurs', sans_nouvelles: 'Fermée : sans nouvelles',
  annulee: 'Fermée : annulée par la famille', hors_champ: 'Fermée : hors de notre champ',
};
/** « C'est à qui », côté équipe et côté famille. */
export const C_EST_A: Record<CestA, { equipe: string; famille: string }> = {
  nous: { equipe: 'C’est à nous', famille: 'Nous nous en occupons' },
  famille: { equipe: 'On attend la famille', famille: 'À vous de jouer' },
  pole: { equipe: 'On attend un autre pôle', famille: 'Nous attendons la réponse de notre pôle' },
  organisme: { equipe: 'On attend un organisme', famille: 'Nous attendons la réponse du service' },
};

/** Les zones de la fiche (maquettes 01 et 02). */
export const ZONES = {
  elle_doit: 'Elle doit', nous_devons: 'Nous devons', prochaine: 'Prochaine chose', c_est_a: 'C’est à :',
  ses_demarches: 'Ce qu’elle doit faire', ses_demarches_aide: 'Ses démarches. Elle les coche dans son espace, ou nous au point de suivi.',
  accompagnement: 'Comment on l’accompagne', accompagnement_aide: 'On explique, on oriente, on fait le point, on mobilise.',
  dit: 'Ce qu’elle nous a dit', chronologie: 'Ce qui s’est passé', regle_quand: 'Réglé quand',
  famille_demarches: 'Vos démarches', famille_accompagnement: 'Comment on vous accompagne', famille_a_faire: 'À faire de votre côté',
  guichet: 'À montrer au guichet', echanges_restreints: 'Les échanges avec la famille sont lus seulement par le pôle qui suit.',
} as const;

export const ETATS_BESOIN: Record<EtatBesoin, string> = { a_traiter: 'À traiter', en_cours: 'En cours', regle: 'Réglé', oriente: 'Orienté ailleurs', abandonne: 'Plus besoin' };
export const RESULTATS_BESOIN: Record<ResultatBesoin, string> = {
  abouti_aide: 'Abouti avec notre aide', fait_seule: 'Fait seule', regle: 'Réglé', oriente_ailleurs: 'Orientée ailleurs',
  plus_besoin: 'Plus besoin', pas_abouti: 'Pas abouti',
};
/** États d'une démarche : côté équipe (étiquette) et boutons côté famille (maquette 11). */
export const ETATS_DEMARCHE: Record<EtatDemarche, { equipe: string; famille: string }> = {
  a_faire: { equipe: 'À faire', famille: 'À faire' }, en_cours: { equipe: 'En cours', famille: 'J’y travaille' },
  fait: { equipe: 'Fait', famille: 'C’est fait' }, bloque: { equipe: 'Bloqué', famille: 'Je bloque' },
  plus_tard: { equipe: 'Plus tard', famille: 'Plus tard' },
};
/** Pilules du point de suivi (maquette 03). */
export const PILULES_DEMARCHE: EtatDemarche[] = ['fait', 'en_cours', 'bloque'];

export const TYPES_ACCOMPAGNEMENT: Record<TypeAccompagnement, string> = {
  expliquer: 'Expliquer', orienter: 'Orienter', point_suivi: 'Point de suivi', mobiliser: 'Mobiliser', relais: 'Relais',
  rdv: 'Rendez-vous', appel: 'Appel (exceptionnel)', deplacement: 'Déplacement (exceptionnel)',
};
export const ETATS_ACCOMPAGNEMENT: Record<EtatAccompagnement, string> = {
  propose: 'Proposé', si_besoin: 'Si besoin', a_faire: 'À faire', fait: 'Fait', annule: 'Retiré',
};
export const STATUTS_RELAIS: Record<StatutRelais, string> = { envoye: 'Envoyé', accepte: 'Accepté', pas_possible: 'Pas possible', fait: 'Fait' };
export const NIVEAUX_ORIENTATION: Record<NiveauOrientation, string> = {
  informer: 'Informer : la fiche et le lien', diriger: 'Diriger : le bon contact et quoi apporter',
  accompagner: 'Accompagner : quelqu’un va avec elle', faire_avec: 'Faire avec : écrire avec son accord',
};
/** Résultat d'une tâche (liste fermée, 04 § 1.4). */
export const RESULTATS_TACHE: Record<ResultatTache, string> = {
  fait: 'C’est fait', accorde: 'Accepté', en_attente: 'On attend leur réponse', refuse: 'Refusé', non_eligible: 'Pas droit à cette aide',
  delai_trop_long: 'Trop long : on cherche autre chose', injoignable: 'Pas de réponse : à rappeler', coordonnees_fausses: 'Numéro ou adresse faux',
  personne_refuse: 'La famille ne souhaite pas', sans_objet: 'N’est plus utile',
};
export const RESULTATS_APPEL: Record<ResultatAppel, string> = { jointe: 'Jointe', pas_jointe: 'Pas jointe', message_laisse: 'Message laissé' };
/** Pastilles de durée (maquette 03, et « Ajouter des heures » de la maquette 13). */
export const DUREES_APPEL = [5, 12, 20] as const;
export const DUREES_POINTAGE: [number, string][] = [[15, '15 min'], [30, '30 min'], [60, '1 h'], [120, '2 h'], [210, 'Demi-journée']];

export const BONNES_NOUVELLES: Record<BonneNouvelle, string> = {
  presentations: 'Les présentations et la demande', date_mariage: 'La date du mariage, une fois fixée', mariage: 'Le mariage',
  naissance: 'La naissance', bapteme: 'Le baptême', resultat: 'Un résultat',
};
export const ETATS_ANNONCE: Record<EtatAnnonce, string> = {
  demandee: 'Vous avez coché : texte à préparer', a_relire: 'Texte à relire', validee: 'Relu : prêt à partir', publiee: 'Annoncé', retiree: 'Retiré',
};
export const NIVEAUX_ANNONCE = { prenoms: 'Prénoms seulement', prenoms_village: 'Prénoms et village' } as const;

export const RESULTATS_BILAN: Record<ResultatBilan, string> = {
  regle: 'Réglée', en_partie: 'Réglée en partie', confie: 'Confiée à un service', pas_abouti: 'Pas aboutie', plus_besoin: 'Plus besoin',
};
/** L'avis en 3 boutons (mêmes codes que avis_mission). Deuil : la question change (« Vous êtes-vous senti entouré ? »). */
export const AVIS: Record<Avis, { bouton: string; deuil: string }> = {
  content: { bouton: 'Oui, beaucoup', deuil: 'Oui, bien entouré' }, moyen: { bouton: 'Un peu', deuil: 'Un peu' },
  pas_content: { bouton: 'Pas vraiment', deuil: 'Pas assez' },
};

export const NATURES_TEMPS: Record<NatureTemps, string> = {
  accompagnement: 'Points de suivi et orientations', reponse_ecrite: 'Réponses écrites aux familles', permanence_deces: 'Permanence décès',
  permanence: 'Permanence', bureau: 'Réunion du bureau', forum: 'Préparation du forum', autre: 'Autre',
  cours: 'Cours ou atelier animé', sortie: 'Accompagnement de sortie',
};
/** Ce qu'on peut ajouter à la main dans « Mon pointage ». */
export const NATURES_A_AJOUTER: NatureTemps[] = ['cours', 'sortie', 'bureau', 'permanence', 'forum', 'autre'];
export const STATUTS_TEMPS: Record<StatutTemps, string> = { compte: 'Compté', a_valider: 'À valider', valide: 'Validé', refuse: 'Pas retenu' };
export const NATURES_FRAIS: Record<NatureFrais, string> = {
  transport: 'Transport', impression: 'Impression', fournitures: 'Fournitures', repas: 'Repas', telephone: 'Téléphone', autre: 'Autre',
};
export const STATUTS_FRAIS: Record<StatutFrais, string> = {
  en_attente: 'En attente', ticket_demande: 'Ticket demandé', valide: 'Validé', rembourse: 'Remboursé', refuse: 'Pas retenu',
};
export const ACCORDS: Record<ObjetAccord, string> = {
  partage_pole: 'En parler à un autre pôle', annonce: 'Annoncer aux membres', temoignage: 'Raconter son histoire, sans son nom',
  appel_service: 'Appeler un service en son nom', prevenir_anciens: 'Prévenir les anciens',
};

export const VUES: Record<VueListe, string> = { a_moi: 'À moi', mon_pole: 'Mon pôle', a_prendre: 'À prendre', toutes: 'Toutes', terminees: 'Terminées' };
export const GROUPES: Record<GroupeListe, string> = {
  urgent: 'Urgent', heure_fixe: 'À heure fixe', points_du_jour: 'Points de suivi à faire aujourd’hui', bloquees: 'Familles bloquées',
  ont_avance: 'Familles qui ont avancé', a_nous: 'À nous d’agir', pour_la_maison: 'Pour la maison', plus_tard: 'Elles avancent, prochain point plus tard',
  a_prendre: 'À prendre', terminees: 'Terminées', sans_referent: 'Personne ne les a prises',
};

/** Les 6 rubriques (03 § 2.1). Réglages de la maison : dans le menu de la personne, pas une rubrique. */
export const RUBRIQUES = [
  { cle: 'journee', mot: 'Ma journée' }, { cle: 'demandes', mot: 'Demandes' }, { cle: 'personnes', mot: 'Personnes' },
  { cle: 'activites', mot: 'Activités et annonces' }, { cle: 'finances', mot: 'Finances' }, { cle: 'bilan', mot: 'Bilan' },
] as const;

export const MODELES: Record<ModeleReponse, string> = {
  'bo:accuse': 'Accusé de réception', 'bo:appelez-moi': 'Je vous appelle', 'bo:recapitulatif': 'Récapitulatif après l’appel',
  'bo:pas-joint': 'Je vous ai appelée', 'bo:document': 'Demander un document', 'bo:relance-douce': 'Relance douce',
  'bo:relance-2': 'Deuxième relance', 'bo:orientation': 'Orientation', 'bo:relais': 'Relais vers un pôle',
  'bo:bonne-nouvelle': 'Bonne nouvelle', 'bo:cloture': 'Clôture', 'bo:sans-nouvelles': 'Clôture sans nouvelles', 'bo:hors-champ': 'Hors de notre champ',
};

/** Boutons (04 § 1.3). */
export const BOUTONS = {
  prendre: 'Je m’en occupe', confier: 'Confier à…', passer_pole: 'Passer le relais à un pôle', orienter: 'Orienter',
  repondre: 'Répondre', relire_envoyer: 'Relire puis envoyer', faire_point: 'Faire le point', fait: 'C’est fait',
  terminer: 'Terminer avec le bilan', autre_chose: 'Autre chose', valider_plan: 'Valider le plan',
  famille_regle: 'C’est réglé', famille_relancer: 'Relancer la maison', famille_plus_besoin: 'Je n’en ai plus besoin',
  annoncer: 'Annoncer cette bonne nouvelle aux membres', coucou: 'Faire un coucou', message: 'Envoyer un message',
} as const;

/** demandes_defauts : les réponses rapides sous le message de la maison — les MÊMES dans l'espace de la famille et dans l'aperçu
 *  du composeur (bouton, message qui part dans le fil). */
export const REPONSES_RAPIDES: readonly (readonly [string, string])[] = [
  ['Appelez-moi plutôt', 'Appelez-moi plutôt, s’il vous plaît.'],
  ['Je n’ai pas compris : expliquez-moi au téléphone', 'Je n’ai pas compris : pouvez-vous m’appeler pour m’expliquer ?'],
  ['Merci, c’est noté', 'Merci, c’est noté.'],
];

/** Messages d'état (04 § 1.6). */
export const MESSAGES = {
  envoye: 'Message parti.',
  pas_parti: 'Le message n’est pas parti : la famille n’a rien reçu. Réessayez.',
  a_completer: 'Il reste un [à compléter] dans votre message.',
  /** hint dk_envoi_par_reponse (réglage bo_envoi_par_reponse = oui) : l'équipe n'écrit plus en direct. */
  par_repondre: 'Écrivez à la famille avec « Répondre » : le message part relu, avec le bon modèle.',
  /** Vérif. 28/12 : un relais vers un autre pôle sans l'accord de la famille attend en « si besoin » (hint dk_accord_manquant). */
  accord_pole: 'Notez d’abord l’accord de la famille pour en parler à un autre pôle.',
  /** Heures comptées seules au-delà du raisonnable (réglages bo_auto_max_min, bo_auto_max_jour_min). */
  heures_a_valider: 'Au-delà d’une heure pour une seule tâche, ou de 8 heures dans la journée, votre temps attend une validation.',
  trop_long: (mots: number) => `Message un peu long pour un téléphone : ${mots} mots, environ ${Math.round(mots / 2.4)} secondes à l’écoute. Visez 90.`,
  nuit: 'Il est tard : le message partira à 8 h, quand la famille est réveillée. Un deuil ou une urgence part tout de suite.',
  /** demandes_defauts (hints dk_deja_programme, dk_doublon, dk_promesse) */
  deja_programme: 'Un message part déjà à 8 h pour cette demande : modifiez-le dans « Nos échanges », ou choisissez de ne pas l’envoyer.',
  doublon: 'Ce message vient déjà de partir : il n’est pas envoyé une seconde fois.',
  promesse: (quoi: string) => `Vous écrivez « ${quoi} », mais rien n’est joint : cochez le document à joindre, ou retirez la phrase.`,
  interdit: 'Cette phrase touche à un sujet qu’on ne demande jamais (religion, nationalité, titre de séjour, santé hors Solidarité). Reformulez.',
  pas_de_recu: 'La maison ne délivre pas de reçu fiscal. Votre temps est compté et remercié dans le rapport annuel.',
  valorisation: (taux: number) => `Valorisé dans les comptes de la maison, au SMIC horaire en vigueur (${taux.toFixed(2).replace('.', ',')} € de l’heure). Ce n’est ni un salaire ni un reçu fiscal : c’est la preuve que votre temps compte.`,
} as const;

/** « 5 h 20 » à partir de minutes. */
export const heures = (minutes: number) => {
  const h = Math.floor((minutes || 0) / 60), m = Math.round((minutes || 0) % 60);
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
};
/** « 67 € » ou « 4,60 € ». */
export const euros = (v: number | null | undefined, decimales = false) =>
  v == null ? '' : `${v.toLocaleString('fr-FR', { minimumFractionDigits: decimales ? 2 : 0, maximumFractionDigits: decimales ? 2 : 0 })} €`;
