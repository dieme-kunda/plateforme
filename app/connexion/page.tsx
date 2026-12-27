'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { clientLien } from '@/lib/supabase/implicite';
import { erreurCode, erreurEnvoi } from '@/lib/erreursConnexion';
import '../espace.css';

const ok = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: d }} />;
const P = {
  cle: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3M14 9l2 2"/>',
  enveloppe: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  porte: '<path d="M5 21V4h11v17M3 21h18M13 12h.01"/>',
  coeur: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
};

function Connexion() {
  const sb = createClient();
  const router = useRouter();
  const params = useSearchParams();
  const brut = params.get('suite') || '';
  const suite = brut.startsWith('/') && !brut.startsWith('//') && !/[\u0000-\u001f\\]/.test(brut) ? brut : '';
  const erreurLien = params.get('erreur');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [etape, setEtape] = useState<'mdp' | 'email' | 'code' | 'oubli' | 'creer'>(erreurLien === 'lien-mdp' ? 'oubli' : params.get('creer') ? 'creer' : 'mdp');
  const [mdp, setMdp] = useState('');
  const [mdp2, setMdp2] = useState('');
  const [voirMdp, setVoirMdp] = useState(false);
  const [err, setErr] = useState(erreurLien === 'lien-mdp'
    ? 'Ce lien ne fonctionne plus (déjà utilisé, trop ancien, ou ouvert sur un autre appareil). Demandez-en un nouveau ici, et ouvrez-le sur ce même appareil.'
    : erreurLien === 'lien' ? 'Si vous venez de confirmer votre adresse, c’est fait : entrez simplement avec votre e-mail et votre mot de passe. Sinon, ce lien ne fonctionne plus : demandez un nouveau code.' : '');
  const [info, setInfo] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [attente, setAttente] = useState(0);
  // Le code attendu : connexion par e-mail, ou confirmation de l'adresse d'un compte qui vient d'être créé
  const [typeCode, setTypeCode] = useState<'email' | 'signup'>('email');

  useEffect(() => {
    if (attente <= 0) return;
    const t = setTimeout(() => setAttente((a) => a - 1), 1000);
    return () => clearTimeout(t);
  }, [attente]);

  const adresse = () => email.trim().toLowerCase();
  const demanderCode = async () => {
    const { error } = await clientLien().auth.signInWithOtp({ email: adresse(), options: { shouldCreateUser: true, emailRedirectTo: `${location.origin}/auth/lien${suite ? `?suite=${encodeURIComponent(suite)}` : ''}` } });
    if (error) { setErr(erreurEnvoi(error)); return false; }
    setAttente(60); return true;
  };
  // Inscription : renvoyer le code de confirmation de l'adresse (l'adresse reste à confirmer, rien n'est contourné)
  const renvoyerConfirmation = async () => {
    const { error } = await sb.auth.resend({ type: 'signup', email: adresse(), options: { emailRedirectTo: `${location.origin}/auth/retour` } });
    if (error) { setErr(erreurEnvoi(error)); return false; }
    setAttente(60); return true;
  };

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('Cette adresse e-mail semble incomplète. Exemple : prenom.nom@gmail.com');
    setEnvoi(true);
    const bon = await demanderCode();
    setEnvoi(false);
    if (bon) { setTypeCode('email'); setEtape('code'); }
  };
  const renvoyer = async () => {
    setErr(''); setInfo(''); setEnvoi(true);
    if (await (typeCode === 'signup' ? renvoyerConfirmation() : demanderCode())) setInfo('Un nouveau code vient de partir. Utilisez le plus récent.');
    setEnvoi(false);
  };
  const verifier = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    const t = code.replace(/\D/g, '');
    if (t.length < 6) return setErr('Le code est incomplet. Vérifiez l’e-mail reçu.');
    setEnvoi(true);
    const { data: v, error } = await sb.auth.verifyOtp({ email: adresse(), token: t, type: typeCode });
    if (error) { setEnvoi(false); return setErr(erreurCode(error)); }
    // Adresse confirmée après une inscription : le mot de passe choisi à la création est actif
    if (typeCode === 'signup' && v.user) await sb.from('profils').update({ mot_de_passe_le: new Date().toISOString() }).eq('id', v.user.id).is('mot_de_passe_le', null);
    const { data } = await sb.from('profils').select('charte_signee_le, fiche_complete').eq('id', v.user?.id ?? '').maybeSingle();
    router.replace(!data?.charte_signee_le || !data?.fiche_complete ? '/bienvenue' : suite || '/espace');
  };

  const apres = async (uid: string) => {
    const { data } = await sb.from('profils').select('charte_signee_le, fiche_complete').eq('id', uid).maybeSingle();
    router.replace(!data?.charte_signee_le || !data?.fiche_complete ? '/bienvenue' : suite || '/espace');
  };
  const entrerMdp = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('Cette adresse e-mail semble incomplète. Exemple : prenom.nom@gmail.com');
    if (!mdp) return setErr('Tapez votre mot de passe.');
    setEnvoi(true);
    const { data, error } = await sb.auth.signInWithPassword({ email: adresse(), password: mdp });
    if (error || !data.user) {
      const c = error?.code ?? ''; const m = (error?.message ?? '').toLowerCase();
      if (c === 'email_not_confirmed' || m.includes('not confirmed')) {
        // Compte créé mais adresse jamais confirmée : on renvoie le code de confirmation et on passe à sa saisie
        const bon = await renvoyerConfirmation();
        setEnvoi(false);
        if (!bon) return;
        setTypeCode('signup'); setCode(''); setEtape('code');
        return setInfo('Votre adresse n’est pas encore confirmée : un code de confirmation vient de partir. Tapez-le ci-dessus.');
      }
      setEnvoi(false);
      return setErr(c === 'over_request_rate_limit' || error?.status === 429 || m.includes('rate')
        ? 'Trop d’essais d’affilée. Patientez une minute, puis réessayez.'
        : /failed to fetch|network|load failed/.test(m) ? 'Pas de connexion internet pour le moment. Vérifiez le réseau, puis réessayez.'
        : 'E-mail ou mot de passe incorrect. Pas encore de mot de passe ? Entrez avec un code reçu par e-mail.');
    }
    // Entré avec un mot de passe : il en a donc un (le compte créé avec confirmation par e-mail n'avait pas encore mot_de_passe_le)
    await sb.from('profils').update({ mot_de_passe_le: new Date().toISOString() }).eq('id', data.user.id).is('mot_de_passe_le', null);
    await apres(data.user.id);
  };
  const creerCompte = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('Cette adresse e-mail semble incomplète. Exemple : prenom.nom@gmail.com');
    if (mdp.length < 8 || !/\d/.test(mdp)) return setErr('Le mot de passe doit faire au moins 8 caractères, dont un chiffre.');
    if (mdp !== mdp2) return setErr('Les deux mots de passe ne sont pas identiques.');
    setEnvoi(true);
    const { data, error } = await sb.auth.signUp({ email: adresse(), password: mdp, options: { emailRedirectTo: `${location.origin}/auth/retour` } });
    if (error) {
      setEnvoi(false);
      const m = error.message.toLowerCase(); const c = error.code ?? '';
      return setErr(c === 'user_already_exists' || c === 'email_exists' || m.includes('registered') || m.includes('exists') ? 'Un compte existe déjà avec cette adresse. Entrez avec votre mot de passe, ou touchez « Mot de passe oublié ».'
        : c === 'weak_password' || m.includes('weak') || (m.includes('password') && !m.includes('rate')) ? 'Ce mot de passe est trop simple. Ajoutez des lettres et des chiffres.'
        : c === 'over_email_send_rate_limit' || c === 'email_address_not_authorized' || c === 'email_address_invalid' || c === 'signup_disabled' || c === 'over_request_rate_limit' || m.includes('rate') ? erreurEnvoi(error, false)
        : /failed to fetch|network|load failed/.test(m) ? 'Pas de connexion internet pour le moment. Vérifiez le réseau, puis réessayez.'
        : 'La création n’a pas fonctionné. Vérifiez votre connexion et réessayez.');
    }
    if (data.session && data.user) {
      await sb.from('profils').update({ mot_de_passe_le: new Date().toISOString() }).eq('id', data.user.id);
      return apres(data.user.id);
    }
    setEnvoi(false);
    if (data.user && (data.user.identities?.length ?? 0) === 0) return setErr('Un compte existe déjà avec cette adresse. Entrez avec votre mot de passe, ou touchez « Mot de passe oublié ».');
    // Adresse à confirmer : saisie du code à 6 chiffres reçu par e-mail (le lien de l'e-mail marche aussi)
    setTypeCode('signup'); setCode(''); setAttente(60); setEtape('code');
    setInfo('Votre compte est créé. Il reste à confirmer votre adresse.');
  };
  const oubli = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('Tapez l’adresse e-mail de votre compte.');
    setEnvoi(true);
    const { error } = await clientLien().auth.resetPasswordForEmail(adresse(), { redirectTo: `${location.origin}/auth/lien?suite=${encodeURIComponent('/mot-de-passe?oubli=1')}` });
    setEnvoi(false);
    if (error) return setErr(erreurEnvoi(error, false));
    setInfo('C’est parti : ouvrez l’e-mail reçu et touchez le lien pour choisir un nouveau mot de passe. Pensez à regarder dans les « indésirables ».');
  };
  const champEmail = (
    <label className="champ"><span>Votre adresse e-mail</span>
      <input className="input" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
        placeholder="prenom.nom@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!err} aria-describedby="err-email" /></label>
  );

  return (
    <main className="cx">
      <aside className="cx-visuel" style={{ backgroundImage: 'url(/img/hutte.webp)' }}>
        <span className="lab" style={{ color: 'var(--sable)' }}>Kunda, c’est la maison</span>
        <h2>Les gens qui la tiennent debout.</h2>
        <p>S’entraider, transmettre, bâtir : ici en France et en Casamance.</p>
      </aside>

      <div className="cx-zone">
        <div className="cx-boite">
          <Link href="/" className="cx-marque"><img src="/img/monogramme-96.webp" alt="" /><b>Diémé Kunda</b></Link>

          {etape === 'mdp' ? (
            <form onSubmit={entrerMdp} style={{ display: 'grid', gap: 20 }} noValidate>
              <h1>Entrer dans <em>la maison</em></h1>
              {champEmail}
              <label className="champ"><span>Votre mot de passe</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" style={{ flex: 1 }} type={voirMdp ? 'text' : 'password'} autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} />
                  <button type="button" className="btn o" onClick={() => setVoirMdp(!voirMdp)} aria-pressed={voirMdp}>{voirMdp ? 'Cacher' : 'Voir'}</button>
                </div></label>
              <p className="erreur" role="alert" id="err-email">{err}</p>
              <button className="btn xl plein" disabled={envoi}>{envoi ? 'Connexion…' : 'Entrer'}</button>
              <div className="es-actions" style={{ justifyContent: 'space-between' }}>
                <button type="button" className="lien" onClick={() => { setEtape('oubli'); setErr(''); setInfo(''); }}>Mot de passe oublié ?</button>
              </div>
              <div className="panneau" style={{ display: 'grid', gap: 12 }}>
                <b>Première fois ?</b>
                <p style={{ margin: 0 }}>Créez votre compte en 30 secondes : votre e-mail et un mot de passe, c’est tout.</p>
                <button type="button" className="btn o plein" style={{ justifySelf: 'start' }} onClick={() => { setEtape('creer'); setErr(''); setInfo(''); setMdp(''); setMdp2(''); }}>Créer mon compte</button>
                <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => { setEtape('email'); setErr(''); setInfo(''); }}>Déjà un compte mais pas de mot de passe ? Recevoir un lien par e-mail</button>
              </div>
              <p className="muted" style={{ margin: 0 }}>Vous restez connecté sur cet appareil : pas besoin de retaper votre mot de passe à chaque fois.</p>
            </form>
          ) : etape === 'creer' ? (
            <form onSubmit={creerCompte} style={{ display: 'grid', gap: 20 }} noValidate>
              <h1>Créer mon <em>compte</em></h1>
              {champEmail}
              <label className="champ"><span>Choisissez un mot de passe</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" style={{ flex: 1 }} type={voirMdp ? 'text' : 'password'} autoComplete="new-password" value={mdp} onChange={(e) => setMdp(e.target.value)} />
                  <button type="button" className="btn o" onClick={() => setVoirMdp(!voirMdp)} aria-pressed={voirMdp}>{voirMdp ? 'Cacher' : 'Voir'}</button>
                </div></label>
              <label className="champ"><span>Retapez-le</span>
                <input className="input" type={voirMdp ? 'text' : 'password'} autoComplete="new-password" value={mdp2} onChange={(e) => setMdp2(e.target.value)} /></label>
              <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
                {[{ ok: mdp.length >= 8, t: 'Au moins 8 caractères' }, { ok: /\d/.test(mdp), t: 'Au moins un chiffre' }, { ok: mdp.length > 0 && mdp === mdp2, t: 'Les deux sont identiques' }]
                  .map((r) => <li key={r.t} style={{ color: r.ok ? 'var(--ok)' : 'var(--soft)' }}>{r.ok ? '✓' : '○'} {r.t}</li>)}
              </ul>
              <p className="erreur" role="alert" id="err-email">{err}</p>
              {info && <p className="succes" role="status">{info}</p>}
              <button className="btn xl plein" disabled={envoi}>{envoi ? 'Création…' : 'Créer mon compte'}</button>
              <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => { setEtape('mdp'); setErr(''); setInfo(''); }}>J’ai déjà un compte</button>
              <p className="muted" style={{ margin: 0 }}>Ensuite, on vous guide : charte, votre fiche, votre famille. Vous restez connecté sur cet appareil.</p>
            </form>
          ) : etape === 'oubli' ? (
            <form onSubmit={oubli} style={{ display: 'grid', gap: 20 }} noValidate>
              <h1>Mot de passe <em>oublié</em></h1>
              <p style={{ margin: 0 }}>Tapez l’adresse de votre compte : vous recevrez un lien pour choisir un nouveau mot de passe.</p>
              {champEmail}
              <p className="erreur" role="alert" id="err-email">{err}</p>
              {info && <p className="succes" role="status">{info}</p>}
              <button className="btn xl plein" disabled={envoi}>{envoi ? 'Envoi…' : 'Recevoir le lien'}</button>
              <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => { setEtape('mdp'); setErr(''); setInfo(''); }}>Retour à la connexion</button>
            </form>
          ) : etape === 'email' ? (
            <form onSubmit={envoyer} style={{ display: 'grid', gap: 20 }} noValidate>
              <h1>Entrer dans <em>la maison</em></h1>
              <ul className="cx-rassure">
                <li>{ok(P.cle)}<span><b>Un code de connexion</b> arrive par e-mail (ou un lien sur lequel toucher). Ensuite, vous créerez votre mot de passe.</span></li>
                <li>{ok(P.porte)}<span><b>Nouveau ou déjà membre, c’est la même porte.</b> Si vous êtes nouveau, votre compte se crée tout seul.</span></li>
                <li>{ok(P.enveloppe)}<span>Votre adresse ne sert qu’à la maison. Personne d’autre ne la voit.</span></li>
              </ul>
              <label className="champ"><span>Votre adresse e-mail</span>
                <input className="input" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                  placeholder="prenom.nom@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus aria-invalid={!!err} aria-describedby="err-email" /></label>
              <p className="erreur" role="alert" id="err-email">{err}</p>
              <button className="btn xl plein" disabled={envoi}>{envoi ? 'Envoi…' : 'Recevoir mon code'}</button>
              <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => { setEtape('mdp'); setErr(''); }}>J’ai déjà un mot de passe</button>

              <details className="cx-proche">
                <summary>{ok(P.coeur)}J’aide un proche</summary>
                <div>
                  <p>Vous inscrivez votre père, votre mère, un oncle ou une tante ? <b>Créez son compte avec sa propre adresse e-mail à lui</b>, pas la vôtre : chaque membre a son compte et sa carte à son nom.</p>
                  <p>Le code arrive dans sa boîte : lisez-le ensemble, puis laissez-vous guider. À la fin, pensez à le déconnecter de votre téléphone, ou faites-le sur le sien.</p>
                  <p><b>Pas d’e-mail ?</b> Pas de souci. Demandez au bureau : au forum ou à la maison, une personne de l’équipe fait l’inscription avec lui. Écrivez-nous à <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a>.</p>
                </div>
              </details>

              <div>
                <p className="es-lab">Si vous êtes nouveau</p>
                <ol className="cx-etapes">
                  <li>Je crée mon compte : mon e-mail et un mot de passe.</li>
                  <li>Je signe la charte.</li>
                  <li>Je présente ma famille, en touchant des cases.</li>
                  <li>Je reçois ma carte. Elle s’active avec 30 € par an, réglés au forum en espèces.</li>
                </ol>
                <p className="muted" style={{ margin: '10px 0 0' }}>Comptez dix minutes. Rien à payer en ligne aujourd’hui.</p>
              </div>
            </form>
          ) : (
            <form onSubmit={verifier} style={{ display: 'grid', gap: 18 }} noValidate>
              <h1>{typeCode === 'signup' ? <>Confirmer <em>votre adresse</em></> : <>Votre <em>code</em></>}</h1>
              <p style={{ margin: 0 }}>{typeCode === 'signup'
                ? <>Un e-mail de confirmation vient de partir vers <b style={{ overflowWrap: 'anywhere' }}>{adresse()}</b>. Tapez le code à 6 chiffres qu’il contient, ou touchez le lien de l’e-mail.</>
                : <>Un e-mail vient de partir vers <b style={{ overflowWrap: 'anywhere' }}>{adresse()}</b>. Tapez le code qu’il contient, ou touchez le lien de l’e-mail.</>}</p>
              <p className="muted" style={{ margin: 0 }}>Rien reçu après une minute ? Regardez dans les « indésirables » ou « spams ».</p>
              <label className="champ"><span>Code reçu</span>
                <input className="input cx-code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} autoFocus aria-invalid={!!err} aria-describedby="err-code" /></label>
              <p className="erreur" role="alert" id="err-code">{err}</p>
              {info && <p className="succes" role="status">{info}</p>}
              <button className="btn xl plein" disabled={envoi}>{envoi ? 'Vérification…' : 'Entrer'}</button>
              <div className="es-actions" style={{ justifyContent: 'space-between' }}>
                <button type="button" className="lien" disabled={attente > 0 || envoi} onClick={renvoyer}>
                  {attente > 0 ? `Renvoyer un code (dans ${attente} s)` : 'Renvoyer un code'}</button>
                <button type="button" className="lien" onClick={() => { setEtape(typeCode === 'signup' ? 'creer' : 'email'); setCode(''); setErr(''); setInfo(''); }}>Changer d’adresse</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
export default function Page() { return <Suspense><Connexion /></Suspense>; }
