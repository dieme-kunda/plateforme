'use client';
// La carte à boutons du fil : une seule visible à la fois (la base le garantit). Un toucher suffit ; une saisie si la carte le demande.
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { deposerPieceLigne, phraseErreur, repondreCarte } from '@/lib/moteur/api';
import type { Carte } from '@/lib/moteur/types';
import TexteSur from './TexteSur';
import { ApercuFichier, ChoisirFichier } from './EnvoyerPapiers';

export default function CarteQuestion({ carte, demande, apres }: { carte: Carte; demande: string; apres: () => void }) {
  const [texte, setTexte] = useState('');
  const [f, setF] = useState<File | null>(null);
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
  const papier = carte.saisie === 'piece';
  const saisie = !papier && (carte.saisie === 'texte' || !carte.choix.length);
  const envoyerPapier = async () => {
    if (!f) return;
    setEnvoi(true); setErr('');
    const e = await deposerPieceLigne(createClient(), demande, carte.aide_id ?? null, null, f, { nomFichier: f.name });
    setEnvoi(false);
    if (e) { setErr(e); return; }
    await repondre('Papier envoyé');
  };
  return (
    <div className="mt-q" data-carte={carte.id} data-genre={carte.genre} role="group" aria-label={carte.genre === 'relais' ? 'Une proposition pour vous' : 'Une question pour vous'}>
      <TexteSur texte={carte.texte} comme="p" className="q" />
      {!saisie && <div className="opts">{carte.choix.map((c) => <button key={c} type="button" disabled={envoi} onClick={() => repondre(c)}>{c}</button>)}</div>}
      {papier && (
        <div className="mt-apercu">
          {f ? <ApercuFichier fichier={f} retirer={() => setF(null)} /> : <ChoisirFichier choisi={setF} />}
          {f && <button type="button" className="btn" disabled={envoi} onClick={envoyerPapier}>Envoyer ce papier</button>}
          <button type="button" className="btn o sm" disabled={envoi} onClick={() => repondre('Je ne l’ai pas')}>Je ne l’ai pas</button>
        </div>)}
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
