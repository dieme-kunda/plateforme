// Cadre commun des pages publiques (V9) : lien d'évitement, navigation claire, contenu, pied Nuit.
import NavSite from './NavSite';
import PiedSite from './PiedSite';

export default function CadreSite({ children, etroit = false }: { children: React.ReactNode; etroit?: boolean }) {
  return (
    <div className="site">
      <a className="evitement" href="#contenu">Aller au contenu</a>
      <NavSite />
      <main id="contenu" className={`page-site ${etroit ? 'w w-etroit-site' : 'w'}`}>{children}</main>
      <PiedSite />
    </div>
  );
}
