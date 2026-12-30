'use client';
/**
 * Messages, façon messagerie du téléphone : la LISTE des conversations (nom de l'autre, aperçu, heure, non-lus),
 * puis le FIL en plein écran (« ‹ Messages » ou le bouton Retour du téléphone ramènent à la liste).
 * Base (lot L6) : mes_conversations, marquer_canal_lu, retirer_mon_message ; L4 : bloquer_membre, garde des envois ;
 * lot communauté : signaler_contenu. Repli complet si les fonctions L6 manquent (lecture des salons).
 * Lot M (messagerie_defauts, 29/12) : « Signaler » sans repli par e-mail (le bureau reçoit l'extrait, jamais la conversation) ;
 * un message retiré par son auteur reste signalable ; plus d'effacement direct (seul retirer_mon_message, qui garde la trace) ;
 * chaque message a un identifiant choisi par l'appareil : « Réessayer » après une coupure ne crée jamais de doublon ;
 * ouvrir la conversation ferme ses notifications sur le téléphone ; liens et numéros cliquables (TexteLie).
 * Le message envoyé s'affiche tout de suite (petite horloge), puis l'heure ; en cas de refus, « Non envoyé · Réessayer »
 * et le texte revient dans le champ.
 * Lot L14 : messages vocaux (micro à droite de la saisie), pièces jointes (« + »), coches (aucune = pas encore arrivé,
 * une = reçu, deux rizière = lu ; « Lu par » à l'appui long), « En ligne » / « Vu à… », « écrit… », filtres
 * Personnes · Pôles · Groupes et salons · Non lus · Tout (le dernier choix est gardé sur l'appareil).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { messageErreur } from '@/components/famille/commun';
import { type Aller, initialesDe, Picto, type R, teinteDe } from './base';
import { BandeauCarte } from './Paiements';
import EcrireAProche from './EcrireAProche';
import BoutonCarte from '@/components/carte/BoutonCarte';
import { bucketDe, presenceLisible, type Presence, useAccuses, useEcrit, usePresences, useReglagesMessagerie, uuid, type EtatCoche } from './messagerie';
import { ApercuVocal, BarreEnregistrement, Ic, LecteurVocal, useEnregistreur, type VocalPret } from './Vocal';
import { marquerMp3Refuse } from './vocalNavigateur';
import { ApercuPiece, type Brouillon, MediasConversation, MenuPieces, PieceBulle, preparer, VuePiece } from './Pieces';
import { TexteLie } from './TexteLie';
import { recompterNotifications } from '@/components/Notifications';
import { AvGroupe, FeuilleTransfert, InfosGroupe, type LigneJournal, NouveauGroupe, phraseJournal, REACTIONS } from './Groupes';
import { accord, de } from '@/lib/elision';
import './messages.css';
import './messagerie.css';

type Conv = { id: string; type: string; section: 'prive' | 'salon' | 'annonces' | 'pole'; nom: string; description?: string | null;
  lecture_seule: boolean; peut_ecrire: boolean; pole_id?: string | null; autre_id?: string | null; bloque?: boolean;
  dernier_contenu?: string | null; dernier_auteur?: string | null; dernier_moi?: boolean; dernier_le?: string | null; non_lus: number; ordre?: number;
  /** messagerie_v6 : groupe (de famille ou de membres), responsable, sourdine, photo, « ne reçoit plus vos messages », accord, vide */
  de_membres?: boolean; groupe?: boolean; admin?: boolean; sourdine?: boolean; photo?: string | null; ne_recoit_plus?: boolean;
  autre_feminin?: boolean | null; nb_membres?: number | null; vide?: boolean };
type Msg = R & { etat?: 'envoi' | 'erreur'; erreur?: string; _spec?: Envoi; _local?: string | null; _localMini?: string | null;
  /** Reprise 30/12 : ligne grise du journal d'un groupe (« Awa a ajouté Moussa »), pas un message */
  _sys?: string };
/** Ce qu'il faut pour (re)tenter l'envoi d'une pièce : le fichier reste sur l'appareil tant qu'il n'est pas parti. */
type Envoi = { genre: 'vocal' | 'photo' | 'video' | 'document'; blob: Blob; type: string; ext: string; ms?: number; largeur?: number; hauteur?: number;
  nom?: string; mini?: Blob | null; legende?: string; local: string; localMini?: string | null;
  /** Lot M : chemin du fichier choisi au premier essai et gardé pour « Réessayer » (le même fichier, jamais un second) */
  base?: string;
  /** Vocal converti en MP3 : l'enregistrement d'origine, déposé à la place si la base refuse encore le MP3 */
  secours?: { blob: Blob; type: string; ext: string };
  /** Le MP3 a été refusé et l'original est essayé : s'il passe, c'est la base qui refuse le MP3 (et pas une limite) */
  mp3Refuse?: boolean };

const MOTIFS: [string, string][] = [
  ['blessant', 'Blessant ou insultant'], ['faux', 'Faux ou trompeur'], ['prive', 'Dévoile la vie privée de quelqu’un'],
  ['mineur', 'Met un enfant en danger ou en scène'], ['harcelement', 'Harcèlement ou messages insistants'], ['arnaque', 'Arnaque ou vente'], ['division', 'Propos qui divisent la famille'], ['autre', 'Autre raison'],
];
const fonctionAbsente = (e: any) => /does not exist|PGRST202|Could not find the function/i.test(String(e?.message ?? ''));
/** Un fichier déjà déposé au même endroit (« Réessayer » après une coupure) : ce n'est pas une erreur. */
const dejaDepose = (e: any) => /already exists|Duplicate|409/i.test(String(e?.message ?? '') + String(e?.statusCode ?? ''));

/** Ferme sur le téléphone les notifications déjà affichées de cette conversation (Android, ordinateur ; l'iPhone les garde). */
function fermerNotificationsDe(url: string) {
  try {
    navigator.serviceWorker?.getRegistration?.().then((r) => r?.getNotifications?.().then((l) => l.forEach((n) => {
      const u = (n.data as { url?: string } | null)?.url ?? '';
      if (u === url || u.endsWith(url)) n.close();
    }))).catch(() => {});
  } catch { /* rien */ }
}

const ini = (nom: string) => { const m = nom.trim().split(/\s+/); return initialesDe(m[0], m.length > 1 ? m[m.length - 1] : ''); };

/** Avatar d'une conversation (V9) : personnes en rond teinté, maison, pôles et salons en carré arrondi. */
function AvConv({ c, taille = 'l', enLigne }: { c: Conv; taille?: 's' | 'l'; enLigne?: boolean }) {
  if (c.section === 'prive') return <span className="msg-av" aria-hidden="true"><span className={`av ${taille}`} data-t={teinteDe(c.autre_id ?? c.nom)}>{ini(c.nom)}</span>{enLigne && <i className="msg-en-ligne" />}</span>;
  if (c.section === 'salon') return <AvGroupe photo={c.photo} taille={taille} />;
  return <span className={`av ${taille} pole`} aria-hidden="true"><Picto n={c.section === 'annonces' ? 'accueil' : c.pole_id === 'juridique' ? 'balance' : 'pole'} /></span>;
}
type FiltreConv = 'tout' | 'non_lus' | 'prive' | 'pole' | 'salon';
// Demande du président (22 h 43) : quelque chose en avant, « Tout » en dernier, jamais choisi d'office
const FILTRES_CONV: [FiltreConv, string][] = [['prive', 'Personnes'], ['pole', 'Pôles'], ['salon', 'Groupes et salons'], ['non_lus', 'Non lus'], ['tout', 'Tout']];
const CLE_FILTRE = 'dk-messages-filtre';
/** Les annonces de la maison sont rangées avec les pôles (épinglées en tête de « Pôles »), jamais en tête de « Personnes ». */
const dansFiltre = (c: Conv, f: FiltreConv) => f === 'tout' ? true : f === 'non_lus' ? c.non_lus > 0 && !c.bloque
  : f === 'pole' ? c.section === 'pole' || c.section === 'annonces' : c.section === f;
function filtreGarde(): FiltreConv | null {
  try { const v = localStorage.getItem(CLE_FILTRE); return FILTRES_CONV.some(([k]) => k === v) ? (v as FiltreConv) : null; } catch { return null; }
}

// Dernier état connu de la liste : réaffiché tout de suite au retour sur Messages, puis actualisé
let cacheListe: Conv[] | null = null;

