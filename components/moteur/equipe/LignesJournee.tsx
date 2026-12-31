'use client';
// Ma journée : les lignes du moteur ajoutées à la liste existante (§ 4) : « Awa · Logement social · rappeler · depuis lundi ».
// Une réponse programmée pour 8 h n'est plus « à répondre ». Sans le moteur en base : rien.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { maJourneeMoteur, moteurAbsent } from '@/lib/moteur/api';
import { dateMots, aujourdhuiParis } from '@/lib/moteur/composer';
import type { LigneJournee } from '@/lib/moteur/types';
import '../moteur.css';

const QUOI: Record<string, string> = {
  premier_retour: 'premier retour à faire', rappeler: 'rappeler', repondre: 'à répondre', piece_recue: 'papier reçu à regarder',
  rien_n_a_bouge: 'rien n’a bougé', programmee: 'réponse programmée pour 8 h', programme: 'réponse programmée pour 8 h',
};
const depuis = (iso?: string | null) => {
  if (!iso) return '';
  const j = aujourdhuiParis(new Date(iso));
  if (j === aujourdhuiParis()) return 'depuis aujourd’hui';
  return `depuis ${dateMots(j).split(' ')[0]}`;
};

export default function LignesJourneeMoteur() {
  const [l, setL] = useState<LigneJournee[] | null>(null);
  useEffect(() => { maJourneeMoteur(createClient()).then((r) => setL(r.error ? (moteurAbsent(r.error) ? [] : []) : r.data ?? [])); }, []);
  if (!l?.length) return null;
  return (
    <section className="mt-section" aria-labelledby="mt-journee-t" data-journee-moteur>
      <h3 id="mt-journee-t">Les demandes à suivre</h3>
      <div className="mt-journee">
        {l.map((x) => (
          <button key={`${x.aide_id}-${x.quoi}`} type="button" data-ligne-journee={x.quoi} onClick={() => { if (x.numero) location.hash = `#demande/${x.numero}`; else if (x.url?.includes('#')) location.hash = x.url.slice(x.url.indexOf('#')); }}>
            <span className={`u ${x.niveau_urgence ?? ''}`} aria-label={x.niveau_urgence === 'rouge' ? 'Urgent' : undefined} />
            <span><b>{x.relais ? 'Relais pour votre pôle' : x.prenom}</b> · {x.aide_titre}{x.pole ? ` · pôle ${x.pole}` : ''} · {x.quoi_mots || QUOI[x.quoi] || x.quoi}{x.depuis ? ` · ${depuis(x.depuis)}` : ''}{x.en_retard ? ' · en retard' : ''}{x.escaladee ? ' · remontée à la présidence' : ''}</span>
          </button>))}
      </div>
    </section>
  );
}
