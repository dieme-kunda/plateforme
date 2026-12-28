// En-tête de page : un seul h1 par écran, une phrase qui dit à quoi sert la page, des actions à droite (en dessous sur téléphone),
// et le retour (« ‹ Demandes ») au-dessus quand on est dans un détail.
import type { ReactNode } from 'react';
import Icone from './Icone';

export default function EnTetePage({ titre, texte, actions, retour, id }: {
  titre: ReactNode; texte?: ReactNode; actions?: ReactNode; retour?: { mot: string; href?: string; onClick?: () => void }; id?: string;
}) {
  return (
    <header className="bo-entete">
      <div>
        {retour && (retour.href
          ? <a className="bo-entete-retour bo-focus" href={retour.href}><Icone n="retour" />{retour.mot}</a>
          : <button type="button" className="bo-entete-retour bo-focus" onClick={retour.onClick}><Icone n="retour" />{retour.mot}</button>)}
        <h1 id={id}>{titre}</h1>
        {texte && <p>{texte}</p>}
      </div>
      {actions && <div className="bo-entete-actions">{actions}</div>}
    </header>
  );
}
