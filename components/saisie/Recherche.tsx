'use client';
// Un seul point d'entrée pour chercher pendant la saisie : <Recherche type="ville|village|langue|metier|…">.
// Construit sur ChampSuggestions (combobox clavier + toucher, annonce au lecteur d'écran).
// Règles : jamais de blocage (source muette = champ texte ordinaire) ; texte hors liste accepté quand `libre` ;
// listes qui apprennent : ce qui est gardé hors liste est noté (noter_valeur) pour que le bureau le valide
// dans « Listes à enrichir ». Si la base n'a pas encore les nouvelles fonctions, repli local sans erreur.
import { useId, useMemo } from 'react';
import { createClient } from '@/lib/supabase/client';
import { chercherPaysListe } from '@/lib/pays';
import { chercherClassesListe } from '@/lib/classes';
import {
  ChampSuggestions, chercherAdresses, chercherDepartements, chercherEcoles, chercherEntreprises, chercherFormations, chercherMetiers, chercherVilles, type Suggestion,
} from './Suggestions';
import './saisie.css';

export type TypeRecherche =
  | 'ville' | 'adresse' | 'departement' | 'pays' | 'village' | 'pays_ou_village' | 'langue' | 'variante_joola'
  | 'metier' | 'ecole' | 'formation' | 'classe' | 'bailleur' | 'structure' | 'hopital' | 'lieu_activite' | 'fournisseur' | 'service_exterieur'
  | 'membre_famille' | 'parrain';
type Source = (q: string, signal?: AbortSignal) => Promise<Suggestion[]>;

const sb = () => createClient();
export const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const cle = (s: string) => sansAccent(s).replace(/[^a-z0-9]/g, '');
/** La base n'a pas (encore) cette fonction : on se replie sans rien montrer. */
export const fonctionAbsente = (e: any) => !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist|schema cache/i.test(String(e.message ?? '')));

/* ---------------------------------------------------------------- Langues (ref_langues, lecture filtrée par la base) */
export type Langue = { code: string; libelle: string; parent?: string | null; valide?: boolean; ordre?: number };
let cacheLangues: Promise<Langue[]> | null = null;
/** Langues lisibles par la personne : validées + ses propositions (la base filtre). `*` : marche avant et après la migration. */
export function chargerLangues(): Promise<Langue[]> {
  if (!cacheLangues) cacheLangues = Promise.resolve(sb().from('ref_langues').select('*').order('ordre')).then(({ data, error }) => {
    if (error) { cacheLangues = null; return []; }
    return (data ?? []) as Langue[];
  });
  return cacheLangues;
}
export function oublierLangues() { cacheLangues = null; }
const libelleSeul = (l: string) => l.replace(/\s*\(.*\)\s*$/, '');

export async function chercherLangues(q: string): Promise<Suggestion[]> {
  const { data, error } = await sb().rpc('chercher_langues', { q, n: 8 });
  if (!error) return ((data ?? []) as any[]).map((l) => ({
    cle: l.code, titre: l.libelle, valeur: l.libelle,
    detail: [l.parent_libelle ? `Forme du ${libelleSeul(l.parent_libelle)}` : '', l.valide === false ? 'En attente de vérification' : ''].filter(Boolean).join(' · ') || undefined,
    donnees: { code: l.code },
  }));
  // Repli (base sans chercher_langues) : recherche locale dans ref_langues
  const k = sansAccent(q);
  return (await chargerLangues()).filter((l) => l.code !== 'autre' && sansAccent(l.libelle).includes(k)).slice(0, 8)
    .map((l) => ({ cle: l.code, titre: l.libelle, valeur: l.libelle, donnees: { code: l.code } }));
}
/** Parlers joola (langues filles de « joola »). Repli : liste écrite ici (à faire relire par le pôle Culture). */
const PARLERS_REPLI = ['Fogny', 'Kasa', 'Buluf', 'Karon', 'Kwatay', 'Eegimaa (banjal)', 'Gusilay', 'Keerak', 'Mlomp', 'Huluf (ayun)'];
export async function chercherParlers(q: string): Promise<Suggestion[]> {
  const l = (await chargerLangues()).filter((x) => x.parent === 'joola');
  const noms = l.length ? l.map((x) => x.libelle) : PARLERS_REPLI.map((p) => `Joola ${p.toLowerCase()}`);
  const k = sansAccent(q);
  return noms.filter((n) => !k || sansAccent(n).includes(k)).slice(0, 10).map((n) => ({ cle: n, titre: n, valeur: n }));
}

