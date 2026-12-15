'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import '../espace.css';

function Connexion() {
  const sb = createClient();
  const router = useRouter();
  const suite = useSearchParams().get('suite') || '';
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [etape, setEtape] = useState<'email' | 'code'>('email');
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('Indiquez une adresse e-mail valide.');
    setEnvoi(true);
    const { error } = await sb.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true, emailRedirectTo: `${location.origin}/auth/retour${suite ? `?suite=${encodeURIComponent(suite)}` : ''}` } });
    setEnvoi(false);
    if (error) return setErr(error.message.includes('rate') ? 'Trop de demandes d’affilée. Patientez une minute puis réessayez.' : error.message);
    setEtape('code');
  };
  const verifier = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    const t = code.replace(/\D/g, '');
    if (t.length < 6) return setErr('Le code contient 6 chiffres.');
    setEnvoi(true);
    const { error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: t, type: 'email' });
    setEnvoi(false);
    if (error) return setErr('Ce code ne correspond pas ou a expiré. Demandez-en un nouveau.');
    const { data } = await sb.from('profils').select('charte_signee_le, fiche_complete').single();
    router.replace(!data?.charte_signee_le || !data?.fiche_complete ? '/bienvenue' : suite || '/espace');
  };

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 22, background: 'radial-gradient(90% 70% at 80% 0%, rgba(194,158,120,.25), transparent 60%), var(--creme)' }}>
      <div className="panneau" style={{ width: 'min(480px, 100%)', padding: 34, display: 'grid', gap: 18 }}>
        <Link href="/" className="marque" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
          <img src="/img/monogramme.png" alt="" width={44} height={44} style={{ borderRadius: 9 }} /><b style={{ font: '900 22px var(--titre)' }}>Diémé Kunda</b></Link>
        {etape === 'email' ? (
          <form onSubmit={envoyer} style={{ display: 'grid', gap: 16 }} noValidate>
            <h1 style={{ fontSize: 38 }}>Entrer dans la maison</h1>
            <p className="muted" style={{ margin: 0 }}>Kasumay. Indiquez votre e-mail : vous recevez un code à 6 chiffres. Pas de mot de passe à retenir. Que vous soyez nouveau ou déjà membre, c’est la même porte.</p>
            <label className="champ"><span>Adresse e-mail</span><input className="input" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
            <p className="erreur" role="alert">{err}</p>
            <button className="btn" disabled={envoi}>{envoi ? 'Envoi…' : 'Recevoir mon code'}</button>
          </form>
        ) : (
          <form onSubmit={verifier} style={{ display: 'grid', gap: 16 }} noValidate>
            <h1 style={{ fontSize: 38 }}>Votre code</h1>
            <p className="muted" style={{ margin: 0 }}>Un e-mail vient de partir vers <b>{email}</b>. Tapez le code à 6 chiffres qu’il contient, ou cliquez sur le lien de l’e-mail. Pensez à regarder dans les indésirables.</p>
            <label className="champ"><span>Code reçu</span><input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} autoFocus style={{ fontSize: 30, letterSpacing: '.3em', textAlign: 'center' }} /></label>
            <p className="erreur" role="alert">{err}</p>
            <button className="btn" disabled={envoi}>{envoi ? 'Vérification…' : 'Entrer'}</button>
            <button type="button" className="btn o" onClick={() => { setEtape('email'); setCode(''); }}>Changer d’adresse ou renvoyer un code</button>
          </form>
        )}
      </div>
    </main>
  );
}
export default function Page() { return <Suspense><Connexion /></Suspense>; }
