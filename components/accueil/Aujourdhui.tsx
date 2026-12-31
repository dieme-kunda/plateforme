'use client';
// Aujourd'hui (onglet 1 de l'accueil, maquettes 01 et 02) : la salutation, puis 5 blocs et une seule chose en grand.
//  1. La chose importante, puis « Aussi pour vous » (3 lignes) ; 2. Dans la famille ; 3. Vos prochaines dates ; 4. Les nouvelles de la maison
//  (seulement ce qui n'est pas déjà plus haut) ; 5. Accès rapides. Le téléphone d'urgence en bas, sur une ligne.
// Tout vient du fil (lib/fil) : un contenu n'apparaît qu'une fois sur la page (repartirAujourdhui). Les 9 services, le carrousel et la carte
// « activer les notifications » ont quitté l'accueil : les services sont dans Demandes (tuile « Demander de l'aide »), les notifications et
// l'installation sont une ligne « Aussi pour vous » tant que ce n'est pas fait.
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { activerNotifications, etatNotifications, type EtatNotif } from '@/lib/push';
import { STATUTS_DEMANDE, carteValable, fmtDate, finCarte } from '@/lib/donnees';
import { etatCarte } from '@/lib/carte';
import { construireFil, cleAction, libelleType, quandMots, repartirAujourdhui } from '@/lib/fil/regles';
import { oublierFil } from '@/lib/fil/lire';
import type { ActionPerso, ElementFil } from '@/lib/fil/types';
import type { QuiAgit } from '@/lib/bo/types';
import { type Aller, auj, lireMesDemandes, Picto, type R, URGENCE, URGENCE_TEL } from '@/components/espace/base';
import { usePolesCouleurs, nomCourt } from '@/components/activites/commun';
import Arrivees from '@/components/espace/Arrivees';
import { toast } from '@/components/Toast';
import { estMineurDate, phraseDemande, type Rattachement } from '@/components/famille/commun';
import { BoutonFeliciter, PileAvatars, Vignette, geste, heure, jourCourt, jourMois, jourSemaine, listeMots, ouvrirLien, useFil, useLarge } from './commun';

type Props = { p: R; aller: Aller; installEvt: any; ouvrirActivite: (slug: string) => void; arrivees?: boolean };

const ICONE_ACTION: Record<string, [string, string]> = {
  carte: ['carte', 'mil'], cotisation: ['paiements', 'mil'], renouveler: ['carte', 'mil'], mdp: ['cadenas', ''], participation: ['carte', ''],
  fiche: ['fiche', ''], accompagner: ['accompagner', 'mil'], profil_accompagnant: ['accompagner', ''], famille: ['fromager', 'mil'],
  notifications: ['cloche', ''], installer: ['plus', ''], aider: ['benevole', ''],
};

