'use client';
// La carte à boutons du fil : une seule visible à la fois (la base le garantit). Un toucher suffit ; une saisie si la carte le demande.
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { phraseErreur, repondreCarte } from '@/lib/moteur/api';
import type { Carte } from '@/lib/moteur/types';
import TexteSur from './TexteSur';

export default function CarteQuestion({ carte, apres }: { carte: Carte; apres: () => void }) {
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const repondre = async (r: string) => {
    if (!r.trim()) return;
    setEnvoi(true); setErr('');
    const { error } = await repondreCarte(createClient(), carte.id, r.trim());
    setEnvoi(false);
    if (error) { setErr(phraseErreur(error, 'Votre réponse n’est pas partie. Réessayez.')); return; }
    apres();
  };
  const saisie = carte.saisie === 'texte' || !carte.choix.length;
  return (
    <div className="mt-q" data-carte={carte.id} role="group" aria-label="Une question pour vous">
      <TexteSur texte={carte.texte} comme="p" className="q" />
      {!saisie && <div className="opts">{carte.choix.map((c) => <button key={c} type="button" disabled={envoi} onClick={() => repondre(c)}>{c}</button>)}</div>}
      {saisie && (
        <form className="mt-ecrire" onSubmit={(e) => { e.preventDefault(); repondre(texte); }}>
          <label className="sr" htmlFor={`q-${carte.id}`}>Votre réponse</label>
          <textarea id={`q-${carte.id}`} className="mt-champ" value={texte} maxLength={500} onChange={(e) => setTexte(e.target.value)} placeholder="Votre réponse" />
          <button className="btn" disabled={envoi || !texte.trim()}>Répondre</button>
        </form>)}
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
