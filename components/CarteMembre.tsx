'use client';
import { useRef } from 'react';
import QR from './QR';

export type CarteInfos = {
  prenom?: string | null; nom?: string | null; numero?: string | null; formule?: string | null;
  statut?: string | null; valide_jusquau?: string | null; jeton?: string | null; exemple?: boolean;
};

const LIB: Record<string, string> = { carte_seule: 'Carte d’adhérent', cotisant: 'Cotisant', senior: 'Cotisant senior' };

export default function CarteMembre({ c }: { c: CarteInfos }) {
  const ref = useRef<HTMLDivElement>(null);
  const bouge = (e: React.PointerEvent) => {
    const el = ref.current; if (!el || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const r = el.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    el.style.transform = `rotateY(${x * 14}deg) rotateX(${-y * 10}deg)`; el.style.setProperty('--sh', `${x * 120}%`);
  };
  const repos = () => { const el = ref.current; if (el) { el.style.transform = ''; el.style.setProperty('--sh', '-60%'); } };
  const active = c.statut === 'active' || c.exemple;
  const url = typeof window !== 'undefined' && c.jeton ? `${window.location.origin}/verif/${c.jeton}` : 'https://dieme-kunda.vercel.app';
  const annee = c.valide_jusquau ? new Date(c.valide_jusquau).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : '';
  return (
    <div className="carte-3d" onPointerMove={bouge} onPointerLeave={repos}>
      <div className={`cm ${active ? '' : 'inactive'}`} ref={ref}>
        <div className="cm-haut"><img src="/img/monogramme.png" alt="" /><div><b>Diémé Kunda</b><span>Kunda · la maison</span></div>
          <em>{active ? LIB[c.formule || 'carte_seule'] : 'En attente de paiement'}</em></div>
        <div className="cm-bas">
          <div className="cm-nom"><b>{[c.prenom, c.nom].filter(Boolean).join(' ') || 'Votre nom'}</b>
            <span>{c.numero || 'DK-2027-0001'}{annee ? ` · valable jusqu’en ${annee}` : ''}</span></div>
          <div className="cm-qr"><QR valeur={url} taille={96} alt="QR de vérification de la carte" /></div>
        </div>
      </div>
    </div>
  );
}
