'use client';
// Feuille réutilisable : latérale de 520 px à droite sur ordinateur (≥ 980 px), du bas sur téléphone (poignée, pied collé
// au-dessus du clavier). Boîte de dialogue modale : le focus entre dans la feuille, y reste (Tab boucle), Échap ferme,
// le focus revient au bouton qui l'a ouverte. Un seul h2 : le titre.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icone from './Icone';

const FOCUSABLES = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Feuille({ titre, sousTitre, ouverte, fermer, children, pied, large, fermerAuVoile = true }: {
  titre: string; sousTitre?: ReactNode; ouverte: boolean; fermer: () => void; children: ReactNode;
  /** Le pied collé : en général [Annuler (contour), Action (principale)]. Un seul enfant → pleine largeur. */
  pied?: ReactNode; large?: boolean; fermerAuVoile?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const idTitre = useId();
  const fermerRef = useRef(fermer); fermerRef.current = fermer;
  useEffect(() => {
    if (!ouverte) return;
    const avant = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const premier = ref.current?.querySelector<HTMLElement>(FOCUSABLES.split(', ').map((x) => `.bo-feuille-corps ${x}`).join(', '));
      (premier ?? ref.current)?.focus();
    }, 30);
    const clavier = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); fermerRef.current(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const f = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLES)).filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const [a, z] = [f[0], f[f.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', clavier);
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const vv = window.visualViewport;
    const caler = () => { if (ref.current && vv) ref.current.style.setProperty('--feuille-h', `${Math.round(vv.height)}px`); };
    caler(); vv?.addEventListener('resize', caler);
    return () => { clearTimeout(t); document.removeEventListener('keydown', clavier); vv?.removeEventListener('resize', caler); document.body.style.overflow = ov; avant?.focus?.(); };
  }, [ouverte]);
  if (!ouverte || typeof document === 'undefined') return null;
  const nbPied = Array.isArray(pied) ? pied.filter(Boolean).length : pied ? 1 : 0;
  return createPortal(
    <div className="bo-voile" onMouseDown={(e) => { if (fermerAuVoile && e.target === e.currentTarget) fermer(); }}>
      <div ref={ref} className={`bo-feuille${large ? ' large' : ''}`} role="dialog" aria-modal="true" aria-labelledby={idTitre} tabIndex={-1}>
        <span className="bo-feuille-poignee" aria-hidden="true" />
        <div className="bo-feuille-tete">
          <div style={{ flex: 1 }}><h2 id={idTitre}>{titre}</h2>{sousTitre && <p>{sousTitre}</p>}</div>
          <button type="button" className="bo-feuille-x" onClick={fermer} aria-label="Fermer"><Icone n="croix" /></button>
        </div>
        <div className="bo-feuille-corps">{children}</div>
        {pied && <div className={`bo-feuille-pied${nbPied === 1 ? ' un' : ''}`}>{pied}</div>}
      </div>
    </div>,
    document.body,
  );
}