/** Ce qui reste à faire à la personne (les lignes de l'ancien « À vous de jouer »), avec leur priorité (§ 3.2) et leur geste. */
function useActions(p: R, aller: Aller, installEvt: any) {
  const sb = useMemo(() => createClient(), []);
  const [rapports, setRapports] = useState<R[]>([]);
  const [acc, setAcc] = useState<{ n: number; profil: boolean }>({ n: 0, profil: true });
  const [rappel, setRappel] = useState<R | null>(null);
  const [enCours, setEnCours] = useState<R[]>([]);
  // qui_fait_quoi : qui doit agir pour chacune de mes demandes (la même règle que l'équipe) : plus de « À vous de jouer » à tort
  const [quiAgit, setQuiAgit] = useState<Record<string, QuiAgit>>({});
  const [notif, setNotif] = useState<EtatNotif | null>(null);
  const [install, setInstall] = useState<'?' | 'oui' | 'non'>('?');
  // Vague 5 (P27-1) : une demande de rattachement en attente est « à vous de jouer » ; « Présenter ma famille » seulement si le fromager est vide
  const [demandesRatt, setDemandesRatt] = useState<Rattachement[]>([]);
  const [familleVide, setFamilleVide] = useState<boolean | null>(null);
  // Décision du président (30/12) : « Homme » ou « Femme ». Une fiche sans sexe est demandée une fois : à la personne, ou à qui l'a créée
  const [maPersonne, setMaPersonne] = useState<string | null>(null);
  const [sexes, setSexes] = useState<{ moi: boolean; proches: { id: string; prenom: string | null; nom: string | null }[] }>({ moi: false, proches: [] });
  const lireRatt = () => sb.rpc('mes_rattachements').then(({ data }) =>
    setDemandesRatt((((data as R)?.recues ?? []) as Rattachement[]).filter((r) => r.statut === 'en_attente')), () => {});
  useEffect(() => {
    lireRatt();
    sb.rpc('sexes_a_completer').then(({ data, error }) => { if (!error && data) setSexes(data as typeof sexes); }, () => {});
    sb.rpc('ma_personne').then(async ({ data: pid }) => {
      if (typeof pid !== 'string') return setFamilleVide(true);
      setMaPersonne(pid);
      const { count } = await sb.from('liens').select('id', { count: 'exact', head: true }).or(`de_id.eq.${pid},vers_id.eq.${pid}`);
      setFamilleVide(!count);
    }, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb]);
  useEffect(() => {
    sb.rpc('mes_proches_suivis').then(({ data }) => setRapports(((data as R[]) ?? []).filter((x) => x.nouveaux > 0)), () => {});
    Promise.all([sb.rpc('mon_profil_accompagnateur'), sb.rpc('sorties_a_accompagner')]).then(([a, b]) =>
      setAcc({ profil: !!a.data, n: ((b.data as R[]) ?? []).filter((s) => !s.mon_statut && s.requis > s.retenus).length }), () => {});
    sb.rpc('mon_rappel_carte').then(({ data }) => setRappel((data as R) ?? null), () => {});
    lireMesDemandes(sb, p.id, 'id,objet,statut,service_id,updated_at', ['nouvelle', 'prise_en_charge', 'en_cours'])
      .then((l) => setEnCours(l.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))), () => {});
    sb.rpc('mes_demandes_qui_agit').then(({ data, error }) => {
      if (!error && Array.isArray(data)) setQuiAgit(Object.fromEntries((data as { id: string; qui_agit: QuiAgit }[]).map((x) => [x.id, x.qui_agit])));
    }, () => {});
    etatNotifications().then(setNotif);
    const installe = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
    let masque = false; try { masque = localStorage.getItem('dk-install-masque') === '1'; } catch { /* rien */ }
    setInstall(installe || masque ? 'non' : 'oui');
  }, [sb, p.id]);

  const valide = carteValable(p);
  const cotisant = ['cotisant', 'senior'].includes(p.formule);
  const l: (ActionPerso & { f: () => void; f2?: () => void })[] = [];
  // P59-1 : un seul état, nommé pareil partout (« Carte expirée le JJ/MM/AAAA » + « Renouveler ma carte · 30 € »)
  const ec = etatCarte(p);
  if (!valide) l.push(ec.etat === 'expiree'
    ? { cle: 'carte', titre: ec.titre, texte: `Renouvelée aujourd’hui, elle vaut jusqu’au 31 décembre ${finCarte().slice(0, 4)}. Les demandes, les salons et les prix membres reviennent aussitôt.`, bouton: ec.bouton, priorite: 3, f: () => aller('paiements') }
    : ec.etat === 'suspendue'
    ? { cle: 'carte', titre: ec.titre, texte: 'Prenez contact avec la trésorerie : le service « Adhésion & carte » reste ouvert.', bouton: ec.bouton, priorite: 3, f: () => aller('demandes', { service: 'adhesion' }) }
    : { cle: 'carte', titre: 'Activer ma carte', texte: `Elle s’active dès que vos 30 € sont réglés, et vaut jusqu’au 31 décembre ${finCarte().slice(0, 4)}.`, bouton: ec.bouton, priorite: 3, f: () => aller('paiements') });
  if (valide && rappel) l.push({ cle: 'renouveler', titre: 'Renouveler ma carte', texte: `Elle expire le 31 décembre. Renouvelée maintenant, elle vaut jusqu’au ${fmtDate(rappel.nouvelle_fin, { dateStyle: 'long' })}.`, bouton: 'Renouveler', priorite: 3, f: () => aller('paiements') });
  if (valide && cotisant && !(p.cotisation_a_jour_jusquau && p.cotisation_a_jour_jusquau >= auj())) l.push({ cle: 'cotisation', titre: 'Régler ma cotisation', texte: 'Vos prix réduits sont en pause.', bouton: 'Régler', priorite: 3, f: () => aller('paiements') });
  rapports.forEach((x) => l.push({ cle: `rapport-${x.personne_id ?? x.prenom}`, titre: `Nouveau rapport : ${x.prenom ? x.prenom.charAt(0).toUpperCase() + x.prenom.slice(1) : 'un proche'}`, texte: `${x.nouveaux} rapport${x.nouveaux > 1 ? 's' : ''} de la maison sur votre proche.`, bouton: 'Lire', priorite: 5, f: () => aller('suivi') }));
  if (acc.n > 0) l.push({ cle: 'accompagner', titre: acc.n > 1 ? `${acc.n} sorties cherchent des accompagnateurs` : 'Une sortie cherche un accompagnateur', texte: 'Regardez la date, positionnez-vous si vous êtes disponible.', bouton: 'Voir', priorite: 5, f: () => aller('accompagner') });
  if (!acc.profil && (p.apport_codes ?? []).includes('accompagner')) l.push({ cle: 'profil_accompagnant', titre: 'Mon profil d’accompagnateur', texte: 'Votre permis, votre voiture, comment vous êtes payé.', bouton: 'Compléter', priorite: 5, f: () => aller('accompagner') });
  enCours.slice(0, 2).forEach((d) => {
    const qa = quiAgit[d.id];
    const aMoi = qa?.cote === 'famille';
    l.push({ cle: `demande-${d.id}`, titre: d.pour_prenom ? `Votre demande « ${d.objet} » pour ${d.pour_prenom}` : `Votre demande « ${d.objet} »`,
      texte: qa?.detail ?? (STATUTS_DEMANDE[d.statut] ? `Étape : ${STATUTS_DEMANDE[d.statut]}.` : undefined),
      lab: qa?.famille ?? 'Votre demande', bouton: aMoi ? 'Voir quoi faire' : 'Suivre', priorite: aMoi ? 2 : 5, icone: 'demandes', f: () => aller('demandes', { voir: d.id }) });
  });
  if (!p.mot_de_passe_le) l.push({ cle: 'mdp', titre: 'Créer mon mot de passe', texte: 'Pour entrer depuis n’importe quel appareil sans attendre de code.', bouton: 'Créer', priorite: 5, f: () => { location.href = '/mot-de-passe'; } });
  // Ne pas redemander la participation à qui a déjà une carte valable (formule vaut « carte_seule » par défaut ; l'encaissement sur place ne remplit pas formule_souhaitee).
  // P59-2 : seulement à un nouveau membre qui n'a jamais eu de carte (un ancien membre n'est jamais renvoyé dans l'inscription)
  if (!p.formule_souhaitee && !valide && ec.etat === 'jamais' && !p.carte_valide_jusquau) l.push({ cle: 'participation', titre: 'Choisir ma participation', texte: 'Carte seule, cotisation ou senior, en deux touchers.', bouton: 'Choisir', priorite: 5, f: () => { location.href = '/bienvenue?etape=participation'; } });
  if (!p.fiche_complete) l.push({ cle: 'fiche', titre: 'Terminer ma fiche', texte: 'Tout ce que vous avez rempli est gardé.', bouton: 'Reprendre', priorite: 6, f: () => { location.href = '/bienvenue'; } });
  demandesRatt.slice(0, 2).forEach((r) => {
    const ph = phraseDemande(r);
    const repondre = async (oui: boolean) => {
      if (!oui && !window.confirm(`Refuser la demande de ${r.prenom || r.de || 'ce membre'} ? Vos fiches ne seront pas reliées.`)) return;
      const { error } = await sb.rpc('repondre_rattachement', { p_demande: r.id, p_accepte: oui });
      if (error) { toast(error.message || 'La réponse n’a pas pu partir. Réessayez.', { type: 'err' }); return; }
      toast(oui ? 'Lien confirmé. Vos fiches sont maintenant reliées.' : 'Demande refusée. Rien n’a changé.');
      setDemandesRatt((x) => x.filter((y) => y.id !== r.id));
    };
    l.push({ cle: `ratt-${r.id}`, lab: 'À vous de jouer', titre: `${r.prenom || r.de || 'Un membre'} attend votre confirmation`,
      texte: `${ph.titre} ${ph.explication}`, bouton: 'Confirmer', bouton2: 'Refuser', priorite: 2, icone: 'fromager',
      f: () => repondre(true), f2: () => repondre(false) });
  });
  const preciser = async (id: string, sx: 'F' | 'M', moi: boolean) => {
    const { error } = await sb.rpc('preciser_sexe', { p_personne: id, p_sexe: sx });
    if (error) { toast(error.message || 'Réessayez dans un instant.', { type: 'err' }); return; }
    toast('Merci, c’est noté : le fromager affiche le bon mot.');
    setSexes((x) => moi ? { ...x, moi: false } : { ...x, proches: x.proches.filter((y) => y.id !== id) });
  };
  if (sexes.moi && maPersonne) l.push({ cle: 'sexe-moi', lab: 'Une seule question', titre: 'Pour bien afficher votre famille : vous êtes…',
    texte: 'C’est ce qui fait « père » ou « mère », « fils » ou « fille » dans le fromager.', bouton: 'Une femme', bouton2: 'Un homme', priorite: 2, icone: 'fromager',
    f: () => preciser(maPersonne, 'F', true), f2: () => preciser(maPersonne, 'M', true) });
  sexes.proches.slice(0, 3).forEach((x) => l.push({ cle: `sexe-${x.id}`, titre: `${x.prenom || 'Un proche'}${x.nom ? ` ${x.nom.toUpperCase()}` : ''} (fiche que vous avez ajoutée) : une femme ou un homme ?`,
    texte: 'Pour que le fromager dise « sa fille » ou « son fils », « sa sœur » ou « son frère ».', bouton: 'Une femme', bouton2: 'Un homme', priorite: 4, icone: 'fromager',
    f: () => preciser(x.id, 'F', false), f2: () => preciser(x.id, 'M', false) }));
  if (familleVide) l.push({ cle: 'famille', titre: 'Présenter ma famille', texte: 'Votre fromager commence ici.', bouton: 'Commencer', priorite: 7, f: () => aller('famille') });
  if (notif === 'a_activer' || notif === 'installer_iphone') l.push({ cle: 'notifications', titre: 'Être prévenu sur ce téléphone', texte: 'Une réponse, un rendez-vous qui change.', bouton: notif === 'installer_iphone' ? 'Voir comment' : 'Activer', priorite: 7,
    f: notif === 'installer_iphone' ? () => aller('aide') : async () => {
      try { await activerNotifications(sb); setNotif('actives'); toast('Notifications activées sur ce téléphone.'); } catch (e: any) { toast(e?.message || 'Activation impossible pour l’instant.', { type: 'err' }); }
    } });
  // activites (30/12) : « Je veux aider » (Moi › Je veux aider), pour les majeurs, après les choses à faire (carte, demandes, fiche)
  if (p.date_naissance && !estMineurDate(p.date_naissance)) l.push({ cle: 'aider', titre: 'Je veux aider', texte: 'Un coup de main, une sortie, proposer d’intervenir, rejoindre un pôle.', bouton: 'Voir', priorite: 6.5,
    f: () => { location.hash = '#moi/aider'; } });
  if (install === 'oui' && installEvt) l.push({ cle: 'installer', titre: 'Ajouter l’application à l’écran d’accueil', texte: 'Votre carte en un geste, même sans réseau.', bouton: 'Installer', priorite: 8,
    f: async () => { try { installEvt.prompt(); const r = await installEvt.userChoice; if (r?.outcome === 'accepted') setInstall('non'); } catch { /* rien */ } } });
  return l;
}

