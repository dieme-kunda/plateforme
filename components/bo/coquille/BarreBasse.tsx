'use client';
// Barre basse du téléphone (maquette 04b) : 4 rubriques + « Plus ». « Activités » s'appelle « Scanner » quand la personne
// accueille au forum (l'écran d'accueil et scan est le premier de la rubrique). « Plus » ouvre une feuille avec le reste.
import type { ReactNode } from 'react';
import Icone from '@/components/bo/commun/Icone';
import { BAS_TELEPHONE, type CleRubrique, type DefRubrique } from './rubriques';

export default function BarreBasse({ rubriques, active, ouvrir, comptes = {}, scanner, plusOuvert, ouvrirPlus, plusActif }: {
  rubriques: DefRubrique[]; active?: CleRubrique; ouvrir: (r: CleRubrique) => void; comptes?: Partial<Record<CleRubrique, number>>;
  /** vrai : le bouton « Activités » devient « Scanner » (icône scan). */
  scanner?: boolean; plusOuvert: boolean; ouvrirPlus: () => void; plusActif?: boolean;
}) {
  const bas = BAS_TELEPHONE.map((k) => rubriques.find((r) => r.cle === k)).filter((r): r is DefRubrique => !!r);
  const compte = (k: CleRubrique): ReactNode => (comptes[k] ? <span className="nt-bas-compte">{comptes[k]! > 99 ? '99+' : comptes[k]}<span className="sr"> à faire</span></span> : null);
  return (
    <nav className="ad-bas" aria-label="Navigation principale" style={{ gridTemplateColumns: `repeat(${bas.length + 1}, 1fr)` }}>
      {bas.map((r) => {
        const scan = r.cle === 'activites' && scanner;
        return (
          <button key={r.cle} type="button" aria-current={active === r.cle ? 'page' : undefined} onClick={() => ouvrir(r.cle)}>
            <span className="ad-porte"><Icone n={scan ? 'scan' : r.icone} />{compte(r.cle)}</span><span>{scan ? 'Scanner' : r.court}</span>
          </button>
        );
      })}
      <button type="button" aria-expanded={plusOuvert} aria-haspopup="dialog" aria-current={plusActif ? 'page' : undefined} onClick={ouvrirPlus}>
        <span className="ad-porte"><Icone n="menu" /></span><span>Plus</span>
      </button>
    </nav>
  );
}
