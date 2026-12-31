'use client';
// « Ma journée » (maquettes 04a ordinateur, 04b téléphone ; 03-ARCHITECTURE § 2.3) : ce que j'ai à faire aujourd'hui, dans l'ordre.
// La base range tout (ma_journee) : urgences et deuils, rendez-vous à heure fixe, points de suivi du jour, familles bloquées,
// familles qui ont avancé, à nous d'agir, pour la maison (annonces), à prendre, puis les relais reçus. Une carte = une chose,
// numérotée, avec un seul bouton et le code couleur (couleur + icône + mot). Une chose faite disparaît, avec le bandeau « Fait ».
// À côté (dessous sur téléphone) : la légende, « Vous avez donné, en … », « Plus tard cette semaine », puis, repliés, ce qui
// attend la maison (à répartir, nouveaux inscrits, ressources et contenus à trier). Les cartes « X a rejoint la maison » suivent.
// L'ancien « À traiter » : ses dossiers sont remplacés par la journée ; ses autres lignes (permanence décès, décès à confirmer,
// caisse, Fonds d'avenir, courrier, tâches d'avant…) restent ici en cartes ; son tri des contenus (v9-correctifs) a sa place
// dans Activités et annonces (#trier), avec un lien replié ici. Rien en double.
// Sans le socle en base (fonctionManquante) : l'écran actuel « À traiter » (repli) reste, sans bruit.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { arriveesRecentes, faireCoucou, repondreRelais, fonctionManquante, messageBase } from '@/lib/bo/api';
import type { Arrivee, ElementJournee, GroupeJournee, LigneDemande, MaJournee as TMaJournee } from '@/lib/bo/types';
import { heures } from '@/lib/bo/lexique';
import { useAdmin, type R } from '@/components/admin/outils';
import { useATraiter, type LigneATraiter } from '@/components/admin/ATraiter';
import { useDecesAConfirmer } from '@/components/admin/DecesSignales';
import { ouvrirLien } from '@/components/Notifications';
import { toast } from '@/components/Toast';
import { ouvrirConversation } from '@/components/admin/dossier/ecrire';
import EnTetePage from '@/components/bo/commun/EnTetePage';
import Legende from '@/components/bo/commun/Legende';
import Icone from '@/components/bo/commun/Icone';
import CarteAction from '@/components/bo/commun/CarteAction';
import { useBandeau } from '@/components/bo/commun/Bandeau';
import CarteArrivee from '@/components/bo/arrivees/CarteArrivee';
import { useActionLigne } from '@/components/bo/liste/useActionLigne';
import { quandMots } from '@/components/bo/liste/actions';
import { CarteAncienne, CarteElement, CarteLigne } from './Cartes';
import { FeuilleInscrits, FeuillePermanence, FeuilleRelais } from './Feuilles';
import { ancienneGardee, rechargerJournee, useMaJournee } from './donnees';
// accueil_fil : les tâches de diffusion du pôle Communication (et, pour le bureau, les messages proposés à envoyer)
import { cartesJournee, useDiffusion } from '@/components/bo/diffusion/donnees';
import { CartesDiffusion } from '@/components/bo/diffusion/Diffusion';
import '@/components/bo/diffusion/diffusion.css';
// activites : l'appel du jour et les bilans du mois de l'intervenant (ou de l'accompagnateur retenu)
import { CartesSeances, EncartSeances, useMesSeances } from '@/components/bo/appel/MesSeances';
import { CartesPropositions, usePropositions } from '@/components/bo/appel/Propositions';
// communication (30/12, P31-2) : les mots à vérifier, les langues et villages à trier du pôle Culture
import { GroupeCulture, useCartesCulture } from '@/components/bo/culture/CartesCulture';
import './journee.css';
// Moteur des demandes : ses lignes s'ajoutent à la journée (rien sans le moteur en base)
import LignesJourneeMoteur from '@/components/moteur/equipe/LignesJournee';

export const ACCROCHE = false;

