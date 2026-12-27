'use client';
// « À traiter » du back-office, en trois parties (décision du président, 27/12) :
//  1. Dossiers des adhérents (mes_a_traiter + mes_a_traiter_parcours) : urgences en tête, puis retard selon le parcours,
//     une seule action principale par carte, numéro DOS-, permanence décès (« Appeler la famille »).
//  2. Ressources et offres à trier (a_trier, trier_a_trier) : liste compacte, cases à cocher, décisions EN LOT
//     (Garder / Écarter / Plus tard), puis destinations (Envoyer aux personnes concernées avec aperçu, Mettre en avant sur
//     l'accueil). Valider n'est pas diffuser. Les autres propositions (mots joola, villages, contenus) en lignes courtes.
//  3. Nouveaux inscrits : regroupés, « Accueilli·e » en un geste (marquer_accueilli, lot L4).
// Le compteur de la navigation ne compte que les parties 1 et 3. Repli propre si la base n'a pas encore les fonctions.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate } from '@/lib/donnees';
import { EVT_NOTIF, ouvrirLien } from '@/components/Notifications';
import '@/components/notifications.css';
import './parcours.css';
import { Feuille, Ico, nomDe, telNet, useAdmin, whatsapp, type R } from './outils';
import Avatar from './Avatar';
import { paramDossier } from '@/lib/dossier';
import { CarteDeces, CarteSuppression, useDecesAConfirmer } from './DecesSignales';
import { fonctionManquante, messageBase } from '@/lib/parcours';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';

export type LigneATraiter = { type: string; titre: string; pole_id: string | null; depuis: string | null; en_retard: boolean | null; qui: string | null; url: string | null; bouton: string | null;
  personne_id?: string | null; profil_id?: string | null; prenom?: string | null; pour_prenom?: string | null; demande_id?: string | null; urgente?: boolean | null };
type Etat = { lignes: LigneATraiter[] | null; erreur: boolean };

/** Lignes rangées dans « À trier » (propositions à vérifier), jamais dans les dossiers. */
const PROPOSITIONS = new Set(['mot_joola', 'village', 'a_revoir', 'ressource']);

let etat: Etat = { lignes: null, erreur: false };
let abonnes = 0;
let arret: (() => void) | null = null;
let enCours: Promise<void> | null = null;
const ecouteurs = new Set<() => void>();

// Urgent d'abord, puis le retard (selon le parcours), puis le plus ancien ; jamais rouge pour un contenu à revoir
const urgente = (l: LigneATraiter) => !!l.urgente || /\(urgente\)$/.test(l.titre);
const trier = (a: LigneATraiter, b: LigneATraiter) =>
  Number(urgente(b)) - Number(urgente(a))
  || Number(!!b.en_retard) - Number(!!a.en_retard)
  || (a.depuis ? +new Date(a.depuis) : Infinity) - (b.depuis ? +new Date(b.depuis) : Infinity);

/** Relit mes_a_traiter et mes_a_traiter_parcours (les appels simultanés n'en font qu'un). */
export function rafraichirATraiter() {
  if (enCours) return enCours;
  enCours = (async () => {
    const sb = createClient();
    const [{ data, error }, parcours, courrier] = await Promise.all([
      sb.rpc('mes_a_traiter'),
      sb.rpc('mes_a_traiter_parcours').then((r) => r, () => ({ data: null, error: true })),
      // L13 : « Courrier à trier » (une ligne par pôle dirigé) ; absent tant que la base n'a pas L13
      sb.rpc('courrier_a_traiter').then((r) => r, () => ({ data: null, error: true })),
    ]);
    const base = ((data ?? []) as LigneATraiter[]).map((l) => ({ ...l }));
    const enPlusBrut = !parcours.error && Array.isArray(parcours.data) ? (parcours.data as LigneATraiter[]) : [];
    // G10 : l'échéance du parcours ne se jette plus, elle se fusionne avec la ligne de la demande
    const parDem = new Map(enPlusBrut.filter((l) => l.type === 'dossier_echeance' && l.demande_id).map((l) => [l.demande_id as string, l]));
    base.forEach((l) => { const p = l.demande_id ? parDem.get(l.demande_id) : undefined; if (p) { l.en_retard = !!(l.en_retard || p.en_retard); l.urgente = !!(l.urgente || p.urgente); } });
    const enMain = new Set(base.filter((l) => l.demande_id).map((l) => l.demande_id));
    const enPlus = enPlusBrut.filter((l) => !(l.type === 'dossier_echeance' && l.demande_id && enMain.has(l.demande_id)));
    if (!courrier.error && Array.isArray(courrier.data)) enPlus.push(...(courrier.data as LigneATraiter[]));
    etat = error ? { lignes: etat.lignes, erreur: true } : { lignes: [...base, ...enPlus].sort(trier), erreur: false };
    ecouteurs.forEach((f) => f());
  })().finally(() => { enCours = null; });
  return enCours;
}

