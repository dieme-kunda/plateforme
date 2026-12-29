'use client';
/** « Être rappelé pour ma carte » (P59-5) : ouvert même sans carte valable. La trésorerie reçoit une tâche et rappelle sous 48 heures. */
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useEtatCarte } from '@/lib/carte';
import { type R } from './base';

const CRENEAUX = ['Le matin', 'L’après-midi', 'Le soir', 'Le week-end'];

export default function RappelCarte({ p, fermer, voir }: { p: R; fermer: () => void; voir?: (id: string) => void }) {
  const sb = createClient();
  const c = useEtatCarte();
  const [tel, setTel] = useState(p.telephone ?? '');
  const [creneau, setCreneau] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [fait, setFait] = useState<{ id: string; numero?: string; deja?: boolean } | null>(null);
  useEffect(() => { document.body.classList.add('dk-formulaire'); return () => document.body.classList.remove('dk-formulaire'); }, []);
  const envoyer = async () => {
    if (tel.replace(/\D/g, '').length < 9) { setErr('Indiquez le numéro où l’on vous appelle.'); return; }
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('etre_rappele_carte', { p_telephone: tel.trim(), p_creneau: creneau || null });
    setEnvoi(false);
    if (error) {
      // Base pas encore à jour : on le dit simplement (le numéro d'urgence et la trésorerie restent joignables)
      setErr((error.code === 'P0001' || error.hint === 'dk_demande_refusee') && error.message ? error.message : 'La demande n’est pas partie. Réessayez dans un instant, ou appelez la maison.');
      return;
    }
    setFait(data as { id: string; numero?: string; deja?: boolean });
  };
  if (fait) return (
    <div className="es-pile es-rappel">
      <div className="es-envoye"><h2 style={{ fontSize: 'clamp(30px,5vw,40px)' }}>C’est noté</h2>
        <p style={{ margin: 0 }}>{fait.deja ? 'Vous l’aviez déjà demandé : la trésorerie a votre demande et vous appelle' : 'La trésorerie vous appelle'} au {tel.trim()} sous 48 heures{creneau ? `, ${creneau.toLowerCase()}` : ''}, pour {c?.etat === 'expiree' ? 'renouveler' : 'activer'} votre carte avec vous.</p>
        {fait.numero && <p className="small" style={{ margin: 0 }}>Dossier {fait.numero}</p>}</div>
      <div className="es-actions">
        {voir && fait.id && <button type="button" className="btn xl" onClick={() => voir(fait.id)}>Voir ma demande</button>}
        <button type="button" className="btn o" onClick={fermer}>Fermer</button>
      </div>
    </div>
  );
  return (
    <div className="es-pile es-rappel" role="group" aria-labelledby="t-rappel-carte">
      <button className="lien" style={{ justifySelf: 'start' }} onClick={fermer}>← Retour</button>
      <div className="es-titre"><h2 id="t-rappel-carte" tabIndex={-1}>Être rappelé pour ma carte</h2>
        <p>{c?.etat === 'expiree' ? `${c.titre}. ` : ''}La trésorerie vous appelle et règle votre carte avec vous. Ouvert à tous, même sans carte.</p></div>
      <label className="champ"><span>On vous appelle au</span>
        <input className="input" type="tel" inputMode="tel" autoComplete="tel" value={tel} onChange={(e) => setTel(e.target.value)} style={{ fontSize: 24 }} /></label>
      <fieldset className="champ" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="es-lab">De préférence (facultatif)</legend>
        <div className="puces">{CRENEAUX.map((x) => (
          <button key={x} type="button" className="puce-choix" aria-pressed={creneau === x} onClick={() => setCreneau(creneau === x ? '' : x)}>{x}</button>))}</div>
      </fieldset>
      {err && <p className="erreur" role="alert">{err}</p>}
      <button className="btn xl" style={{ justifySelf: 'start' }} disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Être rappelé'}</button>
    </div>
  );
}
