// Parcours de réponse (parcours_reponse_v2.sql) : types et libellés partagés par le back-office et l'espace des familles.
// Aucune IA : les réponses types sont des modèles préremplis par la base ; rien ne part sans « Confirmer et envoyer ».
import { telHref } from './telephone';

/** La base n'a pas encore la fonction ou la table (migration non appliquée) : l'écran se retire sans bruit. */
export const fonctionManquante = (e: any) =>
  !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST200'
    || /could not find the function|does not exist|schema cache/i.test(String(e.message ?? '')));

/** Message d'erreur de la base (P0001 : phrase française prête à afficher). */
export const messageBase = (e: any, defaut = 'Une erreur est survenue. Réessayez.') =>
  (e?.code === 'P0001' && e?.message) ? String(e.message) : (e?.message && !/[a-z]+_[a-z]+\(|syntax|relation/i.test(e.message) ? String(e.message) : defaut);

export type TypeAction = 'message' | 'question' | 'demander_piece' | 'envoyer_fiche' | 'orienter' | 'proposer_rdv'
  | 'proposer_accompagnant' | 'action_interne' | 'clore' | 'ranger_motif';

export type ServiceDispo = {
  id: string; code: string; type: string; nom: string; portee: string; telephone?: string | null; telephone_note?: string | null;
  email?: string | null; site?: string | null; adresse?: string | null; horaires?: string | null; pour_qui?: string | null;
  a_apporter?: string[] | null; limites?: string | null; statut: string; verifie_le?: string | null; source_url?: string | null;
  pres_de_la_personne?: boolean;
};

export type ActionParcours = { cle: string; etape: number; type: TypeAction; libelle: string; payload: Record<string, any>; modele?: string | null; actif: boolean; statut: string };
export type ReponsePreparee = { action: string; type: TypeAction; etape: number; libelle: string; modele: string; titre: string; courante: boolean; texte: string; services?: ServiceDispo[] | null };
export type EtapeParcours = { ordre: number; code: string; titre: string; attendu_de: 'equipe' | 'famille' | 'tiers'; delai_heures: number; delai_urgent_heures: number; note?: string | null };
export type TacheInterne = { id: string; genre: string; libelle: string; libelle_famille?: string | null; responsable_id: string; responsable: string;
  echeance: string; en_retard: boolean; statut: 'a_faire' | 'fait' | 'annule'; resultat?: string | null; note?: string | null; fait_le?: string | null };
export type TacheFamille = { id: string; type: 'a_faire' | 'piece' | 'rdv' | 'fiche' | 'orientation'; libelle: string; detail?: string | null; lien?: string | null; reponse?: string | null;
  faite_le?: string | null; action_cle?: string | null; piece_id?: string | null; fiche?: string | null; service_id?: string | null; echeance?: string | null };

export type ProchaineEtape = {
  demande_id: string; numero?: string | null; statut: string; urgente: boolean; sante: boolean; referent_id?: string | null; guide_pieces?: string | null;
  peut_ajuster: boolean; membres: { id: string; nom: string; fonction: string }[];
  parcours: { cle: string; libelle: string; objectif?: string | null; critere_cloture: string; pieces_mode: string; alerte?: string | null; statut: string } | null;
  etape_courante: number; attendu_de: 'equipe' | 'famille' | 'tiers'; echeance_le?: string | null; en_retard?: boolean | null; relances: number; remontee_le?: string | null;
  etapes: EtapeParcours[]; actions: ActionParcours[]; reponses_preparees: ReponsePreparee[]; services: ServiceDispo[];
  fiches: { cle: string; titre: string; lien: string; source: string; source_date?: string | null; consultee_le: string; actif: boolean; statut: string }[];
  taches_famille: TacheFamille[]; taches_internes: TacheInterne[];
  deja_tente: { le: string; genre: string; service?: string | null; resultat?: string | null }[];
  actions_deja_faites: string[]; nb_pieces: number; questions_deja_repondues: string[];
  // V8 L2 (présents quand la base est à jour)
  actions_en_attente?: string[]; deuil?: boolean; motif?: string | null; prenom_famille?: string | null; accord_annonce?: boolean; prefere_oral?: boolean;
};

export type SuiviFamille = {
  etape?: string | null; attendu_de?: string | null;
  ce_que_vous_devez_faire: TacheFamille[];
  nous_nous_en_occupons: { libelle: string; etat: 'en_cours' | 'fait'; fait_le?: string | null }[];
  fiches?: { cle: string; titre: string; pour_qui?: string | null; etapes: any[]; a_garder?: string | null; lien: string; source: string; source_date?: string | null; verifiee_le?: string | null }[];
  services?: (ServiceDispo & { verifie_le?: string | null })[];
};

/** Les 7 familles d'actions du panneau, dans l'ordre de la maquette. */
export const GROUPES: { k: string; l: string; types: TypeAction[] }[] = [
  { k: 'piece', l: 'Demander une pièce', types: ['demander_piece'] },
  { k: 'fiche', l: 'Envoyer une fiche démarche', types: ['envoyer_fiche'] },
  { k: 'orienter', l: 'Orienter vers un service', types: ['orienter'] },
  { k: 'proposer', l: 'Proposer un accompagnant ou un rendez-vous', types: ['proposer_accompagnant', 'proposer_rdv'] },
  { k: 'question', l: 'Poser une question', types: ['question'] },
  { k: 'interne', l: 'Nous agissons (tâche interne)', types: ['action_interne'] },
  { k: 'clore', l: 'Clore avec solution', types: ['clore'] },
];

export const GENRES_INTERNES: [string, string][] = [
  ['appeler_organisme', 'Appeler un organisme pour la personne'], ['prendre_rdv', 'Prendre un rendez-vous'],
  ['envoyer_accompagnant', 'Trouver un accompagnant'], ['preparer_courrier', 'Préparer un courrier'],
  ['action_maison', 'Action de la maison'], ['autre', 'Autre'],
];

export const RESULTATS: [string, string][] = [
  ['fait', 'Fait'], ['accorde', 'Accordé'], ['en_attente', 'En attente de réponse'], ['refuse', 'Refusé'], ['non_eligible', 'Non éligible'],
  ['delai_trop_long', 'Délai trop long'], ['injoignable', 'Injoignable'], ['coordonnees_fausses', 'Coordonnées fausses'],
  ['personne_refuse', 'La personne refuse'], ['sans_objet', 'Sans objet'],
];
export const libResultat = (k?: string | null) => RESULTATS.find(([x]) => x === k)?.[1] ?? '';
export const libGenre = (k?: string | null) => GENRES_INTERNES.find(([x]) => x === k)?.[1] ?? 'Tâche';

export const ATTENDU: Record<string, string> = { equipe: 'l’équipe', famille: 'la famille', tiers: 'un organisme' };

/** Date AAAA-MM-JJ dans n heures (champ date des échéances). */
export const dansHeures = (h: number) => new Date(Date.now() + h * 3600e3).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
/** Décalage réel de Paris (+01:00 l'hiver, +02:00 l'été) pour un jour donné. */
export const decalageParis = (jour: string) => {
  try {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' }).formatToParts(new Date(`${jour}T12:00:00Z`));
    const o = p.find((x) => x.type === 'timeZoneName')?.value ?? 'GMT+01:00';
    const m = o.match(/([+-]\d{2}):?(\d{2})/);
    return m ? `${m[1]}:${m[2]}` : '+01:00';
  } catch { return '+01:00'; }
};
/** Échéance choisie (jour) → 18 h, heure de Paris ; si ce moment est déjà passé (ou dans moins de 2 h), le lendemain à 10 h. */
export const finDeJour = (jour: string) => {
  if (!jour) return undefined;
  const iso = `${jour}T18:00:00${decalageParis(jour)}`;
  if (+new Date(iso) - Date.now() >= 2 * 3600e3) return iso;
  const demain = new Date(+new Date(`${jour}T12:00:00Z`) + 86400e3).toISOString().slice(0, 10);
  const lendemain = new Date(Math.max(+new Date(`${demain}T12:00:00Z`), Date.now() + 86400e3)).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  return `${lendemain}T10:00:00${decalageParis(lendemain)}`;
};
/** Date par défaut d'une échéance dans n heures : si elle tombe après 18 h (heure de Paris), le lendemain. */
export const echeanceParDefaut = (h: number) => {
  const t = new Date(Date.now() + h * 3600e3);
  const heure = Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }).format(t));
  return new Date(+t + (heure >= 18 ? 86400e3 : 0)).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
};

/** Échéance lisible pour une famille : « avant 23 h 10 », « d'ici demain 18 h », « d'ici jeudi ». */
export const echeanceLisible = (iso?: string | null) => {
  if (!iso) return '';
  const t = new Date(iso); const h = (+t - Date.now()) / 3600e3;
  const heure = t.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).replace(':', ' h ').replace(/ h 00$/, ' h');
  const jour = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  if (h <= 0) return '';
  if (jour(t) === jour(new Date())) return `avant ${heure}`;
  if (jour(t) === jour(new Date(Date.now() + 86400e3))) return `d'ici demain ${heure}`;
  if (h < 6 * 24) return `d'ici ${t.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' })}`;
  return `d'ici le ${t.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' })}`;
};

/** Téléphone affichable et lien tel: */
export const lienTel = (t?: string | null) => (t ? telHref(t) || undefined : undefined);
