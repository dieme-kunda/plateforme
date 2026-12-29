'use client';
// Recherche globale du back-office : nom (sans accents, dans n'importe quel ordre), téléphone (4 chiffres ou plus),
// numéro de membre DK-… ou numéro de dossier DOS-…. chercher_personne() ne renvoie que les personnes dont on peut
// ouvrir le dossier ; le téléphone n'est donné qu'à qui a droit au contact. Raccourci : « / ».
// L4 (A9, A10) : saisie tolérante (« 0622 », « +33 6… », « dk 2026 20 », « DOS 2026 0005 », « dos 2026 5 ») : la base normalise ;
// le terme est surligné ; 5 dernières recherches gardées sur l'appareil ; jamais le téléphone d'un mineur (« contacter le parent »).
import { telLisible } from '@/lib/telephone';
import { useEffect, useId, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { erreurDossier, nomPersonne, type PersonneTrouvee } from '@/lib/dossier';
import { Ico, useAdmin } from './outils';

const CLE_RECENTES = 'dk-bo-recherches';
const lireRecentes = (): string[] => { try { return JSON.parse(localStorage.getItem(CLE_RECENTES) || '[]').slice(0, 5); } catch { return []; } };
const noterRecente = (t: string) => { try { localStorage.setItem(CLE_RECENTES, JSON.stringify([t, ...lireRecentes().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 5))); } catch { /* stockage fermé */ } };
const sansAcc = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const estDossier = (t: string) => /^dos\W*\d{4}\W*\d{1,4}$/i.test(t.trim());
const estNumero = (t: string) => /^dk\W*\d{4}\W*\d{1,4}$/i.test(t.trim());

/** Surligne les mots cherchés dans un texte (sans tenir compte des accents). */
function Surligne({ texte, q }: { texte: string; q: string }) {
  const mots = sansAcc(q).split(/\s+/).filter((m) => m.length >= 2 && !/^\d+$/.test(m));
  if (!mots.length || estDossier(q) || estNumero(q)) return <>{texte}</>;
  const base = sansAcc(texte);
  const marques = new Array(texte.length).fill(false);
  for (const m of mots) { let i = base.indexOf(m); while (i >= 0) { for (let k = i; k < i + m.length; k++) marques[k] = true; i = base.indexOf(m, i + 1); } }
  const morceaux: [string, boolean][] = [];
  for (let i = 0; i < texte.length; i++) { const d = morceaux[morceaux.length - 1]; if (d && d[1] === marques[i]) d[0] += texte[i]; else morceaux.push([texte[i], marques[i]]); }
  return <>{morceaux.map(([t, m], i) => (m ? <mark key={i}>{t}</mark> : <span key={i}>{t}</span>))}</>;
}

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
  const [recentes, setRecentes] = useState<string[]>([]);
  useEffect(() => { setRecentes(lireRecentes()); }, []);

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

  const ouvrir = (p: PersonneTrouvee) => { noterRecente(q.trim()); setRecentes(lireRecentes()); setOuvert(false); setQ(''); setRes(null); aller('dossier', p.personne_id); };
  const clavier = (e: React.KeyboardEvent) => {
    if (!res?.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(res.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); ouvrir(res[sel]); }
    else if (e.key === 'Escape') { setOuvert(false); }
  };
  const visible = ouvert && q.trim().length >= 2;
  const voirRecentes = ouvert && !q.trim() && recentes.length > 0;
  const mineur = (p: PersonneTrouvee) => p.age != null && p.age < 18;

  return (
    <div className="ad-rp" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOuvert(false); }}>
      <label className="ad-rp-champ">
        <Ico n="recherche" />
        <span className="sr">Chercher une personne</span>
        <input ref={champ} className={`input${grande ? ' ad-grande-recherche' : ''}`} type="search" value={q} autoComplete="off"
          placeholder={grande ? 'Nom, 0622…, dk 2026 20, dos 2026 5' : 'Chercher une personne, un numéro DOS-…'} role="combobox" aria-expanded={visible} aria-controls={idListe} aria-autocomplete="list"
          aria-activedescendant={visible && res?.length ? `${idListe}-${sel}` : undefined}
          onChange={(e) => { setQ(e.target.value); setOuvert(true); }} onFocus={() => setOuvert(true)} onKeyDown={clavier} />
      </label>
      {voirRecentes && (
        <div className="ad-rp-res" aria-label="Dernières recherches">
          <p className="lab ad-rp-groupe">Dernières recherches</p>
          {recentes.map((t) => <button key={t} type="button" className="ad-rp-ligne" onClick={() => { setQ(t); setOuvert(true); champ.current?.focus(); }}><span><Ico n="recherche" taille={18} /> {t}</span></button>)}
        </div>)}
      {visible && (
        <div className="ad-rp-res" id={idListe} role="listbox" aria-label="Personnes trouvées">
          {!err && !!res?.length && <p className="lab ad-rp-groupe" aria-hidden="true">{estDossier(q) ? 'Dossier' : estNumero(q) ? 'Numéro de membre' : 'Personnes'}</p>}
          {err ? <p className="erreur" role="alert">{err}</p>
            : res === null ? <p className="muted" role="status">Recherche…</p>
              : !res.length ? <p className="muted" role="status">Personne ne correspond, parmi les dossiers que vous pouvez ouvrir.</p>
                : res.map((p, i) => (
                  <button key={p.personne_id} id={`${idListe}-${i}`} type="button" role="option" aria-selected={i === sel} className="ad-rp-ligne"
                    onMouseEnter={() => setSel(i)} onClick={() => ouvrir(p)}>
                    <b><Surligne texte={nomPersonne(p)} q={q} /></b>
                    <span>{[p.numero_membre, p.age != null ? `${p.age} ans` : '', p.ville, p.est_membre ? '' : 'sans compte', mineur(p) ? 'Mineur · contacter le parent' : telLisible(p.telephone)].filter(Boolean).join(' · ')}</span>
                    {p.dossiers_total > 0 && <em>{p.dossiers_ouverts > 0 ? `${p.dossiers_ouverts} dossier${p.dossiers_ouverts > 1 ? 's' : ''} en cours` : `${p.dossiers_total} dossier${p.dossiers_total > 1 ? 's' : ''}`}</em>}
                  </button>))}
        </div>)}
    </div>
  );
}
