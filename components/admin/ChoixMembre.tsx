'use client';
// Choisir un membre par son nom (ou son numéro) : la liste montre le numéro de carte, la ville et l'année de naissance
// pour distinguer les homonymes. Seuls les membres (charte signée, numéro attribué) sont proposés.
import { useMemo, useState } from 'react';
import { useAdmin, type R } from './outils';

const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export default function ChoixMembre({ valeur, changer, libelle = 'Le membre', aide }: { valeur: R | null; changer: (m: R | null) => void; libelle?: string; aide?: string }) {
  const { membres } = useAdmin();
  const [q, setQ] = useState('');
  const resultats = useMemo(() => {
    const t = norm(q);
    if (t.length < 2) return [];
    const mots = t.split(' ');
    return (membres ?? []).filter((m) => m.numero_membre && m.charte_signee_le)
      .filter((m) => { const h = norm(`${m.prenom ?? ''} ${m.nom ?? ''} ${m.numero_membre ?? ''} ${m.ville ?? ''}`); return mots.every((x) => h.includes(x)); })
      .slice(0, 8);
  }, [q, membres]);
  if (valeur) return (
    <div className="champ"><span>{libelle}</span>
      <div className="cm-choisi">
        <div><b>{valeur.prenom} {valeur.nom}</b><span>{valeur.numero_membre}{valeur.ville ? ` · ${valeur.ville}` : ''}{valeur.date_naissance ? ` · né(e) en ${String(valeur.date_naissance).slice(0, 4)}` : ''}</span></div>
        <button type="button" className="btn o sm" onClick={() => { changer(null); setQ(''); }}>Changer</button>
      </div>
      {aide && <small>{aide}</small>}
    </div>
  );
  return (
    <div className="champ cm-recherche"><label htmlFor="cm-q"><span>{libelle}</span></label>
      <input id="cm-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tapez son nom, son prénom ou son numéro" autoComplete="off" />
      {q.trim().length >= 2 && (
        <ul className="cm-liste" role="listbox" aria-label="Membres trouvés">
          {resultats.length ? resultats.map((m) => (
            <li key={m.id}><button type="button" role="option" aria-selected={false} onClick={() => changer(m)}>
              <b>{m.prenom} {m.nom}</b><span>{m.numero_membre}{m.ville ? ` · ${m.ville}` : ''}{m.date_naissance ? ` · né(e) en ${String(m.date_naissance).slice(0, 4)}` : ''}</span>
            </button></li>)) : <li className="cm-vide">Aucun membre trouvé. Seules les personnes qui ont signé la charte ont un numéro de membre.</li>}
        </ul>
      )}
      {aide && <small>{aide}</small>}
    </div>
  );
}
