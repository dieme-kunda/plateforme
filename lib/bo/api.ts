// Accès aux fonctions du socle (bo1_socle.sql). Une fonction par RPC, typée ; aucune écriture directe dans les tables.
// Chaque appel renvoie { data, error } ; error.message est une phrase française prête à afficher (P0001), sinon
// passez-la à messageBase() de lib/parcours.ts. fonctionManquante(error) : la base n'a pas encore le socle.
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Uuid, Jour, Horodatage, ProchaineChose, FicheDemande, LigneChronologie, ListeDemandes, FiltresListe, VueListe, MaJournee, RelaisRecu,
  EspaceDemande, FaireLePoint, ResultatPoint, NouvelAccompagnement, NouveauRelais, Orientation, ReponseComposee, ModeleReponse,
  ChiffresDemande, ClotureBilan, ResultatBilan, Issue, MonEngagement, FinancesBenevolat, Attestation, BilanMaison, MaisonEnChiffres,
  PreparationAnnonce, AnnoncePreparee, Arrivee, MonArrivee, Coucou, EtatDemarche, EtatBesoin, ResultatTache, ObjetAccord, MoyenAccord,
  BonneNouvelle, Avis, NatureTemps, NatureFrais, AvocateRelais, BonneNouvelleAccueil, RemboursementAttente, ReponseEnAttente,
  CompteurInscriptions, GuideFamille, QuiAgit, ModeRendezVous,
} from './types';

export { fonctionManquante, messageBase } from '../parcours';

type Sb = SupabaseClient<any, any, any>;
export type Reponse<T> = { data: T | null; error: { message: string; code?: string; hint?: string } | null };

const rpc = async <T>(sb: Sb, fn: string, args: Record<string, unknown> = {}): Promise<Reponse<T>> => {
  const { data, error } = await sb.rpc(fn, args);
  return { data: (data as T) ?? null, error: error ? { message: error.message, code: error.code, hint: error.hint } : null };
};

// ---------- Fiche, prochaine chose, chronologie ----------
export const prochaineChose = (sb: Sb, demande: Uuid) => rpc<ProchaineChose>(sb, 'prochaine_chose', { p_demande: demande });
export const ficheDemande = (sb: Sb, demande: Uuid) => rpc<FicheDemande>(sb, 'fiche_demande', { p_demande: demande });
export const chronologie = (sb: Sb, demande: Uuid, limite = 50) => rpc<LigneChronologie[]>(sb, 'chronologie_demande', { p_demande: demande, p_limite: limite });
export const genererBesoins = (sb: Sb, demande: Uuid) => rpc<number>(sb, 'generer_besoins', { p_demande: demande });

// ---------- Liste, Ma journée, relais reçus ----------
export const listeDemandes = (sb: Sb, vue: VueListe = 'a_moi', filtres: FiltresListe = {}) =>
  rpc<ListeDemandes>(sb, 'liste_demandes', { p_vue: vue, p_filtres: filtres });
export const maJournee = (sb: Sb) => rpc<MaJournee>(sb, 'ma_journee');
export const relaisRecus = (sb: Sb) => rpc<RelaisRecu[]>(sb, 'relais_recus');

// ---------- Prendre, confier, plan ----------
export const prendreDemande = (sb: Sb, demande: Uuid) => rpc<ProchaineChose>(sb, 'prendre_demande', { p_demande: demande });
/** bo2 : « Annuler » juste après « Je m'en occupe » (10 minutes, rien fait entre-temps). */
export const annulerPrise = (sb: Sb, demande: Uuid) => rpc<ProchaineChose>(sb, 'annuler_prise', { p_demande: demande });
export const confierDemande = (sb: Sb, demande: Uuid, profil: Uuid) => rpc<ProchaineChose>(sb, 'confier_demande', { p_demande: demande, p_profil: profil });
/** garder = null : tout le proposé ; sinon seulement ces tâches (y compris des « si besoin »). */
export const validerPlan = (sb: Sb, demande: Uuid, garder: Uuid[] | null = null, retirer: Uuid[] = []) =>
  rpc<number>(sb, 'valider_plan', { p_demande: demande, p_garder: garder, p_retirer: retirer });

