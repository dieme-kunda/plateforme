'use client';
/**
 * Moi : profil, ce que les autres voient, réglages, engagement, aide, déconnexion.
 * V8 (L3) : propriétaire de tout l'écran Moi. Sous-écrans dans MoiEcrans.tsx, ouverts par l'adresse #moi/<écran>
 * (notifications, donnees, supprimer, securite, aidant) : le lien d'un e-mail ou de la cloche y mène directement,
 * le bouton Retour du téléphone ramène à Moi. Taille du texte gardée aussi sur le compte (profils.taille_texte, L10).
 */
import { useCallback, useEffect, useState } from 'react';
// coups_de_main : « Ce que je sais faire » (les talents de la famille)
import MesTalents from '@/components/talents/MesTalents';
import { TALENTS } from '@/lib/talents';
import { createClient } from '@/lib/supabase/client';
import { ChoixPhoto, PHOTOS_ACTIVES } from '@/components/famille/Photo';
import { AvatarV9 } from './ui';
import { estMineurDate, messageErreur, type Fiche as FicheFamille } from '@/components/famille/commun';
import { toast } from '@/components/Toast';
import { fmtDate, carteValable } from '@/lib/donnees';
import { etatCarte } from '@/lib/carte';
import { type Aller, initialesDe, type Lignee, Picto, type R, texteLignee, URGENCE, URGENCE_TEL } from './base';
import { Installer } from './Accueil';
import { CompleterFiche } from './Famille';
import { EcranActivites, EcranAidant, EcranDonnees, EcranNotifications, EcranSecurite, EcranSonnerie, EcranSupprimer, type EcranMoi, ECRANS_MOI } from './MoiEcrans';
import MesBesoins from '@/components/besoins/MesBesoins';
import { ReglagesMessagerie } from './ReglagesMessagerie';
import { EcranAider } from './JeVeuxAider';
import Racines from '@/components/famille/Racines';

/** Une ligne de réglage, comme dans les paramètres d'un téléphone. */
function Ligne({ n, t, d, f, href }: { n: string; t: string; d?: string; f?: () => void; href?: string }) {
  const corps = <><Picto n={n} /><span><b>{t}</b>{d && <small>{d}</small>}</span><Picto n="chevron" className="chev" /></>;
  return <li>{href ? <a href={href}>{corps}</a> : <button type="button" onClick={f}>{corps}</button>}</li>;
}
function Inter({ choix, basculer, champ, t, d, off }: { choix: R; basculer: (c: string) => void; champ: string; t: string; d?: string; off?: boolean }) {
  return (
    <li><label className="moi-inter">
      <span><b>{t}</b>{d && <small>{d}</small>}</span>
      <input type="checkbox" role="switch" checked={!!choix[champ]} disabled={off} onChange={() => basculer(champ)} />
    </label></li>);
}

