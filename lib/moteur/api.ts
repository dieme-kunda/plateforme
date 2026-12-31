'use client';
// La SEULE couche d'accès du moteur des demandes (moteur = 2). Tous les noms de fonctions et de paramètres de la base sont ici,
// d'après MOTEUR-DEMANDES-CONCEPTION.md v2 § 2.11 ; à aligner sur MOTEUR-API.md (contrat du développeur SQL) dès qu'il existe.
// Les écrans n'appellent jamais sb.rpc pour le moteur ailleurs que par ce fichier.
// Aucune donnée simulée ici : les tests interceptent ces appels réseau dans leurs propres fichiers (tests/moteur/).
import type { SupabaseClient } from '@supabase/supabase-js';
import { fonctionManquante, messageBase } from '@/lib/parcours';
import type {
  Avis, BlocCoche, CatalogueDepot, EspaceMoteur, FicheEquipe, FicheFamille, Issue, LigneJournee, Niveau, Prochaine,
  ResultatDepot, ResultatEnvoi, Uuid,
} from './types';

type SB = SupabaseClient;
export type Erreur = { message: string; code?: string; hint?: string } | null;
export type Rep<T> = { data: T | null; error: Erreur };

const premier = <T,>(d: unknown): T | null => (Array.isArray(d) ? (d[0] as T) ?? null : (d as T) ?? null);
async function rpc<T>(sb: SB, fn: string, args: Record<string, unknown> = {}): Promise<Rep<T>> {
  try {
    const { data, error } = await sb.rpc(fn, args);
    return { data: error ? null : premier<T>(data), error: error ? { message: error.message, code: error.code, hint: error.hint } : null };
  } catch {
    return { data: null, error: { message: 'Pas de connexion. Réessayez.' } };
  }
}
async function rpcListe<T>(sb: SB, fn: string, args: Record<string, unknown> = {}): Promise<Rep<T[]>> {
  try {
    const { data, error } = await sb.rpc(fn, args);
    return { data: error ? null : ((data as T[]) ?? []), error: error ? { message: error.message, code: error.code, hint: error.hint } : null };
  } catch {
    return { data: null, error: { message: 'Pas de connexion. Réessayez.' } };
  }
}
/** La base n'a pas encore le moteur : l'écran garde l'ancien chemin, sans bruit. */
export const moteurAbsent = (e: Erreur) => fonctionManquante(e);
/** Phrase à afficher pour un refus de la base (dk_refus : phrase française prête), sinon un message simple. */
export const phraseErreur = (e: Erreur, defaut = 'Cela n’a pas marché. Réessayez.') => messageBase(e, defaut);

/* ================================================================== Famille */
// Cache court du catalogue (60 s) : il change par publication, pas pendant une visite.
let cacheCatalogue: { t: number; v: CatalogueDepot } | null = null;
export async function catalogueDepot(sb: SB, frais = false): Promise<Rep<CatalogueDepot>> {
  if (!frais && cacheCatalogue && Date.now() - cacheCatalogue.t < 60_000) return { data: cacheCatalogue.v, error: null };
  const r = await rpc<CatalogueDepot>(sb, 'catalogue_depot');
  if (r.data) cacheCatalogue = { t: Date.now(), v: r.data };
  return r;
}
const cacheFiches = new Map<string, { t: number; v: FicheFamille }>();
export async function ficheFamille(sb: SB, cle: string): Promise<Rep<FicheFamille>> {
  const c = cacheFiches.get(cle);
  if (c && Date.now() - c.t < 60_000) return { data: c.v, error: null };
  const r = await rpc<FicheFamille>(sb, 'fiche_famille', { p_cle: cle });
  if (r.data) cacheFiches.set(cle, { t: Date.now(), v: r.data });
  return r;
}
export type Depot = {
  tuile: string; choixTri?: number | null; reponses: Record<string, string>; mots?: string | null;
  pour?: Uuid | null; contact?: { mode: 'appel' | 'message' | 'email'; valeur: string; creneau?: string | null } | null;
  accordSante?: boolean; urgent?: boolean | null;
};
export function deposerAide(sb: SB, d: Depot): Promise<Rep<ResultatDepot>> {
  return rpc<ResultatDepot>(sb, 'deposer_aide', {
    p_tuile: d.tuile, p_choix_tri: d.choixTri ?? null, p_reponses: { ...d.reponses, ...(d.urgent != null ? { est_ce_urgent: d.urgent ? 'Oui' : 'Non' } : {}) },
    p_mots: d.mots?.trim() || null, p_vocal: null, p_pour: d.pour ?? null, p_contact: d.contact ?? null, p_accord_sante: !!d.accordSante,
  });
}
export const repondreCarte = (sb: SB, carte: Uuid, reponse: string) => rpc<{ ok: boolean }>(sb, 'repondre_carte', { p_carte: carte, p_reponse: reponse });
export const familleCestFait = (sb: SB, aide: Uuid, ligne: string) => rpc<{ ok: boolean }>(sb, 'famille_c_est_fait', { p_aide: aide, p_ligne: ligne });
export const donnerAvis = (sb: SB, aide: Uuid, avis: Avis) => rpc<{ ok: boolean }>(sb, 'donner_avis', { p_aide: aide, p_avis: avis });