// ---------- Besoins et démarches ----------
export const ajouterBesoin = (sb: Sb, demande: Uuid, libelle: string, regleQuand?: string) =>
  rpc<Uuid>(sb, 'ajouter_besoin', { p_demande: demande, p_libelle: libelle, p_regle_quand: regleQuand ?? null });
export const changerEtatBesoin = (sb: Sb, besoin: Uuid, etat: EtatBesoin) => rpc<void>(sb, 'changer_etat_besoin', { p_besoin: besoin, p_etat: etat });
/** La famille (dans son espace) ou l'équipe. */
export const cocherDemarche = (sb: Sb, demarche: Uuid, etat: EtatDemarche, motif?: string) =>
  rpc<{ id: Uuid; etat: EtatDemarche; coche_le: Horodatage; coche_source: string }>(sb, 'cocher_demarche', { p_demarche: demarche, p_etat: etat, p_motif: motif ?? null });
export const repondreDemarche = (sb: Sb, demarche: Uuid, reponse: string | null) => rpc<void>(sb, 'repondre_demarche', { p_demarche: demarche, p_reponse: reponse });
export const ajouterDemarche = (sb: Sb, besoin: Uuid, d: { libelle: string; libelle_famille?: string; comment_faire?: string; guichet?: string;
  lien?: string; fiche_cle?: string; service_id?: Uuid; etat?: EtatDemarche; visible_famille?: boolean }) => rpc<Uuid>(sb, 'ajouter_demarche', { p_besoin: besoin, p: d });
export const retirerDemarche = (sb: Sb, demarche: Uuid) => rpc<void>(sb, 'retirer_demarche', { p_demarche: demarche });

// ---------- Accompagnement ----------
export const ajouterAccompagnement = (sb: Sb, demande: Uuid, t: NouvelAccompagnement) => rpc<Uuid>(sb, 'ajouter_accompagnement', { p_demande: demande, p: t });
export const modifierAccompagnement = (sb: Sb, id: Uuid, m: { echeance?: Horodatage; creneau?: string; responsable_id?: Uuid; libelle?: string;
  question?: string; libelle_famille?: string; visible_famille?: boolean; activer?: boolean }) => rpc<void>(sb, 'modifier_accompagnement', { p_id: id, p: m });
export const faireAccompagnement = (sb: Sb, id: Uuid, r: { resultat?: ResultatTache; compte_rendu?: string; duree_min?: number; personnes?: number;
  km?: number; retour_prevu_le?: Jour } = {}) => rpc<{ id: Uuid; etat: string; retour_id: Uuid | null }>(sb, 'faire_accompagnement', { p_id: id, p: r });
export const annulerAccompagnement = (sb: Sb, id: Uuid) => rpc<void>(sb, 'annuler_accompagnement', { p_id: id });
export const passerRelais = (sb: Sb, demande: Uuid, r: NouveauRelais) => rpc<Uuid>(sb, 'passer_relais', { p_demande: demande, p: r });
export const repondreRelais = (sb: Sb, id: Uuid, action: 'accepter' | 'pas_possible' | 'fait', texte?: string) =>
  rpc<void>(sb, 'repondre_relais_pole', { p_id: id, p_action: action, p_texte: texte ?? null });
export const orienter = (sb: Sb, demande: Uuid, o: Orientation) =>
  rpc<{ orientation_id: Uuid; demarches: Uuid[]; retour_id: Uuid | null }>(sb, 'orienter', { p_demande: demande, p: o });
export const noterAccord = (sb: Sb, demande: Uuid, objet: ObjetAccord, moyen: MoyenAccord, precision?: string) =>
  rpc<Uuid>(sb, 'noter_accord', { p_demande: demande, p_objet: objet, p_moyen: moyen, p_precision: precision ?? null });

