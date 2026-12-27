'use client';
/** Suivi d'une demande à l'avocate (famille) et liste compacte pour « Mes demandes ». */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { confirmer } from '@/components/Confirmer';
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { type Avocate, CONTACTS, type DemandeAvocat, GARDE_FOUS, JOURS, libListe, MOMENTS, NE_PAS_RACONTER, nomCourt, ouverte, STATUTS_AVOCAT } from './commun';
import { NumeroAvocat } from './DemandeAvocate';
import './avocate.css';

export function LigneAvocat({ d, ouvrir }: { d: DemandeAvocat; ouvrir: () => void }) {
  const s = STATUTS_AVOCAT[d.statut] ?? { l: d.statut, ton: '' };
  return (
    <button type="button" className="av-ligne" onClick={ouvrir}>
      <b>{d.type === 'contrat' ? 'Contrat à relire' : 'Rendez-vous avec l’avocate'}</b>
      <span>{d.numero ? `${d.numero} · ` : ''}{d.libelle} · le {fmtDate(d.cree_le, { day: 'numeric', month: 'long' })}</span>
      <span className={`pastille ${s.ton}`} style={{ justifySelf: 'start' }}>{s.l}</span>
    </button>
  );
}

export default function SuiviAvocate({ d, a, retour, actualiser, confirmer: confirmerProposition }: {
  d: DemandeAvocat; a: Avocate; retour: () => void; actualiser: () => void; confirmer: () => void;
}) {
  const sb = createClient();
  const [envoi, setEnvoi] = useState(false);
  const s = STATUTS_AVOCAT[d.statut] ?? { l: d.statut, ton: '', d: '' };
  const agir = async (action: 'annuler' | 'creneau_ok' | 'autre_creneau') => {
    if (action === 'annuler' && !(await confirmer({ question: d.statut === 'proposee' ? 'Refuser cette proposition de rendez-vous ?' : 'Annuler votre demande à l’avocate ?', oui: d.statut === 'proposee' ? 'Refuser' : 'Annuler la demande', non: 'Garder' }))) return;
    setEnvoi(true);
    const { error } = await sb.rpc('famille_avocate', { p_id: d.id, p_action: action });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(action === 'creneau_ok' ? 'C’est confirmé. L’avocate est prévenue.' : action === 'autre_creneau' ? 'L’avocate vous proposera un autre créneau.' : 'C’est noté.');
    actualiser();
  };
  return (
    <div className="es-pile">
      <button className="lien" style={{ justifySelf: 'start' }} onClick={retour}>← Mes demandes</button>
      <div className="es-titre">
        <span className="es-lab" style={{ margin: 0 }}>Prestation de l’avocate</span>
        <h2>{d.type === 'contrat' ? 'Contrat à relire' : `Rendez-vous avec ${nomCourt(a)}`}</h2>
        <p style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}><NumeroAvocat numero={d.numero} /><span className={`pastille ${s.ton}`}>{s.l}</span></p>
      </div>
      <p style={{ margin: 0 }}>{s.d}</p>

      {d.statut === 'creneau_propose' && d.creneau && (
        <div className="panneau" style={{ display: 'grid', gap: 12 }}>
          <p className="es-lab" style={{ margin: 0 }}>Le créneau proposé</p>
          <p style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{fmtDate(d.creneau, { weekday: 'long', day: 'numeric', month: 'long' })} à {fmtHeure(d.creneau)}</p>
          <div className="es-actions"><button className="btn" disabled={envoi} onClick={() => agir('creneau_ok')}>Ce créneau me va</button>
            <button className="btn o" disabled={envoi} onClick={() => agir('autre_creneau')}>Demander un autre créneau</button></div>
        </div>)}
      {d.statut === 'acceptee' && d.creneau && <p className="es-confirme" style={{ margin: 0 }}><b>Rendez-vous le {fmtDate(d.creneau, { weekday: 'long', day: 'numeric', month: 'long' })} à {fmtHeure(d.creneau)}</b></p>}
      {d.message_avocate && <div className="panneau"><p className="es-lab">Le mot de l’avocate</p><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.message_avocate}</p></div>}
      {d.type === 'contrat' && ouverte(d.statut) && <p className="es-conf" style={{ margin: 0 }}>Ne déposez pas votre contrat dans l’application. {a.affiche && a.transmission_contrats ? a.transmission_contrats : 'L’avocate vous dira comment le lui transmettre.'}</p>}

      {d.statut === 'proposee' ? (
        <div className="panneau" style={{ display: 'grid', gap: 12 }}>
          <p style={{ margin: 0 }}>Le pôle Juridique vous propose ce rendez-vous{d.libelle && d.libelle !== 'Rendez-vous' ? ` (${d.libelle.toLowerCase()})` : ''}. Il vous reste à dire quand vous êtes disponible et comment vous joindre.</p>
          <div className="es-actions"><button className="btn" onClick={confirmerProposition}>Confirmer mes disponibilités</button>
            <button className="btn o" disabled={envoi} onClick={() => agir('annuler')}>Non merci</button></div>
        </div>
      ) : (
        <div className="es-recap">
          <div><span>Demande</span>{d.libelle}</div>
          {(!!d.jours?.length || !!d.moments?.length) && <div><span>Mes disponibilités</span>{[libListe(JOURS, d.jours), libListe(MOMENTS, d.moments).toLowerCase()].filter(Boolean).join(' · ')}</div>}
          {d.contact_mode && <div><span>Pour me joindre</span>{libListe(CONTACTS, [d.contact_mode])}{d.contact ? ` : ${d.contact}` : ''}</div>}
        </div>)}

      <p className="av-secret" role="note">{NE_PAS_RACONTER}</p>
      <details className="panneau"><summary><b>À savoir</b></summary><ul className="av-garde" style={{ marginTop: 10 }}>{GARDE_FOUS.map((g) => <li key={g}>{g}</li>)}</ul></details>
      {ouverte(d.statut) && d.statut !== 'proposee' && <button type="button" className="lien" style={{ justifySelf: 'start' }} disabled={envoi} onClick={() => agir('annuler')}>Annuler cette demande</button>}
    </div>
  );
}
