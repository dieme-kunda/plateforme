'use client';
/**
 * Briques V9 de l'espace membre : état vide, avatar teinté. (« À la une » au doigt a quitté l'accueil le 28/12 : il vit en tête
 * de Nouvelles, components/accueil/Nouvelles.)
 */
import { Avatar as AvatarPhoto } from '@/components/famille/Photo';
import { initialesDe, Picto, teinteDe } from './base';

/** Avatar rond : photo s'il y en a une (lue par lien signé), sinon les initiales dans la teinte de la personne. */
export function AvatarV9({ id, prenom, nom, photo, taille = '', alt }: { id?: string | null; prenom?: string | null; nom?: string | null; photo?: string | null; taille?: '' | 's' | 'l' | 'xl'; alt?: string }) {
  return (
    <span className={`av ${taille}`.trim()} data-t={teinteDe(id ?? `${prenom} ${nom}`)} aria-hidden={alt ? undefined : true}>
      <AvatarPhoto photo={photo} initiales={initialesDe(prenom, nom)} className="av-dedans" alt={alt} />
    </span>
  );
}

/** État vide : dit quoi faire et donne le bouton. */
export function Vide({ icone = 'feuille', titre, texte, action, actionLibelle }: { icone?: string; titre: string; texte?: React.ReactNode; action?: () => void; actionLibelle?: string }) {
  return (
    <div className="vide">
      <span className="rond" aria-hidden="true"><Picto n={icone} /></span>
      <h3>{titre}</h3>
      {texte && <p>{texte}</p>}
      {action && actionLibelle && <button type="button" className="btn" onClick={action}>{actionLibelle}</button>}
    </div>
  );
}

