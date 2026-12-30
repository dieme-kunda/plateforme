'use client';
/**
 * Étape « Ce téléphone sonne » (notifications_activation, décision du président du 28/12, 18 h 09).
 * Juste après l'inscription (première ouverture de l'espace), puis à chaque ouverture tant que ce n'est pas fait
 * (une fois par jour au plus) :
 *   1. Ajouter Diémé Kunda à l'écran d'accueil, avec les gestes de l'appareil détecté ;
 *   2. Activer les notifications (sur un toucher : activerNotifications) ;
 *   3. M'envoyer une notification de test.
 * « Plus tard » ferme tout de suite : jamais de blocage de l'accès. Rien ne s'affiche si les notifications sont actives
 * sur cet appareil. Sur ordinateur, c'est facultatif : proposé une fois par mois au plus.
 * Seule chose gardée sur l'appareil : la date du dernier « Plus tard » (localStorage). Rien de plus en base.
 * Décision du président (30/12, « l'espacer ») : la feuille ne s'ouvre qu'une fois l'accueil chargé (jamais avant le contenu) ;
 * après deux « Plus tard » de suite, pause de 7 jours ; la ligne « Être prévenu sur ce téléphone » reste dans « Aussi pour vous ».
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { activerNotifications, detecterAppareil, envoyerNotificationTest, etatNotifications, resynchroniserAbonnement, type Appareil, type EtatNotif } from '@/lib/push';
import { Picto } from './base';
import './etape-telephone.css';

const CLE = 'dk-etape-tel-plus-tard';
const CLE_N = 'dk-etape-tel-plus-tard-n';   // nombre de « Plus tard » de suite (remis à zéro quand c'est fait)
/** Signal posé par l'accueil quand son contenu est chargé (Aujourdhui : window.__dkAccueilPret + cet évènement) : la feuille n'apparaît qu'après. */
const EVT_ACCUEIL_PRET = 'dk:accueil-pret';
const jour = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const joursDepuis = (iso: string) => Math.floor((new Date(`${jour()}T00:00:00`).getTime() - new Date(`${iso}T00:00:00`).getTime()) / 86400e3);

export type EtapeTel = 'installer' | 'safari' | 'activer' | 'refusees' | 'ancien' | 'navigateur' | 'essai';

/** Quelle étape montrer, ou rien. */
export function premiereEtape(a: Appareil, etat: EtatNotif): EtapeTel | null {
  if (etat === 'actives') return null;
  if (a.genre === 'iphone') {
    if (!a.installe) return a.iosAncien ? 'ancien' : a.safari ? 'installer' : 'safari';
    if (!a.pushIci || etat === 'indisponible') return 'ancien';
  } else if (a.genre === 'ordinateur') {
    if (!a.pushIci || etat === 'indisponible') return null;
  } else {
    if (!a.pushIci || etat === 'indisponible') return 'navigateur';
    if (!a.installe && etat !== 'refusees') return 'installer';
  }
  return etat === 'refusees' ? 'refusees' : 'activer';
}

/** Pause demandée par la personne : un jour (téléphone), une semaine (refusées, téléphone trop ancien), un mois (ordinateur). */
function enPause(a: Appareil, e: EtapeTel): boolean {
  let d: string | null = null; try { d = localStorage.getItem(CLE); } catch { /* rien */ }
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const n = joursDepuis(d);
  let fois = 0; try { fois = Number(localStorage.getItem(CLE_N) || 0) || 0; } catch { /* rien */ }
  if (a.genre === 'ordinateur') return n < 30;
  if (e === 'refusees' || e === 'ancien' || fois >= 2) return n < 7;
  return n < 1;
}

function Geste({ n, children }: { n: number; children: React.ReactNode }) {
  return <li><span className="et-n" aria-hidden="true">{n}</span><span>{children}</span></li>;
}

