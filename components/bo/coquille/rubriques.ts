// Les 6 rubriques du nouveau back-office (03 § 2.1, lib/bo/lexique RUBRIQUES) et qui les voit.
// « Réglages de la maison » n'est pas une rubrique : il est dans le menu de la personne.
import { RUBRIQUES } from '@/lib/bo/lexique';

export type CleRubrique = (typeof RUBRIQUES)[number]['cle'];
export type DefRubrique = { cle: CleRubrique; mot: string; court: string; icone: string };

/** Icônes des maquettes (04a) ; `court` : le mot de la barre basse du téléphone. */
export const RUBRIQUES_BO: DefRubrique[] = RUBRIQUES.map((r) => ({
  ...r,
  icone: ({ journee: 'soleil', demandes: 'demandes', personnes: 'carnet', activites: 'calendrier', finances: 'caisse', bilan: 'tableau' } as const)[r.cle],
  court: ({ journee: 'Journée', demandes: 'Demandes', personnes: 'Personnes', activites: 'Activités', finances: 'Finances', bilan: 'Bilan' } as const)[r.cle],
}));

/** Ce que la coquille sait du rôle (calculé par app/admin/page.tsx à partir de mes_acces(), jamais décidé ici : la base refuse le reste). */
export type RoleCoquille = {
  /** voit_finances() : trésorier, adjoint, président, vice-président. Seul critère de la rubrique Finances. */
  voitFinances: boolean;
  /** bilan_maison : présidence et bureau (toute la maison), direction d'un pôle (le sien). Un bénévole va à « Mon engagement ». */
  voitBilan: boolean;
  /** au moins un écran de la rubrique est ouvert à la personne (sinon la rubrique ne s'affiche pas). */
  ouvertes: Partial<Record<CleRubrique, boolean>>;
};

export function rubriquesVisibles(r: RoleCoquille): DefRubrique[] {
  return RUBRIQUES_BO.filter((x) => {
    if (x.cle === 'finances') return r.voitFinances;
    if (x.cle === 'bilan') return r.voitBilan;
    return x.cle === 'journee' || !!r.ouvertes[x.cle];
  });
}

/** Barre basse du téléphone (maquette 04b) : Journée · Demandes · Personnes · Scanner, puis « Plus ». */
export const BAS_TELEPHONE: CleRubrique[] = ['journee', 'demandes', 'personnes', 'activites'];