/* ---------------------------------------------------------------- Villages */
export type Village = { id: number; nom: string; commune: string | null; region?: string | null; pays?: string | null; valide: boolean; familles: number; proche: boolean };
export type Lieu = { pays: string | null; region: string | null };
/** « Casamance », « Guinée-Bissau · Cacheu », « Sénégal »… ; base ancienne (sans pays) : « Casamance » pour un village validé. */
export function lieuDe(v: Pick<Village, 'region' | 'pays' | 'valide'>): string {
  if (v.region === undefined && v.pays === undefined) return v.valide ? 'Casamance' : '';
  if (v.pays === 'Sénégal') return v.region || 'Sénégal';
  return [v.pays, v.region].filter(Boolean).join(' · ');
}
export async function chercherVillagesRpc(q: string, n = 6): Promise<Village[]> {
  const { data, error } = await sb().rpc('chercher_villages', { q, n });
  if (error) throw error;
  return (data ?? []) as Village[];
}
async function sourceVillages(q: string): Promise<Suggestion[]> {
  return (await chercherVillagesRpc(q, 6)).map((v) => ({
    cle: `v${v.id}`, titre: v.nom, valeur: v.nom,
    detail: [v.commune, lieuDe(v), v.familles ? `${v.familles} famille${v.familles > 1 ? 's' : ''}` : '', v.valide ? '' : 'en attente de vérification'].filter(Boolean).join(' · ') || undefined,
    donnees: { id: String(v.id) },
  }));
}
/** Proposer un village (saisie libre) avec son pays et sa région ; repli sur l'ancien appel si la base n'a pas encore p_pays. */
export async function proposerVillage(nom: string, lieu?: Lieu | null, commune?: string | null): Promise<{ id: number | null; error?: any }> {
  const n = nom.trim();
  if (!n) return { id: null };
  const c = sb();
  const r = await c.rpc('proposer_village', { p_nom: n, p_commune: commune ?? null, p_pays: lieu?.pays ?? null, p_region: lieu?.region ?? null });
  if (!r.error) return { id: r.data as number };
  if (!fonctionAbsente(r.error)) return { id: null, error: r.error };
  const v = await c.rpc('proposer_village', { p_nom: n, p_commune: commune ?? null });
  return v.error ? { id: null, error: v.error } : { id: v.data as number };
}

/* ---------------------------------------------------------------- Autres listes qui apprennent (ref_valeurs) */
export const LISTES_NOTEES = ['metier', 'ecole', 'formation', 'bailleur', 'structure', 'hopital', 'lieu_activite', 'fournisseur', 'service_exterieur'] as const;
const listeNotee = (t: string) => (LISTES_NOTEES as readonly string[]).includes(t);
function chercherValeurs(liste: string): Source {
  return async (q) => {
    const { data, error } = await sb().rpc('chercher_valeurs', { p_liste: liste, q, n: 8 });
    if (error) return [];
    return ((data ?? []) as any[]).map((r) => ({ cle: `r${r.id}`, titre: r.libelle, valeur: r.libelle, detail: r.detail || (r.valide ? undefined : 'En attente de vérification') }));
  };
}
// Ce qui a été choisi dans une liste pendant la visite : inutile de le « noter ».
const choisis = new Map<string, Set<string>>();
export function retenirChoix(type: string, valeur: string) { if (!choisis.has(type)) choisis.set(type, new Set()); choisis.get(type)!.add(cle(valeur)); }
/** À appeler à l'enregistrement : si le texte n'a pas été pris dans la liste, il est proposé au bureau. Ne bloque jamais.
 *  Jamais depuis une question de guide (santé, juridique…) : le texte d'une demande reste dans la demande. */
export async function noterSiHorsListe(type: string, texte?: string | null, detail?: string | null) {
  const t = (texte ?? '').trim();
  if (!listeNotee(type) || t.length < 2 || t.length > 160 || choisis.get(type)?.has(cle(t))) return;
  try { await sb().rpc('noter_valeur', { p_liste: type, p_libelle: t, p_detail: detail ?? null }); retenirChoix(type, t); } catch { /* sans effet */ }
}

