'use client';
import { useRef } from 'react';
import QR from './QR';

export type CarteInfos = {
  prenom?: string | null; nom?: string | null; numero?: string | null; formule?: string | null;
  statut?: string | null; valide_jusquau?: string | null; jeton?: string | null; exemple?: boolean;
  /** « Diémé Kunda · Assempoul Badji » : « Assempoul Badji » s'écrit sous « Diémé Kunda » en tête de carte (la carte a un format fixe). */
  lignee?: string | null;
};

const LIB: Record<string, string> = { carte_seule: 'Carte d’adhérent', cotisant: 'Cotisant', senior: 'Cotisant senior' };

/** Carte de membre. Le QR mène à /verif/{jeton} : l'équipe y lit « valide » ou « non valide ». */
export default function CarteMembre({ c, onPresenter }: { c: CarteInfos; onPresenter?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const bouge = (e: React.PointerEvent) => {
    const el = ref.current; if (!el || e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const r = el.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    el.style.transform = `rotateY(${x * 12}deg) rotateX(${-y * 9}deg)`; el.style.setProperty('--sh', `${x * 120}%`);
  };
  const repos = () => { const el = ref.current; if (el) { el.style.transform = ''; el.style.setProperty('--sh', '-60%'); } };
  const active = c.statut === 'active' || c.exemple;
  const url = typeof window !== 'undefined' && c.jeton ? `${window.location.origin}/verif/${c.jeton}` : 'https://dieme-kunda.vercel.app';
  const annee = c.valide_jusquau ? new Date(c.valide_jusquau).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : '';
  // QR agrandi : 30 % de la largeur de la carte, entre 104 et 140 px, toujours sur fond blanc
  const qrTaille = 'clamp(104px, 30cqw, 140px)';
  return (
    <div className="carte-3d" onPointerMove={bouge} onPointerLeave={repos} style={{ width: '100%' }}>
      <div className={`cm ${active ? '' : 'inactive'}`} ref={ref} style={{ containerType: 'inline-size' }}>
        <div className="cm-haut"><img src="/img/monogramme.png" alt="" /><div><b>Diémé Kunda</b><span>{c.lignee ? c.lignee.replace(/^.*·\s*/, '') : 'Kunda · la maison'}</span></div>
          <em>{active ? LIB[c.formule || 'carte_seule'] : 'En attente de paiement'}</em></div>
        <div className="cm-bas">
          <div className="cm-nom"><b>{[c.prenom, c.nom].filter(Boolean).join(' ') || 'Votre nom'}</b>
            <span style={{ display: 'block' }}>{c.numero || 'DK-2027-0001'}</span>
            {annee && <span style={{ display: 'block' }}>valable jusqu’en {annee}</span>}</div>
          <button type="button" className="cm-qr" onClick={onPresenter} disabled={!onPresenter}
            aria-label={onPresenter ? 'Agrandir le QR : présenter ma carte' : undefined}
            style={{ background: 'none', border: 0, padding: 0, cursor: onPresenter ? 'zoom-in' : 'default', flex: 'none' }}>
            <span style={{ display: 'block', background: '#fff', borderRadius: 12, padding: 6, width: qrTaille, height: qrTaille }}>
              <QR valeur={url} taille={140} alt="QR de vérification de la carte" className="cm-qr-img" />
            </span>
          </button>
        </div>
      </div>
      <style>{`.cm-qr .cm-qr-img{width:100%!important;height:100%!important;padding:0!important;border-radius:6px!important;display:block}.cm-qr:disabled{opacity:1}`}</style>
    </div>
  );
}