export default function Aujourdhui({ p, aller, installEvt, ouvrirActivite, arrivees }: Props) {
  const s = useFil();
  const large = useLarge();
  const poles = usePolesCouleurs();
  const actions = useActions(p, aller, installEvt);
  const fil = useMemo(() => (s ? construireFil(s) : []), [s]);
  const now = s?.maintenant || Date.now();
  const a = useMemo(() => repartirAujourdhui(fil, actions, now), [fil, actions, now]);
  // L'accueil est chargé : la feuille « Ce téléphone sonne » peut s'ouvrir (EtapeTelephone l'attend, décision du 30/12 : jamais avant).
  useEffect(() => { if (s) { try { (window as any).__dkAccueilPret = true; window.dispatchEvent(new Event('dk:accueil-pret')); } catch { /* rien */ } } }, [s]);
  // Conseil produit (30/12) : pendant le chargement, un squelette clair avec des mots (plus de grand bloc nuit vide qui a l'air cassé).
  const attenteUne = <div className="ac-une-attente" role="status" aria-busy="true"><span className="ac-une-attente-l" aria-hidden="true" /><span className="ac-une-attente-l court" aria-hidden="true" /><p>Votre journée se prépare…</p></div>;
  const couleur = (x: ElementFil) => poles.find((q) => q.id === x.pole)?.couleur;
  const nomPole = (id?: string | null) => { const q = poles.find((x) => x.id === id); return q ? nomCourt(q.nom).split(' & ')[0] : null; };
  const faire = (cle: string) => actions.find((x) => cleAction(x) === cle)?.f();
  const faire2 = (cle: string) => actions.find((x) => cleAction(x) === cle)?.f2?.();

  // Les activités « pensées pour vous » vues sur l'accueil sont marquées vues (comme avant)
  useEffect(() => {
    if (a.aussiPourVous.some((v) => v.genre === 'element' && v.el.type === 'activite' && v.el.nouveau)) {
      const t = setTimeout(() => createClient().rpc('marquer_sollicitations_vues'), 1500); return () => clearTimeout(t);
    }
  }, [a.aussiPourVous]);

  if (arrivees) return (
    <div className="ac">
      <button type="button" className="lien ac-retour" onClick={() => aller('accueil')}><Picto n="retour" />Aujourd’hui</button>
      <Arrivees prenom={p.prenom} limite={60} titre="Ils ont rejoint la maison" />
    </div>
  );

  const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const salut = <section className="ac-salut" aria-label="Bienvenue"><h1>Kasuumay, {p.prenom}.</h1><p>{date.charAt(0).toUpperCase() + date.slice(1)}</p></section>;
  const charge = s === null;

  const blocUne = charge ? <div className="ac-une" aria-busy="true" style={{ minHeight: 160 }} /> : a.uneChose
    ? (a.uneChose.genre === 'element' ? <UneChoseElement x={a.uneChose.el} aller={aller} ouvrirActivite={ouvrirActivite} now={now} nomPole={nomPole} />
      : <UneChoseAction a={a.uneChose.a} faire={() => faire(cleAction((a.uneChose as { a: ActionPerso }).a))} faire2={() => faire2(cleAction((a.uneChose as { a: ActionPerso }).a))} />) : null;

  const blocAussi = a.aussiPourVous.length > 0 && (
    <section className="ac-bloc" aria-labelledby="ac-t-aussi" style={{ marginTop: 22 }}>
      <div className="ac-bloc-tete"><h2 id="ac-t-aussi">Aussi pour vous</h2></div>
      <ul className="ac-rangees">
        {a.aussiPourVous.map((v) => v.genre === 'action' ? (
          <li key={v.a.cle} className={`ac-rangee${v.a.bouton2 ? ' deux' : ''}`} data-cle={`act:${v.a.cle}`}>
            {(() => { const [ic, ton] = ICONE_ACTION[v.a.cle] ?? [v.a.icone ?? 'horloge', '']; return <span className={`ac-ic ${ton}`} aria-hidden="true"><Picto n={ic} /></span>; })()}
            <span className="ac-txt"><b>{v.a.titre}</b>{v.a.texte && <small>{v.a.texte}</small>}</span>
            <span className="ac-actions">
              <button type="button" className="btn o sm" onClick={() => faire(cleAction(v.a))}>{v.a.bouton}<span className="sr"> : {v.a.titre}</span></button>
              {v.a.bouton2 && <button type="button" className="lien" onClick={() => faire2(cleAction(v.a))}>{v.a.bouton2}<span className="sr"> : {v.a.titre}</span></button>}
            </span>
          </li>
        ) : v.el.type === 'ressource' ? (
          <li key={v.el.cle} className="ac-rangee" data-cle={v.el.cle}>
            <span className="ac-ic riz" aria-hidden="true"><Picto n="doc" /></span>
            <span className="ac-txt"><b>{v.el.nouveau && <span className="ac-nouveau">Nouveau</span>}{nomPole(v.el.pole) ? `Un bon plan du pôle ${nomPole(v.el.pole)}` : 'Un bon plan pour vous'}</b><small>{v.el.titre}</small></span>
            <button type="button" className="btn o sm" onClick={() => {
              createClient().rpc('marquer_recommandations_vues').then(() => oublierFil(), () => {});
              if (v.el.lien) ouvrirLien(v.el.lien); else aller('ressources');
            }}>Voir<span className="sr"> : {v.el.titre}</span></button>
          </li>
        ) : (
          <li key={v.el.cle} className="ac-rangee" data-cle={v.el.cle}>
            <span className="ac-ic mil" aria-hidden="true"><Picto n="calendrier" /></span>
            <span className="ac-txt"><b>{v.el.nouveau && <span className="ac-nouveau">Nouveau</span>}{v.el.ref.sollicitation?.raison === 'accompagner' ? 'Une sortie cherche des accompagnants' : 'Pensé pour votre famille'}</b>
              <small>{v.el.titre}{v.el.date ? `, ${quandMots(v.el.date, now, true)}` : ''}</small></span>
            {v.el.ref.sollicitation?.raison === 'accompagner'
              ? <button type="button" className="btn o sm" onClick={() => aller('accompagner')}>Je peux accompagner</button>
              : <button type="button" className="btn o sm" onClick={() => (v.el.slug ? ouvrirActivite(v.el.slug) : aller('agenda'))}>Voir<span className="sr"> : {v.el.titre}</span></button>}
          </li>
        ))}
      </ul>
    </section>
  );

  const blocFamille = a.dansLaFamille.length > 0 && (
    <section className="ac-bloc" aria-labelledby="ac-t-famille">
      <div className="ac-bloc-tete"><h2 id="ac-t-famille">Dans la famille</h2><button type="button" className="lien" onClick={() => aller('actualites', { filtre: 'famille' })}>Tout voir<span className="sr"> dans la famille</span></button></div>
      <ul className="ac-rangees">
        {a.dansLaFamille.map((x) => (
          <li key={x.cle} className="ac-rangee" data-cle={x.cle}>
            {x.type === 'arrivees' ? <PileAvatars liste={x.ref.arrivees ?? []} />
              : <span className={`ac-ic ${x.type === 'deuil' ? 'lat' : 'mil'}`} aria-hidden="true"><Picto n={x.type === 'deuil' ? 'deuil' : 'groupe'} /></span>}
            <span className="ac-txt">
              <b>{x.titre}</b>
              <small>{x.type === 'arrivees'
                ? `${listeMots(((x.ref.arrivees ?? []) as R[]).slice(0, 3).map((r) => r.prenom).filter(Boolean))}${(x.ref.arrivees ?? []).length > 3 ? ' et d’autres' : ''}, ${(x.ref.arrivees ?? []).length > 1 ? 'cette semaine' : quandMots(x.publieLe, now)}`
                : x.type === 'deuil' ? [x.ref.defunt_village, `diffusé ${quandMots(x.publieLe, now)}`].filter(Boolean).join(', ')
                : [x.lieu, x.date ? `${jourSemaine(x.date).toLowerCase()} ${jourMois(x.date)}` : quandMots(x.publieLe, now)].filter(Boolean).join(', ')}</small>
            </span>
            {x.type === 'arrivees' ? <button type="button" className="btn o sm" onClick={() => aller('accueil', { arrivees: true })}>Les voir</button>
              : x.type === 'deuil' ? <button type="button" className="btn o sm" onClick={() => aller('deuil', { deuil: x.ref.deuil })}>Voir<span className="sr"> l’avis</span></button>
              : <BoutonFeliciter x={x} />}
          </li>))}
      </ul>
    </section>
  );

  const blocDates = (
    <section className="ac-bloc" aria-labelledby="ac-t-dates">
      <div className="ac-bloc-tete"><h2 id="ac-t-dates">Vos prochaines dates</h2><button type="button" className="lien" onClick={() => aller('agenda')}>Tout l’agenda</button></div>
      {charge ? <div className="ac-squel" aria-hidden="true" /> : a.prochainesDates.length ? (
        <ul className="ac-rangees">
          {a.prochainesDates.map((x) => {
            const d = jourCourt(x.date!); const g = geste(x, aller, ouvrirActivite);
            const corps = (<>
              <span className={`ac-date${x.inscrit ? ' inscrit' : ''}`} aria-hidden="true"><b>{d.j}</b><span>{d.m}</span></span>
              <span className="ac-txt"><b>{x.demo && <span className="ac-etq demo">Démo</span>}{x.titre}</b>
                <small><span className="sr">{jourSemaine(x.date!)} {jourMois(x.date!)}. </span>{x.inscrit ? (x.demo ? 'Inscription d’essai confirmée' : 'Vous êtes inscrit, votre billet est prêt') : `${jourSemaine(x.date!)} à ${heure(x.date!)}${x.lieu ? `, ${x.lieu}` : ''}`}</small></span>
              <Picto n="chevron" className="ac-chev" />
            </>);
            return <li key={x.cle} className="ac-rangee" data-cle={x.cle}>{g ? <button type="button" className="ac-zone" onClick={g}>{corps}</button> : corps}</li>;
          })}
        </ul>
      ) : <p className="ac-vide">Rien de prévu pour l’instant. Les rendez-vous de la maison s’afficheront ici.</p>}
    </section>
  );

  const blocNouvelles = a.nouvelles.length > 0 && (
    <section className="ac-bloc" aria-labelledby="ac-t-nouvelles">
      <div className="ac-bloc-tete"><h2 id="ac-t-nouvelles">Les nouvelles de la maison</h2><button type="button" className="lien" onClick={() => aller('actualites')}>Tout voir<span className="sr"> : les nouvelles</span></button></div>
      <ul className="ac-rangees">
        {a.nouvelles.map((x) => {
          const g = geste(x, aller, ouvrirActivite);
          const corps = (<>
            <Vignette x={x} couleur={couleur(x)} />
            <span className="ac-txt"><b>{x.demo && <span className="ac-etq demo">Démo</span>}{x.titre}</b>
              <small>{libelleType(x)}, {x.type === 'activite' && x.date ? quandMots(x.date, now, true) : quandMots(x.publieLe, now)}</small></span>
            {g && <Picto n="chevron" className="ac-chev" />}
          </>);
          return <li key={x.cle} className="ac-rangee" data-cle={x.cle}>{g ? <button type="button" className="ac-zone" onClick={g}>{corps}</button> : corps}</li>;
        })}
      </ul>
    </section>
  );

  const blocAcces = <AccesRapides aller={aller} />;
  const urgence = (
    <p className="ac-urgence" role="note"><Picto n="horloge" /><span><b>Un décès, une hospitalisation ?</b> Appelez la maison, jour et nuit : <a href={URGENCE_TEL}>{URGENCE}</a></span></p>
  );

  if (large) return (
    <div className="ac">
      {salut}
      <div className="ac-grille">
        <div className="ac-col-g">{s === null ? attenteUne : blocUne}{blocAussi}{blocFamille}{blocNouvelles}</div>
        <div className="ac-col-d">{blocDates}{blocAcces}{urgence}</div>
      </div>
    </div>
  );
  return <div className="ac">{salut}{s === null ? attenteUne : blocUne}{blocAussi}{blocFamille}{blocDates}{blocNouvelles}{blocAcces}{urgence}</div>;
}

