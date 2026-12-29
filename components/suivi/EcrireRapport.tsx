'use client';
/* Rapport de visite, courses ou démarche, écrit par l'intervenant ou l'accompagnant.
   Il part aussitôt dans l'espace des référents de la personne (« Suivi de mes proches »). */
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import { fmtDate } from '@/lib/donnees';
import { ETATS_RAPPORT, TYPES_RAPPORT } from './SuiviProches';

type R = Record<string, any>;
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function EcrireRapport({ personneDepart, demande, fini }: { personneDepart?: string; demande?: string; fini?: () => void }) {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [q, setQ] = useState('');
  const [cible, setCible] = useState<R | null>(null);
  const [f, setF] = useState({ type: 'visite', etat: '', fait: '', pas_fait: '', prochaine: '', texte: '' });
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => {
    sb.rpc('personnes_suivies').then(({ data, error }) => {
      if (error) { setErr(String(error.message).replace(/^.*?:\s*/, '')); setListe([]); return; }
      const l = (data as R[]) ?? []; setListe(l);
      if (personneDepart) setCible(l.find((x) => x.personne_id === personneDepart) ?? null);
    });
  }, [sb, personneDepart]);
  const vus = useMemo(() => (liste ?? []).filter((x) => !q.trim() || norm(`${x.prenom} ${x.nom ?? ''} ${x.referents ?? ''}`).includes(norm(q.trim()))).slice(0, 12), [liste, q]);
  const envoyer = async () => {
    if (!cible) return;
    setEnvoi(true); setErr(''); setOk('');
    const { error } = await sb.rpc('ecrire_rapport', { p_personne: cible.personne_id, p_type: f.type, p_etat: f.etat || null, p_fait: f.fait, p_pas_fait: f.pas_fait,
      p_prochaine: f.prochaine || null, p_texte: f.texte, p_demande: demande ?? null });
    setEnvoi(false);
    if (error) return setErr(String(error.message).replace(/^.*?:\s*/, ''));
    setOk(`Rapport envoyé${cible.referents ? ` à ${cible.referents}` : ''}.`);
    setF({ type: 'visite', etat: '', fait: '', pas_fait: '', prochaine: '', texte: '' });
    fini?.();
  };
  const nomCible = (x: R) => [x.prenom ? x.prenom.charAt(0).toUpperCase() + x.prenom.slice(1) : '', x.nom ?? ''].join(' ').trim();

  return (
    <div className="es-pile" style={{ gap: 14 }}>
      {!cible ? (
        <>
          <label className="champ"><span>Pour qui ?</span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom de la personne ou de son référent" autoComplete="off" /></label>
          {liste === null ? <p className="muted">…</p> : !liste.length ? <p className="muted" style={{ margin: 0 }}>Aucune personne suivie pour l’instant. Un membre doit d’abord devenir référent de son parent, ou faire une demande pour lui.</p> : (
            <ul className="ad-resultats" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {vus.map((x) => (
                <li key={x.personne_id}><button type="button" className="tuile" style={{ width: '100%', textAlign: 'left' }} onClick={() => setCible(x)}>
                  <b>{nomCible(x)}</b><span>{x.referents ? `Référent : ${x.referents}` : 'Pas encore de référent'}{x.demandes_ouvertes ? ` · ${x.demandes_ouvertes} demande${x.demandes_ouvertes > 1 ? 's' : ''} en cours` : ''}{x.dernier_rapport ? ` · dernier rapport le ${fmtDate(x.dernier_rapport, { day: 'numeric', month: 'short' })}` : ''}</span></button></li>))}
            </ul>
          )}
        </>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <p style={{ margin: 0 }}>Rapport pour <b>{nomCible(cible)}</b>{cible.referents ? <> · envoyé à {cible.referents}</> : ''}</p>
            {!personneDepart && <button className="lien" onClick={() => setCible(null)}>Changer</button>}
          </div>
          <div className="champ"><span>Ce qui a eu lieu</span>
            <div className="puces">{TYPES_RAPPORT.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={f.type === k} onClick={() => setF({ ...f, type: k })}>{l}</button>)}</div></div>
          <div className="champ"><span>Comment va la personne ?</span>
            <div className="puces">{ETATS_RAPPORT.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={f.etat === k} onClick={() => setF({ ...f, etat: f.etat === k ? '' : k })}>{l}</button>)}</div></div>
          <label className="champ"><span>Ce qui a été fait</span><textarea className="input" value={f.fait} onChange={(e) => setF({ ...f, fait: e.target.value })} placeholder="Courses faites, papiers de la CAF remplis, une heure de discussion…" />
            <AvisTexte texte={f.fait} equipe libre /></label>
          <label className="champ"><span>Ce qui n’a pas pu être fait (facultatif)</span><textarea className="input" value={f.pas_fait} onChange={(e) => setF({ ...f, pas_fait: e.target.value })} placeholder="Pharmacie fermée, rendez-vous à reprendre…" />
            <AvisTexte texte={f.pas_fait} equipe libre /></label>
          <label className="champ"><span>Un mot pour la famille (facultatif)</span><textarea className="input" value={f.texte} onChange={(e) => setF({ ...f, texte: e.target.value })} placeholder="Elle était contente de la visite, elle demande des nouvelles des petits…" />
            <small>Restez factuel et bienveillant : la famille lit ce rapport. Pas de détail médical.</small>
            <AvisTexte texte={f.texte} equipe libre /></label>
          <label className="champ"><span>Prochaine visite prévue (facultatif)</span><input className="input" type="date" value={f.prochaine} onChange={(e) => setF({ ...f, prochaine: e.target.value })} /></label>
          <button className="btn xl" style={{ justifySelf: 'start' }} disabled={envoi || (!f.fait.trim() && !f.texte.trim())} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer le rapport'}</button>
        </>
      )}
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}
