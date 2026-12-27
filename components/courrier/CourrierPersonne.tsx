'use client';
// Onglet « Courrier extérieur » du dossier d'une personne (lot L13) : un fil par dossier (DOS-) que je suis.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { POLES } from '@/lib/donnees';
import CourrierDossier from './CourrierDossier';
import { absente } from './commun';
import './courrier.css';

type Ligne = { demande_id: string; numero: string; objet: string; motif?: string | null; pole_id: string; statut: string; ouverte: boolean; accord: boolean; nb: number; non_lus: number; dernier?: string | null };

/** Nombre de dossiers où j'ai accès au courrier (pour afficher l'onglet seulement s'il sert). null : base sans L13. */
export function useCourrierPersonne(personne?: string | null) {
  const [lignes, setLignes] = useState<Ligne[] | null>(null);
  useEffect(() => {
    if (!personne) return;
    let fini = false;
    createClient().rpc('courrier_de_personne', { p_personne: personne }).then(({ data, error }) => {
      if (fini) return;
      setLignes(error ? (absente(error) ? null : []) : ((data as { dossiers: Ligne[] })?.dossiers ?? []));
    });
    return () => { fini = true; };
  }, [personne]);
  return lignes;
}

export default function CourrierPersonne({ lignes, prenom, focus }: { lignes: Ligne[]; prenom: string; focus?: string }) {
  const [ouvert, setOuvert] = useState<string | null>(focus && lignes.some((l) => l.demande_id === focus) ? focus : lignes.length === 1 ? lignes[0].demande_id : null);
  if (!lignes.length) return (
    <div className="cr cr-carte"><h2>Courrier extérieur</h2>
      <p>Aucun dossier de {prenom} dont vous suivez le courrier.</p>
      <p className="cr-meta">Le courrier avec les services se lit et s’écrit depuis un dossier (DOS-) dont vous êtes référent, ou que votre pôle dirige.</p></div>);
  return (
    <div className="cr">
      <p className="cr-meta">Les échanges par e-mail avec les services, dossier par dossier. Le gouvernement ne lit jamais ces échanges.</p>
      <ul className="cr-liste">
        {lignes.map((l) => (
          <li key={l.demande_id} className="cr-carte" style={{ padding: 0, overflow: 'hidden' }}>
            <button type="button" className="cr-option" style={{ border: 0, borderRadius: 0, boxShadow: 'none', padding: '14px 18px' }} aria-expanded={ouvert === l.demande_id} onClick={() => setOuvert(ouvert === l.demande_id ? null : l.demande_id)}>
              <span style={{ flex: 1 }}><b>{l.numero} · {l.motif || l.objet}</b>
                <small>Pôle {POLES.find((p) => p.id === l.pole_id)?.nom ?? l.pole_id}{l.nb ? ` · ${l.nb} échange${l.nb > 1 ? 's' : ''}` : ' · aucun échange'}{l.dernier ? `, le dernier le ${fmtDate(l.dernier, { day: 'numeric', month: 'short' })}` : ''}{l.ouverte ? '' : ' · clôturé'}</small></span>
              {l.non_lus > 0 && <span className="cr-compte" aria-label={`${l.non_lus} réponse(s) à lire`}>{l.non_lus}</span>}
            </button>
            {ouvert === l.demande_id && <div style={{ padding: '0 10px 10px' }}><CourrierDossier demande={l.demande_id} prenom={prenom} compact /></div>}
          </li>))}
      </ul>
    </div>);
}
