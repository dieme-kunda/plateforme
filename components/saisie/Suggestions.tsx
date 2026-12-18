'use client';
// Saisie avec suggestions (comme Google) : villes, adresses, écoles, départements.
// Sources publiques et gratuites, appelées depuis le navigateur. Si une source ne répond pas,
// le champ reste un champ texte ordinaire : rien n'est bloqué.
import { useEffect, useId, useRef, useState } from 'react';
import { DEPARTEMENTS_AUTRES, DEPARTEMENTS_IDF, DEPT_HORS_FRANCE } from '@/lib/departements';

export type Suggestion = { cle: string; titre: string; detail?: string; valeur: string; donnees?: Record<string, string> };

const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

type Props = {
  valeur: string; onChange: (v: string) => void; onChoisir?: (s: Suggestion) => void;
  chercher: (q: string, signal: AbortSignal) => Promise<Suggestion[]>;
  min?: number; placeholder?: string; maxLength?: number; autoComplete?: string; invalide?: boolean; label?: string; id?: string;
};

export function ChampSuggestions({ valeur, onChange, onChoisir, chercher, min = 2, placeholder, maxLength, autoComplete = 'off', invalide, label, id }: Props) {
  const [liste, setListe] = useState<Suggestion[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const choisi = useRef<string | null>(null);
  const tape = useRef(false);
  const idListe = useId();

  useEffect(() => {
    const q = valeur.trim();
    if (!tape.current || q.length < min || q === choisi.current) { setListe([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      chercher(q, ctrl.signal).then((l) => { setListe(l); setActif(-1); setOuvert(true); }).catch(() => { /* source indisponible : champ libre */ });
    }, 220);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [valeur, min, chercher]);

  const choisir = (s: Suggestion) => {
    choisi.current = s.valeur; tape.current = false;
    onChange(s.valeur); onChoisir?.(s); setListe([]); setOuvert(false);
  };
  const montre = ouvert && liste.length > 0;
  return (
    <div className="sug">
      <input id={id} className="input" value={valeur} placeholder={placeholder} maxLength={maxLength} autoComplete={autoComplete} aria-label={label}
        role="combobox" aria-expanded={montre} aria-controls={idListe} aria-autocomplete="list" aria-invalid={invalide || undefined}
        aria-activedescendant={montre && actif >= 0 ? `${idListe}-${actif}` : undefined}
        onChange={(e) => { tape.current = true; choisi.current = null; onChange(e.target.value); }}
        onFocus={() => liste.length && setOuvert(true)}
        onBlur={() => setTimeout(() => setOuvert(false), 150)}
        onKeyDown={(e) => {
          if (!montre) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActif((a) => Math.min(a + 1, liste.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); choisir(liste[actif]); }
          else if (e.key === 'Escape') setOuvert(false);
        }} />
      {montre && (
        <ul className="sug-liste" id={idListe} role="listbox">
          {liste.map((s, i) => (
            <li key={s.cle} id={`${idListe}-${i}`} role="option" aria-selected={i === actif}
              onMouseDown={(e) => { e.preventDefault(); choisir(s); }}>
              <b>{s.titre}</b>{s.detail && <small>{s.detail}</small>}
            </li>))}
        </ul>)}
    </div>
  );
}

/* ---------- Sources ---------- */

const json = async (url: string, signal: AbortSignal) => { const r = await fetch(url, { signal }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };

/** Communes françaises (API Découpage administratif, geo.api.gouv.fr), les plus peuplées d'abord. */
export async function chercherVilles(q: string, signal: AbortSignal): Promise<Suggestion[]> {
  const cp = /^\d{5}$/.test(q);
  const url = `https://geo.api.gouv.fr/communes?${cp ? `codePostal=${q}` : `nom=${encodeURIComponent(q)}&boost=population`}&fields=nom,code,codesPostaux,codeDepartement,departement&limit=7`;
  const l = (await json(url, signal)) as any[];
  return l.map((c) => ({
    cle: c.code, titre: c.nom, valeur: c.nom,
    detail: [c.codesPostaux?.[0], c.departement?.nom ?? c.codeDepartement].filter(Boolean).join(' · '),
    donnees: { departement: c.codeDepartement ?? '', code_postal: c.codesPostaux?.[0] ?? '', insee: c.code },
  }));
}

/** Adresses (Base Adresse Nationale, Géoplateforme IGN). */
export async function chercherAdresses(q: string, signal: AbortSignal): Promise<Suggestion[]> {
  if (q.length < 4) return [];
  const g = await json(`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&autocomplete=1&limit=6`, signal);
  return ((g?.features ?? []) as any[]).map((f) => {
    const p = f.properties ?? {};
    return {
      cle: p.id ?? p.label, titre: p.name ?? p.label, valeur: p.label,
      detail: [p.postcode, p.city].filter(Boolean).join(' '),
      donnees: { ville: p.city ?? '', code_postal: p.postcode ?? '', departement: String(p.context ?? '').split(',')[0]?.trim() ?? '',
        lat: String(f.geometry?.coordinates?.[1] ?? ''), lon: String(f.geometry?.coordinates?.[0] ?? '') },
    };
  });
}

/** Écoles, collèges, lycées (Annuaire de l'Éducation nationale, data.education.gouv.fr). */
export function chercherEcoles(dept?: string | null) {
  return async (q: string, signal: AbortSignal): Promise<Suggestion[]> => {
    const mots = sansAccent(q).replace(/["\\]/g, ' ').split(/\s+/).filter((m) => m.length > 1).slice(0, 4);
    if (!mots.length) return [];
    const conds = [`search(nom_etablissement, "${mots.join(' ')}")`];
    if (dept && /^\d[\dAB]$/.test(dept)) conds.push(`startswith(code_postal, "${dept}")`);
    const url = `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/records?select=identifiant_de_l_etablissement,nom_etablissement,type_etablissement,nom_commune,code_postal&where=${encodeURIComponent(conds.join(' and '))}&limit=8`;
    const r = await json(url, signal);
    return ((r?.results ?? []) as any[]).map((e) => ({
      cle: e.identifiant_de_l_etablissement ?? `${e.nom_etablissement}-${e.code_postal}`,
      titre: e.nom_etablissement, valeur: `${e.nom_etablissement}, ${e.nom_commune}`,
      detail: [e.type_etablissement, e.code_postal, e.nom_commune].filter(Boolean).join(' · '),
      donnees: { ville: e.nom_commune ?? '', uai: e.identifiant_de_l_etablissement ?? '' },
    }));
  };
}

const TOUS_DEPTS = [...DEPARTEMENTS_IDF, ...DEPARTEMENTS_AUTRES, DEPT_HORS_FRANCE];
/** Départements : par numéro (93) ou par nom (seine). Liste locale, instantanée. */
export async function chercherDepartements(q: string): Promise<Suggestion[]> {
  const s = sansAccent(q).replace(/^0(?=\d$)/, '');
  return TOUS_DEPTS
    .filter(([c, n]) => c.toLowerCase().startsWith(s) || c.replace(/^0/, '').startsWith(s) || sansAccent(n).includes(s) || sansAccent(n).replace(/[-’']/g, ' ').includes(s))
    .slice(0, 8).map(([c, n]) => ({ cle: c, titre: `${c} · ${n}`, valeur: `${c} · ${n}`, donnees: { code: c } }));
}

/** Champ département : on tape « 93 » ou « Seine », on choisit dans la liste. */
export function ChampDepartement({ code, onChange, placeholder = 'Tapez un numéro ou un nom : 93, Essonne…', label = 'Département' }: { code: string; onChange: (c: string) => void; placeholder?: string; label?: string }) {
  const nom = TOUS_DEPTS.find(([c]) => c === code);
  const [texte, setTexte] = useState(nom ? `${nom[0]} · ${nom[1]}` : '');
  useEffect(() => { const n = TOUS_DEPTS.find(([c]) => c === code); setTexte(n ? `${n[0]} · ${n[1]}` : ''); }, [code]);
  return <ChampSuggestions valeur={texte} min={1} label={label} placeholder={placeholder} chercher={chercherDepartements}
    onChange={(v) => { setTexte(v); if (!v.trim()) onChange(''); }} onChoisir={(s) => onChange(s.donnees?.code ?? '')} />;
}
