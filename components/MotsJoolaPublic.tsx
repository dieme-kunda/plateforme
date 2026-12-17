'use client';
// Mots en joola publiés par le pôle Culture & Patrimoine (site public et espace des membres).
// Avec « limite », on montre une petite sélection qui change chaque jour.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type Mot = { id: string; mot: string; sens: string | null; usage: string | null; reponse: string | null; categorie: string };

export default function MotsJoolaPublic({ titre = 'Quelques mots en joola', intro, limite, grand }: { titre?: string; intro?: string; limite?: number; grand?: boolean }) {
  const sb = createClient();
  const [mots, setMots] = useState<Mot[]>([]);
  useEffect(() => {
    sb.from('mots_joola').select('id,mot,sens,usage,reponse,categorie').eq('publie', true).order('ordre').order('mot')
      .then(({ data, error }) => {
        if (error || !data) return;
        let l = data as Mot[];
        if (limite && l.length > limite) {
          const jour = Math.floor(Date.now() / 864e5);
          const debut = (jour * limite) % l.length;
          l = [...l.slice(debut), ...l.slice(0, debut)].slice(0, limite);
        }
        setMots(l);
      });
  }, [sb, limite]);
  if (!mots.length) return null;
  return (
    <section className="mots" aria-label={titre}>
      <div>
        {/* Site public : vrai titre de section (comme « Agenda et sorties ») ; espace membre : petite étiquette */}
        {grand ? <h2>{titre}</h2> : <p className="es-lab lab" style={{ margin: 0 }}>{titre}</p>}
        {intro && <p style={{ margin: grand ? '12px 0 0' : '6px 0 0', maxWidth: '62ch' }}>{intro}</p>}
      </div>
      <ul className="mots-grille">
        {mots.map((m) => (
          <li key={m.id} lang="dyo">
            <span className="mot">{m.mot}</span>
            {m.sens && <span className="sens" lang="fr">{m.sens}</span>}
            {m.usage && <p className="usage" lang="fr">{m.usage}</p>}
            {m.reponse && <p className="rep" lang="fr">On répond : <b lang="dyo">{m.reponse}</b></p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