/** Message de la famille dans le fil (chemin de production : insertion directe, la garde de la base force genre et blocs). */
export async function ecrireDansLeFil(sb: SB, id: Uuid, demande: Uuid, contenu: string): Promise<Rep<{ id: Uuid }>> {
  const { data, error } = await sb.from('demande_messages').insert({ id, demande_id: demande, contenu }).select('id').single();
  return { data: (data as { id: Uuid } | null) ?? null, error: error ? { message: error.message, code: error.code, hint: error.hint } : null };
}

/** Pièce sur une ligne du dossier (ou sans ligne : l'accompagnante la range). La base impose la nature, le coffre et le nom. */
export async function deposerPieceLigne(sb: SB, demande: Uuid, aide: Uuid | null, ligne: string | null, f: Blob, nomFichier: string): Promise<string | null> {
  if (f.size > 10 * 1048576) return 'Ce fichier dépasse 10 Mo.';
  const propre = nomFichier.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80) || 'piece';
  const chemin = `demandes/${demande}/${Date.now()}-${ligne ?? 'autre'}-${propre}`;
  const up = await sb.storage.from('pieces').upload(chemin, f, { contentType: f.type || undefined, upsert: false });
  if (up.error) return 'Le papier n’a pas pu partir. Vérifiez la connexion, puis réessayez.';
  const { error } = await sb.from('demande_pieces').insert({
    demande_id: demande, aide_id: aide, ligne_id: ligne, nature: 'autre', chemin, nom_fichier: nomFichier, type_mime: f.type || null, taille: f.size,
  });
  if (error) { await sb.storage.from('pieces').remove([chemin]); return phraseErreur({ message: error.message, code: error.code }, 'Le papier n’a pas pu être enregistré. Réessayez.'); }
  return null;
}

/* ================================================================== Lecture commune */
export const espaceMoteur = (sb: SB, demande: Uuid) => rpc<EspaceMoteur>(sb, 'espace_moteur', { p_demande: demande });
/** Moteur de la demande (1 : ancien affichage, 2 : nouveau). Sans la colonne en base : 1. */
export async function moteurDe(sb: SB, demande: Uuid): Promise<1 | 2> {
  const { data, error } = await sb.from('demandes').select('moteur').eq('id', demande).maybeSingle();
  return !error && (data as { moteur?: number } | null)?.moteur === 2 ? 2 : 1;
}

