// Fonds d'avenir : vocabulaire partagé entre l'espace membre et la commission.

export const TYPES_PROJET: [string, string][] = [
  ['permis', 'Permis de conduire'], ['etudes', 'Études ou formation'], ['logement', 'Logement'], ['outil', 'Outil de travail'],
  ['entreprise', 'Créer une activité'], ['pret_bancaire', 'Préparer un prêt bancaire'], ['village', 'Projet au village'], ['autre', 'Autre projet'],
];
export const libType = (k?: string | null) => TYPES_PROJET.find(([c]) => c === k)?.[1] ?? 'Projet';

/** Aides publiques à demander d'abord, par type de projet (étude du 19/12/2026, à mettre à jour chaque année). */
export const AIDES_PUBLIQUES: Record<string, string[]> = {
  permis: ['Permis à 1 € par jour (15–25 ans)', 'VO Tremplin du Val-d’Oise (18–30 ans)', 'Chèque permis Île-de-France (retour annoncé début 2027)', 'CPF (compte formation)'],
  etudes: ['Bourse du Crous (dossier social étudiant, du 1er mars au 31 mai)', 'Aide spécifique du Crous', 'Prêt étudiant garanti par l’État'],
  logement: ['Visale (caution gratuite d’Action Logement)', 'Avance Loca-Pass (dépôt de garantie)', 'FSL du Département (par une assistante sociale)', 'Aide à l’installation de la Caf'],
  entreprise: ['Initiative France (prêt d’honneur)', 'Adie (microcrédit)', 'France Active'],
  pret_bancaire: ['Point conseil budget (gratuit)', 'Microcrédit personnel accompagné'],
  village: ['FAISE (prêt de l’État sénégalais aux Sénégalais de l’extérieur)'],
  outil: [], autre: [],
};
export const STATUTS_AIDE: [string, string][] = [['a_demander', 'À demander'], ['demandee', 'Demandée'], ['obtenue', 'Obtenue'], ['refusee', 'Refusée']];
export type Aide = { nom: string; statut: string; montant?: string };

export const STATUTS_DOSSIER: Record<string, [string, string]> = {
  brouillon: ['Brouillon', 'att'], depose: ['Déposé', 'att'], incomplet: ['Pièces à ajouter', 'err'], instruction: ['En étude', 'att'],
  audition: ['Audition prévue', 'att'], deliberation: ['La commission délibère', 'att'], accorde: ['Accordé', 'ok'], accorde_partiel: ['Accordé en partie', 'ok'],
  reporte: ['Reporté', 'att'], refuse: ['Pas retenu', 'err'], verse: ['Versé', 'ok'], en_remboursement: ['En remboursement', 'ok'],
  mediation: ['Médiation familiale', 'att'], solde: ['Soldé', 'ok'], clos: ['Clos', 'att'], abandonne: ['Clos', 'att'],
};
export const libStatut = (k: string) => STATUTS_DOSSIER[k]?.[0] ?? k;
export const tonStatut = (k: string) => STATUTS_DOSSIER[k]?.[1] ?? 'att';

/** Grille de la commission : les 7 critères de l'annexe C du règlement intérieur, pondérés sur 100. */
export const CRITERES: [string, string, number, string][] = [
  ['besoin', 'Besoin réel', 20, 'La situation décrite est exacte et complète'],
  ['solidite', 'Solidité', 20, 'Chiffres vérifiables, devis, étapes réalistes'],
  ['personne', 'La personne à sa place', 15, 'Compétences, temps et volonté de porter le projet'],
  ['impact', 'Impact durable', 20, 'Débloque, forme, équipe, libère'],
  ['urgence', 'Urgence', 10, 'Maladie, deuil, rapatriement : prioritaires'],
  ['historique', 'Historique', 10, 'Comptes rendus d’usage des aides précédentes honorés'],
  ['equilibre', 'Équilibre du fonds', 5, 'Dans le plafond, la réserve des épreuves préservée'],
];

export const euros = (n: any) => `${Number(n ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
export const nombre = (s: string) => { const n = Number(String(s ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

/** Reste à financer : coût − aides obtenues − apport. */
export const resteACharge = (cout: number, aides: Aide[], apport: number) =>
  Math.max(0, Math.round((cout - aides.filter((a) => a.statut === 'obtenue').reduce((s, a) => s + nombre(a.montant ?? ''), 0) - apport) * 100) / 100);

/** Mensualité d'un prêt à 0 % : montant ÷ durée, arrondi à l'euro supérieur. */
export const mensualite = (pret: number, duree: number) => (duree > 0 ? Math.ceil(pret / duree) : 0);
