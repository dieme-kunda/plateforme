'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import '../espace.css';

function MotDePasse() {
  const sb = createClient();
  const router = useRouter();
  const oubli = useSearchParams().get('oubli') === '1';
  const [email, setEmail] = useState('');
  const [uid, setUid] = useState('');
  const [mdp, setMdp] = useState('');
  const [mdp2, setMdp2] = useState('');
  const [voir, setVoir] = useState(false);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [fait, setFait] = useState(false);

  useEffect(() => {
    sb.auth.getUser().then(({ data }) => { setEmail(data.user?.email ?? ''); setUid(data.user?.id ?? ''); });
  }, [sb]);

  const regles = [
    { ok: mdp.length >= 8, t: 'Au moins 8 caractères' },
    { ok: /\d/.test(mdp), t: 'Au moins un chiffre' },
    { ok: mdp.length > 0 && mdp === mdp2, t: 'Les deux mots de passe sont identiques' },
  ];

  const valider = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!regles.every((r) => r.ok)) return setErr('Le mot de passe ne remplit pas encore les règles ci-dessus.');
    setEnvoi(true);
    const { error } = await sb.auth.updateUser({ password: mdp });
    if (error) {
      setEnvoi(false);
      const m = `${error.code ?? ''} ${error.message}`.toLowerCase();
      return setErr(m.includes('different') || m.includes('same') ? 'Choisissez un mot de passe différent de l’ancien.'
        : m.includes('weak') || m.includes('short') || m.includes('pwned') ? 'Ce mot de passe est trop simple ou trop connu. Ajoutez des lettres et des chiffres.'
        : m.includes('reauth') ? 'Par sécurité, reconnectez-vous avec un code reçu par e-mail, puis recommencez.'
        : m.includes('session') || m.includes('jwt') ? 'Votre connexion a expiré. Reconnectez-vous, puis recommencez.'
        : 'L’enregistrement n’a pas fonctionné. Vérifiez votre connexion et réessayez.');
    }
    if (uid) await sb.from('profils').update({ mot_de_passe_le: new Date().toISOString() }).eq('id', uid);
    setEnvoi(false); setFait(true);
  };

  const suite = async () => {
    const { data } = await sb.from('profils').select('charte_signee_le, fiche_complete').eq('id', uid).maybeSingle();
    router.replace(!data?.charte_signee_le || !data?.fiche_complete ? '/bienvenue' : '/espace');
  };

  return (
    <main className="cx">
      <aside className="cx-visuel" style={{ backgroundImage: 'url(/img/hutte.webp)' }}>
        <span className="lab" style={{ color: 'var(--sable)' }}>Kunda, c’est la maison</span>
        <h2>Votre clé de la maison.</h2>
        <p>Un mot de passe, et vous entrez depuis n’importe quel téléphone ou ordinateur.</p>
      </aside>
      <div className="cx-zone">
        <div className="cx-boite">
          <Link href="/" className="cx-marque"><img src="/img/monogramme-96.webp" alt="" /><b>Diémé Kunda</b></Link>
          {fait ? (
            <div style={{ display: 'grid', gap: 18 }}>
              <h1>C’est <em>enregistré</em></h1>
              <p style={{ margin: 0 }}>Votre mot de passe est créé. La prochaine fois, entrez avec <b style={{ overflowWrap: 'anywhere' }}>{email}</b> et ce mot de passe.</p>
              <p className="muted" style={{ margin: 0 }}>Sur cet appareil, vous restez connecté : vous n’aurez pas à le retaper à chaque fois.</p>
              <button className="btn xl plein" onClick={suite}>Aller à mon espace</button>
            </div>
          ) : (
            <form onSubmit={valider} style={{ display: 'grid', gap: 18 }} noValidate>
              <h1>{oubli ? <>Nouveau <em>mot de passe</em></> : <>Créer mon <em>mot de passe</em></>}</h1>
              {email && <p style={{ margin: 0 }}>Pour le compte <b style={{ overflowWrap: 'anywhere' }}>{email}</b>.</p>}
              <input type="email" autoComplete="username" value={email} readOnly hidden />
              <label className="champ"><span>Mot de passe</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" style={{ flex: 1 }} type={voir ? 'text' : 'password'} autoComplete="new-password" value={mdp} onChange={(e) => setMdp(e.target.value)} autoFocus />
                  <button type="button" className="btn o" onClick={() => setVoir(!voir)} aria-pressed={voir}>{voir ? 'Cacher' : 'Voir'}</button>
                </div></label>
              <label className="champ"><span>Retapez-le</span>
                <input className="input" type={voir ? 'text' : 'password'} autoComplete="new-password" value={mdp2} onChange={(e) => setMdp2(e.target.value)} /></label>
              <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
                {regles.map((r) => <li key={r.t} style={{ color: r.ok ? 'var(--ok)' : 'var(--soft)' }}>{r.ok ? '✓' : '○'} {r.t}</li>)}
              </ul>
              <p className="erreur" role="alert">{err}</p>
              <button className="btn xl plein" disabled={envoi}>{envoi ? 'Enregistrement…' : 'Enregistrer mon mot de passe'}</button>
              {!oubli && <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={suite}>Plus tard</button>}
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
export default function Page() { return <Suspense><MotDePasse /></Suspense>; }