function demarrer() {
  rafraichirATraiter();
  const f = () => rafraichirATraiter();
  window.addEventListener(EVT_NOTIF, f);
  const t = setInterval(f, 120000);
  return () => { window.removeEventListener(EVT_NOTIF, f); clearInterval(t); };
}
function sAbonner(f: () => void) {
  ecouteurs.add(f);
  if (abonnes++ === 0) arret = demarrer();
  return () => { ecouteurs.delete(f); if (--abonnes === 0) { arret?.(); arret = null; } };
}
const sansAbonnement = () => () => {};
const VIDE: Etat = { lignes: null, erreur: false };
let compte: Etat = VIDE; let compteDe: LigneATraiter[] | null = null;

/** Lignes « À traiter » (dossiers des adhérents et nouveaux inscrits ; sans les propositions à trier). */
export function useATraiter(actif = true): Etat {
  const brut = useSyncExternalStore(actif ? sAbonner : sansAbonnement, () => (actif ? etat : VIDE), () => VIDE);
  if (!actif) return VIDE;
  if (compteDe !== brut.lignes) { compteDe = brut.lignes; compte = { lignes: brut.lignes ? brut.lignes.filter((l) => !PROPOSITIONS.has(l.type)) : null, erreur: brut.erreur }; }
  else compte = { ...compte, erreur: brut.erreur };
  return compte;
}
function useToutesLignes(): Etat {
  return useSyncExternalStore(sAbonner, () => etat, () => VIDE);
}

const nomPole = (id?: string | null) => (id ? POLES.find((p) => p.id === id)?.nom ?? id : '');
/** Nom court d'un pôle pour les listes : « Juridique & Protection des familles » → « Juridique ». */
const poleCourt = (id?: string | null) => nomPole(id).split(/ & |, /)[0];
function depuisQuand(iso: string, futur = false) {
  const h = (Date.now() - +new Date(iso)) / 3600e3;
  if (futur && h < 0) { const a = -h; return a < 24 ? `échéance dans ${Math.max(1, Math.round(a))} h` : `échéance le ${fmtDate(iso, { day: 'numeric', month: 'short' })}`; }
  if (h < 1) return 'depuis moins d’une heure';
  if (h < 24) return `depuis ${Math.floor(h)} h`;
  const j = Math.floor(h / 24);
  return `depuis ${j} jour${j > 1 ? 's' : ''}`;
}

/** Titre d'une ligne sans son numéro : « DOS-2026-0029 · Réponse attendue : … » → numéro à part (en gras dans la ligne d'information). */
function decouperTitre(l: LigneATraiter) {
  let t = l.titre.replace(/ \(urgente\)$/, '');
  const m = t.match(/^((?:DOS|DK)-\d{4}-\d+) · (.*)$/);
  const numero = m ? m[1] : '';
  if (m) t = m[2];
  if (l.type === 'demande_reponse') t = t.replace(/^Réponse attendue : /, '');
  return { numero, titre: t };
}

/**
 * Bloc « À traiter » en trois parties (V9.1). `pole` : seulement les lignes de ce pôle (et, avec `sansPole`, celles qui ne dépendent d'aucun pôle).
 * `siErreur` : ce qui s'affiche si la liste ne se charge pas (par défaut, un court message). `entete` : titre d'écran, phrase du jour et raccourcis.
 */
