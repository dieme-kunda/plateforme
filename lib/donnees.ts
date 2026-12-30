// Données de référence (utilisées aussi quand la base n'est pas encore branchée : mode aperçu)
export const SITE = {
  nom: 'Diémé Kunda',
  devise: 'Héritage · Culture · Solidarité · Transmission',
  url: process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
};

// Forum des familles : reporté au dimanche 17 janvier 2027 (avant : 10 janvier). Source unique de la date.
export const FORUM_DATE = {
  iso: '2027-01-17',
  debut: '2027-01-17T12:00:00+01:00',
  fin: '2027-01-17T17:00:00+01:00',
  libelle: 'dimanche 17 janvier 2027',
  libelleMaj: 'Dimanche 17 janvier 2027',
  court: '17 janvier',
  courtAnnee: '17 janvier 2027',
  jour: '17',
  moisCourt: 'janv.',
  heures: '12 h – 17 h',
  lieu: 'École Plaisir d’Enfance',
  adresse: '56 rue du Pré-Saint-Gervais, 75019 Paris',
  slug: 'forum-2027',
} as const;
/** Anciennes adresses d'actualités partagées sur WhatsApp → nouvelle adresse. L'annonce du forum « le-10-janvier-… »
 *  est renommée au 17 par la correction de données C6 : la page renvoie vers la nouvelle adresse seulement si l'ancienne
 *  n'existe plus, ce qui marche que C6 soit appliquée avant ou après la mise en ligne du site. */
export const ANCIENNES_ADRESSES: Record<string, string> = {
  'le-10-janvier-toutes-les-familles-se-retrouvent-4f79b': 'le-17-janvier-toutes-les-familles-se-retrouvent-4f79b',
};
/** Ligne complète du forum, pour les billets et les messages : « Dimanche 17 janvier 2027 · 12 h – 17 h (heure de Paris) · École… ». */
export const FORUM_LIGNE = `${FORUM_DATE.libelleMaj} · ${FORUM_DATE.heures} (heure de Paris) · ${FORUM_DATE.lieu}, ${FORUM_DATE.adresse}`;

export type Pole = { id: string; nom: string; mission: string | null; ordre: number };
export type Service = { id: string; nom: string; description: string | null; pole_id: string | null; ordre: number };

export const POLES: Pole[] = [
  { id: 'juridique', nom: 'Juridique & Protection des familles', mission: "Aller au-devant des familles : assurances, banque, rapatriement, droits. Informer, conseiller et orienter gratuitement ; pour être défendu, divorcer, faire valoir ses droits ou faire relire un contrat, rendez-vous avec l'avocate de l'organisation.", ordre: 1 },
  { id: 'finances', nom: 'Finances & Développement', mission: "Bâtir le budget, chercher les ressources : subventions, sponsors, partenariats et avantages de la carte d'adhérent.", ordre: 2 },
  { id: 'solidarite', nom: 'Solidarité', mission: "D'abord l'accompagnement humain : accompagnants qui rendent visite, appels aux parents isolés, présence dans les épreuves.", ordre: 3 },
  { id: 'culture', nom: 'Culture & Patrimoine', mission: 'Cours de joola, mémoire des anciens, chants, danses, villages, registre des familles.', ordre: 4 },
  { id: 'education', nom: 'Éducation & Jeunesse', mission: 'Accompagner chaque jeune, de nos racines jusqu’à son avenir : orientation et avenir, programme citoyen, culture et sorties, voyage Sénégal 2027.', ordre: 5 },
  { id: 'communication', nom: 'Communication, Média & Édition', mission: 'Réseaux, site, magazine, relais interne, archives photo et vidéo.', ordre: 6 },
  { id: 'entrepreneuriat', nom: 'Entrepreneuriat', mission: "Structurer les projets, statut, financements, réseau de stages et d'emplois pour les jeunes.", ordre: 7 },
  { id: 'village', nom: 'Village & Développement', mission: 'Projets et partenariats en Casamance et en Gambie.', ordre: 8 },
];

