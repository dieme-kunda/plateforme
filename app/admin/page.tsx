'use client';
// Back-office « version relais » (refonte 28/12/2026, coquille du développeur B) : 6 rubriques selon le rôle (mes_acces()) :
// Ma journée · Demandes · Personnes · Activités et annonces · Finances (voit_finances seulement) · Bilan (bureau, direction de pôle).
// « Réglages de la maison » est dans le menu de la personne : organisation, réglages et tous les écrans actuels (rien ne disparaît).
// Adresses : #journee, #demandes, #demande/DOS-…, #personnes, #activites, #finances, #bilan, #engagement, #maison ; les anciennes
// (#accueil, #pole/…, #dossier/…, #caisse…) restent valables. Une rubrique pas encore construite montre l'écran actuel équivalent
// (points d'accroche : components/bo/fiche, journee, liste, engagement, bilan, annonces ; components/admin/finances/Benevolat).
// Barre latérale sur ordinateur, barre du bas sur téléphone (Journée · Demandes · Personnes · Scanner · Plus), mode Forum plein écran.
// Une rubrique refusée affiche « Accès réservé ».
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import OrganigrammeBo from '@/components/admin/Organigramme';
import { AdminCtx, COLONNES_PROFIL, Ico, type Ctx, type PoleAcces, type R, type Vue } from '@/components/admin/outils';
import Poles, { MonPole } from '@/components/admin/Poles';
import Accueil from '@/components/admin/Accueil';
import Tableau from '@/components/admin/Tableau';
import Forum, { InscriptionSurPlace } from '@/components/admin/Forum';
import Heures, { TuilesSecretariat } from '@/components/admin/Heures';
import { PlanningOrganisation } from '@/components/benevolat/Planning';
import { estMineurDate } from '@/components/famille/commun';
import Finances from '@/components/admin/finances/Finances';
import Membres from '@/components/admin/Membres';
import Demandes from '@/components/admin/Demandes';
import FileDemandesBo from '@/components/admin/FileDemandesBo';
import Personnes from '@/components/admin/Personnes';
import RecherchePersonne from '@/components/admin/RecherchePersonne';
import DossierPersonne from '@/components/admin/dossier/DossierPersonne';
import Guides from '@/components/admin/Guides';
import Communication from '@/components/admin/Communication';
import Villages from '@/components/admin/Villages';
import Listes from '@/components/admin/Listes';
import Journal from '@/components/admin/Journal';
import Equipe from '@/components/admin/Equipe';
import MotsJoola from '@/components/admin/MotsJoola';
import FondsAvenir from '@/components/admin/FondsAvenir';
import OffresFamille from '@/components/admin/OffresFamille';
import DocumentsAdministratifs from '@/components/admin/DocumentsAdministratifs';
import Documents from '@/components/admin/Documents';
import ARevoir from '@/components/admin/ARevoir';
import ReglageDemo from '@/components/admin/ReglageDemo';
import CourrierATrier from '@/components/courrier/CourrierATrier';
import MiseEnService from '@/components/courrier/MiseEnService';
import { FeuilleEncaissement } from '@/components/admin/Encaissement';
import { effacerCarte } from '@/app/carte/cache';
import Notifications from '@/components/Notifications';
import { useATraiter } from '@/components/admin/ATraiter';
import EcrireAuxMembres from '@/components/admin/EcrireAuxMembres';
import DecesSignales from '@/components/admin/DecesSignales';
import OrganiserAccueil from '@/components/actualites/OrganiserAccueil';
import DonneesPersonnelles from '@/components/admin/DonneesPersonnelles';
import DossierDeuil from '@/components/deuil/DossierDeuil';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import { FournisseurBandeau } from '@/components/bo/commun/Bandeau';
import BarreRubriques from '@/components/bo/coquille/BarreRubriques';
import BarreBasse from '@/components/bo/coquille/BarreBasse';
import Recherche, { numeroDossier } from '@/components/bo/coquille/Recherche';
import MenuPersonne, { type EntreeMenu } from '@/components/bo/coquille/MenuPersonne';
import ReglagesMaison, { type GroupeMaison } from '@/components/bo/coquille/ReglagesMaison';
import RepliDemande from '@/components/bo/coquille/RepliDemande';
import RessourcesATrier from '@/components/bo/coquille/RessourcesATrier';
import { compteJournee, useMaJournee } from '@/components/bo/journee/donnees';
import { rubriquesVisibles, BAS_TELEPHONE, type CleRubrique } from '@/components/bo/coquille/rubriques';
// Points d'accroche : leurs propriétaires (A, B, C, D) remplacent ces fichiers ; `ACCROCHE` vaut true tant que c'est l'accroche.
import * as ModFiche from '@/components/bo/fiche/FicheDemande';
import * as ModJournee from '@/components/bo/journee/MaJournee';
import DesaccordsFiches from '@/components/admin/DesaccordsFiches';
import * as ModListe from '@/components/bo/liste/ListeDemandes';
import * as ModEngagement from '@/components/bo/engagement/MonEngagement';
import * as ModBilan from '@/components/bo/bilan/RubriqueBilan';
// Registre des activités (rubrique Bilan, demande du président du 28/12) : registre_activites.sql
import RegistreActivites from '@/components/bo/bilan/RegistreActivites';
// Qui reçoit les notifications (rubrique Personnes, décision du président du 28/12, 18 h 09) : notifications_activation.sql
import TelephonesNotif from '@/components/bo/personnes/TelephonesNotif';
import Signalements from '@/components/admin/Signalements';
import TalentsModeration from '@/components/admin/TalentsModeration'; // coups_de_main : talents à regarder (même cercle)
import TalentsTresorerie from '@/components/talents/TalentsTresorerie'; // coups_de_main : dons Talents à remettre
import * as ModBenevolat from '@/components/admin/finances/Benevolat';
import * as ModAnnonces from '@/components/bo/annonces/AnnoncesBo';
// accueil_fil (refonte de l'accueil, 28/12) : les tâches de diffusion du pôle Communication
import Diffusion from '@/components/bo/diffusion/Diffusion';
import { cartesJournee, useDiffusion } from '@/components/bo/diffusion/donnees';
import './admin.css';
import './finances.css';
import '@/components/admin/bureau.css';
import '@/components/bo/commun/commun.css';
import '@/components/bo/coquille/coquille.css';

const FicheDemande = ModFiche.default, MaJournee = ModJournee.default, ListeDemandes = ModListe.default, MonEngagement = ModEngagement.default;
const RubriqueBilan = ModBilan.default, Benevolat = ModBenevolat.default, AnnoncesBo = ModAnnonces.default;
const accroche = (m: object) => (m as { ACCROCHE?: boolean }).ACCROCHE === true;