export default function BlocATraiter({ pole, sansPole, titre = 'À traiter', siErreur, entete }: { pole?: string; sansPole?: boolean; titre?: string; siErreur?: 'rien'; entete?: boolean }) {
  const { lignes, erreur } = useToutesLignes();
  const [nbTrier, setNbTrier] = useState(0);
  useEffect(() => { rafraichirATraiter(); }, []);
  if (erreur && !lignes && siErreur === 'rien' && !entete) return null;
  const liste = (lignes ?? []).filter((l) => !pole || l.pole_id === pole || (sansPole && !l.pole_id));
  const dossiers = liste.filter((l) => !PROPOSITIONS.has(l.type) && l.type !== 'nouvel_inscrit');
  const inscrits = liste.filter((l) => l.type === 'nouvel_inscrit');
  const propositions = liste.filter((l) => PROPOSITIONS.has(l.type));
  const aTrier = nbTrier + propositions.length;
  const sauter = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const jour0 = fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' });
  const jour = jour0.charAt(0).toUpperCase() + jour0.slice(1);
  const phrase = lignes === null ? '' : [
    dossiers.length ? `${dossiers.length} dossier${dossiers.length > 1 ? 's' : ''} d’adhérent${dossiers.length > 1 ? 's' : ''}` : 'Aucun dossier d’adhérent en attente',
    aTrier ? `${aTrier} proposition${aTrier > 1 ? 's' : ''} à trier` : '',
    inscrits.length ? `${inscrits.length} ${inscrits.length > 1 ? 'nouveaux inscrits' : 'nouvel inscrit'}` : '',
  ].filter(Boolean).join(', ');
  return (
    <div className="ad-pile at-bloc">
      {entete && (
        <header className="ad-titre at-entete">
          <div><h1>À traiter</h1><p>{jour}.{phrase && ` ${phrase}.`}</p></div>
          {lignes !== null && (dossiers.length + aTrier + inscrits.length > 0) && (
            <div className="at-saut" role="group" aria-label="Aller à">
              <button type="button" className="puce-choix" onClick={() => sauter('t-a-traiter')}>Dossiers<span className="at-long"> des adhérents</span> <span className="ad-compte">{dossiers.length}</span></button>
              {aTrier > 0 && <button type="button" className="puce-choix" onClick={() => sauter('t-a-trier')}><span className="at-long">Ressources et offres à trier</span><span className="at-court">À trier</span> <span className="ad-compte">{aTrier}</span></button>}
              {inscrits.length > 0 && <button type="button" className="puce-choix" onClick={() => sauter('t-inscrits')}><span className="at-long">Nouveaux inscrits</span><span className="at-court">Inscrits</span> <span className="ad-compte">{inscrits.length}</span></button>}
            </div>)}
        </header>)}
      <DecesATraiter actif={!pole || pole === 'solidarite'} avecSuppressions={!pole} />
      <section aria-labelledby="t-a-traiter" className="ad-pile at-section">
        <header>
          <h2 id="t-a-traiter" className="ad-h2">{titre === 'À traiter' ? 'Dossiers des adhérents' : titre} {dossiers.length > 0 && <span className="ad-compte">{dossiers.length}</span>}</h2>
          {dossiers.length > 1 && <p className="at-aide">Urgences d’abord, puis le retard selon le parcours. Une seule action par dossier.</p>}
        </header>
        {lignes === null ? (erreur ? <p className="muted">La liste « À traiter » n’a pas pu être chargée. Vérifiez la connexion, puis rechargez la page.</p> : <SqueletteCartes />)
          : !dossiers.length ? (
            <div className="ad-vide at-vide">
              <span className="ad-vide-rond"><Ico n="ok" taille={28} /></span>
              <b>Tout est à jour</b>
              <p>Aucun dossier d’adhérent n’attend. Une nouvelle demande, une réponse de famille ou un retard apparaîtra ici, l’urgent en tête.</p>
            </div>
          ) : (
            <ul className="at-cartes">{dossiers.map((l, i) => <CarteDossier key={`${l.type}-${l.url}-${i}`} l={l} pole={pole} />)}</ul>
          )}
      </section>
      <ATrier pole={pole} propositions={propositions} compter={setNbTrier} />
      <NouveauxInscrits l={inscrits} />
    </div>
  );
}

/** Squelettes à la forme des cartes (lueur coupée si mouvement réduit). */
function SqueletteCartes() {
  return (
    <div className="at-cartes" role="status" aria-label="Chargement des dossiers">
      {[0, 1].map((i) => <div key={i} className="at-carte sq"><i className="sq-l1" /><i className="sq-l2" /><i className="sq-bouton" /></div>)}
    </div>);
}

/** Intégration L4 → L2a : les décès signalés par les familles, à confirmer (deces_a_confirmer filtre par rôle : bureau, secrétariat, direction Solidarité). */
function DecesATraiter({ actif, avecSuppressions }: { actif: boolean; avecSuppressions: boolean }) {
  const { liste, charger } = useDecesAConfirmer(actif);
  const { membres, aller, gouv, secretariat } = useAdmin();
  const [supp, setSupp] = useState<R[]>([]);
  useEffect(() => {
    if (!avecSuppressions || (!gouv && !secretariat)) return;
    createClient().from('demandes_suppression_compte').select('profil_id,demande_le,motif,statut').eq('statut', 'en_attente').order('demande_le')
      .then(({ data }) => setSupp((data as R[]) ?? []), () => setSupp([]));
  }, [avecSuppressions, gouv, secretariat]);
  const deces = actif ? liste ?? [] : [];
  if (!deces.length && !supp.length) return null;
  return (
    <section aria-labelledby="t-deces" className="ad-pile">
      <h2 id="t-deces" className="ad-h2">Décès, suppressions <span className="ad-compte">{deces.length + supp.length}</span></h2>
      <ul className="ad-liste">
        {deces.map((d) => <CarteDeces key={d.id} d={d} apres={() => { charger(); rafraichirATraiter(); }} />)}
        {supp.map((x) => <CarteSuppression key={x.profil_id} s={x} nom={nomDe(membres.find((m) => m.id === x.profil_id))} ouvrir={() => aller('membres', x.profil_id)} />)}
      </ul>
    </section>
  );
}

