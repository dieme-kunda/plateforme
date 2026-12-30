'use client';
// Fiche d'une activité (sortie, cours, atelier, rendez-vous) : tout ce qu'il faut savoir et l'inscription sur la même page.
// Qui participe : moi et/ou les personnes que j'inscris (un parent peut inscrire ses enfants sans venir).
// Un billet QR par personne, à imprimer ou garder sur un téléphone. Payé = non remboursé en cas d'absence (case obligatoire).
// Une fois inscrit : prévenir d'un retard ou d'une absence.
import { mesurer, mesurerOuverture } from '@/lib/mesure';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { COLS_EV, MENTION_ESSAI, datesDe, dateLongue, dateLongueParis, euros, libType, prixDe, publicDe, textePlaces, useChezVous, usePolesCouleurs, type R } from '@/components/activites/commun';
import { heureCourte } from '@/lib/donnees';
import QR from '@/components/QR';
import { nomFormat } from '@/lib/rubriques';
import Accompagnants, { ChoixLien, pourLaBase, type Ailleurs, type Enfant, type Personne } from './Accompagnants';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur } from '@/lib/telephone';
import { lireEvenementsDemo, titreEssai } from './actualites';

const REGLE = 'Une fois payée, la participation n’est pas remboursée en cas d’absence. Si c’est la maison qui annule, vous êtes remboursé.';

/** activites (P16) : « Idrissa est inscrit », « Idrissa et Awa sont inscrits », sinon « Vous êtes inscrit ». */
function inscritsDe(b: R): string {
  const liste = ((b.billets as R[]) ?? []);
  const autres = liste.filter((x) => x.nom !== b.nom).map((x) => String(x.nom ?? '').trim().split(' ')[0]).filter(Boolean);
  const parentVient = liste.some((x) => x.nom === b.nom);
  if (!autres.length) return 'Vous êtes inscrit';
  const et = autres.length === 1 ? autres[0] : `${autres.slice(0, -1).join(', ')} et ${autres[autres.length - 1]}`;
  if (parentVient) return `Vous et ${et} êtes inscrits`;
  return autres.length === 1 ? `${et} est inscrit` : `${et} sont inscrits`;
}

