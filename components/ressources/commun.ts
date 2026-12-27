// Ressources et orientation : vocabulaire partagé (espace membre et pôles).
export type Ressource = {
  id: string; pole_id: string; titre: string; description?: string | null; organisme?: string | null; lien?: string | null;
  lieu?: string | null; zone?: string | null; cibles?: string[] | null; age_min?: number | null; age_max?: number | null;
  gratuit?: boolean | null; date_limite?: string | null; statut?: string; source?: string; propose_par?: string | null;
  concernes?: number; recommandees?: number;
  // espace membre
  pour?: string[] | null; recommande?: boolean; message?: string | null; recommande_par?: string | null;
};

/** Publics visés : les mêmes mots que la base (fonction _cibles). */
export const CIBLES: [string, string][] = [
  ['tout_public', 'Tout le monde'],
  ['enfant', 'Enfants (moins de 12 ans)'], ['ado', 'Ados (12 à 15 ans)'], ['jeune', 'Jeunes (16 à 25 ans)'], ['etudiant', 'Étudiants'],
  ['parent', 'Parents d’enfants mineurs'], ['senior', 'Seniors (63 ans et plus)'], ['retraite', 'Retraités'],
  ['recherche_emploi', 'Personnes qui cherchent un emploi'], ['proprietaire', 'Propriétaires'], ['locataire', 'Locataires'], ['heberge', 'Personnes hébergées'],
  ['handicap', 'Handicap, TDAH, troubles DYS'],
  ['soutien_scolaire', 'Besoin de soutien scolaire'], ['orientation', 'Besoin d’orientation'], ['stage_alternance', 'Stage ou alternance'],
  ['activites', 'Activités et sorties'], ['garde', 'Garde d’enfant'],
  // L2b : besoins déclarés dans le profil (servent à l'envoi ciblé ; « santé » : pôle Solidarité seulement, avec l'accord)
  ['aide_caf', 'A demandé de l’aide : CAF et allocations'], ['aide_logement', 'A demandé de l’aide : logement'], ['aide_emploi', 'A demandé de l’aide : emploi et formation'],
  ['aide_papiers', 'A demandé de l’aide : papiers et démarches'], ['aide_scolarite', 'A demandé de l’aide : scolarité des enfants'], ['aide_juridique', 'A demandé de l’aide : questions juridiques'],
  ['aide_sante', 'A demandé de l’aide : santé et handicap (Solidarité)'],
];
export const libCible = (c: string) => CIBLES.find(([k]) => k === c)?.[1] ?? c;

export const ZONES = ['Paris', 'Val-d’Oise', 'Seine-Saint-Denis', 'Val-de-Marne', 'Hauts-de-Seine', 'Essonne', 'Yvelines', 'Seine-et-Marne', 'Île-de-France', 'Aisne', 'France', 'En ligne', 'Sénégal'];

/** Lien sûr : seulement http(s). */
export const lienSur = (l?: string | null) => (l && /^https?:\/\//i.test(l.trim()) ? l.trim() : null);
