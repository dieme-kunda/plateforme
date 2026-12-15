'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import CarteMembre from '@/components/CarteMembre';
import EnTete from '@/components/EnTete';
import QR from '@/components/QR';
import { FORMULES, STATUTS_CARTE, STATUTS_DEMANDE, LIENS, OBJETS_PAIEMENT, MOYENS, fmtDate } from '@/lib/donnees';
import '../espace.css';

type R = Record<string, any>;
const ONGLETS = [
  ['accueil', 'Accueil', '<path d="M4 11l8-7 8 7v9H4z"/>'],
  ['carte', 'Ma carte', '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h5"/>'],
  ['agenda', 'Agenda', '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'],
  ['demandes', 'Demandes', '<path d="M5 4h14v12H9l-4 4z"/>'],
  ['messages', 'Messages', '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>'],
  ['fiche', 'Ma fiche', '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/>'],
];

export default function Espace() {
  const sb = createClient();
  const router = useRouter();
  const [p, setP] = useState<R | null>(null);
  const [gouv, setGouv] = useState(false);
  const [onglet, setOnglet] = useState('accueil');

  const charger = useCallback(async () => {
    const { data } = await sb.from('profils').select('*').single();
    if (!data) return;
    if (!data.charte_signee_le || !data.fiche_complete) { router.replace('/bienvenue'); return; }
    setP(data); setGouv(data.role === 'gouvernement' || data.role === 'admin');
  }, [sb, router]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { const h = location.hash.slice(1); if (ONGLETS.some(([k]) => k === h)) setOnglet(h); }, []);
  const aller = (k: string) => { setOnglet(k); history.replaceState(null, '', `#${k}`); window.scrollTo({ top: 0 }); };

  if (!p) return <><EnTete /><main className="w app-corps"><p className="muted">Chargement…</p></main></>;
  const valide = p.statut === 'active';
  return (
    <>
      <EnTete prenom={p.prenom} gouvernement={gouv} ici="espace" />
      <main className="w app-corps">
        <nav className="onglets" aria-label="Mon espace">{ONGLETS.map(([k, l]) => <button key={k} aria-current={onglet === k ? 'page' : undefined} onClick={() => aller(k)}>{l}</button>)}</nav>
        {onglet === 'accueil' && <Accueil p={p} aller={aller} />}
        {onglet === 'carte' && <MaCarte p={p} />}
        {onglet === 'agenda' && <Agenda p={p} />}
        {onglet === 'demandes' && <Demandes valide={valide} aller={aller} />}
        {onglet === 'messages' && <Messages valide={valide} />}
        {onglet === 'fiche' && <Fiche p={p} />}
      </main>
      <nav className="barre-bas" aria-label="Mon espace">{ONGLETS.slice(0, 5).map(([k, l, i]) => (
        <button key={k} aria-current={onglet === k ? 'page' : undefined} onClick={() => aller(k)}><svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: i }} />{l}</button>))}</nav>
    </>
  );
}

function Accueil({ p, aller }: { p: R; aller: (k: string) => void }) {
  const sb = createClient();
  const [annonces, setAnnonces] = useState<R[]>([]);
  const [billet, setBillet] = useState<string | null>(null);
  useEffect(() => {
    sb.from('publications').select('id,titre,resume,publie_le').eq('publie', true).order('publie_le', { ascending: false }).limit(3).then(({ data }) => setAnnonces(data ?? []));
    sb.rpc('mon_billet', { ev_slug: 'forum-2027' }).then(({ data }) => setBillet(data ?? null));
  }, [sb]);
  const valide = p.statut === 'active';
  const actions = [
    !valide && ['Activer ma carte', 'Réglez 30 € au forum en espèces ; le paiement en ligne ouvre bientôt.', 'carte'],
    !billet && ['M’inscrire au forum du 10 janvier', 'Recevez votre billet QR en un clic.', 'agenda'],
  ].filter(Boolean) as string[][];
  return (
    <div style={{ display: 'grid', gap: 26 }}>
      <h1 style={{ fontSize: 'clamp(34px,5vw,52px)' }}>Kasumay, {p.prenom}.</h1>
      <div className="cartes">
        <div className="panneau etat"><span className="lab">Suis-je à jour ?</span><b>{STATUTS_CARTE[p.statut]}</b>
          <span className="muted">{valide ? `${FORMULES[p.formule]} · valable jusqu’au ${fmtDate(p.carte_valide_jusquau, { dateStyle: 'long' })}` : `Formule choisie : ${FORMULES[p.formule_souhaitee] ?? '—'}`}</span></div>
        <div className="panneau etat"><span className="lab">Que se passe-t-il ?</span><b>Forum des familles</b><span className="muted">Dimanche 10 janvier 2027, 12 h – 17 h, Paris 19e.{billet ? ' Vous êtes inscrit.' : ''}</span></div>
        <div className="panneau etat"><span className="lab">Qu’ai-je à faire ?</span><b>{actions.length ? `${actions.length} action${actions.length > 1 ? 's' : ''}` : 'Rien pour l’instant'}</b>
          {actions.map(([t, d, o]) => <button key={t} className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => aller(o)} title={d}>{t}</button>)}</div>
      </div>
      <div><p className="lab">Annonces</p>
        {annonces.length ? annonces.map((a) => <div key={a.id} className="panneau" style={{ marginBottom: 12 }}><h3>{a.titre}</h3><p className="muted" style={{ margin: '6px 0 0' }}>{a.resume}</p></div>) : <p className="muted">Aucune annonce.</p>}</div>
    </div>
  );
}

