'use client';
// « À traiter » du back-office, en trois parties (décision du président, 27/12) :
//  1. Dossiers des adhérents (mes_a_traiter + mes_a_traiter_parcours) : urgences en tête, puis retard selon le parcours,
//     une seule action principale par carte, numéro DOS-, permanence décès (« Appeler la famille »).
//  2. Ressources et offres à trier (a_trier, trier_a_trier) : liste compacte, cases à cocher, décisions EN LOT
//     (Garder / Écarter / Plus tard), puis destinations (Envoyer aux personnes concernées avec aperçu, Mettre en avant sur
//     l'accueil). Valider n'est pas diffuser. Les autres propositions (mots joola, villages, contenus) en lignes courtes.
//  3. Nouveaux inscrits : regroupés, « Accueilli·e » en un geste (marquer_accueilli, lot L4).
// Le compteur de la navigation ne compte que les parties 1 et 3. Repli propre si la base n'a pas encore les fonctions.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate } from '@/lib/donnees';
import { EVT_NOTIF, ouvrirLien } from '@/components/Notifications';
import '@/components/notifications.css';
import './parcours.css';
import { Feuille, Ico, nomDe, telNet, useAdmin, whatsapp, type R } from './outils';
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
function depuisQuand(iso: string, futur = false) {
  const h = (Date.now() - +new Date(iso)) / 3600e3;
  if (futur && h < 0) { const a = -h; return a < 24 ? `échéance dans ${Math.max(1, Math.round(a))} h` : `échéance le ${fmtDate(iso, { day: 'numeric', month: 'short' })}`; }
  if (h < 1) return 'depuis moins d’une heure';
  if (h < 24) return `depuis ${Math.floor(h)} h`;
  const j = Math.floor(h / 24);
  return `depuis ${j} jour${j > 1 ? 's' : ''}`;
}

/**
 * Bloc « À traiter ». `pole` : seulement les lignes de ce pôle (et, avec `sansPole`, celles qui ne dépendent d'aucun pôle).
 * `siErreur` : ce qui s'affiche si la liste ne se charge pas (par défaut, un court message).
 */
