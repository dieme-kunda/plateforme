'use client';
// Pôle : catalogue de ressources (organismes, aides, sorties, formations), propositions à valider
// (agent de veille, membres), et recommandation à une famille qui a donné son accord.
// RPC : ressources_pole, decider_ressource, personnes_pour_ressource, recommander_ressource.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import FormRessource from '@/components/ressources/FormRessource';
import { libCible, lienSur, type Ressource } from '@/components/ressources/commun';
import LienVerifiable from './LienVerifiable';
import '@/components/ressources/ressources.css';
import { messageErreur, type R } from './outils';
import MettreEnAvant from '@/components/actualites/MettreEnAvant';

const SOURCES: Record<string, string> = { agent: 'trouvée par l’agent de veille', membre: 'proposée par un membre', pole: 'ajoutée par le pôle' };

function Recommander({ r, fini }: { r: Ressource; fini: (n: string) => void }) {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [mot, setMot] = useState('');
  const [occupe, setOccupe] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { sb.rpc('personnes_pour_ressource', { p_ressource: r.id }).then(({ data, error }) => { if (error) setErr(messageErreur(error)); setListe((data as R[]) ?? []); }); }, [sb, r.id]);
  const envoyer = async (p: R) => {
    setOccupe(p.personne_id); setErr('');
    const { error } = await sb.rpc('recommander_ressource', { p_ressource: r.id, p_personne: p.personne_id, p_message: mot });
    setOccupe('');
    if (error) return setErr(messageErreur(error));
    setListe((l) => (l ?? []).map((x) => (x.personne_id === p.personne_id ? { ...x, deja: true } : x)));
    fini(`Recommandé : ${p.referent ?? 'la famille'} le voit en tête de son espace.`);
  };
  if (!liste) return <p className="muted">Recherche des familles concernées…</p>;
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {!liste.length ? <p className="muted" style={{ margin: 0 }}>Aucune famille ayant donné son accord ne correspond pour le moment.</p> : (<>
        <label className="champ"><span>Un mot pour la famille (facultatif)</span>
          <input className="input" value={mot} maxLength={400} onChange={(e) => setMot(e.target.value)} placeholder="Ex. les inscriptions ferment bientôt, on peut vous accompagner" /></label>
        <ul className="res-personnes">
          {liste.map((p) => (
            <li key={p.personne_id}>
              <span><b>{p.nom}</b>{p.age != null ? `, ${p.age} ans` : ''}{p.referent ? ` · foyer de ${p.referent}` : ''}</span>
              {p.deja ? <span className="small">Déjà recommandé</span>
                : <button className="btn sm" disabled={!!occupe} onClick={() => envoyer(p)}>{occupe === p.personne_id ? 'Un instant…' : 'Recommander'}</button>}
            </li>))}
        </ul>
      </>)}
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