export const SERVICES: Service[] = [
  { id: 'demarches', nom: 'Démarches & droits', description: 'Papiers français et sénégalais, nationalité, biens au pays, retraite, banque, courrier', pole_id: 'juridique', ordre: 1 },
  { id: 'sante', nom: 'Santé & solidarité', description: 'Maladie, hospitalisation, décès, besoin de présence', pole_id: 'solidarite', ordre: 2 },
  { id: 'emploi', nom: 'Emploi & stage', description: 'Trouver un stage, un emploi, préparer un entretien', pole_id: 'entrepreneuriat', ordre: 3 },
  { id: 'projet', nom: 'Projet & financement', description: 'Structurer un projet, un statut, un dossier de financement', pole_id: 'entrepreneuriat', ordre: 4 },
  { id: 'jeunesse', nom: 'Jeunesse & activités', description: 'Orientation, stages, programme citoyen, sorties, voyage Sénégal 2027', pole_id: 'education', ordre: 5 },
  { id: 'famille', nom: 'Famille & événements', description: 'Fonder un foyer, naissance, baptême, mariage, célébrations', pole_id: 'solidarite', ordre: 6 },
  { id: 'culture', nom: 'Culture & mémoire', description: 'Récits, langue joola, ressources, histoire des familles', pole_id: 'culture', ordre: 7 },
  { id: 'village', nom: 'Village & voyage', description: 'Séjour au pays, projets au village', pole_id: 'village', ordre: 8 },
  { id: 'adhesion', nom: 'Adhésion & carte', description: "Carte d'adhérent, cotisation, informations", pole_id: 'finances', ordre: 9 },
];

export const REGLAGES_DEFAUT: Record<string, string> = {
  tarif_carte: '30 € par an',
  tarif_cotisation: '30 € par mois',
  tarif_senior: '10 € par mois',
  lien_paiement: '',
  lien_don: '',
  email_contact: 'contactdiemekunda@gmail.com',
  siege: "Deuil-la-Barre (Val-d'Oise)",
  rna: 'W952016533',
  bandeau: `Forum des familles Diémé Kunda — ${FORUM_DATE.libelle}, 12 h – 17 h, Paris 19e`,
};

export const FORUM_APERCU = {
  id: 'apercu', slug: 'forum-2027', titre: 'Forum des familles Diémé Kunda',
  accroche: "Venez découvrir l'organisation familiale, ses pôles et ses projets.",
  description: "Un après-midi pour se retrouver, découvrir les pôles et adhérer. Accueil et restauration, salle Communication, salle Solidarité, salle Juridique & Finances, puis un parcours en trois univers : Culture & Patrimoine, Éducation & Jeunesse, Entrepreneuriat. Ouvert à toutes les familles.",
  lieu: FORUM_DATE.lieu, adresse: FORUM_DATE.adresse,
  debut: FORUM_DATE.debut, fin: FORUM_DATE.fin, capacite: 150, tarif: 'Gratuit · entrée libre',
  public: true, inscriptions_ouvertes: true,
};

export const LIENS: Record<string, string> = {
  pere: 'Diémé par le père',
  mere_asseumpoul: 'Diémé par la mère (Assempoul)',
  mariage: 'Par le mariage',
  ami: 'Ami de la maison Diémé',
};

/** Lien avec la maison tel qu'on l'affiche : « Par le mariage » (lien d'alliance) n'est jamais montré, ni à l'écran ni dans un export (décision du président). */
export const lienAffiche = (k?: string | null) => (!k || k === 'mariage' ? '' : LIENS[k] ?? '');

export const STATUTS_CARTE: Record<string, string> = {
  sans_carte: 'Pas encore de carte', active: 'Carte active', expiree: 'Carte expirée', suspendue: 'Carte suspendue',
};
/** Un seul vocabulaire pour la formule (conseil produit 30/12) : carte de membre = l'objet ; formule = Carte seule / Cotisant / Senior. */
export const FORMULES: Record<string, string> = { carte_seule: 'Carte seule', cotisant: 'Cotisant', senior: 'Senior' };
/** Statuts d'une demande : mêmes mots et mêmes couleurs dans l'espace des familles et dans le back-office.
 *  Résolue = le besoin est réglé (seule à porter la coche ✓) ; Clôturée = fermée sans suite, ou annulée par la famille. */