/* ---------------------------------------------------------------- Membres (seulement ce que la base laisse voir) */
export type ProcheMembre = { personne_id: string; profil_id: string; prenom: string | null; nom: string | null; lien: string; numero_membre: string; mineur: boolean };
export const LIBELLES_LIEN: Record<string, string> = {
  parent: 'parent', conjoint: 'conjoint', enfant: 'enfant', frere_soeur: 'frère ou sœur', grand_parent: 'grand-parent', oncle_tante: 'oncle ou tante', foyer: 'foyer',
};
let cacheProches: Promise<ProcheMembre[]> | null = null;
/** Mes proches déjà membres, reliés dans le fromager après accord (RPC mes_proches_membres). [] si la base ne l'a pas. */
export function chargerProchesMembres(): Promise<ProcheMembre[]> {
  if (!cacheProches) cacheProches = Promise.resolve(sb().rpc('mes_proches_membres')).then(({ data, error }) => {
    if (error) { if (!fonctionAbsente(error)) cacheProches = null; return []; }
    return (data ?? []) as ProcheMembre[];
  });
  return cacheProches;
}
async function sourceMembresFamille(q: string): Promise<Suggestion[]> {
  const k = sansAccent(q);
  return (await chargerProchesMembres()).filter((p) => sansAccent(`${p.prenom ?? ''} ${p.nom ?? ''}`).includes(k)).slice(0, 8)
    .map((p) => ({ cle: p.profil_id, titre: `${p.prenom ?? ''} ${p.nom ?? ''}`.trim(), valeur: `${p.prenom ?? ''} ${p.nom ?? ''}`.trim(),
      detail: LIBELLES_LIEN[p.lien] ?? p.lien, donnees: { numero: p.numero_membre, nom: p.nom ?? '', profil_id: p.profil_id } }));
}
/** Parrain : membres visibles au répertoire (prénom, initiale, ville) ; rien d'autre ne sort de la base. */
async function sourceParrain(q: string): Promise<Suggestion[]> {
  const { data, error } = await sb().rpc('chercher_parrain', { q });
  if (error) return [];
  return ((data ?? []) as any[]).map((p) => {
    const nom = `${p.prenom ?? ''}${p.initiale ? ` ${p.initiale}.` : ''}`.trim();
    return { cle: p.id, titre: nom, detail: p.ville || undefined, valeur: p.ville ? `${nom} (${p.ville})` : nom, donnees: { id: p.id } };
  });
}

/* ---------------------------------------------------------------- Table des sources */
const MIN: Partial<Record<TypeRecherche, number>> = { adresse: 3, departement: 1, pays: 1, ecole: 3, classe: 1, membre_famille: 1, parrain: 3, variante_joola: 1 };
const liste = (noms: string[], detail?: string) => noms.map((n) => ({ cle: n, titre: n, valeur: n, detail }));

export function sourceDe(type: TypeRecherche, opts: { departement?: string | null; niveau?: string | null } = {}): Source {
  switch (type) {
    case 'ville': return chercherVilles;
    case 'adresse': return chercherAdresses;
    case 'departement': return (q) => chercherDepartements(q);
    case 'pays': return async (q) => liste(chercherPaysListe(q));
    case 'village': return sourceVillages;
    case 'pays_ou_village': return async (q) => {
      const [v, p] = await Promise.all([sourceVillages(q).catch(() => []), Promise.resolve(liste(chercherPaysListe(q, 3), 'Pays'))]);
      return [...v, ...p.filter((x) => sansAccent(x.titre).includes(sansAccent(q)))];
    };
    case 'langue': return (q) => chercherLangues(q);
    case 'variante_joola': return (q) => chercherParlers(q);
    case 'metier': return async (q, s) => {
      // ROME d'abord (domaines larges puis métiers), puis ce que la famille a déjà ajouté et que le bureau a validé
      const [rome, appris] = await Promise.all([chercherMetiers(q, s).catch(() => []), chercherValeurs('metier')(q, s)]);
      const vus = new Set(rome.map((r) => cle(r.valeur)));
      return [...rome.slice(0, 6), ...appris.filter((a) => !vus.has(cle(a.valeur))).slice(0, 2), ...rome.slice(6)].slice(0, 8);
    };
    case 'ecole': return async (q, s) => {
      const [en, appris] = await Promise.all([chercherEcoles(opts.departement)(q, s).catch(() => []), chercherValeurs('ecole')(q, s)]);
      const vus = new Set(en.map((r) => cle(r.titre)));
      return [...en.slice(0, 7), ...appris.filter((a) => !vus.has(cle(a.valeur))).slice(0, 2), ...en.slice(7)].slice(0, 8);
    };
    case 'formation': return async (q, s) => {
      const [ref, appris] = await Promise.all([chercherFormations(opts.niveau)(q, s).catch(() => []), chercherValeurs('formation')(q, s)]);
      const vus = new Set(ref.map((r) => cle(r.valeur)));
      return [...ref.slice(0, 7), ...appris.filter((a) => !vus.has(cle(a.valeur))).slice(0, 2), ...ref.slice(7)].slice(0, 8);
    };
    case 'structure': return async (q, s) => {
      // d'abord ce que la famille a déjà noté et que le bureau a validé (liste qui apprend), puis les entreprises de France
      const [appris, entreprises] = await Promise.all([chercherValeurs('structure')(q, s), chercherEntreprises(q, s).catch(() => [])]);
      const vus = new Set(appris.map((a) => cle(a.valeur)));
      return [...appris.slice(0, 4), ...entreprises.filter((e) => !vus.has(cle(e.valeur)))].slice(0, 8);
    };
    case 'classe': return async (q) => liste(chercherClassesListe(q));
    case 'membre_famille': return sourceMembresFamille;
    case 'parrain': return sourceParrain;
    default: return chercherValeurs(type);
  }
}

