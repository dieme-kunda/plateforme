'use client';
// La fiche d'une demande (développeur A, refonte « version relais ») : l'adresse unique #demande/DOS-…[/sous].
//  - En haut : qui, quoi, les 3 états, « C'est à qui », puis Elle doit / Nous devons / Prochaine chose et UN seul gros bouton.
//  - Une carte par besoin : à gauche ce qu'ELLE fait (ses démarches), à droite comment ON l'accompagne.
//  - En bas : avec la famille (ce qu'elle a dit, nos échanges), ce qui s'est passé, les notes. Le secondaire est replié.
//  - Sur téléphone : trois onglets (Ses démarches · Notre aide · Historique) et le bouton collé en bas avec « ⋮ ».
// Sous-adresses : /repondre[/modele[/service]] (page), /point[/tâche], /relais[/besoin], /orienter[/besoin[/tâche]], /bilan,
// /ajout/<type>[/besoin], /tache/<id>, /plan, /confier, /autre, /aide/<démarche>. Le bouton Retour ferme d'abord la feuille.
// La base décide (fiche_demande, prochaine_chose) ; l'écran suit. Sans le socle en base : on rend `repli` (l'écran actuel).
// Deuil : la fiche renvoie au dossier de deuil existant (components/deuil), qui garde sa page.
import { paysProbable, telHref, telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { demandeParNumero, ficheDemande, fonctionManquante, prendreDemande, annulerPrise } from '@/lib/bo/api';
import type { Accompagnement as TAcc, FicheDemande as TFiche, Uuid } from '@/lib/bo/types';
import { useBandeau } from '@/components/bo/commun/Bandeau';
import Icone from '@/components/bo/commun/Icone';
import Bientot from '@/components/bo/commun/Bientot';
import { FicheCtx, type CtxFiche, type Message } from './contexte';
import EnTeteFiche, { CestA, Etapes3, type ActionMenu } from './EnTeteFiche';
import Besoin, { AideBesoin, AnnonceBloc, DemarchesBesoin, EnTeteBesoin, besoinPresse } from './Besoin';
import AvecFamille, { BonASavoir, CeQuElleADit, Echanges } from './AvecFamille';
import PiecesFiche from './PiecesFiche';
import Chronologie, { ChronoComplete, Notes } from './Chronologie';
import FeuillePoint from './FeuillePoint';
import FeuillePlanifier from './FeuillePlanifier';
import FeuilleRelais from './FeuilleRelais';
import FeuilleOrienter from './FeuilleOrienter';
import Composer from './Composer';
import BilanCloture from './BilanCloture';
import { FeuilleAjout, FeuilleChoix, FeuilleConfier, FeuillePlan, FeuilleTache } from './FeuilleTache';
import { erreur, jourMots, useCtx } from './outils';
import { RESULTATS_BILAN, AVIS } from '@/lib/bo/lexique';
import './fiche.css';
// Moteur des demandes (moteur = 2) : sa propre fiche, un onglet par aide ; l'ancien écran n'est jamais monté pour elle
import { moteurDe } from '@/lib/moteur/api';
import FicheMoteur from '@/components/moteur/equipe/FicheMoteur';

export const ACCROCHE = false;

type Etat = 'charge' | 'ok' | 'repli' | 'introuvable' | 'erreur' | 'moteur';
type Onglet = 'demarches' | 'aide' | 'historique';

function useTelephone() {
  const [tel, setTel] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 899px)');
    const maj = () => setTel(m.matches); maj();
    m.addEventListener('change', maj); return () => m.removeEventListener('change', maj);
  }, []);
  return tel;
}

