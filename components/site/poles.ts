// Les pôles tels que le site public les présente (accueil et pages /poles/<id>).
// Contenu repris tel quel de l'ancienne grille de cartes de l'accueil (components/Site.tsx) : rien de nouveau n'est promis.
// L'identifiant est celui de la table « poles » (lib/donnees.ts) ; `service` ouvre le bon formulaire de demande dans l'espace.

export type PoleSite = {
  id: string; nom: string; phrase: string; service: string; picto: string; offres: string[]; bientot?: boolean;
};

export const POLES_SITE: PoleSite[] = [
  { id: 'juridique', nom: 'Juridique et protection des familles', phrase: 'Vos droits, vos papiers, votre banque.', service: 'demarches',
    picto: '<path d="M24 6v34M14 40h20M10 12h28M10 12l-6 14h12zM38 12l-6 14h12z"/>',
    offres: ['Bilan protection : assurances, rapatriement', 'Retraite, loyer, CAF, impôts', 'Succession, maison au pays', 'Rendez-vous avec l’avocate de l’organisation'] },
  { id: 'solidarite', nom: 'Solidarité', phrase: 'Personne ne traverse seul une épreuve.', service: 'sante',
    picto: '<path d="M8 26c6-8 12-8 16-2 4-6 10-6 16 2-6 8-16 14-16 14S14 34 8 26z"/>',
    offres: ['Visites aux parents isolés', 'Appels réguliers aux anciens', 'Permanences d’information', 'Cellule recueillement et protocole du deuil'] },
  { id: 'finances', nom: 'Finances et développement', phrase: 'Une maison qui tient ses comptes.', service: 'adhesion',
    picto: '<circle cx="24" cy="24" r="16"/><path d="M24 14v20M19 18h8a3 3 0 010 6h-6a3 3 0 000 6h9"/>',
    offres: ['Carte, cotisations, reçus', 'Avantages chez les partenaires', 'Places de CSE pour les sorties', 'Ateliers budget pour les jeunes'] },
  { id: 'education', nom: 'Éducation et jeunesse', phrase: 'Préparer le prochain pas.', service: 'jeunesse',
    picto: '<path d="M4 18l20-10 20 10-20 10zM12 22v10c6 5 18 5 24 0V22"/>',
    offres: ['Orientation et avenir : de la 3e aux études, stages et alternance', 'Programme citoyen : visiter les institutions', 'Culture et sorties toute l’année', 'Voyage Sénégal 2027 pour les 18-23 ans', 'Cours du soir en petits groupes'] },
  { id: 'culture', nom: 'Culture et patrimoine', phrase: 'Le nom, la langue, le village.', service: 'culture',
    picto: '<path d="M10 40V18l14-10 14 10v22M18 40V28h12v12"/>',
    offres: ['Cours de joola', 'Mémoire des anciens', 'Coutumes : baptême, mariage, deuil', 'Registre et fromager des familles'] },
  { id: 'communication', nom: 'Communication, média et édition', phrase: 'Que chacun sache ce qui se passe.', service: 'adhesion',
    picto: '<path d="M8 20h8l14-8v24l-14-8H8zM36 18c3 3 3 9 0 12"/>',
    offres: ['Annonces et comptes rendus', 'Vidéos pour les parents', 'Magazine et podcast', 'Archives photo et vidéo'] },
  { id: 'entrepreneuriat', nom: 'Entrepreneuriat', phrase: 'Commencer avec ce qu’on a.', service: 'projet',
    picto: '<path d="M6 40l12-14 8 8 16-20M32 14h10v10"/>',
    offres: ['Accompagnement de projet', 'Statut, dossier de financement', 'Annuaire des services des membres', 'Offres de stages et d’emplois'] },
  { id: 'village', nom: 'Village et développement', phrase: 'La Casamance, notre adresse. Un pôle en préparation.', service: 'village', bientot: true,
    picto: '<path d="M24 42s-14-12-14-24a14 14 0 0128 0c0 12-14 24-14 24z"/><circle cx="24" cy="18" r="5"/>',
    offres: ['Séjours en familles coordonnés', 'Projets au village', 'Partenariats Casamance et Gambie', 'Fiches pratiques : terrain, construction'] },
];

export const poleSite = (id: string) => POLES_SITE.find((p) => p.id === id);

/** Les quatre temps d'une demande, communs à tous les pôles (repris de « Comment ça se passe » de l'accueil). */
export const ETAPES_DEMANDE: [string, string][] = [
  ['Vous écrivez au pôle', 'Depuis votre espace, en quelques questions. Ou vous appelez la maison.'],
  ['Le pôle vous recontacte', 'Un référent prend la demande et vous rappelle comme vous l’avez choisi.'],
  ['On cherche avec vous', 'Vos droits, le bon dossier, le bon organisme, ou un professionnel de confiance.'],
  ['On fait le point', 'Quand c’est réglé, vous nous dites si l’aide vous a servi.'],
];

/** Adresse d'une demande : directement dans l'espace, ou par la connexion pour un visiteur. */
export const lienDemande = (connecte: boolean, service: string, motif?: string) => {
  const u = `/espace?service=${service}${motif ? `&motif=${encodeURIComponent(motif)}` : ''}#demandes`;
  return connecte ? u : `/connexion?suite=${encodeURIComponent(u)}`;
};
/** Même principe pour une page précise de l'espace (ex. rendez-vous avec l'avocate). */
export const lienEspace = (connecte: boolean, cible: string) => (connecte ? cible : `/connexion?suite=${encodeURIComponent(cible)}`);

export const URGENCE = '06 52 35 89 60';
export const URGENCE_TEL = '+33652358960';
