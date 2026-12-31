'use client';
// La SEULE couche d'accès du moteur des demandes (moteur = 2). Tous les noms de fonctions et de paramètres de la base sont ici,
// alignés sur MOTEUR-API.md v1 (contrat du développeur SQL, 31/12), avec la conception v2 § 2.11 en repli de lecture.
// Les écrans n'appellent jamais sb.rpc pour le moteur ailleurs que par ce fichier.
// Aucune donnée simulée ici : les tests interceptent ces appels réseau dans leurs propres fichiers (tests/moteur/).
import type { SupabaseClient } from '@supabase/supabase-js';
import { fonctionManquante, messageBase } from '@/lib/parcours';
import { cheminPiece, estIdentite, extension, NOM_IDENTITE, nomPiece } from './pieces';
import { lignesAvecPiece } from './coffreRelais';
import { etatMoteur } from './presence';
import type {
  Avis, CatalogueDepot, EspaceMoteur, FicheEquipe, FicheFamille, Issue, LigneJournee, Niveau, Prochaine,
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

/* ================================================================== Normalisation (contrat MOTEUR-API.md v1 → types de l'écran)
 * Le contrat peut gagner des champs ; on lit les deux formes (celle du contrat et celle de la conception) pour qu'un écart de nom
 * ne casse pas l'écran. Tout l'alignement tient ici. */
type Brut = Record<string, any>;
export function normCatalogue(r: Brut): CatalogueDepot {
  return {
    version: r.version ?? 1, carte_valable: !!(r.carte_valable ?? r.carte_valide), numeros: r.numeros ?? null,
    poles: (r.poles ?? []).map((p: Brut) => ({ ...p, tuiles: (p.tuiles ?? []).map((t: Brut) => ({
      ...t, tri: t.tri ? { ...t.tri, choix: (t.tri.choix ?? []).map((c: Brut, i: number) => ({ ...c, index: c.index ?? i })) } : null })) })),
  };
}
export function normFiche<T extends FicheFamille>(r: Brut): T {
  const accord = r.depot?.accord ?? (r.accord_sante ? (typeof r.accord_sante === 'string' ? { texte: r.accord_sante } : r.accord_sante) : null);
  const variantes = r.variantes ?? (r.etapes && typeof r.etapes === 'object' ? Object.entries(r.etapes).map(([id, etapes]) => ({ id, etapes })) : []);
  return { ...r, version: r.version ?? 1, depot: { ...(r.depot ?? {}), questions: r.depot?.questions ?? [], accord }, variantes } as T;
}
const quand = (i: number) => new Date(Date.UTC(2000, 0, 1, 0, 0, i)).toISOString();
export async function normEspace(sb: SB, r: Brut): Promise<EspaceMoteur> {
  const d = r.demande ?? {};
  const acc = d.accompagnante == null ? null : typeof d.accompagnante === 'string' ? { id: d.accompagnante_id ?? '', prenom: d.accompagnante } : d.accompagnante;
  const brutes: Brut[] = r.aides ?? [];
  const aides = brutes.map((a, i) => ({
    ...a, demande_id: d.id, fiche_cle: a.fiche_cle ?? a.fiche, fiche_version: a.fiche_version ?? 1, tuile_id: a.tuile_id ?? a.tuile,
    pole_affiche: a.pole_affiche ?? d.pole_affiche ?? d.pole ?? null,
    objectif_reponse_le: a.objectif_reponse_le ?? a.objectif_le ?? null,
    pct: a.barre === false ? null : a.pct ?? null,
    segments: Array.isArray(a.segments) ? a.segments.map((x: Brut) => ({ id: x.id, nom: x.nom, palier: x.palier ?? x.a, fait: x.fait })) : null,
    prochaine_action: a.prochaine_action ?? a.prochaine?.action ?? null, prochaine_qui: a.prochaine_qui ?? a.prochaine?.qui ?? null, prochaine_le: a.prochaine_le ?? a.prochaine?.le ?? null,
    ajoutee_le: a.ajoutee_le ?? quand(i),
  }));
  const dossier = r.dossier ?? brutes.flatMap((a) => (a.dossier ?? []).map((l: Brut) => ({ ...l, aide_id: a.id, ligne_id: l.ligne_id ?? l.ligne })));
  const cartes = r.cartes ?? (r.carte ? [{ ...r.carte, choix: r.carte.choix ?? [], visible: true, creee_le: r.carte.creee_le ?? '' }] : []);
  const differes = r.differes ?? brutes.filter((a) => a.differe).map((a) => ({ aide_id: a.id, auteur_id: a.differe.auteur_id ?? '', auteur_prenom: a.differe.par ?? a.differe.auteur_prenom ?? null, acte: a.differe.acte, part_le: a.differe.part_le, apercu: a.differe.apercu ?? null }));
  const niveau = r.niveau ?? 'famille';
  // Contrat v2 : messages {id, le, genre, aide_id, auteur, texte} ; pièces {id, aide_id, ligne, nom, libelle, le, remplacee, confidentiel}
  let messages = Array.isArray(r.messages) ? r.messages.map((x: Brut) => ({
    id: x.id, created_at: x.created_at ?? x.le, contenu: x.contenu ?? x.texte ?? '', genre: x.genre ?? null, aide_id: x.aide_id ?? null,
    auteur_id: x.auteur_id ?? null, auteur_nom: x.auteur_nom ?? (x.auteur && x.auteur !== 'famille' ? x.auteur : null),
  })) : undefined;
  if (!messages && niveau !== 'supervision' && niveau !== 'resume') {
    const m = await sb.from('demande_messages').select('id,auteur_id,auteur_nom,contenu,created_at,aide_id,genre').eq('demande_id', d.id).eq('interne', false).order('created_at');
    messages = m.error ? [] : m.data ?? [];
  }
  let pieces = Array.isArray(r.pieces) ? r.pieces.map((x: Brut) => ({ ...x, ligne_id: x.ligne_id ?? x.ligne ?? null, nom_fichier: x.nom_fichier ?? x.nom ?? null, created_at: x.created_at ?? x.le })) : undefined;
  if (!pieces && niveau === 'suivi') {
    const p = await sb.from('demande_pieces').select('id,aide_id,ligne_id,nom_fichier,libelle,chemin,type_mime,taille,confidentiel,remplacee,created_at').eq('demande_id', d.id).order('created_at');
    pieces = p.error ? [] : p.data ?? [];
  }
  return {
    niveau, nuit: !!r.nuit, cartes_en_attente: r.cartes_en_attente ?? null, aides,
    // la base ne donne pas piece_id sur les lignes : on le prend de la pièce non remplacée de la ligne (« Voir » sur une ligne reçue)
    dossier: lignesAvecPiece(dossier, pieces ?? []), cartes, differes, messages: messages ?? [], pieces: pieces ?? [], coffre: r.coffre?.acces ?? null,
    // pôle relais pas encore engagé : l'engagement de confidentialité à signer (le même que le panneau « Coffre »)
    engagement: r.coffre?.engagement ?? null,
    nb_pieces_coffre: r.nb_pieces_coffre ?? r.coffre?.nombre ?? null,
    demande: { ...d, moteur: 2, pole_affiche: d.pole_affiche ?? d.pole ?? null, accompagnante: acc, personne_prenom: d.personne_prenom ?? d.prenom ?? null, created_at: d.created_at ?? d.cree_le ?? '' },
  } as EspaceMoteur;
}
const normEnvoi = (r: Brut | null): ResultatEnvoi | null => (r ? { ...r, differe: !!(r.differe ?? r.programme), part_le: r.part_le ?? null } : null);

/* ================================================================== Famille */
// Cache court du catalogue (60 s) : il change par publication, pas pendant une visite.
let cacheCatalogue: { t: number; v: CatalogueDepot } | null = null;
export async function catalogueDepot(sb: SB, frais = false): Promise<Rep<CatalogueDepot>> {
  if (!frais && cacheCatalogue && Date.now() - cacheCatalogue.t < 60_000) return { data: cacheCatalogue.v, error: null };
  const r = await rpc<Brut>(sb, 'catalogue_depot');
  if (!r.data) return { data: null, error: r.error };
  const v = normCatalogue(r.data);
  cacheCatalogue = { t: Date.now(), v };
  return { data: v, error: null };
}
/** Le catalogue, seulement si le moteur est COMPLET en base (M0 et M1) ; sinon false : l'écran garde l'ancien formulaire. */
export async function moteurDisponible(sb: SB): Promise<CatalogueDepot | false> {
  const c = await catalogueDepot(sb);
  if (!c.data) return false;
  const sonde = await rpc<Brut>(sb, 'espace_moteur', { p_demande: '00000000-0000-4000-8000-000000000000' });
  return etatMoteur({ catalogue: c.data, erreurCatalogue: c.error, erreurSonde: sonde.error }) === 'complet' ? c.data : false;
}
const cacheFiches = new Map<string, { t: number; v: FicheFamille }>();
export async function ficheFamille(sb: SB, cle: string): Promise<Rep<FicheFamille>> {
  const c = cacheFiches.get(cle);
  if (c && Date.now() - c.t < 60_000) return { data: c.v, error: null };
  const r = await rpc<Brut>(sb, 'fiche_famille', { p_cle: cle });
  if (!r.data) return { data: null, error: r.error };
  const v = normFiche<FicheFamille>(r.data);
  cacheFiches.set(cle, { t: Date.now(), v });
  return { data: v, error: null };
}
/** Une réponse au dépôt : un choix, une liste, ou {choix, date} pour un choix qui porte une date ; un texte pour une saisie. */
export type ReponseDepot = string | string[] | { choix: string; date: string };
export type Depot = {
  tuile: string; choixTri?: number | null; reponses: Record<string, ReponseDepot>; mots?: string | null;
  pour?: Uuid | null; contact?: { canal: 'appel' | 'message'; creneau?: string | null } | null; accordSante?: boolean;
};
export async function deposerAide(sb: SB, d: Depot): Promise<Rep<ResultatDepot>> {
  const r = await rpc<Brut>(sb, 'deposer_aide', {
    p_tuile: d.tuile, p_choix_tri: d.choixTri ?? null, p_reponses: d.reponses, p_mots: d.mots?.trim() || null,
    p_pour: d.pour ?? null, p_contact: d.contact ?? null, p_accord_sante: !!d.accordSante,
  });
  return { data: r.data ? ({ ...r.data, ligne_piece: r.data.depot_ligne ?? r.data.ligne_piece ?? null } as ResultatDepot) : null, error: r.error };
}
export const repondreCarte = (sb: SB, carte: Uuid, reponse: string) => rpc<{ ok: boolean }>(sb, 'repondre_carte', { p_carte: carte, p_reponse: reponse });
export const familleCestFait = (sb: SB, aide: Uuid, ligne: string) => rpc<{ ok: boolean }>(sb, 'famille_c_est_fait', { p_aide: aide, p_ligne: ligne });
export const donnerAvis = (sb: SB, aide: Uuid, avis: Avis) => rpc<{ ok: boolean }>(sb, 'donner_avis', { p_aide: aide, p_avis: avis });

/** Message de la famille dans le fil (chemin de production : insertion directe, la garde de la base force genre et blocs). */
export async function ecrireDansLeFil(sb: SB, id: Uuid, demande: Uuid, contenu: string): Promise<Rep<{ id: Uuid }>> {
  const { data, error } = await sb.from('demande_messages').insert({ id, demande_id: demande, contenu }).select('id').single();
  return { data: (data as { id: Uuid } | null) ?? null, error: error ? { message: error.message, code: error.code, hint: error.hint } : null };
}

/** Pièce sur une ligne du dossier (ou sans ligne : l'accompagnante la range). Chemin opaque, nom = celui de la ligne
 *  (lib/moteur/pieces.ts) ; la base contrôle encore la ligne, le coffre et le nom. */
export async function deposerPieceLigne(sb: SB, demande: Uuid, aide: Uuid | null, ligne: string | null, f: Blob, o: { nomFichier: string; nomLigne?: string | null; libelle?: string | null; nature?: string | null }): Promise<string | null> {
  if (f.size > 10 * 1048576) return 'Ce fichier dépasse 10 Mo.';
  const ext = extension(o.nomFichier, f.type);
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : '';
  let chemin: string;
  try { chemin = cheminPiece(demande, id, ext); } catch { return 'Le papier n’a pas pu partir. Réessayez.'; }
  const nom = nomPiece({ ligne, nomLigne: o.nomLigne, nature: o.nature, ext, defaut: o.libelle ?? undefined });
  // Le corps envoyé est un Blob sans nom : le nom du fichier d'origine ne part pas non plus dans l'envoi (multipart)
  const corps = new Blob([f], { type: f.type || 'application/octet-stream' });
  const up = await sb.storage.from('pieces').upload(chemin, corps, { contentType: f.type || undefined, upsert: false });
  if (up.error) return 'Le papier n’a pas pu partir. Vérifiez la connexion, puis réessayez.';
  const { error } = await sb.from('demande_pieces').insert({
    demande_id: demande, aide_id: aide, ligne_id: ligne, nature: 'autre', chemin, nom_fichier: nom, type_mime: f.type || null, taille: f.size,
    libelle: estIdentite(ligne, o.nature) ? NOM_IDENTITE : o.libelle ?? o.nomLigne ?? null,
  });
  if (error) { await sb.storage.from('pieces').remove([chemin]); return phraseErreur({ message: error.message, code: error.code }, 'Le papier n’a pas pu être enregistré. Réessayez.'); }
  return null;
}

/* ================================================================== Lecture commune */
export async function espaceMoteur(sb: SB, demande: Uuid): Promise<Rep<EspaceMoteur>> {
  const r = await rpc<Brut>(sb, 'espace_moteur', { p_demande: demande });
  if (!r.data) return { data: null, error: r.error };
  return { data: await normEspace(sb, r.data), error: null };
}
/** Moteur de la demande (1 : ancien affichage, 2 : nouveau). Sans la colonne en base : 1. */
export async function moteurDe(sb: SB, demande: Uuid): Promise<1 | 2> {
  const { data, error } = await sb.from('demandes').select('moteur').eq('id', demande).maybeSingle();
  if (!error && data) return (data as { moteur?: number }).moteur === 2 ? 2 : 1;
  // Sans lecture de la demande (pôle relais, supervision) : espace_moteur répond pour une demande du moteur à tout niveau permis ;
  // puis une aide du moteur lisible. Jamais l'ancien écran pour une demande du moteur.
  const e = await rpc<Brut>(sb, 'espace_moteur', { p_demande: demande });
  if (e.data) return 2;
  const a = await sb.from('demande_aides').select('id').eq('demande_id', demande).limit(1);
  return !a.error && (a.data ?? []).length ? 2 : 1;
}

/* ================================================================== Équipe */
/** Le prénom et le téléphone de la personne (espace_moteur ne les donne pas encore) : fiche_demande et contact_demande, en lecture. */
export async function personneDemande(sb: SB, demande: Uuid): Promise<{ prenom: string | null; telephone: string | null }> {
  const [f, c] = await Promise.all([rpc<Brut>(sb, 'fiche_demande', { p_demande: demande }), rpc<Brut>(sb, 'contact_demande', { p_demande: demande })]);
  const prenom = (f.data?.personne?.prenom as string | undefined)?.trim() || (c.data?.nom as string | undefined)?.trim().split(/\s+/)[0] || null;
  return { prenom, telephone: (c.data?.telephone as string | undefined) ?? null };
}
export async function maJourneeMoteur(sb: SB): Promise<Rep<LigneJournee[]>> {
  const r = await rpcListe<Brut>(sb, 'ma_journee_moteur');
  return { data: r.data ? r.data.map((x) => ({ ...x, aide_titre: x.aide_titre ?? x.titre, niveau_urgence: x.niveau_urgence ?? x.urgence ?? null, quoi: x.quoi === 'programme' ? 'programmee' : x.quoi }) as LigneJournee) : null, error: r.error };
}
const cacheEquipe = new Map<string, { t: number; v: FicheEquipe }>();
/** Fiche complète (équipe des pôles, hors relève) : la version publiée (§ 1.6), par fiche_equipe ; sinon la table. */
export async function ficheEquipe(sb: SB, cle: string): Promise<Rep<FicheEquipe>> {
  const c = cacheEquipe.get(cle);
  if (c && Date.now() - c.t < 60_000) return { data: c.v, error: null };
  const r = await rpc<Brut>(sb, 'fiche_equipe', { p_cle: cle });
  let brut: Brut | null = r.data;
  if (!brut && fonctionManquante(r.error)) {
    const { data, error } = await sb.from('fiches_route').select('cle,version,contenu').eq('cle', cle).eq('statut', 'publiee').maybeSingle();
    if (error) return { data: null, error: { message: error.message, code: error.code } };
    const d = data as { cle: string; version: number; contenu: Brut } | null;
    brut = d ? { ...d.contenu, cle: d.cle, version: d.version } : null;
  } else if (!brut) return { data: null, error: r.error };
  if (!brut) return { data: null, error: { message: 'Fiche introuvable.' } };
  const v = normFiche<FicheEquipe>(brut);
  cacheEquipe.set(cle, { t: Date.now(), v });
  return { data: v, error: null };
}
export const envoyerPremierRetour = async (sb: SB, aide: Uuid, cartes: string[], texte: string, prochaine: Prochaine) =>
  { const r = await rpc<Brut>(sb, 'envoyer_premier_retour', { p_aide: aide, p_texte: texte, p_cartes: cartes, p_prochaine: prochaine }); return { data: normEnvoi(r.data), error: r.error }; };
export type Preuve = { type: 'piece' | 'ligne' | 'reponse_oui' | 'compte_rendu'; ref?: Uuid | null; ligne?: string | null };
export const envoyerMessageCompose = async (sb: SB, aide: Uuid, blocs: string[], texte: string, prochaine: Prochaine, preuve?: Preuve | null, lignes?: string[] | null) =>
  { const r = await rpc<Brut>(sb, 'envoyer_message_compose', { p_aide: aide, p_blocs: blocs, p_texte: texte, p_prochaine: prochaine, p_preuve: preuve ?? null, p_lignes: lignes?.length ? lignes : null }); return { data: normEnvoi(r.data), error: r.error }; };
export type CompteRendu = { dit: string; vous_faites: string; nous_faisons: string };
export const noterAppel = async (sb: SB, aide: Uuid, joint: boolean, cr: CompteRendu | null, lignes: string[], prochaine: Prochaine | null, notees: string[] = []) =>
  { const r = await rpc<Brut>(sb, 'noter_appel', { p_aide: aide, p_joint: joint, p_compte_rendu: cr ? { dit: cr.dit, famille: cr.vous_faites, nous: cr.nous_faisons } : null,
    p_lignes: lignes.length ? lignes : null, p_prochaine: prochaine, p_notees: notees.length ? notees : null }); return { data: normEnvoi(r.data), error: r.error }; };
export const accuserReception = (sb: SB, demande: Uuid) => rpc<{ message_id: Uuid }>(sb, 'accuser_reception', { p_demande: demande });
export const franchirEtape = (sb: SB, aide: Uuid, etape: string, preuve: string, ref?: Uuid | null, ligne?: string | null) =>
  rpc<{ pct: number }>(sb, 'franchir_etape', { p_aide: aide, p_etape: etape, p_preuve_type: preuve, p_preuve_ref: ref ?? null, p_ligne: ligne ?? null });
export const pieceARefaire = (sb: SB, aide: Uuid, ligne: string, raison: string) => rpc<{ pct: number }>(sb, 'piece_a_refaire', { p_aide: aide, p_ligne: ligne, p_raison: raison });
export const rangerPiece = (sb: SB, piece: Uuid, aide: Uuid, ligne: string) => rpc<{ pct: number }>(sb, 'ranger_piece', { p_piece: piece, p_aide: aide, p_ligne: ligne });
export const changerVariante = (sb: SB, aide: Uuid, variante: string) => rpc<{ pct: number }>(sb, 'changer_variante', { p_aide: aide, p_variante: variante });
export const ajouterAide = (sb: SB, demande: Uuid, tuile: string | null, choixTri: number | null, depuis?: Uuid | null) =>
  // contrat v2 : pour un passage (p_depuis_aide), p_tuile => null (la fiche vient du passage_main de l'aide de départ)
  // v4 (C3) : relais « ouvert » ou « propose » (une aide d'un autre pôle attend l'accord de la famille)
  rpc<{ aide_id: Uuid; relais?: 'ouvert' | 'propose' | null }>(sb, 'ajouter_aide', { p_demande: demande, p_tuile: depuis ? null : tuile, p_choix_tri: depuis ? null : choixTri, p_depuis_aide: depuis ?? null });
export const reglerUrgence = (sb: SB, aide: Uuid, niveau: Niveau, raison: string) => rpc<{ niveau_urgence: Niveau }>(sb, 'regler_urgence', { p_aide: aide, p_niveau: niveau, p_raison: raison });
export const annulerDiffere = (sb: SB, aide: Uuid) => rpc<{ ok: boolean }>(sb, 'annuler_differe', { p_aide: aide });
export const cloturerAide = (sb: SB, aide: Uuid, issue: Exclude<Issue, 'suite'>, phrase: string) => rpc<{ pct: number; texte?: string }>(sb, 'cloturer_aide', { p_aide: aide, p_issue: issue, p_phrase: phrase });
/** v4 (C1) : le message de fin tel qu'il partira, composé par le même code que cloturer_aide, sans rien écrire. */
export const apercuCloture = (sb: SB, aide: Uuid, issue: Exclude<Issue, 'suite'>, phrase: string) => rpc<{ texte: string; source?: string }>(sb, 'apercu_cloture', { p_aide: aide, p_issue: issue, p_phrase: phrase });
