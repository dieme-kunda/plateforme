'use client';
import { activerNotifications, etatNotifications, type EtatNotif } from '@/lib/push';
import MonProjet from '@/components/avenir/MonProjet';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FilActualite from '@/components/FilActualite';
import MotDuJour from '@/components/joola/MotDuJour';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import CarteMembre from '@/components/CarteMembre';
import EnTete from '@/components/EnTete';
import QR from '@/components/QR';
import Famille from '@/components/famille/Famille';
import MesRessources from '@/components/ressources/MesRessources';
import Accompagner from '@/components/accompagnement/Accompagner';
import Arbre from '@/components/famille/Arbre';
import Repertoire from '@/components/famille/Repertoire';
import ApprendreJoola from '@/components/joola/Apprendre';
import { Avatar, ChoixPhoto, PHOTOS_ACTIVES } from '@/components/famille/Photo';
import ChoixVillage from '@/components/ChoixVillage';
import RechercheSaisie, { noterSiHorsListe, proposerVillage, type Lieu } from '@/components/saisie/Recherche';
import PucesFamille from '@/components/saisie/PucesFamille';
import type { ProcheMembre } from '@/components/saisie/Recherche';
/** Payer pour un proche : ses proches majeurs déjà membres (fromager, liens acceptés). Fonction stable (filtre de PucesFamille). */
const adulteMembre = (x: ProcheMembre) => !x.mineur;
import AgendaActivites from '@/components/activites/AgendaActivites';
import SuiviProches from '@/components/suivi/SuiviProches';
import EcrireRapport from '@/components/suivi/EcrireRapport';
import QuestionsGuide, { reponsesConnues } from '@/components/guides/QuestionsGuide';
import { valeursConnues } from '@/components/guides/connus';
import BlocRecherche, { rechercheEnBase, rechercheVide, type Recherche } from '@/components/emploi/BlocRecherche';
import SuiviEmploi from '@/components/emploi/SuiviEmploi';
import Pieces from '@/components/demandes/Pieces';
import SuiviParcours from '@/components/demandes/SuiviParcours';
import CoinEmploi from '@/components/emploi/CoinEmploi';
import { deposerPiece, estRechercheEmploi, libType, typeSelonAge } from '@/components/emploi/commun';
import { ACCORD_SANTE, COLONNES_GUIDE, demandeUrgence, guidePour, lireGuide, memeMotif, motifsDuService, pairesReponses, piecesDuMotif, questionDuBlocRecherche, questionEnDouble, questionVisible, reponsesLisibles, type Guide, type Valeurs } from '@/components/guides/guides';
import { ACTIVITES, Champ, LOGEMENTS, Tuiles, estMineurDate, messageErreur, type Fiche as FicheFamille, type Personne } from '@/components/famille/commun';
import { carteDepuisProfil, ecrireCarte, effacerCarte, enregistrerSW, telechargerIcs, type BilletCache } from '@/app/carte/cache';
import { FORMULES, lienAffiche, OBJETS_PAIEMENT, MOYENS, POLES, SERVICES, STATUTS_DEMANDE, REGLAGES_DEFAUT, FORUM_DATE, fmtDate, fmtHeure, carteValable, finCarte } from '@/lib/donnees';
import '../espace.css';
import { prixCotisantDe, useReglagesTarifs } from '@/lib/remise';

type R = Record<string, any>;

/**
 * « Mes demandes » : celles que j'ai faites, plus celles faites pour un proche dont je suis co-référent
 * (la base le permet, sauf la santé : r_demandes). On ne retire pas simplement le filtre auteur_id,
 * car un membre de pôle ou du bureau verrait alors toutes les demandes qu'il traite.
 * Chaque demande pour un proche reçoit `pour_prenom` (mention « pour [prénom] »).
 */
async function lireMesDemandes(sb: ReturnType<typeof createClient>, moi: string, colonnes: string, statuts?: string[]): Promise<R[]> {
  const { data: refs } = await sb.from('suivi_referents').select('personne_id').eq('profil_id', moi);
  const proches = [...new Set(((refs as R[]) ?? []).map((r) => r.personne_id as string).filter(Boolean))];
  const cols = colonnes.includes('auteur_id') ? colonnes : `${colonnes},auteur_id`;
  const cols2 = /(^|,)sante(,|$)/.test(cols) ? cols : `${cols},sante`;
  const cols3 = cols2.includes('pour_personne_id') ? cols2 : `${cols2},pour_personne_id`;
  let q = sb.from('demandes').select(cols3);
  q = proches.length ? q.or(`auteur_id.eq.${moi},pour_personne_id.in.(${proches.join(',')})`) : q.eq('auteur_id', moi);
  if (statuts?.length) q = q.in('statut', statuts);
  const { data } = await q.order('created_at', { ascending: false });
  // Pour un proche : jamais une demande de santé (même si l'appelant la voit par ailleurs comme membre de l'équipe)
  const liste = (((data as unknown) as R[]) ?? []).filter((d) => d.auteur_id === moi || (!d.sante && proches.includes(d.pour_personne_id)));
  const ids = [...new Set(liste.filter((d) => d.auteur_id !== moi).map((d) => d.pour_personne_id as string))];
  if (ids.length) {
    const { data: pers } = await sb.from('personnes').select('id,prenom').in('id', ids);
    const prenoms = new Map(((pers as R[]) ?? []).map((x) => [x.id, x.prenom]));
    liste.forEach((d) => { if (d.auteur_id !== moi) d.pour_prenom = prenoms.get(d.pour_personne_id) || 'un proche'; });
  }
  return liste;
}
type Aller = (k: string, extra?: R) => void;

const URGENCE = '06 52 35 89 60';
const URGENCE_TEL = 'tel:+33652358960';
const CONTACT = REGLAGES_DEFAUT.email_contact;
const auj = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());

/* ---------------------------------------------------------------- Pictogrammes (trait bronze, aucun personnage) */
const I: Record<string, string> = {
  accueil: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  famille: '<circle cx="12" cy="8.5" r="5"/><path d="M12 13.5V21M8 21h8M12 17l-3-2M12 16l3-2"/>',
  carte: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><rect x="13.5" y="9" width="5" height="5" rx="1"/><path d="M6 10h4.5M6 14h3"/>',
  agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M8 14h3"/>',
  demandes: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  messages: '<path d="M3 5h12v8H7l-4 3z"/><path d="M9 16h8l4 3v-9h-3"/>',
  repertoire: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 8h7M9 12h7M9 16h4M3 7h3M3 12h3M3 17h3"/>',
  fiche: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  accompagne: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  accompagner: '<circle cx="8" cy="6" r="2.5"/><circle cx="16.5" cy="8.5" r="2"/><path d="M4 21v-5a4 4 0 0 1 8 0v5M13.5 21v-3.5a3 3 0 0 1 6 0V21"/><path d="M11.5 12.5l2.5 1.5"/>',
  ressources: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  suivi: '<path d="M12 21s-7-4.4-7-9.6A4.1 4.1 0 0 1 12 8.6a4.1 4.1 0 0 1 7 2.8c0 5.2-7 9.6-7 9.6z"/><path d="M8 13h2.2l1.2-2 1.8 4 1.2-2H16"/>',
  aide: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01"/>',
  tel: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v.01M17 21h4v-4M14 18v3"/>',
  partager: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  oncles: '<path d="M12 21V10"/><path d="M12 14c-3.5 0-6-2-7-5.5M12 12c3.5 0 6-2 7-5.5"/><path d="M5 8.5c-1.2-.4-2-1.4-2-2.6 1.3 0 2.3.7 2.7 1.8M19 6.5c1.2-.4 2-1.4 2-2.6-1.3 0-2.3.7-2.7 1.8"/><path d="M8 21h8"/>',
  cadenas: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  benevole: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M3 21h18"/>',
  // Les neuf services
  demarches: '<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  sante: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M12 9v5M9.5 11.5h5"/>',
  emploi: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18M11 12v2h2v-2"/>',
  projet: '<path d="M4 20h16"/><path d="M6 16l4-4 3 3 5-6"/><path d="M14 9h4v4"/>',
  jeunesse: '<path d="M3 6c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1z"/><path d="M12 7v13"/>',
  'famille-s': '<path d="M3 11l9-7 9 7v9H3z"/><path d="M12 17.5s-3-1.8-3-4a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2.2-3 4-3 4z"/>',
  culture: '<path d="M6 4h12l-2.5 7h-7z"/><path d="M8.5 11l1 9h5l1-9M6 4c2 1.2 10 1.2 12 0M9.5 15h5"/>',
  village: '<path d="M2.5 12L12 4l9.5 8"/><path d="M5 10.5V20h14v-9.5M10 20v-5h4v5"/>',
  joola: '<path d="M4 5.5h9a3 3 0 0 1 3 3V15H8l-4 3.5z"/><path d="M16 9.5h2.5A1.5 1.5 0 0 1 20 11v8l-3-2.5h-5.5A1.5 1.5 0 0 1 10 15v-.2"/><path d="M7.5 9.2h5M7.5 12h3"/>',
  moi: '<circle cx="12" cy="8.2" r="3.8"/><path d="M4.5 20c.8-3.8 3.9-6 7.5-6s6.7 2.2 7.5 6"/>',
  paiements: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.6a4.2 4.2 0 1 0 0 6.8M7 10.8h6.5M7 13.4h6.5"/>',
  adhesion: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M7 15h4"/>',
};
const Picto = ({ n, ...r }: { n: string } & React.SVGProps<SVGSVGElement>) =>
  <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: I[n] ?? I.aide }} {...r} />;
const pictoService = (id: string) => (id === 'famille' ? 'famille-s' : id);

/* ---------------------------------------------------------------- Rubriques */
const RUB: { k: string; l: string; court?: string; d: string }[] = [
  { k: 'accueil', l: 'Accueil', d: 'Où j’en suis, ce qui se passe' },
  { k: 'famille', l: 'Mon foyer', court: 'Famille', d: 'Mon foyer, mes racines, mon fromager' },
  { k: 'oncles', l: 'Côté mère', d: 'La famille de ma mère' },
  { k: 'repertoire', l: 'Répertoire', d: 'Les membres de la famille : leur fiche, leur famille, leur écrire' },
  { k: 'suivi', l: 'Suivi de mes proches', court: 'Suivi', d: 'Rapports sur mes parents, présence de mes enfants' },
  { k: 'carte', l: 'Ma carte', court: 'Carte', d: 'Ma carte, prête à présenter' },
  { k: 'paiements', l: 'Mes paiements', court: 'Paiements', d: 'Cotisation, reçus, ce qui reste à régler' },
  { k: 'demandes', l: 'Mes demandes', court: 'Demandes', d: 'Demander de l’aide à la maison' },
  { k: 'projet', l: 'Fonds d’avenir', d: 'Permis, études, logement : se faire aider sur dossier' },
  { k: 'ressources', l: 'Aides et bons plans', d: 'Aides, sorties, formations, organismes utiles' },
  { k: 'accompagne', l: 'Comment ça marche', d: 'Ce qui se passe après une demande' },
  { k: 'agenda', l: 'Agenda', d: 'Événements, inscriptions, billets' },
  { k: 'accompagner', l: 'Accompagner des sorties', d: 'Me positionner sur les sorties qui cherchent des adultes' },
  { k: 'messages', l: 'Messages', d: 'Les salons de la maison' },
  { k: 'joola', l: 'Apprendre le joola', d: 'Mots, dialogues et phrases du diola fogny' },
  { k: 'moi', l: 'Moi', d: 'Mon profil, mes réglages' },
  { k: 'fiche', l: 'Mes informations', d: 'Ce que la maison sait de moi' },
  { k: 'benevole', l: 'Espace bénévole', d: 'Mon rôle, mes disponibilités, mes pôles' },
  { k: 'aide', l: 'Aide', d: 'Questions fréquentes, installer l’application' },
];
/** Les entrées du menu ; chacune regroupe des rubriques (sous-onglets). */
const GROUPES: { k: string; l: string; court: string; d: string; sous: string[] }[] = [
  { k: 'accueil', l: 'Accueil', court: 'Accueil', d: 'Où j’en suis, ce qui se passe', sous: ['accueil'] },
  { k: 'famille', l: 'Ma famille', court: 'Famille', d: 'Mon foyer, mon fromager, côté mère, le suivi de mes proches', sous: ['famille', 'oncles', 'suivi'] },
  { k: 'repertoire', l: 'Répertoire', court: 'Répertoire', d: 'Retrouver un membre : sa fiche, sa famille, lui écrire', sous: ['repertoire'] },
  { k: 'carte', l: 'Ma carte', court: 'Carte', d: 'Ma carte et mes paiements', sous: ['carte', 'paiements'] },
  { k: 'demandes', l: 'Demandes', court: 'Demandes', d: 'Demander de l’aide, fonds d’avenir, bons plans', sous: ['demandes', 'projet', 'ressources', 'accompagne'] },
  { k: 'agenda', l: 'Agenda', court: 'Agenda', d: 'Événements, billets, sorties à accompagner', sous: ['agenda', 'accompagner'] },
  { k: 'messages', l: 'Messages', court: 'Messages', d: 'Les salons de la maison', sous: ['messages'] },
  { k: 'joola', l: 'Apprendre le joola', court: 'Joola', d: 'Mots, dialogues et phrases du diola fogny', sous: ['joola'] },
  { k: 'moi', l: 'Moi', court: 'Moi', d: 'Mon profil, mes réglages, l’aide', sous: ['moi', 'fiche', 'benevole', 'aide'] },
];
const groupeDe = (k: string) => GROUPES.find((g) => g.sous.includes(k)) ?? GROUPES[0];
const BAS = ['accueil', 'famille', 'carte', 'demandes', 'moi'];
const lib = (k: string) => RUB.find((r) => r.k === k)!;
/** mes_acces() : niveau d'accès de la personne connectée (bénévole, pôles, gouvernement). */
type Acces = { role?: string; gouvernement?: boolean; admin?: boolean; benevole?: boolean; intervenant?: boolean; consentement_poles?: boolean;
  poles?: { id: string; nom: string; fonction: string; dirige: boolean }[] };
const FONCTION_POLE: Record<string, string> = { responsable: 'Responsable du pôle', adjoint: 'Adjoint', charge_mission: 'Chargé de mission', jeune_releve: 'Jeune de la relève' };
/** ma_lignee() → « Diémé Kunda · Assempoul Badji » (seulement si la personne l'accepte). */
type Lignee = { kunda?: string; cote_mere?: string | null; afficher_cote_mere?: boolean; village?: string | null; village2?: string | null; village2_type?: string | null };
const initialesDe = (a?: string | null, b?: string | null) => `${(a ?? '').trim().charAt(0)}${(b ?? '').trim().charAt(0)}`.toUpperCase() || '·';
const texteLignee = (l?: Lignee | null) => (l?.cote_mere && l.afficher_cote_mere !== false ? `${l.kunda || 'Diémé Kunda'} · Assempoul ${l.cote_mere}` : null);

