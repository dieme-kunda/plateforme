'use client';
// activites (P38-1, P39-1) : qui anime cette activité. L'organisation désigne un ou plusieurs intervenants (majeurs) ;
// chacun ne reçoit que la feuille de SES séances, le jour même (liste, contact du parent, personne autorisée à reprendre l'enfant),
// et écrit le bilan du mois de chaque enfant. Il ne rejoint pas le pôle. RPC : intervenants_evenement, definir_intervenants, repertoire.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { messageErreur, type R } from './outils';

type Qui = { profil_id: string; nom: string };

export default function IntervenantsActivite({ e, gere }: { e: R; gere: boolean }) {
  const sb = createClient();
  const [l, setL] = useState<Qui[] | null>(null);
  const [q, setQ] = useState('');
  const [trouves, setTrouves] = useState<R[]>([]);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('intervenants_evenement', { p_ev: e.id });
    if (error) { setL([]); return; }
    setL((data as Qui[]) ?? []);
  }, [sb, e.id]);
  useEffect(() => { charger(); }, [charger]);
  // 30/12 : les intervenants acceptés par le pôle (« Proposer d'intervenir ») sont proposés en premier
  const [proposes, setProposes] = useState<{ profil_id: string; nom: string; quoi: string; quand: string }[]>([]);
  useEffect(() => {
    if (!gere) return;
    sb.rpc('intervenants_proposes', { p_ev: e.id }).then(({ data, error }) => setProposes(error ? [] : ((data as typeof proposes) ?? [])), () => {});
  }, [sb, e.id, gere]);
  useEffect(() => {
    if (q.trim().length < 2) { setTrouves([]); return; }
    const t = setTimeout(async () => {
      const { data } = await sb.rpc('repertoire', { p_recherche: q.trim(), p_ville: null, p_departement: null, p_village_id: null, p_competence: null, p_langue: null, p_limite: 8, p_decalage: 0 });
      setTrouves(((data as R[]) ?? []).filter((m) => !(l ?? []).some((x) => x.profil_id === m.id)));
    }, 300);
    return () => clearTimeout(t);
  }, [q, sb, l]);
  const enregistrer = async (ids: string[], texte: string) => {
    setErr(''); setOk('');
    const { error } = await sb.rpc('definir_intervenants', { p_ev: e.id, p_profils: ids });
    if (error) { setErr(messageErreur(error)); return; }
    setQ(''); setTrouves([]); setOk(texte); await charger();
  };
  if (l === null) return null;
  if (!gere && !l.length) return null;
  return (
    <section className="ad-pile" aria-labelledby="t-interv">
      <h2 id="t-interv" className="ad-h2">Qui anime</h2>
      <p className="small muted" style={{ margin: 0 }}>L’intervenant fait l’appel depuis son espace (Espace bénévole, Mes missions), le jour de chaque séance : il voit alors la liste, le téléphone des parents et qui peut reprendre l’enfant, et rien d’autre. Il écrit aussi le bilan du mois de chaque enfant.</p>
      {l.length ? (
        <ul className="ad-liste">{l.map((x) => (
          <li key={x.profil_id} className="ad-item"><div className="ad-item-txt"><b>{x.nom}</b></div>
            {gere && <div className="ad-item-actions"><button className="btn o sm" onClick={() => enregistrer(l.filter((y) => y.profil_id !== x.profil_id).map((y) => y.profil_id), `${x.nom} n’anime plus cette activité.`)}>Retirer</button></div>}
          </li>))}
        </ul>) : <p className="muted" style={{ margin: 0 }}>Personne n’est désigné : seule l’équipe du pôle peut faire l’appel.</p>}
      {gere && proposes.filter((x) => !l.some((y) => y.profil_id === x.profil_id)).length > 0 && (
        <ul className="ad-liste" aria-label="Intervenants du pôle">{proposes.filter((x) => !l.some((y) => y.profil_id === x.profil_id)).map((x) => (
          <li key={x.profil_id} className="ad-item"><div className="ad-item-txt"><b>{x.nom}</b><span>Intervenant du pôle : {x.quoi} · {x.quand}</span></div>
            <div className="ad-item-actions"><button className="btn sm" onClick={() => enregistrer([...l.map((y) => y.profil_id), x.profil_id], `${x.nom} anime cette activité : il est prévenu.`)}>Désigner</button></div>
          </li>))}
        </ul>)}
      {gere && (
        <label className="champ" style={{ maxWidth: 420 }}><span>Ajouter un intervenant</span>
          <input className="input" value={q} onChange={(x) => setQ(x.target.value)} placeholder="Prénom ou nom" autoComplete="off" />
        </label>)}
      {gere && trouves.length > 0 && (
        <ul className="ad-liste">{trouves.map((m) => (
          <li key={m.id} className="ad-item"><div className="ad-item-txt"><b>{`${m.prenom ?? ''} ${m.nom ?? ''}`.trim()}</b><span>{[m.ville, m.metier].filter(Boolean).join(' · ')}</span></div>
            <div className="ad-item-actions"><button className="btn sm" onClick={() => enregistrer([...l.map((y) => y.profil_id), m.id], `${m.prenom ?? 'La personne'} anime cette activité : elle est prévenue.`)}>Désigner</button></div>
          </li>))}
        </ul>)}
      {err && <p className="erreur" role="alert">{err}</p>}
      {ok && <p className="succes" role="status">{ok}</p>}
    </section>
  );
}