/** Un groupe tel qu'il s'affiche : celui de la base, ou un groupe d'écran (relais reçus, ce que l'écran d'avant montrait). */
type Bloc = { cle: string; titre: string; aide?: string; compteur: 'lat' | 'neutre' | 'vert';
  cartes: ({ k: 'ligne'; l: LigneDemande } | { k: 'element'; e: ElementJournee } | { k: 'ancienne'; l: LigneATraiter } | { k: 'deces'; d: R } | { k: 'suppression'; s: R })[] };

const COMPTEUR: Record<string, Bloc['compteur']> = { urgent: 'lat', sans_referent: 'lat', bloquees: 'lat', heure_fixe: 'neutre', pour_la_maison: 'neutre', a_prendre: 'neutre', relais_recus: 'neutre' };
/** Aide courte sous le titre, comme la maquette (la base donne la sienne pour la liste ; ici, plus court). */
const AIDE: Record<string, string> = { points_du_jour: '« Où en êtes-vous ? »', bloquees: 'une aide à donner', ont_avance: 'depuis le dernier point', a_prendre: 'personne ne les suit encore',
  sans_referent: 'sans référent depuis plus de 24 h : la prendre ou la confier' };

const majuscule = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const moisEnCours = () => new Date().toLocaleDateString('fr-FR', { month: 'long', timeZone: 'Europe/Paris' });

