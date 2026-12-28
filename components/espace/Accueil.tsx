'use client';
/** Accueil de l'espace : l'onglet « Aujourd'hui » (components/accueil/Aujourdhui, refonte du 28/12 validée par le président), et les blocs
 * Notifications et Installer repris par Moi et Aide (sur l'accueil, ils sont devenus une ligne « Aussi pour vous »). */
import { activerNotifications, etatNotifications, type EtatNotif } from '@/lib/push';
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { type Aller, Picto, type R } from './base';
import Aujourdhui from '@/components/accueil/Aujourdhui';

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
export function Accueil({ p, aller, installEvt, ouvrirActivite, arrivees }: { p: R; aller: Aller; installEvt: any; ouvrirActivite: (slug: string) => void; arrivees?: boolean }) {
  return <Aujourdhui p={p} aller={aller} installEvt={installEvt} ouvrirActivite={ouvrirActivite} arrivees={arrivees} />;
}
