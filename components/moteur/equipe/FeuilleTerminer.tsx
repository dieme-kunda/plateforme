'use client';
// Terminer une aide : le choix (Réglée, Confiée ailleurs, Plus besoin, Pas abouti) et la phrase. La base remplit le message de fin
// de la fiche avec cette phrase (contrat MOTEUR-API v1, cloturer_aide) ; l'aperçu le montre tel que la famille le lira.
// Réglée et Confiée : 100 %. La famille reçoit ensuite « Ça vous a aidé ? ».
import { useState } from 'react';
import { cloturerAide, phraseErreur } from '@/lib/moteur/api';
import { remplir } from '@/lib/moteur/composer';
import type { Aide, FicheEquipe, Issue } from '@/lib/moteur/types';
import type { CtxMoteur } from './FicheMoteur';
import TexteSur from '../TexteSur';

const ISSUES: [Exclude<Issue, 'suite'>, string][] = [['reglee', 'Réglée'], ['confiee', 'Confiée ailleurs'], ['plus_besoin', 'Plus besoin'], ['pas_abouti', 'Pas abouti']];

export default function FeuilleTerminer({ ctx, aide, fiche }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe }) {
  const [issue, setIssue] = useState<Exclude<Issue, 'suite'> | null>(null);
  const [phrase, setPhrase] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const gabarit = fiche.cloture?.message ?? '';
  const apercu = gabarit ? remplir(gabarit, { ...ctx.valeurs(aide), phrase: phrase.trim() }).texte : phrase.trim();
  const terminer = async () => {
    setErr('');
    if (!issue) { setErr('Choisissez comment l’aide se termine.'); return; }
    if (!phrase.trim()) { setErr('Écrivez la phrase de fin, en quelques mots.'); return; }
    setEnvoi(true);
    const x = await cloturerAide(ctx.sb, aide.id, issue, phrase.trim());
    setEnvoi(false);
    if (x.error) { setErr(phraseErreur(x.error)); return; }
    ctx.fait(`L’aide « ${aide.titre} » est terminée. ${ctx.prenom} reçoit le message de fin.`);
  };
  return (
    <div className="mt" data-terminer>
      {fiche.cloture?.criteres_md && <p className="mt-note">Quand terminer : <TexteSur comme="span" texte={fiche.cloture.criteres_md} /></p>}
      <div className="mt-pilules" role="group" aria-label="Comment l’aide se termine">{ISSUES.map(([k, l]) => <button key={k} type="button" aria-pressed={issue === k} onClick={() => setIssue(k)}>{l}</button>)}</div>
      <label className="mt-lab" style={{ display: 'grid', gap: 4 }}>En quelques mots, ce qui est fait
        <textarea className="mt-champ" rows={3} maxLength={300} value={phrase} data-phrase-fin onChange={(e) => setPhrase(e.target.value)} /></label>
      <p className="mt-lab">Le message de fin, tel que {ctx.prenom} le lira</p>
      <div className="mt-lecture" data-apercu-fin><TexteSur texte={apercu} /></div>
      <button type="button" className="btn" disabled={envoi} onClick={terminer}>Terminer cette aide</button>
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