// ---------- Faire le point ----------
export const faireLePoint = (sb: Sb, demande: Uuid, p: FaireLePoint) => rpc<ResultatPoint>(sb, 'faire_le_point', { p_demande: demande, p });

// ---------- La réponse unique à la famille ----------
export const composerReponse = (sb: Sb, demande: Uuid, modele: ModeleReponse, options: Record<string, string> = {}) =>
  rpc<ReponseComposee>(sb, 'composer_reponse', { p_demande: demande, p_modele: modele, p_options: options });
/** Le SEUL chemin pour écrire à la famille. faire : tâches « expliquer/orienter » passées à fait en même temps. */
/** demandes_defauts : `id` = identifiant choisi par l'appareil, gardé pour « Réessayer » : la base rend le message déjà enregistré au lieu d'en créer un second. */
export const envoyerReponse = (sb: Sb, demande: Uuid, texte: string, modele?: ModeleReponse, faire: Uuid[] = [], id?: Uuid) =>
  rpc<Uuid>(sb, 'envoyer_reponse', { p_demande: demande, p_texte: texte, p_modele: modele ?? null, p_faire: faire, ...(id ? { p_id: id } : {}) });

// ---------- Bilan, avis, témoignage ----------
export const chiffresDemande = (sb: Sb, demande: Uuid) => rpc<ChiffresDemande>(sb, 'chiffres_demande', { p_demande: demande });
export const cloreAvecBilan = (sb: Sb, demande: Uuid, b: ClotureBilan) =>
  rpc<{ bilan_id: Uuid; resultat: ResultatBilan; issue: Issue; chiffres: ChiffresDemande }>(sb, 'clore_avec_bilan', { p_demande: demande, p: b });
export const donnerAvis = (sb: Sb, demande: Uuid, avis: Avis, mot?: string) => rpc<void>(sb, 'donner_avis_demande', { p_demande: demande, p_avis: avis, p_mot: mot ?? null });
export const temoigner = (sb: Sb, demande: Uuid, texte: string, publier = false, prenom = false) =>
  rpc<Uuid>(sb, 'temoigner', { p_demande: demande, p_texte: texte, p_publier: publier, p_prenom: prenom });
export const retirerTemoignage = (sb: Sb, id: Uuid) => rpc<void>(sb, 'retirer_temoignage', { p_id: id });

// ---------- Espace famille ----------
export const espaceDemande = (sb: Sb, demande: Uuid) => rpc<EspaceDemande>(sb, 'espace_demande', { p_demande: demande });
/** qui_fait_quoi : qui doit agir (la même règle pour la famille et l'équipe). */
export const quiAgitDemande = (sb: Sb, demande: Uuid) => rpc<QuiAgit>(sb, 'qui_agit_demande', { p_demande: demande });
/** qui_fait_quoi : planifier un appel ou un rendez-vous (jour ET heure, à venir), visible de la famille, rappel la veille. */
export type NouveauRendezVous = { le: Horodatage; mode: ModeRendezVous; objet?: string; lieu?: string; responsable_id?: Uuid; besoin_id?: Uuid;
  visible?: boolean; prevenir?: boolean; remplace?: Uuid };
export const planifierRendezVous = (sb: Sb, demande: Uuid, p: NouveauRendezVous) => rpc<Uuid>(sb, 'planifier_rendez_vous', { p_demande: demande, p });

// ---------- Annonces « bonne nouvelle » ----------
export const demanderAnnonce = (sb: Sb, demande: Uuid, nature: BonneNouvelle, demarche?: Uuid) =>
  rpc<Uuid>(sb, 'demander_annonce', { p_demande: demande, p_nature: nature, p_demarche: demarche ?? null });