export default function MaJournee({ repli }: { repli: ReactNode }) {
  const { moi, gouv, secretariat, direction, poles, aller: allerVue, membres } = useAdmin();
  const aller = allerVue as (v: string, p?: string) => void;
  const { data: j, erreur, socle } = useMaJournee(true);
  const { lignes: anciennes } = useATraiter(socle === 'oui');
  const bureau = !!(gouv || secretariat || direction);
  const voitDeces = bureau || poles.some((p) => p.id === 'solidarite' && (p.fonction === 'responsable' || p.fonction === 'adjoint'));
  const { liste: deces } = useDecesAConfirmer(socle === 'oui' && voitDeces);
  const [suppr, setSuppr] = useState<R[]>([]);
  useEffect(() => {
    if (socle !== 'oui' || (!gouv && !secretariat)) return;
    createClient().from('demandes_suppression_compte').select('profil_id,demande_le,motif,statut').eq('statut', 'en_attente').order('demande_le')
      .then(({ data }) => setSuppr((data as R[]) ?? []), () => setSuppr([]));
  }, [socle, gouv, secretariat]);
  const [arrivees, setArrivees] = useState<Arrivee[] | null>(null);
  // bo2 : ma_journee() donne déjà les cartes (arrivees_liste) ; sans bo2, un second appel
  const listeJournee = j?.arrivees_liste;
  useEffect(() => {
    if (socle !== 'oui') return;
    if (listeJournee) { setArrivees(listeJournee); return; }
    arriveesRecentes(createClient()).then(({ data, error }) => setArrivees(error ? [] : data ?? []));
  }, [socle, listeJournee]);

  const recharger = useCallback(() => { rechargerJournee(); }, []);
  const { agir, enCours } = useActionLigne(recharger);
  const { montrer } = useBandeau();
  const [perm, setPerm] = useState<LigneATraiter | null>(null);
  const [relaisF, setRelaisF] = useState<{ e: ElementJournee; mode: 'pas_possible' | 'fait' } | null>(null);
  const [inscritsOuverts, setInscritsOuverts] = useState(false);
  const [relaisEnCours, setRelaisEnCours] = useState(false);

  const communication = poles.some((p) => p.id === 'communication' && p.fonction !== 'jeune_releve');
  const { data: diff } = useDiffusion(socle === 'oui' && (communication || bureau));
  const cartesDiff = cartesJournee(diff, { communication, bureau }, j);
  const { seances, animees, recharger: rechargerSeances } = useMesSeances();
  const nSeancesJour = seances.filter((s) => s.aujourdhui).length;
  const { propositions, recharger: rechargerPropositions } = usePropositions();   // activites (30/12) : direction du pôle
  const blocs = useMemo(() => construire(j, anciennes ?? [], deces ?? [], suppr), [j, anciennes, deces, suppr]);
  const totalBlocs = blocs.reduce((n, b) => n + b.cartes.length, 0);
  const culture = poles.some((p) => p.id === 'culture' && p.fonction !== 'jeune_releve');
  const cartesCulture = useCartesCulture(socle === 'oui' && culture);
  const total = totalBlocs + cartesDiff.length + nSeancesJour + propositions.length + cartesCulture.length;
  const inscrits = (anciennes ?? []).filter((l) => l.type === 'nouvel_inscrit');

  if (socle === 'non' || socle === 'hors') return <>{repli}</>;
  if (!j) {
    if (erreur) return (
      <div className="bo-journee">
        <EnTetePage titre="Ma journée" texte="Ma journée n’a pas pu être chargée." />
        <p className="bo-j-erreur" role="alert">{erreur} <button type="button" className="bo-lien" onClick={recharger}>Réessayer</button></p>
      </div>);
    return (
      <div className="bo-journee" aria-busy="true">
        <EnTetePage titre="Ma journée" texte="Chargement de ce que vous avez à faire aujourd’hui…" />
        <div className="bo-j-sq" role="status" aria-label="Chargement"><i /><i /><i /></div>
      </div>);
  }

  const accepter = async (e: ElementJournee) => {
    if (!e.accompagnement_id) return;
    setRelaisEnCours(true);
    const { error } = await repondreRelais(createClient(), e.accompagnement_id, 'accepter');
    setRelaisEnCours(false);
    if (error) { toast(messageBase(error), { type: 'err' }); return; }
    montrer('Relais accepté : le pôle qui suit la demande est prévenu. Répondez quand c’est fait.');
    recharger();
  };
  const ouvrirAncienne = (l: LigneATraiter) => (l.type === 'deces_permanence' ? setPerm(l) : ouvrirLien(l.url || '/admin'));
  const coucou = async (a: Arrivee): Promise<string | void> => {
    const { error } = await faireCoucou(createClient(), a.profil_id);
    if (!error) { montrer(`Coucou envoyé à ${a.prenom}.`); return; }
    return fonctionManquante(error) ? 'Les coucous arrivent avec la mise à jour de la base.' : messageBase(error, 'Le coucou n’est pas parti. Réessayez.');
  };
  const ecrire = async (a: Arrivee) => {
    const r = await ouvrirConversation(createClient(), a.profil_id);
    if (!r.ok) toast(r.erreur, { type: 'err' });
  };

  let n = 0;
  const premiere = blocs.flatMap((b) => b.cartes).find((c) => c.k === 'ligne'); // le premier bouton plein : la première famille à appeler
  const nomMembre = (id: string) => { const m = membres.find((x) => x.id === id); return m ? `${m.prenom ?? ''} ${m.nom ?? ''}`.trim() : 'un membre'; };
  const jour = majuscule(j.jour);
  const nbChoses = total;
  const intro = nbChoses
    ? `${jour}. ${nbChoses} ${nbChoses > 1 ? 'choses' : 'chose'} aujourd’hui, dans l’ordre. Une chose faite disparaît de la liste.`
    : `${jour}.`;
  const demain = j.plus_tard.prochaines.slice(0, 2);

  const aSaluer = (arrivees ?? []).filter((a) => !a.coucou_fait);
  const deja = (arrivees ?? []).filter((a) => a.coucou_fait);
  const ordreArrivees = [...aSaluer, ...deja];

  return (
    <div className="bo-journee">
      <EnTetePage titre={`Bonjour, ${j.prenom || moi.prenom || ''}`.replace(/, $/, '')} texte={intro} />
      <div className="bo-j-grille">
        <div className="bo-j-liste">
          <Legende className="bo-j-legende-tel" />
          <LignesJourneeMoteur />
          {/* qui_fait_quoi : les demandes que personne n'a prises depuis 24 h, en tête (plus sous « Plus tard cette semaine ») */}
          {!!j.bureau?.sans_referent_24h && !blocs.some((b) => b.cle === 'sans_referent' && b.cartes.length) && (
            <button type="button" className="bo-j-alerte-tete" onClick={() => aller('demandes', 'toutes')}>
              <Icone n="alerte" /><span><b>{j.bureau.sans_referent_24h} demande{j.bureau.sans_referent_24h > 1 ? 's' : ''} sans référent depuis plus de 24 h</b>
                <small>Personne ne les a prises : nommez quelqu’un ou réorientez.</small></span><Icone n="chevron" />
            </button>)}
          <CartesSeances seances={seances} depart={0} recharger={rechargerSeances} />
          <CartesPropositions propositions={propositions} depart={nSeancesJour} recharger={rechargerPropositions} />
          {!total && (
            <div className="bo-j-vide">
              <span className="rond" aria-hidden="true"><Icone n="coche" taille={28} /></span>
              <h2>Rien d’autre aujourd’hui.</h2>
              <p>{demain.length
                ? `Demain et après : ${j.plus_tard.nombre} ${j.plus_tard.nombre > 1 ? 'choses' : 'chose'} (${demain.map((x) => x.libelle).join(', ')}).`
                : 'Une nouvelle demande, une réponse de famille ou un relais apparaîtra ici, l’urgent en tête.'}</p>
            </div>)}
          {blocs.filter((b) => b.cartes.length).map((b) => (
            <section key={b.cle} className="bo-j-groupe" aria-labelledby={`bo-j-${b.cle}`}>
              <h2 id={`bo-j-${b.cle}`} className="bo-j-groupe-t">
                {b.titre} <span className={`bo-j-compte ${b.compteur}`}>{b.cartes.length}<span className="bo-sr"> {b.cartes.length > 1 ? 'choses' : 'chose'}</span></span>
                {b.aide && <small>{b.aide}</small>}
              </h2>
              <div className="bo-j-cartes">
                {b.cartes.map((c) => {
                  n += 1;
                  if (n === 1 && (nSeancesJour || propositions.length)) n += nSeancesJour + propositions.length;
                  if (c.k === 'ligne') return <CarteLigne key={`l-${c.l.demande_id}`} l={c.l} n={n} moi={moi.id} principale={c === premiere}
                    agir={agir} enCours={enCours === c.l.demande_id} aPrendre={b.cle === 'a_prendre' || b.cle === 'sans_referent'} />;
                  if (c.k === 'element') return <CarteElement key={`e-${c.e.genre ?? 'rdv'}-${c.e.accompagnement_id ?? c.e.annonce_id}`} e={c.e} n={n}
                    relais={{ accepter, pasPossible: (e) => setRelaisF({ e, mode: 'pas_possible' }), repondre: (e) => setRelaisF({ e, mode: 'fait' }), enCours: relaisEnCours }} />;
                  if (c.k === 'ancienne') return <CarteAncienne key={`a-${c.l.type}-${c.l.url}-${n}`} l={c.l} n={n} ouvrir={ouvrirAncienne} />;
                  if (c.k === 'deces') return <CarteAction key={`d-${c.d.id}`} type="urgence" motType="Décès signalé" numero={n}
                    precision={c.d.le ? `signalé ${quandMots(c.d.le)}` : undefined} titre={`Confirmer le décès de ${c.d.nom ?? 'cette personne'}`}
                    texte={[c.d.signale_par && `Signalé par ${c.d.signale_par}.`, 'Appelez la famille avant de confirmer.'].filter(Boolean).join(' ')}
                    action={{ mot: 'Vérifier', icone: 'alerte', onClick: () => aller('deces') }} />;
                  return <CarteAction key={`s-${c.s.profil_id}`} type="mobiliser" motType="Compte" numero={n} titre={`Suppression de compte demandée : ${nomMembre(c.s.profil_id)}`}
                    texte={c.s.motif ? `« ${c.s.motif} »` : 'Délai de 30 jours avant l’effacement.'} action={{ mot: 'Ouvrir la fiche', onClick: () => aller('membres', c.s.profil_id) }} />;
                })}
              </div>
            </section>
          ))}
          {cartesDiff.length > 0 && (
            <section className="bo-j-groupe bo-j-diffusion" aria-labelledby="bo-j-diffusion">
              <h2 id="bo-j-diffusion" className="bo-j-groupe-t">Diffusion <span className="bo-j-compte neutre">{cartesDiff.length}<span className="bo-sr"> {cartesDiff.length > 1 ? 'choses' : 'chose'}</span></span>
                <small>{communication ? 'pôle Communication' : 'messages proposés par la Communication'}</small></h2>
              <div className="bo-j-cartes"><CartesDiffusion cartes={cartesDiff} peutEnvoyer={!!diff?.peut_envoyer} depart={totalBlocs + nSeancesJour + propositions.length} /></div>
              {communication && <a className="bo-lien bo-j-semaine-lien" href="#diffusion">La semaine de diffusion</a>}
            </section>)}
          <GroupeCulture cartes={cartesCulture} depart={totalBlocs + cartesDiff.length + nSeancesJour + propositions.length} />
          {ordreArrivees.length > 0 && <Arrivees liste={ordreArrivees} coucou={coucou} ecrire={ecrire} />}
        </div>

        <aside className="bo-j-cote" aria-label="À côté de ma journée">
          <Legende ouverte className="bo-j-legende-ordi" />
          <EncartSeances seances={seances} animees={animees} />
          <Engagement e={j.engagement} ouvrir={() => aller('engagement')} />
          <PlusTard j={j} />
          <Replis j={j} inscrits={inscrits} ouvrirInscrits={() => setInscritsOuverts(true)} />
        </aside>
      </div>

      <FeuillePermanence ligne={perm} fermer={() => setPerm(null)} />
      <FeuilleRelais relais={relaisF?.e ?? null} mode={relaisF?.mode ?? 'fait'} fermer={() => setRelaisF(null)} apres={recharger} />
      <FeuilleInscrits ouverte={inscritsOuverts} fermer={() => setInscritsOuverts(false)} lignes={inscrits} total={j.bureau?.nouveaux_inscrits ?? inscrits.length} />
    </div>
  );
}

