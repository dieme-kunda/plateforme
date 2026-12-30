'use client';
/** Coquille de l'espace (lot L6) : squelette d'ouverture et compteur des messages non lus (pastille de la barre du bas). */
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { etatMessagerie } from './messagerie';
import './coquille.css';

/** Pendant l'ouverture : la forme de l'accueil, sans bouton actif (jamais « Se déconnecter » seul à l'écran). */
export function SqueletteEspace() {
  return (
    <div className="squel-espace" role="status" aria-label="Ouverture de votre espace">
      <span className="sr">Ouverture de votre espace…</span>
      <div className="squel squel-titre" aria-hidden="true" />
      <div className="squel squel-carte" aria-hidden="true" />
      <div className="squel squel-lab" aria-hidden="true" />
      <div className="squel squel-ligne" aria-hidden="true" />
      <div className="squel squel-ligne" aria-hidden="true" />
      <div className="squel squel-bandeau" aria-hidden="true" />
    </div>
  );
}

/**
 * Nombre de messages non lus (rpc messages_non_lus, lot L6). Relu à l'ouverture, au retour dans l'appli,
 * chaque minute quand l'appli est visible, et quand un fil vient d'être lu (événement « dk:messages-lus »).
 * Si la fonction n'est pas encore en base : 0, et on ne redemande plus.
 */
export function useMessagesNonLus(actif: boolean) {
  const sb = useMemo(() => createClient(), []);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!actif) return;
    let absente = false; let vivant = true;
    const lire = async () => {
      if (absente || document.visibilityState !== 'visible') return;
      // Vague 6 : un seul appel partagé avec la cloche (etat_messagerie) ; repli sur messages_non_lus
      const e = await etatMessagerie();
      if (!vivant) return;
      if (e) { setN(Number(e.messages_non_lus) || 0); return; }
      const { data, error } = await sb.rpc('messages_non_lus');
      if (!vivant) return;
      if (error) { if (/does not exist|PGRST202|Could not find the function/i.test(error.message)) absente = true; return; }
      setN(typeof data === 'number' ? data : 0);
    };
    lire();
    const etat = (ev: Event) => { const e = (ev as CustomEvent).detail; if (vivant && e) setN(Number(e.messages_non_lus) || 0); };
    addEventListener('dk:etat-messagerie', etat);
    const t = window.setInterval(lire, 60_000);
    const vis = () => { if (document.visibilityState === 'visible') lire(); };
    document.addEventListener('visibilitychange', vis);
    addEventListener('dk:messages-lus', lire);
    return () => { vivant = false; clearInterval(t); document.removeEventListener('visibilitychange', vis); removeEventListener('dk:messages-lus', lire); removeEventListener('dk:etat-messagerie', etat); };
  }, [sb, actif]);
  return n;
}
