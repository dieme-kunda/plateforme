'use client';
// Terminer une aide (v4, C1) : l'équipe choisit l'issue et écrit sa phrase ; la base compose le message de fin (celui de la fiche
// pour cette issue, sinon le texte commun de la même issue). L'aperçu vient de apercu_cloture, le même code que cloturer_aide sans
// rien écrire : l'écran montre exactement ce qui partira, et rien d'autre. Si la base refuse (une accolade resterait), pas d'envoi.
import { useEffect, useRef, useState } from 'react';
import { apercuCloture, cloturerAide, phraseErreur } from '@/lib/moteur/api';
import type { Aide, FicheEquipe, Issue } from '@/lib/moteur/types';
import type { CtxMoteur } from './FicheMoteur';
import TexteSur from '../TexteSur';

const ISSUES: [Exclude<Issue, 'suite'>, string][] = [['reglee', 'Réglée'], ['confiee', 'Confiée ailleurs'], ['plus_besoin', 'Plus besoin'], ['pas_abouti', 'Pas abouti']];
type Apercu = { etat: 'vide' | 'charge' | 'ok' | 'refus'; texte?: string; raison?: string };

export default function FeuilleTerminer({ ctx, aide, fiche }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe }) {
  const [issue, setIssue] = useState<Exclude<Issue, 'suite'> | null>(null);
  const [phrase, setPhrase] = useState('');
  const [apercu, setApercu] = useState<Apercu>({ etat: 'vide' });
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const tour = useRef(0);
  // L'aperçu se rafraîchit quand l'issue ou la phrase change (après une courte pause de frappe) ; seule la dernière réponse compte
  useEffect(() => {
    const p = phrase.trim();
    if (!issue || !p) { setApercu({ etat: 'vide' }); return; }
    const n = ++tour.current;
    setApercu((a) => ({ ...a, etat: 'charge' }));
    const t = setTimeout(async () => {
      const r = await apercuCloture(ctx.sb, aide.id, issue, p);
      if (n !== tour.current) return;
      if (r.error || !r.data?.texte) setApercu({ etat: 'refus', raison: phraseErreur(r.error, 'Le message de fin de cette aide n’est pas prêt. Prévenez l’équipe technique : rien n’est envoyé.') });
      else setApercu({ etat: 'ok', texte: r.data.texte });
    }, 450);
    return () => clearTimeout(t);
  }, [issue, phrase, ctx.sb, aide.id]);
  const terminer = async () => {
    setErr('');
    if (!issue) { setErr('Choisissez comment l’aide se termine.'); return; }
    if (!phrase.trim()) { setErr('Écrivez la phrase de fin, en quelques mots.'); return; }
    if (apercu.etat !== 'ok') { setErr(apercu.etat === 'refus' ? apercu.raison ?? 'Le message de fin n’est pas prêt.' : 'Attendez l’aperçu du message.'); return; }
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
      <label className="mt-lab" style={{ display: 'grid', gap: 4 }}>En quelques mots, ce que nous avons fait
        <textarea className="mt-champ" rows={3} maxLength={300} value={phrase} data-phrase-fin onChange={(e) => setPhrase(e.target.value)} /></label>
      <p className="mt-lab">Le message de fin, tel que {ctx.prenom} le lira</p>
      {apercu.etat === 'vide' && <p className="mt-note">Choisissez l’issue et écrivez la phrase : le message apparaît ici, exactement comme il partira.</p>}
      {apercu.etat === 'charge' && <p className="mt-note" aria-live="polite">Composition du message…</p>}
      {apercu.etat === 'ok' && <div className="mt-lecture" data-apercu-fin><TexteSur texte={apercu.texte} /></div>}
      {apercu.etat === 'refus' && <p className="mt-rouge" role="alert" data-apercu-refus>{apercu.raison}</p>}
      <button type="button" className="btn" disabled={envoi || apercu.etat !== 'ok'} onClick={terminer}>Terminer cette aide</button>
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
