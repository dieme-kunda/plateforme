'use client';
// Légende repliable « Les couleurs, en clair » (maquettes 04a, 04b) : les 8 types dans l'ordre de lib/bo/couleurs.ts.
// Fermée par défaut sur téléphone (pastilles de couleur + « une par type de chose »), on la déplie d'un toucher.
import { useId, useState } from 'react';
import { LEGENDE, classeBord } from '@/lib/bo/couleurs';
import Etiquette from './Etiquette';
import Icone from './Icone';

export default function Legende({ ouverte: depart = false, titre = 'Les couleurs, en clair', className }: { ouverte?: boolean; titre?: string; className?: string }) {
  const [ouverte, setOuverte] = useState(depart);
  const id = useId();
  return (
    <section className={`bo-legende${className ? ` ${className}` : ''}`} aria-label={titre}>
      <button type="button" className="bo-legende-tete" aria-expanded={ouverte} aria-controls={id} onClick={() => setOuverte((o) => !o)}>
        {ouverte ? <Icone n="reglages" /> : <span className="bo-legende-points" aria-hidden="true">{LEGENDE.map((t) => <i key={t.cle} className={classeBord(t.cle)} />)}</span>}
        <span className="txt">{titre}{!ouverte && <small>une par type de chose</small>}</span>
        <Icone n="bas" className="chev" />
      </button>
      <div id={id} hidden={!ouverte}>
        <ul>{LEGENDE.map((t) => <li key={t.cle}><Etiquette type={t.cle} />{t.aide}</li>)}</ul>
        <p className="pied">Toujours une couleur, une icône et un mot.</p>
      </div>
    </section>
  );
}
