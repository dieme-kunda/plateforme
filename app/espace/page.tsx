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
import { type Acces, type Aller, BAS, groupeDe, GROUPES, initialesDe, lib, type Lignee, Picto, type R, RUB, texteLignee, URGENCE, URGENCE_TEL } from '@/components/espace/base';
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
import { Organigramme } from '@/components/organigramme/Organigramme';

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
      if (h === 'organigramme') return reste.join('/') ? { personne: reste.join('/') } : {}; // L12 : fiche d'une personne, « moi »
      return h === 'demandes' && reste.join('/') ? { voir: reste.join('/') } : {};
    };
    const depart = lireHash();
    if (depart?.voir || depart?.canal || depart?.personne) setExtra(depart);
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
            {k === 'carte' ? <i><Picto n="carte" /></i> : <Picto n={k === 'moi' ? 'moi' : k} />}<span>{GROUPES.find((g) => g.k === k)?.court ?? lib(k).l}</span></button>)}
        </nav>)}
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
      <EnTete prenom={p.prenom} gouvernement={backOffice} ici="espace" onMenu={ouvrirMenu} notifications
        messages={{ nonLus, ouvrir: () => aller('messages'), actif: groupe.k === 'messages' }} />
      <main className="w app-corps">
        <div className="es">
          <nav className="es-cote" aria-label="Mon espace">
            {GROUPES.map((g) => (
              <button key={g.k} aria-current={groupe.k === g.k ? 'page' : undefined} onClick={() => aller(g.k)}>
                <Picto n={g.k} />{g.l}{g.k === 'messages' && nonLus > 0 && <span className="es-pastille-cote"><span aria-hidden="true">{nonLus > 99 ? '99+' : nonLus}</span><span className="sr">, {nonLus} non lu{nonLus > 1 ? 's' : ''}</span></span>}</button>))}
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
            {onglet === 'accueil' && <Accueil p={p} aller={aller} installEvt={installEvt} ouvrirActivite={ouvrirActivite} />}
            {onglet === 'actualites' && <Actualites aller={aller} acces={acces} gouv={gouv} ouvrirActivite={ouvrirActivite} />}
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
            {onglet === 'organigramme' && <Organigramme aller={aller} personne={extra.personne} />}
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
          <button key={k} aria-current={groupe.k === k ? 'page' : undefined} onClick={() => aller(k)}
            aria-label={k === 'messages' && nonLus > 0 ? `Messages, ${nonLus} non lu${nonLus > 1 ? 's' : ''}` : undefined}>
            <span className="es-bas-ico"><Picto n={k} />{k === 'messages' && nonLus > 0 && <span className="es-bas-pastille" aria-hidden="true">{nonLus > 99 ? '99+' : nonLus}</span>}</span>
            {GROUPES.find((g) => g.k === k)?.court ?? lib(k).l}</button>))}
      </nav>

      {menu && <Feuille onglet={groupe.k} aller={aller} fermer={fermerMenu} gouv={gouv} backOffice={backOffice} sortir={sortir} />}
    </>
  );
}
