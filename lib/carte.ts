'use client';
/** État de la carte, nommé pareil partout (constats P59-1, P59-4) : accueil, Ma carte, Mes paiements, Demandes, Messages,
 *  répertoire, agenda, site. Une carte « active » dont le 31 décembre est passé est EXPIRÉE, même si la base n'a pas encore
 *  basculé son statut (même règle que la base : carte_valide, et que /carte et /verif). */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { finCarte } from '@/lib/donnees';

export type EtatCarte = 'active' | 'expiree' | 'suspendue' | 'jamais';
export type ProfilCarte = { statut?: string | null; carte_valide_jusquau?: string | null } | null | undefined;
export type InfosCarte = {
  etat: EtatCarte;
  /** Fin de validité (AAAA-MM-JJ) ou null. */
  fin: string | null;
  /** « 28/12/2026 » */
  finTexte: string;
  /** « Carte expirée le 28/12/2026 », « Carte en attente de paiement », « Carte suspendue », « Carte active jusqu'au 31/12/2027 » */
  titre: string;
  /** Pour une ligne courte : « Expirée le 28/12/2026 », « En attente de paiement », « Suspendue », « Active jusqu'au 31/12/2027 » */
  court: string;
  /** Le geste : « Renouveler ma carte · 30 € », « Activer ma carte · 30 € », « Voir avec la trésorerie » */
  bouton: string;
  /** Le verbe seul : « renouveler », « activer » (« Comment renouveler ma carte ») */
  verbe: string;
};

