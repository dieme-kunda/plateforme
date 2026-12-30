'use client';
// Communication (30/12) : mesure d'impact SANS traçage individuel. Le navigateur envoie un simple « +1 » au compteur du
// contenu (compter_contenu : vues, touchers « Je m'inscris », ouvertures depuis la une, partages) ; aucune personne, aucun
// identifiant, aucun cookie. Une vue n'est comptée qu'une fois par visite (sessionStorage). Une erreur ne gêne jamais l'écran.
import { createClient } from '@/lib/supabase/client';

export type ObjetMesure = 'publication' | 'evenement';
export type GesteMesure = 'vue' | 'inscription' | 'une' | 'partage';

export function mesurer(objet: ObjetMesure, id: string | null | undefined, geste: GesteMesure) {
  if (!id || typeof window === 'undefined') return;
  if (geste === 'vue') {
    const k = `dk-vu:${objet}:${id}`;
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { /* navigation privée : on compte quand même */ }
  }
  try { createClient().rpc('compter_contenu', { p_objet: objet, p_id: id, p_geste: geste }).then(() => {}, () => {}); } catch { /* rien */ }
}

/** Lien ouvert depuis « À la une » : ?une=1 sur l'adresse de la fiche (lu par la fiche, qui compte « depuis la une »). */
export const depuisLaUne = (href: string) => href + (href.includes('?') ? '&' : '?') + 'une=1';

/** À l'ouverture d'une fiche : la vue, et « depuis la une » si le lien venait de la une. */
export function mesurerOuverture(objet: ObjetMesure, id: string | null | undefined) {
  mesurer(objet, id, 'vue');
  if (typeof window !== 'undefined' && new URLSearchParams(location.search).get('une') === '1') mesurer(objet, id, 'une');
}
