'use client';
// Outils partagés du back-office : types, formats, export tableur, pictogrammes, feuille modale, contexte.
import { telComposer, telCorrespond, telLisible, telWhatsapp } from '@/lib/telephone';
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { STATUTS_CARTE } from '@/lib/donnees';
import { celluleSure } from '@/lib/csvSur';

export type R = Record<string, any>;

export type Vue = 'accueil' | 'personnes' | 'dossier' | 'tableau' | 'forum' | 'caisse' | 'finances' | 'membres' | 'demandes' | 'communication' | 'villages' | 'journal' | 'poles' | 'pole' | 'guides' | 'equipe' | 'mots' | 'documents' | 'avenir' | 'administratif' | 'offres' | 'a-revoir' | 'listes' | 'ecrire' | 'deces' | 'une' | 'donnees' | 'organigramme' | 'courrier' | 'courrier-service' | 'contenus' | 'essai' | 'deuil'; // L4 : écrire aux membres, décès signalés ; intégration : organiser l'accueil (L6), données personnelles (L3) ; organigramme (L12) ; courrier (L13) ; contenus et période d'essai (V9 correctifs) ; deuil (L5)

/** Un pôle dont la personne connectée fait partie (mes_acces().poles). */
export type PoleAcces = { id: string; nom: string; fonction: 'responsable' | 'adjoint' | 'charge_mission' | 'jeune_releve' | string; dirige: boolean };

export type Ctx = {
  moi: R;
  gouv: boolean;           // membre du gouvernement (ou administrateur)
  admin: boolean;          // administrateur (seul à changer le rôle d'accès)
  membres: R[];            // profils lisibles (le gouvernement voit tout)
  rechargerMembres: () => Promise<void>;
  aller: (v: Vue, param?: string) => void;
  encaisser: (membre?: R | null) => void;    // ouvre la feuille d'encaissement (avec choix du membre si besoin)
  inscrire: (evId?: string) => void;         // ouvre la feuille « Inscrire quelqu'un sur place »
  enLigne: boolean;
  poles: PoleAcces[];      // pôles de la personne (mes_acces)
  peutPointer: boolean;    // accès au scanner d'accueil (peut_pointer() en base)
  tresorerie: boolean;     // est_tresorerie() : mes_acces().tresorerie (trésorier et adjoint compris)
  registre?: boolean;      // gouvernement, président, vice-président, secrétariat : registre des membres
  direction?: boolean;     // président ou vice-président (est_direction_bureau)
  secretariat?: boolean;   // secrétaire ou secrétaire adjoint (est_secretariat)
  finances?: boolean;      // voit_finances() : trésorier, trésorier adjoint, présidence
  membresCharges?: boolean; // la liste des fiches (membres) a été lue au moins une fois
};
export const AdminCtx = createContext<Ctx | null>(null);
export const useAdmin = () => {
  const c = useContext(AdminCtx);
  if (!c) throw new Error('AdminCtx manquant');
  return c;
};

// Colonnes lues sur le profil de la personne connectée (sans la signature, lourde).
// V5 : jamais le lien d'alliance (lien), pere, mere, conjoint, le jeton de carte ni les champs financiers :
// le back-office n'en a pas besoin, et la liste des membres vient de liste_membres_bo() (BACKOFFICE_CONTRAT §3.9).
export const COLONNES_PROFIL = [
  'id', 'numero_membre', 'email', 'telephone', 'prenom', 'nom', 'date_naissance', 'ville', 'pays', 'village', 'village_id',
  'departement', 'metier', 'parrain', 'annee_arrivee_parents', 'enfants', 'fratrie',
  'langues', 'langues_codes', 'competences', 'competences_codes', 'disponibilites', 'disponibilites_codes', 'apport', 'apport_codes',
  'foyer_parent_id', 'statut', 'carte_valide_jusquau',
  'role', 'intervenant', 'benevole', 'charte_signee_le', 'consentement_rgpd', 'consentement_image', 'visible_annuaire',
  'consentement_nouvelles', 'saisie_aidee_par', 'fiche_complete', 'created_at', 'fonction_bureau',
].join(',');