export const preparerAnnonce = (sb: Sb, id: Uuid, p: PreparationAnnonce) => rpc<AnnoncePreparee>(sb, 'preparer_annonce', { p_id: id, p });
export const validerAnnonce = (sb: Sb, id: Uuid) => rpc<void>(sb, 'valider_annonce', { p_id: id });
export const publierAnnonce = (sb: Sb, id: Uuid) => rpc<{ publication_id: Uuid; evenement_id: Uuid | null }>(sb, 'publier_annonce', { p_id: id });
export const retirerAnnonce = (sb: Sb, id: Uuid) => rpc<void>(sb, 'retirer_annonce', { p_id: id });

// ---------- Mon engagement et Finances bénévolat ----------
export const monEngagement = (sb: Sb, mois?: Jour) => rpc<MonEngagement>(sb, 'mon_engagement', { p_mois: mois ?? null });
export const ajouterHeures = (sb: Sb, nature: NatureTemps, minutes: number, le?: Jour, libelle?: string) =>
  rpc<Uuid>(sb, 'ajouter_heures', { p_nature: nature, p_minutes: minutes, p_le: le ?? null, p_libelle: libelle ?? null });
export const validerHeures = (sb: Sb, ids: Uuid[], ok = true) => rpc<number>(sb, 'valider_heures', { p_ids: ids, p_ok: ok });
export const retirerHeures = (sb: Sb, id: Uuid) => rpc<void>(sb, 'retirer_heures', { p_id: id });
/** justificatif : chemin dans le seau « justificatifs », qui commence par l'identifiant de la personne (`<profil>/…`). */
export const declarerFrais = (sb: Sb, f: { montant: number; libelle: string; le?: Jour; justificatif?: string; demande?: Uuid; nature?: NatureFrais; pole?: string }) =>
  rpc<Uuid>(sb, 'declarer_frais', { p_montant: f.montant, p_libelle: f.libelle, p_le: f.le ?? null, p_justificatif: f.justificatif ?? null,
    p_demande: f.demande ?? null, p_nature: f.nature ?? 'autre', p_pole: f.pole ?? null });
/** 'valide' à partir du seuil (150 €) : le premier accord laisse le frais « en_attente » (premier_accord rempli) ; le second
 *  vient de l'autre côté (présidence / trésorerie). 'rembourse' exige la pièce (justificatif). */
export const deciderFrais = (sb: Sb, id: Uuid, decision: 'valide' | 'refuse' | 'ticket_demande' | 'rembourse', motif?: string) =>
  rpc<void>(sb, 'decider_frais', { p_id: id, p_decision: decision, p_motif: motif ?? null });
export const reglerTaux = (sb: Sb, du: Jour, taux: number, source: string) => rpc<void>(sb, 'regler_taux', { p_du: du, p_taux: taux, p_source: source });
export const attestationBenevolat = (sb: Sb, profil?: Uuid, du?: Jour, au?: Jour) =>
  rpc<Attestation>(sb, 'attestation_benevolat', { p_profil: profil ?? null, p_du: du ?? null, p_au: au ?? null });
export const financesBenevolat = (sb: Sb, du?: Jour, au?: Jour) => rpc<FinancesBenevolat>(sb, 'finances_benevolat', { p_du: du ?? null, p_au: au ?? null });

// ---------- Bilan de la maison et chiffres publics ----------
export const bilanMaison = (sb: Sb, du?: Jour, au?: Jour, pole?: string) => rpc<BilanMaison>(sb, 'bilan_maison', { p_du: du ?? null, p_au: au ?? null, p_pole: pole ?? null });
/** Ouvert au visiteur (client anonyme). */
export const maisonEnChiffres = (sb: Sb) => rpc<MaisonEnChiffres>(sb, 'maison_en_chiffres');
export const figerImpact = (sb: Sb, mois: Jour) => rpc<number>(sb, 'figer_impact', { p_mois: mois });

