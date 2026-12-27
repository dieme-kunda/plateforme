'use client';
// « Courrier à trier » (lot L13) : les e-mails reçus qui n'ont pas trouvé leur dossier, par pôle, pour la direction du pôle.
// Un clic les range dans un dossier (la tâche « Lire la réponse » et les notifications suivent). Aussi : les adresses
// saisies à la main, proposées au carnet, à valider.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate, fmtHeure } from '@/lib/donnees';
import { Ico, copier, sansAccent } from '@/components/admin/outils';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { rafraichirATraiter } from '@/components/admin/ATraiter';
import { Pieces } from './CourrierDossier';
import { absente, erreurCourrier, libType, TYPES_CONTACT, type PieceCourrier } from './commun';
import './courrier.css';

type Dossier = { id: string; numero: string; objet: string; pole_id: string; prenom?: string | null; sante?: boolean };
type MessageATrier = { id: string; pole_id: string; de_nom?: string | null; de_adresse?: string | null; service_nom?: string | null; objet?: string | null; corps?: string | null; le: string; pieces: PieceCourrier[]; suggestion?: Dossier | null };
type ContactPropose = { id: string; nom: string; type: string; email: string; pole_id: string; propose_par?: string | null; le: string };
type Donnees = { poles: string[]; adresses: { pole_id: string; adresse: string }[]; messages: MessageATrier[]; dossiers: Dossier[]; contacts: ContactPropose[] };

const nomPole = (id: string) => POLES.find((p) => p.id === id)?.nom ?? id;

function CarteMessage({ m, dossiers, fait }: { m: MessageATrier; dossiers: Dossier[]; fait: () => void }) {
  const sb = createClient();
  const [q, setQ] = useState('');
  const sug = m.suggestion ?? null;
  const [cible, setCible] = useState(sug?.id ?? '');
  const [ouvert, setOuvert] = useState(false);
  // le dossier suggéré est toujours dans la liste (même s'il n'est pas parmi les 200 plus récents)
  const tous = useMemo(() => (sug && !dossiers.some((x) => x.id === sug.id) ? [sug, ...dossiers] : dossiers), [dossiers, sug]);
  const liste = useMemo(() => {
    const s = sansAccent(q.trim());
    return tous.filter((d) => !s || d.id === cible || sansAccent(`${d.numero} ${d.prenom ?? ''} ${d.objet}`).includes(s)).slice(0, 50);
  }, [tous, q, cible]);
  const ranger = async (id?: string) => {
    const d = tous.find((x) => x.id === (id ?? cible)); if (!d) return;
    const { error } = await sb.rpc('courrier_ranger', { p_message: m.id, p_demande: d.id });
    if (error) { toast(erreurCourrier(error), { type: 'err' }); return; }
    toast(`Rangé dans ${d.numero}. Le référent est prévenu.`); rafraichirATraiter(); fait();
  };
  const ecarter = async () => {
    if (!(await confirmer({ question: 'Écarter cet e-mail ?', detail: 'Il ne concerne aucun dossier (publicité, erreur d’adresse…). Son texte est effacé.', oui: 'Écarter', danger: true }))) return;
    const { error } = await sb.rpc('courrier_ecarter', { p_message: m.id });
    if (error) { toast(erreurCourrier(error), { type: 'err' }); return; }
    toast('E-mail écarté.'); rafraichirATraiter(); fait();
  };
  const long = (m.corps ?? '').length > 300;
  return (
    <li className="cr-carte">
      <div className="cr-tete"><div>
        <span className="cr-qui">{m.service_nom || m.de_nom || 'Expéditeur inconnu'}<span className="cr-meta">{m.de_adresse}</span></span>
        <span className="cr-meta">Reçu le {fmtDate(m.le, { day: 'numeric', month: 'long' })} à {fmtHeure(m.le)}</span></div></div>
      {m.objet && <p className="cr-objet">{m.objet}</p>}
      {m.corps && <p className={`cr-corps${long && !ouvert ? ' replie' : ''}`}>{m.corps}</p>}
      {long && <button className="cr-lien" onClick={() => setOuvert((o) => !o)}>{ouvert ? 'Replier' : 'Lire tout'}</button>}
      <Pieces pieces={m.pieces} recues />
      {sug && (
        <div className="cr-carte doux cr-suggestion" style={{ gap: 10 }}>
          <p><b>Dossier suggéré : {sug.numero}</b>{sug.prenom ? ` · ${sug.prenom}` : ''} · {sug.objet.slice(0, 80)}</p>
          <p className="cr-meta">La maison ne range seule que les réponses envoyées à l’adresse propre au dossier.{sug.sante ? ' Pour un dossier de santé, la direction de Solidarité confirme toujours.' : ' Ici, le numéro ou l’expéditeur peut être imité : vérifiez que l’e-mail concerne bien ce dossier.'}</p>
          <div className="cr-actions"><button className="cr-btn" onClick={() => ranger(sug.id)}><Ico n="dossier" />Ranger dans ce dossier</button></div>
        </div>)}
      <div className="cr-carte doux" style={{ gap: 10 }}>
        <label className="cr-champ"><span>{sug ? 'Ou ranger dans un autre dossier' : 'Ranger dans le dossier'}</span>
          <input type="search" placeholder="Numéro DOS- ou prénom" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un dossier" /></label>
        <select value={cible} onChange={(e) => setCible(e.target.value)} aria-label="Dossier où ranger cet e-mail">
          <option value="">Choisir un dossier…</option>
          {liste.map((d) => <option key={d.id} value={d.id}>{d.numero}{d.prenom ? ` · ${d.prenom}` : ''} · {d.objet.slice(0, 60)}</option>)}
        </select>
        <div className="cr-actions"><button className="cr-btn" disabled={!cible} onClick={() => ranger()}><Ico n="dossier" />Ranger</button>
          <button className="cr-btn contour" onClick={ecarter}>Écarter</button></div>
      </div>
    </li>);
}

