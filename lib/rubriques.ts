// Rubriques des actualités de la maison (publications) et correspondance pour les activités de l'agenda.
export type Rubrique = 'evenement' | 'cours' | 'information' | 'carnet' | 'appel';
export const RUBRIQUES: [Rubrique, string, string][] = [
  ['evenement', 'Événements', 'Sorties, rencontres, rendez-vous de la maison'],
  ['cours', 'Cours', 'Cours, ateliers, cours du soir'],
  ['information', 'Informations', 'Nouvelles et informations pratiques'],
  ['carnet', 'Carnet', 'Naissances, mariages, décès'],
  ['appel', 'Appels aux dons', 'Collectes et dons'],
];
export const nomRubrique = (r?: string | null) => RUBRIQUES.find(([k]) => k === r)?.[1] ?? 'Informations';
/** Une activité de l'agenda se range dans « Cours » (cours, ateliers) ou « Événements » (le reste). */
export const rubriqueActivite = (type?: string | null): Rubrique => (type === 'cours' || type === 'atelier' ? 'cours' : 'evenement');

export const ENVELOPPES: [string, string, string][] = [
  ['courses', 'Les courses, maintenant', 'Les repas et l’accueil des visites au lieu de recueillement.'],
  ['obseques', 'Les obsèques ou le rapatriement', 'L’inhumation ici, ou l’accompagnement du corps au pays et les billets de la famille proche.'],
  ['apres', 'L’après', 'Soutenir la famille dans les semaines qui suivent.'],
];
export const nomEnveloppe = (e?: string | null) => ENVELOPPES.find(([k]) => k === e)?.[1] ?? '—';

// Lien d'une personne avec la maison (inscriptions, base de contacts)
export const LIENS_MAISON: [string, string][] = [['dieme', 'Famille Diémé'], ['joola', 'Joola'], ['ami', 'Ami de la famille'], ['autre', 'Autre, découverte']];
export const nomLien = (l?: string | null) => LIENS_MAISON.find(([k]) => k === l)?.[1] ?? '';
// Format d'une activité
export const FORMATS: [string, string][] = [['sur_place', 'Sur place'], ['visio', 'En visio'], ['mixte', 'Sur place et en visio']];
export const nomFormat = (f?: string | null) => FORMATS.find(([k]) => k === f)?.[1] ?? 'Sur place';
