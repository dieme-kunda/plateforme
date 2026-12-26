'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { effacerCarte } from '@/app/carte/cache';
import Notifications from '@/components/Notifications';
import '@/app/espace.css';

/**
 * En-tête marine des pages connectées (espace, entrée guidée, back-office).
 * Avec `onMenu`, affiche un bouton « Menu » (toutes les rubriques) à la place de « Se déconnecter ».
 * Avec `notifications`, affiche la cloche « Mes notifications » et sa pastille.
 */
export default function EnTete({ prenom, gouvernement, ici, onMenu, notifications }: {
  prenom?: string | null; gouvernement?: boolean; ici?: 'espace' | 'admin'; onMenu?: () => void; notifications?: boolean;
}) {
  const sb = createClient();
  const router = useRouter();
  const sortir = async () => { effacerCarte(); await sb.auth.signOut(); router.replace('/'); };
  return (
    <header className="app-haut"><div className="w">
      <Link className="marque" href={ici === 'admin' ? '/admin' : ici === 'espace' ? '/espace' : '/'} aria-label="Diémé Kunda, accueil">
        <img src="/img/monogramme.png" alt="" /><b>Diémé Kunda</b></Link>
      <Link className="qui site" href="/">Le site</Link>
      {gouvernement && (ici === 'admin'
        ? <Link className="qui" href="/espace">Mon espace</Link>
        : <Link className="qui" href="/admin">Back-office</Link>)}
      {prenom && <span className="qui prenom">{prenom}</span>}
      {notifications && <Notifications variante="espace" />}
      {onMenu && <button type="button" className="haut-menu" onClick={onMenu} aria-haspopup="dialog">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>Menu</button>}
      <button type="button" className={onMenu ? 'haut-sortir' : undefined} onClick={sortir}>Se déconnecter</button>
    </div></header>
  );
}
