'use client';
// Lot M (messagerie_defauts, 29/12) : messages signalés par les membres. Qui voit cet écran : la présidence, le secrétariat
// et la direction du pôle Communication (la base tranche : signalements_a_traiter, traiter_signalement). On voit le message
// signalé seul (copie figée), où il a été écrit, par qui, et pourquoi on le signale ; jamais la conversation, jamais le nom
// de la personne qui signale. Garder (un message masqué revient) ou retirer (motif envoyé à l'auteur). Chacun est prévenu.
// Lien des notifications : #signalements.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Chargement, Puces, Vide, messageErreur, type R } from './outils';

const MOTIF: Record<string, string> = {
  blessant: 'Blessant ou insultant', faux: 'Faux ou trompeur', prive: 'Dévoile la vie privée de quelqu’un',
  mineur: 'Un enfant est concerné', harcelement: 'Harcèlement ou messages insistants', arnaque: 'Arnaque ou vente', division: 'Propos qui divisent la famille', autre: 'Autre raison',
};
const absente = (e: any) => e && (e.code === 'PGRST202' || e.code === '42883');

/** Nombre de messages signalés qui attendent (pastille) ; 0 hors du cercle ou sans la base à jour. */
export function useSignalementsEnAttente(actif = true) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!actif) return;
    createClient().rpc('signalements_en_attente').then(({ data, error }) => setN(error ? 0 : Number(data ?? 0) || 0));
  }, [actif]);
  return n;
}

/** Vague 6 (messagerie_v6) : la pièce jointe d'un message signalé (photo, vocal, vidéo, document), même retirée par son auteur,
 *  gardée 30 jours pour le seul cercle de modération (moderation_piece + lien signé de 5 minutes). Jamais la conversation. */
function PieceSignalee({ id }: { id: string }) {
  const [p, setP] = useState<{ url: string; genre: string } | null | undefined>(undefined);
  const ouvrir = async () => {
    const sb = createClient();
    const { data, error } = await sb.rpc('moderation_piece', { p_message: id });
    const d = data as { bucket: string; chemin: string; genre: string } | null;
    if (error || !d) { setP(null); return; }
    const { data: u } = await sb.storage.from(d.bucket).createSignedUrl(d.chemin, 300);
    setP(u?.signedUrl ? { url: u.signedUrl, genre: d.genre } : null);
  };
  if (p === undefined) return <button type="button" className="btn o sm" onClick={ouvrir}>Voir le fichier joint</button>;
  if (p === null) return <span>Aucun fichier joint, ou il a déjà été effacé (30 jours).</span>;
  return p.genre === 'photo' ? <img src={p.url} alt="Photo du message signalé" style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 12 }} />
    : p.genre === 'vocal' ? <audio controls src={p.url} />
    : p.genre === 'video' ? <video controls src={p.url} style={{ maxWidth: '100%', maxHeight: 360 }} />
    : <a href={p.url} target="_blank" rel="noopener noreferrer">Ouvrir le document</a>;
}