/** Les groupes à l'écran : ceux de la base dans leur ordre, plus ce que l'écran d'avant montrait (sans doublon). */
function construire(j: TMaJournee | null, anciennes: LigneATraiter[], deces: R[], suppr: R[]): Bloc[] {
  if (!j) return [];
  const blocs: Bloc[] = [];
  const relais: Bloc['cartes'] = [];
  const dansJournee = new Set<string>();
  j.groupes.forEach((g: GroupeJournee) => (g.lignes ?? []).forEach((l) => dansJournee.add(l.demande_id)));
  for (const g of j.groupes) {
    if (g.items) {
      const items = g.cle === 'pour_la_maison' ? g.items.filter((e) => e.genre !== 'relais') : g.items;
      if (g.cle === 'pour_la_maison') g.items.filter((e) => e.genre === 'relais').forEach((e) => relais.push({ k: 'element', e }));
      blocs.push({ cle: g.cle, titre: g.titre, compteur: COMPTEUR[g.cle] ?? 'neutre', cartes: items.map((e) => ({ k: 'element' as const, e })) });
    } else {
      blocs.push({ cle: g.cle, titre: g.cle === 'points_du_jour' ? 'Points de suivi à faire aujourd’hui' : g.titre, aide: AIDE[g.cle],
        compteur: COMPTEUR[g.cle] ?? 'vert', cartes: g.lignes.map((l) => ({ k: 'ligne' as const, l })) });
    }
  }
  const trouver = (cle: string, titre: string, avant?: string) => {
    let b = blocs.find((x) => x.cle === cle);
    if (!b) {
      b = { cle, titre, compteur: COMPTEUR[cle] ?? 'neutre', cartes: [] };
      const i = avant ? blocs.findIndex((x) => x.cle === avant) : -1;
      if (cle === 'urgent') blocs.unshift(b); else if (i >= 0) blocs.splice(i, 0, b); else blocs.push(b);
    }
    return b;
  };
  // Urgences venues d'ailleurs : permanence décès, décès signalés à confirmer
  const perm = anciennes.filter((l) => l.type === 'deces_permanence');
  if (perm.length || deces.length) {
    const u = trouver('urgent', 'Urgent');
    perm.forEach((l) => u.cartes.push({ k: 'ancienne', l }));
    deces.forEach((d) => u.cartes.push({ k: 'deces', d }));
  }
  // Pour la maison : ce que seul l'écran d'avant montrait (caisse, Fonds d'avenir, courrier, tâches d'avant…), puis les suppressions
  const autres = anciennes.filter((l) => l.type !== 'deces_permanence' && ancienneGardee(l, dansJournee));
  if (autres.length || suppr.length) {
    const m = trouver('pour_la_maison', 'Pour la maison', 'a_prendre');
    autres.forEach((l) => m.cartes.push({ k: 'ancienne', l }));
    suppr.forEach((s) => m.cartes.push({ k: 'suppression', s }));
  }
  if (relais.length) blocs.push({ cle: 'relais_recus', titre: 'Relais reçus', aide: 'un autre pôle vous demande', compteur: 'neutre', cartes: relais });
  return blocs;
}