export default function BlocATraiter({ pole, sansPole, titre = 'À traiter', siErreur }: { pole?: string; sansPole?: boolean; titre?: string; siErreur?: 'rien' }) {
  const { lignes, erreur } = useToutesLignes();
  useEffect(() => { rafraichirATraiter(); }, []);
  if (erreur && !lignes && siErreur === 'rien') return null;
  const liste = (lignes ?? []).filter((l) => !pole || l.pole_id === pole || (sansPole && !l.pole_id));
  const dossiers = liste.filter((l) => !PROPOSITIONS.has(l.type) && l.type !== 'nouvel_inscrit');
  const inscrits = liste.filter((l) => l.type === 'nouvel_inscrit');
  const propositions = liste.filter((l) => PROPOSITIONS.has(l.type));
  return (
    <div className="ad-pile">
      <DecesATraiter actif={!pole || pole === 'solidarite'} avecSuppressions={!pole} />
      <section aria-labelledby="t-a-traiter" className="ad-pile">
        <h2 id="t-a-traiter" className="ad-h2">{titre === 'À traiter' ? 'Dossiers des adhérents' : titre} {dossiers.length > 0 && <span className="ad-compte">{dossiers.length}</span>}</h2>
        {lignes === null ? (erreur ? <p className="muted">La liste « À traiter » n’a pas pu être chargée. Vérifiez la connexion, puis rechargez la page.</p> : <p className="muted" role="status">Chargement…</p>)
          : !dossiers.length ? <p className="muted">Aucun dossier en attente. Tout est à jour.</p> : (
            <ul className="ad-a-traiter">{dossiers.map((l, i) => <CarteDossier key={`${l.type}-${l.url}-${i}`} l={l} pole={pole} />)}</ul>
          )}
      </section>
      <NouveauxInscrits l={inscrits} />
      <ATrier pole={pole} propositions={propositions} />
    </div>
  );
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

/** Une carte de dossier : une seule action principale pleine largeur ; « Dossier de… » en lien secondaire. */
function CarteDossier({ l, pole }: { l: LigneATraiter; pole?: string }) {
  const { gouv, aller } = useAdmin();
  const urg = urgente(l);
  const meta = [l.depuis ? depuisQuand(l.depuis, l.type === 'dossier_echeance') : '', !pole && l.pole_id ? `Pôle ${nomPole(l.pole_id)}` : '', l.qui ? `En main : ${l.qui}` : ''].filter(Boolean).join(' · ');
  const ouvrir = () => {
    let url = l.url || '/admin';
    const m = !gouv && l.pole_id ? url.match(/#demandes\/(.+)$/) : null;
    if (m) url = `/admin#pole/${l.pole_id}/${m[1]}`;
    ouvrirLien(url);
  };
  const p = paramDossier({ personne: l.personne_id, profil: l.profil_id, demande: l.demande_id });
  return (
    <li className={`at-carte${l.en_retard ? ' err' : ''}${urg ? ' urgent' : ''}`}>
      <div className="at-haut">
        {urg && <span className="pastille err">Urgent</span>}
        {l.en_retard && <span className="pastille err">En retard</span>}
        {l.pour_prenom && <span className="pastille">Pour : {l.pour_prenom}</span>}
      </div>
      <span className="ad-at-txt"><b>{l.titre.replace(/ \(urgente\)$/, '')}</b>{meta && <span className="nt-at-meta">{meta}</span>}</span>
      {l.type === 'deces_permanence' && l.demande_id ? <Permanence demande={l.demande_id} /> : (
        <button type="button" className="btn at-principal" onClick={ouvrir}>{l.bouton || 'Ouvrir'}</button>)}
      {p && <button type="button" className="lien" onClick={() => aller('dossier', p)}><Ico n="dossier" taille={20} /> Dossier de {l.prenom || 'la personne'}</button>}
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

/** Nouveaux inscrits : une seule ligne repliable au-delà de 3, « Accueilli·e » en un geste (bureau A2, lot L4). */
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
    <section aria-labelledby="t-inscrits" className="ad-pile">
      <h2 id="t-inscrits" className="ad-h2">Nouveaux inscrits <span className="ad-compte">{l.length}</span></h2>
      {!montrer ? <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>{l.length} nouveaux inscrits ces deux dernières semaines : les accueillir</button> : (
        <ul className="at-compacte">{l.map((x, i) => {
          const dossier = (x.url ?? '').split('#dossier/')[1];
          return (
            <li key={`${x.url}-${i}`}>
              <span><b>{x.titre.replace(/^Nouvel inscrit : /, '')}</b>{x.depuis && <span className="nt-at-meta">{depuisQuand(x.depuis)}</span>}</span>
              <span className="em-actions">
                <button type="button" className="btn sm" onClick={() => accueillir(x)}><Ico n="ok" taille={20} /> Accueilli·e</button>
                <button type="button" className="lien" onClick={() => (dossier ? aller('dossier', dossier) : ouvrirLien(x.url || '/admin'))}>Dossier</button>
              </span>
            </li>);
        })}</ul>)}
    </section>
  );
}

type ATrierLigne = { objet: 'ressource' | 'offre'; id: string; titre: string; detail?: string | null; pole_id: string; propose_par?: string | null; cree_le: string; date_limite?: string | null; lien?: string | null };

/** Ressources et offres à trier, en lot. */
function ATrier({ pole, propositions }: { pole?: string; propositions: LigneATraiter[] }) {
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
  const cle = (x: ATrierLigne) => `${x.objet}:${x.id}`;
  const poles = useMemo(() => [...new Set((l ?? []).map((x) => x.pole_id))], [l]);
  const visibles = (l ?? []).filter((x) => filtre === 'tous' || x.pole_id === filtre);
  const choisis = visibles.filter((x) => coches.has(cle(x)));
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
    toast(`${r.traites} élément(s) ${decision === 'garder' ? 'gardé(s) dans la bibliothèque du pôle' : decision === 'ecarter' ? 'écarté(s)' : 'remis à dans 7 jours'}${r.refuses ? ` · ${r.refuses} hors de vos pôles` : ''}.`);
    if (decision === 'garder') setDestinations(choisis);
    charger();
  };

  return (
    <section aria-labelledby="t-a-trier" className="ad-pile at-trier">
      <h2 id="t-a-trier" className="ad-h2">Ressources et offres à trier {(l?.length ?? 0) > 0 && <span className="ad-compte">{l!.length}</span>}</h2>
      {(l?.length ?? 0) > 0 && <p className="small" style={{ margin: 0 }}>Cochez, puis décidez en une fois. Garder ne diffuse rien : vous choisissez ensuite à qui l’envoyer, ou de le mettre en avant sur l’accueil. Ce qui est daté et passé disparaît tout seul.</p>}
      {!pole && poles.length > 1 && (
        <div className="puces" role="group" aria-label="Pôle">
          {['tous', ...poles].map((p) => <button key={p} type="button" className="puce-choix" aria-pressed={filtre === p} onClick={() => { setFiltre(p); setCoches(new Set()); }}>{p === 'tous' ? 'Tous les pôles' : nomPole(p)}</button>)}
        </div>)}
      {l === null ? <p className="muted" role="status">Chargement…</p> : visibles.length > 0 && <>
        <label className="pe-case at-tout"><input type="checkbox" checked={choisis.length === visibles.length} onChange={(e) => setCoches(e.target.checked ? new Set(visibles.map(cle)) : new Set())} />
          <span>Tout cocher ({visibles.length})</span></label>
        <ul className="at-compacte">{visibles.map((x) => (
          <li key={cle(x)}>
            <label className="pe-case"><input type="checkbox" checked={coches.has(cle(x))} onChange={() => setCoches((c) => { const n = new Set(c); if (n.has(cle(x))) n.delete(cle(x)); else n.add(cle(x)); return n; })} />
              <span><b>{x.titre}</b>
                <span className="nt-at-meta">{[x.objet === 'offre' ? 'Offre de la famille' : 'Ressource', nomPole(x.pole_id), x.detail, x.propose_par ? `proposée par ${x.propose_par}` : '', x.date_limite ? `jusqu’au ${fmtDate(x.date_limite, { day: 'numeric', month: 'short' })}` : ''].filter(Boolean).join(' · ')}</span></span></label>
            {x.lien && /^https:\/\//.test(x.lien) && <a className="lien" href={x.lien} target="_blank" rel="noopener noreferrer">Lire</a>}
          </li>))}</ul>
        <div className="at-lot" role="group" aria-label="Décision pour la sélection">
          <span className="small">{choisis.length} coché(s)</span>
          <button type="button" className="btn sm" disabled={!choisis.length || envoi} onClick={() => decider('garder')}>Garder</button>
          <button type="button" className="btn o sm" disabled={!choisis.length || envoi} onClick={() => decider('plus_tard')}>Plus tard</button>
          <button type="button" className="btn o sm" disabled={!choisis.length || envoi} onClick={() => decider('ecarter')}>Écarter</button>
        </div>
      </>}
      {propositions.length > 0 && <>
        <h3 className="lab" style={{ margin: '8px 0 0' }}>Autres propositions à vérifier</h3>
        <ul className="at-compacte">{propositions.map((x, i) => (
          <li key={`${x.type}-${i}`}><span><b>{x.titre}</b>{x.qui && <span className="nt-at-meta">{x.qui}</span>}</span>
            <button type="button" className="btn o sm" onClick={() => ouvrirLien(x.url || '/admin')}>{x.bouton || 'Ouvrir'}</button></li>))}</ul>
      </>}
      <Feuille titre="Et maintenant, à qui ?" ouverte={!!destinations} fermer={() => setDestinations(null)} large>
        {destinations && <Destinations l={destinations} fini={() => setDestinations(null)} />}
      </Feuille>
    </section>
  );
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
function Destinations({ l, fini }: { l: ATrierLigne[]; fini: () => void }) {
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
  return (
    <div className="ad-pile">
      <p style={{ margin: 0 }}>{l.length} élément(s) gardé(s) dans la bibliothèque du pôle. Vous pouvez aussi :</p>
      {ressources.length > 0 && (
        <fieldset className="pe-groupe"><legend>Envoyer aux personnes concernées</legend>
          <p className="small" style={{ margin: 0 }}>Seulement les familles qui ont accepté le partage avec les pôles. Sans choix, le public de chaque ressource. Aucune donnée de santé hors Solidarité.</p>
          <div className="puces" role="group" aria-label="Public">{CIBLES.map(([k, lib]) => (
            <button key={k} type="button" className="puce-choix" aria-pressed={cibles.includes(k)} onClick={() => { setApercu(null); setCibles((c) => (c.includes(k) ? c.filter((y) => y !== k) : [...c, k])); }}>{lib}</button>))}</div>
          <label className="champ"><span>Départements (facultatif, séparés par des virgules)</span><input className="input" value={deps} inputMode="numeric" placeholder="93, 95" onChange={(e) => { setApercu(null); setDeps(e.target.value); }} /></label>
          {apercu && <ul className="pe-liste">{ressources.map((x) => <li key={x.id}>{x.titre} : <b>{apercu[x.id] < 0 ? 'indisponible' : `${apercu[x.id]} famille(s)`}</b></li>)}</ul>}
          <span className="em-actions">
            <button type="button" className="btn o sm" disabled={envoi} onClick={voir}>Voir combien de familles</button>
            <button type="button" className="btn sm" disabled={envoi || !apercu} onClick={envoyer}>Envoyer</button>
          </span>
        </fieldset>)}
      <fieldset className="pe-groupe"><legend>Mettre en avant sur l’accueil</legend>
        <label className="champ"><span>Jusqu’au</span><input className="input" type="date" value={fin} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setFin(e.target.value)} /></label>
        {ressources.length > 0 && <label className="pe-case"><input type="checkbox" checked={pourVisiteurs} onChange={(e) => setPourVisiteurs(e.target.checked)} /><span>Aussi pour les visiteurs du site (ressources seulement)</span></label>}
        <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} disabled={envoi} onClick={avant}>Mettre en avant</button>
      </fieldset>
      <button type="button" className="btn" style={{ justifySelf: 'start' }} onClick={fini}>Terminé</button>
    </div>
  );
}