/** Une carte de dossier : étiquettes écrites, numéro DOS- en gras, une seule action principale ; « Dossier de… » en lien bronze. */
function CarteDossier({ l, pole }: { l: LigneATraiter; pole?: string }) {
  const { gouv, aller } = useAdmin();
  const urg = urgente(l);
  const { numero, titre } = decouperTitre(l);
  const echeance = l.type === 'dossier_echeance' && l.depuis && +new Date(l.depuis) > Date.now();
  const meta = [!pole && l.pole_id ? `pôle ${poleCourt(l.pole_id)}` : '', l.qui ? `en main : ${l.qui}` : '', l.depuis && !echeance ? depuisQuand(l.depuis) : ''].filter(Boolean).join(', ');
  const ouvrir = () => {
    let url = l.url || '/admin';
    const m = !gouv && l.pole_id ? url.match(/#demandes\/(.+)$/) : null;
    if (m) url = `/admin#pole/${l.pole_id}/${m[1]}`;
    ouvrirLien(url);
  };
  const p = paramDossier({ personne: l.personne_id, profil: l.profil_id, demande: l.demande_id });
  const icone = l.type === 'deces_permanence' ? 'tel' : l.type === 'demande_reponse' ? 'message' : /pièce|piece/i.test(l.bouton ?? '') ? 'doc' : 'message';
  return (
    <li className={`at-carte${l.en_retard || urg ? ' alerte' : ''}`}>
      <div className="at-haut">
        {urg && <span className="etq err">Urgent</span>}
        {l.en_retard && <span className="etq err">En retard</span>}
        {echeance && <span className="etq att">{depuisQuand(l.depuis!, true).replace(/^é/, 'É')}</span>}
        {l.type === 'demande_reponse' && !l.en_retard && <span className="etq ok">La famille a répondu</span>}
        {l.type === 'deces_permanence' && <span className="etq">Permanence décès</span>}
        {l.pour_prenom && <span className="etq">Pour : {l.pour_prenom}</span>}
      </div>
      <h3 className="at-titre">{titre}</h3>
      {(numero || meta) && <p className="at-meta">{numero && <b>{numero}</b>}{numero && meta ? ', ' : ''}{meta}</p>}
      <div className="at-bas">
        {l.type === 'deces_permanence' && l.demande_id ? <Permanence demande={l.demande_id} /> : (
          <button type="button" className="btn at-principal" onClick={ouvrir}><Ico n={icone} taille={22} />{l.bouton || 'Ouvrir'}</button>)}
        {p && <button type="button" className="lien-bo" onClick={() => aller('dossier', p)}><Ico n="dossier" taille={20} />Dossier de {l.prenom || 'la personne'}</button>}
      </div>
    </li>
  );
}

/** Permanence décès : le numéro de la famille, puis « J'ai appelé » (permanence_deces_contact, permanence_noter_appel). */
function Permanence({ demande }: { demande: string }) {
  const sb = createClient();
  const [c, setC] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const voir = async () => {
    setErr('');
    const { data, error } = await sb.rpc('permanence_deces_contact', { p_demande: demande });
    if (error) { setErr(messageBase(error, 'Le numéro n’a pas pu être lu.')); return; }
    setC(data as R);
  };
  const noter = async (joint: boolean) => {
    const { error } = await sb.rpc('permanence_noter_appel', { p_demande: demande, p_joint: joint, p_note: null });
    if (error) { toast(messageBase(error), { type: 'err' }); return; }
    toast(joint ? 'Appel noté : le pôle Solidarité est prévenu.' : 'Noté : vous rappellerez.');
    rafraichirATraiter();
  };
  if (!c) return <><button type="button" className="btn at-principal" onClick={voir}><Ico n="tel" taille={22} /> Appeler la famille</button>{err && <p className="erreur" role="alert">{err}</p>}</>;
  const tel = c.telephone as string | null;
  return (
    <div className="at-perm">
      <p style={{ margin: 0 }}><b>{c.nom || c.prenom || 'La famille'}</b>{c.numero ? ` · ${c.numero}` : ''}</p>
      {tel ? <a className="btn at-principal" href={`tel:${telNet(tel)}`}><Ico n="tel" taille={22} /> Appeler le {tel}</a> : <p className="muted" style={{ margin: 0 }}>Pas de numéro dans la fiche : voyez avec la direction Solidarité.</p>}
      {tel && whatsapp(tel) && <a className="btn o sm" href={whatsapp(tel)!} target="_blank" rel="noopener noreferrer"><Ico n="whatsapp" taille={20} /> WhatsApp</a>}
      <span className="em-actions"><button type="button" className="btn sm" onClick={() => noter(true)}>Famille jointe</button><button type="button" className="btn o sm" onClick={() => noter(false)}>Pas de réponse</button></span>
      <p className="small" style={{ margin: 0 }}>Vous ne lisez pas la demande : la direction Solidarité la suit. Votre appel lui est signalé.</p>
    </div>
  );
}

/** Nouveaux inscrits : rangées avatar et nom, « Accueilli·e » en un geste (bureau A2, lot L4) ; repliées au-delà de 3. */
function NouveauxInscrits({ l }: { l: LigneATraiter[] }) {
  const { aller } = useAdmin();
  const [ouvert, setOuvert] = useState(false);
  if (!l.length) return null;
  const accueillir = async (x: LigneATraiter) => {
    const id = x.profil_id || (x.url ?? '').split('#dossier/m/')[1]?.split('/')[0];
    if (!id) return;
    const { error } = await createClient().rpc('marquer_accueilli', { p_profil: id });
    if (error) { toast(fonctionManquante(error) ? 'L’accueil arrive avec la mise à jour de la base.' : messageBase(error, 'Cela n’a pas pu être enregistré.'), { type: 'err' }); return; }
    toast('Accueil noté. La ligne disparaît pour tout le bureau.');
    rafraichirATraiter();
  };
  const montrer = l.length <= 3 || ouvert;
  return (
    <section aria-labelledby="t-inscrits" className="ad-pile at-section">
      <header>
        <h2 id="t-inscrits" className="ad-h2">Nouveaux inscrits <span className="ad-compte">{l.length}</span></h2>
        <p className="at-aide">Un appel ou un message de bienvenue, puis « Accueilli·e » : la ligne disparaît pour tout le bureau.</p>
      </header>
      {!montrer ? <button type="button" className="btn contour" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Voir les {l.length} nouveaux inscrits de ces deux semaines</button> : (
        <ul className="carte-bo rangees">{l.map((x, i) => {
          const dossier = (x.url ?? '').split('#dossier/')[1];
          const [nom, numero] = x.titre.replace(/^Nouvel inscrit : /, '').split(' · ');
          const [prenom, ...reste] = (nom ?? '').split(' ');
          return (
            <li key={`${x.url}-${i}`} className="rangee">
              <Avatar cle={x.profil_id || nom} prenom={prenom} nom={reste.join(' ')} />
              <span className="rangee-txt"><b>{nom}</b><small>{[x.depuis ? `inscrit·e ${ilYAInscrit(x.depuis)}` : '', numero].filter(Boolean).join(', ')}</small></span>
              <span className="rangee-act">
                <button type="button" className="btn doux petit" onClick={() => accueillir(x)}><Ico n="ok" taille={20} />Accueilli·e</button>
                <button type="button" className="lien-bo" onClick={() => (dossier ? aller('dossier', dossier) : ouvrirLien(x.url || '/admin'))}>Dossier</button>
              </span>
            </li>);
        })}</ul>)}
    </section>
  );
}
function ilYAInscrit(iso: string) {
  const j = Math.floor((Date.now() - +new Date(iso)) / 864e5);
  return j < 1 ? 'aujourd’hui' : j === 1 ? 'hier' : `il y a ${j} jours`;
}

type ATrierLigne = { objet: 'ressource' | 'offre'; id: string; titre: string; detail?: string | null; pole_id: string; propose_par?: string | null; cree_le: string; date_limite?: string | null; lien?: string | null };

/** Ressources et offres à trier, en lot. */
function ATrier({ pole, propositions, compter }: { pole?: string; propositions: LigneATraiter[]; compter?: (n: number) => void }) {
  const sb = createClient();
  const [l, setL] = useState<ATrierLigne[] | null>(null);
  const [absent, setAbsent] = useState(false);
  const [coches, setCoches] = useState<Set<string>>(new Set());
  const [filtre, setFiltre] = useState(pole ?? 'tous');
  const [envoi, setEnvoi] = useState(false);
  const [destinations, setDestinations] = useState<ATrierLigne[] | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('a_trier', { p_pole: pole ?? null });
    if (error) { if (fonctionManquante(error)) setAbsent(true); setL([]); return; }
    setL((data as ATrierLigne[]) ?? []); setCoches(new Set());
  }, [sb, pole]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { compter?.(l?.length ?? 0); }, [l, compter]);
  const caseTout = useRef<HTMLInputElement>(null);
  const cle = (x: ATrierLigne) => `${x.objet}:${x.id}`;
  const poles = useMemo(() => [...new Set((l ?? []).map((x) => x.pole_id))], [l]);
  const visibles = (l ?? []).filter((x) => filtre === 'tous' || x.pole_id === filtre);
  const choisis = visibles.filter((x) => coches.has(cle(x)));
  const mixte = choisis.length > 0 && choisis.length < visibles.length;
  useEffect(() => { if (caseTout.current) caseTout.current.indeterminate = mixte; }, [mixte]);
  // La feuille « Et maintenant, à qui ? » reste ouverte même quand la liste vient de se vider
  if (!destinations && absent && !propositions.length) return null;
  if (!destinations && l && !l.length && !propositions.length) return null;

  const decider = async (decision: 'garder' | 'ecarter' | 'plus_tard') => {
    if (!choisis.length) return;
    if (decision === 'ecarter' && !(await confirmer({ question: `Écarter ${choisis.length} élément(s) ? Ils ne seront ni gardés ni diffusés.`, oui: 'Écarter' }))) return;
    setEnvoi(true);
    const { data, error } = await sb.rpc('trier_a_trier', { p_elements: choisis.map((x) => ({ objet: x.objet, id: x.id })), p_decision: decision });
    setEnvoi(false);
    if (error) { toast(messageBase(error, 'Le tri n’a pas été enregistré.'), { type: 'err' }); return; }
    const r = data as { traites: number; refuses: number };
    toast(`${r.traites} élément(s) ${decision === 'garder' ? 'gardé(s) dans la bibliothèque du pôle' : decision === 'ecarter' ? 'écarté(s)' : 'remis à plus tard (dans 7 jours)'}${r.refuses ? ` · ${r.refuses} hors de vos pôles` : ''}.`);
    if (decision === 'garder') setDestinations(choisis);
    charger();
  };

  const basculer = (x: ATrierLigne) => setCoches((c) => { const n = new Set(c); if (n.has(cle(x))) n.delete(cle(x)); else n.add(cle(x)); return n; });
  const valable = (x: ATrierLigne) => (x.date_limite ? `jusqu’au ${fmtDate(x.date_limite, { day: 'numeric', month: 'short' })}` : x.detail || 'Sans date limite');
  return (
    <section aria-labelledby="t-a-trier" className="ad-pile at-section at-trier">
      <header>
        <h2 id="t-a-trier" className="ad-h2">Ressources et offres à trier {(l?.length ?? 0) + propositions.length > 0 && <span className="ad-compte">{(l?.length ?? 0) + propositions.length}</span>}</h2>
        {(l?.length ?? 0) > 0 && <p className="at-aide">Cochez, puis décidez en une fois. « Garder » range dans la bibliothèque du pôle sans rien diffuser : vous choisissez ensuite à qui l’envoyer. Ce qui est daté et passé disparaît tout seul.</p>}
      </header>
      {!pole && poles.length > 1 && (
        <div className="at-filtres" role="group" aria-label="Pôle">
          {['tous', ...poles].map((p) => <button key={p} type="button" className="puce-choix" aria-pressed={filtre === p} onClick={() => { setFiltre(p); setCoches(new Set()); }}>{p === 'tous' ? 'Tous les pôles' : poleCourt(p)}</button>)}
        </div>)}
      {l === null ? <div className="tri sq-tri" role="status" aria-label="Chargement des propositions"><i className="sq-l1" /><i className="sq-l2" /></div> : visibles.length > 0 && (
        <div className="tri">
          <div className="tri-tete">
            <label className="case-bo"><input ref={caseTout} type="checkbox" checked={choisis.length === visibles.length} onChange={(e) => setCoches(e.target.checked ? new Set(visibles.map(cle)) : new Set())} />
              <span className="sr">Tout cocher ({visibles.length})</span></label>
            <span aria-hidden="true">{choisis.length ? `${choisis.length} coché${choisis.length > 1 ? 's' : ''} sur ${visibles.length}` : `Tout cocher (${visibles.length})`}</span>
            <span className="tri-col">Pôle</span><span className="tri-col">Valable</span><span className="tri-col">Proposé</span><span className="tri-col" />
          </div>
          <ul className="tri-liste">{visibles.map((x) => (
            <li key={cle(x)} className={`tri-ligne${coches.has(cle(x)) ? ' choisi' : ''}`}>
              <label className="case-bo"><input type="checkbox" checked={coches.has(cle(x))} onChange={() => basculer(x)} /><span className="sr">Choisir « {x.titre} »</span></label>
              <span className="tri-txt"><b>{x.titre}</b>
                <small>{x.objet === 'offre' ? `Offre de la famille${x.propose_par ? `, ${x.propose_par}` : ''}` : `Ressource${x.propose_par ? `, proposée par ${x.propose_par}` : ''}`}</small>
                <small className="tri-tel"><span className="etiquette-pole">{poleCourt(x.pole_id)}</span>, {valable(x)}</small></span>
              <span className="tri-col etiquette-pole">{poleCourt(x.pole_id)}</span>
              <span className="tri-col c">{valable(x)}</span>
              <span className="tri-col c">{ilYACourt(x.cree_le)}</span>
              <span className="tri-col">{x.lien && /^https:\/\//.test(x.lien) && <a className="lien-bo" href={x.lien} target="_blank" rel="noopener noreferrer">Lire<span className="sr"> « {x.titre} » (nouvel onglet)</span></a>}</span>
            </li>))}</ul>
          {choisis.length > 0 && (
            <div className="at-lot" role="group" aria-label="Décision pour la sélection">
              <span className="at-lot-n" aria-live="polite">{choisis.length} coché{choisis.length > 1 ? 's' : ''}</span>
              <button type="button" className="btn clair" disabled={envoi} onClick={() => decider('garder')}><Ico n="garder" taille={22} />Garder</button>
              <button type="button" className="btn fantome" disabled={envoi} onClick={() => decider('plus_tard')}><Ico n="horloge" taille={22} />Plus tard</button>
              <button type="button" className="btn fantome" disabled={envoi} onClick={() => decider('ecarter')}><Ico n="fermer" taille={22} />Écarter</button>
            </div>)}
        </div>)}
      {propositions.length > 0 && <>
        <h3 className="at-sous-titre">Autres propositions à vérifier</h3>
        <ul className="carte-bo rangees">{propositions.map((x, i) => (
          <li key={`${x.type}-${i}`} className="rangee sans-avatar"><span className="rangee-txt"><b>{x.titre}</b>{x.qui && <small>{x.qui}</small>}</span>
            <span className="rangee-act"><button type="button" className="btn contour petit" onClick={() => ouvrirLien(x.url || '/admin')}>{x.bouton || 'Ouvrir'}</button></span></li>))}</ul>
      </>}
      <Feuille titre="Et maintenant, à qui ?" ouverte={!!destinations} fermer={() => setDestinations(null)} cote
        pied={<button type="button" className="btn" onClick={() => setDestinations(null)}>Terminé</button>}>
        {destinations && <Destinations l={destinations} />}
      </Feuille>
    </section>
  );
}
function ilYACourt(iso: string) {
  const j = Math.floor((Date.now() - +new Date(iso)) / 864e5);
  return j < 1 ? 'aujourd’hui' : `il y a ${j} j`;
}

