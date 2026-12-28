// Avatar : initiales sur une des 6 teintes V9, la même pour une personne sur tous les écrans (même calcul que
// components/admin/Avatar : hash(clé) % 6). Pas de photo (règle mineurs). Décoratif : le prénom est écrit à côté.
import { teinte, initialesDe } from '@/components/admin/Avatar';

export type TailleAvatar = 'xs' | 's' | 'm' | 'l' | 'xl';

/** `cle` : identifiant stable du profil ou de la personne (à défaut, le nom). `initiales` force le texte (« B » pour Baba). */
export default function Avatar({ cle, prenom, nom, initiales, taille = 'm', className }: {
  cle?: string | null; prenom?: string | null; nom?: string | null; initiales?: string; taille?: TailleAvatar; className?: string;
}) {
  const t = initiales ?? (nom ? initialesDe(prenom, nom) : (prenom ?? '').trim()[0]?.toUpperCase() || 'DK');
  return <span className={`bo-av ${taille} ${teinte(cle || `${prenom ?? ''} ${nom ?? ''}`)}${className ? ` ${className}` : ''}`} aria-hidden="true">{t}</span>;
}

/** « Qui fait la chose » : avatar + phrase (« Suivie par Kady », « Avec Baba, bénévole, à la permanence »). */
export function QuiFait({ cle, prenom, nom, children, taille = 'xs' }: { cle?: string | null; prenom?: string | null; nom?: string | null; children: React.ReactNode; taille?: TailleAvatar }) {
  return <span className="bo-qui"><Avatar cle={cle} prenom={prenom} nom={nom} taille={taille} />{children}</span>;
}