function Engagement({ e, ouvrir }: { e: TMaJournee['engagement']; ouvrir: () => void }) {
  return (
    <section className="bo-j-encart bo-j-donne" aria-labelledby="bo-j-donne">
      <h2 id="bo-j-donne">Vous avez donné, en {moisEnCours()}</h2>
      <dl>
        <div><dt>données</dt><dd>{heures(e.minutes)}</dd></div>
        <div><dt>{e.familles > 1 ? 'familles' : 'famille'}</dt><dd>{e.familles}</dd></div>
        <div><dt>{e.points > 1 ? 'points de suivi' : 'point de suivi'}</dt><dd>{e.points}</dd></div>
      </dl>
      <p>Votre temps est compté et valorisé dans les comptes de la maison. Merci. <button type="button" className="bo-lien" onClick={ouvrir}>Mon engagement</button></p>
    </section>
  );
}

function PlusTard({ j }: { j: TMaJournee }) {
  const [ouvert, setOuvert] = useState(false);
  const p = j.plus_tard;
  const premiere = p.prochaines[0];
  return (
    <section className="bo-j-encart bo-j-replis" aria-label="Plus tard cette semaine">
      <button type="button" className="bo-j-replie" aria-expanded={ouvert} aria-controls="bo-j-plustard" onClick={() => setOuvert((o) => !o)} disabled={!p.prochaines.length}>
        <Icone n="calendrier" />
        <span className="txt">Plus tard cette semaine{premiere && <small>dont {premiere.libelle.charAt(0).toLowerCase() + premiere.libelle.slice(1)}, {quandMots(premiere.echeance)}</small>}</span>
        <span className="bo-j-compte neutre">{p.nombre}</span>
        {p.prochaines.length > 0 && <Icone n="bas" className="chev" />}
      </button>
      <ul id="bo-j-plustard" hidden={!ouvert} className="bo-j-prochaines">
        {p.prochaines.map((x, i) => (
          <li key={`${x.numero}-${i}`}><a href={`#demande/${x.numero}`}><b>{x.libelle}</b><span>{majuscule(quandMots(x.echeance))}, {x.numero}</span></a></li>))}
      </ul>
    </section>
  );
}

