'use client';
// Communication (30/12) : l'impact des contenus à la une et des actualités, sur 30 jours. Des compteurs par contenu, jamais par
// personne (mesures_contenus : vues de la fiche, touchers « Je m'inscris », ouvertures depuis la une, partages). Base :
// impact_contenus (communication.sql). Base sans la fonction : rien ne s'affiche.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import './envoi.css';

type Ligne = { objet: 'publication' | 'evenement'; id: string; titre: string; lien: string | null; a_la_une: boolean; vues: number;
  clics_inscription: number; depuis_une: number; partages: number; inscrits: number | null };

export default function ImpactContenus() {
  const [l, setL] = useState<Ligne[] | null>(null);
  const [absent, setAbsent] = useState(false);
  useEffect(() => {
    createClient().rpc('impact_contenus', { p_jours: 30 }).then(({ data, error }) => {
      if (error) { setAbsent(true); return; }
      setL(((data as { contenus?: Ligne[] } | null)?.contenus) ?? []);
    });
  }, []);
  if (absent) return null;
  return (
    <section className="env-suivi env-impact" aria-labelledby="env-impact-t">
      <h2 id="env-impact-t">Ce qui marche (30 jours)</h2>
      <p className="env-meta">Des totaux par contenu, jamais le nom de qui a regardé. « Je m’inscris » : touchers du bouton ; « Inscrits » : inscriptions faites.</p>
      {!l ? <p className="env-meta" role="status">Chargement…</p> : !l.length ? <p className="env-meta">Rien de mesuré pour l’instant : les chiffres arrivent dès les premières visites.</p> : (
        <div className="env-impact-defile">
          <table>
            <thead><tr><th scope="col">Contenu</th><th scope="col">Vues</th><th scope="col">Depuis la une</th><th scope="col">Je m’inscris</th><th scope="col">Inscrits</th><th scope="col">Partages</th></tr></thead>
            <tbody>
              {l.map((x) => (
                <tr key={`${x.objet}-${x.id}`}>
                  <th scope="row">{x.lien ? <a href={x.lien} target="_blank" rel="noopener">{x.titre}</a> : x.titre}{x.a_la_une && <span className="une">À la une</span>}</th>
                  <td>{x.vues}</td><td>{x.depuis_une}</td><td>{x.clics_inscription}</td>
                  <td>{x.inscrits ?? '—'}</td><td>{x.partages}</td>
                </tr>))}
            </tbody>
          </table>
        </div>)}
    </section>
  );
}
