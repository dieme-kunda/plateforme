'use client';
// Navigation du site public (V9) : claire et collante. Ordinateur : marque, cinq rubriques (la page en cours en pilule banco),
// « Se connecter » en contour et « Entrer dans la maison » en Nuit. Téléphone : marque, « Se connecter », menu.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import Icone from './Icone';

const PRINCIPAL: [string, string][] = [['/#forum', 'Le forum'], ['/actualites', 'Actualités'], ['/#poles', 'Les pôles'], ['/#adherer', 'Adhérer'], ['/#questions', 'Vos questions']];
const TOUT: [string, string][] = [['/#maison', 'La maison en 1 minute'], ['/#forum', 'Le forum'], ['/actualites', 'Actualités'], ['/emploi', 'Emploi et stages'],
  ['/#poles', 'Les pôles'], ['/#sorties', 'L’agenda'], ['/#adherer', 'Adhérer'], ['/#accompagne', 'Comment on vous accompagne'], ['/#questions', 'Vos questions']];

export default function NavSite({ connecte: fourni }: { connecte?: boolean }) {
  const [lu, setLu] = useState(false);
  const [menu, setMenu] = useState(false);
  const chemin = usePathname() ?? '/';
  useEffect(() => { if (fourni === undefined) createClient().auth.getSession().then(({ data }) => setLu(!!data.session)).catch(() => {}); }, [fourni]);
  const connecte = fourni ?? lu;
  useEffect(() => {
    if (!menu) return;
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    const large = () => { if (window.innerWidth > 1100) setMenu(false); };
    window.addEventListener('keydown', touche); window.addEventListener('resize', large);
    return () => { window.removeEventListener('keydown', touche); window.removeEventListener('resize', large); };
  }, [menu]);
  const actif = (h: string) => (h === '/actualites' && chemin.startsWith('/actualites')) || (h === '/#poles' && chemin.startsWith('/poles')) || (h === '/emploi' && chemin.startsWith('/emploi'));
  const entrer = connecte ? '/espace' : '/connexion';

  return (
    <header className="nav-site">
      <div className="w">
        <Link className="marque-site" href="/" aria-label="Diémé Kunda, accueil du site"><img src="/img/monogramme-96.webp" alt="" width={44} height={44} /><b>Diémé Kunda</b></Link>
        <nav aria-label="Rubriques du site"><ul>
          {PRINCIPAL.map(([h, l]) => <li key={h}><a href={h} aria-current={actif(h) ? 'page' : undefined}>{l}</a></li>)}
        </ul></nav>
        <div className="nav-btns">
          {connecte ? <Link className="btn" href="/espace">Mon espace</Link> : <>
            <Link className="btn contour" href="/connexion">Se connecter</Link>
            <Link className="btn nav-entrer" href="/connexion?creer=1">Entrer dans la maison</Link>
          </>}
        </div>
        <button type="button" className="btn-icone nav-menu" aria-expanded={menu} aria-controls="menu-site" aria-label={menu ? 'Fermer le menu' : 'Ouvrir le menu'} onClick={() => setMenu(!menu)}>
          <Icone n={menu ? 'croix' : 'menu'} />
        </button>
      </div>
      {menu && (
        <nav className="menu-site" id="menu-site" aria-label="Menu du site">
          {TOUT.map(([h, l]) => <a key={h} href={h} aria-current={actif(h) ? 'page' : undefined} onClick={() => setMenu(false)}>{l}</a>)}
          <div className="menu-site-btns">
            <Link className="btn" href={connecte ? '/espace' : '/connexion?creer=1'}>{connecte ? 'Retourner dans mon espace' : 'Entrer dans la maison'}</Link>
            {!connecte && <Link className="btn contour" href={entrer}>Se connecter</Link>}
          </div>
        </nav>
      )}
    </header>
  );
}
