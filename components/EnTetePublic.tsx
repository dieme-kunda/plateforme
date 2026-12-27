'use client';
// En-tête simple des pages publiques (fiches d'actualité, cagnottes) : retour au site et accès à l'espace.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function EnTetePublic() {
  const [connecte, setConnecte] = useState(false);
  useEffect(() => { createClient().auth.getSession().then(({ data }) => setConnecte(!!data.session)); }, []);
  return (
    <header className="pp-haut"><div className="w">
      <Link className="pp-marque" href="/"><img src="/img/monogramme-96.webp" alt="" width={40} height={40} /><b>Diémé Kunda</b></Link>
      <nav aria-label="Navigation">
        <Link href="/actualites">Actualités</Link>
        <Link href="/emploi">Emploi & stages</Link>
        <Link className="btn sm" href={connecte ? '/espace' : '/connexion'}>{connecte ? 'Mon espace' : 'Se connecter'}</Link>
      </nav>
    </div></header>
  );
}
