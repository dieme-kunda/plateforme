'use client';
// Les tâches de diffusion du pôle Communication (accueil_fil.sql, taches_communication()), lues une fois et partagées :
// l'écran « Diffusion » (Activités et annonces), le groupe « Diffusion » de Ma journée et le compteur de la barre.
// Relu après chaque geste, au retour sur l'onglet et toutes les deux minutes. Base sans la fonction : `absente` (rien ne s'affiche).
import { useEffect, useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fonctionManquante } from '@/lib/bo/api';

export type ActionDiffusion = { mot: string; vers?: string; copier?: boolean; marquer?: boolean; conversation?: string; preparer?: boolean; envoyer?: boolean; publier?: boolean; habiller?: boolean };
export type ContenuDiffusion = { objet: 'publication' | 'evenement'; id: string; titre: string; texte?: string | null; image?: string | null };
export type Brouillon = { titre: string; corps?: string | null; cible: string; valeur?: string | null; url?: string | null };
export type CarteDiffusion = {
  cle: string; genre: string; ordre: number; mot: string; precision?: string; titre: string; texte?: string; action: ActionDiffusion;
  copie?: string; brouillon?: Brouillon; contenu?: ContenuDiffusion; message?: Brouillon & { id: string }; evenement?: { id: string; titre: string; debut: string; slug?: string | null };
};
export type JourDiffusion = { jour: string; mots: string; aujourdhui: boolean; items: { genre: string; titre: string; heure?: string }[] };
export type Diffusion = { peut_envoyer: boolean; une: { actifs: number; places: number }; cartes: CarteDiffusion[]; semaine: JourDiffusion[] };
export type EtatDiffusion = { data: Diffusion | null; erreur: string | null; absente: boolean; charge: boolean };

let etat: EtatDiffusion = { data: null, erreur: null, absente: false, charge: false };
let enCours: Promise<void> | null = null;
const ecouteurs = new Set<() => void>();
let abonnes = 0; let arret: (() => void) | null = null;
const publier = (e: Partial<EtatDiffusion>) => { etat = { ...etat, ...e }; ecouteurs.forEach((f) => f()); };

export function rechargerDiffusion(): Promise<void> {
  if (enCours) return enCours;
  enCours = (async () => {
    const { data, error } = await createClient().rpc('taches_communication');
    if (error) {
      if (fonctionManquante(error) || error.code === '42501') publier({ absente: true, charge: true, erreur: null, data: null });
      else publier({ erreur: error.message || 'Les tâches de diffusion n’ont pas pu être chargées.', charge: true });
    } else publier({ data: data as Diffusion, erreur: null, absente: false, charge: true });
  })().finally(() => { enCours = null; });
  return enCours;
}
function demarrer() {
  rechargerDiffusion();
  const vis = () => { if (document.visibilityState === 'visible') rechargerDiffusion(); };
  document.addEventListener('visibilitychange', vis);
  const t = setInterval(() => rechargerDiffusion(), 120000);
  return () => { document.removeEventListener('visibilitychange', vis); clearInterval(t); };
}
function sAbonner(f: () => void) {
  ecouteurs.add(f);
  if (abonnes++ === 0) arret = demarrer();
  return () => { ecouteurs.delete(f); if (--abonnes === 0) { arret?.(); arret = null; } };
}
const VIDE: EtatDiffusion = { data: null, erreur: null, absente: false, charge: false };
const rien = () => () => {};

export function useDiffusion(actif = true): EtatDiffusion {
  const e = useSyncExternalStore(actif ? sAbonner : rien, () => (actif ? etat : VIDE), () => VIDE);
  useEffect(() => { if (actif && !etat.charge) rechargerDiffusion(); }, [actif]);
  return e;
}

/** Les cartes de Ma journée : tout pour le pôle Communication ; pour le bureau, seulement les messages proposés à relire et envoyer. */
/** `journee` : ma_journee() ; une bonne nouvelle qu'elle montre déjà (« Pour la maison ») n'est pas répétée dans la diffusion. */
export function cartesJournee(d: Diffusion | null, qui: { communication: boolean; bureau: boolean },
  journee?: { groupes: { items?: { genre?: string; annonce_id?: string | null }[] }[] } | null): CarteDiffusion[] {
  if (!d) return [];
  const deja = new Set<string>();
  (journee?.groupes ?? []).forEach((g) => (g.items ?? []).forEach((e) => { if (e.genre === 'annonce' && e.annonce_id) deja.add(`bn:${e.annonce_id}:publier`); }));
  const l = d.cartes.filter((c) => !deja.has(c.cle));
  if (qui.communication) return l;
  if (qui.bureau) return l.filter((c) => c.genre === 'message_propose');
  return [];
}