export const STATUTS_DEMANDE: Record<string, string> = {
  nouvelle: 'Nouvelle', prise_en_charge: 'Prise en charge', en_cours: 'En cours', resolue: 'Résolue', close: 'Clôturée',
};
/** Couleur de la pastille (classe CSS) : à attendre (orange), en cours (neutre), résolue (vert), clôturée (neutre, jamais verte). */
export const TON_STATUT: Record<string, string> = { nouvelle: 'att', prise_en_charge: '', en_cours: '', resolue: 'ok', close: '' };
export const AIDE_STATUTS = 'Résolue : le besoin est réglé. Clôturée : fermée sans suite, ou annulée par la famille.';
export const FONCTIONS: Record<string, string> = { responsable: 'Responsable de pôle', adjoint: 'Adjoint', charge_mission: 'Chargé de mission', jeune_releve: 'Jeune de la relève' };
export const OBJETS_PAIEMENT: Record<string, string> = {
  carte: "Carte d'adhésion", cotisation_mensuelle: 'Cotisation mensuelle', cotisation_senior: 'Cotisation senior',
  evenement: 'Événement', service: 'Service', don: 'Don', cagnotte: 'Cagnotte',
};
export const MOYENS: Record<string, string> = { especes: 'Espèces', helloasso: 'HelloAsso', prelevement: 'Prélèvement', virement: 'Virement', cheque: 'Chèque', carte_bancaire: 'Carte bancaire' };

export const fmtDate = (d: string | Date, opts: Intl.DateTimeFormatOptions = { dateStyle: 'full' }) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...opts }).format(new Date(d));
export const fmtHeure = (d: string | Date) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date(d));

/** « 20 h » ou « 20 h 30 » dans un fuseau donné (Paris par défaut). */
export const heureCourte = (d: string | Date, tz = 'Europe/Paris') =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(d)).replace(/\s/g, '').replace(':', ' h ').replace(/ h 00$/, ' h');
/** Fuseau du téléphone (Paris si inconnu). */
export const fuseauAppareil = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'; } catch { return 'Europe/Paris'; } };
/** Heure pour les membres : « 20 h (heure de Paris) », et « · 19 h chez vous » si le téléphone n'est pas à l'heure de Paris. */
export function heureLisible(d: string | Date, chezVous = true): string {
  const paris = heureCourte(d);
  const local = heureCourte(d, fuseauAppareil());
  return chezVous && local !== paris ? `${paris} (heure de Paris · ${local} chez vous)` : `${paris} (heure de Paris)`;
}
/** Nombre de jours de calendrier (heure de Paris) entre aujourd'hui et une date : 0 = aujourd'hui, 1 = demain. */
export function joursAvant(d: string | Date, maintenant: number = Date.now()): number {
  const jour = (t: number | Date | string) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(t));
  return Math.round((Date.parse(jour(d)) - Date.parse(jour(maintenant))) / 864e5);
}

/** Carte valable aujourd'hui : même règle que la base (carte_valide) — statut « active » et 31 décembre non dépassé (pas de délai de grâce). */
export function carteValable(p?: { statut?: string | null; carte_valide_jusquau?: string | null } | null): boolean {
  if (!p || p.statut !== 'active') return false;
  if (!p.carte_valide_jusquau) return true;
  return p.carte_valide_jusquau.slice(0, 10) >= new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
}

/** Fin de validité d'une carte payée tel jour : payée avant le 1er octobre, jusqu'au 31/12 de l'année ; à partir du 1er octobre, jusqu'au 31/12 de l'année suivante. */
export function finCarte(jour?: string): string {
  const d = jour ?? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const [a, m] = d.split('-').map(Number);
  return `${m >= 10 ? a + 1 : a}-12-31`;
}
/** Mois restants jusqu'en décembre, mois en cours compris. */
export const moisJusquADecembre = () => 13 - Number(new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', month: 'numeric' }).format(new Date()));