export const nomDe = (m?: R | null) => (m ? `${m.prenom ?? ''} ${m.nom ?? ''}`.trim() || m.email || 'Membre' : '—');
export const initiales = (m?: R | null) => (`${(m?.prenom ?? '').trim()[0] ?? ''}${(m?.nom ?? '').trim()[0] ?? ''}`.toUpperCase() || 'DK');
/** Montant en euros : « 30 € » pour un compte rond, sinon toujours deux décimales (« 12,50 € », jamais « 12,5 € »). */
export const eur = (n: any) => { const x = Math.round(Number(n ?? 0) * 100) / 100; return `${x.toLocaleString('fr-FR', Number.isInteger(x) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`; };
export const aujourdhui = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }); // AAAA-MM-JJ
export const jourDe = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
export const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const correspond = (q: string, ...champs: any[]) => {
  const t = sansAccent(q.trim());
  if (!t) return true;
  // recherche par téléphone : « 06 12 34 » retrouve « +33612345678 » et inversement (et +221…, 00221…)
  if (/^[\d\s+().\-/]+$/.test(t) && t.replace(/\D/g, '').length >= 4 && champs.some((c) => typeof c === 'string' && telCorrespond(t, c))) return true;
  const h = sansAccent(champs.filter(Boolean).join(' '));
  return t.split(/\s+/).every((mot) => h.includes(mot));
};

// Statut de carte tel qu'il se vit (une carte « active » dont le 31 décembre est passé est expirée)
export function etatCarte(m: R): { cle: string; libelle: string; ton: 'ok' | 'att' | 'err' } {
  let cle = m.statut ?? 'sans_carte';
  if (cle === 'active' && m.carte_valide_jusquau) {
    if (String(m.carte_valide_jusquau).slice(0, 10) < aujourdhui()) cle = 'expiree';
  }
  return { cle, libelle: STATUTS_CARTE[cle] ?? cle, ton: cle === 'active' ? 'ok' : cle === 'sans_carte' ? 'att' : 'err' };
}
export const estCotisant = (m: R) => (m.formule === 'cotisant' || m.formule === 'senior') && !!m.cotisation_a_jour_jusquau && m.cotisation_a_jour_jusquau >= aujourdhui();

