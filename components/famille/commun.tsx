'use client';
/* =====================================================================
   Diémé Kunda — briques communes « famille »
   (utilisées par app/bienvenue, Famille, Arbre, Repertoire)
   Toutes les écritures passent par les RPC de la migration famille.
   ===================================================================== */
import { ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import ChoixVillage from '@/components/ChoixVillage';
import './famille.css';
import { AvisDoublon, chercherDoublons, signalerChangementFamille, type Doublon } from './Doublons';

/* ---------- Types renvoyés par ma_fiche_famille() / arbre() ---------- */
export type Personne = {
  id: string;
  photo?: string | null;
  prenom?: string | null; nom?: string | null; sexe?: 'F' | 'M' | null;
  date_naissance?: string | null; annee_naissance?: number | null;
  village_id?: number | null; village?: string | null;
  pays_residence?: string | null; annee_arrivee_france?: number | null;
  decede?: boolean; date_deces?: string | null; annee_deces?: number | null;
  origine?: 'joola' | 'autre' | null; origine_precision?: string | null;
  visibilite?: 'foyer' | 'membres'; est_membre?: boolean; mineur?: boolean; modifiable?: boolean;
  /** Déclaré par la personne qui ajoute la fiche quand l'âge est inconnu (colonne personnes.mineur_declare). */
  mineur_declare?: boolean | null;
  niveau?: 'complet' | 'defunt' | 'membres' | 'mineur' | 'masque'; generation?: number; masque?: boolean;
  qualite?: string | null; lien_id?: string; demi?: boolean; role?: string; enfant_id?: string;
  /** Fratrie (vague 5) : prénoms des parents en commun (« par Famara »). Enfants du conjoint : enfant d'une coépouse, autre parent. */
  par?: string | null; coepouse?: boolean; parent_prenom?: string | null; autre_parent_prenom?: string | null;
  /* Famille V3 */
  nom_usage?: string | null; telephone?: string | null; email?: string | null; ville?: string | null;
  activite?: Activite | null; metier?: string | null; logement?: Logement | null;
  /** Diplôme ou formation (adulte) : renvoyé seulement à la famille qui gère la fiche ; vu aussi des pôles Éducation et Entrepreneuriat. */
  formation?: string | null;
  classe?: string | null; etablissement?: string | null; besoins_codes?: string[] | null;
  village2_id?: number | null; village2?: string | null; village2_type?: TypeVillage2 | null;
  notes?: string | null; cote_mere?: string | null;
};
export type Activite = 'en_activite' | 'retraite' | 'etudiant' | 'scolarise' | 'recherche_emploi' | 'au_foyer' | 'autre';
export type Logement = 'proprietaire' | 'locataire' | 'heberge' | 'autre';
export type TypeVillage2 = 'maternel' | 'origine' | 'alliance' | 'autre';

/* ---------- Famille V3 : listes de choix ---------- */
export const ACTIVITES: [Activite, string][] = [
  ['en_activite', 'En activité'], ['retraite', 'À la retraite'], ['etudiant', 'Étudiant(e)'], ['scolarise', 'À l’école'],
  ['recherche_emploi', 'Cherche un emploi'], ['au_foyer', 'Au foyer'], ['autre', 'Autre'],
];
export const LOGEMENTS: [Logement, string][] = [['proprietaire', 'Propriétaire'], ['locataire', 'Locataire'], ['heberge', 'Hébergé(e)'], ['autre', 'Autre']];
export const BESOINS: [string, string][] = [
  ['soutien_scolaire', 'Soutien scolaire'], ['orientation', 'Orientation'], ['stage_alternance', 'Stage ou alternance'],
  ['activites', 'Activités et sorties'], ['garde', 'Garde d’enfant'], ['handicap', 'Handicap, TDAH ou DYS'], ['autre', 'Autre besoin'],
];
export const TYPES_VILLAGE2: Record<string, string> = { maternel: 'village de la mère', origine: 'village d’origine', alliance: 'autre village', autre: 'autre village' };
export const libActivite = (a?: string | null) => ACTIVITES.find(([k]) => k === a)?.[1] ?? '';

/** Nom affiché : le nom d'épouse s'il existe, sinon le nom de naissance. */
export const nomAffiche = (p?: Partial<Personne> | null) => [p?.prenom, p?.nom_usage || p?.nom].filter(Boolean).join(' ');
/** « née Badji » quand un nom d'épouse est renseigné. */
export const neeTexte = (p?: Partial<Personne> | null) =>
  p?.nom_usage && p?.nom && p.nom.trim().toLowerCase() !== p.nom_usage.trim().toLowerCase() ? `${p.sexe === 'M' ? 'né' : 'née'} ${p.nom}` : '';

/** Ce qui manque à la fiche d'un proche vivant (pour « Compléter ma fiche »). */
export function manquesPersonne(p?: Personne | null): string[] {
  if (!p || p.decede || p.niveau === 'masque' || p.est_membre || p.modifiable === false) return [];
  const m: string[] = [];
  if (!p.activite) m.push('situation');
  if (!p.village_id) m.push('village');
  // famille_proches (28/12) : jamais de relance pour le téléphone ou l'e-mail d'un proche (seulement avec son accord)
  return m;
}
export type Rattachement = { id: string; de?: string; vers?: string; relation: string; message?: string | null; statut: string; le: string;
  /** Vague 5 (P27-2) : qui c'est — la fiche déjà dans mon fromager, nos enfants en commun, le sexe pour les accords. */
  sexe?: 'F' | 'M' | null; prenom?: string | null; deja?: { id: string; prenom: string | null; ajoutee_le: string | null } | null; enfants_communs?: number };
export type Fiche = {
  moi: Personne; parents: Personne[]; grands_parents: Personne[]; conjoints: Personne[];
  enfants: Personne[]; fratrie: Personne[];
  foyer: { id: string; membres: Personne[] } | null;
  rattachements: { recues: Rattachement[]; envoyees: Rattachement[] };
};

export const sbClient = () => createClient();

/* ---------- Vague 5 (P17-2, P13-1) : père et mère par les liens de parenté, jamais par le sexe seul ----------
   Un parent qui a répondu « Je préfère ne pas répondre » n'a pas de sexe : il reste « Mon parent », compte parmi les deux
   parents de naissance, et ouvre la fratrie comme les autres. */
const deNaissance = (p: Personne) => !p.qualite || p.qualite === 'naissance';
export function placerParents(parents: Personne[] | null | undefined) {
  const tous = (parents ?? []).filter(deNaissance);
  const pere = tous.find((p) => p.sexe === 'M');
  const mere = tous.find((p) => p.sexe === 'F');
  const neutres = tous.filter((p) => p !== pere && p !== mere && p.sexe !== 'M' && p.sexe !== 'F');
  const complet = tous.length >= 2;
  return {
    pere, mere, neutres, tous, complet,
    /** Il reste une place de père (ou de mère) : moins de deux parents de naissance et aucun parent de ce sexe. */
    peutAjouterPere: !complet && !pere, peutAjouterMere: !complet && !mere,
    /** Au moins un parent relié, quel que soit son sexe : la fratrie et la demi-fratrie s'ouvrent. */
    aUnParent: tous.length > 0 || (parents ?? []).length > 0,
  };
}
export const libParent = (p: Personne, moi = true) => {
  const base = p.sexe === 'M' ? (moi ? 'Mon père' : 'Son père') : p.sexe === 'F' ? (moi ? 'Ma mère' : 'Sa mère') : (moi ? 'Mon parent' : 'Son parent');
  // Vérification B3 : le conjoint d'un parent (lien « alliance ») n'est jamais « Ma mère » ; adoption, tutelle, enfant confié : dit tel quel
  switch (p.qualite) {
    case 'alliance': return p.sexe === 'F' ? 'Belle-mère' : p.sexe === 'M' ? 'Beau-père' : 'Conjoint de mon parent';
    case 'adoption': return p.sexe === 'F' ? `${base} adoptive` : p.sexe === 'M' ? `${base} adoptif` : `${base} adoptif`;
    case 'tutelle': return p.sexe === 'F' ? (moi ? 'Ma tutrice' : 'Sa tutrice') : (moi ? 'Mon tuteur' : 'Son tuteur');
    case 'confie': return moi ? `${base} (qui m’élève)` : `${base} (qui l’élève)`;
    default: return base;
  }
};
/** Accords : « né » / « née » / « né(e) » selon le sexe connu. */
export const accord = (p: Partial<Personne> | null | undefined, m: string, f: string, n?: string) => (p?.sexe === 'F' ? f : p?.sexe === 'M' ? m : (n ?? m));
/* ---------- Vague 5 (P02, P07, P27) : accords de genre, un seul endroit ----------
   `g(sexe)` rend les mots accordés au sexe connu ; sexe inconnu : la forme neutre (« il ou elle » n'apparaît jamais). */
export function g(sexe?: string | null, prenom?: string | null) {
  const F = sexe === 'F', M = sexe === 'M';
  const nom = prenom || 'cette personne';
  return {
    il: F ? 'elle' : M ? 'il' : nom, Il: F ? 'Elle' : M ? 'Il' : (prenom || 'Cette personne'),
    lui: F ? 'elle' : M ? 'lui' : nom, le: F ? 'la' : M ? 'le' : '',
    e: F ? 'e' : M ? '' : '(e)', ne: F ? 'née' : M ? 'né' : 'né(e)', decede: F ? 'décédée' : M ? 'décédé' : 'décédé(e)',
    /** « S'il s'inscrit » / « Si elle s'inscrit » / « Si Awa s'inscrit » */
    sIl: F ? 'si elle' : M ? 's’il' : `si ${nom}`, SIl: F ? 'Si elle' : M ? 'S’il' : `Si ${nom}`,
  };
}

/* ---------- P43-3 : une correction de naissance qui fait passer les 18 ans n'est jamais silencieuse ---------- */
const mineurPar = (date?: string | null, annee?: number | null) =>
  date ? estMineurDate(date) : annee ? annee >= new Date().getFullYear() - 18 : null;
/** Le texte de confirmation si la correction change la majorité (sinon null). La base prévient aussi le secrétariat et l'autre parent. */
export function confirmationMajorite(prenom: string | null | undefined, avant: { date?: string | null; annee?: number | null }, apres: { date?: string | null; annee?: number | null }) {
  const a = mineurPar(avant.date, avant.annee), b = mineurPar(apres.date || null, apres.annee ?? null);
  if (a === null || b === null || a === b) return null;
  const qui = prenom || 'Cette personne';
  return b
    ? `Avec cette date, ${qui} aura moins de 18 ans : sa fiche sera protégée comme celle d’un mineur. Le secrétariat et l’autre parent seront prévenus. Confirmer ?`
    : `Avec cette date, ${qui} aura 18 ans ou plus : ${qui} ne sera plus protégé(e) comme mineur(e) (photo, prix, sorties). Le secrétariat et l’autre parent seront prévenus. Confirmer ?`;
}

/* ---------- Messages d'erreur lisibles ---------- */
export function messageErreur(e: any): string {
  const m = String(e?.message ?? e ?? '');
  if (!m) return 'Une erreur est survenue. Réessayez dans un instant.';
  if (/Failed to fetch|NetworkError|network|fetch failed/i.test(m))
    return 'Nous n’avons pas pu enregistrer, la connexion a dû couper. Vos réponses sont gardées : touchez « Réessayer ».';
  if (/departement_chk/.test(m)) return 'Choisissez votre département dans la liste.';
  if (/metier_chk/.test(m)) return 'Le métier doit tenir en 80 caractères.';
  if (/formation_ch/.test(m)) return 'Le diplôme ou la formation doit tenir en 160 caractères.';
  if (/check constraint|invalid input syntax/i.test(m)) return 'Une information n’a pas le bon format. Vérifiez les champs.';
  if (/JWT|not authenticated|Non connecté/i.test(m)) return 'Votre session a expiré. Reconnectez-vous, vos réponses déjà enregistrées sont gardées.';
  // Refus de droits renvoyé brut par la base (« permission denied for … », « row-level security », code 42501 sans texte) :
  // jamais de jargon à l'écran. Les refus déjà rédigés en français par nos fonctions (même code 42501) restent affichés tels quels.
  if (/permission denied|row-level security|insufficient privilege/i.test(m) || (e?.code === '42501' && !/[àâçéèêëîïôûùüœ’]/i.test(m)))
    return 'Cet enregistrement n’a pas pu se faire. Réessayez ; si cela continue, écrivez à la maison (contactdiemekunda@gmail.com).';
  // Erreurs techniques de la base : jamais en anglais à l'écran (P16-2, P02/P07)
  if (/duplicate key|violates unique constraint|violates foreign key|null value in column|deadlock|could not serialize|syntax error|relation .* does not exist|function .* does not exist/i.test(m))
    return 'Cet enregistrement n’a pas pu se faire, à cause d’un souci technique de notre côté. Réessayez dans un instant ; si cela continue, écrivez à la maison (contactdiemekunda@gmail.com).';
  // Contrôle brut de la base (liens_controler) : jamais tel quel (P17-3)
  if (/déjà deux parents de naissance/.test(m))
    return 'Deux parents sont déjà reliés à cette personne dans le fromager. Si l’un d’eux n’est pas le bon, ouvrez sa fiche pour le corriger, ou écrivez au secrétariat.';
  return m;
}

/* ---------- Petites aides ---------- */
export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const anneeCourante = () => new Date().getFullYear();
export const nomComplet = (p?: Partial<Personne> | null) => [p?.prenom, p?.nom_usage || p?.nom].filter(Boolean).join(' ');
export const initiales = (prenom?: string | null, nom?: string | null) =>
  ((prenom?.trim()[0] ?? '') + (nom?.trim()[0] ?? '')).toUpperCase() || '·';
export function ageDe(dateIso?: string | null, annee?: number | null): number | null {
  if (dateIso) {
    const d = new Date(dateIso); if (isNaN(+d)) return null;
    const n = new Date(); let a = n.getFullYear() - d.getFullYear();
    if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
    return a;
  }
  return annee ? anneeCourante() - annee : null;
}
export const estMineurDate = (dateIso?: string | null) => { const a = ageDe(dateIso); return a !== null && a < 18; };
/** « 1920 – 1990 », « née en 1955 », « 9 ans » */
/** Mention sobre pour une personne qui nous a quittés (jamais de croix après le nom). */
export const decedeTexte = (p: Partial<Personne>) => (p.sexe === 'F' ? 'décédée' : p.sexe === 'M' ? 'décédé' : 'décédé(e)');
export function datesTexte(p: Partial<Personne>): string {
  const n = p.annee_naissance ?? (p.date_naissance ? new Date(p.date_naissance).getFullYear() : null);
  const d = p.annee_deces ?? (p.date_deces ? new Date(p.date_deces).getFullYear() : null);
  if (p.decede) return `${n ?? '?'} – ${d ?? '?'}`;
  if (p.date_naissance) { const a = ageDe(p.date_naissance); return a !== null ? `${a} an${a > 1 ? 's' : ''}` : ''; }
  if (n) return `${p.sexe === 'F' ? 'née' : p.sexe === 'M' ? 'né' : 'né(e)'} en ${n}`;
  return '';
}
export const QUALITES_ENFANT: Record<string, string> = { naissance: 'Né(e) de nous', adoption: 'Adopté(e)', confie: 'Enfant confié(e)', tutelle: 'Sous ma tutelle' };
export const QUALITES_COUPLE: Record<string, string> = { mariage: 'Mariés', union: 'En union', separes: 'Séparés', divorces: 'Divorcés' };
export const RELATIONS: Record<string, string> = { parent: 'son parent', enfant: 'son enfant', conjoint: 'son conjoint', frere_soeur: 'son frère ou sa sœur' };
export const RELATIONS_DEMANDE: Record<string, string> = { parent: 'Mon père ou ma mère', enfant: 'Mon fils ou ma fille', conjoint: 'Mon conjoint', frere_soeur: 'Mon frère ou ma sœur' };

/* ---------- Vague 5 (P27-1, P27-2) : une demande de rattachement dit qui c'est et ce que fait « Confirmer » ---------- */
export function phraseDemande(r: Rattachement) {
  const qui = r.prenom || r.de || 'Ce membre';
  const e = r.sexe === 'F' ? 'e' : r.sexe === 'M' ? '' : '(e)';
  const lui = r.sexe === 'F' ? 'elle' : r.sexe === 'M' ? 'lui' : qui;
  const rel: Record<string, string> = {
    parent: r.sexe === 'F' ? 'votre fille' : r.sexe === 'M' ? 'votre fils' : 'votre enfant',
    enfant: r.sexe === 'F' ? 'votre mère' : r.sexe === 'M' ? 'votre père' : 'votre parent',
    conjoint: r.sexe === 'F' ? 'votre conjointe' : 'votre conjoint',
    frere_soeur: r.sexe === 'F' ? 'votre sœur' : r.sexe === 'M' ? 'votre frère' : 'votre frère ou votre sœur',
  };
  const titre = `${r.de || qui} dit être ${rel[r.relation] ?? 'de votre famille'}.`;
  const n = r.enfants_communs ?? 0;
  const quand = r.deja?.ajoutee_le ? ` le ${new Date(r.deja.ajoutee_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
  const explication = r.deja
    ? `C’est ${r.deja.prenom || qui}, que vous aviez déjà ajouté${e} à votre fromager${quand}. En confirmant, vos deux fiches n’en font plus qu’une : ${qui} tient la sienne ${lui === qui ? 'elle-même' : `${lui}-même`}${n > 0 ? `, et ${n > 1 ? `vos ${n} enfants restent reliés` : 'votre enfant reste relié'} à ${lui}` : ''}. Rien n’est effacé.`
    : `En confirmant, ${qui} est relié${e} à vous dans le fromager comme ${rel[r.relation] ?? 'membre de votre famille'}. En refusant, rien ne change.`;
  return { titre, explication };
}

/* ---------- Départements (Île-de-France en tête, puis tous, puis hors de France) ---------- */
export { DEPARTEMENTS_IDF, DEPARTEMENTS_AUTRES, DEPT_HORS_FRANCE, nomDepartement } from '@/lib/departements';
import { ChampSuggestions, chercherVilles } from '@/components/saisie/Suggestions';
import Recherche, { noterSiHorsListe, proposerVillage, type Lieu } from '@/components/saisie/Recherche';
import ChoixClasse from '@/components/saisie/ChoixClasse';
import ChoixPays from '@/components/saisie/ChoixPays';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur } from '@/lib/telephone';

export const DISPONIBILITES: [string, string][] = [
  ['soir_semaine', 'Soirs de semaine'], ['weekend', 'Week-ends'], ['vacances', 'Vacances'], ['ponctuel', 'Ponctuellement'], ['a_distance', 'À distance'],
];
export const APPORTS: [string, string, string][] = [
  ['temps', 'Du temps', 'Une après-midi, une visite, un coup de main'],
  ['competence', 'Une compétence', 'Mon métier, mon savoir-faire'],
  ['trajet', 'Un trajet', 'Ma voiture pour une sortie, une visite'],
  ['accompagner', 'Accompagner des sorties', 'Encadrer les jeunes ou les familles pendant les sorties, bénévole ou rémunéré'],
  ['materiel', 'Du matériel', 'Un local, des tables, une sono…'],
  ['don', 'Un don', 'Selon mes moyens réels'],
  ['reseau', 'Mon réseau', 'Des contacts utiles à la famille'],
  ['stage', 'Accueillir un jeune', 'Un stage, une alternance ou un premier emploi dans ma structure'],
];
export const PAYS_PROCHES = ['Sénégal', 'Gambie', 'France', 'Guinée-Bissau'];

/* ---------- Listes de référence (ref_langues, ref_competences, villages) ---------- */
/** parent, valide : colonnes ajoutées par saisie_listes_v2.sql (absentes avant : undefined). */
export type RefLangue = { code: string; libelle: string; ordre: number; parent?: string | null; valide?: boolean };
export type RefCompetence = { code: string; libelle: string; categorie: string; ordre: number };

let cacheRefs: Promise<{ langues: RefLangue[]; competences: RefCompetence[] }> | null = null;
export function chargerRefs() {
  if (!cacheRefs) {
    const sb = sbClient();
    cacheRefs = Promise.all([
      sb.from('ref_langues').select('*').order('ordre'),
      sb.from('ref_competences').select('code, libelle, categorie, ordre').order('ordre'),
    ]).then(([l, c]) => {
      if (l.error || c.error) { cacheRefs = null; }
      return { langues: (l.data ?? []) as RefLangue[], competences: (c.data ?? []) as RefCompetence[] };
    });
  }
  return cacheRefs;
}
export function useRefs() {
  const [refs, setRefs] = useState<{ langues: RefLangue[]; competences: RefCompetence[] }>({ langues: [], competences: [] });
  useEffect(() => { let vif = true; chargerRefs().then((r) => vif && setRefs(r)); return () => { vif = false; }; }, []);
  return refs;
}
/* ---------- Pictogrammes (trait bronze, aucun personnage) ---------- */
export const PICTOS: Record<string, ReactNode> = {
  maison: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 15 16 5l12 10" /><path d="M7 13v14h18V13" /><path d="M13 27v-8h6v8" /></svg>,
  racines: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4v16" /><path d="M16 9c-4 0-7-2-8-5M16 12c4 0 7-2 8-5" /><path d="M16 20c-2 3-6 4-9 4M16 20c2 3 6 4 9 4M16 20v8" /></svg>,
  branche: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 27C10 18 16 12 27 6" /><path d="M12 19c-3-1-5-4-5-7 3 0 5 2 5 7ZM17 14c0-3 2-6 5-7 0 3-1 6-5 7ZM20 11c3 1 5 3 6 6-3 0-5-2-6-6Z" /></svg>,
  anneaux: <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="12" cy="18" r="7" /><circle cx="20" cy="18" r="7" /><path d="M10 8l2-3 2 3" /></svg>,
  porte: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 28V5h16v23" /><path d="M8 28h16M4 28h24" /><circle cx="20" cy="17" r="1.2" /></svg>,
  carte: <svg viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="7" width="26" height="18" rx="3" /><path d="M3 12h26M8 20h6" /></svg>,
  calendrier: <svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="6" width="24" height="22" rx="3" /><path d="M4 12h24M10 3v6M22 3v6M10 18h4M18 18h4M10 23h4" /></svg>,
  canne: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M14 29V11a5 5 0 0 1 10 0v2" /><path d="M10 29h8" /></svg>,
  calebasse: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4v4" /><path d="M11 10c0-1 2-2 5-2s5 1 5 2c4 2 7 6 7 10 0 5-5 8-12 8S4 25 4 20c0-4 3-8 7-10Z" /><path d="M8 18h16" /></svg>,
  plus: <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" /><path d="M16 10v12M10 16h12" /></svg>,
  bougie: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M12 13h8v15h-8z" /><path d="M16 13V9" /><path d="M16 3c2 2 2 4 0 6-2-2-2-4 0-6Z" /></svg>,
  loupe: <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="14" cy="14" r="8" /><path d="M20 20l7 7" /></svg>,
  lien: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M13 19l6-6" /><path d="M10 15l-3 3a4 4 0 0 0 6 6l3-3M22 17l3-3a4 4 0 0 0-6-6l-3 3" /></svg>,
  lettre: <svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="8" width="24" height="17" rx="2" /><path d="M4 9l12 9 12-9" /></svg>,
  ecouter: <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 13h5l7-6v18l-7-6H5z" /><path d="M21 11c2 3 2 7 0 10M24 8c4 5 4 11 0 16" /></svg>,
};

/* ---------- Champ : étiquette, erreur à côté du champ, aide ---------- */
export function Champ({ label, erreur, aide, children, id, facultatif }: { label: ReactNode; erreur?: string; aide?: ReactNode; children: ReactNode; id?: string; facultatif?: boolean }) {
  return (
    <div className={`champ fa-champ ${erreur ? 'fa-en-erreur' : ''}`} data-champ={id}>
      <span id={id ? `${id}-l` : undefined}>{label}{facultatif && <em className="fa-facultatif"> · facultatif</em>}</span>
      {erreur && <p className="erreur fa-erreur" id={id ? `${id}-e` : undefined} role="alert">{erreur}</p>}
      {children}
      {aide && <small>{aide}</small>}
    </div>
  );
}

/* ---------- Tuiles (un ou plusieurs choix) ---------- */
export type OptionTuile = { v: string; t: string; d?: string; i?: ReactNode; /** tuile grisée, non choisissable */ off?: boolean };
export function Tuiles({ options, valeur, onChange, multiple, petites, label, id }: {
  options: OptionTuile[]; valeur: string | string[] | null | undefined; onChange: (v: any) => void;
  multiple?: boolean; petites?: boolean; label: string; id?: string;
}) {
  const sel = (v: string) => multiple ? (Array.isArray(valeur) && valeur.includes(v)) : valeur === v;
  const toucher = (v: string) => {
    if (multiple) { const a = Array.isArray(valeur) ? valeur : []; onChange(a.includes(v) ? a.filter((x) => x !== v) : [...a, v]); }
    else onChange(v);
  };
  return (
    <div className={`tuiles fa-tuiles ${petites ? 'petites' : ''}`} role="group" aria-label={label} id={id}>
      {options.map((o) => (
        <button key={o.v} type="button" className="tuile" aria-pressed={sel(o.v)} disabled={o.off} aria-disabled={o.off || undefined} onClick={() => { if (!o.off) toucher(o.v); }}>
          {o.i}<b>{o.t}</b>{o.d && <span>{o.d}</span>}
        </button>))}
    </div>
  );
}
export function Puces({ options, valeur, onChange, multiple = true, label, id }: {
  options: [string, string][]; valeur: string | string[] | null | undefined; onChange: (v: any) => void; multiple?: boolean; label: string; id?: string;
}) {
  const sel = (v: string) => multiple ? (Array.isArray(valeur) && valeur.includes(v)) : valeur === v;
  const toucher = (v: string) => {
    if (multiple) { const a = Array.isArray(valeur) ? valeur : []; onChange(a.includes(v) ? a.filter((x) => x !== v) : [...a, v]); }
    else onChange(valeur === v ? '' : v);
  };
  return (
    <div className="puces" role="group" aria-label={label} id={id}>
      {options.map(([v, t]) => <button key={v} type="button" className="puce-choix" aria-pressed={sel(v)} onClick={() => toucher(v)}>{t}</button>)}
    </div>
  );
}

/* ---------- Date en trois listes (jour, mois, année) : simple pour les anciens ---------- */
const decoupe = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? { a: m[1], m: String(+m[2]), j: String(+m[3]) } : { a: '', m: '', j: '' };
};
export function DateTrois({ valeur, onChange, id, anneeMin = 1920, invalide, label = 'Date' }: {
  valeur?: string | null; onChange: (iso: string) => void; id?: string; anneeMin?: number; invalide?: boolean; label?: string;
}) {
  const [p, setP] = useState(() => decoupe(valeur));
  const compose = (x: { a: string; m: string; j: string }) => {
    if (!x.a || !x.m || !x.j) return '';
    const d = new Date(+x.a, +x.m - 1, +x.j);
    if (d.getMonth() !== +x.m - 1) return '';
    return `${x.a}-${x.m.padStart(2, '0')}-${x.j.padStart(2, '0')}`;
  };
  useEffect(() => { if (valeur && valeur !== compose(p)) setP(decoupe(valeur)); /* eslint-disable-next-line */ }, [valeur]);
  const maj = (k: 'a' | 'm' | 'j', v: string) => { const n = { ...p, [k]: v }; setP(n); onChange(compose(n)); };
  const max = anneeCourante();
  const annees = useMemo(() => Array.from({ length: max - anneeMin + 1 }, (_, k) => String(max - k)), [max, anneeMin]);
  const jours = Array.from({ length: 31 }, (_, k) => String(k + 1));
  return (
    <div className="fa-date" role="group" aria-label={label} id={id}>
      <label><span className="sr">Jour</span>
        <select className="input" value={p.j} aria-invalid={invalide || undefined} onChange={(e) => maj('j', e.target.value)}>
          <option value="">Jour</option>{jours.map((j) => <option key={j} value={j}>{j}</option>)}</select></label>
      <label><span className="sr">Mois</span>
        <select className="input" value={p.m} aria-invalid={invalide || undefined} onChange={(e) => maj('m', e.target.value)}>
          <option value="">Mois</option>{MOIS.map((m, k) => <option key={m} value={String(k + 1)}>{m}</option>)}</select></label>
      <label><span className="sr">Année</span>
        <select className="input" value={p.a} aria-invalid={invalide || undefined} onChange={(e) => maj('a', e.target.value)}>
          <option value="">Année</option>{annees.map((a) => <option key={a} value={a}>{a}</option>)}</select></label>
    </div>
  );
}
export function ChoixAnnee({ valeur, onChange, min = 1900, max = anneeCourante(), vide = 'Je ne sais pas', id, invalide, label }: {
  valeur?: number | null; onChange: (a: number | null) => void; min?: number; max?: number; vide?: string; id?: string; invalide?: boolean; label: string;
}) {
  const annees = useMemo(() => Array.from({ length: max - min + 1 }, (_, k) => max - k), [min, max]);
  return (
    <select className="input fa-annee" id={id} aria-label={label} aria-invalid={invalide || undefined} value={valeur ?? ''}
      onChange={(e) => onChange(e.target.value ? +e.target.value : null)}>
      <option value="">{vide}</option>{annees.map((a) => <option key={a} value={a}>{a}</option>)}
    </select>
  );
}

/* ---------- Village d'une personne : saisie via components/ChoixVillage (villages qui apprennent),
   puis résolution en village_id avec proposer_village(p_nom) au moment d'enregistrer ---------- */
export async function resoudreVillage(nom: string, id: number | null, lieu?: Lieu | null): Promise<{ id: number | null; error?: any }> {
  if (id) return { id };
  // Village nouveau : proposé avec son pays / sa région (repli sur l'ancien appel si la base ne les connaît pas encore)
  return proposerVillage(nom, lieu ?? null);
}

/** Ce que je sais de moi, pour préremplir la fiche d'un proche (village du père, « vit avec moi », département des écoles). */
type Moi = { village: string | null; village_id: number | null; ville: string | null; departement: string | null };
let cacheMoi: Promise<Moi | null> | null = null;
function chargerMoi(): Promise<Moi | null> {
  if (!cacheMoi) cacheMoi = (async () => {
    const sb = sbClient();
    const u = await sb.auth.getUser();
    if (!u.data.user) return null;
    const { data } = await sb.from('profils').select('village, village_id, ville, departement').eq('id', u.data.user.id).maybeSingle();
    return (data as Moi) ?? null;
  })().catch(() => { cacheMoi = null; return null; });
  return cacheMoi;
}

/* ---------- Retrouver un proche déjà membre par son nom (chercher_proche) ---------- */
export type Proche = { id: string; prenom: string | null; nom: string | null; nom_usage: string | null; ville: string | null; village: string | null; annee_naissance: number | null };
export type ChoixProche = { cible: Proche | null; numero: string };
export const nomProche = (p: Proche) =>
  p.nom_usage && p.nom && p.nom_usage.trim().toLowerCase() !== p.nom.trim().toLowerCase()
    ? `${p.prenom ?? ''} ${p.nom_usage} (née ${p.nom})`.trim() : [p.prenom, p.nom].filter(Boolean).join(' ');
export const detailProche = (p: Proche) =>
  [p.village, p.ville, p.annee_naissance ? `né(e) en ${p.annee_naissance}` : null].filter(Boolean).join(' · ');
export const TEXTE_DEMANDE_A_ACCEPTER = 'La personne recevra une demande à accepter dans son espace : vos fiches ne sont reliées qu’une fois qu’elle a dit oui.';

/** Champ « Tapez son prénom et son nom » avec suggestions pendant la frappe (liste, clavier, toucher).
 *  Le numéro de membre reste possible, replié. Si personne ne correspond : `onPasInscrit(saisie)`. */
export function ChercherProche({ valeur, onChange, erreur, onPasInscrit, libellePasInscrit = 'L’ajouter moi-même', pron = 'il' }: {
  valeur: ChoixProche; onChange: (v: ChoixProche) => void; erreur?: string;
  onPasInscrit?: (saisie: string) => void; libellePasInscrit?: string; pron?: 'il' | 'elle' | 'cette personne';
}) {
  const sb = useRef(sbClient()).current;
  const uid = useId().replace(/:/g, '');
  const [q, setQ] = useState('');
  const [liste, setListe] = useState<Proche[] | null>(null); // null : pas encore cherché
  const [cherche, setCherche] = useState(false);
  const [errRech, setErrRech] = useState('');
  const [actif, setActif] = useState(-1);
  const [numeroOuvert, setNumeroOuvert] = useState(!!valeur.numero);
  const tour = useRef(0);
  const saisie = q.trim();

  useEffect(() => {
    if (valeur.cible || saisie.length < 3) { setListe(null); setCherche(false); setErrRech(''); return; }
    const n = ++tour.current;
    setCherche(true);
    const t = setTimeout(async () => {
      const { data, error } = await sb.rpc('chercher_proche', { q: saisie });
      if (n !== tour.current) return;
      setCherche(false);
      if (error) { setErrRech('La recherche ne répond pas pour le moment. Réessayez dans un instant, ou utilisez son numéro de membre.'); setListe(null); return; }
      setErrRech(''); setListe(((data as Proche[]) ?? []).slice(0, 8)); setActif(-1);
    }, 250);
    return () => clearTimeout(t);
  }, [saisie, valeur.cible, sb]);

  const prendre = (p: Proche) => { onChange({ cible: p, numero: '' }); setListe(null); };
  const il = pron === 'elle' ? 'elle' : 'il';
  const inscrit = pron === 'elle' ? 'inscrite' : 'inscrit';

  if (valeur.cible) return (
    <div className="fa-proche-choisi" role="status">
      <span className="fa-initiales" aria-hidden="true">{initiales(valeur.cible.prenom, valeur.cible.nom_usage || valeur.cible.nom)}</span>
      <div><b>{nomProche(valeur.cible)}</b>{detailProche(valeur.cible) && <span>{detailProche(valeur.cible)}</span>}</div>
      <p className="small">{TEXTE_DEMANDE_A_ACCEPTER}</p>
      <button type="button" className="lien" onClick={() => { onChange({ cible: null, numero: '' }); setTimeout(() => document.getElementById(`${uid}-q`)?.focus(), 30); }}>Ce n’est pas la bonne personne</button>
    </div>
  );

  return (
    <div className={`champ fa-champ fa-proche ${erreur ? 'fa-en-erreur' : ''}`} data-champ="numero">
      <label htmlFor={`${uid}-q`}><span>Tapez son prénom et son nom</span></label>
      {erreur && <p className="erreur fa-erreur" role="alert">{erreur}</p>}
      <input id={`${uid}-q`} className="input" type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
        role="combobox" aria-expanded={!!liste?.length} aria-controls={`${uid}-l`} aria-autocomplete="list"
        aria-activedescendant={actif >= 0 ? `${uid}-o${actif}` : undefined} aria-describedby={`${uid}-a`}
        value={q} placeholder="Par exemple : Lamine Diémé" aria-invalid={!!erreur || undefined}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (!liste?.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActif((a) => Math.min(a + 1, liste.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); prendre(liste[actif]); }
          if (e.key === 'Escape') setListe(null);
        }} />
      <p className="sr" aria-live="polite">{cherche ? 'Recherche…' : liste ? `${liste.length} personne${liste.length > 1 ? 's' : ''} trouvée${liste.length > 1 ? 's' : ''}` : ''}</p>
      {cherche && !liste && <p className="muted" style={{ margin: 0 }}>Recherche…</p>}
      {errRech && <p className="erreur" role="alert" style={{ margin: 0 }}>{errRech}</p>}
      {liste && liste.length > 0 && (
        <div className="fa-proche-liste" id={`${uid}-l`} role="listbox" aria-label="Membres qui correspondent">
          {liste.map((p, i) => (
            <button type="button" role="option" id={`${uid}-o${i}`} aria-selected={actif === i} key={p.id} className={actif === i ? 'actif' : ''}
              onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(p)}>
              <span className="fa-initiales" aria-hidden="true">{initiales(p.prenom, p.nom_usage || p.nom)}</span>
              <span><b>{nomProche(p)}</b>{detailProche(p) && <small>{detailProche(p)}</small>}</span>
            </button>))}
        </div>)}
      {liste && liste.length === 0 && (
        <div className="fa-proche-aucun" role="status">
          <p style={{ margin: 0 }}><b>Personne ne correspond à « {saisie} ».</b> Pas encore {inscrit} ? Ajoutez-{pron === 'elle' ? 'la' : 'le'} vous-même : sa fiche sera prête quand {il} s’inscrira.</p>
          {onPasInscrit && <button type="button" className="btn o sm" onClick={() => onPasInscrit(saisie)}>{libellePasInscrit}</button>}
        </div>)}
      <small id={`${uid}-a`}>Trois lettres suffisent. Vérifiez le village et l’année avant de toucher la bonne personne. {TEXTE_DEMANDE_A_ACCEPTER}</small>
      <details className="fa-proche-numero" open={numeroOuvert} onToggle={(e) => setNumeroOuvert((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>J’ai son numéro de membre</summary>
        <label className="champ" htmlFor={`${uid}-n`} style={{ marginTop: 10 }}><span>Son numéro de membre</span>
          <input id={`${uid}-n`} className="input" value={valeur.numero} onChange={(e) => onChange({ cible: null, numero: e.target.value })} placeholder="DK-2027-0042" autoCapitalize="characters" autoComplete="off" />
          <small>Il est écrit sur sa carte, sous son nom.</small></label>
      </details>
    </div>
  );
}

/* ---------- Fiche d'une personne de la famille (création ou modification) ---------- */
export type RolePersonne = 'pere' | 'mere' | 'conjoint' | 'enfant' | 'fratrie';
const TITRES: Record<RolePersonne, string> = { pere: 'Mon père', mere: 'Ma mère', conjoint: 'Mon conjoint ou ma conjointe', enfant: 'Un enfant', fratrie: 'Un frère ou une sœur' };
const RELATION_DE: Record<RolePersonne, string> = { pere: 'parent', mere: 'parent', conjoint: 'conjoint', enfant: 'enfant', fratrie: 'frere_soeur' };

export function FichePersonne({ role, initial, pour, titre, conjoints = [], aPere = true, aMere = true, nomDefaut = '', prefill, onFini, onAnnuler, libelleBouton }: {
  role: RolePersonne; initial?: Personne | null; pour?: string | null; titre?: string;
  conjoints?: Personne[]; aPere?: boolean; aMere?: boolean; nomDefaut?: string; prefill?: { prenom?: string; nom?: string };
  onFini: (id: string | null, note?: string) => void; onAnnuler?: () => void; libelleBouton?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const estParent = role === 'pere' || role === 'mere';
  const creation = !initial;
  const lecture = !!initial && (initial.modifiable === false || initial.est_membre);
  const conjointsVivants = conjoints.filter((c) => !c.decede);
  const [f, setF] = useState(() => ({
    prenom: initial?.prenom ?? prefill?.prenom ?? '',
    nom: initial?.nom ?? prefill?.nom ?? (role === 'enfant' || role === 'fratrie' ? nomDefaut : ''),
    nomUsage: initial?.nom_usage ?? '',
    sexe: (initial?.sexe ?? '') as string,
    decede: !!initial?.decede,
    dateN: initial?.date_naissance ?? '',
    anneeN: (initial?.annee_naissance ?? null) as number | null,
    anneeD: (initial?.annee_deces ?? null) as number | null,
    village: (initial?.village_id ?? null) as number | null,
    villageNom: initial?.village ?? '',
    village2: (initial?.village2_id ?? null) as number | null,
    village2Nom: initial?.village2 ?? '',
    village2Type: (initial?.village2_type ?? '') as string,
    arrivee: (initial?.annee_arrivee_france ?? null) as number | null,
    jamaisVenu: false,
    pays: initial?.pays_residence ?? '',
    activite: (initial?.activite ?? '') as string,
    metier: initial?.metier ?? '', formation: initial?.formation ?? '',
    logement: (initial?.logement ?? '') as string,
    telephone: initial?.telephone ?? '',
    email: initial?.email ?? '',
    ville: initial?.ville ?? '',
    classe: initial?.classe ?? '',
    etablissement: initial?.etablissement ?? '',
    besoins: (initial?.besoins_codes ?? []) as string[],
    qualite: role === 'conjoint' ? 'mariage' : 'naissance',
    filiation: (conjoints.length ? 'deux' : 'moi') as 'deux' | 'moi' | 'conjoint',
    autreParent: conjoints.length === 1 ? conjoints[0].id : conjointsVivants.length === 1 ? conjointsVivants[0].id : '',
    auFoyer: false,
    registre: initial ? initial.visibilite === 'membres' && !initial.decede : false,
    garderPrive: initial ? initial.visibilite === 'foyer' && !!initial.decede : false,
    accordOrigine: !!initial?.origine,
    origine: (initial?.origine ?? '') as string,
    originePrecision: initial?.origine_precision ?? '',
    memePere: aPere, memeMere: aMere,
    membre: false, numero: '', cible: null as Proche | null,
    // « Cette personne a-t-elle moins de 18 ans ? » quand aucune date ni année n'est connue
    mineurDeclare: (initial?.mineur_declare ?? null) as boolean | null,
    // famille_proches (28/12) : le téléphone et l'e-mail d'un proche seulement avec son accord
    accordCoord: !!(initial?.telephone || initial?.email),
  }));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [errG, setErrG] = useState('');
  const [envoi, setEnvoi] = useState(false);
  // Saisie assistée : lieu d'un village nouveau ; ce que je sais de moi (préremplissage)
  const [lieux, setLieux] = useState<{ v1?: Lieu | null; v2?: Lieu | null }>({});
  const [moi, setMoi] = useState<Moi | null>(null);
  useEffect(() => { let vif = true; chargerMoi().then((m) => vif && setMoi(m)); return () => { vif = false; }; }, []);
  // Père, ou frère / sœur du même père : même village que moi (le village d'origine est celui du père). Modifiable.
  const villageDuPere = creation && !!moi?.village && (role === 'pere' || (role === 'fratrie' && f.memePere));
  useEffect(() => {
    if (villageDuPere && moi?.village) setF((x) => (x.villageNom.trim() ? x : { ...x, villageNom: moi.village ?? '', village: moi.village_id ?? null }));
  }, [villageDuPere, moi]);
  // fiches presque pareilles : undefined = pas encore cherché ; null = « quelqu'un d'autre » ; id = même personne
  const [doublons, setDoublons] = useState<Doublon[]>([]);
  const [memeQue, setMemeQue] = useState<string | null | undefined>(undefined);
  const boite = useRef<HTMLDivElement>(null);
  const maj = (k: keyof typeof f, v: any) => { setF((x) => ({ ...x, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };
  const majeur = role === 'enfant' && f.dateN && !estMineurDate(f.dateN);
  const pron = role === 'pere' ? 'il' : role === 'mere' ? 'elle' : 'cette personne';

  /* Ce que l'on montre, selon la personne */
  const age = f.dateN ? ageDe(f.dateN) : f.anneeN ? anneeCourante() - f.anneeN : null;
  // Ajout sans date ni année de naissance : on demande obligatoirement si la personne est mineure.
  // Pas pour le père, la mère ou les grands-parents (forcément majeurs), ni pour l'enfant (date obligatoire), ni pour un défunt.
  const demanderMineur = creation && !estParent && role !== 'enfant' && !f.decede && !f.dateN && !f.anneeN;
  const mineurFiche = role === 'enfant' ? !!f.dateN && estMineurDate(f.dateN)
    : age !== null ? age < 18 : demanderMineur && f.mineurDeclare === true;
  const femme = role === 'mere' || (role !== 'pere' && f.sexe === 'F');
  const voirNomUsage = femme && !mineurFiche;
  const voirSituation = !f.decede;
  const voirLogement = voirSituation && !mineurFiche;
  const voirCoordonnees = !f.decede && !mineurFiche;
  const voirScolarite = !f.decede && (role === 'enfant' || role === 'fratrie')
    && (f.activite === 'scolarise' || f.activite === 'etudiant' || (age !== null && age < 26));
  const voirMetier = voirSituation && ['en_activite', 'retraite', 'recherche_emploi', 'autre'].includes(f.activite);
  const voirFormation = voirSituation && !mineurFiche;
  const ouvert = (...v: any[]) => v.some((x) => (Array.isArray(x) ? x.length > 0 : !!x));

  if (lecture) return (
    <div className="panneau fa-fiche">
      <p className="lab">{titre ?? TITRES[role]}</p>
      <h3>{nomComplet(initial) || 'Membre de la maison'}</h3>
      {neeTexte(initial) && <p className="small" style={{ margin: 0 }}>{neeTexte(initial)}</p>}
      <p className="small" style={{ margin: 0 }}>{initial?.est_membre ? 'Cette personne est membre : elle tient elle-même sa fiche.' : 'Vous ne pouvez pas modifier cette fiche.'}</p>
      {onAnnuler && <button type="button" className="btn o sm" onClick={onAnnuler}>Fermer</button>}
    </div>
  );

  const valider = () => {
    const e: Record<string, string> = {};
    const avecRattachement = f.membre && !initial;
    if (avecRattachement && !f.cible && !f.numero.trim()) e.numero = 'Tapez son prénom et son nom, puis touchez la bonne personne dans la liste.';
    else if (avecRattachement && !f.cible && !/^DK-\d{4}-\d{3,5}$/i.test(f.numero.trim())) e.numero = 'Le numéro de membre ressemble à DK-2027-0042.';
    if (!f.prenom.trim() && !(avecRattachement && (f.cible || f.numero.trim()))) e.prenom = 'Il nous manque le prénom.';
    // Décision du président (30/12) : sexe obligatoire pour toute fiche ajoutée (le parent le tient de son rôle)
    if (!estParent && !initial && f.sexe !== 'F' && f.sexe !== 'M' && !(avecRattachement && (f.cible || f.numero.trim()))) e.sexe = 'Touchez l’une des deux réponses : c’est ce qui fait « fils » ou « fille », « frère » ou « sœur » dans le fromager.';
    if (role === 'enfant' && !f.dateN) e.dateN = 'Choisissez le jour, le mois et l’année : la date protège les mineurs.';
    if (demanderMineur && f.mineurDeclare === null) e.mineurDeclare = 'Répondez Oui ou Non : sans date de naissance, c’est ce qui protège les mineurs.';
    if (f.decede && f.anneeD && f.anneeN && f.anneeD < f.anneeN) e.anneeD = 'L’année du décès est avant l’année de naissance.';
    if (role === 'fratrie' && creation && !f.memePere && !f.memeMere) e.parents = 'Choisissez au moins un parent en commun.';
    if (role === 'enfant' && creation && f.filiation !== 'moi' && !f.autreParent) e.filiation = 'Touchez le conjoint concerné.';
    if (voirCoordonnees && f.accordCoord && f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Cette adresse e-mail ne semble pas complète.';
    if (voirCoordonnees && f.accordCoord && f.telephone.trim()) { const et = telErreur(f.telephone); if (et) e.telephone = et; }
    return e;
  };

  const enregistrer = async (choix?: string | null) => {
    setErrG('');
    const decision = choix !== undefined ? choix : memeQue;
    const e = valider(); setErrs(e);
    if (Object.keys(e).length) {
      requestAnimationFrame(() => boite.current?.querySelector<HTMLElement>('.fa-en-erreur')?.closest('details')?.setAttribute('open', ''));
      requestAnimationFrame(() => boite.current?.querySelector<HTMLElement>('.fa-en-erreur')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    if (initial) {
      const t = confirmationMajorite(f.prenom.trim(), { date: initial.date_naissance, annee: initial.annee_naissance },
        role === 'enfant' || role === 'conjoint' ? { date: f.dateN || null, annee: initial.annee_naissance } : { date: initial.date_naissance, annee: f.anneeN });
      if (t && !window.confirm(t)) return;
    }
    const sb = sbClient();
    const d: Record<string, any> = { prenom: f.prenom.trim(), nom: f.nom.trim() };
    if (!estParent && f.sexe) d.sexe = f.sexe;
    if (voirNomUsage) d.nom_usage = f.nomUsage.trim();
    else if (initial?.nom_usage) d.nom_usage = '';
    if (estParent || role === 'fratrie') d.annee_naissance = f.anneeN;
    if (role === 'enfant' || role === 'conjoint') d.date_naissance = f.dateN || '';
    const v = await resoudreVillage(f.villageNom, f.village, lieux.v1);
    if (v.error) return setErrG(messageErreur(v.error));
    d.village_id = v.id;
    const v2 = await resoudreVillage(f.village2Nom, f.village2, lieux.v2);
    if (v2.error) return setErrG(messageErreur(v2.error));
    d.village2_id = v2.id;
    d.village2_type = v2.id ? (f.village2Type || 'autre') : '';
    if (estParent) { d.annee_arrivee_france = f.jamaisVenu ? null : f.arrivee; d.pays_residence = f.decede ? null : (f.pays.trim() || null); }
    if (voirSituation) {
      d.activite = f.activite;
      if (voirMetier) { d.metier = f.metier.trim(); if (d.metier && d.metier !== (initial?.metier ?? '')) noterSiHorsListe('metier', d.metier); }
      if (voirLogement) d.logement = f.logement;
      // envoyé seulement s'il change (une base sans la colonne n'est jamais gênée) ; jamais noté dans « Listes à enrichir »
      if (voirFormation && f.formation.trim() !== (initial?.formation ?? '')) d.formation = f.formation.trim();
    }
    if (voirCoordonnees) { d.telephone = f.accordCoord ? f.telephone.trim() : ''; d.email = f.accordCoord ? f.email.trim() : ''; d.ville = f.ville.trim(); }
    if (voirScolarite) {
      d.classe = f.classe.trim(); d.etablissement = f.etablissement.trim(); d.besoins_codes = f.besoins;
      // pas de « noter hors liste » ici : l'école ou la filière d'un enfant ne doit pas apparaître, avec le nom du parent,
      // dans l'écran « Listes à enrichir » du bureau
    }
    d.decede = f.decede;
    d.annee_deces = f.decede ? f.anneeD : null;
    if (f.decede) d.visibilite = f.garderPrive ? 'foyer' : 'membres';
    else { d.visibilite = f.registre ? 'membres' : 'foyer'; if (f.registre) d.consentement_personne = true; }
    if (role === 'conjoint') {
    }
    setEnvoi(true);
    // Avant d'ajouter quelqu'un : une fiche presque pareille existe-t-elle déjà ?
    if (creation && !f.membre && decision === undefined) {
      const an = f.anneeN ?? (f.dateN ? Number(f.dateN.slice(0, 4)) : null);
      const trouves = await chercherDoublons(d.prenom, d.nom, an);
      if (trouves.length) {
        setEnvoi(false); setDoublons(trouves);
        requestAnimationFrame(() => boite.current?.querySelector('.fa-doublon')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
        return;
      }
    }
    let id: string | null = initial?.id ?? null;
    let res: { data: any; error: any } = { data: null, error: null };
    // Colonne personnes.mineur_declare : réponse à « moins de 18 ans ? » quand l'âge est inconnu ;
    // false pour un parent ou grand-parent (forcément majeur) ; null quand la date ou l'année suffit.
    const mineurDeclare: boolean | null = demanderMineur ? f.mineurDeclare : estParent ? false : null;
    if (initial) res = await sb.rpc('modifier_personne', { p_id: initial.id, p_donnees: d });
    else if (d.prenom) {
      if (estParent) res = await sb.rpc('ajouter_parent', { p_pour: pour ?? null, p_sexe: role === 'pere' ? 'M' : 'F', p_donnees: d, p_mineur_declare: mineurDeclare });
      else if (role === 'conjoint') res = await sb.rpc('ajouter_conjoint', { p_donnees: d, p_qualite: f.qualite, p_mineur_declare: mineurDeclare });
      else if (role === 'enfant') {
        // « de mon conjoint seulement » : lien gardé pour la cohérence, jamais affiché
        const autre = f.filiation === 'moi' ? null : (f.autreParent || null);
        const qualite = f.filiation === 'conjoint' ? 'alliance' : f.qualite;
        res = await sb.rpc('ajouter_enfant', { p_donnees: majeur ? { ...d, au_foyer: f.auFoyer } : d, p_autre_parent: autre, p_qualite: qualite, p_mineur_declare: mineurDeclare });
      }
      else res = await sb.rpc('ajouter_frere_soeur', { p_donnees: d, p_meme_pere: f.memePere, p_meme_mere: f.memeMere, p_mineur_declare: mineurDeclare });
      if (!res.error) id = res.data as string;
    }
    if (res.error) { setEnvoi(false); return setErrG(messageErreur(res.error)); }
    if (f.membre && (f.cible || f.numero.trim()) && !initial && !pour) {
      const r = await sb.rpc('demander_rattachement', f.cible
        ? { p_relation: RELATION_DE[role], p_cible: f.cible.id, p_personne_locale: id }
        : { p_relation: RELATION_DE[role], p_numero_membre: f.numero.trim().toUpperCase(), p_personne_locale: id });
      if (r.error) { setEnvoi(false); return setErrG(`La fiche est enregistrée, mais la demande de rattachement n’a pas pu partir : ${messageErreur(r.error)}`); }
    }
    let note: string | undefined;
    if (creation && decision && id) {
      const r = await sb.rpc('proposer_fusion', { p_nouvelle: id, p_existante: decision });
      if (r.error) { setEnvoi(false); return setErrG(`La fiche est enregistrée, mais nous n’avons pas pu la réunir avec l’autre : ${messageErreur(r.error)}`); }
      note = r.data === 'fusionnee' ? 'C’est la même personne : les deux fiches n’en font plus qu’une.'
        : 'C’est enregistré. La personne qui avait ajouté l’autre fiche confirmera depuis son espace que c’est la même personne.';
      signalerChangementFamille();
    }
    // famille_proches (vérification du 28/12) : une valeur notée par un autre proche ne se remplace pas ;
    // l'ancien formulaire le dit aussi, au lieu d'annoncer « Fiche mise à jour ».
    // fix_proche_6b (M3) : modifier_personne rend ce qui est devenu une proposition ; pour un enfant, elle part à ses parents
    const proposes = initial ? ((res.data as { en_desaccord?: string[]; mineur?: boolean } | null)?.en_desaccord ?? []) : [];
    if (initial && !note && proposes.length) {
      note = (res.data as { mineur?: boolean }).mineur
        ? 'Votre correction a été envoyée comme proposition aux parents. Rien ne change sans l’accord d’un parent : la fiche est « à vérifier ».'
        : 'Votre correction a été envoyée comme proposition à la personne qui avait rempli cette information. Rien n’est remplacé en silence : la fiche est « à vérifier ».';
    }
    if (initial && !note) {
      const r = await sb.rpc('mes_desaccords');
      const tenus = ((r.data as { de_moi?: boolean; personne_id?: string; libelle: string; le: string }[] | null) ?? [])
        .filter((x) => x.de_moi && x.personne_id === initial.id && Date.now() - +new Date(x.le) < 120000);
      if (tenus.length) note = `Pour ${tenus.map((x) => x.libelle).join(', ')}, une autre personne avait déjà noté autre chose : votre version lui est proposée et la fiche est « à vérifier ». Rien n’est remplacé en silence.`;
    }
    setEnvoi(false);
    onFini(id, note);
  };

  const etatTuiles: OptionTuile[] = role === 'mere'
    ? [{ v: 'vivant', t: 'En vie' }, { v: 'decede', t: 'Décédée' }]
    : role === 'pere' ? [{ v: 'vivant', t: 'En vie' }, { v: 'decede', t: 'Décédé' }]
      : [{ v: 'vivant', t: 'En vie' }, { v: 'decede', t: 'Décédé(e)' }];
  const typesV2: OptionTuile[] = [
    { v: 'maternel', t: 'De sa mère' },
    ...(femme || role === 'conjoint' || f.village2Type === 'origine' ? [{ v: 'origine', t: 'D’origine' }] : []),
    { v: 'autre', t: 'Autre' },
  ];

  return (
    <div className="panneau fa-fiche" ref={boite}>
      <p className="lab">{titre ?? TITRES[role]}</p>

      {creation && !pour && role !== 'enfant' && (
        <div className="fa-membre">
          <label className="coche"><input type="checkbox" checked={f.membre} onChange={(e) => maj('membre', e.target.checked)} />
            <span>{role === 'pere' ? 'Mon père est' : role === 'mere' ? 'Ma mère est' : 'Cette personne est'} déjà membre de Diémé Kunda</span></label>
          {f.membre && (
            <ChercherProche valeur={{ cible: f.cible, numero: f.numero }} erreur={errs.numero} pron={role === 'mere' ? 'elle' : role === 'pere' ? 'il' : 'cette personne'}
              onChange={(v) => {
                setErrs((e) => ({ ...e, numero: '', prenom: '' }));
                setF((x) => ({ ...x, cible: v.cible, numero: v.numero,
                  // la fiche locale prend le nom de la personne choisie (modifiable ensuite)
                  ...(v.cible ? { prenom: x.prenom || v.cible.prenom || '', nom: x.nom || v.cible.nom || '', nomUsage: x.nomUsage || v.cible.nom_usage || '',
                    anneeN: x.anneeN ?? v.cible.annee_naissance ?? null } : {}) }));
              }}
              libellePasInscrit="L’ajouter moi-même ci-dessous"
              onPasInscrit={(saisie) => {
                const [pr, ...rest] = saisie.split(/\s+/);
                setF((x) => ({ ...x, membre: false, cible: null, numero: '', prenom: x.prenom || pr || '', nom: x.nom || rest.join(' ') }));
                setErrs((e) => ({ ...e, numero: '' }));
                setTimeout(() => boite.current?.querySelector<HTMLInputElement>('section input.input')?.focus(), 50);
              }} />)}
        </div>)}

      {/* ---------- Identité (toujours visible) ---------- */}
      <section className="fa-bloc-ouvert" aria-labelledby={`${uid}-t-id`}>
        <h4 className="fa-bloc-titre" id={`${uid}-t-id`}>Identité</h4>
        <p className="fa-bloc-but">Pour la reconnaître dans le fromager et le registre des familles (pôle Culture & Patrimoine). Seul le prénom est demandé.</p>

        {!estParent && (
          <Champ label={role === 'enfant' ? 'Fille ou garçon' : 'Une femme ou un homme'} erreur={errs.sexe} aide="Pour dire « fils », « fille », « sœur »… dans le fromager.">
            <Tuiles petites label="Sexe" valeur={f.sexe} onChange={(v) => maj('sexe', v)}
              options={role === 'enfant' ? [{ v: 'F', t: 'Une fille' }, { v: 'M', t: 'Un garçon' }] : [{ v: 'F', t: 'Une femme' }, { v: 'M', t: 'Un homme' }]} />
          </Champ>)}

        <div className="grille2">
          <Champ id={`${uid}-p`} label="Prénom" erreur={errs.prenom} facultatif={f.membre && creation}>
            <input className="input" value={f.prenom} onChange={(e) => maj('prenom', e.target.value)} autoComplete="off" aria-invalid={!!errs.prenom || undefined} />
          </Champ>
          <Champ id={`${uid}-n`} label={voirNomUsage ? 'Nom de naissance (jeune fille)' : 'Nom'} facultatif
            aide={role === 'mere' ? 'Son nom de jeune fille : c’est lui qui dit votre côté mère (« Assempoul »).' : undefined}>
            <input className="input" value={f.nom} onChange={(e) => maj('nom', e.target.value)} autoComplete="off" />
          </Champ>
        </div>
        {voirNomUsage && (
          <Champ id={`${uid}-nu`} label="Nom d’épouse" facultatif aide="Le nom qu’elle porte depuis son mariage, s’il est différent.">
            <input className="input" value={f.nomUsage} maxLength={80} onChange={(e) => maj('nomUsage', e.target.value)} autoComplete="off" />
          </Champ>)}

        {(role === 'enfant' || role === 'conjoint') && (
          <Champ id={`${uid}-d`} label="Date de naissance" erreur={errs.dateN} facultatif={role === 'conjoint'}
            aide={role === 'enfant' ? 'Obligatoire : elle protège les mineurs (sorties, autorisations, prix).' : undefined}>
            <DateTrois valeur={f.dateN} onChange={(v) => maj('dateN', v)} anneeMin={role === 'enfant' ? 1930 : 1920} invalide={!!errs.dateN} label="Date de naissance" />
          </Champ>)}

        {(estParent || role === 'fratrie') && (
          <Champ id={`${uid}-an`} label="Année de naissance" facultatif aide={estParent ? 'Une année suffit, même approximative.' : undefined}>
            <ChoixAnnee label="Année de naissance" valeur={f.anneeN} onChange={(v) => maj('anneeN', v)} min={1880} />
          </Champ>)}

        {demanderMineur && (
          <Champ id={`${uid}-mineur`} label="Cette personne a-t-elle moins de 18 ans ?" erreur={errs.mineurDeclare}
            aide="Sans date de naissance, votre réponse protège les mineurs (photo, coordonnées, registre).">
            <Tuiles petites label="Cette personne a-t-elle moins de 18 ans ?" valeur={f.mineurDeclare === null ? '' : f.mineurDeclare ? 'oui' : 'non'}
              onChange={(v) => maj('mineurDeclare', v === 'oui')} options={[{ v: 'oui', t: 'Oui' }, { v: 'non', t: 'Non' }]} />
          </Champ>)}

        {estParent ? (
          <Champ label={role === 'pere' ? 'Il est' : 'Elle est'}>
            <Tuiles petites label="En vie ou décédé" valeur={f.decede ? 'decede' : 'vivant'} onChange={(v) => maj('decede', v === 'decede')} options={etatTuiles} />
          </Champ>
        ) : (
          <label className="coche"><input type="checkbox" checked={f.decede} onChange={(e) => maj('decede', e.target.checked)} /><span>Cette personne nous a quittés</span></label>
        )}
        {f.decede && (
          <Champ id={`${uid}-ad`} label="Année du décès" facultatif erreur={errs.anneeD}>
            <ChoixAnnee label="Année du décès" valeur={f.anneeD} onChange={(v) => maj('anneeD', v)} min={1880} invalide={!!errs.anneeD} />
          </Champ>)}
      </section>

      {role === 'conjoint' && creation && (
        <Champ label="Nous sommes">
          <Tuiles petites label="Situation du couple" valeur={f.qualite} onChange={(v) => maj('qualite', v)}
            options={Object.entries(QUALITES_COUPLE).map(([v, t]) => ({ v, t }))} />
        </Champ>)}

      {role === 'enfant' && creation && (
        <>
          {conjoints.length > 0 ? (
            <Champ id={`${uid}-fil`} label="Cet enfant est" erreur={errs.filiation}>
              <Tuiles petites label="Cet enfant est" valeur={f.filiation} onChange={(v) => setF((x) => {
                // nom proposé : celui du conjoint pour son enfant, le mien sinon (tant qu'il n'a pas été retouché)
                const c = conjoints.find((k) => k.id === x.autreParent) ?? (conjoints.length === 1 ? conjoints[0] : null);
                const nomConj = c?.nom ?? '';
                const auto = !x.nom || x.nom === nomDefaut || (!!nomConj && x.nom === nomConj);
                return { ...x, filiation: v as typeof x.filiation, nom: auto ? (v === 'conjoint' && nomConj ? nomConj : nomDefaut) : x.nom };
              })}
                options={[{ v: 'deux', t: 'De nous deux' }, { v: 'moi', t: 'De moi seulement' }, { v: 'conjoint', t: 'De mon conjoint seulement' }]} />
              {f.filiation !== 'moi' && conjoints.length > 1 && (
                <Tuiles petites label="Quel conjoint" valeur={f.autreParent} onChange={(v) => { maj('autreParent', v); setErrs((x) => ({ ...x, filiation: '' })); }}
                  options={conjoints.map((c) => ({ v: c.id, t: nomComplet(c) || 'Mon conjoint' }))} />)}
            </Champ>
          ) : (
            <p className="small" style={{ margin: 0 }}>L’enfant de votre conjoint ? Ajoutez d’abord votre conjoint, puis revenez ici.</p>
          )}
          {f.filiation !== 'conjoint' && (
            <Champ label="Lien">
              <Tuiles petites label="Lien avec l’enfant" valeur={f.qualite} onChange={(v) => maj('qualite', v)}
                options={Object.entries(QUALITES_ENFANT).map(([v, t]) => ({ v, t }))} />
            </Champ>)}
          {majeur && <label className="coche"><input type="checkbox" checked={f.auFoyer} onChange={(e) => maj('auFoyer', e.target.checked)} /><span>{g(f.sexe, f.prenom.trim() || null).Il} vit avec moi</span></label>}
        </>)}

      {role === 'fratrie' && creation && (
        <Champ label="Nos parents en commun" erreur={errs.parents} aide="Un seul parent en commun : demi-frère ou demi-sœur.">
          <div className="puces" role="group" aria-label="Parents en commun">
            <button type="button" className="puce-choix" aria-pressed={f.memePere} disabled={!aPere} onClick={() => maj('memePere', !f.memePere)}>Même père</button>
            <button type="button" className="puce-choix" aria-pressed={f.memeMere} disabled={!aMere} onClick={() => maj('memeMere', !f.memeMere)}>Même mère</button>
          </div>
        </Champ>)}

      <p className="fa-note">{PICTOS.maison}<span>Tout le reste est facultatif : remplissez ce que vous savez. Si cette personne s’inscrit un jour, sa fiche sera déjà remplie : elle n’aura qu’à vérifier.</span></p>

      {/* ---------- Villages ---------- */}
      <details className="fa-bloc" open={ouvert(initial?.village_id, initial?.village2_id, villageDuPere) || undefined}>
        <summary><b>Villages</b><span>Le registre joola se construit par villages : il sert au pôle Culture & Patrimoine et au pôle Village & Développement.</span></summary>
        <div className="fa-bloc-corps">
          <div className="fa-village-perso">
            <ChoixVillage valeur={f.villageNom} label={role === 'pere' ? 'Son village' : 'Son village (celui de son père)'} aide="Tapez les premières lettres, puis touchez le bon village. Un village nouveau est vérifié par le bureau."
              onChange={(nom, id, lieu) => { setF((x) => ({ ...x, villageNom: nom, village: id })); setLieux((l) => ({ ...l, v1: lieu })); }} />
            {moi?.village && f.villageNom.trim() !== moi.village && (
              <div className="sa-raccourci"><button type="button" className="puce-choix" onClick={() => { setF((x) => ({ ...x, villageNom: moi.village ?? '', village: moi.village_id ?? null })); setLieux((l) => ({ ...l, v1: null })); }}>
                Même village que moi : {moi.village}</button></div>)}
            {villageDuPere && f.villageNom.trim() === moi?.village && <small>Nous avons mis votre village : c’est celui {role === 'pere' ? 'de votre père' : 'de votre père, donc le sien'}. Changez-le si besoin.</small>}
          </div>
          <div className="fa-village-perso">
            <ChoixVillage valeur={f.village2Nom} label="Village complémentaire (facultatif)" aide={femme || role === 'conjoint' ? 'Par exemple le village de sa mère, ou son village d’origine.' : 'Par exemple le village de sa mère.'}
              onChange={(nom, id, lieu) => { setF((x) => ({ ...x, village2Nom: nom, village2: id })); setLieux((l) => ({ ...l, v2: lieu })); }} />
          </div>
          {f.village2Nom.trim() && (
            <Champ label="Ce village est">
              <Tuiles petites label="Type du village complémentaire" valeur={f.village2Type} onChange={(v) => maj('village2Type', f.village2Type === v ? '' : v)} options={typesV2} />
            </Champ>)}
        </div>
      </details>

      {/* ---------- Situation ---------- */}
      {voirSituation && (
        <details className="fa-bloc" open={ouvert(initial?.activite, initial?.logement, initial?.formation) || undefined}>
          <summary><b>Situation</b><span>Pour proposer la bonne aide au bon moment : retraite, emploi, démarches (pôles Juridique, Solidarité, Entrepreneuriat).</span></summary>
          <div className="fa-bloc-corps">
            <Champ label={estParent ? (role === 'pere' ? 'Aujourd’hui, il est' : 'Aujourd’hui, elle est') : 'Aujourd’hui, cette personne est'} facultatif>
              <Tuiles petites label="Activité" valeur={f.activite} onChange={(v) => maj('activite', f.activite === v ? '' : v)}
                options={ACTIVITES.filter(([k]) => !(mineurFiche && (k === 'retraite' || k === 'au_foyer'))).map(([v, t]) => ({ v, t }))} />
            </Champ>
            {voirMetier && (
              <Champ id={`${uid}-met`} label={f.activite === 'retraite' ? (femme ? 'Retraitée de quel métier ?' : role === 'pere' ? 'Retraité de quel métier ?' : 'Retraité(e) de quel métier ?') : 'Son métier'} facultatif
                aide={f.activite === 'retraite' ? 'Il aide à préparer les dossiers de retraite.' : undefined}>
                <Recherche type="metier" id={`${uid}-met-i`} label="Son métier" valeur={f.metier} maxLength={120} onChange={(v) => maj('metier', v)} placeholder="Par exemple : ouvrier, aide-soignante, chauffeur" />
              </Champ>)}
            {voirFormation && (
              <Champ id={`${uid}-form`} label="Son diplôme ou sa formation" facultatif
                aide="Vu seulement par vous et par les pôles Éducation & Jeunesse et Entrepreneuriat (formations, stages, offres). Jamais dans le répertoire.">
                <Recherche type="formation" id={`${uid}-form-i`} label="Son diplôme ou sa formation" valeur={f.formation} maxLength={160} onChange={(v) => maj('formation', v)}
                  placeholder="Par exemple : CAP cuisine, BTS MCO, licence de droit" />
              </Champ>)}
            {voirLogement && (
              <Champ label="Logement" facultatif aide="Sert au pôle Juridique & Protection des familles (assurances, succession, logement).">
                <Tuiles petites label="Logement" valeur={f.logement} onChange={(v) => maj('logement', f.logement === v ? '' : v)}
                  options={LOGEMENTS.map(([v, t]) => ({ v, t }))} />
              </Champ>)}
          </div>
        </details>)}

      {/* ---------- Scolarité ---------- */}
      {voirScolarite && (
        <details className="fa-bloc" open={ouvert(initial?.classe, initial?.etablissement, initial?.besoins_codes) || undefined}>
          <summary><b>Scolarité</b><span>Pour le soutien scolaire, l’orientation et les stages : c’est le travail du pôle Éducation & Jeunesse.</span></summary>
          <div className="fa-bloc-corps">
            <div className="grille2">
              <Champ label="Classe" facultatif><ChoixClasse valeur={f.classe} onChange={(v) => maj('classe', v)} label="Classe" /></Champ>
            </div>
            <Champ label="Établissement" facultatif aide={`Tapez le nom ou la ville (« collège Lens ») : écoles, collèges, lycées de France et établissements du supérieur${moi?.departement && /^\d[\dAB]$/.test(moi.departement) ? ` (ceux du ${moi.departement} d’abord, les autres ensuite)` : ''}. Pas dans la liste ? Gardez ce que vous avez écrit.`}>
              <Recherche type="ecole" label="Établissement" valeur={f.etablissement} maxLength={120} onChange={(v) => maj('etablissement', v)} departement={moi?.departement} indice={false} /></Champ>
            <Champ label="Ce qui l’aiderait" facultatif aide="Touchez tout ce qui compte. La maison propose selon ses moyens.">
              <Puces label="Besoins" valeur={f.besoins} onChange={(v) => maj('besoins', v)} options={BESOINS} />
            </Champ>
            {f.besoins.includes('handicap') && (
              <p className="fa-note" role="note">{PICTOS.lettre}<span>Cette information est sensible. En la cochant, vous acceptez que le pôle Solidarité la voie, pour vous proposer des aides et des organismes adaptés (MDPH, associations TDAH et DYS…). Elle n’apparaît nulle part ailleurs, ni dans le répertoire. Vous pouvez la retirer à tout moment.</span></p>)}
          </div>
        </details>)}

      {/* ---------- Coordonnées ---------- */}
      {voirCoordonnees && (
        <details className="fa-bloc" open={ouvert(initial?.telephone, initial?.email, initial?.ville, estParent && initial?.pays_residence) || undefined}>
          <summary><b>Coordonnées</b><span>Pour la prévenir d’un événement ou d’un deuil (pôles Solidarité et Communication). Jamais montrées aux autres membres.</span></summary>
          <div className="fa-bloc-corps">
            <label className="coche"><input type="checkbox" checked={f.accordCoord} onChange={(e) => maj('accordCoord', e.target.checked)} />
              <span>Cette personne est d’accord pour que la maison ait son téléphone et son e-mail</span></label>
            {f.accordCoord && <div className="grille2">
              <Champ id={`${uid}-tel`} label="Téléphone" facultatif erreur={errs.telephone}><ChampTelephone labelledBy={`${uid}-tel-l`} describedBy={errs.telephone ? `${uid}-tel-e` : undefined}
                invalide={!!errs.telephone} valeur={f.telephone} paysDefaut={f.pays || null} autoComplete="off" onChange={(v) => maj('telephone', v)} /></Champ>
              <Champ id={`${uid}-em`} label="E-mail" facultatif erreur={errs.email}><input className="input" type="email" inputMode="email" maxLength={120} value={f.email} onChange={(e) => maj('email', e.target.value)} aria-invalid={!!errs.email || undefined} /></Champ>
            </div>}
            <Champ label="Ville" facultatif><ChampSuggestions valeur={f.ville} maxLength={80} onChange={(v) => maj('ville', v)} chercher={chercherVilles} placeholder="Par exemple : Montreuil, Ziguinchor" label="Ville" />
              {moi?.ville && !f.ville.trim() && (role === 'enfant' || role === 'conjoint' || role === 'fratrie') && (
                <div className="sa-raccourci"><button type="button" className="puce-choix" onClick={() => maj('ville', moi.ville)}>Vit avec moi : {moi.ville}</button></div>)}
            </Champ>
            {estParent && (
              <Champ label={`Pays où ${pron} vit`} facultatif>
                <ChoixPays label="Pays de résidence" valeur={f.pays} onChange={(v) => maj('pays', v)} enTete={PAYS_PROCHES} />
              </Champ>)}
          </div>
        </details>)}

      {estParent && (
        <Champ label="Année d’arrivée en France" facultatif aide="Elle aide à préparer les dossiers de retraite. « Je ne sais pas » est une bonne réponse.">
          {!f.jamaisVenu && <ChoixAnnee label="Année d’arrivée en France" valeur={f.arrivee} onChange={(v) => maj('arrivee', v)} min={1940} />}
          <label className="coche"><input type="checkbox" checked={f.jamaisVenu} onChange={(e) => maj('jamaisVenu', e.target.checked)} />
            <span>{role === 'pere' ? 'Il' : 'Elle'} n’est jamais venu{role === 'mere' ? 'e' : ''} en France</span></label>
        </Champ>)}

      {/* Décision du président (30/12) : « Son origine : Joola / Autre » est remplacée par « Mes racines » (pays), sur la fiche de la personne */}

      {f.decede ? (
        <label className="coche"><input type="checkbox" checked={f.garderPrive} onChange={(e) => maj('garderPrive', e.target.checked)} />
          <span>Garder sa fiche privée (sinon, la famille voit son nom, ses dates et son village dans le fromager, pour honorer sa mémoire)</span></label>
      ) : (
        <label className="coche"><input type="checkbox" checked={f.registre} onChange={(e) => maj('registre', e.target.checked)} />
          <span>{role === 'enfant'
            ? 'Montrer cet enfant dans le registre de la famille. J’en suis d’accord en tant que parent (la famille ne voit que son prénom s’il est mineur).'
            : 'Cette personne est d’accord pour apparaître dans le registre de la famille.'}</span></label>
      )}

      {doublons.length > 0 && memeQue === undefined && (
        <AvisDoublon doublons={doublons} occupe={envoi} sexe={role === 'pere' ? 'M' : role === 'mere' ? 'F' : f.sexe} choisir={(id) => { setMemeQue(id); enregistrer(id); }} />)}
      {errG && <p className="erreur" role="alert">{errG}</p>}
      <div className="fa-actions">
        <button type="button" className="btn" disabled={envoi} onClick={() => enregistrer()}>{envoi ? 'Enregistrement…' : libelleBouton ?? (initial ? 'Enregistrer' : 'Ajouter')}</button>
        {onAnnuler && <button type="button" className="lien" onClick={onAnnuler}>Annuler</button>}
      </div>
    </div>
  );
}

export const TEXTE_PROCHES = 'Vous nous confiez des informations sur vos proches. Elles restent visibles de votre famille proche et de votre foyer seulement. Prévenez-les, et demandez leur accord avant de les montrer à la famille.';