/** Ce qui attend la maison, replié : une ligne et un compteur chacun. */
function Replis({ j, inscrits, ouvrirInscrits }: { j: TMaJournee; inscrits: LigneATraiter[]; ouvrirInscrits: () => void }) {
  const { aller: allerVue, gouv, poles } = useAdmin();
  const aller = allerVue as (v: string, p?: string) => void;
  const nTrier = useATrier(gouv || poles.length > 0);
  const lignes: { cle: string; icone: string; mot: string; aide?: string; n: number; ouvrir: () => void }[] = [];
  if (j.bureau && j.bureau.a_repartir > 0) lignes.push({ cle: 'rep', icone: 'demandes', mot: 'À répartir', aide: 'sans pôle ou sans référent depuis 24 h', n: j.bureau.a_repartir, ouvrir: () => aller('demandes', 'toutes') });
  const nIns = j.bureau ? j.bureau.nouveaux_inscrits : inscrits.length;
  if (nIns > 0) lignes.push({ cle: 'ins', icone: 'ajout-personne', mot: 'Nouveaux inscrits à accueillir', n: nIns, ouvrir: ouvrirInscrits });
  if (nTrier > 0) lignes.push({ cle: 'tri', icone: 'taches', mot: 'Ressources et contenus à trier', aide: 'dans Activités et annonces', n: nTrier, ouvrir: () => aller('trier') });
  if (!lignes.length) return null;
  return (
    <section className="bo-j-encart bo-j-replis" aria-label="Pour la maison, en attente">
      {lignes.map((x) => (
        <button key={x.cle} type="button" className="bo-j-replie" onClick={x.ouvrir}>
          <Icone n={x.icone} /><span className="txt">{x.mot}{x.aide && <small>{x.aide}</small>}</span>
          <span className="bo-j-compte neutre">{x.n}</span><Icone n="chevron" className="chev" />
        </button>))}
    </section>
  );
}

