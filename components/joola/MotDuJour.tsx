'use client';
// Le mot du jour en joola (diola fogny) : un mot publié par le pôle Culture, qui change chaque jour.
// Les membres peuvent proposer un mot : il part chez la Culture, qui vérifie avant toute publication.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import './joola.css';
import ProposerCorrection from './Correction';

type Mot = { id: string; mot: string; sens: string | null; usage: string | null; reponse: string | null; categorie: string; variante: string | null };
const CATS: [string, string][] = [
  ['salutations', 'Salutation'], ['politesse', 'Politesse'], ['famille', 'Famille'],
  ['fetes', 'Fêtes et cérémonies'], ['vie_quotidienne', 'Vie de tous les jours'], ['phrases', 'Phrase utile'], ['proverbes', 'Proverbe'],
];
const STATUT: Record<string, string> = { propose: 'Chez la Culture', a_verifier: 'Chez la Culture', valide: 'Retenu', refuse: 'Pas retenu' };

/** Le même mot pour tout le monde dans la journée (heure de Paris). */
function indexDuJour(n: number) {
  const j = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const jour = Math.floor(Date.parse(j) / 864e5);
  return ((jour * 7919) % n + n) % n;
}

export default function MotDuJour({ connecte, public: surSite }: { connecte?: boolean; public?: boolean }) {
  const sb = createClient();
  const [mot, setMot] = useState<Mot | null>(null);
  const [total, setTotal] = useState(0);
  const [charge, setCharge] = useState(false);
  const [ouvert, setOuvert] = useState(false);

  useEffect(() => {
    // Un seul mot téléchargé : on compte d'abord, puis on prend celui du jour
    (async () => {
      const { count } = await sb.from('mots_joola').select('id', { count: 'exact', head: true }).eq('publie', true);
      const n = count ?? 0;
      if (!n) { setTotal(0); setMot(null); setCharge(true); return; }
      const i = indexDuJour(n);
      const { data } = await sb.from('mots_joola').select('id,mot,sens,usage,reponse,categorie,variante').eq('publie', true).order('id').range(i, i);
      setTotal(n); setMot(((data ?? []) as Mot[])[0] ?? null); setCharge(true);
    })();
  }, [sb]);

  if (!charge) return null;
  if (!mot && surSite) return null;
  return (
    <section className="mdj" aria-label="Le mot du jour en joola">
      <div className="mdj-carte">
        <p className="mdj-lab">Le mot du jour · joola fogny</p>
        {mot ? (<>
          <p className="mdj-mot" lang="dyo">{mot.mot}</p>
          {mot.sens && <p className="mdj-sens">{mot.sens}</p>}
          {mot.usage && <p className="mdj-usage">{mot.usage}</p>}
          {mot.reponse && <p className="mdj-rep">On répond : <b lang="dyo">{mot.reponse}</b></p>}
          <p className="mdj-pied">{CATS.find(([c]) => c === mot.categorie)?.[1]}{total > 1 ? ` · ${total} mots dans le lexique de la maison` : ''}</p>
        </>) : (<>
          <p className="mdj-mot mdj-attente">Bientôt ici</p>
          <p className="mdj-usage">Chaque jour, un mot joola de la maison : une salutation, un mot de la famille, un proverbe. Le pôle Culture vérifie chaque mot avec les anciens avant de le publier.</p>
        </>)}
      </div>
      {connecte && mot && <ProposerCorrection key={mot.id} mot={mot} />}
      {connecte && (
        <div className="mdj-proposer">
          <p><b>Vous connaissez des mots que l’on disait chez vous ?</b> Proposez-les : la Culture les vérifie, puis ils rejoignent le lexique de toute la famille.</p>
          {!ouvert ? <button className="btn o sm" onClick={() => setOuvert(true)}>Proposer un mot</button> : <Proposer fermer={() => setOuvert(false)} />}
        </div>)}
    </section>
  );
}

function Proposer({ fermer }: { fermer: () => void }) {
  const sb = createClient();
  const vide = { mot: '', sens: '', usage: '', reponse: '', categorie: 'salutations' };
  const [f, setF] = useState(vide);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [miens, setMiens] = useState<any[]>([]);
  const charger = () => sb.rpc('mes_mots_proposes').then(({ data }) => setMiens((data ?? []) as any[]));
  useEffect(() => { charger(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const envoyer = async () => {
    if (!f.mot.trim() || !f.sens.trim()) return setErr('Écrivez le mot en joola et ce qu’il veut dire.');
    setEnvoi(true); setErr(''); setOk('');
    const { error } = await sb.rpc('proposer_mot_joola', { p_mot: f.mot, p_sens: f.sens, p_usage: f.usage || null, p_reponse: f.reponse || null, p_categorie: f.categorie, p_variante: 'fogny' });
    setEnvoi(false);
    if (error) return setErr(error.message.replace(/^.*?:\s*/, '') || 'L’envoi n’a pas abouti. Réessayez.');
    setOk(`Merci ! « ${f.mot.trim()} » est parti chez le pôle Culture.`); setF(vide); charger();
  };
  return (
    <div className="mdj-form">
      <div className="grille2">
        <label className="champ"><span>{f.categorie === 'phrases' ? 'La phrase en joola' : 'Le mot en joola'}</span><input className="input" lang="dyo" value={f.mot} maxLength={['phrases', 'proverbes'].includes(f.categorie) ? 200 : 80} onChange={(e) => setF({ ...f, mot: e.target.value })} /></label>
        <label className="champ"><span>Ce qu’il veut dire</span><input className="input" value={f.sens} maxLength={200} onChange={(e) => setF({ ...f, sens: e.target.value })} /></label>
      </div>
      <label className="champ"><span>Quand le dit-on ? (facultatif)</span><input className="input" value={f.usage} maxLength={300} onChange={(e) => setF({ ...f, usage: e.target.value })} placeholder="Le matin, quand on arrive chez quelqu’un…" /></label>
      <label className="champ"><span>Ce que l’on répond (facultatif)</span><input className="input" lang="dyo" value={f.reponse} maxLength={80} onChange={(e) => setF({ ...f, reponse: e.target.value })} /></label>
      <div className="puces" role="radiogroup" aria-label="Genre de mot">
        {CATS.map(([c, l]) => <button key={c} type="button" role="radio" className="puce-choix" aria-checked={f.categorie === c} aria-pressed={f.categorie === c} onClick={() => setF({ ...f, categorie: c })}>{l}</button>)}
      </div>
      {err && <p className="erreur" role="alert">{err}</p>}
      {ok && <p className="succes" role="status">{ok}</p>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer à la Culture'}</button>
        <button className="lien" onClick={fermer}>Fermer</button>
      </div>
      {miens.length > 0 && (
        <div><p className="small" style={{ margin: '8px 0 4px' }}><b>Mes mots proposés</b></p>
          <ul className="mdj-miens">{miens.map((m) => (
            <li key={m.id}><span lang="dyo">{m.mot}</span> · {m.sens} <span className={`pastille ${m.publie ? 'ok' : m.statut === 'refuse' ? 'err' : 'att'}`}>{m.publie ? 'Publié' : STATUT[m.statut] ?? 'Chez la Culture'}</span>
              {m.note_culture && <small>La Culture : {m.note_culture}</small>}</li>))}</ul></div>)}
    </div>
  );
}
