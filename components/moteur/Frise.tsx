// La frise en trois mots, des deux côtés : Reçue → En cours → Terminée.
import { etatsFrise } from '@/lib/moteur/affichage';
import type { EtatAide } from '@/lib/moteur/types';

export default function Frise({ etat }: { etat: EtatAide }) {
  const e = etatsFrise(etat);
  return (
    <ol className="mt-frise" aria-label={`Étape : ${e.find((x) => x.etat === 'la')?.nom ?? 'Terminée'}`}>
      {e.map((x, i) => (
        <li key={x.nom} className={x.etat === 'avenir' ? '' : x.etat} aria-current={x.etat === 'la' ? 'step' : undefined}>
          {i > 0 && <span className="t" aria-hidden="true" />}{x.nom}
        </li>))}
    </ol>
  );
}
