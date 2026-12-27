'use client';
// Recherche globale du back-office : nom (sans accents, dans n'importe quel ordre), téléphone (4 chiffres ou plus),
// numéro de membre DK-… ou numéro de dossier DOS-…. chercher_personne() ne renvoie que les personnes dont on peut
// ouvrir le dossier ; le téléphone n'est donné qu'à qui a droit au contact. Raccourci : « / ».
import { useEffect, useId, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { erreurDossier, nomPersonne, type PersonneTrouvee } from '@/lib/dossier';
import { Ico, useAdmin } from './outils';

export default function RecherchePersonne({ grande }: { grande?: boolean }) {
  const sb = createClient();
  const { aller } = useAdmin();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<PersonneTrouvee[] | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(0);
  const [ouvert, setOuvert] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const tour = useRef(0);
  const idListe = useId();

  // « / » place le curseur dans la recherche (sauf pendant une saisie)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)))) return;
      e.preventDefault(); champ.current?.focus();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setRes(null); setErr(''); return; }
    const n = ++tour.current;
    const h = setTimeout(async () => {
      const { data, error } = await sb.rpc('chercher_personne', { p_q: t, p_limite: 8 });
      if (n !== tour.current) return;
      if (error) { setErr(erreurDossier(error, 'La recherche n’a pas abouti. Réessayez.')); setRes([]); return; }
      setErr(''); setRes((data ?? []) as PersonneTrouvee[]); setSel(0);
    }, 280);
    return () => clearTimeout(h);
  }, [sb, q]);

  const ouvrir = (p: PersonneTrouvee) => { setOuvert(false); setQ(''); setRes(null); aller('dossier', p.personne_id); };
  const clavier = (e: React.KeyboardEvent) => {
    if (!res?.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(res.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); ouvrir(res[sel]); }
    else if (e.key === 'Escape') { setOuvert(false); }
  };
  const visible = ouvert && q.trim().length >= 2;

  return (
    <div className="ad-rp" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOuvert(false); }}>
      <label className="ad-rp-champ">
        <Ico n="recherche" />
        <span className="sr">Chercher une personne</span>
        <input ref={champ} className={`input${grande ? ' ad-grande-recherche' : ''}`} type="search" value={q} autoComplete="off"
          placeholder="Chercher : nom, téléphone, DK-…, DOS-…" role="combobox" aria-expanded={visible} aria-controls={idListe} aria-autocomplete="list"
          aria-activedescendant={visible && res?.length ? `${idListe}-${sel}` : undefined}
          onChange={(e) => { setQ(e.target.value); setOuvert(true); }} onFocus={() => setOuvert(true)} onKeyDown={clavier} />
      </label>
      {visible && (
        <div className="ad-rp-res" id={idListe} role="listbox" aria-label="Personnes trouvées">
          {err ? <p className="erreur" role="alert">{err}</p>
            : res === null ? <p className="muted" role="status">Recherche…</p>
              : !res.length ? <p className="muted" role="status">Personne ne correspond, parmi les dossiers que vous pouvez ouvrir.</p>
                : res.map((p, i) => (
                  <button key={p.personne_id} id={`${idListe}-${i}`} type="button" role="option" aria-selected={i === sel} className="ad-rp-ligne"
                    onMouseEnter={() => setSel(i)} onClick={() => ouvrir(p)}>
                    <b>{nomPersonne(p)}</b>
                    <span>{[p.numero_membre, p.age != null ? `${p.age} ans` : '', p.ville, p.est_membre ? '' : 'sans compte', p.telephone].filter(Boolean).join(' · ')}</span>
                    {p.dossiers_total > 0 && <em>{p.dossiers_ouverts > 0 ? `${p.dossiers_ouverts} dossier${p.dossiers_ouverts > 1 ? 's' : ''} en cours` : `${p.dossiers_total} dossier${p.dossiers_total > 1 ? 's' : ''}`}</em>}
                  </button>))}
        </div>)}
    </div>
  );
}
