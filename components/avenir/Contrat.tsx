'use client';
// Fonds d'avenir : le contrat (prêt à 0 % + charte, ou convention d'aide + charte), tel qu'il est figé en base.
//  - le bénéficiaire le lit, écrit lui-même la somme en lettres et en chiffres (art. 1376 C. civ.), coche « lu » et signe ;
//  - la présidence le contresigne ; rien n'est versé avant (contrôle en base) ;
//  - chacun peut l'imprimer ou l'enregistrer en PDF (signatures, horodatage, empreinte SHA-256).
// RPC : avenir_contrat, signer_contrat_avenir, contresigner_contrat_avenir.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import Signature from '@/components/Signature';
import { ouvrirDocument } from '@/components/bo/engagement/outils';
import { ecrireAvenir, texteVersHtml } from './documents';

type R = Record<string, any>;
const quand = (v?: string | null) => (v ? new Date(v).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' }) : '');
const erreur = (e: any) => String(e?.message ?? e ?? 'Erreur').replace(/^.*?ERROR:\s*/, '');

export default function Contrat({ dossierId, role, fini }: { dossierId: string; role: 'beneficiaire' | 'presidence' | 'lecture'; fini?: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [c, setC] = useState<R | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [lu, setLu] = useState(false);
  const [mention, setMention] = useState('');
  const [sig, setSig] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('avenir_contrat', { p_id: dossierId });
    if (error) setErr(erreur(error)); else setC((data as R) ?? null);
  }, [sb, dossierId]);
  useEffect(() => { charger(); }, [charger]);

  if (c === undefined) return <p>…</p>;
  if (c === null) return <p className="small">Le contrat n’est pas encore prêt.</p>;
  const pret = Number(c.montant_pret) > 0;
  const imprimer = () => { const f = ouvrirDocument(); ecrireAvenir(f, 'contrat', c, `${pret ? 'Contrat de prêt' : 'Convention d’aide'} ${c.dossier ?? ''}`); };
  const signer = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('signer_contrat_avenir', { p_id: dossierId, p_empreinte: c.empreinte, p_mention: mention, p_signature: sig, p_lu: lu });
    setEnvoi(false);
    if (error) { setErr(erreur(error)); if (/a changé/.test(error.message)) charger(); return; }
    await charger(); fini?.();
  };
  const contresigner = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('contresigner_contrat_avenir', { p_id: dossierId, p_empreinte: c.empreinte, p_signature: sig });
    setEnvoi(false);
    if (error) return setErr(erreur(error));
    await charger(); fini?.();
  };

  return (
    <section className="av-contrat" aria-labelledby={`t-ct-${dossierId}`}>
      <div className="av-tete">
        <div><b id={`t-ct-${dossierId}`}>{pret ? 'Contrat de prêt sans intérêt' : 'Convention d’aide'} et charte d’engagement</b>
          <span>{c.signe_le ? `Signé le ${quand(c.signe_le)}` : 'À signer'}{c.contresigne_le ? ` · contresigné le ${quand(c.contresigne_le)}` : c.signe_le ? ' · en attente de la présidence' : ''}</span></div>
        <button type="button" className="btn o sm" onClick={imprimer}>Imprimer ou PDF</button>
      </div>
      <button type="button" className="lien" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>{ouvert ? 'Replier le texte' : 'Lire le texte complet'}</button>
      {ouvert && <div className="av-texte" tabIndex={0} dangerouslySetInnerHTML={{ __html: texteVersHtml(c.texte) }} />}

      {role === 'beneficiaire' && !c.signe_le && (
        <div className="ad-pile">
          <label className="coche"><input type="checkbox" checked={lu} onChange={(e) => setLu(e.target.checked)} /><span>J’ai lu le {pret ? 'contrat' : 'texte'} et la charte d’engagement{ouvert ? '' : ' (bouton « Lire le texte complet »)'}.</span></label>
          {pret && (
            <label className="champ"><span>Écrivez vous-même, avec vos mots, la somme en toutes lettres et en chiffres</span>
              <input className="input" value={mention} onChange={(e) => setMention(e.target.value)} maxLength={400} autoComplete="off" />
              <small>Par exemple : « {c.mention_attendue} ». La loi demande que vous l’écriviez vous-même : l’application ne la remplit pas.</small></label>)}
          <div><span className="small">Votre signature, avec le doigt ou la souris</span><Signature onChange={setSig} /></div>
          <button className="btn" disabled={envoi || !lu || !sig || (pret && mention.trim().length < 10)} onClick={signer}>{envoi ? 'Signature…' : 'Je signe'}</button>
          <p className="small" style={{ margin: 0 }}>La date, l’heure, la version du texte et son empreinte numérique sont conservées. Vous pouvez aussi demander un exemplaire papier et le signer à la main.</p>
        </div>)}
      {role === 'presidence' && c.peut_contresigner && (
        <div className="ad-pile">
          <p style={{ margin: 0 }}>{c.emprunteur} a signé le {quand(c.signe_le)}{c.mention ? `, avec la mention « ${c.mention} »` : ''}. Contresignez pour permettre le versement.</p>
          <Signature onChange={setSig} />
          <button className="btn" disabled={envoi || !sig} onClick={contresigner}>{envoi ? 'Contresignature…' : 'Contresigner pour la maison'}</button>
        </div>)}
      {err && <p className="erreur" role="alert">{err}</p>}
      <p className="small" style={{ margin: 0 }}>Empreinte du texte : <code style={{ wordBreak: 'break-all' }}>{c.empreinte}</code></p>
    </section>
  );
}
