'use client';
// « Mon dossier » d'une aide : À envoyer, À faire chez vous (la famille touche « C'est fait »), Reçu, À refaire (avec la raison).
// Une ligne « S » se donne directement au service : nous ne la voyons pas, la famille la coche. Une ligne « M » part au coffre.
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { familleCestFait, phraseErreur } from '@/lib/moteur/api';
import { groupesDossier } from '@/lib/moteur/affichage';
import type { LigneDossier, Uuid } from '@/lib/moteur/types';
import EnvoyerPapiers from './EnvoyerPapiers';

const RAISONS: Record<string, string> = { illisible: 'il est difficile à lire', coupee: 'il est coupé', trop_ancienne: 'il est trop ancien', pas_le_bon: 'ce n’est pas le bon papier' };

export default function ListeDossier({ demande, aideTitre, lignes, apres }: { demande: Uuid; aideTitre: string; lignes: LigneDossier[]; apres: (m: string) => void }) {
  const g = groupesDossier(lignes);
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const fait = async (l: LigneDossier) => {
    setEnvoi(l.ligne_id); setErr('');
    const { error } = await familleCestFait(createClient(), l.aide_id, l.ligne_id);
    setEnvoi(null);
    if (error) { setErr(phraseErreur(error)); return; }
    apres(`C’est noté : « ${l.nom} » est fait.`);
  };
  const ligne = (l: LigneDossier, etat: 'ok' | 'refaire' | '', enfant?: React.ReactNode) => (
    <div key={`${l.aide_id}-${l.ligne_id}`} className={`mt-ligne ${etat}`} data-ligne={l.ligne_id} data-etat={l.etat}>
      <span className="st" aria-hidden="true">{etat === 'ok' ? '✓' : etat === 'refaire' ? '!' : ''}</span>
      <div><b>{l.nom}</b>{l.pourquoi && <p className="pq">{l.pourquoi}</p>}{enfant}</div>
    </div>);
  const rien = !g.aEnvoyer.length && !g.chezVous.length && !g.recu.length && !g.aRefaire.length;
  return (
    <div className="mt-dos" data-dossier>
      {rien && <p className="mt-sous">Rien à préparer pour l’instant : la personne qui vous accompagne vous dira ce qu’il faut.</p>}
      {!!g.aRefaire.length && <><h4>À refaire</h4>{g.aRefaire.map((l) => ligne(l, 'refaire', <>
        <p className="pq">Ce papier est à refaire : {RAISONS[l.raison ?? ''] ?? 'il ne convient pas'}.</p>
        {ouverte === l.ligne_id ? <EnvoyerPapiers demande={demande} lignes={[{ ...l, aide_titre: aideTitre }]} apres={(m) => { setOuverte(null); apres(m); }} fermer={() => setOuverte(null)} />
          : <div className="ou"><button type="button" className="btn sm" onClick={() => setOuverte(l.ligne_id)}>Renvoyer ce papier</button></div>}</>))}</>}
      {!!g.aEnvoyer.length && <><h4>À envoyer</h4>{g.aEnvoyer.map((l) => ligne(l, '', ouverte === l.ligne_id
        ? <EnvoyerPapiers demande={demande} lignes={[{ ...l, aide_titre: aideTitre }]} apres={(m) => { setOuverte(null); apres(m); }} fermer={() => setOuverte(null)} />
        : <div className="ou"><button type="button" className="btn sm" onClick={() => setOuverte(l.ligne_id)}>Envoyer ce papier</button></div>))}</>}
      {!!g.chezVous.length && <><h4>À faire chez vous</h4><p className="mt-sous" style={{ margin: 0 }}>Ces papiers se donnent directement au service. Nous ne les voyons pas : touchez « C’est fait » quand c’est fait.</p>
        {g.chezVous.map((l) => ligne(l, '', <div className="ou"><button type="button" className="btn o sm" disabled={envoi === l.ligne_id} onClick={() => fait(l)}>C’est fait</button></div>))}</>}
      {!!g.recu.length && <><h4>Reçu</h4>{g.recu.map((l) => ligne(l, 'ok', <p className="pq">{l.etat === 'faite_famille' ? 'Vous avez dit que c’est fait.' : 'Bien reçu.'}</p>))}</>}
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