// ---------- Arrivées ----------
export const arriveesRecentes = (sb: Sb) => rpc<Arrivee[]>(sb, 'arrivees_recentes');
export const faireCoucou = (sb: Sb, profil: Uuid) => rpc<{ coucou: true; canal_id: Uuid | null }>(sb, 'faire_coucou', { p_profil: profil });
export const mesCoucous = (sb: Sb) => rpc<Coucou[]>(sb, 'mes_coucous');
export const monArrivee = (sb: Sb) => rpc<MonArrivee>(sb, 'mon_arrivee');
/** @deprecated Décision du président (28/12, 2 h 23) : plus de case « Annoncer mon arrivée ». La base ignore ce réglage et renvoie l'état. */
export const reglerMonArrivee = (sb: Sb, r: Record<string, boolean> = {}) =>
  rpc<MonArrivee>(sb, 'regler_mon_arrivee', { p: r });

// ---------- Une seule adresse par demande ----------
/** #demande/DOS-2026-0001 → identifiant (null si la personne n'a pas le droit de la voir). */
export const demandeParNumero = (sb: Sb, numero: string) => rpc<Uuid | null>(sb, 'demande_par_numero', { p_numero: numero });

// ---------- bo2_complements.sql (sans bo2 en base : fonctionManquante(error) est vrai, l'écran garde son ancien chemin) ----------
/** La pièce d'un frais déjà déclaré (chemin <mon id>/… dans le seau « justificatifs »). */
export const joindreJustificatif = (sb: Sb, frais: Uuid, chemin: string) => rpc<void>(sb, 'joindre_justificatif', { p_id: frais, p_chemin: chemin });
/** Les remboursements (reçus) de 150 € ou plus qui attendent leurs deux accords ; on décide par decider_sortie('remboursement', …). */
export const remboursementsEnAttente = (sb: Sb) => rpc<RemboursementAttente[]>(sb, 'remboursements_en_attente');
export const deciderRemboursement = (sb: Sb, id: Uuid, accord: boolean, motif?: string) =>
  rpc<string>(sb, 'decider_sortie', { p_genre: 'remboursement', p_id: id, p_accord: accord, p_motif: motif ?? null });
export const avocateRelais = (sb: Sb) => rpc<AvocateRelais | null>(sb, 'avocate_relais');
/** Les messages relus la nuit, qui partent à 8 h. */
export const reponsesEnAttente = (sb: Sb, demande: Uuid) => rpc<ReponseEnAttente[]>(sb, 'reponses_en_attente', { p_demande: demande });
export const annulerReponseDifferee = (sb: Sb, id: Uuid) => rpc<void>(sb, 'annuler_reponse_differee', { p_id: id });
/** demandes_defauts : corriger le message relu la nuit, jusqu'à 8 h (son auteur, ou la direction du pôle). */
export const modifierReponseDifferee = (sb: Sb, id: Uuid, texte: string) => rpc<Uuid>(sb, 'modifier_reponse_differee', { p_id: id, p_texte: texte });
/** demandes_defauts : le contenu d'un guide de famille (étapes, ce qu'il faut savoir) ; aucune donnée privée. */
export const guideFamille = (sb: Sb, cle: string) => rpc<GuideFamille | null>(sb, 'guide_famille', { p_cle: cle });
export const bonnesNouvelles = (sb: Sb, limite = 4) => rpc<BonneNouvelleAccueil[]>(sb, 'bonnes_nouvelles', { p_limite: limite });
export const feliciter = (sb: Sb, annonce: Uuid) => rpc<{ felicite: boolean; nombre: number; deja: boolean }>(sb, 'feliciter', { p_annonce: annonce });
export const emailsVisibles = (sb: Sb, ids: Uuid[]) => rpc<{ id: Uuid; email: string }[]>(sb, 'emails_visibles', { p_ids: ids });
export const inscriptionsCompteurs = (sb: Sb, ids: Uuid[]) => rpc<CompteurInscriptions[]>(sb, 'inscriptions_compteurs', { p_ids: ids });
