'use client';
// Une carte par aide : titre, qui accompagne, la frise, la barre (sauf aide minimale), la ligne « à qui », « Mon dossier ».
// Terminée : la phrase de fin et « Ça vous a aidé ? » (une fois).
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { donnerAvis, phraseErreur } from '@/lib/moteur/api';
import type { Aide, Avis, LigneDossier, Uuid } from '@/lib/moteur/types';
import Frise from './Frise';
import BarreAide from './BarreAide';
import LigneTour from './LigneTour';
import ListeDossier from './ListeDossier';

const AVIS: [Avis, string][] = [['oui', 'Oui'], ['un_peu', 'Un peu'], ['pas_vraiment', 'Pas vraiment']];

export default function CarteAide({ demande, aide, accompagnante, aussi, lignes, apres, avisParCarte }: {
  demande: Uuid; aide: Aide; accompagnante?: string | null; aussi?: boolean; lignes: LigneDossier[]; apres: (m: string) => void;
  /** La base a envoyé sa carte « Ça vous a aidé ? » dans le fil : on ne la montre pas deux fois. */
  avisParCarte?: boolean;
}) {
  const [dossier, setDossier] = useState(false);
  const [err, setErr] = useState('');
  const aFaire = lignes.filter((l) => l.demandee && (l.etat === 'attendue' || l.etat === 'a_refaire')).length;
  const avis = async (a: Avis) => {
    const { error } = await donnerAvis(createClient(), aide.id, a);
    if (error) { setErr(phraseErreur(error)); return; }
    apres('Merci pour votre réponse.');
  };
  return (
    <article className="mt-carte" data-aide={aide.fiche_cle} data-aide-id={aide.id} data-etat={aide.etat}>
      <h3>{aide.titre}</h3>
      {accompagnante && <p className="mt-acc" style={{ margin: 0 }}><span className="mt-av" aria-hidden="true">{accompagnante.charAt(0)}</span><span><b>{accompagnante}</b> vous accompagne{aussi ? ' aussi pour cette aide' : ''}</span></p>}
      {aide.niveau_urgence === 'rouge' && aide.etat !== 'terminee' && !aide.premiere_reponse_le && aide.objectif_mots && <p className="mt-rouge" data-urgence="rouge">{aide.objectif_mots}</p>}
      <Frise etat={aide.etat} />
      <BarreAide aide={aide} />
      <LigneTour aide={aide} />
      {aide.etat === 'terminee' && !aide.avis && aide.issue !== 'suite' && !avisParCarte && (
        <div className="mt-q" role="group" aria-label="Ça vous a aidé ?">
          <p className="q">Ça vous a aidé ?</p>
          <div className="mt-pilules">{AVIS.map(([k, l]) => <button key={k} type="button" onClick={() => avis(k)}>{l}</button>)}</div>
        </div>)}
      {aide.etat !== 'terminee' && lignes.length > 0 && (
        <button type="button" className="btn o" aria-expanded={dossier} onClick={() => setDossier((v) => !v)}>Mon dossier{aFaire ? ` (${aFaire} à préparer)` : ''}</button>)}
      {dossier && <ListeDossier demande={demande} aideTitre={aide.titre} lignes={lignes} apres={apres} />}
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </article>
  );
}