/* ================================================================== Équipe */
export const maJourneeMoteur = (sb: SB) => rpcListe<LigneJournee>(sb, 'ma_journee_moteur');
const cacheEquipe = new Map<string, { t: number; v: FicheEquipe }>();
/** Fiche complète (équipe des pôles, hors relève) : la version publiée (§ 1.6). */
export async function ficheEquipe(sb: SB, cle: string): Promise<Rep<FicheEquipe>> {
  const c = cacheEquipe.get(cle);
  if (c && Date.now() - c.t < 60_000) return { data: c.v, error: null };
  const { data, error } = await sb.from('fiches_route').select('cle,version,contenu').eq('cle', cle).eq('statut', 'publiee').maybeSingle();
  if (error) return { data: null, error: { message: error.message, code: error.code } };
  const d = data as { cle: string; version: number; contenu: FicheEquipe } | null;
  if (!d) return { data: null, error: { message: 'Fiche introuvable.' } };
  const v = { ...d.contenu, cle: d.cle, version: d.version };
  cacheEquipe.set(cle, { t: Date.now(), v });
  return { data: v, error: null };
}
export const envoyerPremierRetour = (sb: SB, aide: Uuid, cartes: string[], texte: string, rdv?: { jour: string; heure: string } | null) =>
  rpc<ResultatEnvoi>(sb, 'envoyer_premier_retour', { p_aide: aide, p_cartes: cartes, p_texte: texte, p_rdv: rdv ?? null });
export const envoyerMessageCompose = (sb: SB, aide: Uuid, blocs: BlocCoche[], prochaine: Prochaine, texte: string) =>
  rpc<ResultatEnvoi>(sb, 'envoyer_message_compose', { p_aide: aide, p_blocs: blocs, p_prochaine: prochaine, p_texte: texte });
export type CompteRendu = { dit: string; vous_faites: string; nous_faisons: string };
export const noterAppel = (sb: SB, aide: Uuid, joint: boolean, compteRendu: CompteRendu | null, lignes: string[], prochaine: Prochaine | null) =>
  rpc<ResultatEnvoi>(sb, 'noter_appel', { p_aide: aide, p_joint: joint, p_compte_rendu: compteRendu, p_lignes: lignes, p_prochaine: prochaine });
export const accuserReception = (sb: SB, aide: Uuid) => rpc<{ ok: boolean }>(sb, 'accuser_reception', { p_aide: aide });
export const franchirEtape = (sb: SB, aide: Uuid, etape: string, preuve: string, ref?: Uuid | null) =>
  rpc<{ ok: boolean }>(sb, 'franchir_etape', { p_aide: aide, p_etape: etape, p_preuve_type: preuve, p_preuve_ref: ref ?? null });
export const pieceARefaire = (sb: SB, aide: Uuid, ligne: string, raison: string) => rpc<{ ok: boolean }>(sb, 'piece_a_refaire', { p_aide: aide, p_ligne: ligne, p_raison: raison });
export const rangerPiece = (sb: SB, piece: Uuid, aide: Uuid, ligne: string) => rpc<{ ok: boolean }>(sb, 'ranger_piece', { p_piece: piece, p_aide: aide, p_ligne: ligne });
export const changerVariante = (sb: SB, aide: Uuid, variante: string) => rpc<{ ok: boolean }>(sb, 'changer_variante', { p_aide: aide, p_variante: variante });
export const ajouterAide = (sb: SB, demande: Uuid, tuile: string, fiche: string, depuis?: Uuid | null) =>
  rpc<{ aide_id: Uuid }>(sb, 'ajouter_aide', { p_demande: demande, p_tuile: tuile, p_fiche: fiche, p_depuis_aide: depuis ?? null });
export const reglerUrgence = (sb: SB, aide: Uuid, niveau: Niveau, raison: string) => rpc<{ ok: boolean }>(sb, 'regler_urgence', { p_aide: aide, p_niveau: niveau, p_raison: raison });
export const annulerDiffere = (sb: SB, aide: Uuid) => rpc<{ ok: boolean }>(sb, 'annuler_differe', { p_aide: aide });
export const cloturerAide = (sb: SB, aide: Uuid, issue: Exclude<Issue, 'suite'>, phrase: string) => rpc<{ ok: boolean }>(sb, 'cloturer_aide', { p_aide: aide, p_issue: issue, p_phrase: phrase });
