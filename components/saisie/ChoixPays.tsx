'use client';
// Pays de résidence (ou pays d'un village) : puces des pays les plus fréquents + recherche dans ~200 pays (noms français).
// Jamais une nationalité.
import { useId } from 'react';
import { PAYS_EN_TETE } from '@/lib/pays';
import Recherche from './Recherche';
import './saisie.css';

export default function ChoixPays({ valeur, onChange, label = 'Pays', enTete = PAYS_EN_TETE.slice(0, 4), exclure = [], placeholder }: {
  valeur: string; onChange: (pays: string) => void; label?: string; enTete?: string[]; exclure?: string[]; placeholder?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const puces = enTete.filter((p) => !exclure.includes(p));
  const autre = valeur && !puces.includes(valeur) ? valeur : '';
  return (
    <div className="sa-bloc">
      <div className="puces" role="group" aria-label={label}>
        {puces.map((p) => <button key={p} type="button" className="puce-choix" aria-pressed={valeur === p} onClick={() => onChange(valeur === p ? '' : p)}>{p}</button>)}
      </div>
      <Recherche type="pays" id={`${uid}-p`} label={`${label} : un autre pays`} valeur={autre} placeholder={placeholder ?? 'Un autre pays : tapez son nom'}
        onChange={onChange} onChoisir={(s) => onChange(s.valeur)} indice={false} />
    </div>
  );
}