export default function FicheDemande({ numero, sous, repli }: { numero: string; sous?: string; repli: ReactNode }) {
  const sb = useMemo(() => createClient(), []);
  const { moiId, poles, direction } = useCtx();
  const { montrer } = useBandeau();
  const telephone = useTelephone();
  const [etat, setEtat] = useState<Etat>('charge');
  const [id, setId] = useState<Uuid | null>(null);
  const [fiche, setFiche] = useState<TFiche | null>(null);
  const [tel, setTel] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [notes, setNotes] = useState<Message[] | null>(null);
  const [msg, setMsg] = useState('');
  const [surbrillance, setSurbrillance] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Onglet | null>(null);
  const pousse = useRef(false);          // une feuille ouverte depuis la fiche : « fermer » revient en arrière dans l'historique
  const defile = useRef<number | null>(null);

  const chargerTout = useCallback(async (did: Uuid) => {
    const r = await ficheDemande(sb, did);
    if (r.error) { if (fonctionManquante(r.error)) setEtat('repli'); else { setMsg(erreur(r.error)); setEtat(/introuvable/i.test(r.error.message) ? 'introuvable' : 'erreur'); } return; }
    const f = r.data!;
    setFiche(f); setEtat('ok');
    if (f.niveau === 'complet') {
      sb.rpc('marquer_demande_lue', { p_demande: did }).then(() => {}, () => {});   // lot M : ses notifications sont lues (rien ne sonne pour du déjà lu)
      const [m, c] = await Promise.all([
        sb.from('demande_messages').select('id, auteur_id, auteur_nom, contenu, created_at, interne').eq('demande_id', did).order('created_at'),
        f.personne.profil_id ? sb.rpc('contact_demande', { p_demande: did }) : Promise.resolve({ data: null, error: null }),
      ]);
      const tous = (m.data ?? []) as Message[];
      setMessages(m.error ? [] : tous.filter((x) => !x.interne));
      setNotes(m.error ? null : tous.filter((x) => x.interne));
      const cd = c.data as { telephone?: string; ville?: string } | null;
      const t = cd?.telephone;
      // ancien numéro sans indicatif : lu dans le pays probable du membre (sa ville), sinon en France ; enregistré au format international
      setTel(t ? (telHref(t, paysProbable(cd)) ? telLisible(t, paysProbable(cd)) : t.trim()) : null);
    } else { setMessages(null); setNotes(null); }
  }, [sb]);

  useEffect(() => {
    let fini = false;
    (async () => {
      const r = await demandeParNumero(sb, numero);
      if (fini) return;
      if (r.error) { if (fonctionManquante(r.error)) setEtat('repli'); else { setMsg(erreur(r.error)); setEtat('erreur'); } return; }
      if (!r.data) { setEtat('introuvable'); return; }
      setId(r.data);
      if (await moteurDe(sb, r.data) === 2) { if (!fini) setEtat('moteur'); return; }
      await chargerTout(r.data);
    })();
    return () => { fini = true; };
  }, [sb, numero, chargerTout]);

  const recharger = useCallback(async () => { if (id) await chargerTout(id); }, [id, chargerTout]);

  // Navigation dans l'adresse unique : ouvrir une feuille ajoute une entrée d'historique (Retour la ferme)
  const base = `#demande/${numero}`;
  const ouvrir = useCallback((s: string) => {
    if (s.startsWith('repondre')) defile.current = window.scrollY;
    pousse.current = true; location.hash = `${base}/${s}`;
  }, [base]);
  const fermer = useCallback(() => {
    if (pousse.current) { pousse.current = false; history.back(); return; }
    history.replaceState(null, '', base); window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, [base]);
  /** Remplacer la feuille ouverte par une autre (sans empiler l'historique). */
  const remplacer = useCallback((s: string) => { location.replace(`${base}/${s}`); }, [base]);
  // revenir de la réponse : on retrouve sa place dans la fiche ; ouvrir la réponse : en haut de la page
  const [cle, ...reste] = (sous ?? '').split('/');
  useEffect(() => {
    if (cle === 'repondre') window.scrollTo({ top: 0 });
    else if (defile.current != null) { const y = defile.current; defile.current = null; requestAnimationFrame(() => window.scrollTo({ top: y })); }
  }, [cle]);

  // Gestes venus de Ma journée et de la liste (components/bo/liste/actions.ts) qui ne sont pas des feuilles :
  // « lire » (sa réponse, ou l'étape qu'elle a cochée) et « annonce » : on montre l'endroit, puis l'adresse revient à la fiche.
  useEffect(() => {
    if (etat !== 'ok' || !fiche || (cle !== 'lire' && cle !== 'annonce')) return;
    const cible = reste[0];
    const estDemarche = !!cible && fiche.besoins.some((b) => (b.demarches ?? []).some((d) => d.id === cible));
    if (telephone) setOnglet(cle === 'annonce' ? 'aide' : 'demarches');
    if (estDemarche) setSurbrillance(cible!);
    history.replaceState(null, '', base);
    const t = setTimeout(() => {
      const el = document.getElementById(cle === 'annonce' ? 'fd-annonce' : estDemarche ? `dm-${cible}` : 'fd-echanges');
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus({ preventScroll: true }); }
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etat, cle, fiche?.demande.id]);

  if (etat === 'moteur' && id) return <FicheMoteur demande={id} numero={numero} />;
  if (etat === 'repli') return <>{repli}</>;
  if (etat === 'charge') return <p className="ad-charge" role="status">Ouverture de la demande {numero}…</p>;
  if (etat === 'introuvable') return <Bientot titre={`Demande ${numero}`} texte="Cette demande est introuvable, ou elle n’est pas suivie par votre pôle." />;
  if (etat === 'erreur' || !fiche || !id) return <Bientot titre={`Demande ${numero}`} texte={msg || 'La demande ne s’affiche pas. Réessayez dans un instant.'} />;

  const f = fiche;
  const prenom = f.personne.prenom || 'la famille';
  const ouverte = f.prochaine.etat !== 'terminee';
  const dirige = poles.some((p) => p.id === f.demande.pole_id && p.dirige);
  const referent = f.prochaine.suivie_par?.id ?? null;
  // presidence_partout (décision du président du 31/12) : la présidence lit toute demande (niveau « complet ») ; dans l'ancien circuit,
  // elle agit après « Je m'en occupe » (la base la laisse prendre, même une demande suivie, comme la direction du pôle) : jusque-là,
  // pas de bouton que la base refuserait.
  const presidenceLit = f.niveau === 'complet' && direction && !dirige && referent !== moiId && !poles.some((p) => p.id === f.demande.pole_id);
  const complet = f.niveau === 'complet' && !presidenceLit;
  // presidence_prendre : la base dit si l'on peut la prendre (l'équipe du pôle, ou la présidence pour une demande non confidentielle)
  // et la confier (la direction du pôle, ou la présidence). Base d'avant (champ absent) : comme avant.
  const peutPrendre = ouverte && f.prochaine.peut_prendre !== false && (!referent || (presidenceLit && f.prochaine.peut_prendre === true));
  const peutConfier = f.prochaine.peut_confier ?? dirige;
  const peutClore = complet && ouverte && (referent === moiId || dirige);
  const ctx: CtxFiche = { sb, id, fiche: f, numero, prenom, tel, messages, notes, moiId, dirige, peutClore, complet, ouverte, recharger, ouvrir, fermer,
    montrer: (t, a) => montrer(t, a), surligner: setSurbrillance, surbrillance };

  // ---------- Deuil : le dossier de deuil garde sa page ----------
  if (f.demande.deuil) return (
    <FicheCtx.Provider value={ctx}>
      <div className="fd-fiche">
        <a className="bo-entete-retour bo-focus" href="#demandes"><Icone n="retour" />Demandes</a>
        <header className="fd-tete deuil">
          <div className="fd-tete-qui"><h1>{prenom}</h1><p className="fd-motif">{f.demande.motif}</p><p className="bo-meta">{f.demande.numero}, pôle {f.demande.pole_nom}.</p></div>
          <div className="fd-etat"><Etapes3 f={f} /></div>
        </header>
        <section className="fd-heros deuil" aria-labelledby="fd-deuil-titre">
          <div className="lab"><span className="ty ty-urgence"><Icone n="alerte" />Deuil</span></div>
          <h2 id="fd-deuil-titre">Tout se suit dans le dossier de deuil</h2>
          <p>Le dossier de deuil garde sa propre page : la famille, la permanence décès, les coutumes, la caisse et les 40 jours. Rien n’est en double ici.</p>
          {f.demande.deuil_dossier_id
            ? <a className="bo-btn fd-grand" href={`#deuil/${f.demande.deuil_dossier_id}`}><Icone n="doc" />Ouvrir le dossier de deuil</a>
            : <a className="bo-btn fd-grand contour" href="#deuil"><Icone n="doc" />Voir les dossiers de deuil</a>}
        </section>
      </div>
    </FicheCtx.Provider>
  );

  // ---------- Répondre à la famille : une page entière ----------
  if (cle === 'repondre' && complet) return (
    <FicheCtx.Provider value={ctx}>
      <Composer key={`${reste[0] ?? ''}-${reste[1] ?? ''}`} modeleDepart={reste[0]} serviceId={reste[1]} />
    </FicheCtx.Provider>
  );

  // ---------- Le gros bouton : ce que la base a décidé, transformé en geste ----------
  const p = f.prochaine;
  const premierBloque = f.besoins.flatMap((b) => b.demarches ?? []).find((d) => d.id === p.cible_id);
  const tacheDe = (x: string) => f.besoins.flatMap((b) => b.accompagnement).concat(f.hors_besoin).find((a) => a.id === x) ?? null;
  /** Un identifiant de besoin, de démarche ou de tâche → le besoin concerné. */
  const besoinDe = (x?: string) => (!x || x === '-' ? null : f.besoins.find((b) => b.id === x || (b.demarches ?? []).some((d) => d.id === x) || b.accompagnement.some((a) => a.id === x))?.id ?? null);
  const aller = (idEl: string) => { const el = document.getElementById(idEl); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); (el as HTMLElement).focus?.({ preventScroll: true }); } };
  const principal = async () => {
    switch (p.regle) {
      case 'sans_referent': if (peutPrendre) await prendre(); else montrer('Seule l’équipe du pôle prend cette demande.'); return;
      case 'plan_a_valider': ouvrir('plan'); return;
      case 'famille_a_repondu': if (telephone) setOnglet('demarches'); setTimeout(() => aller('fd-echanges'), 60); return;
      case 'premiere_reponse': ouvrir(`repondre/${p.titre && /appel/i.test(p.bouton) ? 'appelez-moi' : 'accuse'}`); return;
      case 'famille_bloquee': ouvrir(`orienter/${premierBloque?.besoin_id ?? '-'}`); return;
      case 'message_programme': if (telephone) setOnglet('demarches'); setTimeout(() => aller('fd-echanges'), 60); return;
      case 'famille_a_avance': if (telephone) setOnglet('demarches'); setSurbrillance(p.cible_id ?? null); setTimeout(() => aller(`dm-${p.cible_id}`), 60); return;
      case 'tache_due': case 'tache_a_venir': case 'attente_relais': if (p.cible_id) ouvrir(`tache/${p.cible_id}`); return;
      case 'tout_regle': ouvrir('bilan'); return;
      case 'terminee': aller('fd-bilan'); return;
      // qui_fait_quoi : rien de prévu → PLANIFIER un appel (jour et heure), pas noter un appel qui n'a pas eu lieu
      case 'sans_date': ouvrir('planifier'); return;
      default: // urgence_sans_contact, prefere_appel, point_du_jour, attente_famille, attente_organisme, sans_date
        ouvrir(`point${p.cible_id ? `/${p.cible_id}` : ''}`);
    }
  };
  const appelerAvant = () => { try { sessionStorage.setItem(`fd-appel-${id}`, String(Date.now())); } catch { /* rien */ } };
  const estAppel = ['urgence_sans_contact', 'prefere_appel', 'point_du_jour', 'attente_famille', 'attente_organisme'].includes(p.regle);

  const prendre = async () => {
    const r = await prendreDemande(sb, id);
    if (r.error) { montrer(erreur(r.error)); return; }
    await recharger();
    // bo2 : « Annuler » juste après (10 minutes, tant que rien n'est fait)
    montrer('Vous suivez cette demande. Le plan proposé vous est attribué.', async () => {
      const a = await annulerPrise(sb, id);
      if (a.error) { montrer(fonctionManquante(a.error) ? 'L’annulation n’est pas encore possible ici.' : erreur(a.error)); return; }
      await recharger();
      montrer('C’est annulé : la demande est de nouveau « à prendre ».');
    });
  };
  const actionsPour = (go: (s: string) => void, avant: () => void = () => {}): ActionMenu[] => (!complet || !ouverte ? [] : [
    { cle: 'repondre', mot: 'Répondre par écrit', icone: 'bulle', aide: 'le seul chemin pour écrire', faire: () => go('repondre') },
    { cle: 'planifier', mot: 'Planifier un appel ou un rendez-vous', icone: 'calendrier', aide: `jour et heure : ${prenom} le voit, rappel la veille`, faire: () => go('planifier') },
    { cle: 'point', mot: 'Faire le point', icone: 'tel', aide: `noter un appel avec ${prenom}`, faire: () => go('point') },
    ...(!f.demande.sante ? [{ cle: 'relais', mot: 'Passer le relais à un pôle', icone: 'pole', faire: () => go('relais') }] : []),
    { cle: 'orienter', mot: 'Orienter vers l’extérieur', icone: 'lien-ext', faire: () => go('orienter') },
    { cle: 'ajout', mot: 'Ajouter une explication, une mobilisation', icone: 'plus', faire: () => go('ajout/expliquer') },
    ...(peutPrendre ? [{ cle: 'prendre', mot: 'Je m’en occupe', icone: 'moi', faire: () => { avant(); void prendre(); } }] : []),
    ...(peutConfier ? [{ cle: 'confier', mot: 'Confier à…', icone: 'groupe', faire: () => go('confier') }] : []),
    ...(peutClore ? [{ cle: 'bilan', mot: 'Terminer avec le bilan', icone: 'cible', danger: true, faire: () => go('bilan') }] : []),
  ]);
  const actions = actionsPour(ouvrir);
  const ouvrirTache = complet && ouverte ? (a: TAcc) => ouvrir(`tache/${a.id}`) : undefined;
  const presse = besoinPresse(f);
  const lienDossier = f.personne.profil_id ? `#dossier/m/${f.personne.profil_id}/${id}` : undefined;
  const ongletOuvert: Onglet = onglet ?? (['tache_due', 'tache_a_venir', 'attente_relais', 'plan_a_valider', 'attente_organisme'].includes(p.regle) ? 'aide' : 'demarches');

  // ---------- Les feuilles ----------
  let feuille: ReactNode = null;
  if (complet && ouverte) {
    if (cle === 'point') feuille = <FeuillePoint accompagnementId={reste[0] ?? (p.regle === 'point_du_jour' || p.regle === 'attente_famille' ? p.cible_id : null)} fermer={fermer} />;
    // « relais/<tâche> » (relancer un relais en attente, depuis la liste) ouvre la tâche ; « relais/<besoin> » ou « relais » : un nouveau relais
    else if (cle === 'relais' && reste[0] && tacheDe(reste[0])) feuille = <FeuilleTache key={reste[0]} tacheId={reste[0]} fermer={fermer} />;
    else if (cle === 'relais') feuille = <FeuilleRelais besoinId={reste[0]} fermer={fermer} />;
    // « orienter/<démarche bloquée> » (depuis la liste) ou « orienter/<besoin>[/<tâche du plan>] »
    else if (cle === 'orienter') feuille = <FeuilleOrienter besoinId={besoinDe(reste[0])} remplace={reste[1]} fermer={fermer} />;
    else if (cle === 'bilan') feuille = <BilanCloture fermer={fermer} />;
    // qui_fait_quoi : un point de suivi ou un rendez-vous se planifie (jour ET heure, façon, visible de la famille)
    else if (cle === 'planifier' || (cle === 'ajout' && (reste[0] === 'point_suivi' || reste[0] === 'rdv'))) feuille = <FeuillePlanifier remplaceId={cle === 'planifier' ? reste[0] : undefined} depart={reste[0] === 'rdv' ? { mode: 'sur_place' } : undefined} fermer={fermer} />;
    else if (cle === 'ajout') feuille = <FeuilleAjout type={(['expliquer', 'point_suivi', 'mobiliser', 'rdv'].includes(reste[0]) ? reste[0] : 'expliquer') as 'expliquer'} besoinId={reste[1]} fermer={fermer} />;
    else if (cle === 'tache' && reste[0]) feuille = <FeuilleTache key={reste[0]} tacheId={reste[0]} fermer={fermer} />;
    else if (cle === 'plan') feuille = <FeuillePlan fermer={fermer} />;
    else if (cle === 'confier' && peutConfier) feuille = <FeuilleConfier fermer={fermer} />;
    else if (cle === 'autre') feuille = <FeuilleChoix titre="Autre chose" actions={actionsPour(remplacer, fermer)} fermer={fermer} />;
    else if (cle === 'aide') {
      const dm = f.besoins.flatMap((b) => b.demarches ?? []).find((d) => d.id === reste[0]) ?? premierBloque;
      feuille = <FeuilleChoix titre="Quelle aide lui donner ?" fermer={fermer}
        sousTitre={dm ? `${prenom} bloque sur « ${dm.libelle} »${dm.bloque_motif ? ` : ${dm.bloque_motif}` : ''}. La maison oriente, explique ou mobilise ; elle ne fait pas à sa place.` : undefined}
        actions={[
          { cle: 'point', mot: `En parler avec ${prenom}`, icone: 'tel', aide: 'faire le point et noter l’aide convenue', faire: () => remplacer('point') },
          ...(!f.demande.sante ? [{ cle: 'relais', mot: 'Passer le relais à un pôle', icone: 'pole', aide: 'une seule chose, avec son accord', faire: () => remplacer(`relais/${dm?.besoin_id ?? ''}`) }] : []),
          { cle: 'orienter', mot: 'L’orienter vers un service', icone: 'lien-ext', aide: 'avec la carte « À montrer au guichet »', faire: () => remplacer(`orienter/${dm?.besoin_id ?? '-'}`) },
          { cle: 'expliquer', mot: 'Lui envoyer une fiche ou un guide', icone: 'doc', faire: () => remplacer(`ajout/expliquer/${dm?.besoin_id ?? ''}`) },
          { cle: 'mobiliser', mot: 'Mobiliser les anciens ou un accompagnant', icone: 'annonce', faire: () => remplacer(`ajout/mobiliser/${dm?.besoin_id ?? ''}`) },
        ]} />;
    }
  }

  const bouton = (
    <button type="button" className={`bo-btn fd-grand${!ouverte ? ' contour' : ''}`} onClick={() => { if (estAppel && tel && telephone) appelerAvant(); void principal(); }}>
      <Icone n={!ouverte ? 'cible' : estAppel ? 'tel' : p.type === 'relais' ? 'pole' : p.type === 'orienter' ? 'lien-ext' : p.type === 'lire' ? 'coche2' : p.type === 'mobiliser' ? 'annonce' : 'doc'} />
      {p.bouton}
    </button>
  );

  // ---------- Bilan d'une demande terminée ----------
  const blocBilan = f.bilan ? (
    <section className="fd-carte fd-bilan-fait" id="fd-bilan" tabIndex={-1} aria-labelledby="fd-bilan-titre">
      <h2 id="fd-bilan-titre" className="fd-sec-titre petit">Le bilan</h2>
      <p><span className="fd-etq riz"><Icone n="coche" />{RESULTATS_BILAN[f.bilan.resultat]}</span> <span className="bo-meta">le {jourMots(f.bilan.clos_le)}</span></p>
      {f.bilan.phrase && <p className="fd-resume">{f.bilan.phrase}</p>}
      <p className="bo-meta">{f.bilan.avis ? `Son avis : « ${AVIS[f.bilan.avis].bouton} »${f.bilan.avis_mot ? `, « ${f.bilan.avis_mot} »` : ''}.` : 'Son avis est demandé dans son espace.'}</p>
    </section>
  ) : null;

  return (
    <FicheCtx.Provider value={ctx}>
      <div className={`fd-fiche${telephone ? ' tel' : ''}`}>
        <a className="bo-entete-retour bo-focus" href="#demandes"><Icone n="retour" />Demandes</a>
        <EnTeteFiche f={f} tel={tel} principal={() => { void principal(); }} actions={actions} telephone={telephone} lienDossier={lienDossier} lectureSeule={!complet}
          prendre={!complet && peutPrendre ? () => { void prendre(); } : undefined} />
        {blocBilan}

        {!telephone ? <>
          <div className="fd-titres2" aria-hidden="true">
            <div><p className="fd-sec-titre"><span className="num">1</span>Ce que {prenom} doit faire</p><p className="bo-meta">Ses démarches. {prenom} les coche dans son espace, ou nous au point de suivi.</p></div>
            <div><p className="fd-sec-titre"><span className="num bronze">2</span>Comment on l’accompagne</p><p className="bo-meta">On explique, on oriente, on fait le point, on mobilise.</p></div>
          </div>
          <h2 className="bo-sr">Les besoins : ce que {prenom} doit faire, et comment on l’accompagne</h2>
          {f.besoins.map((b) => <Besoin key={b.id} fiche={f} besoin={b} prenom={prenom} surbrillance={surbrillance} presse={presse === b.id} ouvrirTache={ouvrirTache} />)}
          {f.hors_besoin.length > 0 && (
            <section className="fd-besoin" aria-label="Hors besoin">
              <div className="fd-b-tete"><h3>Autres tâches</h3></div>
              <AideBesoin besoin={{ id: 'hors', cle: 'hors', libelle: '', etat: 'en_cours', regle_quand: '', a_la_maison: false, progression: { faites: 0, total: 0 }, accompagnement: f.hors_besoin }} referentId={referent} ouvrir={ouvrirTache} />
            </section>
          )}
          {complet && ouverte && <Ajouts ouvrir={ouvrir} />}
          <div className="fd-bas2">
            <AvecFamille />
            <Chronologie />
          </div>
        </> : <>
          <div className="fd-onglets" role="tablist" aria-label="La demande">
            {([['demarches', 'Ses démarches'], ['aide', 'Notre aide'], ['historique', 'Historique']] as [Onglet, string][]).map(([k, m]) => (
              <button key={k} type="button" role="tab" id={`fd-ong-${k}`} aria-selected={ongletOuvert === k} aria-controls={`fd-pan-${k}`} tabIndex={ongletOuvert === k ? 0 : -1}
                onClick={() => setOnglet(k)} onKeyDown={(e) => {
                  const ordre: Onglet[] = ['demarches', 'aide', 'historique']; const i = ordre.indexOf(k);
                  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = ordre[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3]; setOnglet(n); document.getElementById(`fd-ong-${n}`)?.focus(); }
                }}>{m}</button>
            ))}
          </div>
          <div role="tabpanel" id={`fd-pan-${ongletOuvert}`} aria-labelledby={`fd-ong-${ongletOuvert}`} className="fd-panneau">
            {ongletOuvert === 'demarches' && <>
              <p className="bo-meta">Ce que {prenom} doit faire. {prenom} coche dans son espace, ou nous au point de suivi.</p>
              {f.besoins.map((b) => (
                <section key={b.id} className="fd-b-tel" aria-label={b.libelle}>
                  <EnTeteBesoin besoin={b} presse={presse === b.id} />
                  {b.sous_titre && <p className="bo-meta">{b.sous_titre}</p>}
                  <div className="fd-liste-b">{b.demarches
                    ? <DemarchesBesoin besoin={b} prenom={prenom} surbrillance={surbrillance} replier />
                    : <p className="bo-meta">{b.progression.faites} sur {b.progression.total}. Le détail est lu seulement par le pôle qui suit.</p>}</div>
                </section>
              ))}
              <CeQuElleADit />
              <Echanges />
              <PiecesFiche />
              <BonASavoir />
            </>}
            {ongletOuvert === 'aide' && <>
              <p className="bo-meta">Comment on l’accompagne : expliquer, orienter, faire le point, mobiliser.</p>
              {f.besoins.map((b) => (
                <section key={b.id} className="fd-fil" aria-label={b.libelle}>
                  <EnTeteBesoin besoin={b} presse={presse === b.id} />
                  <AideBesoin besoin={b} referentId={referent} ouvrir={ouvrirTache} />
                  <AnnonceBloc fiche={f} besoin={b} prenom={prenom} court />
                  {b.regle_quand && <p className="fd-regle"><Icone n="cible" />{b.regle_quand}</p>}
                </section>
              ))}
              {f.hors_besoin.length > 0 && (
                <section className="fd-fil" aria-label="Autres tâches"><div className="fd-b-tete"><h3>Autres tâches</h3></div>
                  <AideBesoin besoin={{ id: 'hors', cle: 'hors', libelle: '', etat: 'en_cours', regle_quand: '', a_la_maison: false, progression: { faites: 0, total: 0 }, accompagnement: f.hors_besoin }} referentId={referent} ouvrir={ouvrirTache} />
                </section>
              )}
              {complet && ouverte && <Ajouts ouvrir={ouvrir} court />}
              <Notes />
            </>}
            {ongletOuvert === 'historique' && <ChronoComplete autoCharger />}
          </div>
          {!complet && peutPrendre && (
            <div className="fd-barre-action">
              <button type="button" className="bo-btn fd-grand" onClick={() => { void prendre(); }}><Icone n="moi" />Je m’en occupe</button>
            </div>
          )}
          {complet && (
            <div className="fd-barre-action">
              {estAppel && tel && ouverte
                ? <a className="bo-btn fd-grand" href={telHref(tel)} onClick={() => { appelerAvant(); void principal(); }}><Icone n="tel" />{p.bouton}</a>
                : bouton}
              {actions.length > 0 && <button type="button" className="fd-rond" aria-label="Autre chose" onClick={() => ouvrir('autre')}><Icone n="points" /></button>}
            </div>
          )}
        </>}
      </div>
      {feuille}
    </FicheCtx.Provider>
  );
}

function Ajouts({ ouvrir, court }: { ouvrir: (s: string) => void; court?: boolean }) {
  return (
    <div className="fd-ajouts" role="group" aria-label="Ajouter">
      {!court && <span className="bo-meta">Ajouter :</span>}
      <button type="button" className="fd-pil" onClick={() => ouvrir('ajout/expliquer')}><Icone n="plus" />{court ? 'Expliquer' : 'Une explication'}</button>
      <button type="button" className="fd-pil" onClick={() => ouvrir('orienter')}><Icone n="plus" />{court ? 'Orienter' : 'Une orientation'}</button>
      <button type="button" className="fd-pil" onClick={() => ouvrir('planifier')}><Icone n="calendrier" />{court ? 'Rendez-vous' : 'Un appel, un rendez-vous'}</button>
      <button type="button" className="fd-pil" onClick={() => ouvrir('ajout/mobiliser')}><Icone n="plus" />{court ? 'Mobiliser' : 'Une mobilisation'}</button>
    </div>
  );
}