function CarteSignalement({ s, apres }: { s: R; apres: () => void }) {
  const sb = createClient();
  const [retrait, setRetrait] = useState(false);
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const decider = async (decision: 'garder' | 'retirer') => {
    if (decision === 'retirer' && motif.trim().length < 5) { toast('Écrivez le motif du retrait : l’auteur le recevra.', { type: 'err' }); return; }
    if (decision === 'garder' && !(await confirmer({ question: 'Garder ce message ?', detail: s.masque ? 'Il revient tel quel dans la conversation. Les personnes qui l’ont signalé sont prévenues.' : 'Il reste en ligne. Les personnes qui l’ont signalé sont prévenues.', oui: 'Garder' }))) return;
    setEnvoi(true);
    const { error } = await sb.rpc('traiter_signalement', { p_id: s.contenu_id, p_decision: decision, p_motif: decision === 'retirer' ? motif.trim() : null });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err', duree: 7000 }); return; }
    toast(decision === 'retirer' ? 'Message retiré. L’auteur a reçu le motif, et les personnes qui l’ont signalé sont prévenues.' : 'Message gardé. Les personnes qui l’ont signalé sont prévenues.', { type: 'ok', duree: 7000 });
    apres();
  };
  const traite = s.statut === 'garde' || s.statut === 'retire';
  const bloque = !traite && s.je_signale;
  return (
    <li className={`ad-item ad-signalement${s.prioritaire ? ' prioritaire' : ''}`}>
      <div className="ad-item-txt">
        <b>{s.prioritaire ? 'En priorité : un enfant est concerné' : (s.motifs as string[]).map((m) => MOTIF[m] ?? m).join(', ')}</b>
        <span>{[`Écrit par ${s.auteur}`, s.lieu, `${s.nb} signalement${s.nb > 1 ? 's' : ''}`, `depuis le ${fmtDate(s.premier, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`].filter(Boolean).join(' · ')}</span>
        <blockquote className="ad-motif ad-extrait" aria-label="Le message signalé">{s.extrait || '(message sans texte : fichier joint)'}</blockquote>
        {/^(Message vocal|Photo|Vidéo|Document)/.test(String(s.extrait ?? '')) && <PieceSignalee id={s.contenu_id} />}
        {s.retire_par_auteur && <span>L’auteur a déjà retiré ce message : il n’est plus visible dans la conversation.</span>}
        {s.masque && <span>Masqué en attendant votre décision (3 personnes l’ont signalé).</span>}
        {(s.precisions as string[] | null)?.length ? <span>Ce qu’en disent les personnes qui signalent : {(s.precisions as string[]).map((p) => `« ${p} »`).join(' ')}</span> : null}
        {traite && <span><b>{s.statut === 'retire' ? 'Retiré' : 'Gardé'}</b> le {fmtDate(s.decision_le, { day: 'numeric', month: 'long' })} par {s.decision_par}{s.decision_motif ? ` : « ${s.decision_motif} »` : ''}</span>}
        {bloque && <span>Vous avez signalé ce message : une autre personne du bureau décide.</span>}
      </div>
      {!traite && !bloque && (
        <div className="ad-item-actions ad-sig-actions">
          {retrait ? (
            <>
              <label className="ad-sig-motif">Motif du retrait (l’auteur le recevra)
                <textarea className="input" rows={2} maxLength={300} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : propos blessants envers un membre de la famille" /></label>
              <button className="btn sm" disabled={envoi} onClick={() => decider('retirer')}>Retirer le message</button>
              <button className="btn sm o" disabled={envoi} onClick={() => setRetrait(false)}>Revenir</button>
            </>
          ) : (
            <>
              <button className="btn sm o" disabled={envoi} onClick={() => decider('garder')}>Garder</button>
              <button className="btn sm" disabled={envoi} onClick={() => setRetrait(true)}>Retirer…</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

export default function Signalements() {
  const sb = createClient();
  const [statut, setStatut] = useState<'nouveau' | 'traite'>('nouveau');
  const [liste, setListe] = useState<R[] | null>(null);
  const [indispo, setIndispo] = useState(false);
  const [refus, setRefus] = useState('');
  const charger = useCallback(async () => {
    setListe(null);
    const { data, error } = await sb.rpc('signalements_a_traiter', { p_statut: statut });
    if (absente(error)) { setIndispo(true); setListe([]); return; }
    if (error) { setRefus(messageErreur(error)); setListe([]); return; }
    setListe((data as R[]) ?? []);
  }, [sb, statut]);
  useEffect(() => { charger(); }, [charger]);
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Activités et annonces</p><h1>Messages signalés</h1></div></header>
      <p className="small">Un membre a signalé un message. Vous voyez ce message seul, jamais la conversation, et jamais le nom de la personne qui l’a signalé. Décidez de le garder ou de le retirer : chacun est prévenu, et tout est noté au journal.</p>
      <Puces label="Signalements" valeur={statut} changer={setStatut} options={[['nouveau', 'À traiter'], ['traite', 'Décisions des 30 derniers jours']]} />
      {indispo ? <Vide titre="Cet écran arrive avec la prochaine mise à jour de la base." />
        : refus ? <Vide titre={refus} />
        : liste === null ? <Chargement />
        : !liste.length ? <Vide titre={statut === 'nouveau' ? 'Aucun message signalé à traiter.' : 'Aucune décision ces 30 derniers jours.'} texte="Les nouveaux signalements arrivent ici et dans vos notifications." />
        : <ul className="ad-liste">{liste.map((s) => <CarteSignalement key={s.contenu_id} s={s} apres={charger} />)}</ul>}
    </div>
  );
}