/* ================================================================ Page */
export default function Espace() {
  const sb = createClient();
  const router = useRouter();
  const [p, setP] = useState<R | null>(null);
  const [horsLigne, setHorsLigne] = useState(false);
  const [onglet, setOnglet] = useState('accueil');
  const [sens, setSens] = useState<'d' | 'g'>('d');
  const [extra, setExtra] = useState<R>({});
  // Compteur de navigation : revenir sur la rubrique déjà ouverte (avec un autre service, ou depuis la barre du bas) la remonte à neuf
  const [nav, setNav] = useState(0);
  const [bloque, setBloque] = useState(false);
  const [menu, setMenu] = useState(false);
  const [installEvt, setInstallEvt] = useState<any>(null);
  const [lignee, setLignee] = useState<Lignee | null>(null);
  const [acces, setAcces] = useState<Acces | null>(null);
  const chargerLignee = useCallback(async () => {
    const { data, error } = await sb.rpc('ma_lignee');
    if (error || !data) return;
    setLignee(data as Lignee);
    ecrireCarte({ lignee: texteLignee(data as Lignee) }); // gardée sur le téléphone pour /carte hors ligne
  }, [sb]);

  const charger = useCallback(async () => {
    try {
      const { data: s } = await sb.auth.getSession();
      const { data, error } = await sb.from('profils').select('*').eq('id', s.session?.user.id ?? '').maybeSingle();
      if (error && !data) { if (!navigator.onLine) setHorsLigne(true); else setBloque(true); return; }
      if (!data) { if (!s.session) { router.replace('/connexion'); return; } setBloque(true); return; }
      if (!data.charte_signee_le || !data.fiche_complete) { router.replace('/bienvenue'); return; }
      setP(data);
      ecrireCarte(carteDepuisProfil(data));
      chargerLignee();
      sb.rpc('mes_acces').then(({ data: a, error: e }) => { if (!e && a) setAcces(a as Acces); });
      // Billets à venir gardés sur le téléphone pour /carte hors ligne
      const { data: ins } = await sb.from('inscriptions').select('code, evenements(slug,titre,debut,lieu,statut)').eq('profil_id', data.id).is('annulee_le', null);
      const limite = Date.now() - 12 * 3600e3;
      const billets: BilletCache[] = (ins ?? []).map((i: any) => ({ code: i.code, ...(Array.isArray(i.evenements) ? i.evenements[0] : i.evenements) }))
        .filter((b: any) => b.slug && b.statut !== 'annule' && new Date(b.debut).getTime() >= limite).sort((a: any, b: any) => +new Date(a.debut) - +new Date(b.debut)).slice(0, 3);
      ecrireCarte({ billets });
    } catch { setHorsLigne(true); }
  }, [sb, router, chargerLignee]);

  useEffect(() => { charger(); enregistrerSW(); }, [charger]);
  useEffect(() => {
    // #rubrique, ou #demandes/<id> (lien d'une notification) : la demande s'ouvre directement
    const lireHash = (): R | null => {
      const [h, ...reste] = decodeURIComponent(location.hash.slice(1) || 'accueil').split('/');
      if (!RUB.some((r) => r.k === h)) return null;
      setOnglet(h);
      if (h === 'messages' && reste.join('/')) return { canal: reste.join('/') }; // « Écrire » depuis le back-office
      return h === 'demandes' && reste.join('/') ? { voir: reste.join('/') } : {};
    };
    const depart = lireHash();
    if (depart?.voir || depart?.canal) setExtra(depart);
    // Changement d'ancre ensuite (lien #demandes, bouton retour, notification) : rubrique remontée à neuf, sans reliquat d'un autre service
    const surHash = () => { const x = lireHash(); if (x) { setExtra(x); setNav((n) => n + 1); } };
    // Lien d'invitation d'une activité : /espace?activite=<slug> ouvre l'Agenda sur cette activité
    if (new URLSearchParams(location.search).get('activite')) setOnglet('agenda');
    // Lien « Faire une demande » du site public : /espace?service=xxx#demandes ouvre le formulaire sur le bon service
    const service = new URLSearchParams(location.search).get('service');
    const motif = new URLSearchParams(location.search).get('motif') ?? undefined;
    if (service && SERVICES.some((s: R) => s.id === service)) {
      setOnglet('demandes'); setExtra({ service, motif });
      history.replaceState(null, '', '/espace#demandes');
    }
    // Lien d'un e-mail de notification : /espace?demande=<id> ouvre cette demande
    const demande = new URLSearchParams(location.search).get('demande');
    if (demande) {
      setOnglet('demandes'); setExtra({ voir: demande });
      history.replaceState(null, '', `/espace#demandes/${encodeURIComponent(demande)}`);
    }
    addEventListener('hashchange', surHash);
    // « Écrire » depuis le répertoire : ouvrir Messages directement sur la conversation créée
    const versMessages = (e: Event) => { setExtra({ canal: (e as CustomEvent).detail?.canal ?? null }); setOnglet('messages'); setNav((n) => n + 1); if (location.hash !== '#messages') history.pushState(null, '', '#messages'); window.scrollTo({ top: 0 }); };
    addEventListener('dk:conversation', versMessages);
    const garder = (e: Event) => { e.preventDefault(); setInstallEvt(e); };
    addEventListener('beforeinstallprompt', garder);
    return () => { removeEventListener('dk:conversation', versMessages); removeEventListener('hashchange', surHash); removeEventListener('beforeinstallprompt', garder); };
  }, []);

  const aller: Aller = useCallback((k, x = {}) => {
    setOnglet((avant) => {
      const i = RUB.findIndex((r) => r.k === k), j = RUB.findIndex((r) => r.k === avant);
      setSens(i < j ? 'g' : 'd');
      return k;
    });
    setExtra(x); setNav((n) => n + 1); setMenu(false);
    if (location.hash !== `#${k}`) history.pushState(null, '', `#${k}`);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const sortir = async () => { effacerCarte(); await sb.auth.signOut(); router.replace('/'); };

  if (!p) return (
    <>
      <EnTete />
      <main className="w app-corps">
        {horsLigne ? (
          <div className="es-vide" style={{ maxWidth: 620 }}>
            <h2 style={{ fontSize: 32 }}>Pas de réseau pour le moment</h2>
            <p>Votre espace a besoin d’internet. Votre carte, elle, reste disponible sur ce téléphone.</p>
            <a className="btn xl" href="/carte">Présenter ma carte</a>
          </div>
        ) : bloque ? (
          <div className="es-vide" style={{ maxWidth: 620 }}>
            <h2 style={{ fontSize: 32 }}>Votre espace ne s’ouvre pas</h2>
            <p>Un souci de connexion nous empêche de charger votre fiche. Réessayez dans un instant. Si cela continue, écrivez à contactdiemekunda@gmail.com.</p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => location.reload()}>Réessayer</button>
              <button className="btn o" onClick={async () => { await sb.auth.signOut(); location.href = '/connexion'; }}>Me reconnecter</button>
            </div>
          </div>
        ) : <p className="muted" aria-live="polite">Ouverture de votre espace…</p>}
      </main>
    </>
  );

  const valide = carteValable(p);
  const gouv = p.role === 'gouvernement' || p.role === 'admin';
  const aDesPoles = !!acces?.poles?.length;
  const benevole = !!(acces?.benevole ?? p.benevole) || aDesPoles;
  const backOffice = gouv || benevole;
  const rubs = RUB.filter((r) => (r.k !== 'benevole' || benevole) && (!['accompagner', 'projet'].includes(r.k) || !estMineurDate(p.date_naissance)));
  const visibles = new Set(rubs.map((r) => r.k));
  const groupe = groupeDe(onglet);
  const sousVisibles = groupe.sous.filter((k) => visibles.has(k));

  return (
    <>
      <EnTete prenom={p.prenom} gouvernement={backOffice} ici="espace" onMenu={() => setMenu(true)} notifications />
      <main className="w app-corps">
        <div className="es">
          <nav className="es-cote" aria-label="Mon espace">
            {GROUPES.map((g) => (
              <button key={g.k} aria-current={groupe.k === g.k ? 'page' : undefined} onClick={() => aller(g.k)}>
                <Picto n={g.k} />{g.l}</button>))}
            <a className="btn es-cote-carte" href="/carte" style={{ marginTop: 10 }}><Picto n="qr" style={{ width: 24, height: 24, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />Présenter ma carte</a>
            <hr />
            <a className="es-urgence compact es-urg" href={URGENCE_TEL} style={{ textDecoration: 'none', color: 'inherit' }}>
              <span><b>Décès, hospitalisation</b>{URGENCE}</span></a>
            <hr />
            <a className="es-cote-lien" href="/"><Picto n="accueil" />Voir le site de la maison</a>
          </nav>

          <div key={`${onglet}:${nav}`} className="es-vue" data-sens={sens}>
            {groupe.k !== 'moi' && sousVisibles.length > 1 && (
              <nav className="es-sous" aria-label={groupe.l}>
                {sousVisibles.map((k) => <button key={k} type="button" aria-current={onglet === k ? 'page' : undefined} onClick={() => aller(k)}>{lib(k).l}</button>)}
              </nav>)}
            {groupe.k === 'moi' && onglet !== 'moi' && <button type="button" className="lien es-retour" onClick={() => aller('moi')}>← Moi</button>}
            {onglet === 'joola' && <ApprendreJoola membre={p.id} />}
            {onglet === 'moi' && <Moi p={p} lignee={lignee} aller={aller} benevole={benevole} installEvt={installEvt} sortir={sortir} recharger={async () => { await charger(); }} />}
            {onglet === 'accueil' && <Accueil p={p} aller={aller} installEvt={installEvt} />}
            {onglet === 'famille' && <OngletFamille p={p} ouvrir={extra.ouvrir} aller={aller} />}
            {onglet === 'oncles' && <OngletOncles valide={valide} aller={aller} />}
            {onglet === 'carte' && <MaCarte p={p} aller={aller} lignee={texteLignee(lignee)} />}
            {onglet === 'paiements' && <MesPaiements p={p} aller={aller} />}
            {onglet === 'agenda' && <Agenda p={p} aller={aller} />}
            {onglet === 'demandes' && <Demandes p={p} valide={valide} aller={aller} extra={extra} />}
            {onglet === 'suivi' && <SuiviProches aller={aller} />}
            {onglet === 'ressources' && <MesRessources />}
            {onglet === 'projet' && <MonProjet />}
            {onglet === 'accompagner' && <Accompagner />}
            {onglet === 'messages' && <Messages p={p} valide={valide} aller={aller} canalInitial={extra.canal} />}
            {onglet === 'repertoire' && <OngletRepertoire valide={valide} aller={aller} personne={extra.personne} />}
            {onglet === 'fiche' && <Fiche p={p} lignee={lignee} recharger={async () => { await charger(); }} completer={!!extra.completer} partage={!!extra.partage} />}
            {onglet === 'benevole' && (benevole ? <EspaceBenevole p={p} acces={acces} recharger={async () => { await charger(); }} /> : <p className="muted">Cette rubrique est réservée aux bénévoles et aux membres des pôles.</p>)}
            {onglet === 'accompagne' && <Accompagne aller={aller} valide={valide} />}
            {onglet === 'aide' && <Aide aller={aller} installEvt={installEvt} />}
          </div>
        </div>
      </main>

      <nav className="es-bas" aria-label="Navigation principale">
        {BAS.map((k) => k === 'carte' ? (
          <button key={k} className="es-bas-carte" aria-current={groupe.k === k ? 'page' : undefined} onClick={() => aller(k)}>
            <i><Picto n="carte" /></i><span>Ma carte</span></button>
        ) : k === 'moi' ? (
          <button key={k} className="es-bas-moi" aria-current={groupe.k === k ? 'page' : undefined} onClick={() => aller(k)}>
            <i aria-hidden="true">{initialesDe(p.prenom, p.nom)}</i>Moi</button>
        ) : (
          <button key={k} aria-current={groupe.k === k ? 'page' : undefined} onClick={() => aller(k)}>
            <Picto n={k} />{GROUPES.find((g) => g.k === k)?.court ?? lib(k).l}</button>))}
      </nav>

      {menu && <Feuille onglet={groupe.k} aller={aller} fermer={() => setMenu(false)} gouv={gouv} backOffice={backOffice} sortir={sortir} />}
    </>
  );
}

/** Une ligne de réglage, comme dans les paramètres d'un téléphone. */
function Ligne({ n, t, d, f, href }: { n: string; t: string; d?: string; f?: () => void; href?: string }) {
  const corps = <><Picto n={n} /><span><b>{t}</b>{d && <small>{d}</small>}</span><i aria-hidden="true">›</i></>;
  return <li>{href ? <a href={href}>{corps}</a> : <button type="button" onClick={f}>{corps}</button>}</li>;
}
function Inter({ choix, basculer, champ, t, d, off }: { choix: R; basculer: (c: string) => void; champ: string; t: string; d?: string; off?: boolean }) {
  return (
    <li><label className="moi-inter">
      <span><b>{t}</b>{d && <small>{d}</small>}</span>
      <input type="checkbox" role="switch" checked={!!choix[champ]} disabled={off} onChange={() => basculer(champ)} />
    </label></li>);
}

/* ================================================================ Moi : mon profil et mes réglages (comme dans une appli de banque) */
function Moi({ p, lignee, aller, benevole, installEvt, sortir, recharger }: { p: R; lignee: Lignee | null; aller: Aller; benevole: boolean; installEvt: any; sortir: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const valide = carteValable(p);
  const [taille, setTaille] = useState<'normal' | 'grand'>('normal');
  useEffect(() => { setTaille(document.documentElement.dataset.texte === 'grand' ? 'grand' : 'normal'); }, []);
  const choisirTaille = (t: 'normal' | 'grand') => {
    setTaille(t);
    if (t === 'grand') document.documentElement.dataset.texte = 'grand'; else delete document.documentElement.dataset.texte;
    try { localStorage.setItem('dk-texte', t); } catch { /* rien */ }
  };
  // Ce que les autres voient : des interrupteurs, enregistrés tout de suite
  const [choix, setChoix] = useState<R>({});
  useEffect(() => { setChoix({ visible_annuaire: !!p.visible_annuaire, telephone_visible: !!p.telephone_visible, afficher_cote_mere: p.afficher_cote_mere !== false,
    consentement_poles_le: !!p.consentement_poles_le, consentement_image: !!p.consentement_image, consentement_nouvelles: !!p.consentement_nouvelles }); }, [p]);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const basculer = async (champ: string) => {
    const v = !choix[champ]; setChoix((c: R) => ({ ...c, [champ]: v })); setErr(''); setOk('');
    const valeur = champ === 'consentement_poles_le' ? (v ? new Date().toISOString() : null) : v;
    const { error } = await sb.from('profils').update({ [champ]: valeur }).eq('id', p.id);
    if (error) { setChoix((c: R) => ({ ...c, [champ]: !v })); setErr(messageErreur(error)); return; }
    setOk('C’est enregistré.'); await recharger();
  };
  const [donnees, setDonnees] = useState(false);
  // Ma photo : portée par ma fiche de personne (celle du fromager)
  const [moiP, setMoiP] = useState<{ id: string; photo?: string | null } | null>(null);
  const [photoOuverte, setPhotoOuverte] = useState(false);
  const chargerMoi = useCallback(() => { sb.rpc('ma_fiche_famille').then(({ data }) => { const m = (data as FicheFamille | null)?.moi; if (m) setMoiP({ id: m.id, photo: m.photo }); }); }, [sb]);
  useEffect(() => { chargerMoi(); }, [chargerMoi]);
  const telecharger = async () => {
    setDonnees(true);
    const [a, b, c] = await Promise.all([sb.from('profils').select('*').eq('id', p.id).maybeSingle(), sb.rpc('ma_fiche_famille'),
      sb.from('paiements').select('numero_recu,objet,montant,moyen,sens,created_at').eq('profil_id', p.id)]);
    const { charte_signature, carte_jeton, ...profil } = (a.data ?? {}) as R;
    const blob = new Blob([JSON.stringify({ exporte_le: new Date().toISOString(), profil, famille: b.data, paiements: c.data }, null, 2)], { type: 'application/json' });
    const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'mes-donnees-dieme-kunda.json'; l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 2000); setDonnees(false);
  };
  const lig = texteLignee(lignee) ?? (lignee?.kunda || 'Diémé Kunda');
  return (
    <div className="es-pile moi">
      <section className="moi-tete" aria-label="Mon profil">
        <button type="button" className="moi-avatar-b" disabled={!PHOTOS_ACTIVES} onClick={() => setPhotoOuverte(!photoOuverte)} aria-expanded={photoOuverte} aria-label={moiP?.photo ? 'Changer ma photo' : 'Ajouter ma photo'}>
          <Avatar className="moi-avatar" photo={moiP?.photo} initiales={initialesDe(p.prenom, p.nom)} />
          {PHOTOS_ACTIVES && <i aria-hidden="true">✎</i>}
        </button>
        <div>
          <h2>{p.prenom} {(p.nom ?? '').toUpperCase()}</h2>
          <p>N° {p.numero_membre} · {lig}</p>
          <span className={`pastille ${valide ? 'ok' : 'att'}`}>{valide && p.carte_valide_jusquau ? `Carte active jusqu’au ${fmtDate(p.carte_valide_jusquau, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Carte à activer'}</span>
        </div>
      </section>

      {PHOTOS_ACTIVES && (photoOuverte || (moiP && !moiP.photo)) && moiP && (
        <div className="panneau moi-photo">
          {!moiP.photo && <p style={{ margin: 0 }}>Ajoutez votre photo : la famille vous reconnaîtra dans le fromager et le répertoire. Seuls les membres la voient, jamais le site public.</p>}
          <ChoixPhoto personneId={moiP.id} actuelle={moiP.photo} onFini={() => { chargerMoi(); setPhotoOuverte(false); }} />
        </div>)}

      <CompleterFiche p={p} aller={aller} />

      <section aria-labelledby="moi-compte"><p className="es-lab" id="moi-compte">Mon compte</p>
        <ul className="moi-liste">
          <Ligne n="fiche" t="Mes informations" d="Coordonnées, situation, villages, ce que j’apporte" f={() => aller('fiche')} />
          <Ligne n="famille" t="Ma famille et mon fromager" f={() => aller('famille')} />
          <Ligne n="carte" t="Ma carte" d={valide ? 'Prête à présenter' : 'À activer'} f={() => aller('carte')} />
          <Ligne n="paiements" t="Mes paiements et mes reçus" f={() => aller('paiements')} />
        </ul>
      </section>

      <section aria-labelledby="moi-voient"><p className="es-lab" id="moi-voient">Ce que les autres voient</p>
        <ul className="moi-liste">
          <Inter choix={choix} basculer={basculer} champ="visible_annuaire" t="Apparaître dans le répertoire" d="Les porteurs de la carte peuvent vous retrouver" />
          <Inter choix={choix} basculer={basculer} champ="telephone_visible" t="Montrer mon téléphone" d={p.telephone ? 'Dans le répertoire, aux porteurs de la carte' : 'Ajoutez d’abord votre téléphone dans « Mes informations »'} off={!p.telephone} />
          {lignee?.cote_mere && <Inter choix={choix} basculer={basculer} champ="afficher_cote_mere" t={`Afficher mon côté mère (Assempoul ${lignee.cote_mere})`} d="Sur ma carte et dans le répertoire" />}
          <Inter choix={choix} basculer={basculer} champ="consentement_poles_le" t="Partager ma fiche avec les pôles" d="Pour que la maison aide mieux votre famille ; les noms ne sont vus que du responsable et de l’adjoint" />
          <Inter choix={choix} basculer={basculer} champ="consentement_image" t="Photos et vidéos de la maison" d="J’accepte d’apparaître sur les photos des événements" />
          <Inter choix={choix} basculer={basculer} champ="consentement_nouvelles" t="Nouvelles par e-mail" />
        </ul>
        {ok && <p className="succes" role="status">{ok}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
      </section>

      <section aria-labelledby="moi-reglages"><p className="es-lab" id="moi-reglages">Réglages</p>
        <ul className="moi-liste">
          <li><div className="moi-taille"><span><b>Taille du texte</b><small>« Grand » écrit tout plus gros, sur ce téléphone</small></span>
            <div className="puces" role="group" aria-label="Taille du texte">
              <button type="button" className="puce-choix" aria-pressed={taille === 'normal'} onClick={() => choisirTaille('normal')}>Normal</button>
              <button type="button" className="puce-choix" aria-pressed={taille === 'grand'} onClick={() => choisirTaille('grand')} style={{ fontSize: 21 }}>Grand</button>
            </div></div></li>
          <Ligne n="cadenas" t={p.mot_de_passe_le ? 'Changer mon mot de passe' : 'Créer mon mot de passe'} href="/mot-de-passe" />
          <li><button type="button" onClick={telecharger} disabled={donnees}><Picto n="fiche" /><span><b>Télécharger mes données</b><small>Tout ce que la maison garde sur vous, dans un fichier</small></span><i aria-hidden="true">›</i></button></li>
        </ul>
        <div className="moi-blocs"><Notifications toujours /><Installer evt={installEvt} toujours /></div>
      </section>

      {benevole && (
        <section aria-labelledby="moi-engage"><p className="es-lab" id="moi-engage">Mon engagement</p>
          <ul className="moi-liste"><Ligne n="benevole" t="Espace bénévole" d="Mon rôle, mes disponibilités, mes pôles" f={() => aller('benevole')} /></ul>
        </section>)}

      <section aria-labelledby="moi-aide"><p className="es-lab" id="moi-aide">Aide</p>
        <ul className="moi-liste">
          <Ligne n="aide" t="Questions fréquentes" f={() => aller('aide')} />
          <Ligne n="accompagne" t="Comment la maison accompagne" f={() => aller('accompagne')} />
          <li><a href={URGENCE_TEL} className="moi-urgence"><Picto n="aide" /><span><b>Décès, hospitalisation</b><small>Appeler la maison : {URGENCE}</small></span><i aria-hidden="true">›</i></a></li>
        </ul>
        <p className="muted small" style={{ margin: '12px 0 0' }}>Pour faire effacer votre compte, écrivez à contactdiemekunda@gmail.com.</p>
      </section>

      <button type="button" className="btn o plein moi-sortir" onClick={sortir}>Se déconnecter</button>
    </div>
  );
}

/* ---------------------------------------------------------------- Feuille « Toutes les rubriques » */
function Feuille({ onglet, aller, fermer, gouv, backOffice, sortir }: { onglet: string; aller: Aller; fermer: () => void; gouv: boolean; backOffice: boolean; sortir: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    const avant = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = avant; };
  }, [fermer]);
  return (
    <>
      <div className="es-voile" onClick={fermer} />
      <div className="es-feuille" role="dialog" aria-modal="true" aria-label="Toutes les rubriques" ref={ref}>
        <div className="poignee" />
        <div className="es-feuille-tete"><h2>Mon espace</h2><button className="es-fermer" onClick={fermer} aria-label="Fermer">×</button></div>
        <ul>
          <li><a href="/carte"><Picto n="qr" /><span>Présenter ma carte<small>En plein écran, même sans réseau</small></span></a></li>
          {GROUPES.map((g) => (
            <li key={g.k}><button aria-current={onglet === g.k ? 'page' : undefined} onClick={() => aller(g.k)}>
              <Picto n={g.k} /><span>{g.l}<small>{g.d}</small></span></button></li>))}
          <li><a href="/"><Picto n="accueil" /><span>Le site de la maison<small>Ce que voient les visiteurs : les pôles, le forum, l’agenda</small></span></a></li>
          {backOffice && <li><a href="/admin"><Picto n="fiche" /><span>Espace équipe<small>{gouv ? 'Espace du gouvernement' : 'Mon pôle, l’accueil des événements'}</small></span></a></li>}
        </ul>
        <a className="es-urgence compact" href={URGENCE_TEL} style={{ textDecoration: 'none', color: 'inherit', display: 'block', marginBottom: 16 }}>
          <b>En cas de décès ou d’hospitalisation</b>Appelez le {URGENCE}</a>
        <button className="btn o plein" onClick={sortir}>Se déconnecter</button>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- Blocs communs */
const TEXTE_CARTE_ATTENTE = 'Votre carte est en attente : les demandes s’ouvrent dès qu’elle est activée (30 € par an, réglés au forum ou auprès du bureau). Vous pouvez déjà découvrir chaque service.';

/** Bandeau visible AVANT le clic, partout où l'on montre les services à quelqu'un sans carte active. */
function BandeauCarte({ aller, texte = TEXTE_CARTE_ATTENTE }: { aller: Aller; texte?: string }) {
  return (
    <div className="es-bandeau-carte" role="note">
      <Picto n="cadenas" />
      <p>{texte}</p>
      <button type="button" className="btn sm o" onClick={() => aller('paiements')}>Activer ma carte</button>
    </div>
  );
}

/** Comment payer la carte : même texte partout. */
function CommentPayer() {
  return (
    <div className="es-payer">
      <p><b>Au forum du {FORUM_DATE.court}</b> : payez 30 € en espèces à l’accueil. Un reçu numéroté vous est remis et votre carte s’active tout de suite.</p>
      <p><b>Toute l’année</b> : réglez auprès du bureau (la trésorerie de la maison), qui vous remet un reçu et active votre carte.</p>
      <p className="muted">Le paiement en ligne ouvre bientôt.</p>
    </div>
  );
}

/** Feuille qui explique un service à quelqu'un sans carte active : jamais un toucher qui ne fait rien. */
function FeuilleService({ s, aller, fermer }: { s: R; aller: Aller; fermer: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [payer, setPayer] = useState(false);
  const fermerRef = useRef(fermer); fermerRef.current = fermer;
  useEffect(() => {
    const fermer = () => fermerRef.current();
    const avantFocus = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('.es-fermer')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    const avant = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = avant; avantFocus?.focus?.({ preventScroll: true }); };
  }, []);
  const exemples = (MOTIFS[s.id] ?? []).filter((m) => m !== 'Autre chose');
  const pole = POLES.find((x) => x.id === s.pole_id)?.nom;
  // Rendue dans <body> : la vue animée (transform) ne doit pas la piéger sous la barre du bas
  return createPortal(
    <>
      <div className="es-voile" onClick={fermer} />
      <div className="es-feuille es-feuille-service" role="dialog" aria-modal="true" aria-labelledby="fs-titre" ref={ref}>
        <div className="poignee" />
        <div className="es-feuille-tete">
          <span className="es-fs-picto"><Picto n={pictoService(s.id)} /></span>
          <button type="button" className="es-fermer" onClick={fermer} aria-label="Fermer">×</button>
        </div>
        <h2 id="fs-titre">{s.nom}</h2>
        {pole && <p className="es-lab" style={{ margin: 0 }}>Pôle {pole}</p>}
        <p style={{ margin: 0 }}>{s.description}.</p>
        {exemples.length > 0 && (<>
          <p className="es-fs-sous">Par exemple</p>
          <p style={{ margin: 0 }}>{exemples.join(' · ')}</p>
        </>)}
        <p style={{ margin: 0 }}>Vous expliquez votre besoin en quelques mots ; une personne du pôle vous recontacte et vous accompagne. {(s.confidentiel || s.id === 'sante') ? 'Cette demande reste confidentielle.' : ''}</p>
        <div className="es-fs-carte">
          <span className="pastille att">Carte requise</span>
          <p style={{ margin: 0 }}>Ce service s’ouvre dès que votre carte est activée : 30 € par an.</p>
        </div>
        <div className="es-actions">
          <button type="button" className="btn" onClick={() => { fermer(); aller('paiements'); }}>Activer ma carte</button>
          <button type="button" className="btn o" aria-expanded={payer} onClick={() => setPayer((v) => !v)}>Comment payer ?</button>
        </div>
        {payer && <CommentPayer />}
        <a className="es-urgence compact" href={URGENCE_TEL} style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
          <b>En cas de décès ou d’hospitalisation</b>Appelez le {URGENCE}, de jour comme de nuit</a>
      </div>
    </>,
    document.body,
  );
}

function Urgence({ compact }: { compact?: boolean }) {
  return (
    <div className={`es-urgence${compact ? ' compact' : ''}`} role="note">
      <div><b>En cas de décès ou d’hospitalisation</b>
        <p>N’attendez pas : appelez directement la cellule de la maison, de jour comme de nuit.</p></div>
      <a className="btn xl" href={URGENCE_TEL}><Picto n="tel" style={{ width: 24, height: 24, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />{URGENCE}</a>
    </div>
  );
}

const ETAPES_ACCOMP: [string, string][] = [
  ['Vous nous dites ce qui se passe.', 'Depuis votre espace, vous touchez le sujet qui vous concerne parmi nos neuf services. Quelques questions suffisent. Vous ne savez pas écrire votre demande ? Appelez-nous, ou demandez à un proche ou à un intervenant de la faire avec vous.'],
  ['Une personne de la maison vous recontacte.', 'Votre demande arrive au pôle concerné. Un référent la prend en charge et vous recontacte comme vous l’avez choisi : appel, message ou e-mail. Vous voyez l’avancement dans votre espace.'],
  ['Nous cherchons la solution avec vous.', 'Nous vous expliquons vos droits, nous vous aidons à remplir un dossier, nous vous orientons vers le bon organisme ou nous vous mettons en relation avec un professionnel de confiance, comme l’avocate de l’organisation. Nous ne faisons pas à votre place ce que seuls les professionnels peuvent faire.'],
  ['Nous faisons le point ensemble.', 'Quand la demande est terminée, nous vous demandons si cette aide vous a servi. Votre réponse nous aide à mieux accompagner la famille suivante.'],
];
const ETAPES_COURTES = ['Vous nous dites ce qui se passe.', 'Une personne de la maison vous recontacte.', 'Nous cherchons la solution avec vous.', 'Nous faisons le point ensemble.'];

/** Activer les notifications sur ce téléphone (nouvelles activités, sorties, réponses de la maison). */
function Notifications({ toujours }: { toujours?: boolean }) {
  const sb = useMemo(() => createClient(), []);
  const [etat, setEtat] = useState<EtatNotif | null>(null);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => { etatNotifications().then(setEtat); }, []);
  if (!etat || etat === 'indisponible') return null;
  if (etat === 'actives') return toujours ? <div className="es-installer"><b>Notifications activées</b><p style={{ margin: 0 }}>Ce téléphone reçoit les notifications de la maison : une réponse à votre demande, une activité qui vous concerne ou qui change. Elles restent aussi dans la cloche, en haut de l’écran.</p></div> : null;
  if (etat === 'installer_iphone') return <div className="es-installer"><b>Être prévenu sur votre iPhone</b><p style={{ margin: 0 }}>Sur iPhone, les notifications marchent une fois Diémé Kunda ajouté à l’écran d’accueil (voir juste à côté). Ouvrez ensuite l’application depuis son icône et revenez ici.</p></div>;
  if (etat === 'refusees') return toujours ? <div className="es-installer"><b>Notifications bloquées</b><p style={{ margin: 0 }}>Vous les avez refusées sur ce téléphone. Pour les recevoir, autorisez-les dans les réglages du téléphone (Notifications, Diémé Kunda).</p></div> : null;
  const activer = async () => {
    setEnvoi(true); setErr('');
    try { await activerNotifications(sb); setEtat('actives'); } catch (e: any) { setErr(e?.message || 'Activation impossible pour l’instant.'); etatNotifications().then(setEtat); }
    setEnvoi(false);
  };
  return (
    <div className="es-installer">
      <b>Être prévenu sur mon téléphone</b>
      <p style={{ margin: 0 }}>Une réponse de la maison, une demande qui avance, une activité annulée : une notification arrive sur ce téléphone, en général en quelques minutes. Sans cela, tout reste visible dans la cloche, en haut de l’écran.</p>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={activer}>{envoi ? 'Activation…' : 'Activer les notifications'}</button>
    </div>
  );
}

function Installer({ evt, toujours }: { evt: any; toujours?: boolean }) {
  const [etat, setEtat] = useState<{ installe: boolean; ios: boolean; autreNav: boolean; masque: boolean } | null>(null);
  const [fait, setFait] = useState(false);
  useEffect(() => {
    const installe = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // Sur iPhone, Chrome, Firefox ou Edge passent aussi par « Partager » (iOS 16.4 et plus), mais le bouton est en haut
    const autreNav = ios && /crios|fxios|edgios/i.test(navigator.userAgent);
    let masque = false; try { masque = localStorage.getItem('dk-install-masque') === '1'; } catch { /* rien */ }
    setEtat({ installe, ios, autreNav, masque });
  }, []);
  if (!etat) return null;
  if (etat.installe || fait) return toujours ? <div className="es-installer"><b>L’application est installée</b><p style={{ margin: 0 }}>Retrouvez Diémé Kunda sur l’écran d’accueil de votre téléphone. Un appui long sur l’icône ouvre directement « Ma carte ».</p></div> : null;
  if (etat.masque && !toujours) return null;
  const masquer = () => { try { localStorage.setItem('dk-install-masque', '1'); } catch { /* rien */ } setEtat({ ...etat, masque: true }); };
  const installer = async () => { try { evt.prompt(); const r = await evt.userChoice; if (r?.outcome === 'accepted') setFait(true); } catch { /* rien */ } };
  return (
    <div className="es-installer">
      <b>Ajouter Diémé Kunda à l’écran d’accueil</b>
      <p style={{ margin: 0 }}>Votre carte et votre espace en un geste, comme une application. La carte s’ouvre même sans réseau.</p>
      {evt ? <button className="btn" style={{ justifySelf: 'start' }} onClick={installer}>Installer l’application</button>
        : etat.ios ? (
          <ol>
            {etat.autreNav
              ? <li>Touchez le bouton <b>Partager</b> <Picto n="partager" /> en haut, à côté de l’adresse du site.</li>
              : <li>Dans Safari, touchez le bouton <b>Partager</b> <Picto n="partager" /> en bas de l’écran. Sur les iPhone récents, il est dans le menu <b>« ··· »</b>.</li>}
            <li>Faites défiler et touchez <b>« Sur l’écran d’accueil »</b> (ou « Ajouter à l’écran d’accueil »).</li>
            <li>Touchez <b>« Ajouter »</b> en haut à droite. L’icône Diémé Kunda apparaît sur votre écran.</li>
          </ol>
        ) : <p style={{ margin: 0 }}>Ouvrez le menu de votre navigateur (les trois points), puis choisissez <b>« Installer l’application »</b> ou <b>« Ajouter à l’écran d’accueil »</b>.</p>}
      {!toujours && <button className="lien" style={{ justifySelf: 'start' }} onClick={masquer}>Plus tard</button>}
    </div>
  );
}

/* ================================================================ Accueil */
/** Activités publiées qui concernent ce membre : l'âge d'un enfant du foyer, ou un besoin d'accompagnateurs. */
function PourVous({ aller }: { aller: Aller }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[]>([]);
  useEffect(() => {
    sb.rpc('mes_sollicitations').then(({ data }) => {
      const x = (data ?? []) as R[]; setL(x);
      if (x.some((s) => s.nouvelle)) setTimeout(() => sb.rpc('marquer_sollicitations_vues'), 1500);
    });
  }, [sb]);
  if (!l.length) return null;
  const age = (s: R) => s.age_min != null && s.age_max != null ? `${s.age_min} à ${s.age_max} ans` : s.age_min != null ? `dès ${s.age_min} ans` : s.age_max != null ? `jusqu’à ${s.age_max} ans` : '';
  return (
    <section className="es-pourvous" aria-labelledby="t-pourvous">
      <p className="es-lab" id="t-pourvous">Pensé pour vous</p>
      <ul>{l.map((s) => (
        <li key={s.id} className={s.nouvelle ? 'nouv' : ''}>
          <div>
            {s.nouvelle && <span className="pastille att">Nouveau</span>}
            <b>{s.titre}</b>
            <span>{fmtDate(s.debut, { weekday: 'long', day: 'numeric', month: 'long' })}, {fmtHeure(s.debut)}{s.lieu ? ` · ${s.lieu}` : ''}</span>
            <span className="pv-pour">{s.raison === 'accompagner'
              ? 'La maison cherche des accompagnateurs pour cette sortie.'
              : `Pour ${(s.pour ?? []).join(', ').replace(/, ([^,]*)$/, ' et $1')}${age(s) ? ` (${age(s)})` : ''}.`}</span>
          </div>
          {s.raison === 'accompagner'
            ? <button className="btn sm" onClick={() => aller('accompagner')}>Je peux accompagner</button>
            : <a className="btn sm" href={`/activites/${encodeURIComponent(s.slug)}`}>Voir et inscrire</a>}
        </li>))}</ul>
    </section>
  );
}

function Accueil({ p, aller, installEvt }: { p: R; aller: Aller; installEvt: any }) {
  const sb = createClient();
  const [prochain, setProchain] = useState<R | null | undefined>(undefined);
  const [inscrit, setInscrit] = useState<Set<string>>(new Set());
  const [enCours, setEnCours] = useState<R[]>([]);
  const [decouvrir, setDecouvrir] = useState<R | null>(null);
  useEffect(() => {
    sb.from('evenements').select('id,slug,titre,debut,fin,lieu,inscriptions_ouvertes').eq('statut', 'publie').gte('debut', new Date(Date.now() - 6 * 3600e3).toISOString()).order('debut').limit(1)
      .then(({ data }) => setProchain((data ?? [])[0] ?? null));
    sb.from('inscriptions').select('evenement_id').eq('profil_id', p.id).is('annulee_le', null).then(({ data }) => setInscrit(new Set((data ?? []).map((i: R) => i.evenement_id))));
    lireMesDemandes(sb, p.id, 'id,objet,statut,service_id,updated_at', ['nouvelle', 'prise_en_charge', 'en_cours'])
      .then((l) => setEnCours(l.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))));
  }, [sb, p.id]);
  const [nouveauxRapports, setNouveauxRapports] = useState<R[]>([]);
  useEffect(() => { sb.rpc('mes_proches_suivis').then(({ data }) => setNouveauxRapports(((data as R[]) ?? []).filter((x) => x.nouveaux > 0))); }, [sb]);
  const [aAccompagner, setAAccompagner] = useState<{ n: number; profil: boolean }>({ n: 0, profil: true });
  useEffect(() => {
    Promise.all([sb.rpc('mon_profil_accompagnateur'), sb.rpc('sorties_a_accompagner')]).then(([a, b]) =>
      setAAccompagner({ profil: !!a.data, n: ((b.data as R[]) ?? []).filter((s) => !s.mon_statut && s.requis > s.retenus).length }));
  }, [sb]);
  const [recos, setRecos] = useState(0);
  useEffect(() => { sb.from('recommandations').select('id', { count: 'exact', head: true }).eq('destinataire', p.id).is('vu_le', null).then(({ count }) => setRecos(count ?? 0)); }, [sb, p.id]);
  const [rappel, setRappel] = useState<R | null>(null);
  useEffect(() => { sb.rpc('mon_rappel_carte').then(({ data }) => setRappel((data as R) ?? null)); }, [sb]);

  const valide = carteValable(p);
  const cotisant = ['cotisant', 'senior'].includes(p.formule);
  const cotisationAJour = cotisant && p.cotisation_a_jour_jusquau && p.cotisation_a_jour_jusquau >= auj();
  const estInscrit = prochain && inscrit.has(prochain.id);

  const actions: { t: string; d: string; b: string; f: () => void }[] = [];
  if (!p.mot_de_passe_le) actions.push({ t: 'Créer mon mot de passe', d: 'Pour entrer depuis n’importe quel téléphone ou ordinateur sans attendre de code. Vous restez connecté sur cet appareil.', b: 'Créer', f: () => { location.href = '/mot-de-passe'; } });
  if (!p.formule_souhaitee) actions.push({ t: 'Choisir ma participation', d: 'Carte seule, cotisation ou senior : choisissez ce qui vous convient, en deux touchers.', b: 'Choisir', f: () => { location.href = '/bienvenue?etape=participation'; } });
  if (!p.fiche_complete) actions.push({ t: 'Terminer ma fiche', d: 'Il reste quelques questions. Tout ce que vous avez déjà rempli est gardé.', b: 'Reprendre', f: () => { location.href = '/bienvenue'; } });
  if (aAccompagner.n > 0) actions.push({ t: aAccompagner.n > 1 ? `${aAccompagner.n} sorties cherchent des accompagnateurs` : 'Une sortie cherche un accompagnateur', d: 'Regardez la date et positionnez-vous si vous êtes disponible.', b: 'Voir', f: () => aller('accompagner') });
  if (!aAccompagner.profil && (p.apport_codes ?? []).includes('accompagner')) actions.push({ t: 'Mon profil d’accompagnateur', d: 'Vous avez dit pouvoir accompagner des sorties : indiquez votre permis, votre voiture et comment vous êtes payé.', b: 'Compléter', f: () => aller('accompagner') });
  if (recos > 0) actions.push({ t: recos > 1 ? `${recos} idées recommandées pour votre famille` : 'Une idée recommandée pour votre famille', d: 'Un pôle de la maison a repéré quelque chose d’utile pour vous : une aide, une sortie, une formation.', b: 'Voir', f: () => aller('ressources') });
  if (valide && rappel) actions.push({ t: 'Renouveler ma carte', d: `Votre carte expire le 31 décembre. Renouvelée maintenant, elle est valable jusqu’au ${fmtDate(rappel.nouvelle_fin, { dateStyle: 'long' })}.`, b: 'Renouveler', f: () => aller('paiements') });
  if (!valide) actions.push({ t: 'Activer ma carte', d: `Votre carte s’active dès que vos 30 € sont réglés, et vaut jusqu’au 31 décembre ${finCarte().slice(0, 4)}. Au forum, payez en espèces à l’accueil et repartez avec un reçu.`, b: 'Voir comment', f: () => aller('paiements') });
  if (valide && cotisant && !cotisationAJour) actions.push({ t: 'Régler ma cotisation', d: 'Votre cotisation n’est pas à jour : vos prix réduits sont en pause. Réglez-la au forum ou auprès de la trésorerie.', b: 'Régler', f: () => aller('paiements') });
  if (prochain && !estInscrit && prochain.inscriptions_ouvertes) actions.push({ t: `M’inscrire : ${prochain.titre}`, d: 'Un toucher, et votre billet QR arrive dans votre espace.', b: 'M’inscrire', f: () => aller('agenda') });
  nouveauxRapports.forEach((x) => actions.unshift({ t: `Nouveau rapport : ${x.prenom ? x.prenom.charAt(0).toUpperCase() + x.prenom.slice(1) : 'un proche'}`, d: `${x.nouveaux} rapport${x.nouveaux > 1 ? 's' : ''} de la maison sur votre proche.`, b: 'Lire', f: () => aller('suivi') }));
  enCours.slice(0, 2).forEach((d) => actions.push({ t: d.pour_prenom ? `Suivre la demande « ${d.objet} » pour ${d.pour_prenom}` : `Suivre ma demande « ${d.objet} »`, d: STATUTS_DEMANDE[d.statut] ? `Étape actuelle : ${STATUTS_DEMANDE[d.statut]}.` : '', b: 'Voir le suivi', f: () => aller('demandes', { voir: d.id }) }));
  actions.push({ t: 'Présenter ma famille', d: 'Ajoutez votre foyer et vos racines : votre fromager se dessine à partir de là.', b: 'Ma famille', f: () => aller('famille') });

  const [toutVoir, setToutVoir] = useState(false);
  const urgentes = toutVoir ? actions : actions.slice(0, 1);
  return (
    <div className="es-pile es-accueil">
      <section className="es-bonjour" aria-label="Bienvenue">
        <h1>Kasuumay, <em>{p.prenom}.</em><small lang="fr">Bonjour, bienvenue chez vous.</small></h1>
        <div className="es-mini">
          <div className="es-mini-haut"><span className="es-mini-av" aria-hidden="true">{initialesDe(p.prenom, p.nom)}</span>
            <div><b>{p.prenom} {p.nom}</b><span>{p.numero_membre} · {valide ? 'carte active' : 'carte à activer'}</span></div></div>
          <a className="btn plein" href="/carte"><Picto n="qr" style={{ width: 24, height: 24, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />Présenter ma carte</a>
        </div>
      </section>

      {actions.length > 0 && (
        <section className="es-afaire" aria-labelledby="t-afaire">
          <p className="es-lab" id="t-afaire">À faire{actions.length > 1 ? ` · ${actions.length}` : ''}</p>
          <ul className="es-liste-act">
            {urgentes.map((a) => (
              <li key={a.t}><span><b>{a.t}</b>{toutVoir && a.d && <small>{a.d}</small>}</span><button className="btn sm" onClick={a.f}>{a.b}</button></li>))}
          </ul>
          {actions.length > 1 && <button type="button" className="lien" onClick={() => setToutVoir(!toutVoir)}>{toutVoir ? 'Réduire' : `Voir les ${actions.length - 1} autres`}</button>}
        </section>)}

      <section className="es-prochain" aria-labelledby="t-prochain">
        <p className="es-lab" id="t-prochain">Prochain rendez-vous</p>
        {prochain === undefined ? <p className="muted">…</p> : prochain ? (
          <button type="button" className="es-prochain-l" onClick={() => aller('agenda')}>
            <span className="es-prochain-d"><b>{fmtDate(prochain.debut, { day: 'numeric' })}</b>{fmtDate(prochain.debut, { month: 'short' })}</span>
            <span><b>{prochain.titre}</b><small>{fmtDate(prochain.debut, { weekday: 'long' })}, {fmtHeure(prochain.debut)}{prochain.lieu ? ` · ${prochain.lieu}` : ''}{estInscrit ? ' · vous êtes inscrit' : ''}</small></span>
            <i aria-hidden="true">›</i>
          </button>
        ) : <p className="muted" style={{ margin: 0 }}>Rien de prévu pour l’instant.</p>}
      </section>

      <section aria-labelledby="t-repertoire">
        <p className="es-lab" id="t-repertoire">Retrouver la famille</p>
        <button type="button" className="es-prochain-l" onClick={() => aller('repertoire')}>
          <span className="es-prochain-d" aria-hidden="true"><Picto n="repertoire" style={{ width: 30, height: 30, stroke: 'currentColor', fill: 'none', strokeWidth: 1.8 }} /></span>
          <span><b>Le répertoire</b><small>Un membre de la famille, son fromager, lui écrire</small></span>
          <i aria-hidden="true">›</i>
        </button>
      </section>

      <PourVous aller={aller} />

      <FilActualite publicSeul={false} titre="À la une"
        ouvrirEvenement={(e) => { location.href = `/activites/${encodeURIComponent(e.slug)}`; }}
        ouvrirAnnonce={() => { location.href = '/actualites'; }} />

      <section aria-labelledby="t-services">
        <p className="es-lab" id="t-services">La maison peut vous aider pour…</p>
        {!valide && <BandeauCarte aller={aller} />}
        <div className="es-defile es-services-c">
          {SERVICES.map((s) => (
            <button key={s.id} type="button" className={`tuile es-service${valide ? '' : ' verrou'}`} aria-haspopup={valide ? undefined : 'dialog'}
              onClick={() => (valide ? aller('demandes', { service: s.id }) : setDecouvrir(s))}>
              <Picto n={pictoService(s.id)} /><b>{s.nom}</b><span>{s.description}</span>
              {!valide && <span className="pastille att es-requise">Carte requise</span>}</button>))}
        </div>
        {decouvrir && <FeuilleService s={decouvrir} aller={aller} fermer={() => setDecouvrir(null)} />}
      </section>

      <MotDuJour connecte />
      <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => aller('joola')}>Apprendre le joola</button>

      <Notifications />
      <Installer evt={installEvt} />

      <Urgence />
    </div>
  );
}

/* ================================================================ Ma famille, répertoire */
function OngletFamille({ p, ouvrir, aller }: { p: R; ouvrir?: string | null; aller: Aller }) {
  const [vue, setVue] = useState<'liste' | 'fromager'>('liste');
  return (
    <div className="es-pile">
      <div className="es-titre es-titre-l"><h2>Ma famille</h2>
        <div className="puces" role="group" aria-label="Affichage">
          <button type="button" className="puce-choix" aria-pressed={vue === 'liste'} onClick={() => setVue('liste')}>Liste</button>
          <button type="button" className="puce-choix" aria-pressed={vue === 'fromager'} onClick={() => setVue('fromager')}>Fromager</button>
        </div></div>
      {vue === 'liste' ? <Famille profil={p} ouvrir={ouvrir} /> : <Arbre onMembre={(x, nom) => aller('repertoire', { personne: { id: x.id, nom } })} />}
    </div>
  );
}

function OngletRepertoire({ valide, aller, personne }: { valide: boolean; aller: Aller; personne?: { id: string; nom: string } }) {
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Répertoire de la famille</h2>
        <p>Les membres qui ont accepté d’être retrouvés. Touchez un nom pour voir sa fiche, son fromager et lui écrire.</p></div>
      <Repertoire porteCarte={valide} ouvrirPersonne={personne ?? null} />
      {!valide && <div className="es-actions"><button className="btn" onClick={() => aller('paiements')}>Activer ma carte</button></div>}
    </div>
  );
}

/* ================================================================ Compléter ma fiche (accueil) — jamais bloquant */
type Action = { t: string; f: () => void };
function CompleterFiche({ p, aller }: { p: R; aller: Aller }) {
  const sb = createClient();
  const [fam, setFam] = useState<FicheFamille | null | undefined>(undefined);
  useEffect(() => {
    sb.rpc('ma_fiche_famille').then(({ data, error }) => setFam(error ? null : (data as FicheFamille)));
  }, [sb]);
  if (fam === undefined) return null;
  const mineur = estMineurDate(p.date_naissance);
  const pts: { ok: boolean; a?: Action }[] = [];
  const moi = (ok: boolean, t: string) => pts.push({ ok, a: { t, f: () => aller('fiche', { completer: true }) } });
  const famille = (ok: boolean, t: string, ouvrir: string) => pts.push({ ok, a: mineur ? undefined : { t, f: () => aller('famille', { ouvrir }) } });
  // Moi
  moi(!!p.activite, 'Indiquer votre situation (activité, retraite…)');
  moi(!!(p.village_id || p.village), 'Indiquer votre village');
  pts.push({ ok: !!p.consentement_poles_le, a: { t: 'Permettre aux pôles de vous aider', f: () => aller('fiche', { partage: true }) } });
  // Mes proches principaux
  if (fam) {
    const pere = fam.parents.find((x) => x.sexe === 'M');
    const mere = fam.parents.find((x) => x.sexe === 'F');
    const vivant = (x: Personne) => !x.decede && x.niveau !== 'masque' && !x.est_membre && x.modifiable !== false;
    const gere = (x: Personne) => x.niveau !== 'masque' && !x.est_membre && x.modifiable !== false;
    famille(!!mere, 'Ajouter votre mère', 'mere');
    if (mere && gere(mere)) famille(!!mere.nom, 'Ajouter le nom de jeune fille de votre mère', mere.id);
    if (mere && vivant(mere)) famille(!!mere.activite, 'Ajouter la situation de votre mère', mere.id);
    famille(!!pere, 'Ajouter votre père', 'pere');
    if (pere && gere(pere)) famille(!!pere.village_id, 'Ajouter le village de votre père', pere.id);
    if (pere && vivant(pere)) famille(!!pere.activite, 'Ajouter la situation de votre père', pere.id);
    fam.conjoints.filter(vivant).forEach((c) => {
      const qui = c.sexe === 'F' ? 'votre conjointe' : 'votre conjoint';
      famille(!!c.activite, `Ajouter la situation de ${qui}`, c.id);
      famille(!!(c.telephone || c.email), `Ajouter les coordonnées de ${qui}`, c.id);
    });
    fam.enfants.filter(vivant).forEach((e) => {
      const nom = e.prenom || 'votre enfant';
      if (e.mineur) famille(!!(e.classe || e.activite), `Ajouter la scolarité de ${nom}`, e.id);
      else famille(!!e.activite, `Ajouter la situation de ${nom}`, e.id);
    });
  }
  const faits = pts.filter((x) => x.ok).length;
  const pct = pts.length ? Math.round((faits / pts.length) * 100) : 100;
  const suite = pts.filter((x) => !x.ok && x.a).slice(0, 3).map((x) => x.a!);
  if (pct >= 100 || !suite.length) return null;
  return (
    <section className="es-completer" aria-labelledby="t-completer">
      <div className="es-completer-tete">
        <div><span className="es-lab" id="t-completer" style={{ margin: 0 }}>Compléter ma fiche</span>
          <b>Votre fiche est remplie à {pct} %</b></div>
        <div className="es-jauge" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Fiche remplie">
          <i style={{ width: `${pct}%` }} /></div>
      </div>
      <p style={{ margin: 0 }} className="muted">Rien n’est obligatoire. Chaque information aide la maison à mieux accompagner votre famille, et vos proches retrouveront leur fiche déjà remplie le jour où ils s’inscriront.</p>
      <ul className="es-a-faire">
        {suite.map((a) => (
          <li key={a.t}><b>{a.t}</b><button className="btn o sm" style={{ justifySelf: 'start' }} onClick={a.f}>Compléter</button></li>))}
      </ul>
    </section>
  );
}

/* ================================================================ Mes oncles (côté mère, « Assempoul ») */
type Oncle = { id: string; prenom: string | null; nom: string | null; ville: string | null; village: string | null; metier: string | null };
function OngletOncles({ valide, aller }: { valide: boolean; aller: Aller }) {
  const sb = createClient();
  const [lignee, setLignee] = useState<Lignee | null | undefined>(undefined);
  const [liste, setListe] = useState<Oncle[] | null>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  useEffect(() => {
    sb.rpc('ma_lignee').then(({ data }) => setLignee((data as Lignee) ?? null));
  }, [sb]);
  useEffect(() => {
    if (!lignee?.cote_mere || !valide) return;
    sb.rpc('mes_oncles').then(({ data, error }) => { if (error) setErr(messageErreur(error)); else setListe((data ?? []) as Oncle[]); });
  }, [sb, lignee?.cote_mere, valide]);
  const ecrire = async (m: Oncle) => {
    setInfo(''); setErr('');
    const { data, error } = await sb.rpc('ouvrir_conversation', { autre: m.id });
    if (error) return setErr(messageErreur(error));
    window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: data, avec: `${m.prenom ?? ''} ${m.nom ?? ''}`.trim() } }));
    setInfo(`Conversation ouverte avec ${m.prenom ?? 'ce membre'} : retrouvez-la dans vos messages.`);
  };
  const nom = lignee?.cote_mere;
  return (
    <div className="es-pile">
      <div className="es-titre">{nom && <p className="fa-lignee" style={{ margin: 0 }}>{lignee?.kunda || 'Diémé Kunda'} · Assempoul {nom}</p>}<h2>{nom ? `Côté mère : vous êtes Assempoul ${nom}` : 'Mes oncles, côté mère'}</h2>
        {nom && <p>Chez les Diola, la famille de votre mère vous protège et vous aide ; vous lui devez respect et présence, notamment aux funérailles. Tous les {nom} sont vos oncles et tantes, quel que soit leur âge.</p>}      </div>
      {lignee === undefined ? <p className="muted" aria-live="polite">…</p> : !nom ? (
        <div className="panneau" style={{ display: 'grid', gap: 12 }}>
          <h3>Ajoutez votre mère avec son nom de naissance</h3>
          <p style={{ margin: 0 }}>Votre côté mère vient du nom de jeune fille de votre mère. Ajoutez-la dans « Ma famille », avec son nom de naissance : nous retrouverons ses frères, ses sœurs et toute sa famille parmi les membres.</p>
          <button className="btn" style={{ justifySelf: 'start' }} onClick={() => aller('famille', { ouvrir: 'mere' })}>Ajouter ma mère</button>
        </div>
      ) : !valide ? (
        <div className="panneau" style={{ display: 'grid', gap: 12 }}>
          <p style={{ margin: 0 }}>La liste des {nom} membres de la maison s’ouvre avec la carte (30 € par an), comme le répertoire.</p>
          <button className="btn o" style={{ justifySelf: 'start' }} onClick={() => aller('paiements')}>Activer ma carte</button>
        </div>
      ) : (<>
        {info && <p className="succes" role="status">{info}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
        {liste === null ? <p className="muted">Recherche des {nom}…</p> : liste.length ? (
          <div className="fa-membres">
            {liste.map((m, i) => (
              <article className="fa-membre-carte" key={m.id} style={{ ['--i' as any]: i }}>
                <span className="fa-initiales" aria-hidden="true">{((m.prenom?.[0] ?? '') + (m.nom?.[0] ?? '')).toUpperCase() || '·'}</span>
                <b>{[m.prenom, m.nom].filter(Boolean).join(' ')}</b>
                <p>{[m.ville, m.village].filter(Boolean).join(' · ')}</p>
                <p>{m.metier}</p>
                <div className="fa-boutons"><button className="btn o sm" onClick={() => ecrire(m)}>Écrire</button></div>
              </article>))}
          </div>
        ) : (
          <div className="es-vide"><p>Aucun {nom} n’apparaît encore dans le répertoire. La liste grandit au fil des inscriptions : parlez de la maison autour de vous.</p></div>
        )}
        <p className="small" style={{ margin: 0 }}>N’apparaissent ici que les membres majeurs, porteurs de la carte, qui ont accepté le répertoire.</p>
      </>)}
    </div>
  );
}

/* ================================================================ Ma fiche : compléter ce qui ne se demande pas à l’inscription */
function CompleterMoi({ p, sexe, recharger, ouvert }: { p: R; sexe?: string | null; recharger: () => Promise<void>; ouvert: boolean }) {
  const sb = createClient();
  const femme = sexe === 'F';
  const voirNomUsage = sexe !== 'M';
  const [f, setF] = useState({
    activite: (p.activite ?? '') as string, metier: p.metier ?? '', logement: (p.logement ?? '') as string,
    nom_usage: p.nom_usage ?? '', village2: p.village2 ?? '', village2_type: (p.village2_type ?? '') as string,
  });
  const [etat, setEtat] = useState<'' | 'envoi' | 'ok'>('');
  const [err, setErr] = useState('');
  const [village2Lieu, setVillage2Lieu] = useState<{ id: number | null; lieu?: Lieu | null }>({ id: null });
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (ouvert) setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }, [ouvert]);
  const maj = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setEtat(''); };
  const enregistrer = async () => {
    setErr(''); setEtat('envoi');
    const v2 = f.village2.trim();
    const champs: R = {
      activite: f.activite || null, logement: f.logement || null,
      village2: v2 || null, village2_type: v2 ? (f.village2_type || 'autre') : null,
    };
    if (['en_activite', 'retraite', 'recherche_emploi', 'autre'].includes(f.activite)) champs.metier = f.metier.trim() || null;
    if (voirNomUsage) champs.nom_usage = f.nom_usage.trim() || null;
    // Village nouveau avec son lieu : proposé d'abord (la fiche le retrouve ensuite, avec son pays)
    if (v2 && !village2Lieu.id && village2Lieu.lieu && v2 !== (p.village2 ?? '')) await proposerVillage(v2, village2Lieu.lieu);
    const { error } = await sb.from('profils').update(champs).eq('id', p.id);
    if (!error && champs.metier && champs.metier !== (p.metier ?? '')) noterSiHorsListe('metier', champs.metier);
    if (error) { setEtat(''); return setErr(messageErreur(error)); }
    setEtat('ok'); await recharger();
  };
  const voirMetier = ['en_activite', 'retraite', 'recherche_emploi', 'autre'].includes(f.activite);
  return (
    <details className="panneau es-completer-moi" open={ouvert || undefined} ref={ref} id="completer">
      <summary><b>Compléter ma fiche</b><span>Situation, logement, village complémentaire{voirNomUsage ? ', nom d’épouse' : ''}. Tout est facultatif.</span></summary>
      <div style={{ display: 'grid', gap: 20, marginTop: 14 }}>
        {voirNomUsage && (
          <Champ label={femme ? 'Mon nom d’épouse' : 'Mon nom d’épouse (pour une femme mariée)'} facultatif aide="Votre nom de naissance reste votre nom dans la maison.">
            <input className="input" maxLength={80} value={f.nom_usage} onChange={(e) => maj('nom_usage', e.target.value)} />
          </Champ>)}
        <Champ label="Aujourd’hui, je suis" facultatif aide="Pour vous proposer la bonne aide au bon moment : retraite, emploi, démarches (pôles Juridique, Solidarité, Entrepreneuriat).">
          <Tuiles petites label="Ma situation" valeur={f.activite} onChange={(v) => maj('activite', f.activite === v ? '' : v)}
            options={ACTIVITES.map(([v, t]) => ({ v, t }))} />
        </Champ>
        {voirMetier && (
          <Champ label={f.activite === 'retraite' ? (femme ? 'Retraitée de quel métier ?' : 'Retraité de quel métier ?') : 'Mon métier'} facultatif>
            <RechercheSaisie type="metier" label="Mon métier" valeur={f.metier} maxLength={80} onChange={(v) => maj('metier', v)} />
          </Champ>)}
        <Champ label="Mon logement" facultatif aide="Sert au pôle Juridique & Protection des familles (assurances, succession, logement). Jamais montré aux autres membres.">
          <Tuiles petites label="Mon logement" valeur={f.logement} onChange={(v) => maj('logement', f.logement === v ? '' : v)}
            options={LOGEMENTS.map(([v, t]) => ({ v, t }))} />
        </Champ>
        <ChoixVillage valeur={f.village2} label="Mon village complémentaire (facultatif)" aide="Par exemple le village de votre mère. Il sert au pôle Culture & Patrimoine et au pôle Village & Développement."
          onChange={(nom, id, lieu) => { maj('village2', nom); setVillage2Lieu({ id, lieu }); }} />
        {f.village2.trim() && (
          <Champ label="Ce village est">
            <Tuiles petites label="Type du village" valeur={f.village2_type} onChange={(v) => maj('village2_type', f.village2_type === v ? '' : v)}
              options={[{ v: 'maternel', t: 'Celui de ma mère' }, ...(femme || p.lien === 'mariage' ? [{ v: 'origine', t: 'Mon village d’origine' }] : []), { v: 'autre', t: 'Autre' }]} />
          </Champ>)}
        {err && <p className="erreur" role="alert">{err}</p>}
        {etat === 'ok' && <p className="succes" role="status">✓ Enregistré</p>}
        <button className="btn" style={{ justifySelf: 'start' }} disabled={etat === 'envoi'} onClick={enregistrer}>{etat === 'envoi' ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </details>
  );
}

/* ================================================================ Ma carte */
// Rappel de renouvellement, à partir du 1er octobre, pour une carte qui expire le 31 décembre
// (la base garde la date de chaque rappel vu : preuve pour l'article 10 des statuts)
function RappelRenouvellement() {
  const sb = createClient();
  const [r, setR] = useState<R | null>(null);
  useEffect(() => { sb.rpc('mon_rappel_carte').then(({ data }) => setR((data as R) ?? null)); }, [sb]);
  if (!r) return null;
  const dernier = r.rappel === '1er_decembre';
  return (
    <div className="panneau" role="status" style={{ display: 'grid', gap: 10, borderLeft: `6px solid var(${dernier ? '--err' : '--bronze'})` }}>
      <h3>{dernier ? 'Votre carte expire le 31 décembre' : 'C’est le moment de renouveler votre carte'}</h3>
      <p style={{ margin: 0 }}>Votre carte est valable jusqu’au {fmtDate(r.fin, { dateStyle: 'long' })}. Renouvelée maintenant, elle vaut jusqu’au {fmtDate(r.nouvelle_fin, { dateStyle: 'long' })} : vous ne perdez rien en vous y prenant tôt.{dernier ? ' Après le 31 décembre, la carte n’est plus valable, il n’y a pas de délai supplémentaire.' : ''}</p>
      <PayerEnLigne objet="carte" libelle="Renouveler ma carte en ligne" />
      <p className="small muted" style={{ margin: 0 }}>Vous pouvez aussi régler en espèces ou par chèque auprès de la trésorerie.</p>
    </div>
  );
}

function RetourPaiement() {
  const [r, setR] = useState<{ etat: string; recu?: string } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search); const etat = q.get('paiement');
    if (etat) { setR({ etat, recu: q.get('recu') ?? undefined }); q.delete('paiement'); q.delete('recu'); history.replaceState(history.state, '', `${location.pathname}${q.toString() ? `?${q}` : ''}${location.hash}`); }
  }, []);
  if (!r) return null;
  if (r.etat === 'ok') return <p className="succes" role="status">Merci, le paiement est bien reçu{r.recu ? ` (reçu ${r.recu})` : ''}. La carte concernée est à jour.</p>;
  if (r.etat === 'echec') return <p className="erreur" role="alert">Le paiement n’a pas abouti : rien n’a été débité. Vous pouvez réessayer, ou payer au forum.</p>;
  return <p className="small" role="status">Votre paiement est en cours de vérification. Votre reçu apparaîtra ici dans quelques minutes.</p>;
}

// Paiement en ligne HelloAsso : n'apparaît que lorsque le compte HelloAsso est branché
function PayerEnLigne({ objet, libelle }: { objet: string; libelle: string }) {
  const [etat, setEtat] = useState<{ actif: boolean; test?: boolean } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { fetch('/api/paiement').then((r) => r.json()).then(setEtat).catch(() => setEtat({ actif: false })); }, []);
  if (!etat?.actif) return null;
  const payer = async () => {
    setEnvoi(true); setErr('');
    try {
      const r = await fetch('/api/paiement', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ objet }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setErr(j.erreur ?? 'Le paiement n’a pas pu s’ouvrir.'); setEnvoi(false); return; }
      location.href = j.url;
    } catch { setErr('Pas de réseau. Réessayez dans un instant.'); setEnvoi(false); }
  };
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={payer}>{envoi ? 'Ouverture du paiement…' : libelle}</button>
      <p className="small muted" style={{ margin: 0 }}>{objet === 'cotisation_par_carte'
        ? 'Paiement sécurisé par HelloAsso : vous entrez votre carte une seule fois, chez HelloAsso. Le premier mois est débité aujourd’hui, puis le même jour chaque mois jusqu’en décembre. En janvier, vous relancez la cotisation pour l’année. Chaque mois, un reçu numéroté arrive dans votre espace.'
        : 'Paiement sécurisé par HelloAsso, par carte bancaire. Votre reçu numéroté arrive dans votre espace.'}{etat.test ? ' (Mode test : aucun débit réel.)' : ''}</p>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

// Cotisation mensuelle : par carte (échéancier HelloAsso jusqu'en décembre) ou par virement permanent depuis sa banque.
// Le site ne demande jamais le RIB des familles.
function CotisationChaqueMois({ p }: { p: R }) {
  const sb = createClient();
  const [regl, setRegl] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<R | null | undefined>(undefined);
  const [virement, setVirement] = useState<string | null>(p.virement_permanent_le ?? null);
  const [copie, setCopie] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    sb.from('reglages').select('cle,valeur').in('cle', ['iban_dk', 'bic_dk', 'tarif_cotisation', 'tarif_senior'])
      .then(({ data }) => setRegl(Object.fromEntries((data ?? []).map((x: R) => [x.cle, String(x.valeur ?? '')]))));
    sb.from('paiements_en_ligne').select('id, montant, paye_le, fin_echeancier, echeances').eq('profil_id', p.id).gt('echeances', 1).eq('statut', 'paye')
      .order('paye_le', { ascending: false }).limit(1)
      .then(({ data, error }) => setPlan(error ? null : (data?.[0] ?? null)));
  }, [sb, p.id]);
  const senior = p.formule === 'senior' || (p.formule_souhaitee === 'senior' && p.declare_senior);
  const tarif = (senior ? regl.tarif_senior : regl.tarif_cotisation) || (senior ? '10 € par mois' : '30 € par mois');
  const iban = (regl.iban_dk ?? '').replace(/\s+/g, '').toUpperCase();
  const ibanLisible = iban.replace(/(.{4})/g, '$1 ').trim();
  const planActif = plan && (!plan.fin_echeancier || plan.fin_echeancier >= auj());
  const copier = async (texte: string, quoi: string) => { try { await navigator.clipboard.writeText(texte); setCopie(quoi); setTimeout(() => setCopie(''), 2500); } catch { /* copie impossible */ } };
  const declarer = async (actif: boolean) => {
    setErr('');
    const { data, error } = await sb.rpc('declarer_virement_permanent', { p_actif: actif });
    if (error) { setErr('L’enregistrement n’a pas fonctionné. Réessayez dans un instant.'); return; }
    setVirement((data as string | null) ?? null);
  };
  return (
    <section className="panneau es-cotis" aria-labelledby="t-cotis">
      <h3 id="t-cotis">Ma cotisation chaque mois</h3>
      <p style={{ margin: 0 }}>{tarif}. Deux façons de ne plus y penser. Vous ne nous donnez jamais votre RIB.</p>
      <div className="es-cotis-choix">
        <div className="es-cotis-c">
          <b>Par carte bancaire, chaque mois</b>
          {planActif ? (
            <p className="succes" style={{ margin: 0 }}>C’est en place : votre carte est débitée chaque mois{plan.fin_echeancier ? ` jusqu’au ${fmtDate(plan.fin_echeancier, { dateStyle: 'long' })}` : ''}. Pour l’arrêter ou changer de carte, écrivez à la trésorerie.</p>
          ) : plan === undefined ? <p className="muted" style={{ margin: 0 }}>…</p> : (<>
            <p style={{ margin: 0 }}>Vous entrez votre carte une fois chez HelloAsso, et c’est réglé pour l’année.</p>
            <PayerEnLigne objet="cotisation_par_carte" libelle="Mettre en place par carte" />
          </>)}
        </div>
        <div className="es-cotis-c">
          <b>Par virement permanent</b>
          {iban ? (<>
            <p style={{ margin: 0 }}>Dans l’application de votre banque, créez un virement permanent mensuel vers le compte de la maison :</p>
            <dl className="es-rib">
              <div><dt>Bénéficiaire</dt><dd>Diémé Kunda</dd></div>
              <div><dt>IBAN</dt><dd><code>{ibanLisible}</code> <button className="lien" onClick={() => copier(iban, 'iban')}>{copie === 'iban' ? 'Copié' : 'Copier'}</button></dd></div>
              {regl.bic_dk && <div><dt>BIC</dt><dd><code>{regl.bic_dk}</code></dd></div>}
              <div><dt>Montant</dt><dd>{tarif}</dd></div>
              <div><dt>Libellé à écrire</dt><dd><code>COTIS {p.numero_membre}</code> <button className="lien" onClick={() => copier(`COTIS ${p.numero_membre}`, 'ref')}>{copie === 'ref' ? 'Copié' : 'Copier'}</button></dd></div>
            </dl>
            <p className="small muted" style={{ margin: 0 }}>Le libellé avec votre numéro de membre permet à la trésorerie de reconnaître votre virement et de vous envoyer votre reçu.</p>
            {virement
              ? <p className="small" style={{ margin: 0 }}>Vous avez indiqué l’avoir mis en place le {fmtDate(virement, { dateStyle: 'long' })}. <button className="lien" onClick={() => declarer(false)}>Je l’ai arrêté</button></p>
              : <button className="btn o" style={{ justifySelf: 'start' }} onClick={() => declarer(true)}>J’ai mis en place mon virement</button>}
          </>) : (
            <p style={{ margin: 0 }} className="muted">Disponible dès l’ouverture du compte bancaire de la maison. Les coordonnées s’afficheront ici.</p>
          )}
        </div>
      </div>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </section>
  );
}

// Payer pour un proche (père, mère, oncle, tante…) : on le retrouve avec le numéro et le nom écrits sur sa carte.
// Il reçoit le reçu et la carte à son nom ; le payeur garde la trace de ce qu'il a réglé.
function PayerPourUnProche({ p }: { p: R }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [numero, setNumero] = useState('');
  const [nom, setNom] = useState('');
  const [proche, setProche] = useState<R | null>(null);
  const [actif, setActif] = useState<{ actif: boolean; test?: boolean } | null>(null);
  const [envoi, setEnvoi] = useState('');
  const [err, setErr] = useState('');
  const [faits, setFaits] = useState<R[]>([]);
  useEffect(() => {
    fetch('/api/paiement').then((r) => r.json()).then(setActif).catch(() => setActif({ actif: false }));
    sb.from('paiements_en_ligne').select('id, objet, montant, echeances, numero_recu, pour_libelle, paye_le').eq('payeur_id', p.id).eq('statut', 'paye')
      .order('paye_le', { ascending: false }).limit(20).then(({ data }) => setFaits(data ?? []));
  }, [sb, p.id]);
  const chercher = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setProche(null);
    if (!numero.trim() || !nom.trim()) { setErr('Indiquez son numéro de membre et son nom de famille, tels qu’écrits sur sa carte.'); return; }
    setEnvoi('chercher');
    const { data, error } = await sb.rpc('trouver_proche', { p_numero: numero.trim(), p_nom: nom.trim() });
    setEnvoi('');
    if (error) { setErr(/numéro|propre|Connectez/.test(error.message) ? error.message : 'La recherche n’a pas fonctionné. Réessayez dans un instant.'); return; }
    setProche(data as R);
  };
  const payer = async (pour: 'carte' | 'cotisation_mensuelle', echeances = 1) => {
    setErr(''); setEnvoi(`${pour}-${echeances}`);
    try {
      const r = await fetch('/api/paiement', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objet: 'pour_proche', numero: numero.trim(), nom: nom.trim(), pour, echeances }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setErr(j.erreur ?? 'Le paiement n’a pas pu s’ouvrir.'); setEnvoi(''); return; }
      location.href = j.url;
    } catch { setErr('Pas de réseau. Réessayez dans un instant.'); setEnvoi(''); }
  };
  const eurs = (n: any) => `${Number(n ?? 0).toLocaleString('fr-FR')} €`;
  const qui = proche ? `${proche.prenom} ${proche.initiale}.` : '';
  return (
    <section className="panneau es-proche" aria-labelledby="t-proche">
      <h3 id="t-proche">Payer pour un proche</h3>
      <p style={{ margin: 0 }}>Réglez la carte ou la cotisation de votre père, de votre mère, d’un oncle ou d’une tante. Le reçu et la carte sont à son nom.</p>
      {!ouvert ? <button className="btn o" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Payer pour un proche</button> : (<>
        <PucesFamille titre="Mes proches déjà membres : une touche remplit son numéro et son nom" choisi={null} filtre={adulteMembre}
          onChoisir={(x) => { setNumero(x.numero_membre); setNom(x.nom ?? ''); setProche(null); setErr(''); }} />
        <form className="es-proche-f" onSubmit={chercher} noValidate>
          <label className="champ"><span>Son numéro de membre</span>
            <input className="input" value={numero} onChange={(e) => { setNumero(e.target.value.toUpperCase()); setProche(null); }} placeholder="DK-2026-0012" autoCapitalize="characters" autoComplete="off" /></label>
          <label className="champ"><span>Son nom de famille</span>
            <input className="input" value={nom} onChange={(e) => { setNom(e.target.value); setProche(null); }} autoComplete="off" /></label>
          <button className="btn" disabled={envoi === 'chercher'}>{envoi === 'chercher' ? 'Recherche…' : 'Retrouver'}</button>
        </form>
        <p className="small muted" style={{ margin: 0 }}>Le numéro est écrit sur sa carte. Votre proche n’a pas encore de compte ? L’accueil peut l’inscrire avec vous, au forum ou auprès du bureau : il reçoit son numéro, puis vous payez ici.</p>
        {proche && (
          <div className="es-proche-r" role="status">
            <b>{qui}</b>
            <span>{proche.suspendue ? 'Carte suspendue : voir avec le bureau.' : !proche.charte ? 'N’a pas encore signé la charte : l’accueil peut l’aider.'
              : proche.carte_valide ? `Carte active jusqu’au ${fmtDate(proche.carte_jusquau, { dateStyle: 'long' })}.${proche.cotisation_jusquau && proche.cotisation_jusquau >= auj() ? ` Cotisation réglée jusqu’au ${fmtDate(proche.cotisation_jusquau, { dateStyle: 'long' })}.` : ''}`
              : 'Carte pas encore active.'}</span>
            {!actif?.actif ? <p className="small muted" style={{ margin: 0 }}>Le paiement en ligne n’est pas encore ouvert : réglez au forum ou auprès de la trésorerie, en donnant son numéro.</p>
              : proche.charte && !proche.suspendue && (
              <div className="es-proche-b">
                {!proche.carte_valide && <button className="btn" disabled={!!envoi} onClick={() => payer('carte')}>{envoi === 'carte-1' ? 'Ouverture…' : `Payer sa carte (${eurs(proche.tarif_carte)}, valable jusqu’au 31/12/${finCarte().slice(0, 4)})`}</button>}
                {proche.carte_valide && <button className="btn" disabled={!!envoi} onClick={() => payer('cotisation_mensuelle')}>{envoi === 'cotisation_mensuelle-1' ? 'Ouverture…' : `Payer un mois de cotisation (${eurs(proche.tarif_cotisation)})`}</button>}
                {proche.carte_valide && !proche.plan_actif && <button className="btn o" disabled={!!envoi} onClick={() => payer('cotisation_mensuelle', 12)}>{envoi === 'cotisation_mensuelle-12' ? 'Ouverture…' : `Sa cotisation chaque mois sur ma carte (${eurs(proche.tarif_cotisation)} par mois, jusqu’en décembre)`}</button>}
                {proche.plan_actif && <p className="small" style={{ margin: 0 }}>Sa cotisation par carte est déjà en place.</p>}
                <p className="small muted" style={{ margin: 0 }}>Paiement sécurisé par HelloAsso, avec votre carte bancaire.{proche.senior ? ' Tarif senior appliqué.' : ''}{actif.test ? ' (Mode test : aucun débit réel.)' : ''}</p>
              </div>)}
          </div>
        )}
        {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      </>)}
      {faits.length > 0 && (
        <div className="es-proche-h">
          <span className="es-lab">Ce que j’ai payé pour mes proches</span>
          {faits.map((f) => <p key={f.id} style={{ margin: 0 }}>{f.pour_libelle} · {f.objet === 'carte' ? 'carte' : f.echeances > 1 ? 'cotisation chaque mois' : 'cotisation'} · {eurs(f.montant)}{f.echeances > 1 ? '/mois' : ''}{f.numero_recu ? ` · reçu ${f.numero_recu}` : ''} · {fmtDate(f.paye_le, { dateStyle: 'medium' })}</p>)}
        </div>
      )}
    </section>
  );
}

// Don au fonds d'avenir, en ligne (HelloAsso). Montant libre de 1 € à 5 000 €.
function FaireUnDon() {
  const [actif, setActif] = useState<{ actif: boolean; test?: boolean } | null>(null);
  const [montant, setMontant] = useState('20');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { fetch('/api/paiement').then((r) => r.json()).then(setActif).catch(() => setActif({ actif: false })); }, []);
  if (!actif?.actif) return null;
  const m = Number(montant.replace(',', '.'));
  const donner = async () => {
    if (!(m >= 1 && m <= 5000)) { setErr('Indiquez un don entre 1 € et 5 000 €.'); return; }
    setEnvoi(true); setErr('');
    try {
      const r = await fetch('/api/paiement', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ objet: 'don', montant: m }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setErr(j.erreur ?? 'Le don n’a pas pu s’ouvrir.'); setEnvoi(false); return; }
      location.href = j.url;
    } catch { setErr('Pas de réseau. Réessayez dans un instant.'); setEnvoi(false); }
  };
  return (
    <section id="don" className="panneau es-don" aria-labelledby="t-don">
      <h3 id="t-don">Faire un don au fonds d’avenir</h3>
      <p style={{ margin: 0 }}>Il aide les jeunes de la famille : permis, formation, projet. Les aides sont attribuées sur dossier par la commission.</p>
      <div className="es-don-choix" role="group" aria-label="Montant du don">
        {['10', '20', '50', '100'].map((v) => <button key={v} type="button" className={`btn sm ${montant === v ? '' : 'o'}`} aria-pressed={montant === v} onClick={() => setMontant(v)}>{v} €</button>)}
        <label className="es-don-autre"><span className="sr">Autre montant</span><input className="input" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d,.]/g, '').slice(0, 7))} aria-label="Montant en euros" /> €</label>
      </div>
      <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={donner}>{envoi ? 'Ouverture…' : `Donner ${Number.isFinite(m) && m > 0 ? `${m.toLocaleString('fr-FR')} €` : ''}`}</button>
      <p className="small muted" style={{ margin: 0 }}>Paiement sécurisé par HelloAsso. Votre reçu arrive dans votre espace.{actif.test ? ' (Mode test : aucun débit réel.)' : ''}</p>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </section>
  );
}

function MaCarte({ p, aller, lignee }: { p: R; aller: Aller; lignee?: string | null }) {
  // La carte seule, prête à être montrée : pas de texte à faire défiler. Le reste est dans « Mes paiements ».
  const valide = carteValable(p);
  const presenter = () => { location.href = '/carte'; };
  return (
    <div className="es-carte-seule">
      <h2 className="sr-only">Ma carte</h2>
      <div className="es-carte-boite"><CarteMembre c={{ prenom: p.prenom, nom: p.nom, numero: p.numero_membre, formule: p.formule, statut: p.statut, valide_jusquau: p.carte_valide_jusquau, jeton: p.carte_jeton, lignee }} onPresenter={presenter} /></div>
      <a className="btn xl es-presenter" href="/carte"><Picto n="qr" />Présenter ma carte</a>
      <p className="muted es-carte-note">Votre carte et vos billets en grand, même sans réseau.</p>
      {valide
        ? <button type="button" className="lien" onClick={() => aller('paiements')}>Ma cotisation et mes reçus</button>
        : <button type="button" className="btn o" onClick={() => aller('paiements')}>Activer ma carte</button>}
    </div>
  );
}

/* ================================================================ Mes paiements : formule, ce qui reste à régler, relevé */
function MesPaiements({ p, aller }: { p: R; aller: Aller }) {
  const sb = createClient();
  const [recus, setRecus] = useState<R[] | null>(null);
  const [aRegler, setARegler] = useState<R[]>([]);
  useEffect(() => {
    sb.from('paiements').select('id,numero_recu,objet,montant,moyen,sens,note,created_at').eq('profil_id', p.id).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setRecus(data ?? []));
    // Activités où je suis inscrit, payantes et pas encore réglées
    sb.from('inscriptions').select('code,nb_personnes,prix_applique,paye_le,annulee_le,pointe_le, evenements(slug,titre,debut,statut,lien_paiement)').eq('profil_id', p.id).is('annulee_le', null).is('paye_le', null).gt('prix_applique', 0)
      .then(({ data }) => setARegler(((data ?? []) as R[]).map((i): R => ({ ...i, ev: Array.isArray(i.evenements) ? i.evenements[0] : i.evenements }))
        .filter((i) => i.ev && i.ev.statut !== 'annule' && i.ev.statut !== 'brouillon' && (+new Date(i.ev.debut) > Date.now() - 12 * 3600e3 || !!i.pointe_le)).sort((x, y) => +new Date(x.ev.debut) - +new Date(y.ev.debut))));
  }, [sb, p.id]);
  const valide = carteValable(p);
  const cotisant = ['cotisant', 'senior'].includes(p.formule);
  const souhaite = ['cotisant', 'senior'].includes(p.formule_souhaitee);
  const cotisAJour = cotisant && !!p.cotisation_a_jour_jusquau && p.cotisation_a_jour_jusquau >= auj();
  const { pct, ageSenior } = useReglagesTarifs();
  const eur = (n: number) => `${Number(n).toFixed(2).replace('.', ',').replace(',00', '')} €`;
  // Relevé groupé par mois, comme un relevé de carte bancaire
  const parMois: [string, R[]][] = [];
  (recus ?? []).forEach((r) => {
    const m = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', month: 'long', year: 'numeric' }).format(new Date(r.created_at));
    const g = parMois.find(([k]) => k === m); if (g) g[1].push(r); else parMois.push([m, [r]]);
  });
  return (
    <div className="es-pile">
      <RetourPaiement />
      <div className="es-titre"><h2>Mes paiements</h2><p>Votre formule, ce qui reste à régler et tous vos reçus.</p></div>

      <section className={`es-statut${valide ? ' ok' : ''}`} aria-label="Ma formule">
        <div className="es-statut-tete">
          <span className="es-statut-lab">Ma formule</span>
          <b>{FORMULES[valide ? p.formule : p.formule_souhaitee] ?? FORMULES.carte_seule}</b>
        </div>
        <ul className="es-statut-lignes">
          <li><span>Carte</span><b>{valide && p.carte_valide_jusquau ? `Active jusqu’au ${fmtDate(p.carte_valide_jusquau, { dateStyle: 'long' })}` : 'À activer'}</b></li>
          {(cotisant || souhaite) && <li><span>Cotisation</span><b>{cotisAJour ? `Réglée jusqu’au ${fmtDate(p.cotisation_a_jour_jusquau, { dateStyle: 'long' })}` : cotisant ? 'À régler : prix réduits en pause' : 'Pas encore commencée'}</b></li>}
          <li><span>Mes prix</span><b>{cotisAJour ? `Jusqu’à −${pct} % sur les activités` : 'Prix normal'}</b></li>
        </ul>
      </section>

      {valide && <RappelRenouvellement />}

      {!valide && (
        <section className="panneau es-action" aria-labelledby="t-activer">
          <h3 id="t-activer">Activer ma carte · 30 €</h3>
          <p style={{ margin: 0 }}>Elle ouvre les services et vaut jusqu’au 31 décembre {finCarte().slice(0, 4)}. Au forum du {FORUM_DATE.court}, payez en espèces à l’accueil : la carte s’active tout de suite, avec un reçu.</p>
          <PayerEnLigne objet="carte" libelle="Payer ma carte en ligne" />
        </section>
      )}
      {valide && cotisant && !cotisAJour && (
        <section className="panneau es-action" aria-labelledby="t-cotis-regler">
          <h3 id="t-cotis-regler">Régler ma cotisation</h3>
          <p style={{ margin: 0 }}>Réglez-la en ligne, au forum ou auprès de la trésorerie : vos prix réduits reviennent aussitôt.</p>
          <PayerEnLigne objet={p.formule === 'senior' ? 'cotisation_senior' : 'cotisation_mensuelle'} libelle="Payer ma cotisation en ligne" />
        </section>
      )}

      {aRegler.length > 0 && (
        <section aria-labelledby="t-aregler">
          <p className="es-lab" id="t-aregler">À régler</p>
          <ul className="es-releve">
            {aRegler.map((i) => (
              <li key={i.code} className="att">
                <span className="es-releve-txt"><b>{i.ev.titre}</b><small>{fmtDate(i.ev.debut, { dateStyle: 'long' })}{i.nb_personnes > 1 ? ` · ${i.nb_personnes} personnes` : ''}</small></span>
                <span className="es-releve-mt">{eur(Number(i.prix_applique) * (i.nb_personnes || 1))}
                  {i.ev.lien_paiement ? <a className="btn sm" href={i.ev.lien_paiement} target="_blank" rel="noopener noreferrer">Payer</a> : <small>{+new Date(i.ev.debut) > Date.now() ? 'sur place' : 'auprès de la trésorerie'}</small>}</span>
              </li>))}
          </ul>
        </section>
      )}

      {!cotisant && (
        <section className="es-pourquoi" aria-labelledby="t-pourquoi">
          <div>
            <p className="es-pourquoi-chiffre">−{pct} %</p>
            <h3 id="t-pourquoi">Avec la cotisation</h3>
            <p>30 € par mois, facultative : jusqu’à −{pct} % sur les sorties, les cours et les ateliers, pour vous et vos enfants mineurs. Seniors (à partir de {ageSenior} ans) : 10 € par mois, même remise. Une sortie à 20 € vous revient à {eur(prixCotisantDe(20, pct))}.</p>
            <p className="small">La cotisation ne donne pas droit à une aide du fonds : chaque aide est décidée sur dossier.</p>
            {!souhaite && <a className="btn o" href="/bienvenue?etape=participation">Je veux cotiser</a>}
          </div>
        </section>
      )}
      {valide && (cotisant || souhaite) && <CotisationChaqueMois p={p} />}

      <section aria-labelledby="t-releve">
        <p className="es-lab" id="t-releve">Mon relevé</p>
        {recus === null ? <p className="muted">…</p> : !recus.length ? (
          <div className="es-vide"><p>Aucun paiement pour l’instant. Chaque paiement vous donne un reçu numéroté, qui s’affiche ici.</p></div>
        ) : parMois.map(([m, lignes]) => (
          <div key={m} className="es-releve-mois">
            <h3>{m}</h3>
            <ul className="es-releve">
              {lignes.map((x) => (
                <li key={x.id} className={x.sens === 'remboursement' ? 'remb' : undefined}>
                  <span className="es-releve-jour">{fmtDate(x.created_at, { day: 'numeric' })}</span>
                  <span className="es-releve-txt"><b>{x.sens === 'remboursement' ? 'Remboursement · ' : ''}{OBJETS_PAIEMENT[x.objet] ?? x.objet}</b>
                    <small>Reçu {x.numero_recu} · {MOYENS[x.moyen] ?? x.moyen}{x.sens === 'remboursement' && x.note ? ` · ${x.note}` : ''}</small></span>
                  <span className="es-releve-mt">{x.sens === 'remboursement' ? '+ ' : ''}{eur(Number(x.montant))}</span>
                </li>))}
            </ul>
          </div>))}
      </section>

      {p.charte_signee_le && <PayerPourUnProche p={p} />}
      <FaireUnDon />
      <div className="es-info"><span>Avantages chez les partenaires</span><b>Bientôt</b><p>Les commerces et partenaires de la maison arrivent : vous présenterez simplement votre carte.</p></div>
      {!valide && <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => aller('carte')}>Voir ma carte</button>}
    </div>
  );
}

/* ================================================================ Agenda : activités des pôles (components/activites/AgendaActivites.tsx) */
function Agenda({ p, aller }: { p: R; aller: Aller }) {
  return <AgendaActivites p={p} aller={aller} />;
}

/* ================================================================ Demandes */
const MOTIFS: Record<string, string[]> = {
  demarches: ['Retraite', 'CAF', 'Logement', 'Impôts', 'Banque', 'Assurance', 'Courrier à comprendre', 'Papiers français', 'Papiers sénégalais', 'Biens au Sénégal', 'Autre chose'],
  sante: ['Hospitalisation', 'Maladie', 'Deuil', 'Besoin de présence', 'Visite à un parent', 'Autre chose'],
  emploi: ['Trouver un stage', 'Trouver un emploi', 'Préparer un entretien', 'Faire mon CV', 'Autre chose'],
  projet: ['Créer mon entreprise', 'Choisir un statut', 'Monter un dossier de financement', 'Autre chose'],
  jeunesse: ['Orientation', 'Programme citoyen', 'Voyage Sénégal 2027', 'Cours du soir', 'Autre chose'],
  famille: ['Fonder un foyer', 'Naissance', 'Baptême', 'Mariage', 'Célébration', 'Autre chose'],
  culture: ['Apprendre le joola', 'Histoire de ma famille', 'Récits des anciens', 'Autre chose'],
  village: ['Séjour au pays', 'Projet au village', 'Autre chose'],
  adhesion: ['Ma carte', 'Ma cotisation', 'Payer pour un parent', 'Une question', 'Autre chose'],
};
const MODES = [['appel', 'Par téléphone'], ['message', 'Par message (SMS, WhatsApp)'], ['email', 'Par e-mail']];
const CRENEAUX = ['Le matin', 'L’après-midi', 'Le soir', 'Le week-end'];
const FRISE = ['nouvelle', 'prise_en_charge', 'en_cours', 'resolue'];
const nomPole = (id?: string | null) => POLES.find((x) => x.id === id)?.nom ?? 'concerné';

function Demandes({ p, valide, aller, extra }: { p: R; valide: boolean; aller: Aller; extra: R }) {
  const sb = createClient();
  const [services, setServices] = useState<R[]>(SERVICES as R[]);
  const [liste, setListe] = useState<R[] | null>(null);
  const [vue, setVue] = useState<'liste' | 'nouvelle' | 'detail'>(extra.service || extra.nouvelle ? 'nouvelle' : extra.voir ? 'detail' : 'liste');
  const [voir, setVoir] = useState<string | null>(extra.voir ?? null);
  const [depart, setDepart] = useState<{ service?: string; motif?: string; offre?: R }>({ service: extra.service, motif: extra.motif });
  // Sans carte : le service demandé (tuile de l'accueil, lien du site public) s'ouvre en feuille explicative
  const [decouvrir, setDecouvrir] = useState<R | null>(() => (!valide && extra.service ? (SERVICES as R[]).find((x) => x.id === extra.service) ?? null : null));
  const charger = useCallback(() => {
    sb.from('services').select('*').order('ordre').then(({ data }) => { if (data?.length) setServices(data); });
    lireMesDemandes(sb, p.id, 'id,service_id,pole_id,objet,motif,reponses,description,statut,urgente,sante,referent_id,created_at,updated_at,recherche,secteurs,pour_personne_id,auteur_id')
      .then(setListe);
  }, [sb, p.id]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [vue]);

  if (!valide) return (
    <div className="es-pile">
      <div className="es-titre"><h2>Demandes d’accompagnement</h2></div>
      <BandeauCarte aller={aller} />
      <Urgence compact />
      <p className="es-lab" style={{ margin: 0 }}>Touchez un service pour savoir ce qu’il fait pour vous</p>
      <div className="es-services" aria-label="Les neuf services">{services.map((s) => (
        <button key={s.id} type="button" className="tuile es-service verrou" aria-haspopup="dialog" onClick={() => setDecouvrir(s)}>
          <Picto n={pictoService(s.id)} /><b>{s.nom}</b><span>{s.description}</span>
          <span className="pastille att es-requise">Carte requise</span></button>))}</div>
      <div className="panneau" style={{ display: 'grid', gap: 14 }}>
        <span className="es-lab" style={{ margin: 0 }}><Picto n="cadenas" style={{ width: 22, height: 22, stroke: 'var(--bronze)', fill: 'none', strokeWidth: 1.9 }} />Avec la carte</span>
        <p style={{ margin: 0 }}>Avec la carte, vous pouvez demander un accompagnement dans nos neuf services, écrire dans les salons de la maison, profiter des prix membres et retrouver la famille dans le répertoire. 30 € par an.</p>
        <CommentPayer />
        <div className="es-actions"><button className="btn" onClick={() => aller('paiements')}>Activer ma carte</button><button className="btn o" onClick={() => aller('accompagne')}>Comment on vous accompagne</button></div>
      </div>
      {decouvrir && <FeuilleService s={decouvrir} aller={aller} fermer={() => setDecouvrir(null)} />}
    </div>
  );

  if (vue === 'nouvelle') return <NouvelleDemande key={`${depart.service}-${depart.motif}`} p={p} services={services} depart={depart.service} motifDepart={depart.motif} offre={depart.offre} pour={extra.pour} annuler={() => setVue('liste')}
    fini={(id) => { charger(); setVoir(id); setVue('detail'); }} />;

  const d = liste?.find((x) => x.id === voir);
  if (vue === 'detail' && d) return <DetailDemande p={p} d={d} services={services} actualiser={charger}
    retour={() => { if (location.hash.startsWith('#demandes/')) history.replaceState(null, '', '#demandes'); setVue('liste'); charger(); }} />;

  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Mes demandes</h2><p>Une question, un courrier, un projet, une épreuve : dites-le-nous, une personne de la maison vous recontacte.</p></div>
      <button className="btn xl" style={{ justifySelf: 'start' }} onClick={() => { setDepart({}); setVue('nouvelle'); }}><Picto n="plus" style={{ width: 24, height: 24, stroke: 'currentColor', fill: 'none', strokeWidth: 2.2 }} />Faire une demande</button>
      <Urgence compact />
      {liste === null ? <p className="muted">…</p> : liste.length ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {liste.map((x) => {
            const s = services.find((y) => y.id === x.service_id);
            return (
              <button key={x.id} className="es-dem" onClick={() => { setVoir(x.id); setVue('detail'); }}>
                <div className="es-dem-tete"><Picto n={pictoService(x.service_id)} /><div><b>{x.objet}</b><span>{s?.nom ?? 'Demande'}{x.pour_prenom ? ` · pour ${x.pour_prenom}` : ''} · envoyée le {fmtDate(x.created_at, { day: 'numeric', month: 'long' })}{x.urgente ? ' · urgente' : ''}</span></div></div>
                <Frise statut={x.statut} />
              </button>);
          })}
        </div>
      ) : (
        <div className="es-vide"><p>Vous n’avez pas encore fait de demande. Un courrier à comprendre, une question de retraite, un enfant qui cherche un stage ? Nous sommes là.</p>
          <button className="btn" onClick={() => { setDepart({}); setVue('nouvelle'); }}>Faire une demande</button></div>
      )}
      <button className="lien" style={{ justifySelf: 'start' }} onClick={() => aller('accompagne')}>Comment on vous accompagne →</button>
      <CoinEmploi p={p} demander={(service, motif, offre) => { setDepart({ service, motif, offre }); setVue('nouvelle'); }} />
    </div>
  );
}

/** Frise des statuts (mêmes mots que le back-office). Seule une demande résolue porte la coche finale ;
 *  une demande clôturée ou annulée l'affiche telle quelle, sans ✓. */
function Frise({ statut, annulee }: { statut: string; annulee?: boolean }) {
  const close = statut === 'close';
  const i = close || statut === 'resolue' ? 3 : Math.max(0, FRISE.indexOf(statut));
  const libFin = close ? (annulee ? 'Annulée' : STATUTS_DEMANDE.close) : STATUTS_DEMANDE.resolue;
  return (
    <ol className="es-frise" aria-label={`Étape : ${close ? libFin : STATUTS_DEMANDE[statut] ?? statut}`}>
      {FRISE.map((s, j) => (
        // Clôturée ou annulée : on ne coche pas des étapes qui n'ont peut-être pas eu lieu (seule « Nouvelle » est sûre)
        <li key={s} className={close ? (j === 0 ? 'fait' : j === 3 ? 'clos' : '') : j < i ? 'fait' : j === i ? (statut === 'resolue' ? 'fait' : 'ici') : ''} aria-current={j === i ? 'step' : undefined}>
          <i>{close ? (j === 0 ? '✓' : j === 3 ? '–' : '') : j < i || (j === 3 && statut === 'resolue') ? '✓' : ''}</i>{j === 3 ? libFin : STATUTS_DEMANDE[s]}</li>))}
    </ol>
  );
}

function NouvelleDemande({ p, services, depart, motifDepart, offre, pour, annuler, fini }: { p: R; services: R[]; depart?: string; motifDepart?: string; offre?: R; pour?: string; annuler: () => void; fini: (id: string) => void }) {
  const sb = createClient();
  const [etape, setEtape] = useState(depart ? 2 : 1);
  const [sens, setSens] = useState<'d' | 'g'>('d');
  const [f, setF] = useState({ service_id: depart ?? '', objet: offre ? `Offre de la famille : ${offre.titre}`.slice(0, 200) : motifDepart ?? '', motif: motifDepart ?? '', precisions: '', urgente: false as boolean | null,
    mode: p.telephone ? 'appel' : 'email', tel: p.telephone ?? '', email: p.email ?? '', creneaux: [] as string[] });
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [envoyee, setEnvoyee] = useState<string | null>(null);
  // Demande pour un parent dont je suis référent (ses autres référents la suivent aussi)
  const [proches, setProches] = useState<R[]>([]);
  const [pourQui, setPourQui] = useState<string>(pour ?? '');
  const [pourAutre, setPourAutre] = useState(''); // « Un autre proche (précisez) » : prénom et lien, en texte
  const [accord, setAccord] = useState(false);    // santé : accord explicite avant les questions
  const [pieceDepot, setPieceDepot] = useState<File | null>(null); // pièce « au dépôt » (photo du courrier, CV)
  // Coordonnées déjà connues : l'étape « Comment vous joindre ? » ne s'ouvre que pour les changer
  const contactConnu = !!(p.telephone || p.email);
  const [contactOuvert, setContactOuvert] = useState(!contactConnu);
  useEffect(() => { sb.rpc('mes_proches_suivis').then(({ data }) => setProches(((data as R[]) ?? []).filter((x) => x.referent && !x.decede))); }, [sb]);
  // Mes enfants (même sans l'application) : stage, emploi, orientation, c'est souvent le parent qui fait la demande
  const [enfants, setEnfants] = useState<R[]>([]);
  useEffect(() => { sb.rpc('mes_enfants').then(({ data }) => setEnfants(((data as R[]) ?? []).map((x) => ({ ...x, personne_id: x.id, enfant: true })))); }, [sb]);
  const [recherche, setRecherche] = useState<Recherche>(() => rechercheVide());
  const [avert, setAvert] = useState('');
  // « Pour qui ? » : moi, mes proches suivis, mes enfants, ou un autre proche (BACKOFFICE_CONTRAT §6.2)
  const pourEnfants = ['emploi', 'jeunesse', 'demarches', 'sante', 'culture'].includes(f.service_id);
  const pourListe = [...(pourEnfants ? enfants : []), ...proches.filter((x) => !enfants.some((e) => e.personne_id === x.personne_id) || !pourEnfants)];
  const procheChoisi = pourListe.find((x) => x.personne_id === pourQui);
  const pourUnAutre = pourEnfants && pourQui === 'autre';
  const blocEmploi = estRechercheEmploi(f.service_id, f.motif);
  // Le type suit le motif et la personne : « Trouver un stage » pour un enfant de 14 ans → stage de 3e
  const enfantChoisi = enfants.find((x) => x.personne_id === pourQui);
  useEffect(() => {
    if (!blocEmploi) return;
    const a = enfantChoisi?.age as number | undefined;
    const t = offre?.type ?? (/stage/i.test(f.motif) ? (a != null && a < 16 ? 'stage_observation' : 'stage')
      : /emploi/i.test(f.motif) ? (a != null && a < 18 ? 'job' : enfantChoisi ? typeSelonAge(a) : 'emploi') : null);
    if (t) setRecherche((rr) => (rr.type === t ? rr : { ...rr, type: t }));
  }, [blocEmploi, f.motif, enfantChoisi, offre]);
  const nomProche = (x: R) => (x.prenom ? x.prenom.charAt(0).toUpperCase() + x.prenom.slice(1) : 'mon proche');
  const objetRef = useRef<HTMLInputElement>(null);
  // Guides d'accompagnement : motifs proposés et questions posées tout de suite à la famille (sans guide : comme avant)
  const [guides, setGuides] = useState<Guide[]>([]);
  const [valeurs, setValeurs] = useState<Valeurs>({});
  useEffect(() => {
    let fini = false;
    sb.from('guides').select(COLONNES_GUIDE).eq('actif', true).order('ordre').then(({ data, error }) => { if (!fini && !error && Array.isArray(data)) setGuides(data.map(lireGuide)); });
    return () => { fini = true; };
  }, [sb]);
  const guideBrut = guidePour(guides, f.service_id, f.motif);
  // « Est-ce urgent ? » seulement pour les motifs qui peuvent l'être (santé, deuil, logement, présence, danger, expulsion)
  const urgenceDemandee = demandeUrgence(guideBrut, f.service_id, f.motif);
  // Rien n'est demandé deux fois : « Pour qui ? », l'urgence, le mode de réponse… sont déjà dans le formulaire ;
  // le bloc « recherche » (emploi) pose déjà le type, le métier, les dates, le CV et la lettre.
  const guide = guideBrut ? { ...guideBrut, questions: guideBrut.questions.filter((q) => !questionEnDouble(guideBrut, q) && !(blocEmploi && questionDuBlocRecherche(q))) } : undefined;
  // Ce que la maison sait déjà (profil, fiche du proche, enfants) : montré, pas redemandé
  const connus = valeursConnues(guide, { p, proche: procheChoisi, autre: pourUnAutre, enfants });
  const s = services.find((x) => x.id === f.service_id);
  const confidentiel = !!s?.confidentiel || f.service_id === 'sante';
  // Santé : accord explicite (case non cochée) avant les questions ; texte de la base, sinon le même texte par défaut
  const texteAccord = confidentiel && guide && guide.questions.length ? (guide.accord ?? ACCORD_SANTE) : null;
  const questionsOuvertes = !texteAccord || accord;
  const reponses = questionsOuvertes ? { ...reponsesConnues(guide, valeurs, connus), ...reponsesLisibles(guide ? { ...guide, questions: guide.questions.filter((q) => questionVisible(q, valeurs)) } : undefined, valeurs) } : {};
  if (pourUnAutre && pourAutre.trim()) reponses.pour_qui = `Un autre proche : ${pourAutre.trim()}`.slice(0, 200);
  const paires = pairesReponses(reponses, guide);
  // Pièce attendue dès le dépôt (courrier à comprendre, CV) : bouton visible sous les questions
  const pieces = piecesDuMotif(guideBrut, f.service_id, f.motif);
  const natureDepot = !blocEmploi && pieces.mode === 'au_depot' ? (pieces.types[0] ?? 'autre') : null;
  const pas = (n: number) => { setErr(''); setSens(n > etape ? 'd' : 'g'); setEtape(n); window.scrollTo({ top: 0 }); };
  // Depuis la vérification, « Revenir » saute l'étape des coordonnées quand elle n'a pas été ouverte
  const precedente = etape === 4 && contactConnu && !contactOuvert ? 2 : etape - 1;

  const suite2 = () => {
    // « En une phrase » n'est demandé que si aucun motif n'est choisi (« Autre chose »)
    if (!f.motif && !f.objet.trim()) { setErr('Dites-nous en quelques mots de quoi il s’agit (touchez un motif ou écrivez).'); objetRef.current?.focus(); return; }
    if (pourUnAutre && !pourAutre.trim()) return setErr('Dites-nous pour qui est la demande (prénom et lien, par exemple « ma tante Awa »).');
    if (texteAccord && !accord && Object.values(valeurs).some((v) => (Array.isArray(v) ? v.length : String(v ?? '').trim()))) return setErr('Cochez la case d’accord pour envoyer vos réponses, ou effacez-les.');
    pas(contactConnu && !contactOuvert ? 4 : 3);
  };
  const suite3 = () => {
    if ((f.mode === 'appel' || f.mode === 'message') && f.tel.replace(/\D/g, '').length < 9) return setErr('Indiquez un numéro de téléphone pour qu’on vous rappelle.');
    if (f.mode === 'email' && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return setErr('Indiquez une adresse e-mail valide.');
    pas(4);
  };
  const joindre = `${MODES.find((m) => m[0] === f.mode)?.[1]}${f.mode === 'email' ? ` : ${f.email.trim()}` : ` : ${f.tel.trim()}`}${f.creneaux.length ? `, de préférence ${f.creneaux.join(', ').toLowerCase()}` : ''}`;

  const envoyer = async () => {
    setErr(''); setEnvoi(true);
    const description = [f.precisions.trim(), `— Pour me recontacter : ${joindre}.`].filter(Boolean).join('\n\n');
    const ligne: R = { service_id: f.service_id, objet: (f.objet.trim() || f.motif).slice(0, 200), description, urgente: urgenceDemandee && !!f.urgente };
    if (f.motif) ligne.motif = f.motif.slice(0, 80);
    if (procheChoisi) ligne.pour_personne_id = procheChoisi.personne_id;
    if (Object.keys(reponses).length) ligne.reponses = reponses;
    // Date de l'accord santé : seulement quand la base a la colonne (guides.accord lu = migration passée)
    if (texteAccord && accord && guide?.accord !== undefined) ligne.accord_sante_le = new Date().toISOString();
    if (blocEmploi) { ligne.recherche = rechercheEnBase(recherche); ligne.secteurs = recherche.secteurs; }
    if (offre?.id) ligne.offre_id = offre.id;
    const { data, error } = await sb.from('demandes').insert(ligne).select('id').single();
    if (!error && data?.id && (blocEmploi || (natureDepot && pieceDepot))) {
      const ennuis = (await Promise.all(blocEmploi
        ? [recherche.cv && deposerPiece(data.id, 'cv', recherche.cv), recherche.lettre && deposerPiece(data.id, 'lettre', recherche.lettre)]
        : [pieceDepot && natureDepot && deposerPiece(data.id, natureDepot, pieceDepot)])).filter(Boolean);
      if (ennuis.length) setAvert(`${ennuis.join(' ')} Vous pourrez l’ajouter depuis le suivi de la demande.`);
    }
    setEnvoi(false);
    // La base donne la vraie raison d'un refus (charte, carte expirée le…, personne non suivie) : on l'affiche telle quelle
    if (error && (error as R).hint === 'dk_demande_refusee' && error.message) return setErr(error.message);
    if (error) return setErr(/row-level security|permission denied/i.test(error.message ?? '') || error.code === '42501'
      ? 'La demande n’est pas partie : votre carte doit être active et la charte signée. Si c’est le cas, appelez-nous, nous la saisissons avec vous.'
      : 'La demande n’est pas partie. Vérifiez votre connexion et réessayez. Si cela continue, appelez-nous.');
    setEnvoyee(data?.id ?? '');
  };

  if (envoyee !== null) return (
    <div className="es-pile">
      <div className="es-envoye">
        <svg viewBox="0 0 120 120" aria-hidden="true"><g className="env"><rect x="22" y="34" width="76" height="52" rx="6" /><path d="M22 40l38 26 38-26" /></g><path d="M38 100h44" /></svg>
        <h2 style={{ fontSize: 'clamp(32px,5vw,44px)' }}>Votre demande est bien partie</h2>
        <p style={{ margin: 0, maxWidth: '52ch' }}>Elle est arrivée au pôle {nomPole(s?.pole_id)}. Une personne de la maison vous recontacte {f.mode === 'email' ? 'par e-mail' : f.mode === 'message' ? 'par message' : 'par téléphone'}. Vous suivez tout ici, et la cloche en haut de l’écran vous prévient quand elle avance.</p>
        {avert && <p className="erreur" style={{ margin: 0 }}>{avert}</p>}
        {urgenceDemandee && f.urgente && <p style={{ margin: 0 }}><b>C’est urgent ?</b> Pour un décès ou une hospitalisation, appelez aussi le <a href={URGENCE_TEL}>{URGENCE}</a>.</p>}
      </div>
      <Frise statut="nouvelle" />
      <div className="panneau"><p className="es-lab">Ce qui va se passer</p><ol className="es-etapes4 clair">{ETAPES_ACCOMP.map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol></div>
      <div className="es-actions"><button className="btn xl" onClick={() => fini(envoyee)}>Suivre ma demande</button></div>
    </div>
  );

  return (
    <div className="es-pile es-assistant">
      <div className="es-assistant-tete">
        <div className="haut"><button className="lien" onClick={() => (etape === 1 ? annuler() : pas(precedente))}>← {etape === 1 ? 'Mes demandes' : 'Revenir'}</button><span>Étape {etape} sur 4</span></div>
        <div className="es-progres" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={etape}><i style={{ width: `${etape * 25}%` }} /></div>
      </div>

      <div key={etape} className="es-vue es-pile" data-sens={sens}>
        {etape === 1 && (<>
          <Urgence compact />
          <h2>Pour quoi avez-vous besoin de nous ?</h2>
          <div className="es-services" role="radiogroup" aria-label="Le service">
            {services.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={f.service_id === x.id} className="tuile es-service"
                onClick={() => { if (f.service_id !== x.id) setValeurs({}); setF({ ...f, service_id: x.id, objet: f.service_id === x.id ? f.objet : '', motif: f.service_id === x.id ? f.motif : '' }); setSens('d'); setEtape(2); window.scrollTo({ top: 0 }); }}>
                <Picto n={pictoService(x.id)} /><b>{x.nom}</b><span>{x.description}</span>
                {(x.confidentiel || x.id === 'sante') && <span className="conf">Confidentiel</span>}</button>))}
          </div>
          <p className="muted" style={{ margin: 0 }}>Pas sûr ? Choisissez le plus proche, nous transmettrons au bon pôle.</p>
        </>)}

        {etape === 2 && (<>
          <div className="es-titre"><span className="es-lab" style={{ margin: 0 }}>{s?.nom}</span><h2>Expliquez-nous</h2><p>Quelques mots suffisent. Vous pourrez en dire plus à la personne qui vous recontacte.</p></div>
          {confidentiel && <div className="es-conf"><Picto n="cadenas" />Cette demande est confidentielle. Seules les personnes du pôle Solidarité qui suivent votre demande la lisent.</div>}
          {(pourListe.length > 0 || pourEnfants) && (
            <div className="champ"><span>Pour qui ?</span>
              <div className="puces" role="radiogroup" aria-label="Pour qui">
                <button type="button" role="radio" className="puce-choix" aria-checked={!pourQui} onClick={() => setPourQui('')}>Pour moi</button>
                {pourListe.map((x) => <button key={x.personne_id} type="button" role="radio" className="puce-choix" aria-checked={pourQui === x.personne_id}
                  onClick={() => setPourQui(x.personne_id)}>Pour {nomProche(x)}{x.enfant && x.age != null ? ` (${x.age} ans)` : ''}</button>)}
                {pourEnfants && <button type="button" role="radio" className="puce-choix" aria-checked={pourUnAutre} onClick={() => setPourQui('autre')}>Un autre proche</button>}
              </div>
              {pourUnAutre && <label className="champ" style={{ marginTop: 8 }}><span>Pour qui ? (prénom et lien)</span>
                <input className="input" value={pourAutre} maxLength={120} onChange={(e) => setPourAutre(e.target.value)} placeholder="Exemple : ma tante Awa" /></label>}
              {procheChoisi?.enfant && <small>Vous suivez la demande pour {nomProche(procheChoisi)}, même s’il n’a pas l’application.</small>}
              {procheChoisi && !procheChoisi.enfant && <small>{confidentiel ? 'Demande confidentielle : vous seul la suivez.' : `Les autres référents de ${nomProche(procheChoisi)} la suivent aussi, et les rapports arrivent dans « Suivi de mes proches ».`}</small>}</div>
          )}
          <div className="champ"><span>De quoi s’agit-il ?</span>
            <div className="puces">{motifsDuService(guides, f.service_id, MOTIFS[f.service_id] ?? []).map((m) => (
              <button key={m} type="button" className="puce-choix" aria-pressed={m !== 'Autre chose' && f.motif === m}
                onClick={() => { if (m === 'Autre chose') { setF({ ...f, objet: offre ? f.objet : '', motif: '' }); setTimeout(() => objetRef.current?.focus(), 30); } else setF({ ...f, objet: f.objet === f.motif ? '' : f.objet, motif: m }); }}>{m}</button>))}</div></div>
          {/* Le motif dit déjà de quoi il s'agit : « En une phrase » seulement pour « Autre chose » */}
          {!f.motif && <label className="champ"><span>En une phrase</span>
            <input ref={objetRef} className="input" value={f.objet} maxLength={200} onChange={(e) => setF({ ...f, objet: e.target.value })}
              placeholder={confidentiel ? 'Exemple : j’aimerais une visite pour ma mère' : 'Exemple : je n’ai pas reçu ma retraite de mars'} aria-invalid={!!err && !f.objet.trim()} /></label>}
          {offre && <div className="es-conf" style={{ borderColor: 'var(--bronze)' }}><Picto n="emploi" />Pour l’offre de la famille : <b>{offre.titre}</b>{offre.structure ? ` (${offre.structure})` : ''}. Le pôle fait le lien avec le membre qui la propose.</div>}
          {blocEmploi && <BlocRecherche r={recherche} changer={setRecherche} prenom={procheChoisi ? nomProche(procheChoisi) : undefined} />}
          {texteAccord && (
            <label className="gd-accord"><input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
              <span>{texteAccord}<small style={{ display: 'block', marginTop: 4 }}>{accord ? 'Merci. Les questions sont ci-dessous, toutes facultatives.' : 'Les quelques questions s’affichent quand vous cochez. Vous pouvez aussi ne rien cocher et tout dire à l’appel.'}</small></span></label>)}
          {guide && questionsOuvertes && <QuestionsGuide guide={guide} valeurs={valeurs} changer={setValeurs} connus={connus} />}
          {natureDepot && (
            <div className="champ"><span>{natureDepot === 'cv' ? 'Votre CV (facultatif)' : 'Une photo du courrier (facultatif)'}</span>
              {pieceDepot ? (
                <span className="em-fichier-choisi"><b>{pieceDepot.name}</b>
                  <button type="button" className="lien" onClick={() => setPieceDepot(null)}>Retirer</button></span>
              ) : (
                <label className="btn o sm" style={{ justifySelf: 'start' }}>{natureDepot === 'cv' ? 'Joindre votre CV' : 'Joindre une photo du courrier'}
                  <input type="file" className="sr" accept={natureDepot === 'cv' ? 'image/*,application/pdf,.doc,.docx' : 'image/*,application/pdf'}
                    onChange={(e) => { const fi = e.target.files?.[0] ?? null; e.target.value = ''; if (fi) setPieceDepot(fi); }} /></label>)}
              <small>{natureDepot === 'cv' ? 'PDF, Word ou photo, 10 Mo au plus. Seuls vous et la personne qui suit la demande le voient.' : 'Masquez les numéros (sécurité sociale, allocataire, compte) avant la photo. Photo ou PDF, 10 Mo au plus.'}</small></div>)}
          <label className="champ"><span>Précisions (facultatif)</span>
            <textarea className="input" value={f.precisions} onChange={(e) => setF({ ...f, precisions: e.target.value })}
              placeholder={confidentiel ? 'Ce dont vous avez besoin concrètement (sans détail médical)' : 'Ce qui s’est passé, les dates, ce que vous avez déjà essayé…'} />
            <small>Sur téléphone, vous pouvez dicter avec le micro du clavier.</small></label>
          {urgenceDemandee && <div className="champ"><span>Est-ce urgent ?</span>
            <div className="tuiles petites" role="radiogroup">
              <button type="button" role="radio" className="tuile" aria-checked={f.urgente === true} onClick={() => setF({ ...f, urgente: true })}><b>Oui, c’est urgent</b><span>Ça ne peut pas attendre quelques jours</span></button>
              <button type="button" role="radio" className="tuile" aria-checked={f.urgente === false} onClick={() => setF({ ...f, urgente: false })}><b>Ça peut attendre</b><span>Quelques jours, c’est possible</span></button>
            </div>
            {f.urgente && <small>Pour un décès ou une hospitalisation, appelez tout de suite le <a href={URGENCE_TEL}>{URGENCE}</a>.</small>}</div>}
        </>)}

        {etape === 3 && (<>
          <div className="es-titre"><h2>Comment vous joindre ?</h2><p>Nous avons repris vos coordonnées : vérifiez-les.</p></div>
          <div className="champ"><span>Je préfère être recontacté…</span>
            <div className="tuiles petites" role="radiogroup">{MODES.map(([k, l]) => (
              <button key={k} type="button" role="radio" className="tuile" aria-checked={f.mode === k} onClick={() => setF({ ...f, mode: k })}><b>{l}</b></button>))}</div></div>
          {f.mode !== 'email'
            ? <label className="champ"><span>Mon numéro de téléphone</span><input className="input" type="tel" inputMode="tel" autoComplete="tel" value={f.tel} onChange={(e) => setF({ ...f, tel: e.target.value })} /></label>
            : <label className="champ"><span>Mon adresse e-mail</span><input className="input" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>}
          <div className="champ"><span>Plutôt… (facultatif)</span>
            <div className="puces">{CRENEAUX.map((c) => (
              <button key={c} type="button" className="puce-choix" aria-pressed={f.creneaux.includes(c)}
                onClick={() => setF({ ...f, creneaux: f.creneaux.includes(c) ? f.creneaux.filter((x) => x !== c) : [...f.creneaux, c] })}>{c}</button>))}</div></div>
        </>)}

        {etape === 4 && (<>
          <div className="es-titre"><h2>Vérifiez et envoyez</h2></div>
          <div className="es-recap">
            <div><span>Service</span>{s?.nom}{confidentiel ? ' · confidentiel' : ''}</div>
            {procheChoisi && <div><span>Pour</span>{nomProche(procheChoisi)} {procheChoisi.nom ?? ''}</div>}
            {pourUnAutre && pourAutre.trim() && <div><span>Pour</span>{pourAutre.trim()}</div>}
            <div><span>Objet</span>{f.objet.trim() || f.motif}</div>
            {blocEmploi && <div><span>La recherche</span>{[libType(recherche.type), recherche.metier, recherche.ville].filter(Boolean).join(' · ')}{(recherche.cv || recherche.lettre) ? ` · joints : ${[recherche.cv && 'CV', recherche.lettre && 'lettre'].filter(Boolean).join(' et ')}` : ''}</div>}
            {paires.length > 0 && <div><span>Vos réponses</span><ul className="gd-recap">{paires.map(([q, r]) => <li key={q}><span>{q}</span><b>{r}</b></li>)}</ul></div>}
            {f.precisions.trim() && <div><span>Précisions</span><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{f.precisions.trim()}</p></div>}
            {natureDepot && pieceDepot && <div><span>Pièce jointe</span>{pieceDepot.name}</div>}
            {urgenceDemandee && f.urgente && <div><span>Urgent</span>Oui</div>}
            <div><span>Pour me recontacter</span>{joindre}{' '}<button type="button" className="lien" onClick={() => { setContactOuvert(true); pas(3); }}>Modifier</button></div>
          </div>
          <div className="panneau"><p className="es-lab">Ce qui va se passer</p>
            <ol className="es-etapes4 clair">{ETAPES_ACCOMP.map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol>
            <p className="muted" style={{ margin: '14px 0 0' }}>Nous informons, orientons, mettons en relation et accompagnons.{/deuil/i.test(f.motif) ? '' : ' Une demande d’accompagnement est un service, pas une aide financière.'}</p></div>
        </>)}
      </div>

      <p className="erreur" role="alert">{err}</p>
      {etape > 1 && (
        <div className="es-pied colle">
          <button className="btn o" onClick={() => pas(precedente)}>Revenir</button>
          {etape === 2 && <button className="btn" onClick={suite2}>Continuer</button>}
          {etape === 3 && <button className="btn" onClick={suite3}>Continuer</button>}
          {etape === 4 && <button className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer ma demande'}</button>}
        </div>
      )}
    </div>
  );
}

type Suivi = { referent_prenom: string | null; pole_nom: string | null; statut: string | null; delai_texte: string | null; en_retard: boolean | null };
const OUVERTE = (statut?: string) => statut === 'nouvelle' || statut === 'prise_en_charge' || statut === 'en_cours';

/** Bandeau « [Prénom] (pôle X) suit votre demande · réponse sous … » (suivi_demande). */
function BandeauSuivi({ s, statut }: { s: Suivi; statut: string }) {
  const pole = s.pole_nom ? (/^p[ôo]le\b/i.test(s.pole_nom) ? s.pole_nom.replace(/^P/, 'p') : `pôle ${s.pole_nom}`) : 'pôle concerné';
  const delai = (s.delai_texte ?? '').trim().replace(/^réponse\s+/i, '');
  const qui = s.referent_prenom ? <><b>{s.referent_prenom}</b> ({pole}) suit votre demande</> : <>Le <b>{pole}</b> a bien votre demande</>;
  return (
    <div className={`dm-suivi${s.en_retard ? ' retard' : ''}`} role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      <div style={{ display: 'grid', gap: 4 }}>
        <p>{qui}{OUVERTE(statut) && delai ? <> · réponse {delai}</> : null}.</p>
        {OUVERTE(statut) && s.en_retard && <p>La réponse tarde un peu. Vous pouvez relancer l’équipe avec le bouton « Relancer » ci-dessous.</p>}
      </div>
    </div>
  );
}

const ACTIONS_FAMILLE: Record<'reglee' | 'relancer' | 'annuler', { bouton: string; question: string; oui: string; fait: string }> = {
  reglee: { bouton: 'C’est réglé', question: 'Votre souci est réglé ? La demande sera marquée comme terminée et l’équipe en sera prévenue.', oui: 'Oui, c’est réglé', fait: 'Merci ! Votre demande est marquée comme réglée. L’équipe est prévenue.' },
  relancer: { bouton: 'Relancer', question: 'L’équipe reçoit un rappel pour votre demande. Vous pouvez relancer une fois tous les deux jours.', oui: 'Envoyer la relance', fait: 'Votre relance est partie : l’équipe est prévenue.' },
  annuler: { bouton: 'Annuler ma demande', question: 'Vous n’avez plus besoin de cette aide ? La demande sera fermée et l’équipe prévenue. Vous pourrez en faire une nouvelle à tout moment.', oui: 'Oui, annuler la demande', fait: 'Votre demande est annulée. L’équipe est prévenue.' },
};

/** Boutons de la famille : C'est réglé, Relancer, Annuler (famille_demande), avec une confirmation douce. */
function ActionsFamille({ d, fait }: { d: R; fait: (message: string) => void }) {
  const sb = createClient();
  const [action, setAction] = useState<keyof typeof ACTIONS_FAMILLE | null>(null);
  const [mot, setMot] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const confirmer = async () => {
    if (!action) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('famille_demande', { p_id: d.id, p_action: action, p_message: mot.trim() || null });
    setEnvoi(false);
    if (error) {
      setErr(action === 'relancer' && /48|déjà|deja|trop t[ôo]t|attend/i.test(error.message ?? '')
        ? 'Vous avez déjà relancé il y a moins de deux jours. L’équipe a bien votre rappel ; vous pourrez relancer de nouveau ensuite.'
        : messageErreur(error));
      return;
    }
    const message = ACTIONS_FAMILLE[action].fait;
    setAction(null); setMot('');
    fait(message); // le message est affiché par le détail : il reste visible même si la demande se ferme
  };
  return (
    <div className="panneau dm-actions">
      <p className="es-lab">Où en êtes-vous ?</p>
      {!action ? (
        <div className="es-actions" style={{ marginTop: 0 }}>
          <button type="button" className="btn o sm" onClick={() => setAction('reglee')}>{ACTIONS_FAMILLE.reglee.bouton}</button>
          <button type="button" className="btn o sm" onClick={() => setAction('relancer')}>{ACTIONS_FAMILLE.relancer.bouton}</button>
          <button type="button" className="lien" onClick={() => setAction('annuler')}>{ACTIONS_FAMILLE.annuler.bouton}</button>
        </div>
      ) : (
        <div className="dm-confirme" role="group" aria-label={ACTIONS_FAMILLE[action].bouton}>
          <p>{ACTIONS_FAMILLE[action].question}</p>
          <label className="champ"><span>Un mot pour l’équipe (facultatif)</span>
            <textarea className="input" style={{ minHeight: 90 }} value={mot} maxLength={1000} onChange={(e) => setMot(e.target.value)} /></label>
          <div className="es-actions" style={{ marginTop: 0 }}>
            <button type="button" className="btn sm" disabled={envoi} onClick={confirmer}>{envoi ? 'Envoi…' : ACTIONS_FAMILLE[action].oui}</button>
            <button type="button" className="btn o sm" disabled={envoi} onClick={() => { setAction(null); setErr(''); }}>Non, revenir</button>
          </div>
        </div>
      )}
      <p className="erreur" role="alert">{err}</p>
    </div>
  );
}

function DetailDemande({ p, d, services, retour, actualiser }: { p: R; d: R; services: R[]; retour: () => void; actualiser: () => void }) {
  const sb = createClient();
  // Qui suit la demande, le délai de réponse annoncé, le retard (suivi_demande) ; sans réponse de la base : pas de bandeau
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  const chargerSuivi = useCallback(() => {
    sb.rpc('suivi_demande', { p_id: d.id }).then(({ data, error }) => {
      if (error || !data) { setSuivi(null); return; }
      setSuivi(((Array.isArray(data) ? data[0] : data) as Suivi | undefined) ?? null);
    });
  }, [sb, d.id]);
  useEffect(() => { chargerSuivi(); }, [chargerSuivi, d.statut, d.referent_id]);
  const [resultat, setResultat] = useState('');
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState(''); const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [avis, setAvis] = useState(false);
  const s = services.find((x) => x.id === d.service_id);
  // Guide du motif : libellés des réponses et mode des pièces jointes (guides.pieces)
  const [guideD, setGuideD] = useState<Guide | undefined>();
  const aReponses = !!d.reponses && typeof d.reponses === 'object' && Object.keys(d.reponses).length > 0;
  useEffect(() => {
    if (!d.service_id || !(d.motif || d.objet)) return;
    let fini = false;
    sb.from('guides').select(COLONNES_GUIDE).eq('service_id', d.service_id).then(({ data }) => {
      if (!fini && Array.isArray(data)) setGuideD(data.map(lireGuide).find((g) => memeMotif(g.motif, d.motif || d.objet)));
    });
    return () => { fini = true; };
  }, [sb, d.service_id, d.motif, d.objet]);
  const piecesD = piecesDuMotif(guideD, d.service_id, d.motif || d.objet);
  const vosReponses = aReponses ? pairesReponses(d.reponses, guideD) : [];
  const [prenomPour, setPrenomPour] = useState('');
  useEffect(() => {
    if (!d.pour_personne_id) return;
    sb.from('personnes').select('prenom').eq('id', d.pour_personne_id).maybeSingle().then(({ data }) => { const x = (data?.prenom as string | undefined)?.trim(); if (x) setPrenomPour(x.charAt(0).toUpperCase() + x.slice(1)); });
  }, [sb, d.pour_personne_id]);
  useEffect(() => {
    sb.from('demande_messages').select('id,auteur_id,auteur_nom,contenu,created_at').eq('demande_id', d.id).eq('interne', false).order('created_at')
      .then(({ data }) => setMsgs(data ?? []));
    const ch = sb.channel(`dm-${d.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'demande_messages', filter: `demande_id=eq.${d.id}` },
      (pl: any) => { if (!pl.new.interne) setMsgs((m) => (m.some((x) => x.id === pl.new.id) ? m : [...m, pl.new])); }).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, d.id]);
  const ecrire = async (contenu: string) => {
    setErr(''); if (!contenu.trim()) return false;
    setEnvoi(true);
    const { data, error } = await sb.from('demande_messages').insert({ demande_id: d.id, contenu: contenu.trim() }).select('id,auteur_id,auteur_nom,contenu,created_at').single();
    setEnvoi(false);
    if (error) { setErr('Le message n’est pas parti. Réessayez.'); return false; }
    if (data) setMsgs((m) => (m.some((x) => x.id === data.id) ? m : [...m, data]));
    return true;
  };
  const referent = d.referent_id ? (msgs.find((m) => m.auteur_id === d.referent_id)?.auteur_nom ?? suivi?.referent_prenom ?? null) : null;
  // Annulée par la famille : la base passe la demande en « close » et écrit ce message dans le fil
  const annulee = d.statut === 'close' && msgs.some((m) => typeof m.contenu === 'string' && m.contenu.startsWith('La famille a annulé la demande'));
  const aide: Record<string, string> = {
    nouvelle: `Votre demande est bien arrivée au pôle ${nomPole(d.pole_id ?? s?.pole_id)}. Une personne va la prendre en charge.`,
    prise_en_charge: `${referent ? referent.split(' ')[0] : 'Votre accompagnant'} s’occupe de votre demande et va vous recontacter.`,
    en_cours: 'Nous avançons avec vous. Les échanges apparaissent ci-dessous.',
    resolue: 'Cette demande est résolue. Cette aide vous a-t-elle servi ? Votre réponse compte.',
    close: annulee ? 'Vous avez annulé cette demande. Vous pouvez en faire une nouvelle à tout moment.' : 'Cette demande est clôturée. Si le besoin revient, faites une nouvelle demande.',
  };
  // « L'aide a-t-elle servi ? » seulement pour une demande résolue (jamais après une annulation ou une clôture)
  const fini = d.statut === 'resolue';
  const dejaAvis = avis || msgs.some((m) => m.auteur_id === p.id && m.contenu.startsWith('Mon retour :'));
  return (
    <div className="es-pile">
      <button className="lien" style={{ justifySelf: 'start' }} onClick={retour}>← Mes demandes</button>
      <div className="es-dem-tete" style={{ display: 'flex', gap: 14 }}><Picto n={pictoService(d.service_id)} style={{ width: 44, height: 44, stroke: 'var(--bronze)', fill: 'none', strokeWidth: 1.8 }} />
        <div className="es-titre" style={{ gap: 4 }}><span className="es-lab" style={{ margin: 0 }}>{s?.nom}{d.urgente ? ' · urgente' : ''}</span><h2 style={{ fontSize: 'clamp(28px,4vw,38px)' }}>{d.objet}</h2>
          <p>Envoyée le {fmtDate(d.created_at, { dateStyle: 'long' })}{prenomPour ? ` · pour ${prenomPour}` : ''}{referent ? ` · Suivie par ${referent}` : ''}</p></div></div>
      {d.sante && <div className="es-conf"><Picto n="cadenas" />Cette demande est confidentielle. Seules les personnes du pôle Solidarité qui suivent votre demande la lisent.</div>}
      {suivi && OUVERTE(d.statut) && <BandeauSuivi s={suivi} statut={d.statut} />}
      <div className="panneau" style={{ display: 'grid', gap: 18 }}>
        <Frise statut={d.statut} annulee={annulee} />
        <p style={{ margin: 0 }}>{aide[d.statut]}</p>
        {fini && (dejaAvis ? <span className="pastille ok" style={{ justifySelf: 'start' }}>Merci pour votre retour</span> : (
          <div className="es-actions">
            {['Oui, cette aide m’a servi', 'Un peu', 'Pas vraiment'].map((r) => (
              <button key={r} className="btn o sm" disabled={envoi} onClick={async () => { if (await ecrire(`Mon retour : ${r}.`)) setAvis(true); }}>{r}</button>))}
          </div>))}
      </div>
      {/* Parcours de réponse : « Nous nous en occupons », « Ce que vous devez faire », fiches et services (rien si la base n'est pas à jour) */}
      <SuiviParcours demande={d.id} ouverte={OUVERTE(d.statut)} onAgi={chargerSuivi} />
      {d.description && <div className="panneau"><p className="es-lab">Ce que vous avez écrit</p><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.description}</p></div>}
      {resultat && <p className="succes" role="status">{resultat}</p>}
      {OUVERTE(d.statut) && <ActionsFamille d={d} fait={(m) => { setResultat(m); actualiser(); chargerSuivi(); }} />}
      {vosReponses.length > 0 && <div className="panneau"><p className="es-lab">Vos réponses{d.motif ? ` · ${d.motif}` : ''}</p><ul className="gd-recap">{vosReponses.map(([q, r]) => <li key={q}><span>{q}</span><b>{r}</b></li>)}</ul></div>}
      {/* Pièces : rien par défaut ; « La maison vous demande » quand le pôle a demandé un document ; lien discret si le motif le permet */}
      {(d.recherche || estRechercheEmploi(d.service_id, d.motif)) ? <SuiviEmploi d={d} prenom={prenomPour || undefined} /> : (
        <Pieces demande={d.id} modifiable={OUVERTE(d.statut)} mode={d.sante ? 'sur_demande' : piecesD.mode} types={piecesD.types} cadre titre="Documents" />)}

      <section aria-labelledby="t-echanges" style={{ display: 'grid', gap: 14 }}>
        <p className="es-lab" id="t-echanges" style={{ margin: 0 }}>Échanges avec la maison</p>
        <div className="es-fil" aria-live="polite">
          {msgs.length ? msgs.map((m) => (
            <div key={m.id} className={`es-bulle${m.auteur_id === p.id ? ' moi' : ''}`}>
              <small>{m.auteur_id === p.id ? 'Vous' : m.auteur_nom || 'La maison'} · {fmtDate(m.created_at, { day: 'numeric', month: 'short' })} à {fmtHeure(m.created_at)}</small>
              <p>{m.contenu}</p></div>))
            : <p className="muted" style={{ margin: 0 }}>Pas encore d’échange. La personne qui prend votre demande en charge vous écrira ici ou vous recontactera directement.</p>}
        </div>
        {d.statut !== 'close' && (
          <form className="es-ecrire" onSubmit={async (e) => { e.preventDefault(); if (await ecrire(texte)) setTexte(''); }}>
            <label className="sr" htmlFor="dm-texte">Votre message</label>
            <textarea id="dm-texte" className="input" value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Écrire à la maison…" maxLength={4000} />
            <button className="btn" disabled={envoi || !texte.trim()}>Envoyer</button>
          </form>)}
        <p className="erreur" role="alert">{err}</p>
      </section>
    </div>
  );
}

/* ================================================================ Messages */
function Messages({ p, valide, aller, canalInitial }: { p: R; valide: boolean; aller: Aller; canalInitial?: string | null }) {
  const sb = createClient();
  const [canaux, setCanaux] = useState<R[] | null>(null);
  const [canal, setCanal] = useState<R | null>(null);
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState(''); const [err, setErr] = useState('');
  const defil = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sb.from('canaux').select('*').order('ordre').then(({ data }) => {
      const l = data ?? []; setCanaux(l);
      setCanal(l.find((c: R) => c.id === canalInitial) ?? l[0] ?? null);
    });
  }, [sb, canalInitial]);
  useEffect(() => {
    if (!canal) return;
    setMsgs([]);
    sb.from('messages').select('*').eq('canal_id', canal.id).order('created_at', { ascending: false }).limit(200).then(({ data }) => setMsgs((data ?? []).reverse()));
    const ch = sb.channel(`c-${canal.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `canal_id=eq.${canal.id}` },
      (pl: any) => setMsgs((m) => (m.some((x) => x.id === pl.new.id) ? m : [...m, pl.new]))).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, canal]);
  useEffect(() => { const el = defil.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs]);
  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); if (!texte.trim() || !canal) return;
    const { error } = await sb.from('messages').insert({ canal_id: canal.id, contenu: texte.trim() });
    if (error) return setErr(canal.lecture_seule ? 'Seul le gouvernement écrit dans les annonces.' : 'Le message n’est pas parti. Réessayez.');
    setTexte('');
  };
  const groupes = useMemo(() => {
    const g: { jour: string; m: R[] }[] = [];
    msgs.forEach((m) => {
      const j = fmtDate(m.created_at, { weekday: 'long', day: 'numeric', month: 'long' });
      if (g.length && g[g.length - 1].jour === j) g[g.length - 1].m.push(m); else g.push({ jour: j, m: [m] });
    });
    return g;
  }, [msgs]);
  return (
    <div className="es-messagerie">
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="es-titre"><h2>Messages</h2>
        </div>
        {!valide && <BandeauCarte aller={aller} texte="Votre carte est en attente : vous lisez déjà les annonces officielles. Les salons de la maison, pour écrire à la famille, s’ouvrent dès qu’elle est activée (30 € par an, réglés au forum ou auprès du bureau)." />}
        <div className="es-salons" role="tablist" aria-label="Salons">{(canaux ?? []).map((c) => (
          <button key={c.id} role="tab" className="puce-choix" aria-pressed={canal?.id === c.id} aria-selected={canal?.id === c.id} onClick={() => setCanal(c)}>{c.nom}</button>))}</div>
        {canal?.description && <p className="muted" style={{ margin: 0 }}>{canal.description}</p>}
      </div>
      <div className="es-defil" ref={defil} aria-live="polite">
        <div className="es-fil">
          {groupes.map((g) => (
            <div key={g.jour} className="es-fil">
              <span className="es-jour">{g.jour}</span>
              {g.m.map((m) => (
                <div key={m.id} className={`es-bulle${m.auteur_id === p.id ? ' moi' : ''}`}>
                  <small>{m.auteur_id === p.id ? 'Vous' : m.auteur_nom} · {fmtHeure(m.created_at)}</small><p>{m.contenu}</p></div>))}
            </div>))}
          {canaux !== null && !msgs.length && <p className="muted" style={{ margin: 0 }}>{canaux.length ? 'Pas encore de message dans ce salon. Lancez la conversation !' : 'Aucun salon ouvert pour vous pour le moment.'}</p>}
        </div>
      </div>
      <div>
        {canal && !canal.lecture_seule && !valide ? (
          <div className="es-actions"><p className="muted" style={{ margin: 0 }}>Pour écrire dans ce salon, votre carte doit être active.</p><button className="btn sm" onClick={() => aller('paiements')}>Activer ma carte</button></div>
        ) : canal && !canal.lecture_seule ? (
          <form onSubmit={envoyer} className="es-ecrire">
            <label className="sr" htmlFor="msg-texte">Votre message</label>
            <textarea id="msg-texte" className="input" value={texte} maxLength={4000} onChange={(e) => setTexte(e.target.value)} placeholder="Écrire un message…"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 900) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
            <button className="btn" disabled={!texte.trim()}>Envoyer</button>
          </form>
        ) : canal ? <p className="muted" style={{ margin: 0 }}>Salon en lecture seule : le gouvernement y publie les informations officielles.</p> : null}
        <p className="erreur" role="alert">{err}</p>
      </div>
    </div>
  );
}

/* ================================================================ Ma fiche */
const DISPOS: Record<string, string> = { soir_semaine: 'Les soirs de semaine', weekend: 'Le week-end', vacances: 'Pendant les vacances', ponctuel: 'De temps en temps', a_distance: 'À distance' };
const APPORTS: Record<string, string> = { temps: 'Du temps', competence: 'Une compétence', trajet: 'Des trajets en voiture', materiel: 'Du matériel', don: 'Un don', reseau: 'Mon réseau', stage: 'Accueillir un jeune en stage ou en emploi' };

function Fiche({ p, lignee, recharger, completer, partage }: { p: R; lignee: Lignee | null; recharger: () => Promise<void>; completer: boolean; partage?: boolean }) {
  const sb = createClient();
  const [sexe, setSexe] = useState<string | null>(null);
  const [montrerMere, setMontrerMere] = useState<boolean>(p.afficher_cote_mere !== false);
  const [errMere, setErrMere] = useState('');
  useEffect(() => { sb.rpc('ma_fiche_famille').then(({ data }) => setSexe((data as FicheFamille | null)?.moi?.sexe ?? null)); }, [sb]);
  useEffect(() => { setMontrerMere(p.afficher_cote_mere !== false); }, [p.afficher_cote_mere]);
  const basculerMere = async () => {
    const v = !montrerMere; setMontrerMere(v); setErrMere('');
    const { error } = await sb.from('profils').update({ afficher_cote_mere: v }).eq('id', p.id);
    if (error) { setMontrerMere(!v); return setErrMere(messageErreur(error)); }
    await recharger();
  };
  const [montrerTel, setMontrerTel] = useState<boolean>(!!p.telephone_visible);
  const [errTel, setErrTel] = useState('');
  const basculerTel = async () => {
    const v = !montrerTel; setMontrerTel(v); setErrTel('');
    const { error } = await sb.from('profils').update({ telephone_visible: v }).eq('id', p.id);
    if (error) { setMontrerTel(!v); return setErrTel(messageErreur(error)); }
    await recharger();
  };
  const [langues, setLangues] = useState<Record<string, string>>({});
  const [comp, setComp] = useState<Record<string, string>>({});
  const [village, setVillage] = useState<string | null>(null);
  useEffect(() => {
    sb.from('ref_langues').select('code,libelle').then(({ data }) => setLangues(Object.fromEntries((data ?? []).map((x: R) => [x.code, x.libelle]))));
    sb.from('ref_competences').select('code,libelle').then(({ data }) => setComp(Object.fromEntries((data ?? []).map((x: R) => [x.code, x.libelle]))));
    if (p.village_id) sb.from('villages').select('nom').eq('id', p.village_id).maybeSingle().then(({ data }) => setVillage(data?.nom ?? null));
  }, [sb, p.village_id]);
  const liste = (codes: string[] | null | undefined, m: Record<string, string>, ancien?: string | null) =>
    codes?.length ? codes.map((c) => m[c] ?? c).join(', ') : ancien || '';
  const oui = (b: boolean) => (b ? 'Oui' : 'Non');
  const blocs: [string, [string, any][]][] = [
    ['Mes coordonnées', [['Numéro de membre', p.numero_membre], ['Nom', `${p.prenom ?? ''} ${p.nom ?? ''}`], ['Nom d’épouse', p.nom_usage], ['E-mail', p.email], ['Téléphone', p.telephone],
      ['Date de naissance', p.date_naissance && fmtDate(p.date_naissance, { dateStyle: 'long' })], ['Ville', [p.ville, p.departement && `(${p.departement})`, p.pays].filter(Boolean).join(' ')]]],
    ['Mes racines', [['Lien avec la maison', lienAffiche(p.lien)], ['Village d’origine', village || p.village],
      ['Village complémentaire', p.village2 && `${p.village2}${p.village2_type ? ` (${{ maternel: 'celui de ma mère', origine: 'mon village d’origine', alliance: 'autre', autre: 'autre' }[p.village2_type as string] ?? ''})` : ''}`],
      ['Présenté par', p.parrain]]],
    ['Ma situation', [['Aujourd’hui', ACTIVITES.find(([k]) => k === p.activite)?.[1]], ['Logement', LOGEMENTS.find(([k]) => k === p.logement)?.[1]]]],
    ['Ce que j’apporte', [['Langues', liste(p.langues_codes, langues, p.langues)], ['Métier', p.metier], ['Compétences', liste(p.competences_codes, comp, p.competences)],
      ['Disponibilités', liste(p.disponibilites_codes, DISPOS, p.disponibilites)], ['Je peux apporter', liste(p.apport_codes, APPORTS, p.apport)]]],
    ['Mes choix', [['Apparaître dans le répertoire', oui(p.visible_annuaire)], ['Photos et vidéos', oui(p.consentement_image)], ['Nouvelles par e-mail', oui(p.consentement_nouvelles)],
      ['Partage avec les pôles', p.consentement_poles_le ? `Oui, depuis le ${fmtDate(p.consentement_poles_le, { dateStyle: 'long' })}` : 'Non'],
      ['Charte signée le', p.charte_signee_le && fmtDate(p.charte_signee_le, { dateStyle: 'long' })]]],
  ];
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Mes informations</h2><p>Ce que la maison sait de vous. Vous pouvez tout modifier, à tout moment.</p></div>
      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Ma lignée</span>
        <b>{lignee?.cote_mere ? `${lignee.kunda || 'Diémé Kunda'} · Assempoul ${lignee.cote_mere}` : (lignee?.kunda || 'Diémé Kunda')}</b>
        {lignee?.cote_mere ? (<>
          <label className="coche"><input type="checkbox" role="switch" checked={montrerMere} onChange={basculerMere} />
            <span>Afficher mon côté mère (Assempoul {lignee.cote_mere}) dans le répertoire et sur ma carte</span></label>
          {errMere && <p className="erreur" role="alert">{errMere}</p>}
        </>) : lignee ? (
          <p className="muted" style={{ margin: 0 }}>Votre côté mère vient du nom de jeune fille de votre mère : ajoutez-la dans « Ma famille ».</p>
        ) : null}
      </div>
      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Connexion</span>
        <p style={{ margin: 0 }}>{p.mot_de_passe_le ? 'Vous avez un mot de passe. Vous pouvez le changer quand vous voulez.' : 'Vous n’avez pas encore de mot de passe : vous entrez avec un code reçu par e-mail.'}</p>
        <a className="btn o" style={{ justifySelf: 'start' }} href="/mot-de-passe">{p.mot_de_passe_le ? 'Changer mon mot de passe' : 'Créer mon mot de passe'}</a>
      </div>
      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Ce que les autres membres voient</span>
        <p style={{ margin: 0 }}>Par défaut, vos coordonnées et celles de vos proches restent entre vous et votre foyer. Vous pouvez choisir de partager votre téléphone avec les membres du répertoire.</p>
        <label className="coche"><input type="checkbox" role="switch" checked={montrerTel} onChange={basculerTel} disabled={!p.telephone} />
          <span>{p.telephone ? `Montrer mon téléphone (${p.telephone}) dans le répertoire` : 'Ajoutez d’abord votre téléphone pour pouvoir le partager'}</span></label>
        {errTel && <p className="erreur" role="alert">{errTel}</p>}
      </div>
      <PartagePoles p={p} recharger={recharger} miseEnAvant={!!partage} />
      <a className="btn xl" style={{ justifySelf: 'start' }} href="/bienvenue?modifier=1">Modifier ma fiche</a>
      <CompleterMoi key={sexe ?? "?"} p={p} sexe={sexe} recharger={recharger} ouvert={completer} />
      <div className="es-fiche">
        {blocs.map(([t, lignes]) => (
          <div className="panneau" key={t}><h3>{t}</h3>
            {lignes.filter(([, v]) => v).map(([k, v]) => <div className="es-ligne" key={k}><span>{k}</span><div>{v}</div></div>)}
            {!lignes.some(([, v]) => v) && <p className="muted" style={{ margin: 0 }}>Rien pour l’instant.</p>}
          </div>))}
      </div>
      {p.charte_signature && <div className="panneau" style={{ display: 'grid', gap: 10 }}><h3>Ma signature de la charte</h3>
        <img src={p.charte_signature} alt="Ma signature de la charte" style={{ maxWidth: 320, background: '#fff', borderRadius: 12, border: '1px solid var(--line)' }} /></div>}
      <p className="muted" style={{ margin: 0 }}>Votre foyer, vos parents et vos enfants se trouvent dans <b>Ma famille</b>.</p>
    </div>
  );
}

/* ---------------------------------------------------------------- Partage avec les pôles (accord de la famille, modifiable à tout moment) */
const TEXTE_ACCORD_POLES = 'J’accepte que les pôles concernés voient ce qui est utile pour aider ma famille (scolarité des enfants, situation des aînés, recherche d’emploi…). Les noms ne sont visibles que par le responsable et l’adjoint du pôle.';
function PartagePoles({ p, recharger, miseEnAvant }: { p: R; recharger: () => Promise<void>; miseEnAvant: boolean }) {
  const sb = createClient();
  const ref = useRef<HTMLDivElement>(null);
  const [accord, setAccord] = useState<boolean>(!!p.consentement_poles_le);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => { setAccord(!!p.consentement_poles_le); }, [p.consentement_poles_le]);
  useEffect(() => { if (miseEnAvant) ref.current?.scrollIntoView({ block: 'center' }); }, [miseEnAvant]);
  const basculer = async () => {
    const v = !accord; setAccord(v); setErr(''); setOk('');
    const { error } = await sb.from('profils').update({ consentement_poles_le: v ? new Date().toISOString() : null }).eq('id', p.id);
    if (error) { setAccord(!v); return setErr(messageErreur(error)); }
    setOk(v ? 'Merci. Les pôles pourront mieux accompagner votre famille.' : 'C’est noté : les pôles ne voient plus les informations de votre famille.');
    await recharger();
  };
  return (
    <div ref={ref} className="panneau es-lignee" style={miseEnAvant ? { borderColor: 'var(--bronze)' } : undefined}>
      <span className="es-lab" style={{ margin: 0 }}>Partage avec les pôles</span>
      <p style={{ margin: 0 }}>Chaque pôle (éducation, solidarité, emploi…) aide mieux quand il sait ce dont votre famille a besoin. C’est vous qui décidez, et vous pouvez changer d’avis à tout moment.</p>
      <label className="coche"><input type="checkbox" checked={accord} onChange={basculer} />
        <span>{TEXTE_ACCORD_POLES}</span></label>
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

/* ================================================================ Espace bénévole */
const DISPOS_CHOIX: [string, string][] = [['soir_semaine', 'Les soirs de semaine'], ['weekend', 'Le week-end'], ['vacances', 'Pendant les vacances'], ['ponctuel', 'De temps en temps'], ['a_distance', 'À distance']];
function EspaceBenevole({ p, acces, recharger }: { p: R; acces: Acces | null; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [dispos, setDispos] = useState<string[]>(p.disponibilites_codes ?? []);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [evtJour, setEvtJour] = useState<R[] | null>(null);
  useEffect(() => { setDispos(p.disponibilites_codes ?? []); }, [p.disponibilites_codes]);
  useEffect(() => {
    // Événements du jour : le scanner d'accueil est mis en avant
    const debut = new Date(); debut.setHours(0, 0, 0, 0);
    const fin = new Date(debut); fin.setDate(fin.getDate() + 1);
    sb.from('evenements').select('id,titre,debut,lieu').eq('statut', 'publie').gte('debut', debut.toISOString()).lt('debut', fin.toISOString()).order('debut')
      .then(({ data }) => setEvtJour((data as R[]) ?? []));
  }, [sb]);
  const poles = acces?.poles ?? [];
  const estBenevole = !!(acces?.benevole ?? p.benevole);
  const basculer = (k: string) => { setOk(''); setDispos((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k])); };
  const enregistrer = async () => {
    setEnvoi(true); setErr(''); setOk('');
    const { error } = await sb.from('profils').update({ disponibilites_codes: dispos }).eq('id', p.id);
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setOk('Vos disponibilités sont enregistrées. Merci.');
    await recharger();
  };
  const modifie = [...dispos].sort().join() !== [...(p.disponibilites_codes ?? [])].sort().join();
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Espace bénévole</h2><p>Merci de donner de votre temps à la maison. Ici, vous retrouvez votre rôle, vos disponibilités et vos pôles.</p></div>

      {evtJour && evtJour.length > 0 && (
        <div className="panneau es-lignee" style={{ borderColor: 'var(--bronze)' }}>
          <span className="es-lab" style={{ margin: 0 }}>Aujourd’hui</span>
          {evtJour.map((e) => <p key={e.id} style={{ margin: 0 }}><b>{e.titre}</b> · {fmtHeure(e.debut)}{e.lieu ? ` · ${e.lieu}` : ''}</p>)}
          <a className="btn xl" style={{ justifySelf: 'start' }} href="/admin#forum"><Picto n="qr" style={{ width: 26, height: 26, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />Ouvrir le scanner d’accueil</a>
        </div>
      )}

      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Mon rôle</span>
        {estBenevole && <p style={{ margin: 0 }}><b>Bénévole de la maison.</b> Les jours d’événement, vous accueillez la famille et scannez les cartes à l’entrée.</p>}
        {acces?.intervenant && <p style={{ margin: 0 }}><b>Intervenant.</b> Vous animez un cours, un atelier ou une permanence.</p>}
        {!estBenevole && !acces?.intervenant && poles.length > 0 && <p style={{ margin: 0 }}>Vous faites partie {poles.length > 1 ? 'des pôles ci-dessous' : 'du pôle ci-dessous'}.</p>}
        {(!evtJour || !evtJour.length) && <p className="muted" style={{ margin: 0 }}>Les jours d’événement, le scanner d’accueil s’ouvre depuis le back-office.</p>}
        {(!evtJour || !evtJour.length) && <a className="btn o" style={{ justifySelf: 'start' }} href="/admin#forum">Scanner d’accueil</a>}
      </div>

      <RapportBenevole />

      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Mes disponibilités</span>
        <p style={{ margin: 0 }}>Dites-nous quand vous êtes plutôt disponible. Personne ne vous appellera en dehors.</p>
        <div className="puces" role="group" aria-label="Mes disponibilités">
          {DISPOS_CHOIX.map(([k, l]) => (
            <button key={k} type="button" className="puce-choix" aria-pressed={dispos.includes(k)} onClick={() => basculer(k)}>{l}</button>))}
        </div>
        <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi || !modifie} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer mes disponibilités'}</button>
        {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
      </div>

      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Mes pôles</span>
        {!poles.length ? <p className="muted" style={{ margin: 0 }}>Vous n’êtes rattaché à aucun pôle pour le moment. Le gouvernement peut vous y inscrire.</p> : (
          <ul className="es-a-faire">
            {poles.map((x) => (
              <li key={x.id}><b>{x.nom}</b><span className="muted">{FONCTION_POLE[x.fonction] ?? x.fonction}</span>
                <a className="btn o sm" style={{ justifySelf: 'start' }} href={`/admin#pole/${x.id}`}>Ouvrir le tableau du pôle</a></li>))}
          </ul>
        )}
      </div>
    </div>
  );
}

