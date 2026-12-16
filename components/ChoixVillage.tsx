'use client';
// Champ « village » qui apprend : propose les villages déjà connus dès 2 lettres,
// tolère fautes et accents, et ajoute à la base tout nouveau village tapé
// (le déclencheur côté base rattache la fiche automatiquement).
import { useEffect, useId, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type Village = { id: number; nom: string; commune: string | null; valide: boolean; familles: number; proche: boolean };

export default function ChoixVillage({ valeur, onChange, label = 'Village d’origine', aide }: {
  valeur: string; onChange: (nom: string, id: number | null) => void; label?: string; aide?: string;
}) {
  const sb = useRef(createClient()).current;
  const [liste, setListe] = useState<Village[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const [choisi, setChoisi] = useState<number | null>(null);
  const idListe = useId();
  const tour = useRef(0);

  useEffect(() => {
    const q = (valeur || '').trim();
    if (q.length < 2) { setListe([]); return; }
    const n = ++tour.current;
    const t = setTimeout(async () => {
      const { data } = await sb.rpc('chercher_villages', { q, n: 6 });
      if (n === tour.current) { setListe((data as Village[]) || []); setActif(-1); }
    }, 180);
    return () => clearTimeout(t);
  }, [valeur, sb]);

  const cle = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const exact = liste.find((v) => cle(v.nom) === cle(valeur || ''));
  const debut = liste.filter((v) => !v.proche);
  const proches = liste.filter((v) => v.proche);
  const visibles = [...debut, ...proches];

  function prendre(v: Village) {
    onChange(v.nom, v.id); setChoisi(v.id); setOuvert(false);
  }

  return (
    <div className="champ village">
      <label htmlFor={idListe + 'i'}><span>{label}</span></label>
      <input id={idListe + 'i'} className="input" autoComplete="off" role="combobox" aria-expanded={ouvert && visibles.length > 0}
        aria-controls={idListe} aria-autocomplete="list" placeholder="Tapez les premières lettres"
        value={valeur || ''}
        onChange={(e) => { onChange(e.target.value, null); setChoisi(null); setOuvert(true); }}
        onFocus={() => setOuvert(true)}
        onBlur={() => setTimeout(() => setOuvert(false), 150)}
        onKeyDown={(e) => {
          if (!visibles.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); setActif((a) => Math.min(a + 1, visibles.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); prendre(visibles[actif]); }
          if (e.key === 'Escape') setOuvert(false);
        }} />
      {ouvert && (valeur || '').trim().length >= 2 && choisi === null && (
        <div className="village-liste" id={idListe} role="listbox">
          {debut.map((v, i) => (
            <button type="button" role="option" aria-selected={actif === i} key={v.id} className={actif === i ? 'actif' : ''}
              onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(v)}>
              <b>{v.nom}</b>
              <span>{[v.commune, v.familles ? `${v.familles} famille${v.familles > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ') || (v.valide ? 'Casamance' : 'Proposé par un membre')}</span>
            </button>
          ))}
          {proches.length > 0 && !exact && <p className="village-titre">Vouliez-vous dire ?</p>}
          {!exact && proches.map((v, j) => {
            const i = debut.length + j;
            return (
              <button type="button" role="option" aria-selected={actif === i} key={v.id} className={actif === i ? 'actif' : ''}
                onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(v)}>
                <b>{v.nom}</b><span>{v.commune || 'Nom proche'}</span>
              </button>
            );
          })}
          {!exact && (
            <p className="village-nouveau">Pas dans la liste ? Gardez « {(valeur || '').trim()} » : il sera ajouté et proposé aux autres familles.</p>
          )}
        </div>
      )}
      {aide && <small>{aide}</small>}
    </div>
  );
}
