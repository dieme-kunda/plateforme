'use client';
// La carte « À montrer au guichet » (maquette 07c) : la phrase à dire ou à montrer au service, et « Montrer en grand »
// (plein écran, gros caractères, à tendre à l'agent du guichet). Aucune donnée personnelle : la phrase vient du guide ou
// de l'orientation, écrite à l'avance et relue par l'équipe.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ZONES } from '@/lib/bo/lexique';
import { I } from './commun';

export default function Guichet({ texte }: { texte: string }) {
  const [grand, setGrand] = useState(false);
  const ouvreur = useRef<HTMLButtonElement>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!grand) return;
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => fermer.current?.focus(), 30);
    const clavier = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGrand(false);
      if (e.key === 'Tab') { e.preventDefault(); fermer.current?.focus(); }   // un seul bouton : le focus y reste
    };
    document.addEventListener('keydown', clavier);
    return () => { clearTimeout(t); document.removeEventListener('keydown', clavier); document.body.style.overflow = avant; ouvreur.current?.focus(); };
  }, [grand]);
  const phrase = `« ${texte.replace(/^«\s*|\s*»$/g, '')} »`;
  return (
    <div className="ed-guichet">
      <p className="ed-guichet-lab"><I n="groupe" />{ZONES.guichet}</p>
      <p className="ed-guichet-dire">{phrase}</p>
      <button ref={ouvreur} type="button" className="ed-btn doux large" onClick={() => setGrand(true)}><I n="loupe" />Montrer en grand</button>
      {grand && typeof document !== 'undefined' && createPortal(
        <div className="ed-grand" role="dialog" aria-modal="true" aria-label={ZONES.guichet}>
          <p className="ed-grand-lab"><I n="groupe" />{ZONES.guichet}</p>
          <p className="ed-grand-dire">{phrase}</p>
          <div className="ed-grand-pied">
            <span>Tendez votre téléphone à la personne du guichet.</span>
            <button ref={fermer} type="button" className="ed-btn large" onClick={() => setGrand(false)}><I n="croix" />Fermer</button>
          </div>
        </div>, document.body)}
    </div>
  );
}