// Export tableur (CSV point-virgule, UTF-8 avec BOM : s'ouvre directement dans Excel)
export function exporterCsv(nomFichier: string, entetes: string[], lignes: any[][]) {
  // tresorerie (E8) : formules neutralisées (=, +, -, @, tabulation, retour chariot en tête de cellule)
  const cel = (x: any) => `"${celluleSure(x).replace(/"/g, '""')}"`;
  const csv = [entetes.map(cel).join(';'), ...lignes.map((l) => l.map(cel).join(';'))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = nomFichier;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function erreurReseau(e: any) {
  const m = String(e?.message ?? e ?? '');
  return (typeof navigator !== 'undefined' && !navigator.onLine) || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(m);
}
export const messageErreur = (e: any) => {
  if (erreurReseau(e)) return 'Pas de réseau pour le moment. Réessayez dans un instant.';
  const m = String(e?.message ?? e ?? '');
  // Messages techniques de la base (en anglais) → phrase claire
  if (e?.code === '42501' || e?.code === 'PGRST301' || /row-level security|permission denied/i.test(m)) return 'Vous n’avez pas le droit de faire cette modification. Si c’est une erreur, demandez à un administrateur.';
  if (/JWT|session/i.test(m) && /expired|invalid/i.test(m)) return 'Votre session a expiré. Reconnectez-vous puis réessayez.';
  if (/duplicate key|unique constraint/i.test(m)) return 'Cet élément existe déjà.';
  if (/violates check constraint|invalid input value/i.test(m)) return 'Une valeur saisie n’est pas acceptée. Vérifiez le formulaire.';
  return m || 'Une erreur est survenue.';
};
/** Une modification « réussie » qui n'a touché aucune ligne a en réalité été refusée par la base. */
export const RIEN_ENREGISTRE = 'Rien n’a été enregistré : vous n’avez pas le droit de modifier cet élément, ou il n’existe plus.';

export async function copier(texte: string) {
  try { await navigator.clipboard.writeText(texte); return true; } catch {
    try {
      const t = document.createElement('textarea'); t.value = texte; document.body.appendChild(t); t.select();
      const ok = document.execCommand('copy'); t.remove(); return ok;
    } catch { return false; }
  }
}

/** Numéro pour tel: / sms: : international (+33612345678) ; un ancien « 06 12… » est lu +33, un ancien numéro sans
 *  indicatif d'un autre pays reste en chiffres (lib/telephone). Lien WhatsApp avec l'indicatif. */
/** `pays` (facultatif) : pays du membre (code ou nom, voir paysProbable) pour lire un ancien numéro sans indicatif. */
export const telNet = (t?: string | null, pays?: string | null) => telComposer(t, pays);
export function whatsapp(t?: string | null, pays?: string | null) { return telWhatsapp(t, pays); }
/** Affichage lisible d'un numéro enregistré (« +33 6 12 34 56 78 », « +221 77 123 45 67 »). */
export const telVu = (t?: string | null, pays?: string | null) => telLisible(t, pays);
export function vibrer(motif: number | number[]) { try { navigator.vibrate?.(motif); } catch { /* sans vibreur */ } }

// ---------- Pictogrammes V9 (jeu unique de l'application, trait 1,75 sur grille 24 ; jamais de personnage) ----------
const P: Record<string, ReactNode> = {
  tableau: <><rect x="3.5" y="3.5" width="7" height="8" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="3.5" y="14.5" width="7" height="6" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /></>,
  scan: <><path d="M3.5 8V5.5a2 2 0 0 1 2-2H8M16 3.5h2.5a2 2 0 0 1 2 2V8M20.5 16v2.5a2 2 0 0 1-2 2H16M8 20.5H5.5a2 2 0 0 1-2-2V16" /><path d="M7 12h10" /></>,
  caisse: <><rect x="3.5" y="6.5" width="17" height="11" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6.5 9.5v.1M17.5 14.5v.1" /></>,
  carnet: <><rect x="5" y="3.5" width="14" height="17" rx="2" /><circle cx="12" cy="10" r="2.6" /><path d="M8.5 16.5c.6-1.8 2-2.8 3.5-2.8s2.9 1 3.5 2.8M3 8h2M3 12h2M3 16h2" /></>,
  ajout: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M12 8v8M8 12h8" /></>,
  demande: <><path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2H19A1.5 1.5 0 0 1 20.5 9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" /><path d="m9 13.5 2.1 2.1L15.2 11.5" /></>,
  annonce: <><path d="M4 10v4a1 1 0 0 0 1 1h2.5l7.5 4.5v-15L7.5 9H5a1 1 0 0 0-1 1z" /><path d="M18.5 9.5a3.5 3.5 0 0 1 0 5" /><path d="M8 15l1.2 4.5" /></>,
  agenda: <><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  journal: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 12h7M9 16h7" /></>,
  plus: <><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></>,
  fermer: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  retour: <path d="M15 5l-7 7 7 7" />,
  suite: <path d="m9 5 7 7-7 7" />,
  tel: <path d="M7.5 3.5 10 8l-2 1.8a11 11 0 0 0 6.2 6.2L16 14l4.5 2.5-.8 3a2 2 0 0 1-2.1 1.4C10.4 20.3 3.7 13.6 3.1 6.4A2 2 0 0 1 4.5 4.3z" />,
  message: <path d="M20.5 11.5c0 4.1-3.8 7.5-8.5 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6c-1.1-1.4-1.8-3.1-1.8-4.9C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.5z" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  clavier: <><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>,
  lampe: <><path d="M9 2h6l-1 7h-4z" /><path d="M10 9h4v11a2 2 0 0 1-4 0z" /></>,
  nuage: <><path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z" /><path d="M3 3l18 18" /></>,
  ok: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  alerte: <><path d="M12 4 2.8 19.5h18.4z" /><path d="M12 10v4.5M12 17.2v.1" /></>,
  export: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v3h16v-3" /></>,
  recherche: <><circle cx="10.75" cy="10.75" r="6.5" /><path d="m15.6 15.6 4.9 4.9" /></>,
  maison: <path d="M3.5 10.5 12 4l8.5 6.5V19.5a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z" />,
  arbre: <><path d="M3.5 9.2C3.5 6.6 7.3 4.5 12 4.5s8.5 2.1 8.5 4.7c0 1-.9 1.6-2.4 1.6H5.9c-1.5 0-2.4-.6-2.4-1.6z" /><path d="M12 10.8v7" /><path d="M8.8 10.8 12 13.6l3.2-2.8" /><path d="M12 17.8c-1.6 1.6-3.6 2.6-6.5 3.2M12 17.8c1.6 1.6 3.6 2.6 6.5 3.2M12 17.8V21" /></>, // picto du fromager (V9)
  sortie: <><path d="M10 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h4" /><path d="M14.5 8l4 4-4 4M18.5 12H9.5" /></>,
  pole: <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></>,
  whatsapp: <><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z" /></>,
  graphique: <><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 6-6" /></>,
  donut: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" /><path d="M12 4v4.5M19.5 14.5l-4.2-1.4" /></>,
  banque: <><path d="M3 10l9-6 9 6" /><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" /></>,
  recu: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  balance: <><path d="M12 4v16M7.5 20h9M5 7.5h14" /><path d="M5 7.5 2.8 13a2.3 2.3 0 0 0 4.4 0zM19 7.5 16.8 13a2.3 2.3 0 0 0 4.4 0z" /></>,
  imprimer: <><path d="M7 9V3h10v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M7 14h10v7H7z" /></>,
  piece: <><path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4" /><path d="M9 13l2 2 4-4" /></>,
  rembourser: <><path d="M4 9h11a5 5 0 0 1 0 10H9" /><path d="M8 5L4 9l4 4" /></>,
  guide: <><path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z" /><path d="M20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z" /></>,
  crayon: <><path d="M4 20h4L19.2 8.8a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  haut: <path d="M5 15l7-7 7 7" />,
  bas: <path d="m6 9 6 6 6-6" />,
  corbeille: <><path d="M4 7h16M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></>,
  equipe: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5c.7-3 3-4.6 6-4.6s5.3 1.6 6 4.6" /><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.5 14.9c1.8.5 3 1.9 3.5 4.1" /></>,
  dossier: <><path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2H19A1.5 1.5 0 0 1 20.5 9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" /><path d="m9 13.5 2.1 2.1L15.2 11.5" /></>,
  mots: <><path d="M4 5h12a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H10l-4 3v-3H4z" /><path d="M8 9h7M8 12h4" /></>,
  cadenas: <><rect x="5.5" y="10.5" width="13" height="10" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  // V9 : pictogrammes ajoutés (trait 1,75 sur grille 24, bouts arrondis)
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  reglages: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  garder: <><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" /><path d="m9.5 9.5 1.8 1.8 3.4-3.6" /></>,
  horloge: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  relance: <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4.5v4h-4" /><path d="M12 8.5V12l2.5 1.5" /></>,
  envoyer: <><path d="M20.5 3.5 10.5 13.5" /><path d="M20.5 3.5 14 20.5l-3.5-7-7-3.5z" /></>,
  cible: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r=".8" /></>,
  doc: <><path d="M6.5 3.5h7l4 4v13h-11z" /><path d="M13.5 3.5v4h4M9 12.5h6M9 16h6" /></>,
  taches: <><path d="m4 6.5 1.6 1.6L8.5 5M4 12.5l1.6 1.6 2.9-3.1M4 18.5l1.6 1.6 2.9-3.1" /><path d="M11.5 7h9M11.5 13h9M11.5 19h6" /></>,
  case: <><path d="M2.5 11.5C6 9.3 9 6.8 12 3.5c3 3.3 6 5.8 9.5 8" /><path d="M5.5 10.5v9.5h13v-9.5" /><path d="M10.5 20v-4.5h3V20" /></>,
  'ajout-personne': <><circle cx="10" cy="8" r="3.8" /><path d="M3 20c.9-3.4 3.7-5.2 7-5.2 1.4 0 2.7.3 3.8.9M18 13.5v6M15 16.5h6" /></>,
  'lien-ext': <><path d="M14 4.5h5.5V10M19.5 4.5l-8 8" /><path d="M17.5 13.5v5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h5" /></>,
  copier: <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></>,
  calendrier: <><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
};
export function Ico({ n, taille = 26, className }: { n: keyof typeof P | string; taille?: number; className?: string }) {
  return (
    <svg className={`ico ${className ?? ''}`} width={taille} height={taille} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">{P[n] ?? null}</svg>
  );
}

// ---------- Feuille (remplace window.confirm) : monte du bas sur téléphone (poignée, pied collé « Annuler / Enregistrer »
// toujours visible, hauteur calée sur visualViewport pour rester au-dessus du clavier) ; centrée sur ordinateur,
// ou latérale (520 px, à droite) avec `cote`. ----------
export function Feuille({ titre, ouverte, fermer, children, large, pied, cote }: {
  titre: string; ouverte: boolean; fermer: () => void; children: ReactNode; large?: boolean; pied?: ReactNode; cote?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // (vérif V9) `fermer` est souvent une fonction écrite en ligne, donc nouvelle à chaque rendu du parent : en dépendance
  // de l'effet, elle le relançait à chaque rafraîchissement (après « Enregistrer le lien », un tri…), et le focus sautait
  // au premier bouton de la feuille, qui défilait vers le haut. On la garde dans une référence.
  const fermerRef = useRef(fermer);
  fermerRef.current = fermer;
  useEffect(() => {
    if (!ouverte) return;
    const avant = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const f = ref.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button:not(.feuille-x)');
      (f ?? ref.current)?.focus();
    }, 30);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') fermerRef.current(); };
    document.addEventListener('keydown', k);
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden';
    // Clavier du téléphone : la feuille se cale sur la partie visible de l'écran, le pied reste au-dessus du clavier
    const vv = window.visualViewport;
    const caler = () => { if (ref.current && vv) ref.current.style.setProperty('--feuille-h', `${Math.round(vv.height)}px`); };
    caler(); vv?.addEventListener('resize', caler);
    return () => { clearTimeout(t); document.removeEventListener('keydown', k); vv?.removeEventListener('resize', caler); document.body.style.overflow = ov; avant?.focus?.(); };
  }, [ouverte]);
  if (!ouverte) return null;
  return (
    <div className={`feuille-fond${cote ? ' cote' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) fermer(); }}>
      <div ref={ref} className={`feuille${large ? ' large' : ''}${cote ? ' cote' : ''}`} role="dialog" aria-modal="true" aria-label={titre} tabIndex={-1}>
        <span className="feuille-poignee" aria-hidden="true" />
        <div className="feuille-tete">
          <h3>{titre}</h3>
          <button type="button" className="feuille-x" onClick={fermer} aria-label="Fermer"><Ico n="fermer" /></button>
        </div>
        <div className="feuille-corps">{children}</div>
        {pied && <div className="feuille-pied">{pied}</div>}
      </div>
    </div>
  );
}

/** État vide : ce qui se passe et, si possible, une action utile (V9). */
export function Vide({ titre, texte, children, icone = 'maison' }: { titre: string; texte?: string; children?: ReactNode; icone?: string }) {
  return <div className="ad-vide"><span className="ad-vide-rond"><Ico n={icone} taille={28} /></span><b>{titre}</b>{texte && <p>{texte}</p>}{children}</div>;
}

/** Chargement : squelette de rangées (plus de « Chargement… » ; le texte reste pour les lecteurs d'écran). */
export function Chargement({ texte = 'Chargement' }: { texte?: string }) {
  return (
    <div className="ad-squelette" role="status" aria-label={texte.replace(/…$/, '')}>
      {[0, 1, 2].map((i) => <span key={i} className="sq-rangee"><i className="sq-o" /><span><i className="sq-l1" /><i className="sq-l2" /></span></span>)}
    </div>);
}

export function Puces<T extends string>({ options, valeur, changer, label }: { options: [T, string, number?][]; valeur: T; changer: (v: T) => void; label: string }) {
  return (
    <div className="puces" role="group" aria-label={label}>
      {options.map(([k, l, n]) => (
        <button key={k} type="button" className="puce-choix" aria-pressed={valeur === k} onClick={() => changer(k)}>
          {l}{n !== undefined && <span className="ad-compte">{n}</span>}
        </button>
      ))}
    </div>
  );
}