export default function FicheActivite({ slug }: { slug: string }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const chezVous = useChezVous();
  const [e, setE] = useState<R | null | undefined>(undefined);
  const [moi, setMoi] = useState<R | null>(null);
  const [connecte, setConnecte] = useState(false);
  const [cotisant, setCotisant] = useState(false);
  const [enfants, setEnfants] = useState<Enfant[]>([]);
  const [restantes, setRestantes] = useState<number | null | undefined>(undefined);
  const [v, setV] = useState({ nom: '', tel: '', email: '', lien: '', urgenceNom: '', urgenceTel: '', accord: false, nonRembourse: false });
  // activites (P39, P18) : qui peut reprendre l'enfant ; accord du parent pour la voiture d'un accompagnateur (sorties)
  const [reprise, setReprise] = useState('');
  const [accordTransport, setAccordTransport] = useState(false);
  const [participe, setParticipe] = useState(true);
  const [avec, setAvec] = useState<Personne[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [code, setCode] = useState<string | null>(null);       // code de l'inscription (visiteur) ; null pour un membre connecté
  const [billets, setBillets] = useState<R | null>(null);
  // activites (P16) : les activités qui conviennent à un enfant hors tranche ; à qui écrire (intervenant, organisatrice)
  const [ailleurs, setAilleurs] = useState<Ailleurs[]>([]);
  const [animateurs, setAnimateurs] = useState<{ profil_id: string; nom: string; role: string }[]>([]);
  const [ecrireErr, setEcrireErr] = useState('');
  const [prev, setPrev] = useState({ type: '', seance: '', message: '', fait: '' });

  const chargerBillets = useCallback(async (c: string | null) => {
    const { data, error } = await sb.rpc('billets_inscription', { p_slug: slug, p_code: c });
    if (!error && data) setBillets(data as R);
  }, [sb, slug]);
  useEffect(() => {
    if (!billets || !e?.id) return;
    sb.rpc('animateurs_activite', { p_ev: e.id }).then(({ data, error }) => setAnimateurs(error ? [] : ((data as { profil_id: string; nom: string; role: string }[]) ?? [])));
  }, [sb, billets, e?.id]);
  const ecrireA = async (id: string) => {
    setEcrireErr('');
    const { data, error } = await sb.rpc('ouvrir_conversation', { autre: id });
    if (error || !data) { setEcrireErr(/mineur|impossible/i.test(error?.message ?? '') ? 'La messagerie ne relie pas un adulte et un mineur : c’est le parent qui écrit.' : /carte/i.test(error?.message ?? '') ? 'La messagerie est réservée aux porteurs de la carte.' : 'La conversation n’a pas pu s’ouvrir. Réessayez dans un instant.'); return; }
    location.href = `/espace#messages/${encodeURIComponent(String(data))}`;
  };

  useEffect(() => {
    (async () => {
      const q = new URLSearchParams(location.search).get('billet');
      const { data: s } = await sb.auth.getSession();
      const uid = s.session?.user.id;
      let { data } = await sb.from('evenements').select(COLS_EV).eq('slug', slug).eq('statut', 'publie').maybeSingle();
      // Période d'essai : une activité « Essai · » n'est jamais montrée à un visiteur ; un membre la voit marquée « Démo »
      if (data && titreEssai(data.titre)) data = null;
      if (!data && uid) data = ((await lireEvenementsDemo(sb)).find((x) => x.slug === slug) as typeof data) ?? null;
      setE(data ?? null);
      setConnecte(!!uid);
      if (!data) return;
      mesurerOuverture('evenement', data.id);   // compteur d'impact, sans personne (lib/mesure.ts)
      if (data.age_max != null && data.age_max <= 17) setParticipe(false);   // activité d'enfants : le parent ne participe pas
      if (data.capacite) sb.rpc('places_restantes', { p_evenement: data.id }).then(({ data: n, error }) => setRestantes(error ? undefined : (n as number | null)));
      if (q) { setCode(q.toUpperCase()); chargerBillets(q.toUpperCase()); }
      if (uid) {
        const [{ data: p }, { data: c }, { data: en }] = await Promise.all([
          sb.from('profils').select('id,prenom,nom,charte_signee_le').eq('id', uid).maybeSingle(),
          // « à moi », sans paramètre (fix_proche_2) ; l'ancienne fonction tant que la base n'est pas à jour
          sb.rpc('je_paie_prix_cotisant').then((r) => (r.error ? sb.rpc('paie_prix_cotisant', { p: uid }) : r)),
          sb.rpc('mes_enfants'),
        ]);
        setMoi(p ?? null); setCotisant(!!c); setEnfants((en as Enfant[]) ?? []);
        if (!q) chargerBillets(null);
        if (data.age_min != null || data.age_max != null) {
          sb.from('evenements').select('titre,slug,age_min,age_max').eq('statut', 'publie').gte('debut', new Date().toISOString()).neq('id', data.id)
            .or('age_min.not.is.null,age_max.not.is.null').limit(30)
            .then(({ data: a }) => setAilleurs(((a as Ailleurs[]) ?? []).filter((x) => !titreEssai(x.titre))));
        }
      }
    })();
  }, [sb, slug, chargerBillets]);

  if (e === undefined) return <p className="muted">Chargement…</p>;
  if (e === null) return (
    <div className="panneau" style={{ display: 'grid', gap: 12 }}>
      <h1 style={{ fontSize: 34 }}>Activité introuvable</h1>
      <p style={{ margin: 0 }}>{connecte ? 'Elle est peut-être réservée aux personnes concernées, ou elle n’est plus à l’agenda.' : 'Elle est peut-être réservée aux membres, ou elle n’est plus à l’agenda.'}</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {!connecte && <Link className="btn" href={`/connexion?suite=${encodeURIComponent(`/activites/${slug}`)}`}>Me connecter</Link>}
        <Link className="btn o" href="/actualites?rubrique=evenement">Tout l’agenda</Link>
      </div>
    </div>
  );

  const pole = poles.find((p) => p.id === e.pole_id);
  const dates = datesDe(e);
  const prix = prixDe(e, cotisant);
  const payant = !!prix && prix.plein > 0 && !e.demo;   // période d'essai : un essai ne coûte rien
  const pourEnfants = e.age_max != null && e.age_max <= 17;
  const ouvertATous = e.public && !e.reserve_porteurs;
  const complet = !e.demo && restantes !== undefined && restantes !== null && restantes <= 0;
  const passe = dates.length && +new Date(dates[dates.length - 1]) < Date.now() - 12 * 3600e3;
  const autres = pourLaBase(avec);
  const nb = (participe ? 1 : 0) + autres.length;
  const avecMineur = pourEnfants || autres.some((x) => x.age !== '' && x.age != null && Number(x.age) < 18);

  // activites (P16-5) : jamais d'erreur technique brute (« duplicate key value… ») ; un message clair et « réessayez »
  const clair = (m: string) => /duplicate key|unique constraint/i.test(m) ? 'Cette inscription existe déjà : rechargez la page pour voir vos billets.'
    : /violates|constraint|syntax|null value|permission denied|JWT|function .* does not exist|PGRST|relation .* does not exist/i.test(m)
      ? 'Un souci technique a empêché l’inscription. Réessayez dans un instant ; si cela continue, écrivez à contactdiemekunda@gmail.com.'
      : (m || 'L’inscription n’a pas pu se faire. Réessayez dans un instant.');
  const controler = () => {
    if (avec.some((x) => !x.prenom.trim() && (x.nom.trim() || x.telephone.trim()))) return 'Indiquez le prénom de chaque personne inscrite.';
    { const et = [moi ? '' : v.tel, v.urgenceTel, ...avec.map((x) => x.telephone)].map((t) => telErreur(t)).find(Boolean); if (et) return et; }
    if (!participe && !autres.length) return pourEnfants ? 'Ajoutez au moins un enfant.' : 'Ajoutez au moins une personne : vous inscrivez quelqu’un sans venir vous-même.';
    if (payant && !v.nonRembourse) return 'Cochez la case : en cas d’absence, le paiement n’est pas remboursé.';
    return '';
  };
  const sInscrireMembre = async () => {
    const m = controler(); if (m) { setErr(m); return; }
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('inscrire_activite_complet', { p_evenement: e.id, p_personnes: autres, p_contact_ok: v.accord,
      p_urgence_nom: v.urgenceNom || null, p_urgence_tel: v.urgenceTel || null, p_participe: participe, p_accord_non_rembourse: v.nonRembourse });
    if (!error && avecMineur && (reprise.trim() || accordTransport)) {
      const { error: e2 } = await sb.rpc('preciser_inscription', { p_evenement: e.id, p_reprise: reprise.trim() || null, p_accord_transport: accordTransport });
      if (e2) { setEnvoi(false); setErr('Inscription faite, mais la personne autorisée et l’accord pour la voiture n’ont pas été enregistrés. Réessayez depuis cette page.'); chargerBillets(null); return; }
    }
    setEnvoi(false);
    if (error) { setErr(clair(error.message)); return; }
    chargerBillets(null);
  };
  const sInscrireVisiteur = async (x: React.FormEvent) => {
    x.preventDefault(); setErr('');
    if (v.nom.trim().length < 2) { setErr('Indiquez votre nom et prénom.'); return; }
    if (!v.tel.trim() && !v.email.trim()) { setErr('Indiquez un téléphone ou un e-mail pour vous retrouver.'); return; }
    const m = controler(); if (m) { setErr(m); return; }
    setEnvoi(true);
    const { data, error } = await sb.rpc('inscrire_evenement_complet', { ev_slug: e.slug, p_nom: v.nom.trim(), p_tel: v.tel.trim() || null, p_email: v.email.trim() || null,
      p_lien: v.lien || null, p_contact_ok: v.accord, p_personnes: autres, p_participe: participe, p_accord_non_rembourse: v.nonRembourse });
    setEnvoi(false);
    if (error) { setErr(clair(error.message)); return; }
    const c = String(data); setCode(c);
    history.replaceState(history.state, '', `/activites/${e.slug}?billet=${c}`);
    chargerBillets(c);
  };
  const prevenir = async () => {
    setPrev((p) => ({ ...p, fait: '' })); setErr('');
    const { error } = await sb.rpc('signaler_inscription', { p_slug: e.slug, p_code: code, p_type: prev.type, p_message: prev.message || null, p_seance: prev.seance || null });
    if (error) { setErr(clair(error.message)); return; }
    setPrev({ type: '', seance: '', message: '', fait: prev.type === 'retard' ? 'C’est noté : les organisateurs reçoivent une notification de votre retard.' : 'C’est noté : les organisateurs reçoivent une notification de votre absence.' });
  };

  const lienBillets = billets ? `https://diemekunda.com/activites/${e.slug}?billet=${billets.code}` : '';
  // Sur chaque billet imprimé : la date, l'heure de fin, le lieu et l'adresse (la famille n'a rien d'autre en main)
  const quandBillet = dates[0] ? `${dateLongue(dates[0])}${e.fin && dates.length === 1 ? ` – ${heureCourte(e.fin)}` : ''} (heure de Paris), ${new Date(dates[0]).getFullYear()}` : '';
  const ouBillet = [e.lieu, e.adresse].filter(Boolean).join(', ');
  const aVenirDates = dates.filter((d) => +new Date(d) > Date.now() - 3 * 3600e3);
  return (
    <article className="fa">
      <p className="fa-meta no-print"><span className={`fa-rub r-${e.type === 'cours' || e.type === 'atelier' ? 'cours' : 'evenement'}`}>{libType(e.type)}</span>
        <span className="fa-format">{nomFormat(e.format)}</span>
        {pole && <span>{pole.nom}</span>}{!e.public && <span>Membres</span>}</p>
      {e.demo && <span className="etq-demo no-print">Démo</span>}
      <h1 className="no-print">{e.titre}</h1>
      {e.accroche && <p className="fa-resume no-print">{e.accroche}</p>}
      {e.photo_url && <img className="fa-image no-print" src={e.photo_url} alt="" />}

      <dl className="act-infos no-print">
        <div><dt>Quand</dt><dd>{dates.length > 1 ? <>{dates.length} séances<ul>{dates.map((d) => <li key={d}>{dateLongueParis(d, chezVous)}</li>)}</ul></> : dates[0] ? <>{dateLongueParis(dates[0], chezVous)}{e.fin ? `, jusqu’à ${heureCourte(e.fin)}` : ''}</> : '—'}</dd></div>
        <div><dt>Comment</dt><dd>{nomFormat(e.format)}{e.format !== 'sur_place' ? ' · le lien de la visio est donné aux inscrits' : ''}</dd></div>
        {(e.lieu || e.adresse) && <div><dt>Où</dt><dd>{[e.lieu, e.adresse].filter(Boolean).join(', ')}{e.adresse && <> · <a className="lien" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([e.lieu, e.adresse].filter(Boolean).join(' '))}`} target="_blank" rel="noopener">Itinéraire</a></>}</dd></div>}
        {publicDe(e) && <div><dt>Pour qui</dt><dd>{publicDe(e)}</dd></div>}
        {/* Une démo : jamais le vrai prix (l'essai ne coûte rien) */}
        <div><dt>Prix</dt><dd>{e.demo ? 'Essai : rien à payer.' : <>{prix ? (prix.plein === prix.reduit ? euros(prix.plein) : <>{euros(prix.plein)} avec la carte · <b>{euros(prix.reduit)}</b> pour les cotisants et les seniors</>) : (e.tarif || 'Gratuit')}{prix && dates.length > 1 ? ', pour l’ensemble des séances, par personne' : prix ? ', par personne' : ''}
          {payant && <><br /><small>{REGLE}</small></>}</>}</dd></div>
        {e.capacite && <div><dt>Places</dt><dd>{textePlaces(e, restantes)}</dd></div>}
        {e.rendez_vous && <div><dt>Rendez-vous</dt><dd>{e.rendez_vous}</dd></div>}
        {e.a_apporter && <div><dt>À apporter</dt><dd>{e.a_apporter}</dd></div>}
      </dl>
      {e.description && <div className="fa-texte no-print">{String(e.description).split(/\n{2,}/).map((p: string, k: number) => <p key={k}>{p}</p>)}</div>}

      <section className="panneau act-inscr" aria-labelledby="t-inscr">
        <h2 id="t-inscr" className="no-print">{billets ? `${inscritsDe(billets)}${e.demo ? ' (essai)' : ''}` : (e.demo ? 'Je m’inscris (essai)' : pourEnfants && moi ? 'Inscrire un enfant' : 'Je m’inscris')}</h2>
        {e.demo && (billets || moi) && <p className="act-essai-mention fa-essai no-print"><span className="etq-demo">Démo</span> {MENTION_ESSAI}</p>}
        {billets ? (<>
          <div className="billets-imprimables">
            <p className="imprime-seul">{e.demo ? 'Démo (essai, sans valeur à l’entrée) · ' : ''}<b>{e.titre}</b> · {quandBillet}{ouBillet ? ` · ${ouBillet}` : ''}</p>
            <div className="billets">{(billets.billets as R[]).map((b) => (
              <div className="billet" key={b.code}>{e.demo && <span className="etq-demo" style={{ justifySelf: 'center', alignSelf: 'center' }}>Démo</span>}<span className="lab" style={{ color: 'var(--sable)' }}>{e.titre}</span><QR valeur={b.code} taille={170} /><div className="code">{b.code}</div><span>{b.nom}</span>
                <small className="billet-quand">{quandBillet}{ouBillet ? <><br />{ouBillet}</> : null}</small></div>))}
            </div>
          </div>
          {billets.prix ? <p style={{ margin: 0 }}>À régler : <b>{euros(Number(billets.prix) * Number(billets.nb || 1))}</b>{Number(billets.nb) > 1 ? ` (${billets.nb} personnes × ${euros(Number(billets.prix))})` : ''}{billets.paye ? ' · déjà payé ✓' : e.lien_paiement ? '.' : ', sur place ou auprès de la trésorerie.'}</p> : null}
          {billets.prix && !billets.paye && e.lien_paiement && !e.demo ? <a className="btn no-print" style={{ justifySelf: 'start' }} href={e.lien_paiement} target="_blank" rel="noopener noreferrer">Payer en ligne</a> : null}
          {animateurs.length > 0 && (
            <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="small">Une question ?</span>
              {animateurs.filter((a, i, l) => l.findIndex((b) => b.profil_id === a.profil_id) === i).slice(0, 3).map((a) => (
                <button key={a.profil_id} type="button" className="btn o sm" onClick={() => ecrireA(a.profil_id)}>Écrire à {a.nom.split(' ')[0]}{a.role === 'intervenant' ? ' (anime)' : ' (organise)'}</button>))}
              {ecrireErr && <p className="erreur" role="alert" style={{ margin: 0, flexBasis: '100%' }}>{ecrireErr}</p>}
            </div>)}
          <p className="small muted no-print" style={{ margin: 0 }}>{e.type === 'cours'
            ? <>Un billet par personne{e.format === 'visio' ? ' (pas besoin de le montrer pour la visio : le prof fait l’appel)' : ' : montrez-le à l’entrée, imprimé ou sur un téléphone'}. Les enfants n’ont pas besoin de billet : le prof fait l’appel avec leur nom.</>
            : <>Chaque personne a son billet : montrez-les à l’entrée, imprimés ou sur le téléphone. Le billet du parent fait aussi entrer toute la famille inscrite.</>}</p>
          <div className="cg-partage no-print">
            <button type="button" className="btn" onClick={() => window.print()}>Imprimer les billets</button>
            {e.demo && moi && <a className="btn o" href="/espace#agenda">Voir dans « Mon agenda »</a>}
            {/* Démo : le lien ne s'ouvre pas pour un visiteur, on ne le propose pas */}
            {!e.demo && <a className="btn o" href={`https://wa.me/?text=${encodeURIComponent(`Mes billets pour « ${e.titre} » : ${lienBillets}`)}`} target="_blank" rel="noopener">Envoyer les billets sur WhatsApp</a>}
          </div>
          {!moi && <p className="small no-print" style={{ margin: 0 }}>Gardez ce lien pour retrouver vos billets et prévenir en cas de retard : <a className="lien" href={lienBillets}>{lienBillets.replace('https://', '')}</a></p>}

          {!passe && !e.demo && (
            <div className="act-prevenir no-print">
              <h3>Un empêchement ?</h3>
              <div className="cg-choix">
                <button type="button" className={`btn sm ${prev.type === 'retard' ? '' : 'o'}`} onClick={() => setPrev({ ...prev, type: 'retard', fait: '' })}>Je serai en retard</button>
                <button type="button" className={`btn sm ${prev.type === 'absence' ? '' : 'o'}`} onClick={() => setPrev({ ...prev, type: 'absence', fait: '' })}>Je ne pourrai pas venir</button>
              </div>
              {prev.type && (<>
                {aVenirDates.length > 1 && <label className="champ"><span>Pour quelle séance ?</span>
                  <select className="input" value={prev.seance} onChange={(x) => setPrev({ ...prev, seance: x.target.value })}><option value="">Toutes</option>{aVenirDates.map((d) => <option key={d} value={d}>{dateLongue(d)}</option>)}</select></label>}
                <label className="champ"><span>Un mot pour l’organisateur (facultatif)</span><input className="input" value={prev.message} maxLength={300} onChange={(x) => setPrev({ ...prev, message: x.target.value })} placeholder={prev.type === 'retard' ? 'Par exemple : 20 minutes de retard' : 'Par exemple : enfant malade'} /></label>
                {payant && prev.type === 'absence' && <p className="small" style={{ margin: 0 }}>{REGLE}</p>}
                <button type="button" className="btn" style={{ justifySelf: 'start' }} onClick={prevenir}>Prévenir l’organisateur</button>
              </>)}
              {prev.fait && <p className="succes" role="status" style={{ margin: 0 }}>{prev.fait}</p>}
            </div>
          )}
        </>) : passe ? <p style={{ margin: 0 }}>Cette activité est terminée.</p>
          : e.demo && !moi ? <p style={{ margin: 0 }}><span className="etq-demo">Démo</span> Connectez-vous pour essayer l’inscription.</p>
          : !e.inscriptions_ouvertes && !e.demo ? <p style={{ margin: 0 }}>Les inscriptions sont closes.</p>
          : complet ? <p style={{ margin: 0 }}>C’est complet. Écrivez au pôle pour être prévenu si une place se libère.</p>
          : (moi || ouvertATous) ? (
            <form className="act-inscr-champs" onSubmit={moi ? (x) => { x.preventDefault(); mesurer('evenement', e.id, 'inscription'); sInscrireMembre(); } : (x) => { mesurer('evenement', e.id, 'inscription'); sInscrireVisiteur(x); }} noValidate>
              {moi ? <p style={{ margin: 0, gridColumn: '1 / -1' }}>Inscription au nom de <b>{moi.prenom} {moi.nom}</b>.{prix && !e.demo ? ` Votre prix : ${euros(prix.mien)} par personne${cotisant ? ' (prix cotisant)' : ''}.` : ''}</p> : (<>
                <label className="champ"><span>{participe ? 'Nom et prénom' : 'Votre nom et prénom (parent ou responsable)'}</span><input className="input" autoComplete="name" value={v.nom} onChange={(x) => setV({ ...v, nom: x.target.value })} /></label>
                <ChampTelephone label="Téléphone" valeur={v.tel} onChange={(x) => setV((w) => ({ ...w, tel: x }))} />
                <label className="champ"><span>E-mail</span><input className="input" type="email" autoComplete="email" value={v.email} onChange={(x) => setV({ ...v, email: x.target.value })} /></label>
                <ChoixLien id="lien-moi" valeur={v.lien} changer={(x) => setV({ ...v, lien: x })} />
              </>)}
              <fieldset className="ad-fs act-qui" style={{ gridColumn: '1 / -1' }}><legend className="lab">Qui participe ?</legend>
                <div className="cg-choix">
                  <button type="button" className={`btn sm ${participe ? '' : 'o'}`} aria-pressed={participe} onClick={() => setParticipe(true)}>{pourEnfants ? 'Je viens aussi' : 'Moi'}{autres.length ? ' et d’autres personnes' : ''}</button>
                  <button type="button" className={`btn sm ${!participe ? '' : 'o'}`} aria-pressed={!participe} onClick={() => setParticipe(false)}>{pourEnfants ? 'Seulement mes enfants' : 'D’autres personnes, sans moi'}</button>
                </div>
              </fieldset>
              <Accompagnants liste={avec} changer={setAvec} enfants={enfants} avecAge={pourEnfants || !participe} libelle={pourEnfants ? 'Enfant' : participe ? 'Accompagnant' : 'Personne'}
                ageMin={e.age_min} ageMax={e.age_max} ailleurs={ailleurs} />
              {e.type === 'sortie' && <><label className="champ"><span>Personne à prévenir en cas de problème</span><input className="input" value={v.urgenceNom} onChange={(x) => setV({ ...v, urgenceNom: x.target.value })} /></label>
                <ChampTelephone label="Son téléphone" valeur={v.urgenceTel} autoComplete="off" onChange={(x) => setV((w) => ({ ...w, urgenceTel: x }))} /></>}
              {moi && avecMineur && (<>
                <label className="champ" style={{ gridColumn: '1 / -1' }}><span>Qui peut reprendre l’enfant, si ce n’est pas vous ? (facultatif)</span>
                  <input className="input" maxLength={160} value={reprise} onChange={(x) => setReprise(x.target.value)} placeholder="Prénom, nom et téléphone" /></label>
                {e.type === 'sortie' && <label className="coche" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={accordTransport} onChange={(x) => setAccordTransport(x.target.checked)} />
                  <span>J’accepte que mon enfant voyage dans la voiture d’un accompagnateur de la maison (assurance déclarée). Sans cette case, il ne monte dans aucune voiture de bénévole.</span></label>}
                <small className="aide" style={{ gridColumn: '1 / -1' }}>L’équipe qui organise l’activité (organisatrice, pôle) le voit ; la personne qui anime ou accompagne le voit seulement le jour même.</small>
              </>)}
              <p style={{ margin: 0, gridColumn: '1 / -1' }}><b>{nb || 0} personne{nb > 1 ? 's' : ''}</b>{prix && nb && !e.demo ? ` · ${euros((moi ? prix.mien : prix.plein) * nb)} au total` : ''}</p>
              {payant && <label className="coche" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={v.nonRembourse} onChange={(x) => setV({ ...v, nonRembourse: x.target.checked })} /><span><b>J’ai compris :</b> {REGLE}</span></label>}
              <label className="coche" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={v.accord} onChange={(x) => setV({ ...v, accord: x.target.checked })} /><span>{autres.length ? 'Ces personnes et moi acceptons' : 'J’accepte'} de recevoir les nouvelles de la maison. Les coordonnées ne sont ni vendues ni transmises.</span></label>
              <button className="btn xl" disabled={envoi}>{envoi ? 'Un instant…' : moi ? (e.demo ? 'Je m’inscris (essai)' : 'Je m’inscris') : 'Recevoir les billets'}</button>
              {!moi && <p className="small muted" style={{ margin: 0, gridColumn: '1 / -1' }}>{prix && prix.plein !== prix.reduit ? `Membre cotisant ? Connectez-vous pour payer ${euros(prix.reduit)} au lieu de ${euros(prix.plein)}. ` : ''}<Link className="lien" href={`/connexion?suite=${encodeURIComponent(`/activites/${e.slug}`)}`}>Me connecter</Link></p>}
            </form>
          ) : (<>
            <p style={{ margin: 0 }}>Cette activité est réservée aux membres qui ont leur carte.</p>
            <Link className="btn" style={{ justifySelf: 'start' }} href={`/connexion?suite=${encodeURIComponent(`/activites/${e.slug}`)}`}>Me connecter pour m’inscrire</Link>
          </>)}
        {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      </section>

      <div className="cg-partage no-print">
        <a className="btn o sm" href={`https://wa.me/?text=${encodeURIComponent(`${e.titre} — https://diemekunda.com/activites/${e.slug}`)}`} target="_blank" rel="noopener" onClick={() => mesurer('evenement', e.id, 'partage')}>Partager sur WhatsApp</a>
        <Link className="btn o sm" href="/actualites?rubrique=evenement">Les autres activités</Link>
      </div>
    </article>
  );
}