/** Attribut « source » d'une question de guide → type de recherche (inconnu : null). */
const SOURCES_GUIDE: Record<string, TypeRecherche> = {
  ville: 'ville', adresse: 'adresse', village: 'village', metier: 'metier', ecole: 'ecole', formation: 'formation', bailleur: 'bailleur', structure: 'structure', hopital: 'hopital',
  classe: 'classe', membre_famille: 'membre_famille', variante_joola: 'variante_joola', pays_ou_village: 'pays_ou_village', pays: 'pays', langue: 'langue',
};
export const typeDeSource = (s?: string | null): TypeRecherche | null => (s && SOURCES_GUIDE[s]) || null;
/** Repli quand la question n'a pas de « source » en base : on devine d'après le libellé. */
export function typePourLibelle(label: string): TypeRecherche | null {
  const l = sansAccent(label);
  if (/adresse/.test(l) && !/mail|courriel|lien|site/.test(l)) return 'adresse';
  if (/filiere|formation|diplome|etudes/.test(l)) return 'formation';
  if (/metier|domaine|poste|profession|interet/.test(l)) return 'metier';
  if (/bailleur/.test(l)) return 'bailleur';
  if (/variante/.test(l)) return 'variante_joola';
  if (/senegal|village|region|pays/.test(l)) return 'pays_ou_village';
  if (/ville|commune|secteur geo|ou habite|lieu/.test(l)) return 'ville';
  if (/ecole|etablissement|lycee|college|universite/.test(l)) return 'ecole';
  return null;
}

const PLACEHOLDERS: Partial<Record<TypeRecherche, string>> = {
  ville: 'Tapez la ville ou le code postal', village: 'Tapez les premières lettres du village', pays: 'Tapez le pays',
  langue: 'Par exemple : lingala, soninké, arabe', metier: 'Par exemple : électricien, aide-soignante, commerce', ecole: 'Nom ou ville : collège Lens, lycée Jean Jaurès',
  formation: 'Par exemple : BTS MCO, licence de droit, CAP cuisine', adresse: 'Tapez le début : numéro, rue, ville',
  bailleur: 'Par exemple : Paris Habitat, 3F', structure: 'Nom de l’entreprise ou de l’organisme (3 lettres suffisent)', classe: 'Par exemple : CM2, 3e, BTS',
  membre_famille: 'Tapez son prénom', parrain: 'Tapez son prénom et son nom (3 lettres suffisent)', pays_ou_village: 'Village, ville ou région',
  variante_joola: 'Par exemple : fogny, kasa, buluf',
};

/** Champ de saisie avec recherche. `label` = nom lu par le lecteur d'écran (le libellé visible est en général posé par <Champ>). */
export default function Recherche({ type, valeur, onChange, onChoisir, label, id, placeholder, invalide, libre = true, departement, niveau, maxLength = 160, autoComplete, indice }: {
  type: TypeRecherche; valeur: string; onChange: (v: string) => void; onChoisir?: (s: Suggestion) => void;
  label?: string; id?: string; placeholder?: string; invalide?: boolean;
  /** texte hors liste accepté (défaut) ; false : on affiche seulement qu'il faut choisir dans la liste */
  libre?: boolean; departement?: string | null; niveau?: string | null; maxLength?: number; autoComplete?: string;
  /** texte d'aide sous le champ ; par défaut, pour une saisie libre : « Pas dans la liste ? Gardez ce que vous avez écrit. » */
  indice?: string | false;
}) {
  const uid = useId().replace(/:/g, '');
  const chercher = useMemo(() => sourceDe(type, { departement, niveau }), [type, departement, niveau]);
  const aide = indice === false ? '' : indice ?? (libre ? 'Pas dans la liste ? Gardez ce que vous avez écrit.' : 'Choisissez dans la liste.');
  return (
    <div className="rch">
      <ChampSuggestions id={id} valeur={valeur} onChange={onChange} chercher={chercher} min={MIN[type] ?? 2} label={label}
        placeholder={placeholder ?? PLACEHOLDERS[type]} invalide={invalide} maxLength={maxLength} autoComplete={autoComplete}
        decrit={aide ? `${uid}-a` : undefined}
        onChoisir={(s) => { retenirChoix(type, s.valeur); onChoisir?.(s); }} />
      {aide && <small id={`${uid}-a`} className="rch-aide">{aide}</small>}
    </div>
  );
}