/** Les écrans du nouveau back-office, en plus des écrans actuels (Vue de components/admin/outils). */
type VueBo = Vue | 'journee' | 'demande' | 'bilan' | 'registre' | 'benevolat' | 'engagement' | 'maison' | 'annonces' | 'trier' | 'diffusion' | 'telephones' | 'signalements' | 'planning' | 'heures';

/** mes_acces() (BACKOFFICE_CONTRAT §3.10) : role, gouvernement, admin, benevole, intervenant, consentement_poles, fonction_bureau,
 *  tresorerie (= encaisser), secretariat, direction, finances (voit_finances : trésorier, adjoint, présidence ; PAS tout admin),
 *  encaisser, dirige_un_pole, equipe, poles[{id, nom, fonction, dirige}]. */
type Acces = {
  role?: string; gouvernement?: boolean; admin?: boolean; benevole?: boolean; intervenant?: boolean; consentement_poles?: boolean;
  fonction_bureau?: string | null; secretariat?: boolean; tresorerie?: boolean; direction?: boolean; finances?: boolean; equipe?: boolean;
  encaisser?: boolean; dirige_un_pole?: boolean;
  /** (bureau_releve) mes_acces : mineur (relève) ; accompagne = intervenant ou référent d'une personne suivie */
  mineur?: boolean; accompagne?: boolean;
  poles?: PoleAcces[];
};
/** Finances des personnes (D3) : par la fonction au bureau, jamais par le seul rôle technique. Repli quand la base ne répond pas. */
const FONCTIONS_FINANCES = ['tresorier', 'tresorier_adjoint', 'president', 'vice_president'];
type Droits = {
  gouv: boolean; direction: boolean; secretariat: boolean; registre: boolean; tresorerie: boolean; finances: boolean;
  poles: PoleAcces[]; actifPole: boolean; culture: boolean; entrepreneur: boolean; dirige: boolean; commission: boolean;
  peutPointer: boolean; suivi: boolean; solidarite: boolean; communication: boolean;
  /** (bureau_releve) relève : l'écran suit les droits (pas de scanner, pas de rapport) ; organise : planning des bénévoles */
  mineur: boolean; organise: boolean;
  /** Direction (responsable, adjoint) du pôle Communication : « Qui reçoit les notifications » */
  commDirige: boolean;
  /** Nouveaux écrans de B en service (pas l'accroche, et la base répond) : Ma journée remplace « À traiter », la liste remplace la file. */
  journeeBo: boolean; listeBo: boolean;
};

/** Les 6 rubriques (barre) puis les groupes de « Réglages de la maison » (menu de la personne) ; chacun regroupe des écrans
 *  (sous-onglets), montrés seulement si le rôle y a droit. `i` : pictogramme de l'ancien jeu (raccourcis de l'accueil actuel). */
const RUBRIQUES: { k: CleRubrique | 'organisation' | 'reglages' | 'moi'; l: string; i: string; sous: VueBo[] }[] = [
  // Ma journée (ma_journee) ; sans le socle en base, l'accueil actuel « À traiter » s'affiche à sa place (listes à enrichir à côté)
  { k: 'journee', l: 'Ma journée', i: 'tableau', sous: ['journee', 'listes'] },
  // Demandes : la liste (liste_demandes ; sans le socle, la file actuelle), « Mon pôle », deuils, courrier ; « demande » = l'adresse unique #demande/DOS-…
  { k: 'demandes', l: 'Demandes', i: 'demande', sous: ['demandes', 'pole', 'deuil', 'courrier', 'demande'] },
  { k: 'personnes', l: 'Personnes', i: 'carnet', sous: ['personnes', 'membres', 'heures', 'villages', 'deces', 'telephones', 'dossier'] },
  // Activités et annonces : la diffusion (tâches du pôle Communication, accueil_fil), annonces et événements, bonnes nouvelles à publier (D),
  // écrire aux membres, « À la une » (Organiser la une), ressources et contenus à trier, accueil et scan (toutes les activités)
  { k: 'activites', l: 'Activités et annonces', i: 'annonce', sous: ['diffusion', 'communication', 'annonces', 'ecrire', 'une', 'trier', 'signalements', 'forum', 'planning'] },
  { k: 'finances', l: 'Finances', i: 'caisse', sous: ['finances', 'benevolat', 'avenir'] },
  { k: 'bilan', l: 'Bilan', i: 'cible', sous: ['bilan', 'registre', 'tableau'] },
  // Réglages de la maison
  { k: 'organisation', l: 'Organisation', i: 'pole', sous: ['poles', 'equipe', 'organigramme', 'guides', 'documents', 'administratif', 'offres', 'mots'] },
  { k: 'reglages', l: 'Réglages', i: 'reglages', sous: ['essai', 'contenus', 'courrier-service', 'donnees', 'journal'] },
  { k: 'moi', l: 'Moi', i: 'carnet', sous: ['engagement', 'maison'] },
];
const rubriqueDe = (v: VueBo) => RUBRIQUES.find((r) => r.sous.includes(v)) ?? RUBRIQUES[0];
/** Écrans jamais montrés en sous-onglet (ils demandent un paramètre, ou passent en plein écran). */
const HORS_ONGLETS: VueBo[] = ['dossier', 'demande', 'maison', 'engagement'];
/** Tant qu'un module est l'accroche et que l'écran actuel est déjà montré à sa place, son onglet est caché (pas de doublon). */
// Intégration : le Tableau de bord n'a plus d'onglet sous Bilan (la rubrique Bilan l'affiche elle-même en repli sans le socle) ;
// il reste ouvert par #tableau et dans « Les écrans d'avant » (Réglages de la maison).
const CACHES: VueBo[] = [...(accroche(ModAnnonces) ? ['annonces' as const] : []), 'tableau'];

