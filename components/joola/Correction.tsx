'use client';
// « Proposer une correction » sur un mot du lexique : un petit formulaire discret.
// Il appelle proposer_mot_joola (p_mot, p_sens, p_usage, p_reponse, p_categorie, p_variante) : la proposition
// arrive chez le pôle Culture, comme un mot proposé (statut « propose »), et la Culture reçoit une notification.
// La fonction ne sait pas rattacher une proposition à un mot existant : le mot d'origine et la personne
// qui l'a appris sont donc écrits en tête du champ « usage » (300 caractères au plus), que la Culture lit.
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export type MotACorriger = { id: string; mot: string; sens: string | null; categorie: string; variante?: string | null };

export default function ProposerCorrection({ mot }: { mot: MotACorriger }) {
  const sb = createClient();
  const longueur = ['phrases', 'proverbes'].includes(mot.categorie) ? 200 : 80;
  const [ouvert, setOuvert] = useState(false);
  const [f, setF] = useState({ forme: mot.mot, sens: mot.sens ?? '', variante: mot.variante ?? '', appris: '' });
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  const ouvrir = () => { setF({ forme: mot.mot, sens: mot.sens ?? '', variante: mot.variante ?? '', appris: '' }); setErr(''); setOk(''); setOuvert(true); };
  const envoyer = async () => {
    const forme = f.forme.trim(), sens = f.sens.trim();
    if (!forme || !sens) return setErr('Écrivez la forme correcte et ce qu’elle veut dire.');
    if (forme === mot.mot.trim() && sens === (mot.sens ?? '').trim() && !f.variante.trim()) return setErr('Rien n’a changé : modifiez la forme, le sens ou la variante.');
    const origine = `Correction proposée pour « ${mot.mot.trim()} » (mot ${mot.id.slice(0, 8)}).`;
    const appris = f.appris.trim() ? ` Appris auprès de : ${f.appris.trim()}.` : '';
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('proposer_mot_joola', {
      p_mot: forme, p_sens: sens, p_usage: (origine + appris).slice(0, 300), p_reponse: null,
      p_categorie: mot.categorie, p_variante: f.variante.trim() || mot.variante || 'fogny',
    });
    setEnvoi(false);
    if (error) return setErr(error.message.replace(/^.*?:\s*/, '') || 'L’envoi n’a pas abouti. Réessayez.');
    setOk('Merci ! Votre correction est partie chez le pôle Culture, qui la vérifie avec les anciens.');
    setOuvert(false);
  };

  if (!ouvert) return (
    <div className="jl-corr">
      <button type="button" className="lien jl-corr-btn" onClick={ouvrir}>Proposer une correction</button>
      {ok && <p className="succes small" role="status">{ok}</p>}
    </div>);
  return (
    <div className="jl-corr jl-corr-form" role="group" aria-label={`Proposer une correction pour ${mot.mot}`}>
      <label className="champ"><span>La forme correcte en joola</span>
        <input className="input" lang="dyo" value={f.forme} maxLength={longueur} onChange={(e) => setF({ ...f, forme: e.target.value })} /></label>
      <label className="champ"><span>Ce que ça veut dire</span>
        <input className="input" value={f.sens} maxLength={300} onChange={(e) => setF({ ...f, sens: e.target.value })} /></label>
      <label className="champ"><span>Variante (facultatif)</span>
        <input className="input" value={f.variante} maxLength={40} placeholder="fogny, kasa, buluf…" onChange={(e) => setF({ ...f, variante: e.target.value })} /></label>
      <label className="champ"><span>Qui vous l’a appris ? (facultatif)</span>
        <input className="input" value={f.appris} maxLength={120} placeholder="Ma grand-mère, un ancien du village…" onChange={(e) => setF({ ...f, appris: e.target.value })} /></label>
      {err && <p className="erreur" role="alert">{err}</p>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button type="button" className="btn sm" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer à la Culture'}</button>
        <button type="button" className="lien" onClick={() => setOuvert(false)}>Annuler</button>
      </div>
    </div>);
}