function MaCarte({ p }: { p: R }) {
  const sb = createClient();
  const [recus, setRecus] = useState<R[]>([]);
  useEffect(() => { sb.from('paiements').select('*').order('created_at', { ascending: false }).then(({ data }) => setRecus(data ?? [])); }, [sb]);
  return (
    <div style={{ display: 'grid', gap: 26 }}>
      <h2>Ma carte</h2>
      <CarteMembre c={{ prenom: p.prenom, nom: p.nom, numero: p.numero_membre, formule: p.formule, statut: p.statut, valide_jusquau: p.carte_valide_jusquau, jeton: p.carte_jeton }} />
      <p className="muted" style={{ textAlign: 'center', margin: 0 }}>Montrez cette carte à l’entrée des événements et chez les partenaires. Le QR permet à l’équipe de vérifier qu’elle est valide.</p>
      {p.statut !== 'active' && <div className="panneau"><p className="lab">Activer ma carte</p><p style={{ margin: 0 }}>Au forum du 10 janvier, réglez 30 € en espèces à l’accueil : un reçu numéroté vous est remis et la carte s’active tout de suite. Le paiement en ligne ouvre bientôt.</p></div>}
      <div><p className="lab">Mes reçus</p>
        {recus.length ? <table className="table"><thead><tr><th>Reçu</th><th>Objet</th><th>Montant</th><th>Moyen</th><th>Date</th></tr></thead><tbody>
          {recus.map((r) => <tr key={r.id}><td>{r.numero_recu}</td><td>{OBJETS_PAIEMENT[r.objet]}</td><td>{Number(r.montant).toFixed(2)} €</td><td>{MOYENS[r.moyen]}</td><td>{fmtDate(r.created_at, { dateStyle: 'short' })}</td></tr>)}</tbody></table>
          : <p className="muted">Aucun reçu pour l’instant.</p>}</div>
    </div>
  );
}

function Agenda({ p }: { p: R }) {
  const sb = createClient();
  const [evs, setEvs] = useState<R[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const { data } = await sb.from('evenements').select('*').gte('debut', new Date(Date.now() - 864e5).toISOString()).order('debut');
    setEvs(data ?? []);
    const c: Record<string, string> = {};
    for (const e of data ?? []) { const { data: code } = await sb.rpc('mon_billet', { ev_slug: e.slug }); if (code) c[e.slug] = code; }
    setCodes(c);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const inscrire = async (e: R) => {
    setErr('');
    const { error } = await sb.rpc('inscrire_evenement', { ev_slug: e.slug, p_nom: `${p.prenom} ${p.nom}`, p_tel: p.telephone, p_email: p.email, p_nb: 1 });
    if (error) return setErr(error.message);
    charger();
  };
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <h2>Agenda</h2>
      <p className="erreur" role="alert">{err}</p>
      {evs.map((e) => (
        <div key={e.id} className="panneau" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 20, alignItems: 'center' }}>
          <div><span className="lab">{fmtDate(e.debut, { dateStyle: 'full', timeStyle: 'short' })}</span><h3 style={{ margin: '6px 0' }}>{e.titre}</h3><p className="muted" style={{ margin: 0 }}>{e.lieu} · {e.tarif || (e.prix_carte ? `${e.prix_carte} €` : 'Entrée libre')}</p>
            {!codes[e.slug] && <button className="btn" style={{ marginTop: 14 }} onClick={() => inscrire(e)}>Je m’inscris</button>}</div>
          {codes[e.slug] && <div className="billet" style={{ padding: 16 }}><QR valeur={codes[e.slug]} taille={140} /><div className="code" style={{ fontSize: 24 }}>{codes[e.slug]}</div></div>}
        </div>))}
      {!evs.length && <p className="muted">Aucun événement à venir.</p>}
    </div>
  );
}