function libelle(v: VueBo, d: Droits): string {
  const L: Partial<Record<VueBo, string>> = {
    journee: 'Ma journée', demande: 'Demande', bilan: 'Bilan', registre: 'Registre des activités', benevolat: 'Bénévolat et frais', engagement: 'Mon engagement',
    maison: 'Réglages de la maison', annonces: 'Bonnes nouvelles à publier', trier: 'Ressources à trier', diffusion: 'Diffusion',
    accueil: 'À traiter', tableau: 'Tableau de bord', personnes: 'Répertoire', membres: 'Registre et fiches', villages: 'Villages', dossier: 'Dossier',
    demandes: 'Demandes', pole: d.listeBo ? (d.poles.length > 1 ? 'Tableaux de mes pôles' : 'Tableau du pôle') : d.poles.length > 1 ? 'Mes pôles' : 'Mon pôle', forum: 'Accueil et scan',
    finances: 'Finances', avenir: 'Fonds d’avenir', communication: 'Annonces et événements',
    poles: 'Pôles', equipe: 'Équipe et rôles', guides: 'Guides d’accompagnement', documents: 'Documents',
    administratif: 'Documents administratifs', offres: 'Offres de la famille', mots: 'Mots en joola', journal: 'Journal',
    'a-revoir': 'Contenus à revoir', contenus: 'Contenus des réponses', essai: 'Période d’essai', listes: 'Listes à enrichir', ecrire: 'Écrire aux membres', deces: 'Décès signalés', une: 'Organiser la une', donnees: 'Données personnelles', organigramme: 'Organigramme',
    courrier: 'Courrier à trier', 'courrier-service': 'Mise en service du courrier', deuil: 'Deuils',
    telephones: 'Qui reçoit les notifications', signalements: 'Messages signalés', planning: 'Planning des bénévoles', heures: 'Heures à valider',
  };
  return L[v] ?? v;
}
const ICONE: Partial<Record<VueBo, string>> = {
  journee: 'tableau', trier: 'taches', diffusion: 'annonce', bilan: 'cible', registre: 'agenda', benevolat: 'caisse', engagement: 'cible', annonces: 'annonce', maison: 'reglages',
  accueil: 'tableau', tableau: 'cible', personnes: 'carnet', membres: 'carnet', villages: 'maison', demandes: 'demande', pole: 'pole', forum: 'scan',
  finances: 'caisse', avenir: 'caisse', communication: 'annonce', poles: 'pole', equipe: 'equipe', guides: 'guide', documents: 'dossier',
  administratif: 'dossier', offres: 'pole', mots: 'mots', journal: 'journal', 'a-revoir': 'crayon', contenus: 'guide', essai: 'reglages', listes: 'carnet', ecrire: 'message', deces: 'dossier', une: 'annonce', donnees: 'journal', organigramme: 'equipe', courrier: 'mail', 'courrier-service': 'mail', deuil: 'dossier', telephones: 'cloche', signalements: 'message', planning: 'agenda', heures: 'agenda',
};

/** Ce que chaque écran demande (la base refuse de toute façon ce qui n'est pas permis). */
function permis(v: VueBo, d: Droits): boolean {
  const bureau = d.gouv || d.secretariat || d.direction;
  switch (v) {
    case 'accueil': case 'journee': return true;
    // Refonte (B) : la base tranche toujours ; ces règles ne font que montrer ou cacher
    case 'demande': return permis('demandes', d) || permis('pole', d) || permis('deuil', d); // adresse unique #demande/DOS-…
    case 'bilan': return d.gouv || d.direction || d.secretariat || d.finances || d.dirige; // bilan_maison : bureau (toute la maison), direction de pôle (le sien)
    case 'registre': return permis('bilan', d);          // registre_activites : mêmes personnes que le bilan (la base choisit les pôles)
    case 'benevolat': return d.finances;                 // finances_benevolat : voit_finances() seulement
    case 'engagement': case 'maison': return true;       // mon_engagement : chacun pour soi ; Réglages de la maison : la liste de ce qui est ouvert
    case 'annonces': return bureau || d.dirige || d.communication; // publier_annonce : direction du pôle ou Communication
    case 'diffusion': return bureau || d.communication;   // taches_communication (accueil_fil) : la Communication, le secrétariat, la présidence, le gouvernement
    case 'tableau': return d.gouv;                       // chiffres de la maison (stats_gouvernement)
    case 'personnes': case 'dossier': return d.registre || d.finances || d.actifPole || d.suivi;
    // notifications_telephones : présidence (direction = président, vice-président), secrétariat, direction du pôle Communication
    case 'telephones': return d.direction || d.secretariat || d.commDirige;
    // Lot M : messages signalés (signalements_a_traiter) : même cercle ; pas tout le gouvernement (il ne lit pas les échanges privés)
    case 'signalements': return d.direction || d.secretariat || d.commDirige;
    case 'membres': return bureau;                       // L4 (A7) : liste_membres_bo l'autorise déjà au secrétariat et à la présidence
    // communication (30/12, P31-1) : le pôle Culture trie les langues et les villages (la base tranche : _culture_listes)
    case 'villages': case 'listes': return bureau || d.culture;
    case 'deces': return bureau || d.solidarite;         // L4 : décès signalés (deces_signales)
    // La nouvelle liste (liste_demandes) est pour toute l'équipe : bureau, membres des pôles, bénévoles qui suivent ; la base tranche
    case 'demandes': return d.gouv || d.registre || (d.listeBo && (d.actifPole || d.suivi));
    // Le tri des contenus sort de l'ancien « À traiter » quand Ma journée le remplace (rangé dans Activités et annonces)
    case 'trier': return d.journeeBo && (d.gouv || d.secretariat || d.direction || d.actifPole);
    case 'pole': return !d.gouv && d.poles.length > 0;
    case 'forum': return d.peutPointer;
    // (bureau_releve) planning des bénévoles : l'organisation (bureau, gouvernement, membres actifs des pôles) ; la base tranche par événement
    case 'planning': return d.organise;
    // (bureau_releve, P25-1) heures de bénévolat sans montant : secrétariat, présidence, trésorerie, direction des pôles
    case 'heures': return !d.mineur && (d.secretariat || d.direction || d.finances || d.dirige);
    case 'finances': return d.finances || d.tresorerie; // encaisser seul : la caisse et les dépôts, pas le registre
    case 'avenir': return d.commission;   // avenir_documents : commission restreinte (présidence, trésorerie, membres désignés)
    case 'communication': return bureau;                 // L4 (D30) : annonces pour le secrétariat et la présidence
    case 'ecrire': return bureau;                        // L4 (A4) : envoi groupé (ecrire_aux_membres)
    case 'poles': return d.gouv;
    case 'equipe': return d.gouv || d.dirige || d.secretariat || d.direction; // lecture seule hors administrateurs
    case 'guides': return d.gouv || d.poles.length > 0;
    case 'documents': return d.gouv || d.poles.length > 0 || d.secretariat;   // L4 : documents de la maison (modèles, comptes rendus)
    case 'administratif': return d.gouv || d.secretariat;
    case 'offres': return d.gouv || d.entrepreneur;
    case 'mots': return d.gouv || d.culture;
    // Parcours de réponse : fiches démarches, services, réponses types à revoir et à modifier (direction des pôles, gouvernement)
    case 'a-revoir': case 'contenus': return d.gouv || d.dirige;
    case 'essai': return d.gouv;                         // V9 correctifs : démo visible des membres (président et gouvernement)
    case 'journal': return d.gouv || d.secretariat;      // L4 (A7) : r_journal ouverte au secrétariat (sans les paiements)
    case 'une': return bureau || d.actifPole;            // intégration L6 : chaque pôle met en avant le sien ; l'ordre est à la Communication et au bureau
    case 'donnees': return d.gouv || d.secretariat;      // intégration L3 : demandes sur les données, comptes inactifs ; ménage (gouvernement)
    case 'organigramme': return d.gouv || d.secretariat || d.direction || d.communication; // L12 : la base tranche (relecture : secrétariat et président)
    // L13 : courrier à trier pour la direction des pôles ; mise en service pour la présidence (et le bureau, qui ne voit que des nombres)
    case 'courrier': return d.dirige;
    case 'courrier-service': return d.direction || d.gouv;
    // L5 : dossiers de deuil (accompagnant et direction Solidarité ; trésorerie pour les caisses) ; la base tranche
    case 'deuil': return d.poles.some((p) => p.id === 'solidarite' && p.fonction !== 'jeune_releve') || d.finances || !!d.direction; // (deuil) la présidence, titulaire de la permanence décès : le suivi (deuil_suivi), jamais le dossier
    default: return false;
  }
}

