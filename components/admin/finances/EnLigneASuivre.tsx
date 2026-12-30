'use client';
// tresorerie (P20-10) : paiements en ligne commencés sur le site et pas confirmés (visibles même quand HelloAsso n'est pas
// encore relié), relance DANS L'ESPACE du membre (jamais d'e-mail pour l'argent), classement ; paiements arrivés en double
// (en ligne alors que la même chose avait été encaissée à la main) : rembourser ou garder en avoir.
// RPC : paiements_en_ligne_a_suivre, relancer_paiement_en_ligne, classer_paiement_en_ligne, traiter_double_paiement.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { Ico, eur, messageErreur, type R } from '../outils';

const OBJETS: Record<string, string> = { carte: 'Carte', cotisation_mensuelle: 'Cotisation', cotisation_senior: 'Cotisation senior', don: 'Don', cagnotte: 'Cagnotte' };

export default function EnLigneASuivre() {
  const sb = createClient();
  const [d, setD] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('paiements_en_ligne_a_suivre');
    if (error) { setErr(error.code === 'PGRST202' ? '' : messageErreur(error)); setD(null); return; }
    setErr(''); setD(data as R);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const agir = async (cle: string, fn: string, args: Record<string, unknown>, ok: string) => {
    setEnvoi(cle);
    const { data, error } = await sb.rpc(fn, args);
    setEnvoi('');
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(typeof data === 'string' && data.startsWith('attente:') ? 'Remboursement proposé : il attend le second accord (présidence et trésorerie).' : ok, { type: 'ok' });
    charger();
  };
  if (err) return <p className="erreur" role="alert">{err}</p>;
  if (!d) return null;
  const attente = (d.en_attente as R[]) ?? [];
  const doubles = ((d.doubles as R[]) ?? []).filter((x) => !x.traite_le);
  if (!attente.length && !doubles.length) return null;
  return (
    <section className="ad-pile" aria-label="Paiements en ligne à suivre">
      {doubles.length > 0 && (
        <div className="fin-alerte" role="alert"><Ico n="alerte" />
          <div className="ad-pile" style={{ flex: 1 }}>
            <b>Payé deux fois ({doubles.length}) : à rembourser ou à garder en avoir</b>
            <span>Un paiement en ligne a abouti alors que le même paiement avait déjà été encaissé à la main. Remboursez aussi dans l’espace HelloAsso.</span>
            {doubles.map((x) => (
              <div key={x.id} className="panneau ad-pile">
                <span><b>{x.pour}</b> · {OBJETS[x.objet] ?? x.objet} {eur(x.montant)} · en ligne {x.numero_recu} le {fmtDate(x.paye_le, { dateStyle: 'short' })} · déjà réglé : {x.double_de}</span>
                <label className="champ"><span>Ce qui est convenu avec le membre</span>
                  <input className="input" value={notes[x.id] ?? ''} maxLength={300} onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })} placeholder="Ex. : remboursé, ou gardé pour la carte de l’an prochain" /></label>
                <div className="ad-barre">
                  <button className="btn sm" disabled={envoi === x.id} onClick={() => agir(x.id, 'traiter_double_paiement', { p_id: x.id, p_issue: 'rembourse', p_note: notes[x.id] || null }, 'Remboursement enregistré (reçu A-).')}>Rembourser</button>
                  <button className="btn o sm" disabled={envoi === x.id || (notes[x.id] ?? '').trim().length < 10} onClick={() => agir(x.id, 'traiter_double_paiement', { p_id: x.id, p_issue: 'avoir', p_note: notes[x.id] }, 'Gardé en avoir : la note est au journal.')}>Garder en avoir</button>
                </div>
              </div>))}
          </div>
        </div>)}
      {attente.length > 0 && (
        <div className="panneau ad-pile">
          <h2 className="ad-h2" style={{ margin: 0 }}>Commencés sur le site, pas confirmés ({attente.length})</h2>
          <p className="small" style={{ margin: 0 }}>Le membre a ouvert le paiement sans aller au bout (ou la banque n’a pas encore confirmé). Relancez-le dans son espace, jamais par e-mail. S’il a payé autrement, classez la ligne.</p>
          <div className="fin-table-defile"><table className="table">
            <thead><tr><th>Commencé le</th><th>Pour</th><th>Objet</th><th className="num">Montant</th><th>Suivi</th><th /></tr></thead>
            <tbody>{attente.map((x) => (
              <tr key={x.id}>
                <td>{fmtDate(x.le, { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td>{x.pour}{x.numero_membre ? ` (${x.numero_membre})` : ''}{x.paye_par ? <span className="small"> · payé par {x.paye_par}</span> : null}</td>
                <td>{OBJETS[x.objet] ?? x.objet}{Number(x.echeances) > 1 ? ` · ${x.echeances} fois` : ''}</td>
                <td className="num">{eur(x.montant)}</td>
                <td>{x.regle_autrement ? <span className="pastille ok">Réglé autrement ({x.regle_autrement})</span>
                  : x.relances ? <span className="small">Relancé {x.relances} fois, le {fmtDate(x.relance_le, { dateStyle: 'short' })}</span> : x.statut === 'anomalie' ? <span className="pastille err">Anomalie</span> : '—'}</td>
                <td><div className="ad-barre">
                  {x.relancable && !x.regle_autrement && <button className="btn o sm" disabled={envoi === x.id} onClick={() => agir(x.id, 'relancer_paiement_en_ligne', { p_id: x.id }, 'Relance déposée dans son espace.')}>Relancer</button>}
                  <button className="lien" disabled={envoi === x.id} onClick={() => { const m = prompt('Pourquoi classer ce paiement ? (ex. : réglé en espèces, abandonné)') ?? ''; if (m.trim()) agir(x.id, 'classer_paiement_en_ligne', { p_id: x.id, p_motif: m.trim() }, 'Classé.'); }}>Classer</button>
                </div></td>
              </tr>))}
            </tbody></table></div>
        </div>)}
    </section>
  );
}
