'use client';
// Date « souple » pour les questions des guides : puces (Cette semaine, Ce mois-ci…) ou une date précise.
// Le texte enregistré reste lisible : « 14 mars 2027 », « ce mois-ci », « je ne sais pas ».
import { useId, useState } from 'react';
import './saisie.css';

const PUCES = { futur: ['Cette semaine', 'Ce mois-ci', 'Plus tard'], passe: ['Aujourd’hui', 'Cette semaine', 'Ce mois-ci', 'Il y a plus longtemps'] };
const lisible = (iso: string) => { const d = new Date(`${iso}T12:00:00`); return Number.isNaN(+d) ? iso : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); };
const iso = (d: Date) => d.toLocaleDateString('sv-SE');

export default function DateSouple({ valeur, onChange, sens = 'futur', label = 'Date', id }: {
  valeur: string; onChange: (v: string) => void; sens?: 'futur' | 'passe'; label?: string; id?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const puces = PUCES[sens];
  const [precise, setPrecise] = useState(!!valeur && !puces.includes(valeur) && valeur !== 'Je ne sais pas');
  const [jour, setJour] = useState('');
  const auj = iso(new Date());
  return (
    <div className="sa-bloc sa-date">
      <div className="puces" role="group" aria-label={label} id={id}>
        {puces.map((p) => <button key={p} type="button" className="puce-choix" aria-pressed={valeur === p} onClick={() => { setPrecise(false); onChange(valeur === p ? '' : p); }}>{p}</button>)}
        <button type="button" className="puce-choix" aria-pressed={precise} aria-expanded={precise} aria-controls={`${uid}-d`} onClick={() => setPrecise(!precise)}>Choisir une date</button>
        <button type="button" className="puce-choix gd-nsp" aria-pressed={valeur === 'Je ne sais pas'} onClick={() => { setPrecise(false); onChange(valeur === 'Je ne sais pas' ? '' : 'Je ne sais pas'); }}>Je ne sais pas</button>
      </div>
      {precise && (
        <label className="champ" htmlFor={`${uid}-d`}><span>La date</span>
          <input id={`${uid}-d`} className="input" type="date" value={jour} min={sens === 'futur' ? auj : undefined} max={sens === 'passe' ? auj : undefined}
            onChange={(e) => { setJour(e.target.value); onChange(e.target.value ? lisible(e.target.value) : ''); }} /></label>)}
      {valeur && !puces.includes(valeur) && valeur !== 'Je ne sais pas' && <p className="sa-note" aria-live="polite">Date notée : <b>{valeur}</b></p>}
    </div>
  );
}