/** À qui une rubrique est réservée (écran « Accès réservé »). */
const RESERVE: Partial<Record<VueBo, string>> = {
  diffusion: 'au pôle Communication et au bureau', bilan: 'au bureau et aux directions de pôle', registre: 'au bureau et aux directions de pôle', trier: 'aux pôles et au bureau', benevolat: 'au trésorier, à son adjoint et à la présidence', annonces: 'aux directions de pôle et à la Communication',
  demande: 'au pôle qui suit la demande et au bureau',
  membres: 'au bureau (présidence, secrétariat) et au gouvernement', villages: 'au bureau, au gouvernement et au pôle Culture', listes: 'au bureau, au gouvernement et au pôle Culture',
  deces: 'au bureau et à la direction du pôle Solidarité', demandes: 'au bureau et au gouvernement', finances: 'au trésorier, à son adjoint et à la présidence',
  avenir: 'à la commission du Fonds d’avenir', communication: 'au bureau et au gouvernement', ecrire: 'au bureau (présidence, secrétariat) et au gouvernement',
  poles: 'au gouvernement', equipe: 'au bureau et aux responsables de pôle', guides: 'aux membres des pôles', documents: 'aux pôles et au secrétariat',
  administratif: 'au secrétariat et au gouvernement', offres: 'au pôle Entrepreneuriat', mots: 'au pôle Culture', 'a-revoir': 'aux directions de pôle', contenus: 'aux directions de pôle', essai: 'au président et au gouvernement',
  tableau: 'au gouvernement', journal: 'au secrétariat et au gouvernement', une: 'aux pôles, à la Communication et au bureau', donnees: 'au secrétariat et au gouvernement', personnes: 'à l’équipe', dossier: 'à l’équipe', pole: 'aux membres d’un pôle', forum: 'aux personnes majeures qui accueillent (bénévoles, pôles, bureau) ; les jeunes de la relève s’inscrivent comme participants', planning: 'à l’organisation des événements (bureau, pôles)', heures: 'au secrétariat, à la trésorerie, à la présidence et à la direction des pôles', deuil: 'au pôle Solidarité et à la trésorerie',
  telephones: 'à la présidence, au secrétariat et à la direction du pôle Communication',
  signalements: 'à la présidence, au secrétariat et à la direction du pôle Communication',
};

// #vue/paramètre (le paramètre peut contenir « / » : #poles/education/<demande>, #dossier/m/<profil>/<demande>)
function lireHash(ok: (v: VueBo) => boolean, depart: VueBo): [VueBo, string | undefined, VueBo | undefined] {
  const [h, ...reste] = decodeURIComponent(location.hash.slice(1)).split('/');
  let v = h;
  // Refonte (B) : l'ancien accueil devient Ma journée ; #demandes pour un membre de pôle = « Mon pôle » (tant que la liste est l'accroche) ;
  // #activites = le premier écran ouvert de la rubrique ; #demande/DOS-… : le numéro est normalisé (« dos 2026 5 » → DOS-2026-0005)
  if (v === 'accueil') v = 'journee';
  if (v === 'demandes' && !ok('demandes') && ok('pole')) v = 'pole';
  // Ancien lien #demandes/<identifiant> ouvert par un membre de pôle : l'écran actuel de son pôle, comme avant
  if (v === 'demandes' && reste[0] && /^[0-9a-f-]{36}$/i.test(reste[0]) && !ok('membres') && !ok('tableau') && ok('pole')) v = 'pole';
  if ((v === 'bilan' || v === 'registre') && !ok('bilan')) v = 'engagement';                                   // bilan_maison : un bénévole est renvoyé à « Mon engagement »
  if (v === 'activites') v = (['diffusion', 'communication', 'ecrire', 'une', 'forum'] as VueBo[]).find(ok) ?? 'activites';
  if (v === 'demande') { // #demande/DOS-AAAA-NNNN[/suite libre pour la fiche]
    const n = numeroDossier(reste[0] ?? '');
    return n && ok('demande') ? ['demande', [n, ...reste.slice(1)].join('/'), undefined] : [depart, undefined, ok('demande') ? undefined : 'demande'];
  }
  if (v === 'finances' && reste[0] === 'benevolat') { v = 'benevolat'; reste.shift(); }   // anciens liens des notifications de frais
  // (bureau_releve) notification « Des heures à valider » (/admin#benevolat) ouverte par le secrétariat ou une direction de pôle sans les finances
  if (v === 'benevolat' && !ok('benevolat') && ok('heures')) v = 'heures';
  if (v === 'caisse') { v = 'finances'; if (reste[0] === 'depot' || reste[0] === 'cloture') reste[0] = 'depots'; } // anciens liens « Caisse »
  if (v === 'tableau' && !ok('tableau')) v = ok('bilan') ? 'bilan' : 'journee';                                  // tableau de bord : gouvernement seulement
  if (v === 'pole' && !ok('pole') && ok('poles')) v = 'poles';                           // lien « Mes pôles » de l'espace, ouvert par le bureau
  if (v === 'poles' && !ok('poles') && ok('pole')) v = 'pole';                           // lien d'une notification (#poles/<pôle>/…) ouvert par un membre du pôle
  if (v === 'membres' && !ok('membres') && ok('dossier') && reste[0] && reste[0] !== 'reprendre') return ['dossier', `m/${reste[0]}`, undefined]; // ancienne fiche membre
  if (!v || ok(v as VueBo)) return [(v || depart) as VueBo, reste.join('/') || undefined, undefined];
  // A8 : plus de retour silencieux ; une rubrique connue mais refusée est expliquée en tête de Ma journée
  return [depart, undefined, (v in RESERVE ? v : undefined) as VueBo | undefined];
}

