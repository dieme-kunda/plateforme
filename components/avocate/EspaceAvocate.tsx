'use client';
/** Espace de l'avocate de l'organisation (dans son espace membre) : les demandes de rendez-vous et de relecture de contrats.
 *  Elle accepte, propose un créneau, oriente vers un confrère ou clôt. Aucune pièce, aucun récit d'affaire ici. */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import { confirmer } from '@/components/Confirmer';
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { CONTACTS, type DemandeAvocat, JOURS, libListe, MOMENTS, STATUTS_AVOCAT } from './commun';
import './avocate.css';

const telNet = (t?: string | null) => (t ?? '').replace(/[^\d+]/g, '');
const wa = (t?: string | null) => { let n = telNet(t); if (n.startsWith('0')) n = `33${n.slice(1)}`; n = n.replace(/^\+/, ''); return n.length >= 9 ? `https://wa.me/${n}` : null; };

function CarteDemande({ d, recharger }: { d: DemandeAvocat; recharger: () => void }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState<'' | 'accepter' | 'proposer' | 'orienter' | 'clore'>('');
  const [message, setMessage] = useState('');
  const [quand, setQuand] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const s = STATUTS_AVOCAT[d.statut] ?? { l: d.statut, ton: '' };
  const fini = ['close', 'annulee', 'orientee'].includes(d.statut);
  const valider = async () => {
    if (ouvert === 'proposer' && !quand) { toast('Choisissez la date et l’heure.', { type: 'err' }); return; }
    if (ouvert === 'orienter' && !message.trim()) { toast('Écrivez à la famille vers qui se tourner.', { type: 'err' }); return; }
    if (ouvert === 'clore' && !(await confirmer({ question: 'Clore cette demande ?', detail: 'La famille est prévenue.', oui: 'Clore' }))) return;
    setEnvoi(true);
    const { error } = await sb.rpc('repondre_demande_avocate', { p_id: d.id, p_action: ouvert, p_creneau: ouvert === 'proposer' ? new Date(quand).toISOString() : null, p_message: message.trim() || null });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('C’est envoyé à la famille.'); setOuvert(''); setMessage(''); recharger();
  };
  return (
    <li className="panneau" style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <b style={{ fontSize: 21 }}>{[d.prenom, d.nom].filter(Boolean).join(' ')}</b><span className={`pastille ${s.ton}`}>{s.l}</span></div>
      <p style={{ margin: 0 }}><b>{d.libelle}</b> · {d.numero} · le {fmtDate(d.cree_le, { day: 'numeric', month: 'long' })}</p>
      {(!!d.jours?.length || !!d.moments?.length) && <p style={{ margin: 0 }}>Disponible : {[libListe(JOURS, d.jours), libListe(MOMENTS, d.moments).toLowerCase()].filter(Boolean).join(' · ')}</p>}
      {d.creneau && <p style={{ margin: 0 }}>Créneau : {fmtDate(d.creneau, { weekday: 'long', day: 'numeric', month: 'long' })} à {fmtHeure(d.creneau)}</p>}
      {d.contact && <p style={{ margin: 0 }}>Préfère être joint {libListe(CONTACTS, [d.contact_mode ?? '']).toLowerCase()} : <b>{d.contact}</b></p>}
      {d.contact && !fini && (
        <div className="es-actions" style={{ marginTop: 0 }}>
          {d.contact_mode === 'email' ? <a className="btn o sm" href={`mailto:${d.contact}`}>Écrire un e-mail</a> : <a className="btn o sm" href={`tel:${telNet(d.contact)}`}>Appeler</a>}
          {d.contact_mode !== 'email' && wa(d.contact) && <a className="btn o sm" href={wa(d.contact)!} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        </div>)}
      {d.message_avocate && <p className="muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>Votre mot : {d.message_avocate}</p>}
      {!fini && (<>
        <div className="puces" role="group" aria-label="Répondre">
          {d.statut !== 'acceptee' && <button type="button" className="puce-choix" aria-pressed={ouvert === 'accepter'} onClick={() => setOuvert(ouvert === 'accepter' ? '' : 'accepter')}>Accepter</button>}
          <button type="button" className="puce-choix" aria-pressed={ouvert === 'proposer'} onClick={() => setOuvert(ouvert === 'proposer' ? '' : 'proposer')}>Proposer un créneau</button>
          <button type="button" className="puce-choix" aria-pressed={ouvert === 'orienter'} onClick={() => setOuvert(ouvert === 'orienter' ? '' : 'orienter')}>Orienter</button>
          <button type="button" className="puce-choix" aria-pressed={ouvert === 'clore'} onClick={() => setOuvert(ouvert === 'clore' ? '' : 'clore')}>Clore</button>
        </div>
        {ouvert && (<div style={{ display: 'grid', gap: 10 }}>
          {ouvert === 'proposer' && <label className="champ"><span>Date et heure</span><input className="input" type="datetime-local" value={quand} onChange={(e) => setQuand(e.target.value)} /></label>}
          <label className="champ"><span>{ouvert === 'orienter' ? 'Vers qui orientez-vous la famille ?' : 'Un mot pour la famille (facultatif)'}</span>
            <textarea className="input" maxLength={600} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder={ouvert === 'orienter' ? 'Exemple : l’autre partie est aussi de la famille, je vous oriente vers un confrère.' : d.type === 'contrat' ? 'Exemple : envoyez-moi le contrat par e-mail à mon cabinet.' : 'Exemple : je vous appelle mardi.'} />
            <small>Ce mot est lu par la famille dans son espace. N’y écrivez rien de l’affaire.</small>
            <AvisTexte texte={message} equipe libre /></label>
          <button className="btn" disabled={envoi} onClick={valider}>{envoi ? 'Envoi…' : 'Envoyer'}</button>
        </div>)}
      </>)}
    </li>
  );
}

export default function EspaceAvocate({ retour }: { retour: () => void }) {
  const sb = createClient();
  const [liste, setListe] = useState<DemandeAvocat[] | null>(null);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('demandes_avocate');
    if (error) { setErr(messageErreur(error)); setListe([]); return; }
    setErr(''); setListe((data as DemandeAvocat[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const aRepondre = (liste ?? []).filter((d) => d.statut === 'demandee');
  const enCours = (liste ?? []).filter((d) => d.statut === 'creneau_propose' || d.statut === 'acceptee');
  const finies = (liste ?? []).filter((d) => ['close', 'annulee', 'orientee'].includes(d.statut));
  const bloc = (t: string, l: DemandeAvocat[]) => l.length ? (
    <section style={{ display: 'grid', gap: 10 }}><p className="es-lab" style={{ margin: 0 }}>{t} ({l.length})</p>
      <ul style={{ display: 'grid', gap: 12, margin: 0, padding: 0, listStyle: 'none' }}>{l.map((d) => <CarteDemande key={d.id} d={d} recharger={charger} />)}</ul></section>) : null;
  return (
    <div className="es-pile">
      <button className="lien" style={{ justifySelf: 'start' }} onClick={retour}>← Mes demandes</button>
      <div className="es-titre"><span className="es-lab" style={{ margin: 0 }}>Pôle Juridique</span><h2>Mon espace avocate</h2>
        <p>Les demandes de rendez-vous et de relecture de contrats des familles. Ni le gouvernement ni l’équipe ne les lisent : le pôle Juridique ne voit qu’un nombre.</p></div>
      <p className="av-secret" role="note">Les familles ne racontent pas leur affaire ici : elles vous en parlent directement. Pour un contrat, dites-leur comment vous le transmettre.</p>
      {err && <p className="erreur" role="alert">{err}</p>}
      {liste === null ? <p className="muted">…</p> : !liste.length ? <p className="es-vide">Aucune demande pour le moment.</p> : (<>
        {bloc('À répondre', aRepondre)}
        {bloc('En cours', enCours)}
        {bloc('Terminées', finies)}
      </>)}
    </div>
  );
}
