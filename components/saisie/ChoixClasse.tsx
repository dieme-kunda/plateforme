'use client';
// Classe ou niveau : on touche le cycle, puis la classe (libellés stables, reconnus par les guides). « Autre » : texte libre.
import { useId, useState } from 'react';
import { CYCLES, TOUTES_CLASSES, cycleDe } from '@/lib/classes';
import './saisie.css';

export default function ChoixClasse({ valeur, onChange, label = 'Classe' }: { valeur: string; onChange: (classe: string) => void; label?: string }) {
  const uid = useId().replace(/:/g, '');
  const connue = TOUTES_CLASSES.includes(valeur);
  const [cycle, setCycle] = useState(() => cycleDe(valeur) || (valeur && !connue ? 'autre' : ''));
  const c = CYCLES.find((x) => x.cle === cycle);
  return (
    <div className="sa-bloc">
      <div className="puces sa-cycles" role="group" aria-label={`${label} : le cycle`}>
        {CYCLES.map((x) => <button key={x.cle} type="button" className="puce-choix" aria-pressed={cycle === x.cle} aria-expanded={cycle === x.cle} aria-controls={`${uid}-c`}
          onClick={() => setCycle(cycle === x.cle ? '' : x.cle)}>{x.titre}</button>)}
        <button type="button" className="puce-choix" aria-pressed={cycle === 'autre'} onClick={() => { setCycle(cycle === 'autre' ? '' : 'autre'); if (connue) onChange(''); }}>Autre</button>
      </div>
      {c && (
        <div className="puces" role="group" aria-label={`${label} : ${c.titre}`} id={`${uid}-c`}>
          {c.classes.map((k) => <button key={k} type="button" className="puce-choix" aria-pressed={valeur === k} onClick={() => onChange(valeur === k ? '' : k)}>{k}</button>)}
        </div>)}
      {cycle === 'autre' && (
        <label className="champ" htmlFor={`${uid}-t`}><span className="sr">{label} : autre</span>
          <input id={`${uid}-t`} className="input" maxLength={60} value={connue ? '' : valeur} onChange={(e) => onChange(e.target.value)} placeholder="Écrivez la classe ou le niveau" /></label>)}
      {valeur && <p className="sa-note" aria-live="polite">Choisi : <b>{valeur}</b></p>}
    </div>
  );
}