export default function Admin() {
  const sb = createClient();
  const router = useRouter();
  const [moi, setMoi] = useState<R | null>(null);
  const [acces, setAcces] = useState<Acces | null>(null);
  // avenir_documents : la base dit qui est de la commission du Fonds d'avenir (présidence, trésorerie, membres désignés)
  const [commissionAvenir, setCommissionAvenir] = useState(false);
  useEffect(() => { if (acces) sb.rpc('avenir_commission_liste').then(({ error }) => setCommissionAvenir(!error)); }, [acces]); // eslint-disable-line react-hooks/exhaustive-deps
  const [etat, setEtat] = useState<'?' | 'ok' | 'non'>('?');
  const [membres, setMembres] = useState<R[]>([]);
  const [membresCharges, setMembresCharges] = useState(false);
  const [vue, setVue] = useState<VueBo>('journee');
  const [param, setParam] = useState<string | undefined>();
  const [plus, setPlus] = useState(false);
  const [enLigne, setEnLigne] = useState(true);
  const [enc, setEnc] = useState<{ ouverte: boolean; membre: R | null }>({ ouverte: false, membre: null });
  const [insc, setInsc] = useState<{ ouverte: boolean; ev?: string }>({ ouverte: false });
  const [refus, setRefus] = useState<VueBo | undefined>();
  const [rechTel, setRechTel] = useState(false); // téléphone : la recherche s'ouvre sous la barre du haut (loupe)

  // Accès : mes_acces() décide. Bug corrigé : secretariat et tresorerie (fonction au bureau) donnent accès au back-office.
  useEffect(() => {
    (async () => {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) { router.replace('/connexion'); return; }
      const [{ data }, { data: a, error: ea }] = await Promise.all([
        sb.from('profils').select(COLONNES_PROFIL).eq('id', u.user.id).single(),
        sb.rpc('mes_acces'),
      ]);
      if (!data) { router.replace('/espace'); return; }
      const p = data as R;
      // Repli si mes_acces() ne répond pas : le rôle et la fonction au bureau de la fiche
      const f = p.fonction_bureau as string | null;
      const ac: Acces = !ea && a ? (a as Acces) : {
        role: p.role, gouvernement: p.role === 'gouvernement' || p.role === 'admin', admin: p.role === 'admin', benevole: !!p.benevole, intervenant: !!p.intervenant,
        fonction_bureau: f, secretariat: f === 'secretaire' || f === 'secretaire_adjoint', tresorerie: f === 'tresorier' || f === 'tresorier_adjoint' || undefined,
        direction: f === 'president' || f === 'vice_president', poles: [], mineur: estMineurDate(p.date_naissance),
      };
      setMoi(p); setAcces(ac);
      const entre = ac.gouvernement || ac.direction || ac.secretariat || ac.tresorerie || ac.equipe || ac.benevole || ac.intervenant || !!ac.poles?.length;
      // avenir_documents : un membre désigné à la commission du Fonds d'avenir entre aussi (pour le seul écran Fonds d'avenir)
      const commission = entre ? false : !(await sb.rpc('avenir_commission_liste')).error;
      if (entre || commission) setEtat('ok'); else { setEtat('non'); router.replace('/espace'); }
    })();
  }, [sb, router]);

  // Ma journée (B) : lue une fois ici et dans l'écran (même source) ; dit aussi si la base a le socle
  const journee = useMaJournee(etat === 'ok' && !accroche(ModJournee));
  const droits: Droits = useMemo(() => {
    const poles = acces?.poles ?? [];
    const gouv = !!acces?.gouvernement;
    const direction = !!acces?.direction;
    const secretariat = !!acces?.secretariat;
    // Encaisser : mes_acces().encaisser (= tresorerie) ; repli : bureau ou pôle Finances (hors jeune relève)
    const tresorerie = acces?.encaisser ?? acces?.tresorerie ?? (gouv || poles.some((p) => p.id === 'finances' && p.fonction !== 'jeune_releve'));
    const actifPole = poles.some((p) => p.fonction !== 'jeune_releve');
    const mineur = !!acces?.mineur;
    return {
      gouv, direction, secretariat, registre: gouv || direction || secretariat, tresorerie,
      // Finances d'une personne (registre, dossier, paiements) : voit_finances() ; repli : la fonction au bureau, jamais « tout admin »
      finances: acces?.finances ?? FONCTIONS_FINANCES.includes(acces?.fonction_bureau ?? ''),
      poles, actifPole,
      culture: poles.some((p) => p.id === 'culture' && p.fonction !== 'jeune_releve'),
      entrepreneur: poles.some((p) => p.id === 'entrepreneuriat' && p.fonction !== 'jeune_releve'),
      dirige: acces?.dirige_un_pole ?? poles.some((p) => p.fonction === 'responsable' || p.fonction === 'adjoint'),
      commission: commissionAvenir,
      // Scanner : la base (peut_pointer) tranche ; on l'ouvre au bureau, aux bénévoles et aux membres des pôles
      // (bureau_releve, P10-2) un mineur n'a jamais le scanner (peut_accueillir : not est_mineur)
      peutPointer: !mineur && (gouv || direction || secretariat || !!tresorerie || !!acces?.benevole || poles.length > 0),
      // (bureau_releve, P76-8) Personnes et Demandes : les accompagnants (intervenant, référent d'une personne suivie), pas les bénévoles des événements
      suivi: !mineur && (acces?.accompagne ?? !!acces?.intervenant),
      mineur, organise: !mineur && (gouv || direction || secretariat || actifPole),
      solidarite: poles.some((p) => p.id === 'solidarite' && (p.fonction === 'responsable' || p.fonction === 'adjoint')),
      communication: poles.some((p) => p.id === 'communication' && p.fonction !== 'jeune_releve'),
      commDirige: poles.some((p) => p.id === 'communication' && (p.fonction === 'responsable' || p.fonction === 'adjoint')),
      journeeBo: !accroche(ModJournee) && journee.socle === 'oui',
      listeBo: !accroche(ModListe) && journee.socle !== 'non',
    };
  }, [acces, journee.socle, commissionAvenir]);
  const ok = useCallback((v: VueBo) => etat === 'ok' && permis(v, droits), [etat, droits]);
  const okRef = useRef(ok); okRef.current = ok;
  // Écrans de chaque groupe ouverts à la personne (sous-onglets) ; une rubrique sans écran ouvert disparaît
  const rubriques = useMemo(() => RUBRIQUES.map((r) => ({ ...r, sous: r.sous.filter((v) => !HORS_ONGLETS.includes(v) && !CACHES.includes(v) && ok(v)) })).filter((r) => r.sous.length), [ok]);
  // Les 6 rubriques de la barre : Finances seulement avec voit_finances(), Bilan selon bilan_maison (contrat § 3.3)
  const barre = useMemo(() => rubriquesVisibles({
    voitFinances: droits.finances, voitBilan: ok('bilan'),
    ouvertes: Object.fromEntries(rubriques.map((r) => [r.k, true])),
  }), [droits.finances, ok, rubriques]);

  // Compteur « À traiter » (mes_a_traiter) sur Ma journée
  const { lignes: lignesAT } = useATraiter(etat === 'ok');
  // accueil_fil : les tâches de diffusion comptent dans Ma journée (pôle Communication ; pour le bureau, les messages proposés)
  const bureauDiff = droits.gouv || droits.secretariat || droits.direction;
  const { data: diff } = useDiffusion(droits.journeeBo && (droits.communication || bureauDiff));
  const nbDiff = cartesJournee(diff, { communication: droits.communication, bureau: bureauDiff }, journee.data).length;
  const nbAT = droits.journeeBo ? compteJournee(journee.data, lignesAT) + nbDiff : lignesAT?.length ?? 0;

  // Liste des membres : liste_membres_bo() (BACKOFFICE_CONTRAT §3.9), jamais le lien d'alliance ; formule et cotisation
  // seulement pour voit_finances(). V5 (I5) : repli sur la table profils SEULEMENT si la fonction n'existe pas encore
  // (PGRST202 / 42883), avec COLONNES_PROFIL (sans lien, pere, mere, conjoint, jeton ni finances). Tout autre refus
  // (« Réservé au bureau ») laisse la liste vide : la base décide.
  const rechargerMembres = useCallback(async () => {
    const r = await sb.rpc('liste_membres_bo');
    if (!r.error && Array.isArray(r.data)) {
      setMembres(r.data as R[]);
    } else if (r.error && (r.error.code === 'PGRST202' || r.error.code === '42883')) {
      const { data } = await sb.from('profils').select(COLONNES_PROFIL).order('nom');
      if (data) setMembres(data as R[]);
    }
    setMembresCharges(true);
  }, [sb]);
  useEffect(() => { if (etat === 'ok' && (droits.registre || droits.tresorerie || droits.finances)) rechargerMembres(); }, [etat, droits.registre, droits.tresorerie, droits.finances, rechargerMembres]);

  // Navigation par l'adresse (#dossier/<personne>) : le bouton Retour du téléphone fonctionne
  useEffect(() => {
    if (etat !== 'ok') return;
    const lire = () => { const [v, p, r] = lireHash(ok, 'journee'); setVue(v); setParam(p); setRefus(r); setPlus(false); setRechTel(false); };
    lire(); window.addEventListener('hashchange', lire); return () => window.removeEventListener('hashchange', lire);
  }, [etat, ok]);
  const aller = useCallback((v: VueBo, p?: string) => {
    const h = `#${v === 'accueil' ? 'journee' : v}${p ? `/${p}` : ''}`;
    setRefus(undefined);
    // V9 correctifs (point 8) : on ne remonte en haut que si l'écran CHANGE ; « aller » vers l'écran déjà ouvert
    // (rafraîchir après une action) garde la position de défilement. Refonte : l'adresse passe toujours par lireHash (alias).
    const change = location.hash !== h;
    if (change) location.hash = h; else { const [v2, p2] = lireHash(okRef.current, 'journee'); setVue(v2); setParam(p2); }
    setPlus(false);
    if (change) window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const maj = () => setEnLigne(navigator.onLine);
    maj(); window.addEventListener('online', maj); window.addEventListener('offline', maj);
    return () => { window.removeEventListener('online', maj); window.removeEventListener('offline', maj); };
  }, []);

  const ctx: Ctx | null = useMemo(() => moi && ({
    moi, gouv: droits.gouv, admin: moi.role === 'admin', membres, rechargerMembres, aller, enLigne, poles: droits.poles, peutPointer: droits.peutPointer,
    tresorerie: droits.tresorerie, registre: droits.registre, direction: droits.direction, secretariat: droits.secretariat, finances: droits.finances, membresCharges,
    encaisser: (m?: R | null) => setEnc({ ouverte: true, membre: m ?? null }),
    inscrire: (ev?: string) => setInsc({ ouverte: true, ev }),
  }), [moi, droits, membres, rechargerMembres, aller, enLigne, membresCharges]);

  const sortir = async () => { effacerCarte(); await sb.auth.signOut(); router.replace('/'); }; // la carte gardée sur le téléphone part avec la session
  // Repli de #demande/DOS-… : l'écran actuel de la demande (file du bureau, sinon « Mon pôle »)
  const versAncienneDemande = useCallback((d: { id: string; pole_id: string | null }) => {
    // La file actuelle est celle du bureau (registre) ; un membre de pôle retrouve la demande dans « Mon pôle », comme avant
    if (okRef.current('demandes') && okRef.current('membres')) aller('demandes', d.id);
    else if (okRef.current('pole') && d.pole_id) aller('pole', `${d.pole_id}/${d.id}`);
    else aller('journee');
  }, [aller]);

  if (!ctx || etat !== 'ok') return <main className="ad-attente"><p className="ad-charge" role="status">Ouverture du back-office…</p></main>;
  const rub = rubriqueDe(vue);
  const sousVisibles = rubriques.find((r) => r.k === rub.k)?.sous ?? [];
  const titreRole = droits.gouv ? 'Gouvernement' : droits.direction ? 'Présidence' : droits.secretariat ? 'Secrétariat' : droits.tresorerie ? 'Trésorerie'
    : droits.poles.length ? droits.poles.map((p) => p.nom).join(', ') : 'Back-office';
  const premierEcran = (k: string) => rubriques.find((r) => r.k === k)?.sous[0];
  const ouvrirRubrique = (k: string) => { const v = premierEcran(k); if (v) aller(v); };
  // Rubrique de la barre marquée « ouverte » (les écrans de Réglages de la maison n'en marquent aucune)
  const active = barre.some((r) => r.cle === rub.k) ? (rub.k as CleRubrique) : undefined;
  // Pastilles : ce qui attend dans chaque écran (lu dans « À traiter »)
  const nbType = (...t: string[]) => (lignesAT ?? []).filter((l) => t.includes(l.type)).length;
  const PASTILLE: Partial<Record<VueBo, number>> = { villages: nbType('village'), 'a-revoir': nbType('a_revoir'), mots: nbType('mot_joola'), avenir: nbType('avenir_depose', 'avenir_vote'),
    // tresorerie : argent à valider, payé deux fois, dépôts en retard, paiements en ligne à suivre
    finances: nbType('argent_a_valider', 'paiement_double', 'especes_a_deposer', 'paiements_en_ligne') };
  const recherche = ok('dossier') && vue !== 'forum';
  const raccourcis: [Vue, string, string][] = rubriques.filter((r) => barre.some((b) => b.cle === r.k) && r.k !== 'journee').map((r) => [r.sous[0] as Vue, r.l, r.i]);
  // Téléphone : Journée · Demandes · Personnes · Scanner (accueil et scan) · Plus (maquette 04b)
  const scanner = ok('forum');
  const activeBas = active === 'activites' && scanner ? undefined : active; // « Scanner » n'est marqué qu'en plein écran (barre cachée) : le reste d'Activités est dans « Plus »
  const ouvrirBas = (k: CleRubrique) => (k === 'activites' && scanner ? aller('forum') : ouvrirRubrique(k));
  const horsBas = barre.filter((r) => !BAS_TELEPHONE.includes(r.cle) || (r.cle === 'activites' && scanner && rubriques.find((x) => x.k === 'activites')!.sous.length > 1));
  // Réglages de la maison : tous les écrans ouverts qui ne sont pas dans une des 6 rubriques, puis tous les écrans actuels par rubrique
  const groupesMaison: GroupeMaison[] = [
    ...rubriques.filter((r) => r.k === 'organisation' || r.k === 'reglages').map((r) => ({ titre: r.l, liens: r.sous.map((v) => ({ cle: v, mot: libelle(v, droits), icone: ICONE[v] ?? 'chevron', pastille: PASTILLE[v] })) })),
    { titre: 'Les écrans d’avant', aide: 'Toujours là pendant la mise en place : le tableau de bord, la caisse, les contenus à revoir…',
      liens: ([['tableau', 'Tableau de bord'], ['finances', 'Finances et caisse'], ['avenir', 'Fonds d’avenir'], ['a-revoir', 'Contenus à revoir'], ['forum', 'Accueil et scan']] as [Vue, string][])
        .filter(([v]) => ok(v)).map(([v, l]) => ({ cle: v, mot: l, icone: ICONE[v] ?? 'chevron', pastille: PASTILLE[v] })) },
  ];
  const nbMaison = groupesMaison.reduce((n, g) => n + g.liens.reduce((m, l) => m + (l.pastille ?? 0), 0), 0);
  const entreesMenu: EntreeMenu[] = [
    { mot: 'Mon engagement', icone: 'cible', onClick: () => aller('engagement'), actif: vue === 'engagement' },
    { mot: 'Réglages de la maison', icone: 'reglages', onClick: () => aller('maison'), actif: vue === 'maison', compte: nbMaison },
    { mot: 'Mon espace', icone: 'accueil', href: '/espace' },
    { mot: 'Se déconnecter', icone: 'sortie', onClick: sortir },
  ];
  const demandeNum = vue === 'demande' && param ? param.split('/')[0] : '';

  return (
    <AdminCtx.Provider value={ctx}>
      <FournisseurBandeau>
      <div className={`ad${vue === 'forum' ? ' ad-mode-forum' : ''}`}>
        <aside className="ad-cote" aria-label="Navigation du back-office">
          <Link className="ad-marque" href="/"><img src="/img/monogramme-96.webp" alt="" /><span><b>Diémé Kunda</b><em>{titreRole}</em></span></Link>
          <BarreRubriques rubriques={barre} active={active} ouvrir={ouvrirRubrique} comptes={{ journee: nbAT, finances: PASTILLE.finances }} />
          <div className="ad-cote-bas">
            <MenuPersonne id={moi!.id} prenom={moi!.prenom} nom={moi!.nom} role={titreRole} entrees={entreesMenu} />
          </div>
        </aside>

        <div className="ad-principal">
        {vue !== 'forum' && (
          <header className="ad-haut-bo">
            <Link className="ad-marque-tel" href="/"><img src="/img/monogramme-96.webp" alt="" /><b>Diémé Kunda</b></Link>
            {recherche && <div className="ad-haut-recherche" id="ad-recherche" data-ouverte={rechTel}><Recherche ouvrirDemande={(n) => aller('demande', n)} /></div>}
            <div className="ad-haut-droite">
              {recherche && <button type="button" className="ad-btn-icone ad-loupe-tel" aria-expanded={rechTel} aria-controls="ad-recherche" aria-label="Chercher une personne ou une demande" onClick={() => setRechTel((o) => !o)}><Ico n="recherche" taille={24} /></button>}
              <Link className="ad-btn-icone" href="/espace#messages" aria-label="Mes messages" title="Mes messages"><Ico n="message" taille={24} /></Link>
              <Notifications variante="espace" />
            </div>
          </header>)}
        <main className="ad-main" id="contenu">
          {!enLigne && vue !== 'forum' && <p className="ad-horsligne" role="status"><Ico n="nuage" /> Pas de réseau. Les données affichées peuvent dater un peu.</p>}
          {vue !== 'forum' && !HORS_ONGLETS.includes(vue) && sousVisibles.length > 1 && (
            <nav className="ad-sous" aria-label={rub.l}>
              {sousVisibles.map((k) => <button key={k} type="button" className="puce-choix" aria-pressed={vue === k} onClick={() => aller(k)}>{libelle(k, droits)}</button>)}
            </nav>)}
          {vue === 'journee' && refus && (
            <div className="panneau ad-reserve" role="alert">
              <h2 className="ad-h2"><Ico n="cadenas" /> Accès réservé</h2>
              <p>La rubrique « {libelle(refus, droits)} » est réservée {RESERVE[refus] ?? 'à certaines fonctions'}. Si vous en avez besoin pour votre rôle, demandez à un administrateur.</p>
              <button type="button" className="btn o sm" onClick={() => { setRefus(undefined); history.replaceState(null, '', '#journee'); }}>J’ai compris</button>
            </div>)}
          {/* Nouveau back-office : chaque point d'accroche reçoit l'écran actuel équivalent en repli */}
          {vue === 'journee' && (droits.secretariat || droits.direction) && <TuilesSecretariat />}
          {vue === 'journee' && <MaJournee repli={<Accueil raccourcis={raccourcis} />} />}
          {vue === 'planning' && ok('planning') && <PlanningOrganisation key={param ?? ''} evDepart={param} />}
          {vue === 'heures' && ok('heures') && <Heures />}
          {/* famille_proches : fiches de famille à vérifier (pôle Culture, secrétariat, gouvernement), rien si vide ou sans droit */}
          {vue === 'journee' && <DesaccordsFiches masquerSiVide />}
          {vue === 'demande' && demandeNum && <FicheDemande key={demandeNum} numero={demandeNum} sous={param!.split('/').slice(1).join('/') || undefined}
            repli={<RepliDemande key={demandeNum} numero={demandeNum} versAncien={versAncienneDemande} />} />}
          {vue === 'bilan' && ok('bilan') && <RubriqueBilan param={param} repli={ok('tableau') ? <Tableau /> : undefined} />}
          {vue === 'registre' && ok('registre') && <RegistreActivites param={param} />}
          {vue === 'benevolat' && ok('benevolat') && <Benevolat param={param} />}
          {vue === 'engagement' && <MonEngagement param={param} />}
          {vue === 'annonces' && ok('annonces') && <AnnoncesBo param={param} repli={ok('communication') ? <Communication param={param} /> : null} />}
          {vue === 'maison' && <ReglagesMaison groupes={groupesMaison} ouvrir={(v) => aller(v as VueBo)} />}
          {vue === 'tableau' && ok('tableau') && <Tableau />}
          {vue === 'personnes' && ok('personnes') && <Personnes />}
          {vue === 'telephones' && ok('telephones') && <TelephonesNotif />}
          {vue === 'signalements' && ok('signalements') && <><Signalements /><TalentsModeration /></>}
          {vue === 'dossier' && ok('dossier') && <DossierPersonne param={param} />}
          {vue === 'finances' && ok('finances') && <Finances param={param} />}
          {vue === 'finances' && ok('finances') && droits.tresorerie && /^(|tableau|depots)(\/|$)/.test(param ?? '') && <TalentsTresorerie />}
          {vue === 'membres' && ok('membres') && <Membres param={param} />}
          {/* Demandes : la nouvelle liste ; repli = la file actuelle (bureau) ou « Mon pôle ». Un ancien lien #demandes/<identifiant> garde l'écran actuel */}
          {vue === 'demandes' && ok('demandes') && (() => {
            const ancien = droits.gouv || droits.registre
              ? <FileDemandesBo param={param} repli={droits.gouv ? (id) => <Demandes param={id ?? param} /> : undefined} />
              : <MonPole />;
            return param && /^[0-9a-f-]{36}$/i.test(param.split('/')[0]) ? ancien : <ListeDemandes param={param} repli={ancien} />;
          })()}
          {vue === 'trier' && ok('trier') && <RessourcesATrier />}
          {vue === 'communication' && ok('communication') && <Communication param={param} />}
          {vue === 'diffusion' && ok('diffusion') && <Diffusion />}
          {vue === 'ecrire' && ok('ecrire') && <EcrireAuxMembres param={param} />}
          {vue === 'deces' && ok('deces') && <DecesSignales />}
          {vue === 'une' && ok('une') && <div className="ad-page"><h1 className="sr">Organiser la une</h1><OrganiserAccueil /></div>}
          {vue === 'donnees' && ok('donnees') && <DonneesPersonnelles />}
          {vue === 'villages' && ok('villages') && <Villages />}
          {vue === 'journal' && ok('journal') && <Journal />}
          {vue === 'listes' && ok('listes') && <Listes />}
          {vue === 'poles' && ok('poles') && <Poles param={param} />}
          {vue === 'pole' && ok('pole') && <MonPole param={param} />}
          {vue === 'guides' && ok('guides') && <Guides param={param} />}
          {vue === 'equipe' && ok('equipe') && <Equipe />}
          {vue === 'mots' && ok('mots') && <MotsJoola param={param} />}
          {vue === 'avenir' && ok('avenir') && <FondsAvenir decide={droits.gouv || droits.tresorerie} ouvrirId={param || undefined} />}
          {vue === 'administratif' && ok('administratif') && <DocumentsAdministratifs />}
          {vue === 'documents' && ok('documents') && <Documents />}
          {vue === 'offres' && ok('offres') && <OffresFamille />}
          {vue === 'a-revoir' && ok('a-revoir') && <ARevoir />}
          {vue === 'contenus' && ok('contenus') && <ARevoir mode="reglages" />}
          {vue === 'essai' && ok('essai') && <ReglageDemo />}
          {vue === 'organigramme' && ok('organigramme') && <OrganigrammeBo param={param} />}
          {vue === 'deuil' && ok('deuil') && <DossierDeuil param={param} />}
          {vue === 'courrier' && ok('courrier') && <><h1 className="sr">Courrier à trier</h1><CourrierATrier param={param} /></>}
          {vue === 'courrier-service' && ok('courrier-service') && <><h1 className="sr">Mise en service du courrier</h1><MiseEnService /></>}
        </main>
        </div>

        {vue === 'forum' && ok('forum') && <Forum evDepart={param} fermer={() => aller('journee')} />}

        {vue !== 'forum' && (
          <BarreBasse rubriques={barre} active={activeBas} ouvrir={ouvrirBas} comptes={{ journee: nbAT, finances: PASTILLE.finances }} scanner={scanner}
            plusOuvert={plus} ouvrirPlus={() => setPlus(true)} plusActif={!activeBas || !BAS_TELEPHONE.includes(activeBas)} />
        )}

        <Feuille titre="Plus" ouverte={plus} fermer={() => setPlus(false)}>
          {horsBas.length > 0 && (
            <section aria-labelledby="plus-rubriques">
              <h3 id="plus-rubriques" className="bo-plus-titre">Rubriques</h3>
              <ul className="bo-plus">
                {horsBas.map((r) => (
                  <li key={r.cle}><button type="button" className="bo-maison-lien" aria-current={active === r.cle ? 'page' : undefined} onClick={() => ouvrirRubrique(r.cle)}>
                    <Icone n={r.icone} /><span>{r.mot}</span><Icone n="chevron" className="chev" /></button></li>
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="plus-moi">
            <h3 id="plus-moi" className="bo-plus-titre">{moi!.prenom} · {titreRole}</h3>
            <ul className="bo-plus">
              {entreesMenu.map((e) => (
                <li key={e.mot}>{e.href
                  ? <Link className="bo-maison-lien" href={e.href}><Icone n={e.icone} /><span>{e.mot}</span><Icone n="chevron" className="chev" /></Link>
                  : <button type="button" className="bo-maison-lien" aria-current={e.actif ? 'page' : undefined} onClick={() => { setPlus(false); e.onClick?.(); }}>
                      <Icone n={e.icone} /><span>{e.mot}</span>{!!e.compte && <span className="ad-compte">{e.compte}<span className="sr"> en attente</span></span>}<Icone n="chevron" className="chev" /></button>}</li>
              ))}
            </ul>
          </section>
        </Feuille>

        {droits.tresorerie && <FeuilleEncaissement ouverte={enc.ouverte} membreDepart={enc.membre} fermer={() => setEnc({ ouverte: false, membre: null })} />}
        {droits.peutPointer && <InscriptionSurPlace ouverte={insc.ouverte} evDepart={insc.ev} fermer={() => setInsc({ ouverte: false })} />}
      </div>
      </FournisseurBandeau>
    </AdminCtx.Provider>
  );
}
