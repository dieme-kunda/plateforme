'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Feuille, aujourdhui, messageErreur, nomDe, type R } from './outils';

/* Correction d'une date de naissance (carte_renouvellement) : secrétariat, trésorerie, présidence. La date est figée pour le membre
 * dès qu'elle est renseignée (le tarif senior la relit) ; la base journalise le motif et prévient le membre, sans la date. */
export const BUREAU_NAISSANCE = ['president', 'vice_president', 'tresorier', 'tresorier_adjoint', 'secretaire', 'secretaire_adjoint'];
export default function FeuilleNaissance({ ouverte, m, fermer, recharger }: { ouverte: boolean; m: R; fermer: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [date, setDate] = useState('');
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (ouverte) { setDate(m.date_naissance ? String(m.date_naissance).slice(0, 10) : ''); setMotif(''); setErr(''); } }, [ouverte, m.date_naissance]);
  const valider = async () => {
    if (!date) { setErr('Choisissez la date.'); return; }
    if (motif.trim().length < 3) { setErr('Indiquez le motif : pièce vue, demande du membre…'); return; }
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('corriger_date_naissance', { p_membre: m.id, p_date: date, p_motif: motif.trim() });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    await recharger(); fermer();
  };
  return (
    <Feuille titre={`Date de naissance de ${nomDe(m)}`} ouverte={ouverte} fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi} onClick={valider}>{envoi ? 'Enregistrement…' : 'Corriger la date'}</button></>}>
      <div className="ad-pile">
        <p style={{ margin: 0 }}>Le membre ne peut plus la changer lui-même : elle décide du tarif senior. La correction est notée au journal avec son motif, et le membre est prévenu.</p>
        <label className="champ"><span>Date de naissance</span><input className="input" type="date" value={date} max={String(Number(aujourdhui().slice(0, 4)) - 1) + aujourdhui().slice(4)} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="champ"><span>Motif</span><input className="input" value={motif} maxLength={300} placeholder="Pièce d’identité vue, demande du membre…" onChange={(e) => setMotif(e.target.value)} /></label>
      </div>
    </Feuille>
  );
}
