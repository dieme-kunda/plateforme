'use client';
// Outils partagés du back-office : types, formats, export tableur, pictogrammes, feuille modale, contexte.
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { STATUTS_CARTE } from '@/lib/donnees';

export type R = Record<string, any>;

export type Vue = 'accueil' | 'personnes' | 'dossier' | 'tableau' | 'forum' | 'caisse' | 'finances' | 'membres' | 'demandes' | 'communication' | 'villages' | 'journal' | 'poles' | 'pole' | 'guides' | 'equipe' | 'mots' | 'documents' | 'avenir' | 'administratif' | 'offres' | 'a-revoir' | 'listes' | 'ecrire' | 'deces' | 'une' | 'donnees' | 'organigramme' | 'courrier' | 'courrier-service'; // L4 : écrire aux membres, décès signalés ; intégration : organiser l'accueil (L6), données personnelles (L3) ; organigramme (L12) ; courrier (L13)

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
  const cel = (x: any) => `"${String(x ?? '').replace(/"/g, '""')}"`;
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

/** Numéro sans espaces pour tel: ; lien WhatsApp (numéro français 06… → 336…). */
export const telNet = (t?: string | null) => (t ?? '').replace(/[^\d+]/g, '');
export function whatsapp(t?: string | null) {
  let n = telNet(t);
  if (n.startsWith('+')) n = n.slice(1);
  else if (n.startsWith('00')) n = n.slice(2);
  else if (n.startsWith('0') && n.length === 10) n = `33${n.slice(1)}`;
  return n ? `https://wa.me/${n}` : '';
}
export function vibrer(motif: number | number[]) { try { navigator.vibrate?.(motif); } catch { /* sans vibreur */ } }

// ---------- Pictogrammes (trait bronze, jamais de personnage) ----------
const P: Record<string, ReactNode> = {
  tableau: <><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="5" rx="2" /><rect x="13" y="10" width="8" height="11" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /></>,
  scan: <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" /><path d="M7 12h10" /></>,
  caisse: <><rect x="2" y="6" width="20" height="13" rx="2" /><circle cx="12" cy="12.5" r="3" /><path d="M6 6V4h12v2" /></>,
  carnet: <><path d="M5 3h12a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2z" /><path d="M5 17a2 2 0 0 1 2-2h12" /><path d="M9 7h6M9 10h4" /></>,
  ajout: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M12 8v8M8 12h8" /></>,
  demande: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></>,
  annonce: <><path d="M3 10v4h3l7 4V6L6 10z" /><path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11" /></>,
  agenda: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M8 14h3v3H8z" /></>,
  journal: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 12h7M9 16h7" /></>,
  plus: <><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></>,
  fermer: <path d="M6 6l12 12M18 6L6 18" />,
  retour: <path d="M15 5l-7 7 7 7" />,
  suite: <path d="M9 5l7 7-7 7" />,
  tel: <path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z" />,
  message: <><path d="M4 4h16v12H8l-4 4z" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  clavier: <><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>,
  lampe: <><path d="M9 2h6l-1 7h-4z" /><path d="M10 9h4v11a2 2 0 0 1-4 0z" /></>,
  nuage: <><path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z" /><path d="M3 3l18 18" /></>,
  ok: <path d="M5 12l5 5 9-10" />,
  alerte: <><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18h.01" /></>,
  export: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v3h16v-3" /></>,
  recherche: <><circle cx="11" cy="11" r="7" /><path d="M16 16l5 5" /></>,
  maison: <><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></>,
  arbre: <><path d="M12 21v-7" /><circle cx="12" cy="8" r="5" /><path d="M7 21h10" /></>,
  sortie: <><path d="M15 4h4v16h-4" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
  pole: <><circle cx="12" cy="12" r="3" /><circle cx="5" cy="6" r="2" /><circle cx="19" cy="6" r="2" /><circle cx="5" cy="18" r="2" /><circle cx="19" cy="18" r="2" /><path d="M7 7l3 3M17 7l-3 3M7 17l3-3M17 17l-3-3" /></>,
  whatsapp: <><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z" /></>,
  graphique: <><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 6-6" /></>,
  donut: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" /><path d="M12 4v4.5M19.5 14.5l-4.2-1.4" /></>,
  banque: <><path d="M3 10l9-6 9 6" /><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" /></>,
  recu: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  balance: <><path d="M12 4v16M7 20h10M4 8h16" /><path d="M4 8l-2 6h6zM20 8l-2 6h6z" /></>,
  imprimer: <><path d="M7 9V3h10v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M7 14h10v7H7z" /></>,
  piece: <><path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4" /><path d="M9 13l2 2 4-4" /></>,
  rembourser: <><path d="M4 9h11a5 5 0 0 1 0 10H9" /><path d="M8 5L4 9l4 4" /></>,
  guide: <><path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z" /><path d="M20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z" /></>,
  crayon: <><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></>,
  haut: <path d="M5 15l7-7 7 7" />,
  bas: <path d="M5 9l7 7 7-7" />,
  corbeille: <><path d="M4 7h16M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></>,
  equipe: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.6" /><path d="M15.6 14.3c3 .3 5.4 2.7 5.4 5.7" /></>,
  dossier: <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M8 13h8M8 16h5" /></>,
  mots: <><path d="M4 5h12a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H10l-4 3v-3H4z" /><path d="M8 9h7M8 12h4" /></>,
  cadenas: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
};
export function Ico({ n, taille = 26, className }: { n: keyof typeof P | string; taille?: number; className?: string }) {
  return (
    <svg className={`ico ${className ?? ''}`} width={taille} height={taille} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{P[n] ?? null}</svg>
  );
}

// ---------- Feuille (remplace window.confirm) : monte du bas sur téléphone, centrée sur ordinateur ----------
export function Feuille({ titre, ouverte, fermer, children, large, pied }: {
  titre: string; ouverte: boolean; fermer: () => void; children: ReactNode; large?: boolean; pied?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouverte) return;
    const avant = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const f = ref.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button:not(.feuille-x)');
      (f ?? ref.current)?.focus();
    }, 30);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', k);
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { clearTimeout(t); document.removeEventListener('keydown', k); document.body.style.overflow = ov; avant?.focus?.(); };
  }, [ouverte, fermer]);
  if (!ouverte) return null;
  return (
    <div className="feuille-fond" onMouseDown={(e) => { if (e.target === e.currentTarget) fermer(); }}>
      <div ref={ref} className={`feuille${large ? ' large' : ''}`} role="dialog" aria-modal="true" aria-label={titre} tabIndex={-1}>
        <div className="feuille-tete">
          <h3>{titre}</h3>
          <button className="feuille-x" onClick={fermer} aria-label="Fermer"><Ico n="fermer" /></button>
        </div>
        <div className="feuille-corps">{children}</div>
        {pied && <div className="feuille-pied">{pied}</div>}
      </div>
    </div>
  );
}

export function Vide({ titre, texte, children }: { titre: string; texte?: string; children?: ReactNode }) {
  return <div className="ad-vide"><Ico n="maison" taille={40} /><b>{titre}</b>{texte && <p>{texte}</p>}{children}</div>;
}

export function Chargement({ texte = 'Chargement…' }: { texte?: string }) {
  return <p className="ad-charge" role="status">{texte}</p>;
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