export const TARIF_CARTE = '30 €';
const jourParis = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
const jjmmaaaa = (d?: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');

export function etatCarte(p: ProfilCarte): InfosCarte {
  const fin = p?.carte_valide_jusquau ? String(p.carte_valide_jusquau).slice(0, 10) : null;
  const passee = !!fin && fin < jourParis();
  const etat: EtatCarte = !p ? 'jamais'
    : p.statut === 'suspendue' ? 'suspendue'
    : p.statut === 'active' && !passee ? 'active'
    : p.statut === 'expiree' || (p.statut === 'active' && passee) || (!!fin && passee) ? 'expiree'
    : 'jamais';
  const finTexte = jjmmaaaa(fin);
  switch (etat) {
    case 'active': return { etat, fin, finTexte, titre: `Carte active jusqu’au ${finTexte}`, court: `Active jusqu’au ${finTexte}`, bouton: `Renouveler ma carte · ${TARIF_CARTE}`, verbe: 'renouveler' };
    case 'expiree': return { etat, fin, finTexte, titre: finTexte ? `Carte expirée le ${finTexte}` : 'Carte expirée', court: finTexte ? `Expirée le ${finTexte}` : 'Expirée', bouton: `Renouveler ma carte · ${TARIF_CARTE}`, verbe: 'renouveler' };
    case 'suspendue': return { etat, fin, finTexte, titre: 'Carte suspendue', court: 'Suspendue', bouton: 'Voir avec la trésorerie', verbe: 'réactiver' };
    default: return { etat, fin, finTexte, titre: 'Carte en attente de paiement', court: 'En attente de paiement', bouton: `Activer ma carte · ${TARIF_CARTE}`, verbe: 'activer' };
  }
}

/** Ce qui reste ouvert et ce qui est en pause, dit au même endroit que le blocage (« carte obligatoire » expliqué). */
export function avisCarte(c: InfosCarte, ou: 'demandes' | 'salons' | 'repertoire' | 'service' = 'demandes'): string {
  const debut = c.etat === 'expiree' ? `${c.titre}.` : c.etat === 'suspendue' ? 'Votre carte est suspendue.' : 'Votre carte est en attente de paiement.';
  const reprise = c.etat === 'expiree' ? `dès le renouvellement (${TARIF_CARTE}, valable jusqu’au 31 décembre ${finCarte().slice(0, 4)})`
    : c.etat === 'suspendue' ? 'quand la trésorerie l’aura réactivée'
    : `dès qu’elle est activée (${TARIF_CARTE} par an)`;
  switch (ou) {
    case 'salons': return `${debut} Vous lisez toujours les annonces officielles. Les salons de la maison, pour écrire à la famille, s’ouvrent ${reprise}.`;
    case 'repertoire': return `${debut} Le répertoire de la famille s’ouvre ${reprise}.`;
    case 'service': return `${debut} Ce service s’ouvre ${reprise}.`;
    default: return `${debut} Les demandes s’ouvrent avec une carte valable, ${reprise}. Restent ouverts : le service « Adhésion & carte », l’avocate, les annonces, l’agenda et le numéro d’urgence.`;
  }
}

/* ---------------------------------------------------------------- Carte de la personne connectée (une lecture par page) */
let courant: ProfilCarte = undefined;
let lecture: Promise<void> | null = null;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

/** Les écrans qui ont déjà le profil le donnent : pas de seconde lecture. */
export function definirCarte(p: ProfilCarte) {
  if (!p) return;
  const n = { statut: p.statut ?? null, carte_valide_jusquau: p.carte_valide_jusquau ?? null };
  if (courant && courant.statut === n.statut && courant.carte_valide_jusquau === n.carte_valide_jusquau) return;
  courant = n; prevenir();
}

function lire() {
  if (lecture || courant !== undefined) return;
  lecture = (async () => {
    try {
      const sb = createClient();
      const { data: u } = await sb.auth.getUser();
      if (!u.user) { courant = null; prevenir(); return; }
      const { data } = await sb.from('profils').select('statut,carte_valide_jusquau').eq('id', u.user.id).maybeSingle();
      if (courant === undefined) { courant = (data as ProfilCarte) ?? null; prevenir(); }
    } catch { /* hors ligne : on reste sur « inconnu » */ }
  })();
}

/** null tant que l'état n'est pas connu (pas de mauvais mot affiché pendant le chargement). */
export function useEtatCarte(): InfosCarte | null {
  const p = useSyncExternalStore((f) => { abonnes.add(f); return () => { abonnes.delete(f); }; }, () => courant, () => undefined);
  useEffect(() => { lire(); }, []);
  return p === undefined ? null : etatCarte(p);
}

/* ---------------------------------------------------------------- Paiement en ligne ouvert ? (décision du président : actif) */
export type EtatPaiementEnLigne = { actif: boolean; test?: boolean; pause?: boolean };
let enLigne: Promise<EtatPaiementEnLigne> | null = null;
export function lirePaiementEnLigne(): Promise<EtatPaiementEnLigne> {
  if (!enLigne) enLigne = fetch('/api/paiement').then((r) => r.json()).catch(() => ({ actif: false }));
  return enLigne;
}
/** null pendant la lecture ; les textes ne disent jamais « bientôt » : en ligne s'il est ouvert, sinon la trésorerie. */
export function usePaiementEnLigne(): EtatPaiementEnLigne | null {
  const [e, setE] = useState<EtatPaiementEnLigne | null>(null);
  useEffect(() => { let vivant = true; lirePaiementEnLigne().then((x) => { if (vivant) setE(x); }); return () => { vivant = false; }; }, []);
  return e;
}

/* ---------------------------------------------------------------- Reçus : période couverte et prochain paiement */
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const dateCourte = (d: string) => { const [a, m, j] = d.slice(0, 10).split('-').map(Number); return `${j} ${MOIS_COURTS[m - 1]} ${a}`; };

/** « Carte 2027 », « Cotisation · 29 déc. 2026 → 29 janv. 2027 » ; null si le reçu n'a pas de période (on garde le libellé simple). */
export function periodeRecu(x: { objet?: string; periode_du?: string | null; periode_au?: string | null; sens?: string; note?: string | null }): string | null {
  if (x.sens === 'remboursement') return null;
  if (x.objet === 'carte' && x.periode_au) return `Carte ${x.periode_au.slice(0, 4)}`;
  if ((x.objet === 'cotisation_mensuelle' || x.objet === 'cotisation_senior') && x.periode_du && x.periode_au)
    return `${x.objet === 'cotisation_senior' ? 'Cotisation senior' : 'Cotisation'} · ${dateCourte(x.periode_du)} → ${dateCourte(x.periode_au)}`;
  // Reçu d'avant la période calculée : la note de la trésorerie (« Janvier 2027 ») dit le mois
  if ((x.objet === 'cotisation_mensuelle' || x.objet === 'cotisation_senior') && x.note && /^[A-Za-zéû]+ \d{4}$/.test(x.note.trim())) return `Cotisation ${x.note.trim().toLowerCase()}`;
  return null;
}
