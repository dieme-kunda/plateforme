'use client';
// activites (30/12) : « Proposer d'intervenir » côté direction du pôle (Ma journée). Une carte par proposition :
// qui, quoi, pour qui, quand, bénévole ou rémunéré, l'expérience en quelques lignes. On accepte (un mot facultatif) ou on
// décline (un mot obligatoire). Acceptée : la personne devient « intervenant du pôle » (pas le drapeau général : seul le
// gouvernement le pose) et apparaît en tête de « Qui anime » des activités du pôle.
// Aucun papier ni casier n'est demandé. RPC : propositions_a_decider, decider_proposition_intervention.
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import CarteAction from '@/components/bo/commun/CarteAction';
import Feuille from '@/components/bo/commun/Feuille';
import { messageErreur } from '@/components/admin/outils';

export type Proposition = { id: string; profil_id: string; nom: string; pole_id: string; pole: string; quoi: string; public: string; quand: string;
  mode: 'benevole' | 'remunere'; experience: string | null; cree_le: string };

export function usePropositions() {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<Proposition[]>([]);
  const recharger = useCallback(() => {
    sb.rpc('propositions_a_decider').then(({ data, error }) => setL(error ? [] : ((data as Proposition[]) ?? [])), () => setL([]));
  }, [sb]);
  useEffect(() => { recharger(); }, [recharger]);
  return { propositions: l, recharger };
}

export function CartesPropositions({ propositions, depart, recharger }: { propositions: Proposition[]; depart: number; recharger: () => void }) {
  const [ouverte, setOuverte] = useState<Proposition | null>(null);
  if (!propositions.length) return null;
  return (
    <section className="bo-j-groupe" aria-labelledby="bo-j-propositions">
      <h2 id="bo-j-propositions" className="bo-j-groupe-t">Propositions d’intervenir <span className="bo-j-compte neutre">{propositions.length}</span>
        <small>un membre propose d’animer : répondez avec un mot</small></h2>
      <div className="bo-j-cartes">
        {propositions.map((x, i) => (
          <CarteAction key={x.id} type="mobiliser" motType="Proposition" numero={depart + i + 1} precision={`pôle ${x.pole}`}
            titre={`${x.nom} propose : ${x.quoi}`}
            texte={`${x.public} · ${x.quand} · ${x.mode === 'benevole' ? 'bénévole' : 'rémunéré'}`}
            action={{ mot: 'Répondre', icone: 'coche', principale: true, onClick: () => setOuverte(x) }} />))}
      </div>
      <FeuilleProposition x={ouverte} fermer={() => setOuverte(null)} apres={recharger} />
    </section>
  );
}

function FeuilleProposition({ x, fermer, apres }: { x: Proposition | null; fermer: () => void; apres: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const id = useId();
  const [mot, setMot] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setMot(''); setErr(''); }, [x?.id]);
  if (!x) return null;
  const decider = async (accepter: boolean) => {
    setErr('');
    if (!accepter && mot.trim().length < 3) { setErr('Pour décliner, écrivez un mot à la personne (une phrase suffit).'); return; }
    setEnvoi(true);
    const { error } = await sb.rpc('decider_proposition_intervention', { p_id: x.id, p_accepter: accepter, p_mot: mot.trim() || null });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    toast(accepter ? `${x.nom} est intervenant du pôle ${x.pole} : désignez-le dans « Qui anime » d’une activité du pôle.` : `Réponse envoyée à ${x.nom}.`);
    fermer(); apres();
  };
  return (
    <Feuille titre="Proposition d’intervenir" sousTitre={`${x.nom}, pôle ${x.pole}`} ouverte={!!x} fermer={fermer}
      pied={<>
        <button type="button" className="bo-btn contour" disabled={envoi} onClick={() => decider(false)}>Décliner</button>
        <button type="button" className="bo-btn" disabled={envoi} onClick={() => decider(true)}>{envoi ? 'Envoi…' : 'Accepter'}</button>
      </>}>
      <dl className="ap-prop">
        <dt>Ce qu’il propose</dt><dd>{x.quoi}</dd>
        <dt>Pour qui</dt><dd>{x.public}</dd>
        <dt>Quand</dt><dd>{x.quand}</dd>
        <dt>Comment</dt><dd>{x.mode === 'benevole' ? 'Bénévolement' : 'Contre rémunération (à voir avec la trésorerie)'}</dd>
        {x.experience && <><dt>Son expérience</dt><dd>{x.experience}</dd></>}
      </dl>
      <p className="bo-meta">La maison ne demande aucun papier. Acceptée, la personne devient intervenante du pôle (pas un accès au back-office) : vous pouvez lui confier une activité du pôle ; elle fait l’appel depuis son espace, le jour même.</p>
      <label htmlFor={id} className="bo-j-label">Un mot pour {x.nom.split(' ')[0]} (obligatoire pour décliner)</label>
      <textarea id={id} className="bo-j-champ" rows={3} maxLength={300} value={mot} onChange={(e) => setMot(e.target.value)}
        placeholder="Ex. Bienvenue ! On vous appelle pour la rentrée de janvier." />
      {err && <p className="bo-j-erreur" role="alert">{err}</p>}
    </Feuille>
  );
}