/** Le dernier avis lu (dates, « Je serai présent ») : gardé le temps de la session, pour qu'un nouvel affichage ne clignote pas. */
const DEUILS_LUS = new Map<string, R>();

/** Bloc 1, un contenu : un avis de décès (en grand 72 h ; pour la famille du défunt, tant que le dossier est ouvert), ou l'activité à la une. */
function UneChoseElement({ x, aller, ouvrirActivite, now, nomPole }: { x: ElementFil; aller: Aller; ouvrirActivite: (slug: string) => void; now: number; nomPole: (id?: string | null) => string | null }) {
  const deuil = x.type === 'deuil' ? (x.ref.deuil as string) : null;
  const [d, setD] = useState<R | null>(() => (deuil ? DEUILS_LUS.get(deuil) ?? null : null));
  const [envoi, setEnvoi] = useState(false);
  const lire = () => { if (deuil) createClient().rpc('deuil_espace', { p_dossier: deuil }).then(({ data }) => { if (data) DEUILS_LUS.set(deuil, data as R); setD((data as R) ?? null); }, () => {}); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(lire, [deuil]);
  if (deuil) {
    const role = x.ref.role as string | undefined;
    const lab = x.ref.a_relire ? 'L’avis est prêt : relisez-le' : role === 'capitaine' ? 'Vous êtes le capitaine de la famille' : role === 'famille' ? 'Le deuil de votre famille'
      : `Avis de décès · ${quandMots(x.publieLe, now)}`;
    const date = ((d?.dates as R[]) ?? []).find((z) => z.jour && z.jour >= auj());
    const presence = async (oui: boolean) => {
      setEnvoi(true);
      const { error } = await createClient().rpc('deuil_presence', { p_date: date!.id, p_present: oui });
      setEnvoi(false);
      if (error) { toast(error.message || 'Ce n’est pas enregistré. Réessayez.', { type: 'err' }); return; }
      toast(oui ? 'La famille saura que vous serez présent.' : 'C’est noté : vous ne viendrez pas ce jour-là.'); lire();
    };
    return (
      <section className="ac-une" aria-labelledby="ac-t-une" data-cle={x.cle}>
        <p className="lab">{lab}</p>
        <h2 id="ac-t-une">{x.ref.defunt_nom ? (role && role !== 'membre' ? x.ref.defunt_nom : `${x.ref.defunt_nom} nous a quittés`) : x.titre}</h2>
        {role && role !== 'membre' ? <p>La maison est avec vous.</p> : x.texte && <p>{x.texte}</p>}
        {date && <p className="quand"><Picto n="calendrier" /><span>{[date.libelle, date.quand].filter(Boolean).join(' ')}{date.ville ? `, ${date.ville}` : ''}</span></p>}
        <div className="actions">
          {date && d?.peut_repondre && (date.moi_present
            ? <button type="button" className="btn cr" aria-pressed="true" disabled={envoi} onClick={() => presence(false)}><Picto n="coche" />Je serai présent</button>
            : <button type="button" className="btn cr" aria-pressed="false" disabled={envoi} onClick={() => presence(true)}>Je serai présent</button>)}
          <button type="button" className={`btn ${date && d?.peut_repondre ? 'clair' : 'cr'}`} onClick={() => aller('deuil', { deuil })}>{role && role !== 'membre' ? 'Ouvrir' : 'Lire l’avis'}</button>
        </div>
      </section>
    );
  }
  const pole = nomPole(x.pole);
  return (
    <section className="ac-une" aria-labelledby="ac-t-une" data-cle={x.cle}>
      <p className="lab">{x.demo ? 'Démo · ' : ''}{libelleType(x)}{x.date ? ` · ${quandMots(x.date, now, true)}` : ''}{pole ? ` · pôle ${pole}` : ''}</p>
      <h2 id="ac-t-une">{x.titre}</h2>
      {x.texte && <p>{x.texte}</p>}
      {x.date && <p className="quand"><Picto n="calendrier" /><span>{jourSemaine(x.date)} {jourMois(x.date)} à {heure(x.date)}{x.lieu ? `, ${x.lieu}` : ''}</span></p>}
      <div className="actions">
        <button type="button" className="btn cr" onClick={() => (x.slug ? ouvrirActivite(x.slug) : aller('agenda'))}>{x.inscrit ? 'Voir mon billet' : 'Voir et s’inscrire'}</button>
      </div>
    </section>
  );
}

function UneChoseAction({ a, faire, faire2 }: { a: ActionPerso; faire: () => void; faire2?: () => void }) {
  return (
    <section className="ac-une" aria-labelledby="ac-t-une" data-cle={`act:${a.cle}`}>
      <p className="lab">{a.lab ?? 'À vous de jouer'}</p>
      <h2 id="ac-t-une">{a.titre}</h2>
      {a.texte && <p>{a.texte}</p>}
      <div className="actions"><button type="button" className="btn cr" onClick={faire}>{a.bouton}</button>
        {a.bouton2 && faire2 && <button type="button" className="btn o" onClick={faire2}>{a.bouton2}</button>}</div>
    </section>
  );
}

function AccesRapides({ aller }: { aller: Aller }) {
  const [mot, setMot] = useState('Kasuumay');
  useEffect(() => {
    const sb = createClient();
    (async () => {
      const { count } = await sb.from('mots_joola').select('id', { count: 'exact', head: true }).eq('publie', true);
      if (!count) return;
      const j = Math.floor(Date.parse(new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })) / 864e5);
      const i = ((j * 7919) % count + count) % count;
      const { data } = await sb.from('mots_joola').select('mot').eq('publie', true).order('id').range(i, i);
      const m = (data as R[] | null)?.[0]?.mot; if (m) setMot(m);
    })().catch(() => {});
  }, []);
  return (
    <section className="ac-bloc" aria-labelledby="ac-t-rapide">
      <div className="ac-bloc-tete"><h2 id="ac-t-rapide">Accès rapides</h2></div>
      <div className="ac-tuiles">
        <button type="button" className="ac-tuile" onClick={() => aller('demandes')}><Picto n="demandes" /><b>Demander de l’aide</b><small>Papiers, emploi, santé, deuil</small></button>
        <button type="button" className="ac-tuile" onClick={() => aller('repertoire')}><Picto n="groupe" /><b>Le répertoire</b><small>Retrouver un membre, lui écrire</small></button>
        <button type="button" className="ac-tuile" onClick={() => aller('joola')}><Picto n="hautparleur" /><span className="mot" lang="dyo">{mot}</span><small>Le mot du jour en joola</small></button>
        <button type="button" className="ac-tuile" onClick={() => aller('organigramme')}><Picto n="case" /><b>Qui fait quoi</b><small>Le bureau, les pôles, les bénévoles</small></button>
      </div>
    </section>
  );
}
