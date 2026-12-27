'use client';
// Remontée anonyme des erreurs d'affichage (écrans app/error.tsx et app/global-error.tsx) vers la base :
// public.signaler_erreur_client (v8_L0_socle.sql), qui nettoie encore le texte (e-mails, numéros, identifiants).
// Jamais bloquant : si la fonction n'existe pas encore en base, ou sans réseau, rien ne se passe.
import { createClient } from '@/lib/supabase/client';

const dejaVues = new Set<string>();

export function signalerErreur(error: Error & { digest?: string }) {
  try {
    const message = `${error?.name ?? 'Error'}: ${error?.message ?? ''}`.slice(0, 280) + (error?.digest ? ` [${error.digest}]` : '');
    const page = location.pathname; // sans paramètres ni ancre
    const cle = `${page}|${message}`;
    if (dejaVues.has(cle)) return; // une seule remontée par erreur et par ouverture
    dejaVues.add(cle);
    createClient().rpc('signaler_erreur_client', { p_page: page, p_message: message, p_version: process.env.NEXT_PUBLIC_VERSION ?? '' })
      .then(() => {}, () => {});
  } catch { /* rien : l'écran d'erreur doit toujours s'afficher */ }
}