/** Nombre de ressources et contenus à trier ou à vérifier (mêmes lectures que l'écran de tri, sans le dupliquer). */
function useATrier(actif: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!actif) return;
    const sb = createClient();
    Promise.all([
      sb.rpc('a_trier', { p_pole: null }).then((r) => (r.error ? 0 : ((r.data as unknown[]) ?? []).length), () => 0),
      sb.rpc('a_revoir', { p_jours: 30 }).then((r) => (r.error ? 0 : ((r.data as unknown[]) ?? []).length), () => 0),
    ]).then(([a, b]) => setN(a + b));
  }, [actif]);
  return n;
}

/** Conseil produit (30/12) : les nouveaux arrivants tiennent en UNE ligne (« 199 nouveaux arrivants : faire un coucou »), placée après
 *  les demandes et les urgences ; un toucher ouvre la liste, où le coucou reste disponible pour chacun (20 par 20). */
function Arrivees({ liste, coucou, ecrire }: { liste: Arrivee[]; coucou: (a: Arrivee) => Promise<string | void>; ecrire: (a: Arrivee) => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [n, setN] = useState(20);
  const aSaluer = liste.filter((a) => !a.coucou_fait).length;
  const montres = liste.slice(0, n);
  return (
    <section className="bo-j-groupe bo-j-arrivees" aria-labelledby="bo-j-arrivees" id="arrivees">
      <h2 id="bo-j-arrivees" className="bo-sr">Ils ont rejoint la maison</h2>
      <button type="button" className="bo-j-replie" aria-expanded={ouvert} aria-controls="bo-j-arrivees-liste" onClick={() => setOuvert((o) => !o)}>
        <Icone n="groupe" /><span className="txt">{liste.length} nouve{liste.length > 1 ? 'aux arrivants' : 'l arrivant'}{aSaluer ? ' : faire un coucou' : ''}
          <small>{aSaluer ? `${aSaluer} à saluer, ces deux semaines` : 'Tout le monde a reçu un coucou, ces deux semaines'}</small></span>
        <span className="bo-j-compte vert">{liste.length}</span><Icone n="chevron" className="chev" />
      </button>
      {ouvert && (
        <div id="bo-j-arrivees-liste">
          <div className="bo-j-cartes">
            {montres.map((a) => <CarteArrivee key={a.profil_id} arrivee={a} coucou={coucou} message={ecrire} />)}
          </div>
          {liste.length > n && <button type="button" className="bo-lien" onClick={() => setN((x) => x + 20)}>Voir 20 de plus ({liste.length - n} restant{liste.length - n > 1 ? 's' : ''})</button>}
        </div>)}
    </section>
  );
}