function RapportBenevole() {
  const [ouvert, setOuvert] = useState(false);
  const [n, setN] = useState(0);
  return (
    <div className="panneau es-lignee">
      <span className="es-lab" style={{ margin: 0 }}>Rapport de visite</span>
      <p style={{ margin: 0 }}>Après une visite, des courses ou une démarche chez un parent, écrivez ce qui a été fait. Le rapport apparaît aussitôt dans l’espace de ses enfants référents.</p>
      {!ouvert ? <button className="btn" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Écrire un rapport</button>
        : <><EcrireRapport key={n} fini={() => setN((x) => x + 1)} /><button className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(false)}>Fermer</button></>}
    </div>
  );
}

/* ================================================================ Comment on vous accompagne */
function Accompagne({ aller, valide }: { aller: Aller; valide: boolean }) {
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Comment on vous accompagne</h2>
        <p className="es-lead">Une retraite qui tarde, un courrier qu’on ne comprend pas, un enfant qui cherche un stage, un deuil… Voici comment la maison avance avec vous.</p></div>
      <div className="es-accomp-img" style={{ backgroundImage: 'url(/img/solidarite.webp)', borderRadius: 'var(--r-l)', minHeight: 240 }} role="img" aria-label="Silhouettes de dos, réunies" />
      <ol className="es-etapes4 clair">{ETAPES_ACCOMP.map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol>
      <div className="es-infos">
        <div className="es-info"><span>Ce que vous pouvez attendre de nous</span><b>Écoute, discrétion, sérieux</b><p>Les demandes de santé : seules les personnes du pôle Solidarité qui suivent votre demande la lisent.</p></div>
        <div className="es-info"><span>Et l’argent ?</span><b>Un service, pas une aide financière</b><p>Les aides du fonds d’avenir et de la réserve des épreuves passent par un dossier écrit et sont décidées par une commission, au cas par cas, selon des critères écrits et dans la limite des fonds disponibles. Cotiser donne des prix réduits, pas un droit à une aide.</p></div>
        <div className="es-info"><span>Ce que nous ne sommes pas</span><b>Ni avocat, ni notaire</b><p>Nous ne remplaçons ni l’avocat, ni le notaire, ni l’assistante sociale. Nous informons, expliquons, orientons, mettons en relation et accompagnons.</p></div>
      </div>
      <Urgence />
      {!valide && <BandeauCarte aller={aller} />}
      <button className="btn xl" style={{ justifySelf: 'start' }} onClick={() => aller('demandes', { nouvelle: true })}>{valide ? 'Faire une demande' : 'Découvrir les neuf services'}</button>
    </div>
  );
}