export default function RessourcesPole({ pole }: { pole: string }) {
  const sb = createClient();
  const [liste, setListe] = useState<Ressource[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState<Ressource | 'nouvelle' | null>(null);
  const [reco, setReco] = useState<string | null>(null);
  const [voirTout, setVoirTout] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('ressources_pole', { p_pole: pole });
    if (error) { setErr(messageErreur(error)); setListe([]); return; }
    setErr(''); setListe((data as Ressource[]) ?? []);
  }, [sb, pole]);
  useEffect(() => { charger(); }, [charger]);

  const decider = async (r: Ressource, statut: string) => {
    setMsg(''); setErr('');
    const { error } = await sb.rpc('decider_ressource', { p_id: r.id, p_statut: statut, p_motif: null });
    if (error) return setErr(messageErreur(error));
    setMsg(statut === 'validee' ? `« ${r.titre} » est proposée aux familles concernées.` : statut === 'refusee' ? 'Proposition écartée.' : 'Ressource retirée du catalogue.');
    await charger();
  };

  if (!liste) return null;
  const aValider = liste.filter((r) => r.statut === 'proposee');
  const catalogue = liste.filter((r) => r.statut === 'validee');
  const archives = liste.filter((r) => r.statut === 'archivee');
  const montres = voirTout ? catalogue : catalogue.slice(0, 8);

  const fiche = (r: Ressource) => {
    const lien = lienSur(r.lien);
    return (
      <li key={r.id} className="res-carte">
        <h4>{r.titre}</h4>
        <p className="res-org">{[r.organisme, r.zone].filter(Boolean).join(' · ')}{r.source ? ` · ${SOURCES[r.source] ?? ''}` : ''}{r.source === 'membre' && r.propose_par ? ` (${r.propose_par})` : ''}</p>
        {r.description && <p>{r.description}</p>}
        <p className="res-meta">
          <span>Pour : {(r.cibles ?? []).map(libCible).join(', ') || 'à préciser'}{r.age_min != null || r.age_max != null ? ` (${r.age_min ?? 0} à ${r.age_max ?? '…'} ans)` : ''}</span>
          {r.gratuit && <span className="res-gratuit">Gratuit</span>}
          {r.date_limite && <span>Avant le {fmtDate(r.date_limite, { dateStyle: 'medium' })}</span>}
          {r.statut === 'validee' && <span>{r.concernes ?? 0} personne{(r.concernes ?? 0) > 1 ? 's' : ''} concernée{(r.concernes ?? 0) > 1 ? 's' : ''}{r.recommandees ? ` · ${r.recommandees} recommandation${r.recommandees > 1 ? 's' : ''}` : ''}</span>}
        </p>
        {r.lien && <LienVerifiable lien={r.lien} compact />}
        <div className="fa-boutons fa-actions">
          {lien && <a className="btn o sm" href={lien} target="_blank" rel="noopener noreferrer">Ouvrir le lien<span className="sr"> (nouvel onglet)</span></a>}
          {r.statut === 'proposee' && <button className="btn sm" onClick={() => decider(r, 'validee')}>Valider</button>}
          {r.statut === 'proposee' && <button className="btn o sm" onClick={() => decider(r, 'refusee')}>Écarter</button>}
          {r.statut === 'validee' && <button className="btn sm" onClick={() => setReco(reco === r.id ? null : r.id)} aria-expanded={reco === r.id}>Recommander à une famille</button>}
          <button className="btn o sm" onClick={() => { setMsg(''); setForm(r); }}>Modifier</button>
          {/* Intégration L6 : mettre en avant sur l'accueil (date de fin), un choix à part de la validation */}
          {r.statut === 'validee' && <MettreEnAvant objet="ressource" id={r.id} titre={r.titre} dateLimite={r.date_limite ?? null} compact />}
          {r.statut === 'validee' && <button className="btn o sm" onClick={() => decider(r, 'archivee')}>Retirer</button>}
          {r.statut === 'archivee' && <button className="btn o sm" onClick={() => decider(r, 'validee')}>Remettre</button>}
        </div>
        {reco === r.id && <Recommander r={r} fini={setMsg} />}
      </li>
    );
  };

  return (
    <section aria-labelledby="t-pole-res" className="ad-pile">
      <div className="ad-titre"><h2 id="t-pole-res" className="ad-h2" style={{ margin: 0 }}>Ressources et opportunités {aValider.length > 0 && <span className="ad-compte">{aValider.length} à valider</span>}</h2>
        {!form && <button className="btn o sm" onClick={() => { setMsg(''); setForm('nouvelle'); }}>Ajouter une ressource</button>}</div>
      <p className="small" style={{ margin: 0 }}>Organismes, aides, sorties, formations gratuites… Chaque famille voit dans son espace ce qui correspond à son foyer. L’agent de veille en propose de nouvelles chaque semaine : vérifiez le site avant de valider.</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      {form && <FormRessource pole={pole} equipe initial={form === 'nouvelle' ? null : form} onAnnuler={() => setForm(null)} onFini={async (n) => { setForm(null); setMsg(n); await charger(); }} />}
      {aValider.length > 0 && (<>
        <h3 className="ad-h2" style={{ margin: 0 }}>À valider</h3>
        <ul className="res-grille" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{aValider.map(fiche)}</ul>
      </>)}
      <h3 className="ad-h2" style={{ margin: 0 }}>Catalogue du pôle <span className="ad-compte">{catalogue.length}</span></h3>
      {!catalogue.length ? <p className="muted">Rien encore. Ajoutez une première ressource ou validez celles de l’agent de veille.</p> : (
        <ul className="res-grille" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{montres.map(fiche)}</ul>)}
      {catalogue.length > 8 && <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setVoirTout(!voirTout)}>{voirTout ? 'Voir moins' : `Voir les ${catalogue.length}`}</button>}
      {archives.length > 0 && (
        <details><summary className="small">Retirées du catalogue ({archives.length})</summary>
          <ul className="res-grille" style={{ listStyle: 'none', padding: 0, margin: '10px 0 0' }}>{archives.map(fiche)}</ul></details>)}
    </section>
  );
}