/** « 14 h 05 », « hier », « lundi », « 3 janv. » */
function quandCourt(d?: string | null) {
  if (!d) return '';
  const t = new Date(d), maintenant = new Date();
  const jour = (x: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(x);
  const ecart = (+new Date(jour(maintenant)) - +new Date(jour(t))) / 864e5;
  if (ecart <= 0) return fmtHeure(d);
  if (ecart === 1) return 'Hier';
  if (ecart < 7) { const j = fmtDate(d, { weekday: 'short' }); return j.charAt(0).toUpperCase() + j.slice(1); }
  return fmtDate(d, { day: 'numeric', month: 'short' });
}

/** Séparateur de jour : « Aujourd'hui », « Hier », sinon « lundi 22 décembre ». */
function jourLisible(d: string) {
  const jour = (x: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(x);
  const ecart = (+new Date(jour(new Date())) - +new Date(jour(new Date(d)))) / 864e5;
  if (ecart <= 0) return 'Aujourd’hui';
  if (ecart === 1) return 'Hier';
  return fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' });
}

// Repli si mes_conversations ne répond pas. Le nom d'une conversation privée n'est plus stocké (RGPD : « Conversation ») :
// seule mes_conversations le construit (« Ancien membre » après un effacement).
function depuisCanaux(l: R[]): Conv[] {
  return l.map((c) => ({
    id: c.id, type: c.type, section: c.type === 'prive' ? 'prive' : c.type === 'annonces' ? 'annonces' : c.type === 'pole' ? 'pole' : 'salon',
    nom: c.type === 'prive' ? 'Conversation' : c.nom,
    description: c.description, lecture_seule: !!c.lecture_seule, peut_ecrire: !c.lecture_seule, pole_id: c.pole_id, non_lus: 0, ordre: c.ordre,
  }));
}

/* ================================================================ Messages */
export function Messages({ p, valide, aller, canalInitial }: { p: R; valide: boolean; aller: Aller; canalInitial?: string | null }) {
  const sb = useMemo(() => createClient(), []);
  const [liste, setListe] = useState<Conv[] | null>(cacheListe);
  const [ouvert, setOuvert] = useState<string | null>(canalInitial ?? null);
  const [recherche, setRecherche] = useState('');
  const [nouveau, setNouveau] = useState(false);
  const [cible, setCible] = useState<string | null>(null);   // message à montrer (recherche)
  const [trouves, setTrouves] = useState<{ id: string; canal_id: string; extrait: string; auteur: string; le: string }[] | null>(null);
  const [filtreChoisi, setFiltreChoisi] = useState<FiltreConv | null>(() => filtreGarde());
  const setFiltre = (f: FiltreConv) => { setFiltreChoisi(f); try { localStorage.setItem(CLE_FILTRE, f); } catch { /* rien */ } };
  const pousse = useRef(false); // l'entrée d'historique du fil vient de cet écran (Retour = history.back())
  // Présence de mes contacts privés (la base dit qui je peux voir) : liste et en-tête du fil
  const idsPrives = useMemo(() => (liste ?? []).filter((c) => c.section === 'prive' && c.autre_id && !c.bloque).map((c) => c.autre_id as string), [liste]);
  const presence = usePresences(idsPrives);

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_conversations');
    let l: Conv[];
    if (error || !Array.isArray(data)) {
      const { data: c } = await sb.from('canaux').select('*').order('ordre');
      l = depuisCanaux((c as R[]) ?? []);
    } else l = data as Conv[];
    cacheListe = l; setListe(l);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  // Retour dans l'appli : la liste a pu changer pendant la veille
  useEffect(() => {
    const vis = () => { if (document.visibilityState === 'visible' && !ouvert) charger(); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [charger, ouvert]);

  const ouvrir = (id: string) => {
    setOuvert(id); pousse.current = true;
    history.pushState(null, '', `#messages/${encodeURIComponent(id)}`);
    window.scrollTo({ top: 0 });
  };
  const fermer = () => {
    if (pousse.current) { history.back(); return; }           // la coquille remonte Messages sur la liste
    history.replaceState(null, '', '#messages'); setOuvert(null); charger();
  };

  // Vague 6 : chercher aussi dans le TEXTE des messages (3 lettres au moins), pas seulement les noms
  useEffect(() => {
    const t = recherche.trim();
    if (t.length < 3) { setTrouves(null); return; }
    let v = true;
    const h = setTimeout(() => { sb.rpc('chercher_messages', { p_q: t }).then(({ data, error }) => { if (v) setTrouves(error ? [] : (data as any[]) ?? []); }); }, 350);
    return () => { v = false; clearTimeout(h); };
  }, [sb, recherche]);

  const conv = liste?.find((c) => c.id === ouvert) ?? null;
  if (ouvert && (conv || liste === null)) {
    return conv ? <Fil p={p} conv={conv} valide={valide} aller={aller} fermer={fermer} recharger={charger} presence={conv.section === 'prive' ? presence(conv.autre_id) : null}
        liste={liste ?? []} ouvrirAutre={(id) => { setOuvert(id); history.replaceState(null, '', `#messages/${encodeURIComponent(id)}`); charger(); }} cible={cible} />
      : <p className="muted" aria-live="polite">Ouverture de la conversation…</p>;
  }

  const q = recherche.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tous = liste ?? [];
  const cherches = tous.filter((c) => !q || c.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q));
  // Premier affichage : « Tout » (conseil produit 30/12 : un nouveau ne tombe plus sur « Pôles » ou un filtre vide) ; ensuite, le dernier choix (appareil)
  const filtre: FiltreConv = filtreChoisi ?? 'tout';
  // Aucune conversation avec une personne : on propose d'écrire à son foyer ou de retrouver un cousin (les deux écrans existent).
  const sansPersonne = liste !== null && !q && !tous.some((c) => c.section === 'prive') && (filtre === 'tout' || filtre === 'prive');
  const inviter = valide && <EcrireAProche aller={aller} />;
  // Annonces épinglées en tête de « Pôles » seulement ; ailleurs, l'ordre du dernier message (ordre de la base)
  const ranges = filtre === 'pole' ? [...cherches.filter((c) => c.section === 'annonces'), ...cherches.filter((c) => c.section !== 'annonces')] : cherches;
  // Vague 6 (P79-6) : une conversation ouverte par « Écrire » mais restée vide n'est pas montrée dans la liste
  const visibles = ranges.filter((c) => dansFiltre(c, filtre) && !(c.section === 'prive' && c.vide));
  const total = tous.filter((c) => !c.bloque).reduce((n, c) => n + (c.non_lus || 0), 0);
  const nonLusDe = (f: FiltreConv) => tous.filter((c) => dansFiltre(c, f) && c.non_lus > 0 && !c.bloque).length;
  const libFiltre = FILTRES_CONV.find(([k]) => k === filtre)?.[1] ?? '';

  return (
    <div className="msg-liste-ecran">
      <div className="msg-tete">
        <h1 tabIndex={-1}>Messages{total ? <span className="sr">, {total} non lu{total > 1 ? 's' : ''}</span> : null}</h1>
        {valide && <span className="msg-tete-actions">
          <button type="button" className="btn-icone doux msg-ecrire" onClick={() => setNouveau(true)} aria-label="Nouveau groupe" title="Nouveau groupe"><Picto n="groupe" /></button>
          <button type="button" className="btn-icone doux msg-ecrire" onClick={() => aller('repertoire')} aria-label="Nouveau message : choisir quelqu’un dans le répertoire" title="Nouveau message"><Picto n="crayon" /></button></span>}
      </div>
      {nouveau && <NouveauGroupe fermer={() => setNouveau(false)} cree={(id) => { setNouveau(false); charger().then(() => ouvrir(id)); }} />}
      {!valide && <BandeauCarte aller={aller} ou="salons" />}
      <label className="recherche msg-recherche"><Picto n="loupe" /><span className="sr">Chercher une personne, un groupe ou un message</span>
        <input className="input" type="search" placeholder="Chercher une personne, un groupe, un message" value={recherche} onChange={(e) => setRecherche(e.target.value)} /></label>
      <div className="filtres" role="group" aria-label="Trier les conversations">
        {FILTRES_CONV.map(([k, l]) => { const n = liste ? nonLusDe(k) : 0; return (
          <button key={k} type="button" className="filtre" aria-pressed={filtre === k} onClick={() => setFiltre(k)}>
            {l}{n > 0 && <span className="compte" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
            {n > 0 && <span className="sr"> ({n} conversation{n > 1 ? 's' : ''} non lue{n > 1 ? 's' : ''})</span>}</button>); })}
      </div>
      {/* Vague 6 : groupes créés par les membres ; résultats de la recherche dans le texte des messages */}
      {filtre === 'salon' && !q && valide && liste !== null && (
        <button type="button" className="grp-ajouter msg-nouveau-groupe" onClick={() => setNouveau(true)}>
          <span className="av s grp-plus" aria-hidden="true"><Picto n="groupe" /></span>
          <span><b>Nouveau groupe</b><small>Cousins, covoiturage, jeunes du village : seuls ses membres le lisent</small></span></button>)}
      {trouves && trouves.length > 0 && (
        <section aria-labelledby="msg-trouves"><p className="es-lab" id="msg-trouves">Dans les messages</p>
          <ul className="msg-liste">
            {trouves.map((t) => { const c = tous.find((x) => x.id === t.canal_id); return (
              <li key={t.id}><button type="button" className="msg-ligne" onClick={() => { setCible(t.id); ouvrir(t.canal_id); }}>
                {c ? <AvConv c={c} /> : <span className="av l" aria-hidden="true"><Picto n="bulle" /></span>}
                <span className="msg-corps"><b className="msg-nom">{c?.nom ?? 'Conversation'}</b><span className="msg-apercu">{t.auteur} : {t.extrait}</span></span>
                <span className="msg-cote"><time className="msg-heure" dateTime={t.le}>{quandCourt(t.le)}</time></span></button></li>); })}
          </ul></section>)}
      {liste === null ? (
        <ul className="msg-liste" aria-busy="true" aria-label="Chargement des conversations">{[0, 1, 2, 3].map((k) => <li key={k} className="msg-squel" aria-hidden="true"><span className="squel o" /><span><span className="squel l1" /><span className="squel l2" /></span></li>)}</ul>
      ) : visibles.length ? (
        <ul className="msg-liste" aria-label={filtre === 'tout' ? 'Conversations' : `Conversations : ${libFiltre}`}>
          {visibles.map((c) => {
            const nl = c.non_lus > 0 && !c.bloque;
            const pr = c.section === 'prive' && !c.bloque ? presence(c.autre_id) : null;
            const prTexte = presenceLisible(pr, true);
            const apercu = c.bloque ? 'Membre bloqué' : c.dernier_contenu
              ? `${c.dernier_moi ? '' : c.section === 'prive' ? '' : c.dernier_auteur ? `${c.dernier_auteur.split(' ')[0]} : ` : ''}${c.dernier_contenu}`
              : c.section === 'annonces' ? 'Les informations officielles de la maison' : 'Aucun message pour l’instant';
            return (
              <li key={c.id}>
                <button type="button" className={`msg-ligne${nl ? ' non-lu' : ''}${c.bloque ? ' bloque' : ''}`} onClick={() => ouvrir(c.id)}>
                  <AvConv c={c} enLigne={!!pr?.enLigne} />
                  <span className="msg-corps">
                    <span className="msg-nom-ligne"><b className="msg-nom">{c.nom}{c.section === 'annonces' && filtre === 'pole' && <><Picto n="epingle" className="msg-epingle" /><span className="sr"> (épinglé)</span></>}
                      {c.sourdine && <><Picto n="silence" className="msg-epingle" /><span className="sr"> (en sourdine)</span></>}</b>
                      {prTexte && <span className={`msg-presence${pr?.enLigne ? ' oui' : ''}`}><span className="sr">, </span>{prTexte}</span>}</span>
                    <span className="msg-apercu">{c.dernier_moi && c.dernier_contenu && !c.bloque && <span className="msg-vous">Vous : </span>}{apercu}</span>
                  </span>
                  <span className="msg-cote">
                    <time className="msg-heure" dateTime={c.dernier_le ?? undefined}>{quandCourt(c.dernier_le)}</time>
                    {nl && <span className={`msg-pastille${c.sourdine ? ' sourdine' : ''}`}><span aria-hidden="true">{c.non_lus > 98 ? '99+' : c.non_lus}</span><span className="sr">{c.non_lus} non lu{c.non_lus > 1 ? 's' : ''}</span></span>}
                  </span>
                </button>
              </li>);
          })}
        </ul>
      ) : sansPersonne && inviter ? null : filtre !== 'tout' || q ? (
        <div className="vide"><h3>{filtre === 'non_lus' && !q ? 'Tout est lu' : 'Aucune conversation ici'}</h3>
          <p>{q ? `Personne ne correspond à « ${recherche.trim()} ».` : filtre === 'non_lus' ? 'Vous avez lu tous vos messages.' : `Aucune conversation dans « ${libFiltre} ».`}</p>
          <button type="button" className="btn o" onClick={() => { setFiltre('tout'); setRecherche(''); }}>{q ? `Retirer « ${recherche.trim()} »` : 'Voir toutes les conversations'}</button></div>
      ) : (
        <div className="vide"><span className="rond" aria-hidden="true"><Picto n="bulle" /></span>
          <h3>Personne ne vous a encore écrit</h3>
          <p>Retrouvez quelqu’un de la famille dans le répertoire et touchez « Écrire ».</p>
          {valide && <button type="button" className="btn" onClick={() => aller('repertoire')}>Ouvrir le répertoire</button>}</div>
      )}
      {sansPersonne && inviter}
    </div>
  );
}

/* ================================================================ Une conversation, en plein écran */
/** Coches d'un de mes messages : horloge pendant l'envoi ; aucune = parti, pas encore arrivé ; une = reçu ; deux rizière = lu. */
function Coches({ e }: { e: EtatCoche }) {
  if (e === 'envoi') return <span className="msg-accuse envoi"><Picto n="horloge" /><span className="sr">, envoi en cours</span></span>;
  if (e === 'parti') return <span className="sr">, parti, pas encore arrivé</span>;
  if (e === 'recu') return <span className="msg-accuse"><Picto n="coche" /><span className="sr">, reçu</span></span>;
  if (e === 'lu') return <span className="msg-accuse lu"><Picto n="coche2" /><span className="sr">, lu</span></span>;
  // Mineur protégé : ni reçu ni lu, ni heure ; seulement « Envoyé »
  if (e === 'envoye') return <span className="msg-accuse envoye"><span className="sr">, </span>Envoyé</span>;
  return <span className="sr">, envoyé</span>;
}

type Reaction = { message_id: string; emoji: string; nombre: number; moi: boolean; noms: string };
type Membre = { id: string; nom: string };

function Fil({ p, conv, valide, aller, fermer, recharger, presence, liste, ouvrirAutre, cible }: { p: R; conv: Conv; valide: boolean; aller: Aller; fermer: () => void; recharger: () => void; presence: Presence | null;
  liste: Conv[]; ouvrirAutre: (id: string) => void; cible?: string | null }) {
  const sb = useMemo(() => createClient(), []);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [texte, setTexte] = useState('');
  const [annonce, setAnnonce] = useState('');
  const [action, setAction] = useState<Msg | 'canal' | null>(null);
  const [signaler, setSignaler] = useState<Msg | null>(null);
  const [menuPj, setMenuPj] = useState(false);
  const [brouillon, setBrouillon] = useState<Brouillon | null>(null);
  const [vue, setVue] = useState<Msg | null>(null);
  const [galerie, setGalerie] = useState(false);
  // Vague 6 : répondre en citant, réactions, transfert, recherche, infos du groupe, @mentions
  const [reponse, setReponse] = useState<Msg | null>(null);
  const [reactions, setReactions] = useState<Record<string, Reaction[]>>({});
  const [transfert, setTransfert] = useState<Msg | null>(null);
  const [infos, setInfos] = useState(false);
  const [cherche, setCherche] = useState<string | null>(null);
  const [trouves, setTrouves] = useState<{ id: string; extrait: string; auteur: string; le: string }[] | null>(null);
  const [vise, setVise] = useState<string | null>(cible ?? null);
  const [membres, setMembres] = useState<Membre[]>([]);
  const [cites, setCites] = useState<Membre[]>([]);
  const defil = useRef<HTMLDivElement>(null);
  const enBas = useRef(true);
  const champ = useRef<HTMLTextAreaElement>(null);
  const ecran = useRef<HTMLDivElement>(null);
  const ecrire = conv.peut_ecrire && !conv.bloque && !conv.ne_recoit_plus && (valide || conv.section !== 'salon');
  const acc = useAccuses(conv.id, conv.section !== 'annonces');
  const { reglages } = useReglagesMessagerie();
  const ecrit = useEcrit(conv.id, { id: p.id, prenom: p.prenom }, ecrire || conv.section === 'prive');
  const vocal = useEnregistreur();

  // Lot M : la base marque aussi lues les notifications de la conversation (celle pas encore partie ne sonnera pas)
  const marquerLu = useCallback(() => {
    sb.rpc('marquer_canal_lu', { p_canal: conv.id }).then(() => { dispatchEvent(new Event('dk:messages-lus')); recompterNotifications(); });
    fermerNotificationsDe(`/espace#messages/${conv.id}`);
  }, [sb, conv.id]);
  const [journal, setJournal] = useState<LigneJournal[]>([]);
  // Citation d'un message absent du fil : tout le fil lisible est chargé, ou la base ne le donne pas (d'avant mon arrivée)
  const [toutCharge, setToutCharge] = useState(false);
  const [introuvables, setIntrouvables] = useState<Set<string>>(() => new Set());
  const lire = useCallback(async () => {
    const { data } = await sb.from('messages').select('*').eq('canal_id', conv.id).order('created_at', { ascending: false }).limit(200);
    const recus = ((data as Msg[]) ?? []).reverse();
    setToutCharge(recus.length < 200);
    setMsgs((m) => {
      const enCours = (m ?? []).filter((x) => x.etat);   // garder les bulles en cours d'envoi et « Non envoyé »
      return [...recus, ...enCours];
    });
    // Groupe : entrées, départs, responsables, nom (la base ne donne que ce qui suit mon arrivée ; rien si la table manque)
    if (conv.groupe) {
      // noms donnés par la base à l'affichage (le journal n'en garde aucun) ; même heure : la création avant les ajouts
      const { data: j, error } = await sb.rpc('groupe_journal_lignes', { p_canal: conv.id, p_limite: 100 });
      if (!error) setJournal(((j as LigneJournal[]) ?? []).reverse());
    }
  }, [sb, conv.id, conv.groupe]);
  // Après les infos du groupe (ajout, retrait, nom), relire le journal
  const infosAvant = useRef(false);
  useEffect(() => { if (infosAvant.current && !infos && conv.groupe) lire(); infosAvant.current = infos; }, [infos]); // eslint-disable-line react-hooks/exhaustive-deps

  const lireReactions = useCallback(async () => {
    const { data, error } = await sb.rpc('reactions_canal', { p_canal: conv.id });
    if (error || !Array.isArray(data)) return;
    const m: Record<string, Reaction[]> = {};
    (data as Reaction[]).forEach((r) => { (m[r.message_id] ??= []).push(r); });
    setReactions(m);
  }, [sb, conv.id]);
  useEffect(() => {
    if (conv.section === 'annonces') return;
    lireReactions();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') lireReactions(); }, 30_000);
    return () => clearInterval(t);
  }, [lireReactions, conv.section]);
  // Membres d'un groupe (suggestions @) : seulement pour un groupe privé
  useEffect(() => {
    if (!conv.groupe) return;
    sb.rpc('groupe_infos', { p_canal: conv.id }).then(({ data }) => setMembres((((data as R | null)?.membres ?? []) as R[]).filter((m) => !m.moi).map((m) => ({ id: m.id, nom: m.nom }))));
  }, [sb, conv.id, conv.groupe, infos]);
  // Recherche dans la conversation
  useEffect(() => {
    const t = (cherche ?? '').trim();
    if (t.length < 2) { setTrouves(null); return; }
    let v = true;
    const h = setTimeout(() => { sb.rpc('chercher_messages', { p_q: t, p_canal: conv.id }).then(({ data, error }) => { if (v) setTrouves(error ? [] : (data as any[]) ?? []); }); }, 300);
    return () => { v = false; clearTimeout(h); };
  }, [sb, cherche, conv.id]);
  // Aller à un message (recherche, citation) : s'il est plus ancien que les 200 derniers, on charge depuis lui
  const allerA = useCallback(async (id: string) => {
    setVise(id);
    if (!(msgs ?? []).some((m) => m.id === id)) {
      const { data: x } = await sb.from('messages').select('created_at').eq('id', id).maybeSingle();
      if (!x) { setIntrouvables((s) => new Set(s).add(id)); return; }
      if (x?.created_at) {
        const { data } = await sb.from('messages').select('*').eq('canal_id', conv.id).gte('created_at', x.created_at).order('created_at').limit(500);
        if (data) setMsgs(data as Msg[]);
      }
    }
  }, [sb, conv.id, msgs]);
  useEffect(() => {
    if (!vise || !msgs) return;
    const el = document.getElementById(`m-${vise}`);
    if (!el) return;
    enBas.current = false;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('msg-vise');
    const t = window.setTimeout(() => { el.classList.remove('msg-vise'); setVise(null); }, 2200);
    return () => clearTimeout(t);
  }, [vise, msgs]);

  useEffect(() => {
    lire(); marquerLu();
    const ch = sb.channel(`c-${conv.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `canal_id=eq.${conv.id}` }, (pl: any) => {
        const n = pl.new as Msg;
        // Lot M : la bulle « en cours » ou « Non envoyé » porte déjà l'identifiant du message : le temps réel la confirme
        setMsgs((m) => ((m ?? []).some((x) => x.id === n.id) ? (m ?? []).map((x) => (x.id === n.id ? { ...n, _local: x._local, _localMini: x._localMini } : x)) : [...(m ?? []), n]));
        if (n.auteur_id !== p.id) {
          setAnnonce(`Nouveau message ${de(n.auteur_nom || 'un membre')} : ${String(n.contenu).slice(0, 120)}`);
          if (document.visibilityState === 'visible') marquerLu();
        } else acc.relire();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `canal_id=eq.${conv.id}` }, (pl: any) => {
        setMsgs((m) => (m ?? []).map((x) => (x.id === pl.new.id ? { ...x, ...pl.new } : x)));
      })
      .subscribe();
    // Le temps réel a pu couper pendant la veille : relire en revenant
    const vis = () => { if (document.visibilityState === 'visible') { lire(); marquerLu(); } };
    document.addEventListener('visibilitychange', vis);
    return () => { sb.removeChannel(ch); document.removeEventListener('visibilitychange', vis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, conv.id, p.id, lire, marquerLu]);

  useEffect(() => { const el = defil.current; if (el && enBas.current) el.scrollTop = el.scrollHeight; }, [msgs, ecrit.noms.length]);
  useEffect(() => { ecran.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }); }, []);

  /** Lot M : après un refus ou une coupure, le message est-il quand même arrivé ? (même identifiant, choisi par l'appareil) */
  const dejaArrive = async (id: string) => {
    const { data } = await sb.from('messages').select('*').eq('id', id).eq('auteur_id', p.id).maybeSingle();
    return (data as Msg | null) ?? null;
  };
  const envoyer = async (contenu: string, remplace?: string, extra?: { reponse_a?: string | null; mentions?: string[] | null }) => {
    // L'identifiant est choisi ici et gardé pour « Réessayer » : la base refuse un second message avec le même (clé primaire)
    const ancien = remplace ? (msgs ?? []).find((x) => x.id === remplace) : null;
    const plus = extra ?? { reponse_a: ancien?.reponse_a ?? null, mentions: ancien?.mentions ?? null };
    const tmp: Msg = { id: remplace ?? uuid(), canal_id: conv.id, auteur_id: p.id, auteur_nom: 'Vous', contenu, created_at: new Date().toISOString(), etat: 'envoi', ...plus };
    setMsgs((m) => (remplace ? (m ?? []).map((x) => (x.id === remplace ? tmp : x)) : [...(m ?? []), tmp]));
    enBas.current = true;
    let { data, error } = await sb.from('messages').insert({ id: tmp.id, canal_id: conv.id, contenu,
      ...(plus.reponse_a ? { reponse_a: plus.reponse_a } : {}), ...(plus.mentions?.length ? { mentions: plus.mentions } : {}) }).select('*').single();
    if (error || !data) { const la = await dejaArrive(tmp.id); if (la) { data = la; error = null; } }
    if (error || !data) {
      const raison = conv.lecture_seule ? 'Seul le gouvernement écrit dans les annonces.' : messageErreur(error);
      setMsgs((m) => (m ?? []).map((x) => (x.id === tmp.id ? { ...x, etat: 'erreur', erreur: raison } : x)));
      setTexte((t) => t || contenu);   // le texte tapé n'est jamais perdu
      toast(raison, { type: 'err' });
      return;
    }
    setMsgs((m) => { const sans = (m ?? []).filter((x) => x.id !== tmp.id); return sans.some((x) => x.id === (data as Msg).id) ? sans : [...sans, data as Msg]; });
    acc.relire();
  };
  const soumettre = (e: React.FormEvent) => {
    e.preventDefault(); const c = texte.trim(); if (!c) return;
    // Lot M : le texte revenu dans le champ après une coupure, renvoyé tel quel = « Réessayer » (même identifiant, jamais de double)
    const echoue = (msgs ?? []).find((x) => x.etat === 'erreur' && !x._spec && x.contenu === c);
    const mentions = cites.filter((m) => c.includes(`@${m.nom.split(' ')[0]}`)).map((m) => m.id);
    setTexte(''); setCites([]);
    envoyer(c, echoue?.id, echoue ? undefined : { reponse_a: reponse?.id ?? null, mentions });
    setReponse(null); champ.current?.focus();
  };

  /* -------- Pièces : vocal, photo, vidéo, document. Dépôt dans le rangement privé, puis le message (règles de la base). */
  const envoyerPiece = async (x: Envoi, remplace?: string) => {
    const id = remplace ?? uuid();
    x.base = x.base ?? `${conv.id}/${p.id}/${uuid()}`;   // même fichier à chaque essai
    const lib = x.genre === 'vocal' ? 'Message vocal' : x.genre === 'photo' ? 'Photo' : x.genre === 'video' ? 'Vidéo' : `Document : ${x.nom}`;
    const tmp: Msg = { id, canal_id: conv.id, auteur_id: p.id, auteur_nom: 'Vous', contenu: lib, created_at: new Date().toISOString(), etat: 'envoi',
      piece_genre: x.genre, piece_duree_ms: x.ms, piece_nom: x.nom, piece_taille: x.blob.size, piece_largeur: x.largeur, piece_hauteur: x.hauteur,
      piece_legende: x.legende || null, _local: x.local, _localMini: x.localMini, _spec: x };
    setMsgs((m) => (remplace ? (m ?? []).map((y) => (y.id === remplace ? tmp : y)) : [...(m ?? []), tmp]));
    enBas.current = true;
    const echec = (raison: string) => {
      setMsgs((m) => (m ?? []).map((y) => (y.id === id ? { ...y, etat: 'erreur', erreur: raison } : y)));
      toast(raison, { type: 'err', duree: 7000 });
    };
    const bucket = bucketDe(x.genre);
    const base = x.base;
    const chemin = `${base}.${x.ext}`;
    let { error: e1 } = await sb.storage.from(bucket).upload(chemin, x.blob, { contentType: x.type, upsert: false });
    if (e1 && !dejaDepose(e1) && x.secours && !/Failed to fetch|NetworkError|network|fetch failed/i.test(String(e1.message ?? ''))) {
      // MP3 refusé : l'enregistrement d'origine est essayé à la place. S'il passe, la base n'accepte pas encore le MP3
      // (SQL pas passé) : les suivants partent directement en original. S'il est refusé aussi (limite de 40 fichiers,
      // session expirée…), la conversion reste active.
      Object.assign(x, x.secours); x.secours = undefined; x.mp3Refuse = true;
      return envoyerPiece(x, id);
    }
    if (!e1 && x.mp3Refuse) marquerMp3Refuse();
    if (e1 && !dejaDepose(e1)) { echec(/exceeded|too large|413/i.test(e1.message) ? 'Fichier trop lourd pour être envoyé.' : 'Le fichier n’est pas parti : la connexion a dû couper. Touchez « Réessayer ».'); return; }
    let mini: string | null = null;
    if (x.genre === 'video' && x.mini) {
      const { error: e2 } = await sb.storage.from('pieces_messages').upload(`${base}.mini.jpg`, x.mini, { contentType: 'image/jpeg', upsert: false });
      if (!e2 || dejaDepose(e2)) mini = `${base}.mini.jpg`;
    }
    const rep = remplace ? (msgs ?? []).find((y) => y.id === remplace)?.reponse_a : reponse?.id;
    if (!remplace) setReponse(null);
    let { data, error } = await sb.from('messages').insert({
      ...(rep ? { reponse_a: rep } : {}),
      id, canal_id: conv.id, contenu: x.legende?.trim() || '', piece_genre: x.genre, piece_chemin: chemin, piece_mini: mini, piece_nom: x.nom ?? null,
      piece_mime: x.type, piece_taille: x.blob.size, piece_duree_ms: x.ms != null ? Math.round(x.ms) : null,
      piece_largeur: x.largeur ?? null, piece_hauteur: x.hauteur ?? null,
    }).select('*').single();
    if (error || !data) { const la = await dejaArrive(id); if (la) { data = la; error = null; } }   // déjà parti au premier essai
    if (error || !data) {
      // Refus de la base : rien ne reste dans le rangement. Coupure : le fichier reste pour « Réessayer » (même chemin)
      if (!/Failed to fetch|NetworkError|network|fetch failed/i.test(String(error?.message ?? ''))) {
        sb.storage.from(bucket).remove([chemin, ...(mini ? [mini] : [])]).then(() => {}, () => {});
        x.base = undefined;
      }
      echec(messageErreur(error)); return;
    }
    const d = { ...(data as Msg), _local: x.local, _localMini: x.localMini } as Msg;
    setMsgs((m) => { const sans = (m ?? []).filter((y) => y.id !== id); return sans.some((y) => y.id === d.id) ? sans : [...sans, d]; });
    acc.relire();
  };
  const choisiPiece = async (f: File, genre: 'media' | 'document') => {
    setMenuPj(false);
    const b = await preparer(f, genre);
    if (typeof b === 'string') { toast(b, { type: 'err', duree: 8000 }); return; }
    setBrouillon(b);
  };
  const envoyerBrouillon = (legende: string) => {
    const b = brouillon; setBrouillon(null); if (!b) return;
    envoyerPiece({ genre: b.genre, blob: b.fichier, type: b.type, ext: b.ext, ms: b.ms, largeur: b.largeur, hauteur: b.hauteur, nom: b.nom, mini: b.mini,
      legende, local: b.url, localMini: b.mini ? URL.createObjectURL(b.mini) : null });
    champ.current?.focus();
  };
  const envoyerVocal = (v: VocalPret) => {
    const r = vocal.resultat; vocal.vider(); if (!r) return;
    // v : MP3 si l'enregistrement WebM a été converti (lisible sur iPhone), sinon l'original (AAC de l'iPhone, du Mac…)
    envoyerPiece({ genre: 'vocal', blob: v.blob, type: v.type, ext: v.ext, ms: Math.max(1000, v.ms), local: r.url, secours: v.secours });
  };

  /* -------- Micro : maintenir (relâcher = aperçu, glisser à gauche = annuler) ou toucher pour commencer et pour finir */
  const geste = useRef<{ x: number; t: number } | null>(null);
  const ignorerClic = useRef(false);
  const [maintien, setMaintien] = useState(false);
  const enregistre = vocal.etat === 'enreg' || vocal.etat === 'demande';
  const microDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || enregistre) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* rien */ }
    geste.current = { x: e.clientX, t: Date.now() }; setMaintien(true); vocal.demarrer();
  };
  const microMove = (e: React.PointerEvent) => {
    const g = geste.current;
    if (g && e.clientX - g.x < -80) { geste.current = null; setMaintien(false); ignorerClic.current = true; vocal.annuler(); toast('Message vocal annulé.'); }
  };
  const microUp = () => {
    const g = geste.current; geste.current = null;
    if (!g) return;
    ignorerClic.current = true; setMaintien(false);
    if (Date.now() - g.t >= 450 && vocal.etat === 'enreg') vocal.arreter();   // sinon : mode « toucher », on continue
  };
  const microClic = () => {
    if (ignorerClic.current) { ignorerClic.current = false; return; }
    if (vocal.etat === 'enreg') vocal.arreter(); else if (vocal.etat === 'repos') vocal.demarrer();
  };

  const retirer = async (m: Msg) => {
    setAction(null);
    if (!(await confirmer({ question: 'Retirer ce message ?', detail: m.piece_genre
      ? 'Les autres verront « Message retiré par son auteur », et plus personne ne verra le fichier. Il est gardé 30 jours, pour le seul cercle de modération si quelqu’un le signale, puis effacé.'
      : 'Les autres verront « Message retiré par son auteur ». Il disparaît aussi de leurs notifications.', oui: 'Retirer', danger: true }))) return;
    // Lot M : jamais d'effacement direct (la base le refuse) : le retrait garde l'original pour un éventuel signalement
    const { error } = await sb.rpc('retirer_mon_message', { p_id: m.id });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    // Vague 6 (P73-2) : le fichier n'est plus effacé tout de suite (preuve gardée 30 jours pour un signalement) ; invisible pour tous
    toast('Message retiré.'); lire();
  };
  const bloquer = async (autre: string | null | undefined, nom: string) => {
    setAction(null);
    if (!autre) return;
    if (!(await confirmer({ question: `Bloquer ${nom} ?`, detail: 'Cette personne ne pourra plus vous écrire ni vous envoyer de notification. Vous pourrez la débloquer dans Moi, Sécurité.', oui: 'Bloquer', danger: true }))) return;
    const { error } = await sb.rpc('bloquer_membre', { p_autre: autre });
    if (error) { toast(fonctionAbsente(error) ? 'Le blocage arrive avec la prochaine mise à jour. En attendant, écrivez à la maison.' : messageErreur(error), { type: 'err' }); return; }
    toast(`${nom} est bloqué.`); recharger(); if (conv.section === 'prive') fermer();
  };
  const texteDe = (m: Msg) => (m.piece_genre ? (m.piece_legende || '') : m.contenu);
  const copier = async (m: Msg) => { setAction(null); try { await navigator.clipboard.writeText(texteDe(m)); toast('Texte copié.'); } catch { toast('Copie impossible sur ce téléphone.', { type: 'err' }); } };

  // Appui long sur une bulle (téléphone) ou clic droit : les gestes du message (et « Lu par »)
  const appui = useRef<number | null>(null);
  // Lot M : un message retiré par son auteur reste signalable par les autres (30 jours, la base garde l'original)
  const aDesGestes = (m: Msg) => !m.etat && (!m.retire_le || (m.retire_motif === 'auteur' && m.auteur_id !== p.id));
  const gestes = (m: Msg) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === 'mouse' || !aDesGestes(m)) return; appui.current = window.setTimeout(() => setAction(m), 500); },
    onPointerUp: () => { if (appui.current) clearTimeout(appui.current); },
    onPointerLeave: () => { if (appui.current) clearTimeout(appui.current); },
    onPointerCancel: () => { if (appui.current) clearTimeout(appui.current); },
    onContextMenu: (e: React.MouseEvent) => { if (!aDesGestes(m)) return; e.preventDefault(); setAction(m); },
  });

  const groupes = useMemo(() => {
    const g: { jour: string; m: Msg[] }[] = [];
    // Lignes du journal glissées à leur heure parmi les messages (seulement depuis le plus ancien message chargé)
    const premier = (msgs ?? []).find((m) => !m.etat)?.created_at;
    const sys: Msg[] = journal.filter((j) => !premier || (msgs ?? []).length < 200 || j.le >= premier)
      .map((j, k) => ({ id: `sys-${k}-${j.le}`, created_at: j.le, _sys: phraseJournal(j, p.id) } as Msg));
    const tous = sys.length ? [...(msgs ?? []), ...sys].sort((a, b) => (a.etat && !b.etat ? 1 : !a.etat && b.etat ? -1 : String(a.created_at).localeCompare(String(b.created_at)))) : (msgs ?? []);
    tous.forEach((m) => {
      const j = jourLisible(m.created_at);
      if (g.length && g[g.length - 1].jour === j) g[g.length - 1].m.push(m); else g.push({ jour: j, m: [m] });
    });
    return g;
  }, [msgs, journal, p.id]);
  const nomCourt = (n?: string | null) => (n || 'Quelqu’un').split(' ')[0];
  const ecritTexte = ecrit.noms.length ? (conv.section === 'prive' ? 'écrit…' : ecrit.noms.length === 1 ? `${ecrit.noms[0]} écrit…` : `${ecrit.noms.length} personnes écrivent…`) : '';
  const sousTitre = ecritTexte || (conv.section === 'prive' ? presenceLisible(presence) || 'Vous deux seulement'
    : conv.groupe ? `${conv.nb_membres ?? ''} membre${(conv.nb_membres ?? 0) > 1 ? 's' : ''}`
    : conv.description || (conv.section === 'annonces' ? 'Informations officielles' : 'Salon de la maison'));
  const parId = useMemo(() => new Map((msgs ?? []).map((m) => [m.id, m])), [msgs]);
  const reagir = async (m: Msg, emoji: string) => {
    setAction(null);
    const mien = (reactions[m.id] ?? []).find((r) => r.moi);
    const { error } = await sb.rpc('reagir', { p_message: m.id, p_emoji: mien?.emoji === emoji ? null : emoji });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    lireReactions();
  };
  const sourdine = async (duree: '8h' | 'semaine' | 'toujours' | 'non') => {
    setAction(null);
    const { error } = await sb.rpc('regler_sourdine', { p_canal: conv.id, p_duree: duree });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(duree === 'non' ? 'Les notifications de cette conversation reprennent.' : 'Conversation en sourdine.'); recharger();
  };
  // @mention : « @Fa » propose les membres du groupe dont le prénom commence ainsi
  const motAt = conv.groupe ? (/(^|\s)@([^\s@]{0,20})$/.exec(texte)?.[2] ?? null) : null;
  const suggestions = motAt !== null ? membres.filter((m) => m.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .startsWith(motAt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))).slice(0, 5) : [];
  const citer = (m: Membre) => {
    const prenom = m.nom.split(' ')[0];
    setTexte((t) => t.replace(/@([^\s@]{0,20})$/, `@${prenom} `));
    setCites((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
    champ.current?.focus();
  };
  const etatDe = (m: Msg): EtatCoche => (m.etat === 'envoi' ? 'envoi' : m.etat ? 'aucun' : acc.etat(m.created_at));
  const montrerMicro = vocal.possible && !texte.trim() && vocal.etat !== 'apercu';

  return (
    <div className="msg-fil-ecran" ref={ecran}>
      <header className="msg-fil-tete">
        <button type="button" className="msg-retour" onClick={fermer} aria-label="Revenir à la liste des messages"><Picto n="retour" /><span className="msg-retour-l">Messages</span></button>
        <AvConv c={conv} taille="s" enLigne={!!presence?.enLigne} />
        {conv.groupe
          ? <button type="button" className="msg-fil-nom msg-fil-nom-btn" onClick={() => setInfos(true)} aria-label={`${conv.nom} : infos du groupe, membres`}><h1 tabIndex={-1}>{conv.nom}</h1>
              <small className={ecritTexte ? 'ecrit' : undefined}>{sousTitre}</small></button>
          : <span className="msg-fil-nom"><h1 tabIndex={-1}>{conv.nom}</h1>
              <small className={ecritTexte ? 'ecrit' : presence?.enLigne && conv.section === 'prive' ? 'en-ligne' : undefined}>{sousTitre}</small></span>}
        <button type="button" className="btn-icone msg-tete-medias" onClick={() => setCherche(cherche === null ? '' : null)} aria-label="Chercher dans la conversation" aria-pressed={cherche !== null}><Picto n="loupe" /></button>
        <button type="button" className="btn-icone msg-opt-tete" onClick={() => setAction('canal')} aria-label={`Options de la conversation ${conv.section === 'prive' ? `avec ${conv.nom}` : conv.nom}`}><Picto n="points" /></button>
      </header>
      {cherche !== null && (
        <div className="msg-cherche">
          <label className="recherche msg-recherche"><Picto n="loupe" /><span className="sr">Chercher dans cette conversation</span>
            <input className="input" type="search" autoFocus placeholder="Chercher dans cette conversation" value={cherche} onChange={(e) => setCherche(e.target.value)} /></label>
          {trouves && (trouves.length ? (
            <ul className="msg-trouves">{trouves.map((t) => <li key={t.id}><button type="button" onClick={() => { setCherche(null); allerA(t.id); }}>
              <b>{t.auteur}</b> · <time dateTime={t.le}>{quandCourt(t.le)}</time><span>{t.extrait}</span></button></li>)}</ul>
          ) : <p className="muted">Aucun message ne contient « {cherche.trim()} ».</p>)}
        </div>)}

      <div className="msg-defil" ref={defil} onScroll={(e) => { const el = e.currentTarget; enBas.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        <div className="sr" aria-live="polite">{annonce}</div>
        {msgs === null ? <p className="muted">…</p> : msgs.length === 0 && !journal.length ? (
          <p className="msg-vide">{conv.lecture_seule ? 'Aucune annonce pour l’instant. Le gouvernement publie ici les informations officielles.'
            : conv.section === 'prive' ? `Écrivez le premier message à ${conv.nom}.` : 'Pas encore de message dans ce salon. Dites bonjour !'}</p>
        ) : (
          <ol className="msg-fil" aria-label={`Messages avec ${conv.nom}`}>
            {groupes.map((g) => (
              <li key={g.jour} className="msg-jour-bloc">
                <span className="msg-jour">{g.jour}</span>
                <ol className="msg-fil">
                  {g.m.map((m, k) => {
                    if (m._sys) return <li key={m.id} className="msg-systeme">{m._sys}</li>;
                    const moi = m.auteur_id === p.id;
                    const suite = k > 0 && g.m[k - 1].auteur_id === m.auteur_id;
                    const piece = m.piece_genre && !m.piece_retire_le && !m.retire_le;
                    return (
                      <li key={m.id} id={`m-${m.id}`} className={`msg-bulle${moi ? ' moi' : ' recu'}${suite ? ' suite' : ''}${m.retire_le ? ' retire' : ''}${m.etat ? ` ${m.etat}` : ''}${piece ? ` avec-${m.piece_genre}` : ''}`} {...gestes(m)}>
                        {!moi && !suite && conv.section !== 'prive' && <b className="msg-auteur">{m.auteur_nom}</b>}
                        {m.transfere_de && !m.retire_le && <span className="msg-transfere"><Picto n="envoyer" />Transféré</span>}
                        {m.reponse_a && !m.retire_le && (() => { const c = parId.get(m.reponse_a);
                          // message cité que l'on ne peut pas lire (d'avant mon arrivée) : rien à toucher
                          if (!c && (toutCharge || introuvables.has(m.reponse_a))) return (
                            <div className="msg-citation inerte"><span>{conv.groupe ? 'Message d’avant votre arrivée' : 'Message indisponible'}</span></div>);
                          return (
                          <button type="button" className="msg-citation" onClick={() => allerA(m.reponse_a)} aria-label={`Répond à ${c ? (c.auteur_id === p.id ? 'votre message' : `un message ${de(c.auteur_nom)}`) : 'un message'} : voir`}>
                            <b>{c ? (c.auteur_id === p.id ? 'Vous' : c.auteur_nom) : 'Message'}</b><span>{c ? (c.retire_le ? 'Message retiré.' : String(c.contenu).slice(0, 120)) : 'Message plus ancien : touchez pour le voir'}</span></button>); })()}
                        {piece && m.piece_genre === 'vocal' ? <LecteurVocal id={m.id} chemin={m.piece_chemin} urlLocale={m._local} ms={m.piece_duree_ms} auteur={moi ? undefined : nomCourt(m.auteur_nom)} moi={moi} />
                          : piece ? <><PieceBulle m={m} ouvrir={setVue} />{m.piece_legende && <p><TexteLie texte={m.piece_legende} /></p>}</>
                            : <p>{m.retire_le || m.etat ? m.contenu : <TexteLie texte={m.contenu} />}</p>}
                        <span className="msg-pied">
                          {m.etat === 'erreur' ? <><span className="msg-err" role="alert">Non envoyé{m.erreur ? ` : ${m.erreur}` : ''}</span><button type="button" className="lien" onClick={() => (m._spec ? envoyerPiece(m._spec, m.id) : envoyer(m.contenu, m.id))}>Réessayer</button>
                              <button type="button" className="lien" onClick={() => setMsgs((l) => (l ?? []).filter((x) => x.id !== m.id))}>Effacer</button></>
                            : <time dateTime={m.created_at}>{fmtHeure(m.created_at)}</time>}
                          {moi && !m.retire_le && m.etat !== 'erreur' && <Coches e={etatDe(m)} />}
                          {aDesGestes(m) && <button type="button" className="msg-opt" onClick={() => setAction(m)} aria-label={`Options du message${moi ? '' : ` ${de(m.auteur_nom)}`}${moi && conv.section !== 'annonces' ? ', et qui l’a lu' : ''}`}><Picto n="points" /></button>}
                        </span>
                        {!m.retire_le && (reactions[m.id] ?? []).length > 0 && (
                          <span className="msg-reactions">{(reactions[m.id] ?? []).map((r) => (
                            <button key={r.emoji} type="button" className={r.moi ? 'moi' : undefined} onClick={() => reagir(m, r.emoji)} aria-label={`${r.emoji} ${r.nombre} : ${r.noms}${r.moi ? '. Touchez pour retirer la vôtre' : ''}`}>
                              {r.emoji}{r.nombre > 1 && <small>{r.nombre}</small>}</button>))}</span>)}
                      </li>);
                  })}
                </ol>
              </li>))}
            {ecrit.noms.length > 0 && <li className="msg-ecrit" aria-hidden="true"><span className="msg-points"><i /><i /><i /></span>{conv.section !== 'prive' && <small>{ecritTexte}</small>}</li>}
          </ol>
        )}
      </div>

      <div className="msg-pied-fil">
        {vocal.erreur && <p className="voc-refus" role="alert"><span>{vocal.erreur}</span><button type="button" className="lien" onClick={() => vocal.setErreur('')}>Compris</button></p>}
        {conv.bloque ? <p className="msg-info">Vous avez bloqué ce membre. Débloquez-le dans Moi, Sécurité, pour lui écrire.</p>
          : conv.ne_recoit_plus ? <p className="msg-info" role="status">{conv.nom} ne reçoit plus vos messages. Vous pouvez relire la conversation, mais plus y écrire.</p>
          : !conv.lecture_seule && !valide && conv.section === 'salon' ? (
            <div className="msg-info"><p>Pour écrire dans ce salon, il faut une carte valable.</p><BoutonCarte aller={aller} className="btn sm" /></div>
          ) : ecrire ? (
            <>{reponse && (
              <div className="msg-reponse-bar"><span><b>Répondre à {reponse.auteur_id === p.id ? 'vous-même' : reponse.auteur_nom}</b><small>{String(reponse.contenu).slice(0, 100)}</small></span>
                <button type="button" className="btn-icone" onClick={() => setReponse(null)} aria-label="Ne plus répondre à ce message"><Picto n="croix" /></button></div>)}
            {suggestions.length > 0 && (
              <ul className="msg-suggestions" aria-label="Citer un membre du groupe">{suggestions.map((m) => <li key={m.id}><button type="button" onClick={() => citer(m)}>@{m.nom}</button></li>)}</ul>)}
            <form onSubmit={soumettre} className={`msg-composer${enregistre ? ' enreg' : ''}`}>
              {vocal.etat === 'apercu' && vocal.resultat ? <ApercuVocal enr={vocal.resultat} annuler={vocal.annuler} envoyer={envoyerVocal} /> : <>
                {enregistre ? <BarreEnregistrement ms={vocal.ms} maintien={maintien} annuler={() => { setMaintien(false); geste.current = null; vocal.annuler(); }} /> : <>
                  <button type="button" className="msg-joindre" onClick={() => setMenuPj(true)} aria-label="Joindre une photo, une vidéo ou un document"><Picto n="plus" /></button>
                  <label className="sr" htmlFor="msg-texte">Votre message à {conv.nom}</label>
                  <textarea id="msg-texte" ref={champ} className="input" value={texte} maxLength={4000} rows={1} onChange={(e) => { setTexte(e.target.value); if (e.target.value) ecrit.signaler(); }} placeholder="Écrire un message"
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 900) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
                </>}
                {montrerMicro || enregistre
                  ? <button key="micro" type="button" className={`msg-envoyer msg-micro${enregistre ? ' actif' : ''}${maintien ? ' maintenu' : ''}`}
                      onPointerDown={microDown} onPointerMove={microMove} onPointerUp={microUp} onPointerCancel={microUp} onClick={microClic}
                      onContextMenu={(e) => e.preventDefault()}
                      aria-label={enregistre && !maintien ? 'Arrêter et réécouter' : 'Enregistrer un message vocal (maintenir appuyé, ou toucher pour commencer puis pour finir)'}
                      aria-pressed={enregistre || undefined}><Ic n={enregistre && !maintien ? 'stop' : 'micro'} /></button>
                  : <button key="envoyer" className="msg-envoyer" disabled={!texte.trim()} aria-label="Envoyer"><Picto n="envoyer" /></button>}
              </>}
            </form></>
          ) : <p className="msg-info">Salon en lecture seule : le gouvernement y publie les informations officielles.</p>}
      </div>

      {action && (
        <FeuilleActions titre={action === 'canal' ? conv.nom : 'Ce message'} fermer={() => setAction(null)}>
          {action !== 'canal' && !action.retire_le && conv.section !== 'annonces' && (
            <div className="msg-reagir" role="group" aria-label="Réagir">{REACTIONS.map((e) => {
              const mien = (reactions[action.id] ?? []).find((r) => r.moi)?.emoji === e;
              return <button key={e} type="button" aria-pressed={mien} onClick={() => reagir(action, e)} aria-label={`Réagir ${e}`}>{e}</button>; })}</div>)}
          {action !== 'canal' && !action.retire_le && ecrire && <button type="button" onClick={() => { setReponse(action); setAction(null); champ.current?.focus(); }}>Répondre</button>}
          {action !== 'canal' && !action.retire_le && !action.piece_retire_le && conv.section !== 'annonces' && <button type="button" onClick={() => { setTransfert(action); setAction(null); }}>Transférer</button>}
          {action !== 'canal' && action.auteur_id === p.id && conv.section !== 'annonces' && <LuPar m={action} acc={acc} prive={conv.section === 'prive'} jeMontre={reglages?.montrer_lu !== false} feminin={conv.autre_feminin} />}
          {action !== 'canal' && action.auteur_id === p.id && !action.retire_le && <button type="button" onClick={() => retirer(action)}>Retirer mon message</button>}
          {action !== 'canal' && !action.retire_le && texteDe(action) && <button type="button" onClick={() => copier(action)}>Copier le texte</button>}
          {action !== 'canal' && action.auteur_id !== p.id && <button type="button" onClick={() => { setSignaler(action); setAction(null); }}>{action.piece_genre ? 'Signaler ce message ou ce fichier' : 'Signaler ce message'}</button>}
          {action !== 'canal' && action.auteur_id !== p.id && action.auteur_id && <button type="button" className="danger" onClick={() => bloquer(action.auteur_id, action.auteur_nom || 'ce membre')}>Bloquer {action.auteur_nom || 'ce membre'}</button>}
          {action === 'canal' && conv.groupe && <button type="button" onClick={() => { setAction(null); setInfos(true); }}>Infos du groupe</button>}
          {action === 'canal' && <button type="button" onClick={() => { setAction(null); setGalerie(true); }}>Médias et documents</button>}
          {action === 'canal' && <button type="button" onClick={() => { setAction(null); setCherche(''); }}>Chercher dans la conversation</button>}
          {action === 'canal' && (conv.section === 'prive' || conv.groupe) && (conv.sourdine
            ? <button type="button" onClick={() => sourdine('non')}>Réactiver les notifications</button>
            : <><button type="button" className="o" onClick={() => sourdine('8h')}>Sourdine 8 heures</button>
                <button type="button" className="o" onClick={() => sourdine('semaine')}>Sourdine 1 semaine</button>
                <button type="button" className="o" onClick={() => sourdine('toujours')}>Sourdine toujours</button></>)}
          {action === 'canal' && conv.section === 'prive' && conv.autre_id && <button type="button" className="danger" onClick={() => bloquer(conv.autre_id, conv.nom)}>Bloquer {conv.nom}</button>}
        </FeuilleActions>
      )}
      {signaler && <FeuilleSignaler m={signaler} fermer={() => setSignaler(null)} bloquer={() => bloquer(signaler.auteur_id, signaler.auteur_nom || 'ce membre')} />}
      {menuPj && <MenuPieces fermer={() => setMenuPj(false)} choisi={choisiPiece} />}
      {brouillon && <ApercuPiece b={brouillon} a={conv.nom} annuler={() => setBrouillon(null)} envoyer={envoyerBrouillon} />}
      {vue && <VuePiece m={vue} auteur={vue.auteur_id === p.id ? 'Vous' : vue.auteur_nom || 'Un membre'} fermer={() => setVue(null)} />}
      {transfert && <FeuilleTransfert m={transfert} moi={p.id} convs={liste} depuis={conv.id} fermer={() => setTransfert(null)}
        fait={(id, nom) => { setTransfert(null); toast(`Transféré à ${nom}.`); void id; }} />}
      {infos && conv.groupe && <InfosGroupe canal={conv.id} moi={p.id} fermer={() => setInfos(false)} change={recharger} quitte={() => { setInfos(false); recharger(); fermer(); }} />}
      {galerie && <MediasConversation canal={conv.id} nom={conv.nom} fermer={() => setGalerie(false)} ouvrir={(m) => setVue(m as Msg)} />}
    </div>
  );
}

const NOTE_MINEUR = 'Pour protéger les jeunes, la maison ne montre pas quand un mineur hors de votre famille reçoit ou lit un message.';

/** « Lu par », « Reçu par », « Pas encore arrivé » (appui long sur un de mes messages). */
function LuPar({ m, acc, prive, jeMontre, feminin }: { m: Msg; acc: ReturnType<typeof useAccuses>; prive: boolean; jeMontre: boolean; feminin?: boolean | null }) {
  if (!acc.liste?.length) return <p className="msg-lu-par vide">Envoyé à {fmtHeure(m.created_at)}.</p>;
  const d = acc.detail(m.created_at);
  const noms = (l: { nom: string }[]) => l.map((a) => a.nom).join(', ');
  if (prive && acc.etat(m.created_at) === 'envoye') return (
    <div className="msg-lu-par">
      <p><span className="msg-accuse" aria-hidden="true" /><b>Envoyé</b><small>{NOTE_MINEUR}</small></p>
    </div>);
  if (prive) {
    const e = acc.etat(m.created_at);
    return (
      <div className="msg-lu-par">
        <p><span className={`msg-accuse${e === 'lu' ? ' lu' : ''}`}>{e === 'lu' ? <Picto n="coche2" /> : e === 'recu' ? <Picto n="coche" /> : <Picto n="horloge" />}</span>
          <b>{e === 'lu' ? 'Lu' : e === 'recu' ? 'Reçu' : 'Pas encore arrivé'}</b>
          <small>{e === 'parti' ? `${acc.liste[0].nom} ne s’est pas ${accord('connecté', feminin)} depuis l’envoi.` : `Envoyé à ${fmtHeure(m.created_at)}`}</small></p>
        {!jeMontre ? <small className="msg-lu-note">Vous ne montrez pas quand vous lisez : vous ne voyez pas non plus les lectures des autres (Moi, Ce que les autres voient).</small>
          : d.masque && e !== 'lu' ? <small className="msg-lu-note">Cette personne ne montre pas quand elle lit.</small> : null}
      </div>);
  }
  return (
    <div className="msg-lu-par">
      {d.lu.length > 0 && <p><span className="msg-accuse lu"><Picto n="coche2" /></span><b>Lu par</b><small>{noms(d.lu)}</small></p>}
      {d.recu.length > 0 && <p><span className="msg-accuse"><Picto n="coche" /></span><b>Reçu par</b><small>{noms(d.recu)}</small></p>}
      {d.attente.length > 0 && <p><span className="msg-accuse"><Picto n="horloge" /></span><b>Pas encore arrivé</b><small>{noms(d.attente)}</small></p>}
      {d.protege.length > 0 && <p><span className="msg-accuse" aria-hidden="true" /><b>Envoyé</b><small>{noms(d.protege)}. {NOTE_MINEUR}</small></p>}
      {!jeMontre ? <small className="msg-lu-note">Vous ne montrez pas quand vous lisez : vous ne voyez pas non plus les lectures des autres.</small>
        : d.masque ? <small className="msg-lu-note">Certaines personnes ne montrent pas quand elles lisent.</small> : null}
    </div>);
}

/* ---------------------------------------------------------------- Feuilles du bas (gestes d'un message, signalement) */
function FeuilleActions({ titre, fermer, children }: { titre: string; fermer: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    return () => { removeEventListener('keydown', esc); avant?.focus?.(); };
  }, [fermer]);
  // Portail : la rubrique animée (transform) ne doit pas servir de cadre à la feuille
  return createPortal(
    <>
      <div className="msg-voile" onClick={fermer} />
      <div className="msg-feuille" role="dialog" aria-modal="true" aria-label={titre} ref={ref}>
        <p className="msg-feuille-t">{titre}</p>
        <div className="msg-feuille-actions">{children}<button type="button" className="o" onClick={fermer}>Fermer</button></div>
      </div>
    </>, document.body);
}

function FeuilleSignaler({ m, fermer, bloquer }: { m: Msg; fermer: () => void; bloquer: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [motif, setMotif] = useState('');
  const [precision, setPrecision] = useState('');
  const [aussiBloquer, setAussiBloquer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc);
  }, [fermer]);
  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); if (!motif) return; setEnvoi(true);
    const { data, error } = await sb.rpc('signaler_contenu', { p_type: 'message', p_id: m.id, p_motif: motif, p_precision: precision.trim() || null });
    setEnvoi(false);
    // Lot M : plus de repli par e-mail. Le signalement reste ouvert tant qu'il n'est pas parti (le choix est gardé)
    if (error) { toast(fonctionAbsente(error) ? 'Le signalement n’a pas pu partir. Réessayez dans un moment.' : messageErreur(error), { type: 'err', duree: 7000 }); return; }
    toast(data === 'deja' ? 'Vous avez déjà signalé ce message. Le bureau le regarde.'
      : 'Merci. Le bureau regarde ce message, et seulement lui, pas votre conversation. Votre nom n’est pas donné à l’auteur. La décision vous sera envoyée.', { duree: 7000 });
    fermer(); if (aussiBloquer) bloquer();
  };
  return createPortal(
    <>
      <div className="msg-voile" onClick={fermer} />
      <div className="msg-feuille" role="dialog" aria-modal="true" aria-labelledby="sig-t" ref={ref}>
        <form onSubmit={envoyer} className="msg-signaler">
          <p className="msg-feuille-t" id="sig-t">Signaler ce message</p>
          <p className="msg-sig-aide">Le bureau (présidence, secrétariat, pôle Communication) reçoit ce message seul, jamais votre conversation.</p>
          <fieldset><legend className="sr">Pourquoi ?</legend>
            {MOTIFS.map(([k, l]) => <label key={k} className="msg-choix"><input type="radio" name="motif" value={k} checked={motif === k} onChange={() => setMotif(k)} /><span>{l}</span></label>)}
          </fieldset>
          <label className="msg-champ">Un mot pour le bureau (facultatif)
            <textarea className="input" maxLength={300} value={precision} onChange={(e) => setPrecision(e.target.value)} /></label>
          {m.auteur_id && <label className="msg-choix"><input type="checkbox" checked={aussiBloquer} onChange={(e) => setAussiBloquer(e.target.checked)} /><span>Bloquer aussi {m.auteur_nom || 'ce membre'}</span></label>}
          <div className="msg-feuille-actions ligne"><button type="button" className="o" onClick={fermer}>Annuler</button><button disabled={!motif || envoi}>{envoi ? 'Envoi…' : 'Signaler'}</button></div>
        </form>
      </div>
    </>, document.body);
}