function CarteContact({ c, fait }: { c: ContactPropose; fait: () => void }) {
  const sb = createClient();
  const [nom, setNom] = useState(c.nom);
  const [type, setType] = useState(c.type);
  const decider = async (oui: boolean) => {
    const { error } = await sb.rpc('courrier_valider_contact', { p_contact: c.id, p_oui: oui, p_nom: nom, p_type: type });
    if (error) { toast(erreurCourrier(error), { type: 'err' }); return; }
    toast(oui ? `${nom} rejoint le carnet du pôle.` : 'Adresse écartée.'); fait();
  };
  return (
    <li className="cr-carte">
      <p className="cr-meta">Proposé par {c.propose_par || 'un membre du pôle'} le {fmtDate(c.le, { day: 'numeric', month: 'short' })}</p>
      <label className="cr-champ"><span>Nom du service</span><input type="text" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={120} /></label>
      <label className="cr-champ"><span>Sorte de service</span><select value={type} onChange={(e) => setType(e.target.value)}>{TYPES_CONTACT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <p><b>{c.email}</b> <span className="cr-meta">({libType(c.type)})</span></p>
      <div className="cr-actions"><button className="cr-btn sm" onClick={() => decider(true)}>Ajouter au carnet</button><button className="cr-btn sm contour" onClick={() => decider(false)}>Écarter</button></div>
    </li>);
}

export default function CourrierATrier({ param }: { param?: string }) {
  const sb = createClient();
  const [d, setD] = useState<Donnees | null>(null);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'refuse' | 'absent' | 'erreur'>('charge');
  const [pole, setPole] = useState<string | null>(param?.split('/')[0] || null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('courrier_a_trier', { p_pole: null });
    if (error) { setEtat(absente(error) ? 'absent' : /réservé/i.test(error.message ?? '') ? 'refuse' : 'erreur'); return; }
    setD(data as Donnees); setEtat('ok');
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { setPole(param?.split('/')[0] || null); }, [param]);

  if (etat === 'charge') return <div className="ad-page cr"><h2 className="cr-titre" style={{ fontSize: 29 }}>Courrier à trier</h2><div className="cr-squelette" /><div className="cr-squelette" /></div>;
  if (etat !== 'ok' || !d) return (
    <div className="ad-page cr"><h2 className="cr-titre" style={{ fontSize: 29 }}>Courrier à trier</h2>
      <div className="cr-carte"><p>{etat === 'absent' ? 'Le courrier extérieur n’est pas encore installé dans la base.' : etat === 'refuse' ? 'Le courrier à trier est réservé à la direction des pôles (responsable et adjoint).' : 'Le courrier n’a pas pu être chargé.'}</p>
        {etat === 'erreur' && <button className="cr-btn sm contour" onClick={charger}>Réessayer</button>}</div></div>);

  const actif = pole && d.poles.includes(pole) ? pole : d.poles.length === 1 ? d.poles[0] : null;
  const messages = d.messages.filter((m) => !actif || m.pole_id === actif);
  const contacts = d.contacts.filter((c) => !actif || c.pole_id === actif);
  const adresses = d.adresses.filter((a) => !actif || a.pole_id === actif);
  return (
    <div className="ad-page cr">
      <div className="cr-tete"><div><h2 className="cr-titre" style={{ fontSize: 29 }}>Courrier à trier</h2>
        <p className="cr-meta">Les e-mails qui ne sont pas arrivés à l’adresse propre d’un dossier. Quand le numéro DOS ou l’expéditeur fait penser à un dossier, il est déjà proposé : un clic pour confirmer.</p></div></div>
      {d.poles.length > 1 && (
        <nav className="cr-sous" aria-label="Pôles">
          <button className="cr-puce" aria-pressed={!actif} onClick={() => { setPole(null); history.replaceState(null, '', '#courrier'); }}>Tous</button>
          {d.poles.map((p) => { const n = d.messages.filter((m) => m.pole_id === p).length; return (
            <button key={p} className="cr-puce" aria-pressed={actif === p} onClick={() => { setPole(p); history.replaceState(null, '', `#courrier/${p}`); }}>{nomPole(p)}{n > 0 && <span className="cr-compte">{n}</span>}</button>); })}
        </nav>)}
      <section className="cr" aria-labelledby="cr-t-atrier">
        <h3 id="cr-t-atrier">E-mails sans dossier {messages.length > 0 && <span className="cr-compte">{messages.length}</span>}</h3>
        {messages.length ? <ul className="cr-liste">{messages.map((m) => <CarteMessage key={m.id} m={m} dossiers={d.dossiers.filter((x) => x.pole_id === m.pole_id)} fait={charger} />)}</ul>
          : <div className="cr-carte cr-vide"><p><b>Rien à trier.</b></p><p className="cr-meta">Les réponses des services se rangent seules quand elles arrivent à l’adresse propre du dossier (sauf un dossier de santé, toujours confirmé ici par Solidarité).</p></div>}
      </section>
      {contacts.length > 0 && (
        <section className="cr" aria-labelledby="cr-t-carnet">
          <h3 id="cr-t-carnet">Adresses proposées pour le carnet <span className="cr-compte">{contacts.length}</span></h3>
          <ul className="cr-liste">{contacts.map((c) => <CarteContact key={c.id} c={c} fait={charger} />)}</ul>
        </section>)}
      <section className="cr-carte doux" aria-labelledby="cr-t-transfert">
        <h3 id="cr-t-transfert">Un e-mail reçu ailleurs ?</h3>
        <p>Vous avez reçu la réponse d’un service sur votre boîte personnelle (Gmail…) ? Pas besoin de la connecter : <b>transférez</b> l’e-mail à l’adresse du pôle, en gardant le numéro DOS- dans l’objet. Il arrive ici avec le bon dossier déjà proposé : un clic pour le ranger.</p>
        {adresses.map((a) => (
          <div key={a.pole_id} className="cr-adresse"><span className="cr-meta">Pôle {nomPole(a.pole_id)}</span><code>{a.adresse}</code>
            <button className="cr-lien" onClick={async () => { if (await copier(a.adresse)) toast('Adresse copiée.'); }}>Copier</button></div>))}
        <p className="cr-meta">Sans numéro DOS dans l’objet, l’e-mail arrive aussi ici : choisissez le dossier dans la liste.</p>
      </section>
    </div>);
}
