'use client';
// Côté famille (lot L13) : « Nous avons écrit à la CAF » et « La CAF a répondu », sans le contenu (sauf si l'équipe le
// transmet : il est alors dans les échanges). Rien ne s'affiche s'il n'y a pas de courrier ou si la base n'a pas L13.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import './courrier.css';

type Ligne = { sens: 'sortant' | 'entrant'; service: string; le: string; transmis: boolean };

export default function SuiviCourrierFamille({ demande }: { demande: string }) {
  const [lignes, setLignes] = useState<Ligne[]>([]);
  useEffect(() => {
    let fini = false;
    createClient().rpc('courrier_suivi', { p_demande: demande }).then(({ data, error }) => { if (!fini && !error && Array.isArray(data)) setLignes(data as Ligne[]); });
    return () => { fini = true; };
  }, [demande]);
  if (!lignes.length) return null;
  return (
    <section className="cr cr-carte" aria-labelledby={`crf-${demande}`}>
      <h3 id={`crf-${demande}`}>Avec les services</h3>
      <ul className="cr-liste" style={{ gap: 10 }}>
        {lignes.map((l, i) => (
          <li key={i} style={{ display: 'grid', gap: 2 }}>
            <span className="cr-meta">{fmtDate(l.le, { day: 'numeric', month: 'long' })}</span>
            <span>{l.sens === 'sortant' ? <>La maison a écrit à <b>{l.service}</b> pour votre dossier.</>
              : l.transmis ? <><b>{l.service}</b> a répondu : la réponse est dans vos échanges ci-dessous.</>
              : <><b>{l.service}</b> a répondu. Votre accompagnant lit la réponse et revient vers vous.</>}</span>
          </li>))}
      </ul>
    </section>);
}