/* ================================================================ Aide */
function Aide({ aller, installEvt }: { aller: Aller; installEvt: any }) {
  const { pct, ageSenior } = useReglagesTarifs();
  const Q: [string, React.ReactNode][] = [
    ['Comment présenter ma carte à l’entrée ?', <><p>Touchez le gros bouton <b>« Ma carte »</b> au centre, en bas de l’écran, puis <b>« Présenter ma carte »</b>. Le QR s’affiche en grand : l’équipe le scanne. Montez la luminosité si on vous le demande.</p><a className="btn sm" href="/carte">Présenter ma carte</a></>],
    ['Ma carte marche-t-elle sans réseau ?', <p>Oui. Après une première ouverture avec internet, votre carte reste enregistrée sur ce téléphone. Dans une salle sans réseau, ouvrez simplement « Ma carte ».</p>],
    ['Comment activer ma carte ?', <p>Votre carte s’active dès que vos 30 € par an sont réglés. Au forum, payez en espèces à l’accueil et repartez avec un reçu numéroté. Le paiement en ligne ouvre bientôt.</p>],
    ['Combien ça coûte ?', <p>La carte : 30 € par an, obligatoire pour les services. La cotisation mensuelle (30 € par mois) est facultative ; seniors (à partir de {ageSenior} ans) : 10 €/mois, même remise que les cotisants. Elle donne jusqu’à −{pct} % sur les sorties, cours et ateliers, pour vous et vos enfants mineurs. Les prix varient selon l’activité : chaque activité affiche le prix normal et le prix cotisant ou senior. Exemple : une sortie à 20 € → {((n) => (n % 1 ? n.toFixed(2) : String(n)).replace('.', ','))(prixCotisantDe(20, pct))} € pour un cotisant.</p>],
    ['Qui voit mes informations ?', <p>Vos informations servent à la maison et à personne d’autre. Le répertoire ne montre que les porteurs de la carte qui l’ont accepté, et jamais les mineurs. Les demandes de santé : seules les personnes du pôle Solidarité qui suivent votre demande la lisent. Vous pouvez modifier vos choix dans « Ma fiche ».</p>],
    ['Je veux aider un parent à s’inscrire', <p>Créez son compte avec <b>sa propre adresse e-mail</b> : le code arrive dans sa boîte, vous le lisez ensemble. Il n’a pas d’e-mail ? Au forum ou à la maison, une personne de l’équipe fait l’inscription avec lui. Vous pouvez aussi régler sa carte pour lui.</p>],
    ['Que se passe-t-il après une demande ?', <><p>Une personne du pôle concerné la prend en charge et vous recontacte comme vous l’avez choisi. Vous suivez chaque étape dans « Mes demandes », comme un colis.</p><button className="btn sm o" onClick={() => aller('accompagne')}>Comment on vous accompagne</button></>],
    ['Comment modifier ma fiche ?', <><p>Allez dans « Ma fiche » et touchez « Modifier ma fiche ».</p><button className="btn sm o" onClick={() => aller('fiche')}>Ma fiche</button></>],
  ];
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Aide</h2><p>Les questions qu’on nous pose le plus souvent.</p></div>
      <div className="es-faq">{Q.map(([q, r]) => <details key={q}><summary>{q}</summary><div>{r}</div></details>)}</div>
      <Installer evt={installEvt} toujours />
      <Notifications toujours />
      <div className="panneau" style={{ display: 'grid', gap: 8 }}><h3>Nous écrire</h3>
        <p style={{ margin: 0 }}>Une question qui n’est pas ici ? Écrivez-nous à <a href={`mailto:${CONTACT}`}>{CONTACT}</a>, ou faites une demande « Adhésion & carte ».</p></div>
      <Urgence />
    </div>
  );
}
