'use client';
/** Le bouton de la carte, nommé pareil partout (P59-1) : « Renouveler ma carte · 30 € » quand elle a expiré,
 *  « Activer ma carte · 30 € » quand elle n'a jamais été payée, « Voir avec la trésorerie » quand elle est suspendue. */
import type { CSSProperties } from 'react';
import { useEtatCarte } from '@/lib/carte';

export default function BoutonCarte({ aller, className = 'btn', style }: { aller: (k: string, extra?: Record<string, any>) => void; className?: string; style?: CSSProperties }) {
  const c = useEtatCarte();
  return (
    <button type="button" className={className} style={style}
      onClick={() => (c?.etat === 'suspendue' ? aller('demandes', { service: 'adhesion' }) : aller('paiements'))}>
      {c?.bouton ?? 'Ma carte · 30 €'}
    </button>
  );
}