export default function EtapeTelephone({ installEvt, aller }: { installEvt: any; aller: (k: string) => void }) {
  const sb = useMemo(() => createClient(), []);
  const [a, setA] = useState<Appareil | null>(null);
  const [etape, setEtape] = useState<EtapeTel | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [test, setTest] = useState('');
  const [copie, setCopie] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let fini = false; let t = 0;
    const lancer = () => {
      window.clearTimeout(t);
      t = window.setTimeout(async () => {
        const ap = detecterAppareil();
        const etat = await etatNotifications();
        if (fini) return;
        if (etat === 'actives') { resynchroniserAbonnement(sb); return; }
        const e = premiereEtape(ap, etat);
        if (!e || enPause(ap, e)) return;
        setA(ap); setEtape(e);
      }, 900);  // l'accueil est affiché : on le laisse se lire un instant
    };
    // Jamais avant le contenu : on attend que l'accueil soit chargé (sur réseau lent, la feuille ne couvre plus le squelette).
    if ((window as any).__dkAccueilPret) lancer(); else window.addEventListener(EVT_ACCUEIL_PRET, lancer, { once: true });
    // Arrivée par un lien profond (notification vers #demandes, #messages…) : l'accueil n'est pas monté ; on attend que la page
    // soit chargée, puis un instant pour lire l'écran, avant de proposer la feuille (vérification 30/12, M7).
    let secours = 0;
    const surAccueil = () => { const h = location.hash.replace(/^#/, '').split(/[/?]/)[0]; return h === '' || h === 'accueil'; };
    const plusTardSiAilleurs = () => { secours = window.setTimeout(() => { if (!fini && !surAccueil() && !(window as any).__dkAccueilPret) lancer(); }, 4000); };
    if (document.readyState === 'complete') plusTardSiAilleurs(); else window.addEventListener('load', plusTardSiAilleurs, { once: true });
    return () => { fini = true; clearTimeout(t); clearTimeout(secours); window.removeEventListener(EVT_ACCUEIL_PRET, lancer); window.removeEventListener('load', plusTardSiAilleurs); };
  }, [sb]);

  const plusTard = useCallback(() => {
    try { localStorage.setItem(CLE, jour()); localStorage.setItem(CLE_N, String((Number(localStorage.getItem(CLE_N) || 0) || 0) + 1)); } catch { /* rien */ }
    setEtape(null);
  }, []);
  const termine = useCallback(() => { try { localStorage.removeItem(CLE); localStorage.removeItem(CLE_N); } catch { /* rien */ } setEtape(null); }, []);

  // Feuille accessible : le focus va sur le titre, Échap = « Plus tard », le fond ne défile pas
  const ouverte = !!etape;
  useEffect(() => {
    if (!ouverte) return;
    const avantFocus = document.activeElement as HTMLElement | null;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') plusTard(); };
    addEventListener('keydown', esc);
    const avant = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = avant; avantFocus?.focus?.({ preventScroll: true }); };
  }, [ouverte, plusTard]);
  useEffect(() => { if (etape) { ref.current?.querySelector<HTMLElement>('h2')?.focus(); setErr(''); } }, [etape]);

  if (!etape || !a) return null;

  const activer = async () => {
    setEnvoi(true); setErr('');
    try { await activerNotifications(sb); setEtape('essai'); }
    catch (e: any) {
      const etat = await etatNotifications();
      if (etat === 'refusees') setEtape('refusees'); else setErr(e?.message || 'L’activation n’a pas marché. Réessayez dans un instant.');
    }
    setEnvoi(false);
  };
  const installer = async () => {
    try { installEvt.prompt(); const r = await installEvt.userChoice; if (r?.outcome === 'accepted') setEtape('activer'); } catch { /* rien */ }
  };
  const essayer = async () => {
    setEnvoi(true); setErr(''); setTest('');
    try {
      const r = await envoyerNotificationTest(sb);
      setTest(!r.appareils ? 'La notification est dans la cloche, mais ce téléphone n’est pas encore enregistré. Réessayez dans un instant.'
        : r.direct ? 'C’est parti : elle arrive dans quelques secondes, en haut de l’écran.' : 'C’est parti : elle arrive dans les 2 minutes.');
    } catch (e: any) { setErr(e?.message || 'L’essai n’a pas pu partir. Réessayez dans un instant.'); }
    setEnvoi(false);
  };
  const versSonnerie = () => { termine(); aller('moi'); window.setTimeout(() => { location.hash = 'moi/sonnerie'; }, 0); };
  const copier = async () => { try { await navigator.clipboard.writeText(`${location.origin}/espace`); setCopie(true); } catch { /* rien */ } };

  const ordinateur = a.genre === 'ordinateur';
  const rang = etape === 'essai' ? 3 : etape === 'activer' || etape === 'refusees' ? 2 : 1;
  const fil = !ordinateur && etape !== 'ancien' && etape !== 'navigateur' && (
    <ol className="et-fil" aria-label={`Étape ${rang} sur 3`}>
      {['Écran d’accueil', 'Notifications', 'Essai'].map((l, i) => (
        <li key={l} aria-current={rang === i + 1 ? 'step' : undefined} className={rang > i + 1 ? 'fait' : undefined}>
          <span aria-hidden="true">{rang > i + 1 ? '✓' : i + 1}</span>{l}</li>))}
    </ol>);

  let corps: React.ReactNode;
  if (etape === 'installer' && a.genre === 'iphone') corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>Ajoutez Diémé Kunda à l’écran d’accueil</h2>
      <p>Sur iPhone, c’est la seule façon de faire sonner le téléphone. Trois touchers :</p>
      <ol className="et-gestes">
        <Geste n={1}>Touchez le bouton <b>Partager</b> <Picto n="partager" /> en bas de l’écran. Sur les iPhone récents, il est dans le menu <b>« ··· »</b>.</Geste>
        <Geste n={2}>Faites défiler et touchez <b>« Sur l’écran d’accueil »</b>.</Geste>
        <Geste n={3}>Touchez <b>« Ajouter »</b> en haut à droite.</Geste>
      </ol>
      <p className="et-ensuite">Ensuite, fermez Safari et <b>ouvrez Diémé Kunda depuis sa nouvelle icône</b>. On vous proposera d’activer les notifications.</p>
      <div className="et-actions"><button type="button" className="btn" onClick={plusTard}>C’est fait, je l’ouvre depuis l’icône</button></div>
    </>);
  else if (etape === 'installer') corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>Ajoutez Diémé Kunda à l’écran d’accueil</h2>
      <p>Votre espace s’ouvre en un geste, comme une application. Votre carte marche même sans réseau.</p>
      {installEvt ? (
        <div className="et-actions"><button type="button" className="btn" onClick={installer}>Installer l’application</button></div>
      ) : (
        <ol className="et-gestes">
          {/samsungbrowser/i.test(navigator.userAgent) ? <>
            <Geste n={1}>Touchez le menu <b>≡</b> en bas à droite.</Geste>
            <Geste n={2}>Touchez <b>« Ajouter la page à »</b>, puis <b>« Écran d’accueil »</b>.</Geste>
          </> : <>
            <Geste n={1}>Touchez le menu <b>⋮</b> (trois points) en haut à droite.</Geste>
            <Geste n={2}>Touchez <b>« Installer l’application »</b> (ou « Ajouter à l’écran d’accueil »), puis <b>« Installer »</b>.</Geste>
          </>}
        </ol>)}
      <div className="et-actions"><button type="button" className={installEvt ? 'btn o' : 'btn'} onClick={() => setEtape('activer')}>{installEvt ? 'Passer à l’étape suivante' : 'C’est fait, étape suivante'}</button></div>
    </>);
  else if (etape === 'safari') corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>Ouvrez Diémé Kunda dans Safari</h2>
      <p>Sur iPhone, les notifications marchent avec Safari, une fois Diémé Kunda ajouté à l’écran d’accueil.</p>
      <ol className="et-gestes">
        <Geste n={1}>Copiez l’adresse de votre espace.</Geste>
        <Geste n={2}>Ouvrez <b>Safari</b> (la boussole bleue), collez l’adresse en haut et connectez-vous.</Geste>
        <Geste n={3}>Là, on vous montrera comment ajouter l’icône.</Geste>
      </ol>
      <div className="et-actions"><button type="button" className="btn" onClick={copier}>{copie ? 'Adresse copiée' : 'Copier l’adresse'}</button></div>
      {copie && <p className="et-ok" role="status">C’est copié. Ouvrez Safari et collez.</p>}
    </>);
  else if (etape === 'ancien') corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>Ce téléphone ne peut pas encore sonner</h2>
      <p>Les notifications demandent un iPhone à jour (iOS 16.4 ou plus récent). Ouvrez <b>Réglages</b>, <b>Général</b>, <b>Mise à jour logicielle</b>.</p>
      <p>En attendant, tout arrive dans la cloche, en haut de votre espace.</p>
      <div className="et-actions"><button type="button" className="btn" onClick={plusTard}>J’ai compris</button></div>
    </>);
  else if (etape === 'navigateur') corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>Ouvrez Diémé Kunda dans Chrome</h2>
      <p>Ce navigateur ne sait pas envoyer de notifications. Ouvrez <b>diemekunda.com</b> dans <b>Chrome</b>, connectez-vous : on vous guidera.</p>
      <div className="et-actions"><button type="button" className="btn" onClick={copier}>{copie ? 'Adresse copiée' : 'Copier l’adresse'}</button></div>
    </>);
  else if (etape === 'activer') corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>{ordinateur ? 'Être prévenu sur cet ordinateur ?' : 'Activez les notifications'}</h2>
      <p>{ordinateur ? 'C’est facultatif. Le plus utile, c’est votre téléphone.' : 'Une réponse de la maison, un deuil, une activité qui change : votre téléphone sonne.'}</p>
      <p>Tout est activé au départ. Ensuite, vous coupez ce que vous voulez dans <b>Moi</b>, <b>Notifications et e-mails</b>.</p>
      {!ordinateur && <p className="et-ensuite">Le téléphone va vous poser la question : touchez <b>« Autoriser »</b>.</p>}
      <div className="et-actions"><button type="button" className="btn" disabled={envoi} onClick={activer}>{envoi ? 'Activation…' : 'Activer les notifications'}</button></div>
    </>);
  else if (etape === 'refusees') corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>Les notifications sont bloquées</h2>
      <p>Ce téléphone a répondu « non » une fois. Pour les autoriser :</p>
      {a.genre === 'iphone' ? (
        <ol className="et-gestes">
          <Geste n={1}>Ouvrez <b>Réglages</b>, puis <b>Notifications</b>.</Geste>
          <Geste n={2}>Touchez <b>Diémé Kunda</b> et activez <b>« Autoriser les notifications »</b>.</Geste>
        </ol>
      ) : ordinateur ? (
        <ol className="et-gestes">
          <Geste n={1}>Cliquez sur le petit cadenas à gauche de l’adresse du site.</Geste>
          <Geste n={2}>À « Notifications », choisissez <b>« Autoriser »</b>, puis rechargez la page.</Geste>
        </ol>
      ) : (
        <ol className="et-gestes">
          <Geste n={1}>Appuyez longtemps sur l’icône <b>Diémé Kunda</b>, puis touchez <b>ⓘ</b> (infos sur l’appli).</Geste>
          <Geste n={2}>Touchez <b>Notifications</b> et activez-les.</Geste>
          <Geste n={3}>Pas d’icône ? Dans Chrome : le cadenas à gauche de l’adresse, <b>Autorisations</b>, <b>Notifications</b>.</Geste>
        </ol>)}
      <div className="et-actions"><button type="button" className="btn" disabled={envoi} onClick={activer}>{envoi ? 'Vérification…' : 'C’est fait, réessayer'}</button></div>
    </>);
  else corps = (
    <>
      <h2 id="et-titre" tabIndex={-1}>C’est activé. On essaie ?</h2>
      <p>Touchez le bouton : une notification « Test Diémé Kunda : est-ce que ça sonne ? » arrive tout de suite.</p>
      <div className="et-actions"><button type="button" className="btn" disabled={envoi} onClick={essayer}>{envoi ? 'Envoi…' : 'M’envoyer une notification de test'}</button></div>
      {test && <p className="et-ok" role="status">{test}</p>}
      <p className="et-ensuite">Rien à l’écran ? Glissez du haut vers le bas : elle est peut-être là.<br />Pas de son ?{' '}
        <button type="button" className="lien" onClick={versSonnerie}>Sonnerie, vibreur ou silencieux</button></p>
      <div className="et-actions"><button type="button" className="btn o" onClick={termine}>Terminé</button></div>
    </>);

  return createPortal(
    <>
      <div className="es-voile" onClick={etape === 'essai' ? termine : plusTard} />
      <div className="es-feuille et" role="dialog" aria-modal="true" aria-labelledby="et-titre" ref={ref}>
        <div className="poignee" />
        <div className="es-feuille-tete et-tete">
          <span className="et-picto" aria-hidden="true"><Picto n="cloche" /></span>
          <button type="button" className="es-fermer" onClick={etape === 'essai' ? termine : plusTard} aria-label={etape === 'essai' ? 'Fermer' : 'Plus tard'}>×</button>
        </div>
        {fil}
        {corps}
        {err && <p className="erreur" role="alert">{err}</p>}
        {etape !== 'essai' && <button type="button" className="lien et-plus-tard" onClick={plusTard}>Plus tard</button>}
      </div>
    </>, document.body);
}
