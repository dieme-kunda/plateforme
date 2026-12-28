'use client';
// Le contexte de la fiche ouverte : la fiche renvoyée par la base, le client Supabase, la navigation dans l'adresse unique
// (#demande/DOS-…/<sous>) et le rechargement après une action (sans remonter en haut de la page).
import { createContext, useContext } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FicheDemande, Uuid } from '@/lib/bo/types';

export type Message = { id: string; auteur_id: string | null; auteur_nom?: string | null; contenu: string; created_at: string; interne?: boolean | null };

export type CtxFiche = {
  sb: SupabaseClient<any, any, any>;
  id: Uuid;
  fiche: FicheDemande;
  numero: string;
  prenom: string;
  tel: string | null;
  messages: Message[] | null;   // échanges avec la famille (null : pas lisibles à ce niveau)
  notes: Message[] | null;      // notes de l'équipe (la famille ne les voit pas)
  moiId: string | null;
  dirige: boolean;              // direction du pôle qui suit la demande
  /** Le référent ou la direction du pôle : peut terminer avec le bilan. */
  peutClore: boolean;
  complet: boolean;             // niveau « complet » : fiche de travail ; sinon lecture restreinte (bureau)
  ouverte: boolean;             // demande pas terminée
  recharger: () => Promise<void>;
  ouvrir: (sous: string) => void;
  fermer: () => void;
  montrer: (texte: string, annuler?: () => void | Promise<void>) => void;
  /** Met une démarche en évidence (après « Elle a avancé »). */
  surligner: (id: string | null) => void;
  surbrillance: string | null;
};

export const FicheCtx = createContext<CtxFiche | null>(null);
export function useFiche() {
  const c = useContext(FicheCtx);
  if (!c) throw new Error('FicheCtx manquant');
  return c;
}
