'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { effacerCarte } from '@/app/carte/cache';
import Notifications from '@/components/Notifications';
import { desactiverNotifications } from '@/lib/push';
import '@/app/espace.css';

/**
 * En-tête clair des pages connectées (espace, entrée guidée), V9 : logo, Messages, cloche, menu.
 * Avec `onMenu`, affiche un bouton « Menu » (toutes les rubriques) à la place de « Se déconnecter ».
 * Avec `notifications`, affiche la cloche « Mes notifications » et sa pastille.
 * Avec `messages`, affiche la bulle « Messages » et le nombre de non-lus, à côté de la cloche (maquettes V9 validées :
 * Messages s'ouvre depuis l'en-tête, la barre du bas reste Accueil · Famille · Ma carte · Demandes · Moi).
 * Pendant le chargement (ni `prenom` ni `onMenu`), aucun bouton : pas de déconnexion touchée par erreur.
 */
export default function EnTete({ prenom, gouvernement, ici, onMenu, notifications, messages }: {
  prenom?: string | null; gouvernement?: boolean; ici?: 'espace' | 'admin'; onMenu?: () => void; notifications?: boolean;
  messages?: { nonLus: number; ouvrir: () => void; actif?: boolean };
}) {
  const sb = createClient();
  const router = useRouter();
  const sortir = async () => { effacerCarte(); await desactiverNotifications(sb); await sb.auth.signOut(); router.replace('/'); };
  return (
    <header className="app-haut"><div className="w">
      <Link className="marque" href={ici === 'admin' ? '/admin' : ici === 'espace' ? '/espace' : '/'} aria-label="Diémé Kunda, accueil">
        <img src="/img/monogramme-96.webp" alt="" width={40} height={40} /><b>Diémé Kunda</b></Link>
      <Link className="qui site" href="/">Le site</Link>
      {gouvernement && (ici === 'admin'
        ? <Link className="qui" href="/espace">Mon espace</Link>
        : <Link className="qui" href="/admin">Back-office</Link>)}
      {prenom && <span className="qui prenom">{prenom}</span>}
      {messages && (() => {
        const n = messages.nonLus; const libelle = n ? `Messages : ${n} non lu${n > 1 ? 's' : ''}` : 'Messages';
        return (
          <button type="button" className="nt-cloche nt-espace nt-messages" onClick={messages.ouvrir} aria-label={libelle} title={libelle}
            aria-current={messages.actif ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.5c0 4.1-3.8 7.5-8.5 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6c-1.1-1.4-1.8-3.1-1.8-4.9C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.5z" /></svg>
            {n > 0 && <span className="nt-pastille" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
          </button>);
      })()}
      {notifications && <Notifications variante="espace" />}
      {onMenu && <button type="button" className="haut-menu" onClick={onMenu} aria-haspopup="dialog" aria-label="Menu : toutes les rubriques" title="Toutes les rubriques">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>}
      {(prenom || onMenu) && <button type="button" className={onMenu ? 'haut-sortir' : undefined} onClick={sortir}>Se déconnecter</button>}
    </div></header>
  );
}
