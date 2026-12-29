// Le code couleur du back-office : une couleur + une icône + un mot, toujours ensemble (maquettes, commun.css « ty-* »).
// Copie de la table bo_types (bo1_socle.sql). La couleur ne porte jamais seule l'information.
import type { TypeChose, TypeAccompagnement, GroupeListe } from './types';

export type DefType = { cle: TypeChose; mot: string; aide: string; couleur: string; classe: string; icone: string; ordre: number;
  texte: string; fond: string; bord: string };

/** Contrastes texte/fond ≥ 4,8:1 (maquettes 28/12, 0 h 53). Les jetons latérite, mil, rizière, nuit et banco viennent de app/jetons-v9.css. */
export const TYPES: Record<TypeChose, DefType> = {
  urgence:     { cle: 'urgence',     mot: 'Urgence, deuil', aide: 'en premier',          couleur: 'laterite', classe: 'ty-urgence',   icone: 'alerte',    ordre: 1, texte: 'var(--laterite)', fond: 'var(--laterite-fond)', bord: 'var(--laterite)' },
  point_suivi: { cle: 'point_suivi', mot: 'Point de suivi', aide: 'appel à une famille', couleur: 'indigo',   classe: 'ty-appel',     icone: 'telephone', ordre: 2, texte: '#2B3768', fond: '#D9DEEF', bord: '#2B3768' },
  rdv:         { cle: 'rdv',         mot: 'Rendez-vous',    aide: 'à heure fixe',        couleur: 'mil',      classe: 'ty-rdv',       icone: 'horloge',   ordre: 3, texte: 'var(--mil)', fond: 'var(--mil-fond)', bord: '#A8741A' },
  orienter:    { cle: 'orienter',    mot: 'Orienter',       aide: 'vers un service',     couleur: 'mangrove', classe: 'ty-orienter',  icone: 'boussole',  ordre: 4, texte: '#1F4A4A', fond: '#D5E3E2', bord: '#1F4A4A' },
  relais:      { cle: 'relais',      mot: 'Relais',         aide: 'd’un autre pôle',     couleur: 'karite',   classe: 'ty-relais',    icone: 'relais',    ordre: 5, texte: '#5C4330', fond: '#E8DCCF', bord: '#8C6A4F' },
  mobiliser:   { cle: 'mobiliser',   mot: 'Mobiliser',      aide: 'annonce, anciens',    couleur: 'prune',    classe: 'ty-mobiliser', icone: 'groupe',    ordre: 6, texte: '#6B4C7A', fond: '#EEE6F1', bord: '#6B4C7A' },
  lire:        { cle: 'lire',        mot: 'À lire',         aide: 'la famille a avancé', couleur: 'riziere',  classe: 'ty-lire',      icone: 'coche',     ordre: 7, texte: 'var(--riziere)', fond: 'var(--riziere-fond)', bord: 'var(--riziere)' },
  expliquer:   { cle: 'expliquer',   mot: 'Expliquer',      aide: 'guide, fiche',        couleur: 'nuit',     classe: 'ty-expliquer', icone: 'livre',     ordre: 8, texte: 'var(--nuit)', fond: 'var(--banco)', bord: 'var(--nuit)' },
};

/** La légende repliable, dans l'ordre. */
export const LEGENDE: DefType[] = Object.values(TYPES).sort((a, b) => a.ordre - b.ordre);

/** Le type de couleur d'une tâche d'accompagnement (appel et déplacement exceptionnels : point de suivi et rendez-vous). */
export const typeDeTache = (t: TypeAccompagnement): TypeChose =>
  t === 'appel' ? 'point_suivi' : t === 'deplacement' ? 'rdv' : (t as TypeChose);

/** Le type de couleur d'un groupe de la liste. */
export const TYPE_GROUPE: Partial<Record<GroupeListe, TypeChose>> = {
  urgent: 'urgence', heure_fixe: 'rdv', points_du_jour: 'point_suivi', bloquees: 'orienter', ont_avance: 'lire',
  pour_la_maison: 'mobiliser', a_prendre: 'lire', sans_referent: 'urgence',
};

/** Classe CSS d'étiquette (maquettes) : <span className={classeType('relais')}>. */
export const classeType = (t: TypeChose) => `ty ${TYPES[t].classe}`;
/** Classe CSS de la barre de couleur à gauche d'une carte. */
export const classeBord = (t: TypeChose) => `bord-${TYPES[t].classe.replace('ty-', '')}`;
