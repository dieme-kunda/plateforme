'use client';
// Classe ou niveau : on touche le cycle, puis la classe (libellés stables, reconnus par les guides). « Autre » : texte libre.
// Après le bac, au lycée professionnel ou technologique : « Spécialité ou filière » (facultatif) avec suggestions
// (BTS MCO, licence de droit, bac pro ASSP…). La valeur gardée est « Classe · spécialité » (60 caractères au plus).
import { useId, useState } from 'react';
import { CYCLES, TOUTES_CLASSES, classeDe, composerClasse, cycleDe, specialiteDe } from '@/lib/classes';
import { niveauDeClasse } from '@/lib/referentiels/formations';
import Recherche, { retenirChoix } from './Recherche';
import './saisie.css';

const MAX = 60;

export default function ChoixClasse({ valeur, onChange, label = 'Classe' }: { valeur: string; onChange: (classe: string) => void; label?: string }) {
  const uid = useId().replace(/:/g, '');
  const base = classeDe(valeur);
  const connue = TOUTES_CLASSES.includes(base);
  const [cycle, setCycle] = useState(() => cycleDe(valeur) || (valeur && !connue ? 'autre' : ''));
  const [specialite, setSpecialite] = useState(() => (connue ? specialiteDe(valeur) : ''));
  const c = CYCLES.find((x) => x.cle === cycle);
  const niveau = connue ? niveauDeClasse(base) : null;
  const avecSpecialite = connue && niveau !== null;
  const choisirClasse = (k: string) => {
    if (valeur && base === k) { onChange(''); return; }
    // même niveau (Licence 1 → Licence 2) : la spécialité reste ; autre niveau (BTS → Licence) : elle est vidée
    const garder = !!specialite && niveauDeClasse(k) !== null && niveauDeClasse(k) === niveauDeClasse(base);
    if (!garder) setSpecialite('');
    onChange(garder ? composerClasse(k, specialite) : k);
  };
  const changerSpecialite = (s: string) => { setSpecialite(s); onChange(composerClasse(base, s)); };
  return (
    <div className="sa-bloc">
      <div className="puces sa-cycles" role="group" aria-label={`${label} : le cycle`}>
        {CYCLES.map((x) => <button key={x.cle} type="button" className="puce-choix" aria-pressed={cycle === x.cle} aria-expanded={cycle === x.cle} aria-controls={`${uid}-c`}
          onClick={() => setCycle(cycle === x.cle ? '' : x.cle)}>{x.titre}</button>)}
        <button type="button" className="puce-choix" aria-pressed={cycle === 'autre'} onClick={() => { setCycle(cycle === 'autre' ? '' : 'autre'); if (connue) onChange(''); }}>Autre</button>
      </div>
      {c && (
        <div className="puces" role="group" aria-label={`${label} : ${c.titre}`} id={`${uid}-c`}>
          {c.classes.map((k) => <button key={k} type="button" className="puce-choix" aria-pressed={base === k} onClick={() => choisirClasse(k)}>{k}</button>)}
        </div>)}
      {c?.note && <p className="sa-note" role="note">{c.note}</p>}
      {avecSpecialite && (
        <div className="champ">
          <label htmlFor={`${uid}-s`}><span>Spécialité ou filière <small>(facultatif)</small></span></label>
          <Recherche type="formation" id={`${uid}-s`} label={`${label} : spécialité ou filière`} valeur={specialite} niveau={niveau} maxLength={120}
            onChange={changerSpecialite}
            onChoisir={(s) => { const sp = s.donnees?.specialite || s.valeur; retenirChoix('formation', sp); changerSpecialite(sp); }} />
        </div>)}
      {cycle === 'autre' && (
        <label className="champ" htmlFor={`${uid}-t`}><span className="sr">{label} : autre</span>
          <input id={`${uid}-t`} className="input" maxLength={MAX} value={connue ? '' : valeur} onChange={(e) => onChange(e.target.value)} placeholder="Écrivez la classe ou le niveau" /></label>)}
      {valeur && <p className="sa-note" aria-live="polite">Choisi : <b>{valeur}</b></p>}
    </div>
  );
}