const CIBLES: [string, string][] = [
  // L2b : besoins déclarés dans le profil (« Sur quoi aimeriez-vous être aidé ? ») ; santé : seulement le pôle Solidarité
  ['aide_caf', 'A demandé de l’aide : CAF et allocations'], ['aide_logement', 'A demandé de l’aide : logement'], ['aide_emploi', 'A demandé de l’aide : emploi et formation'],
  ['aide_papiers', 'A demandé de l’aide : papiers et démarches'], ['aide_scolarite', 'A demandé de l’aide : scolarité des enfants'], ['aide_juridique', 'A demandé de l’aide : questions juridiques'],
  ['jeune', '16-25 ans'], ['etudiant', 'Étudiants'], ['recherche_emploi', 'En recherche d’emploi'], ['senior', 'Aînés (63 ans et plus)'],
  ['retraite', 'Retraités'], ['locataire', 'Locataires'], ['heberge', 'Hébergés'], ['parent', 'Parents d’enfants mineurs'],
  ['soutien_scolaire', 'Besoin de soutien scolaire'], ['orientation', 'Orientation'], ['stage_alternance', 'Stage ou alternance'], ['activites', 'Activités et sorties'], ['garde', 'Garde d’enfant'],
];

/** Destinations après « Garder » : envoyer aux personnes concernées (aperçu d'abord) ; mettre en avant sur l'accueil. */
function Destinations({ l }: { l: ATrierLigne[] }) {
  const sb = createClient();
  const ressources = l.filter((x) => x.objet === 'ressource');
  const [cibles, setCibles] = useState<string[]>([]);
  const [deps, setDeps] = useState('');
  const [apercu, setApercu] = useState<Record<string, number> | null>(null);
  const [fin, setFin] = useState(() => new Date(Date.now() + 14 * 86400e3).toISOString().slice(0, 10));
  const [envoi, setEnvoi] = useState(false);
  const [pourVisiteurs, setPourVisiteurs] = useState(false);
  const criteres = () => ({ ...(cibles.length ? { cibles } : {}), ...(deps.trim() ? { departements: deps.split(/[\s,;]+/).filter(Boolean) } : {}) });
  const voir = async () => {
    setEnvoi(true);
    const res = await Promise.all(ressources.map((x) => sb.rpc('envoyer_ressource', { p_ressource: x.id, p_criteres: criteres(), p_essai: true }).then(({ data, error }) => [x.id, error ? -1 : Number((data as R)?.destinataires ?? 0)] as [string, number])));
    setEnvoi(false); setApercu(Object.fromEntries(res));
  };
  const envoyer = async () => {
    const total = Object.values(apercu ?? {}).filter((n) => n > 0).reduce((a, b) => a + b, 0);
    if (!total || !(await confirmer({ question: `Envoyer à ${total} famille(s) ? Elles le verront dans « Aides et bons plans » (jamais la nuit).`, oui: 'Envoyer' }))) return;
    setEnvoi(true);
    let n = 0;
    for (const x of ressources) {
      const { data, error } = await sb.rpc('envoyer_ressource', { p_ressource: x.id, p_criteres: criteres(), p_essai: false });
      if (error) { toast(messageBase(error), { type: 'err' }); continue; }
      n += Number((data as R)?.destinataires ?? 0);
    }
    setEnvoi(false); setApercu(null); toast(`Envoyé à ${n} famille(s).`);
  };
  const avant = async () => {
    setEnvoi(true);
    let n = 0;
    // Intégration L6 : mettre_sur_accueil applique la règle de L2 (mettre_en_avant) ET range le contenu dans l'ordre de l'accueil
    // (Communication) ; « aussi pour les visiteurs » ne vaut que pour une ressource (jamais une offre, jamais la carte de l'avocate).
    for (const x of l) {
      let { error } = await sb.rpc('mettre_sur_accueil', { p_objet: x.objet, p_id: x.id, p_jusqu_au: fin, p_public: x.objet === 'ressource' && pourVisiteurs });
      if (error && fonctionManquante(error)) ({ error } = await sb.rpc('mettre_en_avant', { p_objet: x.objet, p_id: x.id, p_oui: true, p_jusqu_au: fin }));
      if (error) toast(messageBase(error), { type: 'err' }); else n++;
    }
    setEnvoi(false); toast(`${n} élément(s) mis en avant sur l’accueil jusqu’au ${fmtDate(fin, { day: 'numeric', month: 'long' })}.`);
  };
  const total = Object.values(apercu ?? {}).filter((n) => n > 0).reduce((a, b) => a + b, 0);
  return (
    <div className="ad-pile">
      <p className="ok-ligne"><Ico n="ok" taille={22} />{l.length} élément{l.length > 1 ? 's' : ''} gardé{l.length > 1 ? 's' : ''} dans la bibliothèque du pôle. Vous pouvez aussi :</p>
      {ressources.length > 0 && (
        <fieldset className="groupe"><legend><Ico n="envoyer" />Envoyer aux personnes concernées</legend>
          <p>Seulement les familles qui ont accepté le partage avec les pôles. Sans choix, le public de chaque ressource. Aucune donnée de santé hors Solidarité.</p>
          <div className="puces" role="group" aria-label="Public">{CIBLES.map(([k, lib]) => (
            <button key={k} type="button" className="puce-choix" aria-pressed={cibles.includes(k)} onClick={() => { setApercu(null); setCibles((c) => (c.includes(k) ? c.filter((y) => y !== k) : [...c, k])); }}>{lib}</button>))}</div>
          <label className="champ"><span>Départements (facultatif, séparés par des virgules)</span><input className="input" value={deps} inputMode="numeric" placeholder="93, 95" onChange={(e) => { setApercu(null); setDeps(e.target.value); }} /></label>
          {apercu && (
            <div className="apercu-bo" role="status"><Ico n="equipe" />
              <div><b>{total} famille{total > 1 ? 's' : ''}</b>
                <ul>{ressources.map((x) => <li key={x.id}>{x.titre} : {apercu[x.id] < 0 ? 'indisponible' : `${apercu[x.id]} famille${apercu[x.id] > 1 ? 's' : ''}`}</li>)}</ul></div>
            </div>)}
          <span className="em-actions">
            <button type="button" className="btn contour petit" disabled={envoi} onClick={voir}>Voir combien de familles</button>
            <button type="button" className="btn petit" disabled={envoi || !apercu} onClick={envoyer}><Ico n="envoyer" taille={20} />Envoyer</button>
          </span>
        </fieldset>)}
      <fieldset className="groupe"><legend><Ico n="annonce" />Mettre en avant sur l’accueil</legend>
        <label className="champ"><span>Jusqu’au</span><input className="input" type="date" value={fin} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setFin(e.target.value)} /></label>
        {ressources.length > 0 && <label className="pe-case"><input type="checkbox" checked={pourVisiteurs} onChange={(e) => setPourVisiteurs(e.target.checked)} /><span>Aussi pour les visiteurs du site (ressources seulement)</span></label>}
        <button type="button" className="btn contour petit" style={{ justifySelf: 'start' }} disabled={envoi} onClick={avant}>Mettre en avant</button>
      </fieldset>
    </div>
  );
}
