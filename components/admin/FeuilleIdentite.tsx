'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Feuille, messageErreur, nomDe, type R } from './outils';

/* Corriger l'identité d'un membre (décision Q2 du président, fix_proche_6c) : le secrétariat (compte actif) corrige le prénom, le nom,
 * le nom d'usage ou le sexe d'un ADULTE. La base journalise le motif (noms des champs seulement) et prévient le membre.
 * Pour un enfant, rien n'est changé : la correction est proposée à ses parents. La date de naissance a sa propre feuille. */
export const BUREAU_IDENTITE = ['secretaire', 'secretaire_adjoint'];
export default function FeuilleIdentite({ ouverte, m, fermer, recharger }: { ouverte: boolean; m: R; fermer: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [prenom, setPrenom] = useState('');
  const [nom, setNom] = useState('');
  const [nomUsage, setNomUsage] = useState('');
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  useEffect(() => {
    if (ouverte) { setPrenom(m.prenom ?? ''); setNom(m.nom ?? ''); setNomUsage(m.nom_usage ?? ''); setMotif(''); setErr(''); setOk(''); }
  }, [ouverte, m.prenom, m.nom, m.nom_usage]);
  const valider = async () => {
    const champs: Record<string, string> = {};
    if (prenom.trim() !== (m.prenom ?? '')) champs.prenom = prenom.trim();
    if (nom.trim() !== (m.nom ?? '')) champs.nom = nom.trim();
    if (nomUsage.trim() !== (m.nom_usage ?? '')) champs.nom_usage = nomUsage.trim();
    if (!Object.keys(champs).length) { setErr('Rien n’a changé.'); return; }
    if (motif.trim().length < 10) { setErr('Indiquez le motif (10 caractères au moins) : pièce vue, demande du membre…'); return; }
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('corriger_identite_membre', { p_profil: m.id, p_champs: champs, p_motif: motif.trim() });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    if (data === 'proposee') { setOk('C’est un enfant : rien n’a été changé. La correction a été proposée à ses parents.'); return; }
    await recharger(); fermer();
  };
  return (
    <Feuille titre={`Identité de ${nomDe(m)}`} ouverte={ouverte} fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p>{ok && <p className="succes" role="status">{ok}</p>}
        <button className="btn xl plein" disabled={envoi || !!ok} onClick={valider}>{envoi ? 'Enregistrement…' : 'Corriger l’identité'}</button></>}>
      <div className="ad-pile">
        <p style={{ margin: 0 }}>Pour un adulte, la correction est faite tout de suite, notée au journal avec son motif, et le membre est prévenu. Pour un enfant, elle est seulement proposée à ses parents. La date de naissance se corrige à part.</p>
        <label className="champ"><span>Prénom</span><input className="input" value={prenom} maxLength={80} onChange={(e) => setPrenom(e.target.value)} /></label>
        <label className="champ"><span>Nom</span><input className="input" value={nom} maxLength={80} onChange={(e) => setNom(e.target.value)} /></label>
        <label className="champ"><span>Nom d’usage</span><input className="input" value={nomUsage} maxLength={80} onChange={(e) => setNomUsage(e.target.value)} /></label>
        <label className="champ"><span>Motif</span><input className="input" value={motif} maxLength={300} placeholder="Pièce d’identité vue, demande du membre…" onChange={(e) => setMotif(e.target.value)} /></label>
      </div>
    </Feuille>
  );
}
