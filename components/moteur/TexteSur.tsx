// Affichage sûr (MD14) : le texte est découpé en morceaux (lib/moteur/texteSur.ts) puis rendu en éléments React.
// Jamais de HTML interprété : « <b>x</b> » s'affiche tel quel. Les liens s'ouvrent dans un nouvel onglet, sans référent.
import { Fragment } from 'react';
import { morceaux } from '@/lib/moteur/texteSur';

export default function TexteSur({ texte, className, comme = 'div' }: { texte: string | null | undefined; className?: string; comme?: 'div' | 'span' | 'p' }) {
  const m = morceaux(texte);
  const corps = m.map((x, i) => {
    if (x.t === 'br') return <br key={i} />;
    if (x.t === 'para') return <span key={i} className="mt-para" style={{ display: 'block', height: 8 }} aria-hidden="true" />;
    if (x.t === 'gras') return <b key={i}>{x.v}</b>;
    if (x.t === 'lien') return x.href.startsWith('tel:') || x.href.startsWith('mailto:')
      ? <a key={i} href={x.href}>{x.v}</a>
      : <a key={i} href={x.href} target="_blank" rel="noopener noreferrer">{x.v}</a>;
    return <Fragment key={i}>{x.v}</Fragment>;
  });
  const Tag = comme;
  return <Tag className={className}>{corps}</Tag>;
}
