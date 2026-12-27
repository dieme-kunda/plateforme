// Avatar du back-office (V9) : initiales sur une des 6 teintes de Casamance, choisie une fois pour toutes
// à partir de l'identifiant de la personne (hash(id) % 6) : la même teinte sur tous les écrans.
// Pas de photo dans les listes du back-office (règle mineurs, aucune donnée en plus) ; initiales en Fraunces doux.
const TEINTES = ['riziere', 'laterite', 'indigo', 'mangrove', 'mil', 'karite'] as const;

export function teinte(cle?: string | null) {
  const s = String(cle ?? '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return TEINTES[h % TEINTES.length];
}

export function initialesDe(prenom?: string | null, nom?: string | null) {
  return `${(prenom ?? '').trim()[0] ?? ''}${(nom ?? '').trim()[0] ?? ''}`.toUpperCase() || 'DK';
}

/** `cle` : identifiant stable (profil ou personne) ; à défaut le nom. Taille : xs 32, s 40, m 48, l 56, xl 72. */
export default function Avatar({ cle, prenom, nom, taille = 'm', className }: { cle?: string | null; prenom?: string | null; nom?: string | null; taille?: 'xs' | 's' | 'm' | 'l' | 'xl'; className?: string }) {
  return <span className={`av-bo ${taille} ${teinte(cle || `${prenom ?? ''} ${nom ?? ''}`)}${className ? ` ${className}` : ''}`} aria-hidden="true">{initialesDe(prenom, nom)}</span>;
}
