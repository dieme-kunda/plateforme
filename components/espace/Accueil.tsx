'use client';
/** Accueil de l'espace (V9) : salutation, « À vous de jouer », À la une (au doigt), Pour vous, Agenda, mot joola, puis les raccourcis,
 * services ; blocs Notifications et Installer (repris par Moi et Aide). Les activités s'ouvrent dans l'Agenda de l'espace. */
import { activerNotifications, etatNotifications, type EtatNotif } from '@/lib/push';
import { useEffect, useMemo, useState } from 'react';
import PageActualite from '@/components/actualites/PageActualite';
import { lireActualites, lireEvenementsDemo, titreEssai, type Actu } from '@/components/actualites/actualites';
import { PourMoi } from './Actualites';
import MotDuJour from '@/components/joola/MotDuJour';
import { createClient } from '@/lib/supabase/client';
import { SERVICES, STATUTS_DEMANDE, fmtDate, fmtHeure, carteValable, finCarte } from '@/lib/donnees';
import { type Aller, auj, lireMesDemandes, Picto, pictoService, type R } from './base';
import { FeuilleService, Urgence } from './commun';
import { BandeauCarte } from './Paiements';
import { BoutonDeces } from './Demandes';
import { UneEspace } from './ui';
import DeuilAccueil from '@/components/deuil/DeuilAccueil';
// Refonte (D) : « X a rejoint la maison » et les bonnes nouvelles annoncées par les familles (rien sans le socle)
import Arrivees from './Arrivees';
import BonnesNouvelles from './demande/BonnesNouvelles';

/** Activer les notifications sur ce téléphone (nouvelles activités, sorties, réponses de la maison). */
export function Notifications({ toujours }: { toujours?: boolean }) {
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

export function Installer({ evt, toujours }: { evt: any; toujours?: boolean }) {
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
function PourVous({ aller, ouvrirActivite }: { aller: Aller; ouvrirActivite: (slug: string) => void }) {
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
              ? 'La maison cherche des accompagnants pour cette sortie.'
              : `Pour ${(s.pour ?? []).join(', ').replace(/, ([^,]*)$/, ' et $1')}${age(s) ? ` (${age(s)})` : ''}.`}</span>
          </div>
          {s.raison === 'accompagner'
            ? <button className="btn sm" onClick={() => aller('accompagner')}>Je peux accompagner</button>
            : <button type="button" className="btn sm" onClick={() => ouvrirActivite(s.slug)}>Voir et inscrire</button>}
        </li>))}</ul>
    </section>
  );
}

