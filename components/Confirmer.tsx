'use client';
/**
 * Feuille de confirmation à la charte, à la place du confirm() du navigateur.
 * Usage, depuis n'importe quel composant client :
 *   import { confirmer } from '@/components/Confirmer';
 *   if (!(await confirmer('Retirer ce dossier ?'))) return;
 *   await confirmer({ question: 'Supprimer définitivement « X » ?', detail: 'Cette action est sans retour.', oui: 'Supprimer', danger: true });
 * Renvoie true (« oui ») ou false (« non », fond, Échap). Sans hôte monté, retombe sur confirm().
 * <Confirmations /> est rendu une seule fois, dans app/layout.tsx.
 */
import { useEffect, useRef, useState } from 'react';
import './retours.css';

export type Demande = { question: string; detail?: string; oui?: string; non?: string; danger?: boolean };
type EnCours = Demande & { repondre: (v: boolean) => void };

let hote: ((d: EnCours | null) => void) | null = null;
let actuelle: EnCours | null = null;

export function confirmer(d: string | Demande): Promise<boolean> {
  const demande: Demande = typeof d === 'string' ? { question: d } : d;
  if (!hote) return Promise.resolve(typeof window !== 'undefined' && window.confirm([demande.question, demande.detail].filter(Boolean).join('\n\n')));
  return new Promise((resolve) => {
    actuelle?.repondre(false); // une seule question à la fois
    actuelle = { ...demande, repondre: (v) => { actuelle = null; hote?.(null); resolve(v); } };
    hote?.(actuelle);
  });
}

export default function Confirmations() {
  const [d, setD] = useState<EnCours | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { hote = setD; return () => { if (hote === setD) hote = null; }; }, []);
  useEffect(() => {
    if (!d) return;
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[data-non]')?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') d.repondre(false);
      if (e.key === 'Tab' && ref.current) { // le focus reste dans la feuille
        const b = [...ref.current.querySelectorAll<HTMLElement>('button')];
        const i = b.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); b[b.length - 1]?.focus(); }
        else if (!e.shiftKey && i === b.length - 1) { e.preventDefault(); b[0]?.focus(); }
      }
    };
    addEventListener('keydown', touche);
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', touche); document.body.style.overflow = ov; avant?.focus?.({ preventScroll: true }); };
  }, [d]);
  if (!d) return null;
  return (
    <>
      <div className="dk-voile" onClick={() => d.repondre(false)} />
      <div className="dk-confirmer" role="alertdialog" aria-modal="true" aria-labelledby="dk-conf-q" aria-describedby={d.detail ? 'dk-conf-d' : undefined} ref={ref}>
        <h2 id="dk-conf-q">{d.question}</h2>
        {d.detail && <p id="dk-conf-d">{d.detail}</p>}
        <div className="dk-actions">
          <button type="button" className={`btn${d.danger ? ' danger' : ''}`} onClick={() => d.repondre(true)}>{d.oui ?? 'Oui'}</button>
          <button type="button" className="btn o" data-non onClick={() => d.repondre(false)}>{d.non ?? 'Non, revenir'}</button>
        </div>
      </div>
    </>
  );
}
