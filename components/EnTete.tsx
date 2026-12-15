'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export default function EnTete({ prenom, gouvernement, ici }: { prenom?: string | null; gouvernement?: boolean; ici?: 'espace' | 'admin' }) {
  const sb = createClient();
  const router = useRouter();
  const sortir = async () => { await sb.auth.signOut(); router.replace('/'); };
  return (
    <header className="app-haut"><div className="w">
      <Link className="marque" href="/"><img src="/img/monogramme.png" alt="" /><b>Diémé Kunda</b></Link>
      {gouvernement && (ici === 'admin'
        ? <Link className="qui" href="/espace">Mon espace</Link>
        : <Link className="qui" href="/admin">Back-office</Link>)}
      {prenom && <span className="qui">{prenom}</span>}
      <button onClick={sortir}>Se déconnecter</button>
    </div></header>
  );
}