export function Accueil({ p, aller, installEvt, ouvrirActivite }: { p: R; aller: Aller; installEvt: any; ouvrirActivite: (slug: string) => void }) {
  const sb = useMemo(() => createClient(), []);
  // Retour dans l'appli après plus de 5 minutes : l'accueil se relit (grande appli C11)
  const [tour, setTour] = useState(0);
  useEffect(() => {
    let cache = 0;
    const vis = () => { if (document.visibilityState === 'hidden') cache = Date.now(); else if (cache && Date.now() - cache > 5 * 60e3) setTour((t) => t + 1); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, []);
  const [actus, setActus] = useState<Actu[] | null>(null);
  useEffect(() => { lireActualites(false).then(setActus).catch(() => setActus([])); }, [tour]);
  const [prochains, setProchains] = useState<R[] | undefined>(undefined);
  const prochain = prochains === undefined ? undefined : prochains[0] ?? null;
  const [inscrit, setInscrit] = useState<Set<string>>(new Set());
  const [enCours, setEnCours] = useState<R[]>([]);
  const [decouvrir, setDecouvrir] = useState<R | null>(null);
  useEffect(() => {
    // Période d'essai : les activités « Démo » s'ajoutent à l'agenda de l'accueil (membres seulement, étiquette « Démo »)
    Promise.all([
      sb.from('evenements').select('id,slug,titre,debut,fin,lieu,inscriptions_ouvertes').eq('statut', 'publie').gte('debut', new Date(Date.now() - 6 * 3600e3).toISOString()).order('debut').limit(3),
      lireEvenementsDemo(sb),
    ]).then(([{ data }, demo]) => {
      const depuis = Date.now() - 6 * 3600e3;
      const l = [...((data ?? []) as R[]).filter((x) => !titreEssai(x.titre)), ...demo.filter((x) => +new Date(x.debut) >= depuis)]
        .sort((a, b) => +new Date(a.debut) - +new Date(b.debut)).slice(0, 3);
      setProchains(l);
    });
    sb.from('inscriptions').select('evenement_id').eq('profil_id', p.id).is('annulee_le', null).then(({ data }) => setInscrit(new Set((data ?? []).map((i: R) => i.evenement_id))));
    lireMesDemandes(sb, p.id, 'id,objet,statut,service_id,updated_at', ['nouvelle', 'prise_en_charge', 'en_cours'])
      .then((l) => setEnCours(l.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))));
  }, [sb, p.id, tour]);
  const [nouveauxRapports, setNouveauxRapports] = useState<R[]>([]);
  useEffect(() => { sb.rpc('mes_proches_suivis').then(({ data }) => setNouveauxRapports(((data as R[]) ?? []).filter((x) => x.nouveaux > 0))); }, [sb]);
  const [aAccompagner, setAAccompagner] = useState<{ n: number; profil: boolean }>({ n: 0, profil: true });
  useEffect(() => {
    Promise.all([sb.rpc('mon_profil_accompagnateur'), sb.rpc('sorties_a_accompagner')]).then(([a, b]) =>
      setAAccompagner({ profil: !!a.data, n: ((b.data as R[]) ?? []).filter((s) => !s.mon_statut && s.requis > s.retenus).length }));
  }, [sb]);
  const [recos, setRecos] = useState(0);
  const [pourMoiActif, setPourMoiActif] = useState(true);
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
  if (aAccompagner.n > 0) actions.push({ t: aAccompagner.n > 1 ? `${aAccompagner.n} sorties cherchent des accompagnants` : 'Une sortie cherche un accompagnant', d: 'Regardez la date et positionnez-vous si vous êtes disponible.', b: 'Voir', f: () => aller('accompagner') });
  if (!aAccompagner.profil && (p.apport_codes ?? []).includes('accompagner')) actions.push({ t: 'Mon profil d’accompagnant', d: 'Vous avez dit pouvoir accompagner des sorties : indiquez votre permis, votre voiture et comment vous êtes payé.', b: 'Compléter', f: () => aller('accompagner') });
  // Les idées envoyées par un pôle s'affichent dans « Pour vous » (plus bas) ; la ligne reste si « Pour vous » n'est pas encore en base
  if (recos > 0 && !pourMoiActif) actions.push({ t: recos > 1 ? `${recos} idées recommandées pour votre famille` : 'Une idée recommandée pour votre famille', d: 'Un pôle de la maison a repéré quelque chose d’utile pour vous : une aide, une sortie, une formation.', b: 'Voir', f: () => aller('ressources') });
  if (valide && rappel) actions.push({ t: 'Renouveler ma carte', d: `Votre carte expire le 31 décembre. Renouvelée maintenant, elle est valable jusqu’au ${fmtDate(rappel.nouvelle_fin, { dateStyle: 'long' })}.`, b: 'Renouveler', f: () => aller('paiements') });
  if (!valide) actions.push({ t: 'Activer ma carte', d: `Votre carte s’active dès que vos 30 € sont réglés, et vaut jusqu’au 31 décembre ${finCarte().slice(0, 4)}. Au forum, payez en espèces à l’accueil et repartez avec un reçu.`, b: 'Voir comment', f: () => aller('paiements') });
  if (valide && cotisant && !cotisationAJour) actions.push({ t: 'Régler ma cotisation', d: 'Votre cotisation n’est pas à jour : vos prix réduits sont en pause. Réglez-la au forum ou auprès de la trésorerie.', b: 'Régler', f: () => aller('paiements') });
  if (prochain && !estInscrit && prochain.inscriptions_ouvertes) actions.push({ t: `M’inscrire : ${prochain.titre}`, d: 'Un toucher, et votre billet QR arrive dans votre espace.', b: 'M’inscrire', f: () => aller('agenda') });
  nouveauxRapports.forEach((x) => actions.unshift({ t: `Nouveau rapport : ${x.prenom ? x.prenom.charAt(0).toUpperCase() + x.prenom.slice(1) : 'un proche'}`, d: `${x.nouveaux} rapport${x.nouveaux > 1 ? 's' : ''} de la maison sur votre proche.`, b: 'Lire', f: () => aller('suivi') }));
  enCours.slice(0, 2).forEach((d) => actions.push({ t: d.pour_prenom ? `Suivre la demande « ${d.objet} » pour ${d.pour_prenom}` : `Suivre ma demande « ${d.objet} »`, d: STATUTS_DEMANDE[d.statut] ? `Étape actuelle : ${STATUTS_DEMANDE[d.statut]}.` : '', b: 'Voir le suivi', f: () => aller('demandes', { voir: d.id }) }));
  actions.push({ t: 'Présenter ma famille', d: 'Ajoutez votre foyer et vos racines : votre fromager se dessine à partir de là.', b: 'Ma famille', f: () => aller('famille') });

  const [toutVoir, setToutVoir] = useState(false);
  // Carte à activer : l'action utile passe en tête (grande appli C1)
  const iActiver = actions.findIndex((a) => a.t === 'Activer ma carte');
  if (iActiver > 0) actions.unshift(...actions.splice(iActiver, 1));
  const premiere = actions[0];
  const autres = actions.slice(1);
  return (
    <div className="es-pile es-accueil">
      <section className="es-salut" aria-label="Bienvenue">
        <h1>Kasuumay, {p.prenom}</h1>
        <p lang="fr">Bonjour, bienvenue chez vous.</p>
      </section>

      {/* L5 : un deuil qui me concerne, ou un avis de décès de la semaine */}
      <DeuilAccueil aller={aller} />

      {premiere && (
        <section className="es-afaire" aria-labelledby="t-afaire">
          <div className={`a-vous${premiere.t === 'Activer ma carte' ? ' carte' : ''}`}>
            <Picto n={premiere.t === 'Activer ma carte' ? 'carte' : 'horloge'} />
            <div>
              <h2 id="t-afaire">À vous de jouer</h2>
              <p><b>{premiere.t}</b>{premiere.d && <> : {premiere.d.charAt(0).toLowerCase() + premiere.d.slice(1)}</>}</p>
              <button className="btn sm" onClick={premiere.f}>{premiere.b}</button>
            </div>
          </div>
          {autres.length > 0 && (<>
            {toutVoir && <ul className="es-liste-act">
              {autres.map((a) => (
                <li key={a.t}><span><b>{a.t}</b>{a.d && <small>{a.d}</small>}</span><button className="btn doux sm" onClick={a.f}>{a.b}</button></li>))}
            </ul>}
            <button type="button" className="lien" aria-expanded={toutVoir} onClick={() => setToutVoir(!toutVoir)}>{toutVoir ? 'Réduire' : autres.length === 1 ? 'Voir l’autre chose à faire' : `Voir les ${autres.length} autres choses à faire`}</button>
          </>)}
        </section>)}

      {/* Refonte (D) : les nouveaux membres (coucou, message) */}
      <Arrivees prenom={p.prenom} />

      <UneEspace liste={actus} ouvrirEvenement={(e) => ouvrirActivite(e.slug)} ouvrirOffre={() => aller('demandes')} ouvrirAnnonce={() => aller('actualites')} />

      {/* Refonte (D) : les bonnes nouvelles des familles, « Je serai présent », « Ajouter à mon agenda » */}
      <BonnesNouvelles moi={p.id} />

      <PourMoi aller={aller} absente={() => setPourMoiActif(false)} />

      <section className="es-agenda" aria-labelledby="t-prochain">
        <div className="section-tete"><h2 id="t-prochain">Agenda</h2><button type="button" className="lien" onClick={() => aller('agenda')}>Tout l’agenda</button></div>
        {prochains === undefined ? <div className="squel" style={{ height: 80 }} aria-hidden="true" /> : prochains.length ? (
          <ul className="agenda-l">
            {prochains.map((e) => {
              const ins = inscrit.has(e.id);
              return (
                <li key={e.id} className={ins ? 'inscrit' : undefined}>
                  <button type="button" onClick={() => (e.slug ? ouvrirActivite(e.slug) : aller('agenda'))}>
                    <span className="date" aria-hidden="true"><b>{fmtDate(e.debut, { day: 'numeric' })}</b>{fmtDate(e.debut, { month: 'short' })}</span>
                    <span>{e.demo && <span className="etq-demo">Démo</span>}<b className="t">{e.titre}</b><small>{fmtDate(e.debut, { weekday: 'long', day: 'numeric', month: 'long' })}, {fmtHeure(e.debut)}{e.lieu ? `, ${e.lieu}` : ''}</small>
                      {ins && <small className="ok">{e.demo ? 'Inscription d’essai confirmée' : 'Inscription confirmée'}</small>}</span>
                    <Picto n="chevron" className="chev" />
                  </button>
                </li>);
            })}
          </ul>
        ) : <p className="muted" style={{ margin: 0 }}>Rien de prévu pour l’instant. Les rendez-vous de la maison s’afficheront ici.</p>}
      </section>

      <MotDuJour connecte />
      <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => aller('joola')}>Apprendre le joola</button>

      <Notifications />

      <section aria-labelledby="t-repertoire">
        <p className="es-lab" id="t-repertoire">Retrouver la famille</p>
        <button type="button" className="es-prochain-l" onClick={() => aller('repertoire')}>
          <span className="es-prochain-d" aria-hidden="true"><Picto n="repertoire" /></span>
          <span><b>Le répertoire</b><small>Un membre de la famille, son fromager, lui écrire</small></span>
          <Picto n="chevron" className="chev" />
        </button>
      </section>

      <section aria-labelledby="t-organigramme">
        <p className="es-lab" id="t-organigramme">Qui fait vivre la maison</p>
        <button type="button" className="es-prochain-l" onClick={() => aller('organigramme')}>
          <span className="es-prochain-d" aria-hidden="true"><Picto n="organigramme" /></span>
          <span><b>L’organigramme</b><small>Le bureau, les pôles, les bénévoles : leurs visages et ce qu’ils font</small></span>
          <Picto n="chevron" className="chev" />
        </button>
      </section>

      <PourVous aller={aller} ouvrirActivite={ouvrirActivite} />

      <PageActualite publicSeul={false} liste={actus} limite={4} filtres={false} sansUne titre="Les nouvelles de la maison"
        toutVoir={{ onClick: () => aller('actualites'), libelle: 'Toutes les actualités' }}
        ouvrirEvenement={(e) => ouvrirActivite(e.slug)} ouvrirOffre={() => aller('demandes')} />

      <section aria-labelledby="t-services">
        <p className="es-lab" id="t-services">La maison peut vous aider pour…</p>
        {!valide && <BandeauCarte aller={aller} />}
        <div className="es-defile es-services-c">
          {SERVICES.filter((s) => s.id !== 'rappel').map((s) => (
            <button key={s.id} type="button" className={`tuile es-service${valide ? '' : ' verrou'}`} aria-haspopup={valide ? undefined : 'dialog'}
              onClick={() => (valide ? aller('demandes', { service: s.id }) : setDecouvrir(s))}>
              <Picto n={pictoService(s.id)} /><b>{s.nom}</b><span>{s.description}</span>
              {!valide && <span className="pastille att es-requise">Carte requise</span>}</button>))}
        </div>
        {decouvrir && <FeuilleService s={decouvrir} aller={aller} fermer={() => setDecouvrir(null)} />}
      </section>

      {/* Raccords L2 / L2b (intégration) : décès en un écran, être rappelé, page Juridique et avocate */}
      <section className="es-pile" aria-labelledby="t-joindre">
        <p className="es-lab" id="t-joindre">Joindre la maison</p>
        <BoutonDeces ouvrir={() => aller('demandes', { deces: true })} />
        <div className="em-actions">
          <button type="button" className="btn o" onClick={() => aller('demandes', { rappel: true })}>Être rappelé par la maison</button>
          <button type="button" className="btn o" onClick={() => aller('demandes', { juridique: true })}>Juridique et avocate</button>
        </div>
      </section>

      <Installer evt={installEvt} />

      <Urgence />
    </div>
  );
}