/* ================================================================ Moi : mon profil et mes réglages (comme dans une appli de banque) */
export function Moi({ p, lignee, aller, benevole, installEvt, sortir, recharger }: { p: R; lignee: Lignee | null; aller: Aller; benevole: boolean; installEvt: any; sortir: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const valide = carteValable(p);
  // Sous-écran ouvert par l'adresse (#moi/notifications…) ; la coquille remonte Moi à chaque changement d'ancre
  const [ecran, setEcran] = useState<EcranMoi | null>(null);
  useEffect(() => {
    const e = decodeURIComponent(location.hash.slice(1)).split('/')[1] as EcranMoi | undefined;
    if (e && ECRANS_MOI.includes(e)) setEcran(e);
  }, []);
  const ouvrir = useCallback((e: EcranMoi | null) => {
    setEcran(e);
    const h = e ? `#moi/${e}` : '#moi';
    if (location.hash !== h) history.pushState(null, '', h);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);
  const [taille, setTaille] = useState<'normal' | 'grand'>('normal');
  useEffect(() => {
    // Le choix du compte s'applique sur un téléphone qui n'a encore rien choisi (aînés : il suit la personne)
    let local: string | null = null; try { local = localStorage.getItem('dk-texte'); } catch { /* rien */ }
    if (!local && (p.taille_texte === 'grand' || p.taille_texte === 'tres-grand')) {
      document.documentElement.dataset.texte = 'grand';
      try { localStorage.setItem('dk-texte', 'grand'); } catch { /* rien */ }
    }
    setTaille(document.documentElement.dataset.texte === 'grand' ? 'grand' : 'normal');
  }, [p.taille_texte]);
  const choisirTaille = (t: 'normal' | 'grand') => {
    setTaille(t);
    if (t === 'grand') document.documentElement.dataset.texte = 'grand'; else delete document.documentElement.dataset.texte;
    try { localStorage.setItem('dk-texte', t); } catch { /* rien */ }
    // Aussi sur le compte (colonne profils.taille_texte du lot L10) ; sans la colonne, le choix reste sur ce téléphone
    if ('taille_texte' in p && p.taille_texte !== t) sb.from('profils').update({ taille_texte: t }).eq('id', p.id).then(() => {}, () => {});
  };
  // Ce que les autres voient : des interrupteurs, enregistrés tout de suite
  const [choix, setChoix] = useState<R>({});
  // Décision du président (28/12, 2 h 23) : le répertoire est obligatoire pour tout adulte ; restent au choix le téléphone, l'e-mail et le côté mère
  useEffect(() => { setChoix({ telephone_visible: !!p.telephone_visible, email_visible: !!p.email_visible, afficher_cote_mere: p.afficher_cote_mere !== false,
    consentement_poles_le: !!p.consentement_poles_le, consentement_image: !!p.consentement_image }); }, [p]);
  const basculer = async (champ: string) => {
    const v = !choix[champ]; setChoix((c: R) => ({ ...c, [champ]: v }));
    const valeur = champ === 'consentement_poles_le' ? (v ? new Date().toISOString() : null) : v;
    const { error } = await sb.from('profils').update({ [champ]: valeur }).eq('id', p.id);
    if (error) { setChoix((c: R) => ({ ...c, [champ]: !v })); toast(messageErreur(error), { type: 'err' }); return; }
    toast('C’est enregistré.'); await recharger();
  };
  // Ma photo : portée par ma fiche de personne (celle du fromager)
  const [moiP, setMoiP] = useState<{ id: string; photo?: string | null } | null>(null);
  const [photoOuverte, setPhotoOuverte] = useState(false);
  const chargerMoi = useCallback(() => { sb.rpc('ma_fiche_famille').then(({ data }) => { const m = (data as FicheFamille | null)?.moi; if (m) setMoiP({ id: m.id, photo: m.photo }); }); }, [sb]);
  useEffect(() => { chargerMoi(); }, [chargerMoi]);
  const lig = texteLignee(lignee) ?? (lignee?.kunda || 'Diémé Kunda');
  if (ecran) return (
    <>
      <button type="button" className="es-retour" onClick={() => ouvrir(null)}><Picto n="retour" />Moi</button>
      {ecran === 'notifications' && <EcranNotifications p={p} recharger={recharger} />}
      {ecran === 'donnees' && <EcranDonnees p={p} aller={aller} ouvrir={ouvrir} />}
      {ecran === 'supprimer' && <EcranSupprimer p={p} />}
      {ecran === 'securite' && <EcranSecurite p={p} recharger={recharger} />}
      {ecran === 'aidant' && <EcranAidant moiPersonne={moiP?.id ?? null} />}
      {ecran === 'activites' && <EcranActivites />}
      {ecran === 'sonnerie' && <EcranSonnerie />}
      {ecran === 'aider' && <EcranAider p={p} aller={aller} />}
      {ecran === 'talents' && (<div className="es-pile"><h2>{TALENTS.moi}</h2><div className="panneau"><MesTalents /></div>
        <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => aller('talents')}>Voir {TALENTS.titre.toLowerCase()}</button></div>)}
    </>
  );
  return (
    <div className="es-pile moi">
      <section className="moi-tete" aria-label="Mon profil">
        <button type="button" className="moi-avatar-b" disabled={!PHOTOS_ACTIVES} onClick={() => setPhotoOuverte(!photoOuverte)} aria-expanded={photoOuverte} aria-label={moiP?.photo ? 'Changer ma photo' : 'Ajouter ma photo'}>
          <AvatarV9 id={moiP?.id ?? p.id} prenom={p.prenom} nom={p.nom} photo={moiP?.photo} taille="xl" />
          {PHOTOS_ACTIVES && <i aria-hidden="true"><Picto n="crayon" /></i>}
        </button>
        <div>
          <h2>{p.prenom} {p.nom}</h2>
          <p>N° {p.numero_membre} · {lig}</p>
          <span className={`pastille ${valide ? 'ok' : 'att'}`}>{valide && p.carte_valide_jusquau ? `Carte active jusqu’au ${fmtDate(p.carte_valide_jusquau, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Carte à activer'}</span>
        </div>
      </section>

      {PHOTOS_ACTIVES && (photoOuverte || (moiP && !moiP.photo)) && moiP && (
        <div className="panneau moi-photo">
          {!moiP.photo && <p style={{ margin: 0 }}>Ajoutez votre photo : la famille vous reconnaîtra dans le fromager et le répertoire. Seuls les membres la voient, jamais le site public.</p>}
          <ChoixPhoto personneId={moiP.id} actuelle={moiP.photo} onFini={() => { chargerMoi(); setPhotoOuverte(false); }} />
        </div>)}

      <CompleterFiche p={p} aller={aller} />

      <section aria-labelledby="moi-compte"><p className="es-lab" id="moi-compte">Mon compte</p>
        <ul className="moi-liste">
          <Ligne n="fiche" t="Mes informations" d="Coordonnées, situation, villages, ce que j’apporte" f={() => aller('fiche')} />
          <Ligne n="famille" t="Ma famille et mon fromager" f={() => aller('famille')} />
          <Ligne n="organigramme" t="Ma présentation dans l’organigramme" d="Ce que je fais, mes qualités, ma photo" f={() => aller('organigramme', { personne: 'moi' })} />
          <Ligne n="carte" t="Ma carte" d={valide ? 'Prête à présenter' : etatCarte(p).court} f={() => aller('carte')} />
          <Ligne n="paiements" t="Mes paiements et mes reçus" f={() => aller('paiements')} />
          <Ligne n="agenda" t="Mes activités" d="Celles où j’étais, année par année" f={() => ouvrir('activites')} />
          <Ligne n="accompagne" t="Une personne m’aide" d="Un proche qui fait les démarches avec vous" f={() => ouvrir('aidant')} />
        </ul>
      </section>

      {/* activites (30/12) « Je veux aider » + coups_de_main (30/12) « Ce que je sais faire », modifiable à tout moment */}
      <section aria-labelledby="moi-aider"><p className="es-lab" id="moi-aider">Aider</p>
        <ul className="moi-liste"><Ligne n="benevole" t="Je veux aider" d="Un coup de main, une sortie, proposer d’intervenir, rejoindre un pôle" f={() => ouvrir('aider')} />
          <Ligne n="talents" t={TALENTS.moi} d="Bricolage, plats, garde d’enfants, cours… : la famille peut vous solliciter" f={() => ouvrir('talents')} /></ul>
      </section>

      <section aria-labelledby="moi-besoins"><p className="es-lab" id="moi-besoins">Être aidé</p>
        <div className="panneau"><MesBesoins /></div>
      </section>

      <section aria-labelledby="moi-voient"><p className="es-lab" id="moi-voient">Ce que les autres voient</p>
        <ul className="moi-liste">
          <li><div className="moi-inter" role="note" style={{ cursor: 'default' }}><span><b>{estMineurDate(p.date_naissance) ? 'Votre famille vous retrouve' : 'Vous êtes dans le répertoire'}</b>
            <small>{estMineurDate(p.date_naissance) ? 'Les mineurs ne sont visibles que de leur famille, jamais dans le répertoire.' : 'Comme chaque membre adulte : seuls les membres de la maison le voient, jamais le site public. Vos coordonnées restent cachées, sauf si vous choisissez de les montrer ci-dessous.'}</small></span></div></li>
          <Inter choix={choix} basculer={basculer} champ="telephone_visible" t="Montrer mon téléphone" d={p.telephone ? 'Dans le répertoire, aux porteurs de la carte' : 'Ajoutez d’abord votre téléphone dans « Mes informations »'} off={!p.telephone} />
          {'email_visible' in p && <Inter choix={choix} basculer={basculer} champ="email_visible" t="Montrer mon e-mail" d={p.email && !/^sans-email\+/.test(p.email) ? 'Dans le répertoire, aux membres' : 'Ajoutez d’abord votre e-mail'} off={!p.email || /^sans-email\+/.test(p.email)} />}
          {lignee?.cote_mere && <Inter choix={choix} basculer={basculer} champ="afficher_cote_mere" t={`Afficher mon côté mère (Assempoul ${lignee.cote_mere})`} d="Sur ma carte et dans le répertoire" />}
          <Inter choix={choix} basculer={basculer} champ="consentement_poles_le" t="Partager ma fiche avec les pôles" d="Pour que la maison aide mieux votre famille ; les noms ne sont vus que du responsable et de l’adjoint" />
          <Inter choix={choix} basculer={basculer} champ="consentement_image" t="Photos et vidéos de la maison" d="J’accepte d’apparaître sur les photos des événements" />
          <ReglagesMessagerie />
        </ul>
      </section>

      {/* vérification S4 : pas de « Mes racines » pour un mineur (sa famille la tient) */}
      {!estMineurDate(p.date_naissance) && <section aria-labelledby="moi-racines"><p className="es-lab" id="moi-racines">Mes racines</p>
        <Racines personneId={null} moi titre={false} /></section>}

      <section aria-labelledby="moi-reglages"><p className="es-lab" id="moi-reglages">Réglages</p>
        <ul className="moi-liste">
          <li><div className="moi-taille"><span><b>Taille du texte</b><small>« Grand » écrit tout plus gros ; gardé sur votre compte, d’un téléphone à l’autre</small></span>
            <div className="puces" role="group" aria-label="Taille du texte">
              <button type="button" className="puce-choix" aria-pressed={taille === 'normal'} onClick={() => choisirTaille('normal')}>Normal</button>
              <button type="button" className="puce-choix" aria-pressed={taille === 'grand'} onClick={() => choisirTaille('grand')} style={{ fontSize: 20 }}>Grand</button>
            </div></div></li>
          <Ligne n="messages" t="Notifications et e-mails" d="Ce qui sonne, le calme la nuit, les e-mails" f={() => ouvrir('notifications')} />
          <Ligne n="fiche" t="Mes données" d="Tout ce que la maison garde sur vous ; télécharger, corriger" f={() => ouvrir('donnees')} />
          <Ligne n="cadenas" t="Sécurité" d="Mot de passe, adresse e-mail, appareils, QR de la carte" f={() => ouvrir('securite')} />
        </ul>
        <div className="moi-blocs"><Installer evt={installEvt} toujours /></div>
      </section>

      {benevole && (
        <section aria-labelledby="moi-engage"><p className="es-lab" id="moi-engage">Bénévolat</p>
          <ul className="moi-liste"><Ligne n="benevole" t="Espace bénévole" d="Mes missions (sorties à accompagner, séances), mes disponibilités, mes pôles" f={() => aller('benevole')} />
            <Ligne n="accompagner" t="Accompagner des sorties" d="Mon profil d’accompagnateur, les sorties qui cherchent du monde" f={() => aller('accompagner')} /></ul>
        </section>)}

      <section aria-labelledby="moi-aide"><p className="es-lab" id="moi-aide">Aide</p>
        <ul className="moi-liste">
          <Ligne n="aide" t="Questions fréquentes" f={() => aller('aide')} />
          <Ligne n="accompagne" t="Comment la maison accompagne" f={() => aller('accompagne')} />
          <li><a href={URGENCE_TEL} className="moi-urgence"><Picto n="tel" /><span><b>Décès, hospitalisation</b><small>Appeler la maison : {URGENCE}</small></span><Picto n="chevron" className="chev" /></a></li>
        </ul>
        <p className="muted small" style={{ margin: '12px 0 0' }}><a className="lien" href="/mentions-legales">Vos données et vos droits</a> · <button type="button" className="lien" onClick={() => ouvrir('supprimer')}>Supprimer mon compte</button></p>
      </section>

      <button type="button" className="btn o plein moi-sortir" onClick={sortir}>Se déconnecter</button>
    </div>
  );
}
