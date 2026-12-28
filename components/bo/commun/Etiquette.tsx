// Étiquette de type : une couleur + une icône + un mot, toujours ensemble (lib/bo/couleurs.ts, maquettes « ty-* »).
// La couleur n'est jamais seule : le mot est toujours écrit (on peut le remplacer, jamais l'enlever).
import type { TypeChose } from '@/lib/bo/types';
import { TYPES, classeType } from '@/lib/bo/couleurs';
import Icone, { ICONE_TYPE } from './Icone';

/** `<Etiquette type="relais" />` → « Relais » ; `mot` remplace le mot (« Deuil », « Annonce », « À prendre »), `aide` l'explique à côté. */
export default function Etiquette({ type, mot, aide, className }: { type: TypeChose; mot?: string; aide?: string; className?: string }) {
  return (
    <span className="bo-etq">
      <span className={`${classeType(type)}${className ? ` ${className}` : ''}`}><Icone n={ICONE_TYPE[type]} />{mot ?? TYPES[type].mot}</span>
      {aide && <span className="bo-etq-aide"> {aide}</span>}
    </span>
  );
}

/** Tuile d'icône colorée (ligne d'action, carte) : décorative, le mot est dans l'étiquette voisine. */
export function TuileType({ type }: { type: TypeChose }) {
  return <span className={`bo-tuile t-${TYPES[type].classe.replace('ty-', '')}`} aria-hidden="true"><Icone n={ICONE_TYPE[type]} /></span>;
}