function Demandes({ valide, aller }: { valide: boolean; aller: (k: string) => void }) {
  const sb = createClient();
  const [services, setServices] = useState<R[]>([]);
  const [liste, setListe] = useState<R[]>([]);
  const [f, setF] = useState({ service_id: '', objet: '', description: '', urgente: false });
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const charger = useCallback(() => {
    sb.from('services').select('*').order('ordre').then(({ data }) => setServices(data ?? []));
    sb.from('demandes').select('*, services(nom)').order('created_at', { ascending: false }).then(({ data }) => setListe(data ?? []));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setMsg('');
    if (!f.service_id || !f.objet.trim()) return setErr('Choisissez un service et décrivez l’objet de votre demande.');
    const { error } = await sb.from('demandes').insert(f);
    if (error) return setErr(error.message);
    setMsg('Demande envoyée au pôle concerné. Vous suivez son avancement ci-dessous.'); setF({ service_id: '', objet: '', description: '', urgente: false }); charger();
  };
  if (!valide) return (<div className="panneau" style={{ display: 'grid', gap: 12 }}><h2>Demandes d’accompagnement</h2><p style={{ margin: 0 }}>Les demandes dans les neuf services sont ouvertes aux porteurs de la carte. Une fois votre carte active, vous choisissez un service et la demande part directement au pôle concerné.</p><button className="btn" style={{ justifySelf: 'start' }} onClick={() => aller('carte')}>Activer ma carte</button></div>);
  return (
    <div style={{ display: 'grid', gap: 26 }}>
      <h2>Demandes d’accompagnement</h2>
      <form onSubmit={envoyer} className="panneau" style={{ display: 'grid', gap: 14 }} noValidate>
        <label className="champ"><span>Service</span><select className="input" value={f.service_id} onChange={(e) => setF({ ...f, service_id: e.target.value })}><option value="">Choisir…</option>{services.map((s) => <option key={s.id} value={s.id}>{s.nom} — {s.description}</option>)}</select>
          {services.find((s) => s.id === f.service_id)?.confidentiel && <small>Demande confidentielle : seul le référent du pôle Solidarité la lit.</small>}</label>
        <label className="champ"><span>Objet</span><input className="input" value={f.objet} onChange={(e) => setF({ ...f, objet: e.target.value })} /></label>
        <label className="champ"><span>Précisions</span><textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <label className="coche"><input type="checkbox" checked={f.urgente} onChange={(e) => setF({ ...f, urgente: e.target.checked })} /><span>C’est urgent</span></label>
        <p className="erreur" role="alert">{err}</p>{msg && <p className="succes">{msg}</p>}
        <button className="btn" style={{ justifySelf: 'start' }}>Envoyer ma demande</button>
      </form>
      <div><p className="lab">Mes demandes</p>
        {liste.length ? <table className="table"><thead><tr><th>Service</th><th>Objet</th><th>Statut</th><th>Date</th></tr></thead><tbody>
          {liste.map((d) => <tr key={d.id}><td>{d.services?.nom}</td><td>{d.objet}</td><td><span className="pastille">{STATUTS_DEMANDE[d.statut]}</span></td><td>{fmtDate(d.created_at, { dateStyle: 'short' })}</td></tr>)}</tbody></table>
          : <p className="muted">Aucune demande.</p>}</div>
    </div>
  );
}

function Messages({ valide }: { valide: boolean }) {
  const sb = createClient();
  const [canaux, setCanaux] = useState<R[]>([]);
  const [canal, setCanal] = useState<R | null>(null);
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState(''); const [err, setErr] = useState('');
  const bas = useRef<HTMLDivElement>(null);
  useEffect(() => { sb.from('canaux').select('*').order('ordre').then(({ data }) => { setCanaux(data ?? []); setCanal((data ?? [])[0] ?? null); }); }, [sb]);
  useEffect(() => {
    if (!canal) return;
    sb.from('messages').select('*').eq('canal_id', canal.id).order('created_at').limit(200).then(({ data }) => setMsgs(data ?? []));
    const ch = sb.channel(`c-${canal.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `canal_id=eq.${canal.id}` }, (pl: any) => setMsgs((m) => [...m, pl.new])).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, canal]);
  useEffect(() => { bas.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); if (!texte.trim() || !canal) return;
    const { error } = await sb.from('messages').insert({ canal_id: canal.id, contenu: texte.trim() });
    if (error) return setErr(canal.lecture_seule ? 'Seul le gouvernement écrit dans les annonces.' : error.message);
    setTexte('');
  };
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <h2>Messages</h2>
      {!valide && <p className="muted" style={{ margin: 0 }}>Sans carte, vous lisez les annonces officielles. Les salons de la maison s’ouvrent avec la carte.</p>}
      <div className="onglets" style={{ display: 'flex', marginBottom: 0 }}>{canaux.map((c) => <button key={c.id} aria-current={canal?.id === c.id ? 'page' : undefined} onClick={() => setCanal(c)}>{c.nom}</button>)}</div>
      <div className="panneau" style={{ maxHeight: 460, overflow: 'auto', display: 'grid', gap: 12 }}>
        {msgs.map((m) => <div key={m.id}><span className="lab">{m.auteur_nom} · {fmtDate(m.created_at, { dateStyle: 'short', timeStyle: 'short' })}</span><p style={{ margin: '2px 0 0' }}>{m.contenu}</p></div>)}
        {!msgs.length && <p className="muted" style={{ margin: 0 }}>Pas encore de message dans ce salon.</p>}<div ref={bas} />
      </div>
      {canal && !canal.lecture_seule && <form onSubmit={envoyer} style={{ display: 'flex', gap: 10 }}><input className="input" value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Écrire un message…" /><button className="btn">Envoyer</button></form>}
      <p className="erreur" role="alert">{err}</p>
    </div>
  );
}

function Fiche({ p }: { p: R }) {
  const lignes: [string, any][] = [['Numéro de membre', p.numero_membre], ['Nom', `${p.prenom ?? ''} ${p.nom ?? ''}`], ['E-mail', p.email], ['Téléphone', p.telephone], ['Date de naissance', p.date_naissance && fmtDate(p.date_naissance, { dateStyle: 'long' })], ['Ville', `${p.ville ?? ''}${p.pays ? `, ${p.pays}` : ''}`], ['Lien avec la maison', LIENS[p.lien]], ['Présenté par', p.parrain], ['Père', p.pere], ['Mère', p.mere], ['Village', p.village], ['Arrivée des parents', p.annee_arrivee_parents], ['Conjoint', p.conjoint], ['Enfants', p.enfants], ['Fratrie', p.fratrie], ['Langues', p.langues], ['Compétences', p.competences], ['Disponibilités', p.disponibilites], ['Ce que j’apporte', p.apport], ['Annuaire', p.visible_annuaire ? 'Oui' : 'Non'], ['Photos et vidéos', p.consentement_image ? 'Oui' : 'Non'], ['Nouvelles par e-mail', p.consentement_nouvelles ? 'Oui' : 'Non'], ['Charte signée le', p.charte_signee_le && fmtDate(p.charte_signee_le, { dateStyle: 'long' })]];
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <h2>Ma fiche famille</h2>
      <div className="panneau">{lignes.filter(([, v]) => v).map(([k, v]) => <div className="fiche-ligne" key={k}><span>{k}</span><div>{v}</div></div>)}</div>
      {p.charte_signature && <div><p className="lab">Ma signature de la charte</p><img src={p.charte_signature} alt="Signature" style={{ maxWidth: 320, background: '#fff', borderRadius: 12, border: '1px solid var(--line)' }} /></div>}
      <a className="btn o" style={{ justifySelf: 'start' }} href="/bienvenue?modifier=1">Modifier ma fiche</a>
    </div>
  );
}
