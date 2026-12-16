'use client';
// Arrivée depuis un lien d'e-mail (flux implicite) : #access_token=…&refresh_token=…&type=…
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import '../../espace.css';

const sur = (s: string | null) => (s && s.startsWith('/') && !s.startsWith('//') && !/[\u0000-\u001f\\]/.test(s) ? s : '');

export default function Lien() {
  const sb = createClient();
  const router = useRouter();
  const [msg, setMsg] = useState('Ouverture de votre espace…');
  useEffect(() => {
    (async () => {
      const h = new URLSearchParams(location.hash.slice(1));
      const q = new URLSearchParams(location.search);
      const suite = sur(q.get('suite'));
      const access_token = h.get('access_token'), refresh_token = h.get('refresh_token');
      if (!access_token || !refresh_token) {
        setMsg('Ce lien ne fonctionne plus (déjà utilisé ou trop ancien).');
        router.replace(`/connexion?erreur=${suite.startsWith('/mot-de-passe') ? 'lien-mdp' : 'lien'}`);
        return;
      }
      const { data, error } = await sb.auth.setSession({ access_token, refresh_token });
      history.replaceState(null, '', location.pathname + location.search);
      if (error || !data.user) { router.replace('/connexion?erreur=lien'); return; }
      if (h.get('type') === 'recovery' || suite.startsWith('/mot-de-passe')) { router.replace('/mot-de-passe?oubli=1'); return; }
      const { data: p } = await sb.from('profils').select('charte_signee_le, fiche_complete').eq('id', data.user.id).maybeSingle();
      router.replace(!p?.charte_signee_le || !p?.fiche_complete ? '/bienvenue' : suite || '/espace');
    })();
  }, [sb, router]);
  return <main className="cx"><div className="cx-zone"><div className="cx-boite"><h1>Un instant…</h1><p>{msg}</p></div></div></main>;
}
