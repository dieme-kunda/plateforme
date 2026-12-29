'use client';
// Saisie avec suggestions (comme Google ou un GPS) : villes, adresses, écoles, formations, métiers, départements.
// Sources publiques et gratuites, interrogées par notre serveur (/api/referentiels). Si une source ne répond pas,
// le champ reste un champ texte ordinaire : rien n'est bloqué.
import { useEffect, useId, useRef, useState } from 'react';
import { DEPARTEMENTS_AUTRES, DEPARTEMENTS_IDF, DEPT_HORS_FRANCE } from '@/lib/departements';
import './saisie.css';

import { sansAccent, type Suggestion } from '@/lib/referentiels/texte';
export type { Suggestion };

type Props = {
  valeur: string; onChange: (v: string) => void; onChoisir?: (s: Suggestion) => void;
  chercher: (q: string, signal?: AbortSignal) => Promise<Suggestion[]>;
  min?: number; placeholder?: string; maxLength?: number; autoComplete?: string; invalide?: boolean; label?: string; id?: string;
  /** id d'un texte d'aide lu par le lecteur d'écran (aria-describedby) */
  decrit?: string; inputMode?: 'text' | 'search' | 'numeric';
};

export function ChampSuggestions({ valeur, onChange, onChoisir, chercher, min = 2, placeholder, maxLength, autoComplete = 'off', invalide, label, id, decrit, inputMode }: Props) {
  const [liste, setListe] = useState<Suggestion[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const choisi = useRef<string | null>(null);
  const tape = useRef(false);
  const idListe = useId();
  // la source peut être recréée à chaque rendu (chercherEcoles(dept)…) : on lit toujours la dernière, sans relancer la recherche
  const source = useRef(chercher);
  source.current = chercher;
  const [rien, setRien] = useState(false);

  useEffect(() => {
    const q = valeur.trim();
    setRien(false);
    if (!tape.current || q.length < min || q === choisi.current) { setListe([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      source.current(q, ctrl.signal).then((l) => { if (ctrl.signal.aborted) return; setListe(l); setActif(-1); setOuvert(true); setRien(!l.length); })
        .catch(() => { /* source indisponible : champ libre */ });
    }, 220);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [valeur, min]);

  const choisir = (s: Suggestion) => {
    choisi.current = s.valeur; tape.current = false;
    onChange(s.valeur); onChoisir?.(s); setListe([]); setOuvert(false);
  };
  const montre = ouvert && liste.length > 0;
  return (
    <div className="sug">
      <input id={id} className="input" value={valeur} placeholder={placeholder} maxLength={maxLength} autoComplete={autoComplete} aria-label={label}
        aria-describedby={decrit} inputMode={inputMode} autoCorrect="off" spellCheck={false}
        role="combobox" aria-expanded={montre} aria-controls={montre ? idListe : undefined} aria-autocomplete="list" aria-invalid={invalide || undefined}
        aria-activedescendant={montre && actif >= 0 ? `${idListe}-${actif}` : undefined}
        onChange={(e) => { tape.current = true; choisi.current = null; onChange(e.target.value); }}
        onFocus={() => liste.length && setOuvert(true)}
        onBlur={() => setTimeout(() => setOuvert(false), 150)}
        onKeyDown={(e) => {
          // liste fermée (Échap, sortie du champ) : la flèche bas la rouvre
          if (!montre) { if (e.key === 'ArrowDown' && liste.length) { e.preventDefault(); setOuvert(true); setActif(0); } return; }
          if (e.key === 'ArrowDown') { e.preventDefault(); setActif((a) => Math.min(a + 1, liste.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); choisir(liste[actif]); }
          else if (e.key === 'Escape') setOuvert(false);
        }} />
      <span className="sr" aria-live="polite">{montre ? `${liste.length} suggestion${liste.length > 1 ? 's' : ''}, flèches pour choisir` : rien ? 'Aucune suggestion : ce que vous avez écrit sera gardé.' : ''}</span>
      {montre && (
        <ul className="sug-liste" id={idListe} role="listbox" aria-label={label ? `Suggestions : ${label}` : 'Suggestions'}>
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
// Toutes passent par notre serveur (/api/referentiels) : il interroge les services publics, garde en mémoire les
// recherches courantes et ne leur transmet que le texte tapé. Voir app/api/referentiels/route.ts.

type Source = (q: string, signal?: AbortSignal) => Promise<Suggestion[]>;
/** Adresse, établissement scolaire, formation, entreprise : peuvent concerner un enfant, un domicile ou un employeur, donc
 *  envoyés dans le corps d'un POST, jamais dans une URL (journaux d'accès, caches, historique). Villes et métiers : GET, mis en cache. */
const EN_POST = new Set(['adresse', 'etablissement', 'formation', 'entreprise']);
/** Numéro tiré au hasard à l'ouverture de la page, sans lien avec la personne : il donne à chaque téléphone sa propre
 *  limite de recherches, même quand plusieurs partagent le Wi-Fi d'une salle (forum). Il change à chaque visite. */
const APPAREIL = Math.random().toString(36).slice(2, 12);
async function referentiel(t: string, q: string, signal?: AbortSignal, extra: Record<string, string | null | undefined> = {}): Promise<Suggestion[]> {
  const champs: Record<string, string> = { t, q };
  for (const [k, v] of Object.entries(extra)) if (v) champs[k] = v;
  const r = EN_POST.has(t)
    ? await fetch('/api/referentiels', { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-Appareil': APPAREIL }, body: JSON.stringify(champs), cache: 'no-store' })
    : await fetch(`/api/referentiels?${new URLSearchParams(champs)}`, { signal, headers: { 'X-Appareil': APPAREIL } });
  if (!r.ok) throw new Error(String(r.status));
  const j = await r.json();
  return Array.isArray(j?.items) ? (j.items as Suggestion[]) : [];
}

/** Villes : communes de France (code postal accepté : « 62300 ») et lieux du Sénégal, de Gambie, de Guinée-Bissau. */
export const chercherVilles: Source = (q, signal) => referentiel('commune', q, signal);

/** Adresses de France comme un GPS (Base Adresse Nationale) : numéro et rue, code postal et ville remplis au choix. */
export const chercherAdresses: Source = (q, signal) => (q.trim().length < 3 ? Promise.resolve([]) : referentiel('adresse', q, signal));

/** Écoles, collèges, lycées (Annuaire de l'Éducation nationale) et établissements du supérieur (Parcoursup).
 *  Le nom, le type ou la ville suffisent : « collège Lens », « lycée Jean Jaurès Montreuil », « IUT Saint-Denis ».
 *  `dept` : ceux du département passent d'abord, sans cacher les autres (un enfant peut étudier ailleurs). */
export function chercherEcoles(dept?: string | null): Source {
  return (q, signal) => referentiel('etablissement', q, signal, { dep: dept });
}

/** Études, filières et diplômes : liste de la maison + formations de Parcoursup. `niveau` (BTS, BUT, Licence…) passe d'abord. */
export function chercherFormations(niveau?: string | null): Source {
  return (q, signal) => referentiel('formation', q, signal, { niveau });
}

/** Entreprises et organismes de France (API Recherche d'entreprises) : nom et commune seulement, jamais les dirigeants.
 *  3 lettres au moins ; saisie libre toujours possible (association, employeur à l'étranger…). */
export const chercherEntreprises: Source = (q, signal) => (q.trim().length < 3 ? Promise.resolve([]) : referentiel('entreprise', q, signal));

/** Métiers (ROME 4.0, plus de 14 000 appellations) et domaines larges (« Commerce, vente… » avant les métiers précis). */
export const chercherMetiers: Source = (q, signal) => referentiel('metier', q, signal);
/** Même recherche pour trouver des offres : sans les situations (étudiant, retraité…), qui ne sont pas des métiers. */
export const chercherMetiersEmploi: Source = async (q, signal) => (await chercherMetiers(q, signal)).filter((s) => s.donnees?.type !== 'situation');

const ecolesPartout: Source = (q, signal) => chercherEcoles()(q, signal);
/** La bonne source de suggestions pour une question libre, d'après son libellé. */
export function sourcePourLibelle(label: string): Source | null {
  const l = sansAccent(label);
  if (/adresse/.test(l) && !/mail|courriel|lien|site/.test(l)) return chercherAdresses;
  if (/filiere|formation|diplome|etudes/.test(l)) return chercherFormations();
  if (/metier|domaine|poste|profession|interet/.test(l)) return chercherMetiers;
  if (/senegal|village|region|pays/.test(l)) return null; // voir typePourLibelle (Recherche.tsx)
  if (/ville|commune|secteur geo|ou habite|lieu/.test(l)) return chercherVilles;
  if (/ecole|etablissement|lycee|college|universite/.test(l)) return ecolesPartout;
  return null;
}

/* ---------- Adresse comme un GPS ---------- */
export type AdresseChoisie = { adresse: string; rue: string; code_postal: string; ville: string; departement: string; insee: string; lat: string; lon: string };

/** Adresse : on tape le début (« 12 rue de la Ré… »), on choisit, et le code postal et la ville se remplissent.
 *  Avec les champs « Code postal » et « Ville » (onCodePostal, onVille), le premier champ ne garde que le numéro et la rue.
 *  Tout reste modifiable à la main ; une adresse hors de France s'écrit librement. */
export function ChampAdresse({ valeur, onChange, onChoisir, label = 'Adresse', placeholder = 'Tapez le début : numéro, rue, ville', maxLength = 200, id, invalide, codePostal, ville, onCodePostal, onVille }: {
  valeur: string; onChange: (v: string) => void; onChoisir?: (a: AdresseChoisie) => void; label?: string; placeholder?: string; maxLength?: number;
  id?: string; invalide?: boolean;
  /** si donnés : deux champs « Code postal » et « Ville » affichés sous l'adresse, remplis au choix */
  codePostal?: string; ville?: string; onCodePostal?: (v: string) => void; onVille?: (v: string) => void;
}) {
  const uid = useId().replace(/:/g, '');
  const avecDetail = onCodePostal !== undefined && onVille !== undefined;
  const [annonce, setAnnonce] = useState('');
  return (
    <div className="adr">
      <ChampSuggestions id={id ?? `${uid}-a`} valeur={valeur} onChange={(v) => { setAnnonce(''); onChange(v); }} chercher={chercherAdresses} min={3} label={label}
        placeholder={placeholder} maxLength={maxLength} autoComplete="street-address" invalide={invalide} decrit={`${uid}-i`}
        onChoisir={(s) => {
          const d = s.donnees ?? {};
          const a: AdresseChoisie = { adresse: s.valeur, rue: d.rue ?? '', code_postal: d.code_postal ?? '', ville: d.ville ?? '', departement: d.departement ?? '', insee: d.insee ?? '', lat: d.lat ?? '', lon: d.lon ?? '' };
          // champs séparés : numéro et rue seuls dans le premier champ (le code postal et la ville ont le leur)
          if (avecDetail) { if (a.rue) onChange(a.rue); onCodePostal!(a.code_postal); onVille!(a.ville); }
          onChoisir?.(a);
          setAnnonce(a.code_postal || a.ville ? `Code postal ${a.code_postal} et ville ${a.ville} remplis.` : '');
        }} />
      <small id={`${uid}-i`} className="rch-aide">Adresses de France proposées pendant la frappe. Ailleurs, écrivez-la simplement.</small>
      <span className="sr" aria-live="polite">{annonce}</span>
      {avecDetail && (
        <div className="adr-detail">
          <label className="champ" htmlFor={`${uid}-cp`}><span>Code postal</span>
            <input id={`${uid}-cp`} className="input" inputMode="numeric" autoComplete="postal-code" maxLength={10} value={codePostal ?? ''} onChange={(e) => onCodePostal!(e.target.value)} /></label>
          <label className="champ" htmlFor={`${uid}-v`}><span>Ville</span>
            <input id={`${uid}-v`} className="input" autoComplete="address-level2" maxLength={80} value={ville ?? ''} onChange={(e) => onVille!(e.target.value)} /></label>
        </div>)}
    </div>
  );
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
