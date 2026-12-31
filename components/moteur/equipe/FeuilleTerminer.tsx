'use client';
// Terminer une aide : le choix (Réglée, Confiée ailleurs, Plus besoin, Pas abouti) et la phrase, qui EST le message de fin.
// Réglée et Confiée : 100 %. La famille reçoit ensuite « Ça vous a aidé ? ».
import { useState } from 'react';
import { cloturerAide, phraseErreur } from '@/lib/moteur/api';
import { remplir } from '@/lib/moteur/composer';
import type { Aide, FicheEquipe, Issue } from '@/lib/moteur/types';
import type { CtxMoteur } from './FicheMoteur';

const ISSUES: [Exclude<Issue, 'suite'>, string][] = [['reglee', 'Réglée'], ['confiee', 'Confiée ailleurs'], ['plus_besoin', 'Plus besoin'], ['pas_abouti', 'Pas abouti']];

export default function FeuilleTerminer({ ctx, aide, fiche }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe }) {
  const [issue, setIssue] = useState<Exclude<Issue, 'suite'> | null>(null);
  const [phrase, setPhrase] = useState('');
  const gabarit = fiche.cloture?.message ?? '';
  const aPhrase = /\{phrase\}/.test(gabarit);
  const [message, setMessage] = useState<string | null>(null);
  const [champs, setChamps] = useState<Record<string, string>>({});
  const r = remplir(gabarit, { ...ctx.valeurs(aide), ...champs, phrase });
  const aCompleter = remplir(gabarit, { ...ctx.valeurs(aide), phrase: 'x' }).manquants;
  const texte = message ?? r.texte;
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const terminer = async () => {
    setErr('');
    if (!issue) { setErr('Choisissez comment l’aide se termine.'); return; }
    if (aPhrase && !phrase.trim() && message == null) { setErr('Écrivez la phrase de fin, en quelques mots.'); return; }
    if (!texte.trim()) { setErr('Le message de fin est vide.'); return; }
    if (message == null && r.manquants.filter((m) => m !== 'phrase').length) { setErr(`Il reste à compléter : ${r.manquants.map((m) => m.replace(/^\?/, '')).join(', ')}.`); return; }
    setEnvoi(true);
    const x = await cloturerAide(ctx.sb, aide.id, issue, texte.trim());
    setEnvoi(false);
    if (x.error) { setErr(phraseErreur(x.error)); return; }
    ctx.fait(`L’aide « ${aide.titre} » est terminée. ${ctx.prenom} reçoit le message de fin.`);
  };
  return (
    <div className="mt" data-terminer>
      {fiche.cloture?.criteres_md && <p className="mt-note">Quand terminer : {fiche.cloture.criteres_md}</p>}
      <div className="mt-pilules" role="group" aria-label="Comment l’aide se termine">{ISSUES.map(([k, l]) => <button key={k} type="button" aria-pressed={issue === k} onClick={() => setIssue(k)}>{l}</button>)}</div>
      {aPhrase && message == null && <label className="mt-lab" style={{ display: 'grid', gap: 4 }}>En quelques mots, ce qui est fait<input className="mt-champ" maxLength={200} value={phrase} onChange={(e) => setPhrase(e.target.value)} /></label>}
      {message == null && aCompleter.map((c) => (
        <label key={c} className="mt-lab" style={{ display: 'grid', gap: 4 }}>{c.replace(/^\?/, '').replace(/[._]/g, ' ')}<input className="mt-champ" maxLength={80} value={champs[c] ?? ''} data-champ-fin={c} onChange={(e) => setChamps((x) => ({ ...x, [c]: e.target.value }))} /></label>))}
      <p className="mt-lab">Le message de fin, tel que {ctx.prenom} le lira</p>
      <textarea className="mt-champ" rows={6} maxLength={300} value={texte} onChange={(e) => setMessage(e.target.value)} aria-label="Message de fin" />
      <button type="button" className="btn" disabled={envoi} onClick={terminer}>Terminer cette aide</button>
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
