// Les « Accès rapides » de l'accueil (Aujourd'hui, bloc 5). Pur : aucun import, testé par lib/accueil/acces.test.ts.
// Règle (31/12, retour du président) : aucune tuile ne répète un onglet de la barre du bas (Accueil · Famille · Ma carte ·
// Demandes · Moi). « Demander de l'aide » faisait doublon avec « Demandes » : remplacée par « Allô Cousin » (ex « Les talents de la famille »)
// (le nom vient de lib/talents.ts, TALENTS.titre ; le test vérifie qu'ils restent identiques).
export type TuileAcces = { vers: string; picto: string; titre: string; phrase: string; motDuJour?: boolean };

export const TUILES_ACCES: TuileAcces[] = [
  { vers: 'talents', picto: 'talents', titre: 'Allô Cousin', phrase: 'Trouver un cousin qui sait faire, proposer mon savoir-faire' },
  { vers: 'repertoire', picto: 'groupe', titre: 'Le répertoire', phrase: 'Retrouver un membre, lui écrire' },
  { vers: 'joola', picto: 'hautparleur', titre: 'Le mot du jour', phrase: 'Le mot du jour en joola', motDuJour: true },
  { vers: 'organigramme', picto: 'case', titre: 'Qui fait quoi', phrase: 'Le bureau, les pôles, les bénévoles' },
];
