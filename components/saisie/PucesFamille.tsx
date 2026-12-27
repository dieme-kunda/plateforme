'use client';
// Puces « Mes proches déjà membres » (reliés dans le fromager après leur accord) : une touche remplit le nom et le numéro.
// Rien ne s'affiche si la personne n'en a pas, ou si la base n'a pas encore mes_proches_membres.
import { useEffect, useId, useState } from 'react';
import { chargerProchesMembres, LIBELLES_LIEN, type ProcheMembre } from './Recherche';
import './saisie.css';

export default function PucesFamille({ onChoisir, titre = 'Mes proches déjà membres', choisi, filtre }: {
  onChoisir: (p: ProcheMembre) => void; titre?: string; choisi?: string | null; filtre?: (p: ProcheMembre) => boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const [l, setL] = useState<ProcheMembre[]>([]);
  useEffect(() => { let vif = true; chargerProchesMembres().then((x) => vif && setL(filtre ? x.filter(filtre) : x)); return () => { vif = false; }; }, [filtre]);
  if (!l.length) return null;
  return (
    <div className="sa-famille">
      <p className="sa-sous" id={`${uid}-t`}>{titre}</p>
      <div className="puces" role="group" aria-labelledby={`${uid}-t`}>
        {l.map((p) => (
          <button key={p.profil_id} type="button" className="puce-choix" aria-pressed={choisi === p.profil_id} onClick={() => onChoisir(p)}>
            {`${p.prenom ?? ''} ${p.nom ?? ''}`.trim()}<small>{LIBELLES_LIEN[p.lien] ?? p.lien}</small>
          </button>))}
      </div>
    </div>
  );
}
