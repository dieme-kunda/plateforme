'use client';
/** Espace membre, rubrique « Coutumes » : le récit « Accompagner un deuil chez nous » et le guide « Préparer le voyage au pays ». */
import { useState } from 'react';
import { GUIDE_VOYAGE, RECIT } from '@/lib/deuil';
import { TexteRecit } from './commun';
import './deuil.css';

export default function Coutumes() {
  const [vue, setVue] = useState<'recit' | 'guide'>('recit');
  return (
    <div className="dl-espace dl-coutumes">
      <p className="dl-intro">Ce que nous faisons chez nous quand un deuil touche la famille, pour que les jeunes comprennent et que personne ne soit perdu. Ces textes viennent du président ; les anciens les relisent.</p>
      <div className="filtres" role="group" aria-label="Choisir un texte">
        <button type="button" className="filtre" aria-pressed={vue === 'recit'} onClick={() => setVue('recit')}>Accompagner un deuil chez nous</button>
        <button type="button" className="filtre" aria-pressed={vue === 'guide'} onClick={() => setVue('guide')}>Préparer le voyage au pays</button>
      </div>
      <div className="carte-blanche dl-bloc">
        {vue === 'recit' ? <TexteRecit sections={RECIT} titre="Accompagner un deuil chez nous" />
          : <TexteRecit sections={GUIDE_VOYAGE} titre="Préparer le voyage au pays" chapo="Pour ceux qui partent accompagner le défunt au pays, et pour leurs parents." />}
      </div>
    </div>
  );
}
