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
export const STATUTS_AIDE: [string, string][] = [['a_demander', 'À demander'], ['demandee', 'Demandée'], ['obtenue', 'Obtenue'], ['refusee', 'Refusée'], ['pas_droit', 'Pas droit']];
export type Aide = { nom: string; statut: string; montant?: string };

export const STATUTS_DOSSIER: Record<string, [string, string]> = {
  brouillon: ['Brouillon', 'att'], depose: ['Déposé', 'att'], incomplet: ['Pièces à ajouter', 'err'], instruction: ['En étude', 'att'],
  audition: ['Audition prévue', 'att'], deliberation: ['La commission délibère', 'att'], accorde: ['Accordé', 'ok'], accorde_partiel: ['Accordé en partie', 'ok'],
  reporte: ['Reporté', 'att'], refuse: ['Pas retenu', 'err'], verse: ['Versé', 'ok'], en_remboursement: ['En remboursement', 'ok'],
  mediation: ['Médiation familiale', 'att'], solde: ['Soldé', 'ok'], clos: ['Clos', 'att'], abandonne: ['Clos', 'att'],
  contrat_a_signer: ['Contrat à signer', 'att'], verse_partiel: ['Versé en partie', 'ok'], en_retard: ['En retard', 'err'], suspendu: ['Mensualités suspendues', 'att'],
};

/** Forme d'aide souhaitée par le demandeur (la commission décide). */
export const FORMES: [string, string, string][] = [
  ['mixte', 'Une part donnée, une part prêtée', 'Le plus courant.'],
  ['pret', 'Un prêt à 0 %', 'Vous rendez tout, sans frais, à votre rythme.'],
  ['don', 'Une aide donnée', 'Rien à rendre ; réservée aux situations les plus serrées.'],
  ['sans_avis', 'Je laisse la commission choisir', ''],
];
export const libForme = (k?: string | null) => FORMES.find(([c]) => c === k)?.[1] ?? '';

/** Pièces à joindre, par type de projet (le devis, le bail…). */
export const NATURES_PIECE: [string, string][] = [
  ['devis', 'Devis'], ['facture', 'Facture'], ['bail', 'Bail ou promesse de bail'], ['attestation_aide', 'Attestation d’une aide publique'],
  ['refus_aide', 'Refus d’une aide publique'], ['scolarite', 'Certificat de scolarité ou d’inscription'], ['budget', 'Budget ou plan de financement'], ['autre', 'Autre pièce'],
];
export const PIECES_CONSEILLEES: Record<string, string[]> = {
  permis: ['devis'], etudes: ['scolarite', 'devis'], logement: ['bail', 'attestation_aide'], outil: ['devis'],
  entreprise: ['budget', 'devis'], pret_bancaire: ['budget'], village: ['devis', 'budget'], autre: ['devis'],
};
export const libPiece = (k?: string | null) => NATURES_PIECE.find(([c]) => c === k)?.[1] ?? 'Pièce';

/** Liens à déclarer par un membre de la commission (le déport suit le règlement). */
export const LIENS: [string, string, boolean][] = [
  ['meme_foyer', 'Nous vivons dans le même foyer', true], ['conjoint', 'Conjoint', true], ['parent_enfant', 'Parent ou enfant', true],
  ['frere_soeur', 'Frère ou sœur', true], ['grand_parent', 'Grand-parent ou petit-enfant', true], ['associe', 'Associé ou employeur', true],
  ['accompagnant', 'J’ai aidé à préparer ce dossier', true], ['oncle_tante', 'Oncle, tante, neveu ou nièce', false], ['cousin', 'Cousin ou cousine', false],
  ['autre', 'Autre lien', false],
];

/** Échéancier simulé d'un prêt à 0 % : mensualités arrondies à l'euro supérieur, la dernière ajuste (même règle que la base). */
export function simulerEcheancier(pret: number, duree: number) {
  if (!(pret > 0) || !(duree > 0)) return { n: 0, m: 0, derniere: 0 };
  const m = Math.ceil(pret / duree);
  const n = Math.ceil(pret / m);
  return { n, m, derniere: Math.round((pret - m * (n - 1)) * 100) / 100 };
}
/** Date de la 1re mensualité, dite partout comme dans le contrat et l'échéancier de la base (_avenir_generer_echeancier) :
 *  le différé se compte depuis le versement complet ; la 1re mensualité tombe le 5 du (différé + 1)e mois qui suit. */
export function premiereMensualite(differe: number | null | undefined, jour = 5) {
  const d = Math.max(0, Math.round(Number(differe) || 0));
  return `la première le ${jour} du ${d > 0 ? `${d + 1}e mois` : 'mois'} qui suit le versement complet${d > 0 ? ` (différé de ${d} mois)` : ''}`;
}
export const libStatut = (k: string) => STATUTS_DOSSIER[k]?.[0] ?? k;
export const tonStatut = (k: string) => STATUTS_DOSSIER[k]?.[1] ?? 'att';

/** Grille de la commission sur 100 (cadre du 29/12, acteurs/FONDS-AVENIR/00-CADRE.md) : même pondération que voter_avenir. */
export const CRITERES: [string, string, number, string][] = [
  ['besoin', 'Besoin réel', 25, 'La situation décrite est exacte ; le reste à financer est réel'],
  ['utilite', 'Utilité du projet', 20, 'Débloque un emploi, une formation, un logement, une activité'],
  ['preparation', 'Préparation', 15, 'Devis, étapes réalistes, aides publiques demandées'],
  ['efforts', 'Efforts déjà faits', 15, 'Apport, démarches, épargne, ce que la personne a déjà tenté'],
  ['remboursement', 'Capacité à rembourser', 10, 'Pour la part prêtée : un rythme possible sans mettre le foyer en difficulté'],
  ['engagement', 'Engagement pour la famille (bonus)', 10, 'Bénévolat, transmission, présence dans la maison'],
  ['audition', 'Audition', 5, 'Clarté, sincérité, réponses aux questions'],
];

/** Format monétaire : « 1 200 € », ou deux décimales dès qu'il y a des centimes (« 5 155,50 € »). */
export const euros = (n: any) => { const x = Math.round(Number(n ?? 0) * 100) / 100; return `${x.toLocaleString('fr-FR', Number.isInteger(x) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`; };
export const nombre = (s: string) => { const n = Number(String(s ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

/** Reste à financer : coût − aides obtenues − apport. */
export const resteACharge = (cout: number, aides: Aide[], apport: number) =>
  Math.max(0, Math.round((cout - aides.filter((a) => a.statut === 'obtenue').reduce((s, a) => s + nombre(a.montant ?? ''), 0) - apport) * 100) / 100);

/** Mensualité d'un prêt à 0 % : montant ÷ durée, arrondi à l'euro supérieur. */
export const mensualite = (pret: number, duree: number) => (duree > 0 ? Math.ceil(pret / duree) : 0);
