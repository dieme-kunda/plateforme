'use client';
import MonProjet from '@/components/avenir/MonProjet';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { desactiverNotifications } from '@/lib/push';
import { createClient } from '@/lib/supabase/client';
import EnTete from '@/components/EnTete';
import MesRessources from '@/components/ressources/MesRessources';
import Accompagner from '@/components/accompagnement/Accompagner';
import ApprendreJoola from '@/components/joola/Apprendre';
import SuiviProches from '@/components/suivi/SuiviProches';
import { estMineurDate } from '@/components/famille/commun';
import { carteDepuisProfil, ecrireCarte, effacerCarte, enregistrerSW, type BilletCache } from '@/app/carte/cache';
import { SERVICES, carteValable } from '@/lib/donnees';
import '../espace.css';
import '@/components/accueil/accueil.css';
import { type Acces, type Aller, BAS, groupeDe, GROUPES, lib, type Lignee, Picto, type R, RUB, SEGMENTS_ACCUEIL, texteLignee, URGENCE, URGENCE_TEL } from '@/components/espace/base';
import { Feuille } from '@/components/espace/commun';
import { Accueil } from '@/components/espace/Accueil';
import { Moi } from '@/components/espace/Moi';
import { Demandes } from '@/components/espace/Demandes';
import { Messages } from '@/components/espace/Messages';
import { MaCarte, MesPaiements } from '@/components/espace/Paiements';
import { Fiche, OngletFamille, OngletOncles, OngletRepertoire } from '@/components/espace/Famille';
import { Accompagne, EspaceBenevole } from '@/components/espace/Benevole';
import { Aide } from '@/components/espace/Aide';
import { Agenda } from '@/components/espace/Agenda';
import { Actualites } from '@/components/espace/Actualites';
import { SqueletteEspace, useMessagesNonLus } from '@/components/espace/coquille';
import { usePresenceMoi } from '@/components/espace/messagerie';
import { Organigramme } from '@/components/organigramme/Organigramme';
import EspaceDeuil from '@/components/deuil/EspaceDeuil';
import Coutumes from '@/components/deuil/Coutumes';
// notifications_activation (28/12) : l'étape « écran d'accueil + notifications + essai », proposée tant que ce téléphone ne sonne pas
import EtapeTelephone from '@/components/espace/EtapeTelephone';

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
  const naviguee = useRef(false);          // un geste de la personne (et non le premier affichage) : le focus suit
  const ouvreurMenu = useRef<HTMLElement | null>(null);
  const nonLus = useMessagesNonLus(!!p);
  usePresenceMoi(p?.id);   // L14 : « En ligne », « Vu à… » et accusés « reçu »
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
      // « X a rejoint la maison » (lien de la notification groupée) : la liste des arrivées, ouverte depuis Aujourd'hui
      if (h === 'arrivees') { setOnglet('accueil'); return { arrivees: true }; }
      if (!RUB.some((r) => r.k === h)) return null;
      setOnglet(h);
      if (h === 'messages' && reste.join('/')) return { canal: reste.join('/') }; // « Écrire » depuis le back-office
      if (h === 'organigramme') return reste.join('/') ? { personne: reste.join('/') } : {}; // L12 : fiche d'une personne, « moi »
      if (h === 'deuil') return reste.join('/') ? { deuil: reste.join('/') } : {}; // L5 : un avis de deuil (lien de la notification)
      return h === 'demandes' && reste.join('/') ? { voir: reste.join('/') } : {};
    };
    const depart = lireHash();
    if (depart?.voir || depart?.canal || depart?.personne || depart?.deuil || depart?.arrivees) setExtra(depart);
    // Changement d'ancre ensuite (lien #demandes, bouton retour, notification) : rubrique remontée à neuf, sans reliquat d'un autre service
    const surHash = () => { const x = lireHash(); if (x) { naviguee.current = true; setExtra(x); setNav((n) => n + 1); } };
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
    setExtra(x); setNav((n) => n + 1); setMenu(false); naviguee.current = true;
    // Une activité s'ouvre dans l'Agenda de l'espace (on reste dans l'appli) : AgendaActivites lit ?activite=
    if (k === 'agenda' && x.activite) history.pushState(null, '', `/espace?activite=${encodeURIComponent(x.activite)}#agenda`);
    else if (k === 'organigramme' && x.personne) history.pushState(null, '', `#organigramme/${encodeURIComponent(x.personne)}`);
    else if (location.hash !== `#${k}`) history.pushState(null, '', `${location.search.includes('activite=') ? '/espace' : ''}#${k}`);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);
  const ouvrirActivite = useCallback((slug: string) => aller('agenda', { activite: slug }), [aller]);

  // Titre de l'onglet et focus sur le titre de la rubrique après chaque geste (lecteurs d'écran, historique du navigateur)
  useEffect(() => {
    const l = RUB.find((r) => r.k === onglet)?.l;
    const n = onglet === 'messages' && nonLus ? `(${nonLus}) ` : '';
    document.title = l ? `${n}${l} — Diémé Kunda` : 'Mon espace — Diémé Kunda';
  }, [onglet, nonLus]);
  useEffect(() => {
    if (!naviguee.current) return;
    const t = window.setTimeout(() => {
      const h = document.querySelector<HTMLElement>('.es-vue h1, .es-vue h2');
      if (!h) return;
      if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [onglet, nav]);
  const ouvrirMenu = () => { ouvreurMenu.current = document.activeElement as HTMLElement | null; setMenu(true); };
  const fermerMenu = useCallback(() => { setMenu(false); window.setTimeout(() => ouvreurMenu.current?.focus?.(), 0); }, []);

  const sortir = async () => { effacerCarte(); await desactiverNotifications(sb); await sb.auth.signOut(); router.replace('/'); };

  if (!p) return (
    <>
      <EnTete />
      <main className="w app-corps" aria-busy={!horsLigne && !bloque}>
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
        ) : <SqueletteEspace />}
      </main>
      {!horsLigne && !bloque && (
        <nav className="es-bas" aria-hidden="true">
          {BAS.map((k) => <button key={k} type="button" tabIndex={-1} disabled className={k === 'carte' ? 'es-bas-carte' : undefined}>
            <span className="porte"><Picto n={k} /></span>{k === 'carte' ? 'Ma carte' : GROUPES.find((g) => g.k === k)?.court ?? lib(k).l}</button>)}
        </nav>)}
    </>
  );

  const valide = carteValable(p);
  const gouv = p.role === 'gouvernement' || p.role === 'admin';
  const aDesPoles = !!acces?.poles?.length;
  // activites (P38-3, P39-4) : l'intervenant a aussi l'espace bénévole (ses séances, les sorties à accompagner)
  const benevole = !!(acces?.benevole ?? p.benevole) || !!(acces?.intervenant ?? p.intervenant) || aDesPoles;
  const backOffice = gouv || benevole;
  const rubs = RUB.filter((r) => (r.k !== 'benevole' || benevole) && (!['accompagner', 'projet'].includes(r.k) || !estMineurDate(p.date_naissance)));
  const visibles = new Set(rubs.map((r) => r.k));
  const groupe = groupeDe(onglet);
  const sousVisibles = groupe.sous.filter((k) => visibles.has(k));

  return (
    <>
      <EnTete prenom={p.prenom} gouvernement={backOffice} ici="espace" onMenu={ouvrirMenu} notifications
        messages={{ nonLus, ouvrir: () => aller('messages'), actif: groupe.k === 'messages' }} />
      <main className="w app-corps">
        <div className="es">
          <nav className="es-cote" aria-label="Mon espace">
            {GROUPES.map((g) => (
              <button key={g.k} aria-current={groupe.k === g.k ? 'page' : undefined} onClick={() => aller(g.k)}>
                <Picto n={g.k} />{g.l}{g.k === 'messages' && nonLus > 0 && <span className="es-pastille-cote pastille-n"><span aria-hidden="true">{nonLus > 99 ? '99+' : nonLus}</span><span className="sr">, {nonLus} non lu{nonLus > 1 ? 's' : ''}</span></span>}</button>))}
            <a className="btn es-cote-carte" href="/carte"><Picto n="qr" />Présenter ma carte</a>
            <hr />
            <a className="es-urgence compact es-urg" href={URGENCE_TEL} style={{ textDecoration: 'none', color: 'inherit' }}>
              <span><b>Décès, hospitalisation</b>{URGENCE}</span></a>
            <hr />
            <a className="es-cote-lien" href="/"><Picto n="accueil" />Voir le site de la maison</a>
          </nav>

          <div key={`${onglet}:${nav}`} className={`es-vue${onglet === 'accueil' || onglet === 'actualites' ? ' ac-large' : ''}`} data-sens={sens}>
            {/* Les trois onglets du haut de l'accueil : Aujourd'hui · Nouvelles · Agenda (#actualites et #agenda restent valables) */}
            {groupe.k === 'accueil' && (
              <nav className="ac-segments" aria-label="Accueil">
                {SEGMENTS_ACCUEIL.map(([k, l]) => <button key={k} type="button" aria-current={onglet === k || (k === 'agenda' && onglet === 'accompagner') ? 'page' : undefined} onClick={() => aller(k)}>{l}</button>)}
              </nav>)}
            {groupe.k !== 'moi' && groupe.k !== 'accueil' && sousVisibles.length > 1 && (
              <nav className="es-sous" aria-label={groupe.l}>
                {sousVisibles.map((k) => <button key={k} type="button" aria-current={onglet === k ? 'page' : undefined} onClick={() => aller(k)}>{lib(k).l}</button>)}
              </nav>)}
            {groupe.k === 'moi' && onglet !== 'moi' && <button type="button" className="es-retour" onClick={() => aller('moi')}><Picto n="retour" />Moi</button>}
            {onglet === 'joola' && <ApprendreJoola membre={p.id} />}
            {onglet === 'moi' && <Moi p={p} lignee={lignee} aller={aller} benevole={benevole} installEvt={installEvt} sortir={sortir} recharger={async () => { await charger(); }} />}
            {onglet === 'accueil' && <Accueil p={p} aller={aller} installEvt={installEvt} ouvrirActivite={ouvrirActivite} arrivees={!!extra.arrivees} />}
            {onglet === 'actualites' && <Actualites aller={aller} acces={acces} gouv={gouv} ouvrirActivite={ouvrirActivite} filtre={extra.filtre} />}
            {onglet === 'famille' && <OngletFamille p={p} ouvrir={extra.ouvrir} aller={aller} />}
            {onglet === 'oncles' && <OngletOncles valide={valide} aller={aller} />}
            {onglet === 'carte' && <MaCarte p={p} aller={aller} lignee={texteLignee(lignee)} />}
            {onglet === 'paiements' && <MesPaiements p={p} aller={aller} />}
            {onglet === 'agenda' && <Agenda p={p} aller={aller} />}
            {onglet === 'demandes' && <Demandes p={p} valide={valide} aller={aller} extra={extra} />}
            {onglet === 'suivi' && <SuiviProches aller={aller} />}
            {onglet === 'ressources' && <MesRessources />}
            {/* (bureau_releve, P10-3) un mineur qui ouvre ces rubriques par un lien direct lit une explication, pas un formulaire refusé à la fin */}
            {onglet === 'projet' && (estMineurDate(p.date_naissance) ? <PourLesMajeurs titre="Le Fonds d’avenir" texte="Le Fonds d’avenir se demande par un adulte. Si tu as un projet (études, permis, matériel), parles-en à ton père ou à ta mère : ils peuvent déposer le dossier pour toi depuis leur espace." aller={aller} /> : <MonProjet />)}
            {onglet === 'accompagner' && (estMineurDate(p.date_naissance) ? <PourLesMajeurs titre="Accompagner les sorties" texte="Les accompagnants des sorties sont des adultes (ils conduisent, ils répondent des enfants). Tu peux t’inscrire aux sorties comme participant, et aider à les préparer avec ton responsable de pôle." aller={aller} /> : <Accompagner />)}
            {onglet === 'messages' && <Messages p={p} valide={valide} aller={aller} canalInitial={extra.canal} />}
            {onglet === 'organigramme' && <Organigramme aller={aller} personne={extra.personne} />}
            {onglet === 'repertoire' && <OngletRepertoire valide={valide} aller={aller} personne={extra.personne} />}
            {onglet === 'fiche' && <Fiche p={p} lignee={lignee} recharger={async () => { await charger(); }} completer={!!extra.completer} partage={!!extra.partage} />}
            {onglet === 'benevole' && (benevole ? <EspaceBenevole p={p} acces={acces} recharger={async () => { await charger(); }} /> : <p className="muted">Cette rubrique est réservée aux bénévoles, aux intervenants et aux membres des pôles.</p>)}
            {onglet === 'accompagne' && <Accompagne aller={aller} valide={valide} />}
            {onglet === 'aide' && <Aide aller={aller} installEvt={installEvt} />}
            {onglet === 'deuil' && <EspaceDeuil id={extra.deuil} aller={aller} />}
            {onglet === 'coutumes' && <Coutumes />}
          </div>
        </div>
      </main>

      <nav className="es-bas" aria-label="Navigation principale">
        {BAS.map((k) => (
          <button key={k} type="button" className={k === 'carte' ? 'es-bas-carte' : undefined} aria-current={groupe.k === k ? 'page' : undefined} onClick={() => aller(k)}>
            <span className="porte"><Picto n={k} /></span>{k === 'carte' ? 'Ma carte' : GROUPES.find((g) => g.k === k)?.court ?? lib(k).l}</button>))}
      </nav>

      {menu && <Feuille onglet={groupe.k} aller={aller} fermer={fermerMenu} gouv={gouv} backOffice={backOffice} sortir={sortir} />}
      <EtapeTelephone installEvt={installEvt} aller={aller} />
    </>
  );
}

/** Rubrique réservée aux majeurs, ouverte par un lien direct par un mineur : une explication et la suite possible. */
function PourLesMajeurs({ titre, texte, aller }: { titre: string; texte: string; aller: (k: string) => void }) {
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>{titre}</h2></div>
      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Réservé aux membres majeurs</span>
        <p style={{ margin: 0 }}>{texte}</p>
        <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => aller('agenda')}>Voir les activités</button>
      </div>
    </div>
  );
}
