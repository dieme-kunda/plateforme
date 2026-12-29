'use client';
// Les données de « Ma journée », lues une seule fois et partagées : l'écran (MaJournee) et le compteur de la barre
// (coquille, app/admin/page.tsx) lisent le même ma_journee(). Relu après chaque geste, à chaque notification
// (EVT_NOTIF), au retour sur l'onglet et toutes les deux minutes.
// `socle` : 'oui' (ma_journee répond), 'non' (la base n'a pas encore le socle : l'écran actuel « À traiter » reste),
// 'hors' (la base répond que Ma journée n'est pas pour cette personne, par exemple la trésorerie hors pôle : l'écran actuel reste),
// '?' (pas encore lu).
import { useEffect, useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { maJournee, fonctionManquante } from '@/lib/bo/api';
import type { MaJournee } from '@/lib/bo/types';
import { EVT_NOTIF } from '@/components/Notifications';

export type EtatJournee = { data: MaJournee | null; erreur: string | null; socle: '?' | 'oui' | 'non' | 'hors'; charge: boolean };

let etat: EtatJournee = { data: null, erreur: null, socle: '?', charge: false };
let enCours: Promise<void> | null = null;
const ecouteurs = new Set<() => void>();
let abonnes = 0; let arret: (() => void) | null = null;

const publier = (e: Partial<EtatJournee>) => { etat = { ...etat, ...e }; ecouteurs.forEach((f) => f()); };

export function rechargerJournee(): Promise<void> {
  if (enCours) return enCours;
  enCours = (async () => {
    const { data, error } = await maJournee(createClient());
    if (error) {
      if (fonctionManquante(error)) publier({ socle: 'non', charge: true, erreur: null });
      else if (error.code === 'P0001' && !etat.data) publier({ socle: 'hors', charge: true, erreur: null });
      else publier({ erreur: error.message || 'Ma journée n’a pas pu être chargée.', charge: true, socle: etat.socle === '?' ? 'oui' : etat.socle });
    } else publier({ data, erreur: null, socle: 'oui', charge: true });
  })().finally(() => { enCours = null; });
  return enCours;
}

function demarrer() {
  rechargerJournee();
  const f = () => { rechargerJournee(); };
  const vis = () => { if (document.visibilityState === 'visible') f(); };
  window.addEventListener(EVT_NOTIF, f);
  document.addEventListener('visibilitychange', vis);
  const t = setInterval(f, 120000);
  return () => { window.removeEventListener(EVT_NOTIF, f); document.removeEventListener('visibilitychange', vis); clearInterval(t); };
}
function sAbonner(f: () => void) {
  ecouteurs.add(f);
  if (abonnes++ === 0) arret = demarrer();
  return () => { ecouteurs.delete(f); if (--abonnes === 0) { arret?.(); arret = null; } };
}
const VIDE: EtatJournee = { data: null, erreur: null, socle: '?', charge: false };
const rien = () => () => {};

/** `actif = false` : ne lit rien (écran d'accroche, personne hors équipe). */
export function useMaJournee(actif = true): EtatJournee {
  const e = useSyncExternalStore(actif ? sAbonner : rien, () => (actif ? etat : VIDE), () => VIDE);
  useEffect(() => { if (actif && !etat.charge) rechargerJournee(); }, [actif]);
  return e;
}

/** Lignes de l'écran d'avant (mes_a_traiter) que Ma journée garde en cartes, parce qu'elle ne les range pas encore elle-même :
 *  permanence décès, sortie de caisse, Fonds d'avenir, accompagnateur d'activité, pôle sans direction, courrier à trier,
 *  tâche d'avant (sauf si sa demande est déjà dans la journée). Les lignes de demandes sont remplacées par la journée ;
 *  les nouveaux inscrits et les propositions à trier ont leur ligne repliée. */
export const ANCIENNES_GARDEES = new Set(['deces_permanence', 'cagnotte_sortie', 'avenir_depose', 'avenir_vote', 'accompagnement', 'pole_sans_direction',
  'courrier_a_trier', 'tache_interne',
  // tresorerie : l'argent qui attend un accord (dépenses, remboursements, versements du Fonds), dépôts en retard, paiements en ligne
  'argent_a_valider', 'especes_a_deposer', 'paiement_double', 'paiements_en_ligne']);
export const ancienneGardee = (l: { type: string; demande_id?: string | null }, dansJournee: Set<string>) =>
  ANCIENNES_GARDEES.has(l.type) && !(l.type === 'tache_interne' && l.demande_id && dansJournee.has(l.demande_id));

/** Le compteur de la barre : les choses de la base, plus les lignes d'avant gardées. */
export function compteJournee(j: MaJournee | null, anciennes: { type: string; demande_id?: string | null }[] | null): number {
  if (!j) return 0;
  const dans = new Set<string>();
  j.groupes.forEach((g) => (g.lignes ?? []).forEach((l) => dans.add(l.demande_id)));
  return nombreChoses(j) + (anciennes ?? []).filter((l) => ancienneGardee(l, dans)).length;
}

/** Le nombre de choses du jour (cartes numérotées) : ce que la base a rangé dans les groupes. */
export function nombreChoses(j: MaJournee | null): number {
  if (!j) return 0;
  return j.groupes.reduce((n, g) => n + (g.items ? g.items.length : g.lignes.length), 0);
}
