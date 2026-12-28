// Carte à une seule action (maquettes 04a, 04b) : barre de couleur du type à gauche, tuile d'icône, numéro d'ordre,
// étiquette de type + précision, titre, une phrase, qui fait, et UN bouton. Un lien secondaire discret est permis
// (« Pas possible » d'un relais), jamais un deuxième bouton de même poids.
import type { ReactNode } from 'react';
import type { TypeChose } from '@/lib/bo/types';
import { classeBord } from '@/lib/bo/couleurs';
import Etiquette, { TuileType } from './Etiquette';
import Icone from './Icone';

export type ActionCarte = { mot: string; icone?: string; onClick?: () => void; href?: string; principale?: boolean; desactivee?: boolean };

export function BoutonAction({ a, className = '' }: { a: ActionCarte; className?: string }) {
  const cls = `bo-btn${a.principale ? '' : ' contour'}${className ? ` ${className}` : ''}`;
  const dedans = <>{a.icone && <Icone n={a.icone} />}{a.mot}</>;
  return a.href
    ? <a className={cls} href={a.href}>{dedans}</a>
    : <button type="button" className={cls} onClick={a.onClick} disabled={a.desactivee}>{dedans}</button>;
}

export default function CarteAction({ type, motType, numero, precision, titre, texte, qui, action, secondaire, extra, niveauTitre = 3, id }: {
  type: TypeChose; motType?: string; numero?: number | string; precision?: ReactNode; titre: ReactNode; texte?: ReactNode; qui?: ReactNode;
  action: ActionCarte; secondaire?: ActionCarte; extra?: ReactNode; niveauTitre?: 2 | 3 | 4; id?: string;
}) {
  const H = `h${niveauTitre}` as 'h3';
  return (
    <article className={`bo-carte ${classeBord(type)}`} aria-labelledby={id}>
      <TuileType type={type} />
      <div>
        <div className="bo-carte-tete">
          {numero != null && <span className="bo-carte-num">{numero}</span>}
          <Etiquette type={type} mot={motType} />
          {precision && <span>{precision}</span>}
        </div>
        <H id={id}>{titre}</H>
        {texte && <p className="bo-carte-texte">{texte}</p>}
        {extra}
        {qui && <div className="bo-carte-qui">{qui}</div>}
      </div>
      <div className={`bo-carte-action${secondaire ? ' deux' : ''}`}>
        <BoutonAction a={action} />
        {secondaire && (secondaire.href
          ? <a className="bo-lien" href={secondaire.href}>{secondaire.mot}</a>
          : <button type="button" className="bo-lien" onClick={secondaire.onClick}>{secondaire.mot}</button>)}
      </div>
    </article>
  );
}
