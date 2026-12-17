'use client';
// Cagnotte de recueillement : trois enveloppes, totaux en direct, don en ligne (HelloAsso) ou sur place, partage.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { ENVELOPPES } from '@/lib/rubriques';

type Etat = {
  slug: string; titre: string; texte?: string | null; statut: 'ouverte' | 'close'; public: boolean; referent: string;
  enveloppes: { cle: string; recu: number; nb: number; sorti: number; engage: number }[]; gerer: boolean; close_le?: string | null;
};
const eur = (n: number) => `${(Math.round(Number(n || 0) * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}\u00a0€`;

export default function CagnotteBloc({ slug, avecTitre = true }: { slug: string; avecTitre?: boolean }) {
  const sb = createClient();
  const [e, setE] = useState<Etat | null>(null);
  const [err, setErr] = useState('');
  const [connecte, setConnecte] = useState<boolean | null>(null);
  const [enligne, setEnligne] = useState<{ actif: boolean; test?: boolean } | null>(null);
  const [env, setEnv] = useState('courses');
  const [montant, setMontant] = useState('20');
  const [nom, setNom] = useState('');
  const [email, setEmail] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [errDon, setErrDon] = useState('');
  const [copie, setCopie] = useState(false);
  const [retour, setRetour] = useState<{ etat: string; recu?: string } | null>(null);

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('cagnotte_etat', { p_slug: slug });
    if (error) { setErr(/réservée|introuvable/i.test(error.message) ? error.message : 'La cagnotte ne s’affiche pas pour le moment.'); return; }
    setE(data as Etat);
  }, [sb, slug]);
  useEffect(() => {
    charger();
    sb.auth.getSession().then(({ data }) => setConnecte(!!data.session));
    fetch('/api/paiement').then((r) => r.json()).then(setEnligne).catch(() => setEnligne({ actif: false }));
    const q = new URLSearchParams(location.search); const etat = q.get('paiement');
    if (etat) { setRetour({ etat, recu: q.get('recu') ?? undefined }); history.replaceState(history.state, '', location.pathname); }
  }, [sb, charger]);

  if (err) return <div className="panneau cg-bloc"><p style={{ margin: 0 }}>{err}</p>{/réservée/.test(err) && <Link className="btn" href={`/connexion?suite=${encodeURIComponent(`/cagnotte/${slug}`)}`}>Me connecter</Link>}</div>;
  if (!e) return <div className="panneau cg-bloc"><p className="muted" style={{ margin: 0 }}>Chargement de la cagnotte…</p></div>;

  const total = e.enveloppes.reduce((a, x) => a + Number(x.recu), 0);
  const remis = e.enveloppes.reduce((a, x) => a + Number(x.sorti), 0);
  const nb = e.enveloppes.reduce((a, x) => a + Number(x.nb), 0);
  const m = Number(montant.replace(',', '.'));
  const lien = typeof window !== 'undefined' ? `${location.origin}/cagnotte/${e.slug}` : '';
  const texteWa = `${e.titre} : la maison Diémé Kunda accompagne la famille. Pour participer : ${lien}`;
  const donner = async () => {
    setErrDon('');
    if (!(m >= 1 && m <= 5000)) { setErrDon('Indiquez un don entre 1 € et 5 000 €.'); return; }
    if (!connecte && nom.trim().length < 2) { setErrDon('Indiquez votre nom : la famille saura qui a donné.'); return; }
    setEnvoi(true);
    try {
      const r = await fetch('/api/paiement', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objet: 'cagnotte', slug: e.slug, enveloppe: env, montant: m, nom: nom.trim(), email: email.trim() }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setErrDon(j.erreur ?? 'Le don n’a pas pu s’ouvrir.'); setEnvoi(false); return; }
      location.href = j.url;
    } catch { setErrDon('Pas de réseau. Réessayez dans un instant.'); setEnvoi(false); }
  };

  return (
    <section className="panneau cg-bloc" aria-labelledby="t-cg">
      {retour?.etat === 'ok' && <p className="succes" role="status">Merci pour votre don{retour.recu ? ` (reçu ${retour.recu})` : ''}. Il est rangé dans l’enveloppe choisie.</p>}
      {retour?.etat === 'echec' && <p className="erreur" role="alert">Le paiement n’a pas abouti : rien n’a été débité.</p>}
      {retour?.etat === 'attente' && <p className="small" role="status">Votre don est en cours de vérification. Il apparaîtra ici dans quelques minutes.</p>}
      <div className="cg-tete">
        <div>
          <p className="lab">Cagnotte de recueillement{e.statut === 'close' ? ' · close' : ''}</p>
          {avecTitre ? <h2 id="t-cg">{e.titre}</h2> : <h2 id="t-cg" className="sr">{e.titre}</h2>}
          <p className="muted" style={{ margin: 0 }}>Référent de la famille : {e.referent} · Chaque sortie d’argent est validée par le président et le trésorier.</p>
        </div>
        <div className="cg-total"><b>{eur(total)}</b><span>{nb} don{nb > 1 ? 's' : ''}{remis > 0 ? ` · ${eur(remis)} déjà remis ou payés` : ''}</span></div>
      </div>
      {e.texte && <p style={{ margin: 0 }}>{e.texte}</p>}
      <ul className="cg-env">
        {ENVELOPPES.map(([k, t, d]) => {
          const x = e.enveloppes.find((y) => y.cle === k);
          return (
            <li key={k} className={env === k && e.statut === 'ouverte' ? 'choisie' : ''}>
              <b>{t}</b><span className="muted">{d}</span>
              <strong>{eur(Number(x?.recu ?? 0))}</strong>
              {Number(x?.sorti ?? 0) > 0 && <span className="small">Déjà remis ou payé : {eur(Number(x?.sorti))}</span>}
            </li>);
        })}
      </ul>

      {e.statut === 'ouverte' && (
        <div className="cg-don">
          <h3>Participer</h3>
          {!enligne?.actif ? (
            <p style={{ margin: 0 }}>Le don en ligne n’est pas encore ouvert. Remettez votre participation à la cellule de recueillement ou à la trésorerie : elle est enregistrée dans l’enveloppe de votre choix, avec un reçu.</p>
          ) : (<>
            <div className="cg-choix" role="radiogroup" aria-label="Enveloppe">
              {ENVELOPPES.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={env === k} className={`btn sm ${env === k ? '' : 'o'}`} onClick={() => setEnv(k)}>{t}</button>)}
            </div>
            <div className="cg-choix" role="group" aria-label="Montant">
              {['10', '20', '50', '100'].map((v) => <button key={v} type="button" className={`btn sm ${montant === v ? '' : 'o'}`} aria-pressed={montant === v} onClick={() => setMontant(v)}>{v} €</button>)}
              <label className="cg-autre"><input className="input" inputMode="decimal" value={montant} onChange={(x) => setMontant(x.target.value.replace(/[^\d,.]/g, '').slice(0, 7))} aria-label="Autre montant en euros" /> €</label>
            </div>
            {connecte === false && (
              <div className="cg-qui">
                <label className="champ"><span>Votre nom</span><input className="input" value={nom} onChange={(x) => setNom(x.target.value)} autoComplete="name" /></label>
                <label className="champ"><span>Votre e-mail (pour le reçu de HelloAsso)</span><input className="input" type="email" value={email} onChange={(x) => setEmail(x.target.value)} autoComplete="email" /></label>
              </div>
            )}
            <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={donner}>{envoi ? 'Ouverture…' : `Donner ${m > 0 ? eur(m) : ''}`}</button>
            <p className="small muted" style={{ margin: 0 }}>Paiement sécurisé par HelloAsso. L’argent arrive sur le compte de Diémé Kunda, puis il est remis à la famille ou sert à payer les frais, après validation du président et du trésorier.{enligne.test ? ' (Mode test : aucun débit réel.)' : ''}</p>
          </>)}
          {errDon && <p className="erreur" role="alert" style={{ margin: 0 }}>{errDon}</p>}
        </div>
      )}
      {e.statut === 'close' && <p style={{ margin: 0 }}>Cette cagnotte est close{e.close_le ? ` depuis le ${new Date(e.close_le).toLocaleDateString('fr-FR', { dateStyle: 'long' })}` : ''}. Merci à toutes celles et ceux qui ont participé.</p>}

      <div className="cg-partage">
        <a className="btn o sm" href={`https://wa.me/?text=${encodeURIComponent(texteWa)}`} target="_blank" rel="noopener">Partager sur WhatsApp</a>
        <button type="button" className="btn o sm" onClick={async () => { try { await navigator.clipboard.writeText(lien); setCopie(true); setTimeout(() => setCopie(false), 2500); } catch { /* copie impossible */ } }}>{copie ? 'Lien copié' : 'Copier le lien'}</button>
        {!e.public && <span className="small muted">Visible par les membres seulement.</span>}
      </div>
    </section>
  );
}
