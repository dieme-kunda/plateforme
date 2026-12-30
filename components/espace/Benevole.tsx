'use client';
/** Espace bénévole (rôle, disponibilités, pôles, rapports) et « Comment ça marche » (accompagnement). */
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import EcrireRapport from '@/components/suivi/EcrireRapport';
import { estMineurDate, messageErreur } from '@/components/famille/commun';
import { FORUM_DATE, fmtHeure, joursAvant } from '@/lib/donnees';
import QR from '@/components/QR';
import { type Acces, type Aller, ETAPES_ACCOMP, FONCTION_POLE, Picto, type R } from './base';
import { Urgence } from './commun';
import { BandeauCarte } from './Paiements';
import { MesCreneaux, PostesAPourvoir } from '@/components/benevolat/Planning';
import MesMissions from './MesMissions';

/* ================================================================ Le forum, pour L'équipe des événements (lot L1) */
// Visible 7 jours avant le forum et jusqu'à la fin de la journée (heure de Paris). Consignes, billet d'essai, scanner en mode essai.
const BILLET_ESSAI = 'ESSAI-00';
const FORUM_CARTE = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(FORUM_DATE.adresse)}`;
function ForumEquipe() {
  const [t, setT] = useState<number | null>(null);
  useEffect(() => { setT(Date.now()); const i = setInterval(() => setT(Date.now()), 60_000); return () => clearInterval(i); }, []);
  if (t === null) return null;
  const j = joursAvant(FORUM_DATE.debut, t);
  if (j > 7 || t > new Date(FORUM_DATE.fin).getTime() + 3 * 3600e3) return null;
  const jourJ = j <= 0;
  return (
    <section className="panneau es-lignee" style={{ borderColor: 'var(--bronze)' }} aria-labelledby="t-forum-equipe">
      <span className="es-lab" style={{ margin: 0 }}>{jourJ ? 'C’est aujourd’hui' : j === 1 ? 'Demain' : `Dans ${j} jours`}</span>
      <h3 id="t-forum-equipe" style={{ margin: 0 }}>Le forum, {FORUM_DATE.libelle.replace(' 2027', '')}</h3>
      <p style={{ margin: 0 }}>{FORUM_DATE.heures} (heure de Paris) · {FORUM_DATE.lieu}, {FORUM_DATE.adresse} · <a className="lien" href={FORUM_CARTE} target="_blank" rel="noopener">Itinéraire</a></p>
      <p style={{ margin: 0 }}>Votre poste, votre horaire et votre fiche de poste sont dans « Mes postes », sur cette page. Pas encore de poste ? Choisissez un créneau dans « Postes à pourvoir ». Merci d’être là un quart d’heure avant.</p>
      <ul className="es-a-faire">
        <li><b>Pas de réseau ?</b><span>Continuez : chaque scan est gardé sur le téléphone et envoyé tout seul. Ne rechargez pas la page.</span></li>
        <li><b>Une famille sans billet</b><span>Touchez « + 1 entrée sans billet » (une fois par personne, ou « + 2 », « + 3 »). Si elle veut un billet : « Inscrire sur place ».</span></li>
        <li><b>Une carte de membre</b><span>Elle fait entrer d’office. Cartes, cotisations et repas se règlent seulement à la caisse, avec la trésorerie.</span></li>
        <li><b>Écran orange « Déjà passé »</b><span>La personne est déjà entrée : vérifiez avec elle, sans la compter une deuxième fois.</span></li>
      </ul>
      {!jourJ && (
        <details>
          <summary className="lab">Le billet d’essai, pour s’entraîner</summary>
          <div style={{ display: 'grid', justifyItems: 'start', gap: 8, marginTop: 8 }}>
            <div className="qr-blanc"><QR valeur={BILLET_ESSAI} taille={180} alt="Billet d’essai ESSAI-00" /></div>
            <p className="small" style={{ margin: 0 }}>Avant le jour du forum, le scanner est en mode essai : rien n’est enregistré. Scannez ce billet depuis un autre téléphone, ou tapez {BILLET_ESSAI}.</p>
          </div>
        </details>
      )}
      <a className="btn xl" style={{ justifySelf: 'start' }} href="/admin#forum">{jourJ ? 'Ouvrir le scanner d’accueil' : 'S’entraîner au scanner (mode essai)'}</a>
    </section>
  );
}

/** Billet d'essai ESSAI-00 : visible dès qu'on peut scanner (pas seulement à J-7), pour s'entraîner au scanner. */
function BilletEssai() {
  return (
    <details className="panneau es-lignee">
      <summary className="lab">S’entraîner au scanner d’accueil (billet d’essai)</summary>
      <div style={{ display: 'grid', justifyItems: 'start', gap: 8, marginTop: 8 }}>
        <div className="qr-blanc"><QR valeur={BILLET_ESSAI} taille={180} alt="Billet d’essai ESSAI-00" /></div>
        <p className="small" style={{ margin: 0 }}>Avant le jour de l’activité, le scanner est en mode essai : rien n’est enregistré. Ouvrez le scanner sur votre téléphone et scannez ce billet affiché sur un autre écran, ou tapez {BILLET_ESSAI}.</p>
        <a className="btn o" href="/admin#forum">Ouvrir le scanner (mode essai)</a>
      </div>
    </details>
  );
}

/* ================================================================ Espace bénévole */
const DISPOS_CHOIX: [string, string][] = [['soir_semaine', 'Les soirs de semaine'], ['weekend', 'Le week-end'], ['vacances', 'Pendant les vacances'], ['ponctuel', 'De temps en temps'], ['a_distance', 'À distance']];
export function EspaceBenevole({ p, acces, backOffice = true, recharger }: { p: R; acces: Acces | null; backOffice?: boolean; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [dispos, setDispos] = useState<string[]>(p.disponibilites_codes ?? []);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [evtJour, setEvtJour] = useState<R[] | null>(null);
  useEffect(() => { setDispos(p.disponibilites_codes ?? []); }, [p.disponibilites_codes]);
  useEffect(() => {
    // Événements du jour : le scanner d'accueil est mis en avant
    const debut = new Date(); debut.setHours(0, 0, 0, 0);
    const fin = new Date(debut); fin.setDate(fin.getDate() + 1);
    sb.from('evenements').select('id,titre,debut,lieu').eq('statut', 'publie').gte('debut', debut.toISOString()).lt('debut', fin.toISOString()).order('debut')
      .then(({ data }) => setEvtJour((data as R[]) ?? []));
  }, [sb]);
  const poles = acces?.poles ?? [];
  const estBenevole = !!(acces?.benevole ?? p.benevole);
  // (bureau_releve) l'écran suit les droits de la base : un mineur (relève) n'a ni scanner, ni rapport, ni poste le jour J ;
  // le rapport de visite est pour les accompagnants (intervenant, référent d'une personne suivie, membre actif d'un pôle)
  const mineur = (acces as any)?.mineur ?? estMineurDate(p.date_naissance);
  const actifPole = poles.some((x) => x.fonction !== 'jeune_releve');
  const accompagne = !mineur && (!!(acces as any)?.accompagne || !!acces?.intervenant || actifPole);
  const peutScanner = !mineur && (estBenevole || poles.length > 0);
  const [changement, setChangement] = useState(0);
  const basculer = (k: string) => { setOk(''); setDispos((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k])); };
  const enregistrer = async () => {
    setEnvoi(true); setErr(''); setOk('');
    const { error } = await sb.from('profils').update({ disponibilites_codes: dispos }).eq('id', p.id);
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setOk('Vos disponibilités sont enregistrées. Merci.');
    await recharger();
  };
  const modifie = [...dispos].sort().join() !== [...(p.disponibilites_codes ?? [])].sort().join();
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>{mineur ? 'Mon pôle' : 'Espace bénévole'}</h2><p>{mineur ? 'Ce que tu peux faire ici : voir les chiffres de ton pôle, proposer une idée d’activité à ton responsable, aider à préparer une sortie avec un adulte.' : 'Merci de donner de votre temps à la maison. Ici, vous retrouvez vos postes, vos disponibilités et vos pôles.'}</p></div>

      {!mineur && <MesCreneaux changement={changement} />}

      {peutScanner && backOffice && evtJour && evtJour.length > 0 && (
        <div className="panneau es-lignee" style={{ borderColor: 'var(--bronze)' }}>
          <span className="es-lab" style={{ margin: 0 }}>Aujourd’hui</span>
          {evtJour.map((e) => <p key={e.id} style={{ margin: 0 }}><b>{e.titre}</b> · {fmtHeure(e.debut)}{e.lieu ? ` · ${e.lieu}` : ''}</p>)}
          <a className="btn xl" style={{ justifySelf: 'start' }} href="/admin#forum"><Picto n="qr" style={{ width: 26, height: 26, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />Ouvrir le scanner d’accueil</a>
        </div>
      )}

      {peutScanner && <ForumEquipe />}

      {!mineur && backOffice && <PostesAPourvoir fait={() => setChangement((n) => n + 1)} />}

      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Mon rôle</span>
        {mineur && <p style={{ margin: 0 }}><b>Jeune de la relève.</b> Tu suis la vie de ton pôle (des chiffres, jamais de noms). Le scanner d’accueil, les rapports de visite et les postes du jour J sont tenus par des adultes.</p>}
        {!mineur && estBenevole && <p style={{ margin: 0 }}><b>Bénévole de L’équipe des événements.</b> Les jours d’événement, vous tenez un poste (accueil, scan, restauration…) choisi dans « Postes à pourvoir ».</p>}
        {acces?.intervenant && <p style={{ margin: 0 }}><b>Intervenant·e.</b> Vous animez un cours, un atelier ou une permanence.</p>}
        {!mineur && !estBenevole && !acces?.intervenant && poles.length > 0 && <p style={{ margin: 0 }}>Vous faites partie {poles.length > 1 ? 'des pôles ci-dessous' : 'du pôle ci-dessous'}.</p>}
        {/* activites (B1) : désigné pour animer ou accompagnateur, sans rôle au back-office : tout se fait ici */}
        {!backOffice && <p style={{ margin: 0 }}>Vous animez ou accompagnez une activité de la maison : vos missions, l’appel du jour et vos heures sont ci-dessous.</p>}
        {peutScanner && backOffice && (!evtJour || !evtJour.length) && <p className="muted" style={{ margin: 0 }}>Les jours d’événement, le scanner d’accueil s’ouvre depuis le back-office.</p>}
        {peutScanner && backOffice && (!evtJour || !evtJour.length) && <a className="btn o" style={{ justifySelf: 'start' }} href="/admin#forum">Scanner d’accueil</a>}
      </div>

      {peutScanner && backOffice && <BilletEssai />}

      {/* activites (P40, P41-1, P38) : sorties, séances, heures et frais en un seul bloc (les postes du jour J sont dans « Mes postes ») */}
      {!mineur && <MesMissions acces={acces} backOffice={backOffice} />}

      {accompagne && <RapportBenevole />}

      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Mes disponibilités</span>
        <p style={{ margin: 0 }}>Dites-nous quand vous êtes plutôt disponible. Personne ne vous appellera en dehors.</p>
        <div className="puces" role="group" aria-label="Mes disponibilités">
          {DISPOS_CHOIX.map(([k, l]) => (
            <button key={k} type="button" className="puce-choix" aria-pressed={dispos.includes(k)} onClick={() => basculer(k)}>{l}</button>))}
        </div>
        <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi || !modifie} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer mes disponibilités'}</button>
        {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
      </div>

      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Mes pôles</span>
        {!poles.length ? <p className="muted" style={{ margin: 0 }}>Aucun pôle pour le moment. Le gouvernement peut vous inscrire dans un pôle.</p> : (
          <ul className="es-a-faire">
            {poles.map((x) => (
              <li key={x.id}><b>{x.nom}</b><span className="muted">{FONCTION_POLE[x.fonction] ?? x.fonction}</span>
                <a className="btn o sm" style={{ justifySelf: 'start' }} href={`/admin#pole/${x.id}`}>Ouvrir le tableau du pôle</a></li>))}
          </ul>
        )}
      </div>
    </div>
  );
}

function RapportBenevole() {
  const [ouvert, setOuvert] = useState(false);
  const [n, setN] = useState(0);
  return (
    <div className="panneau es-lignee">
      <span className="es-lab" style={{ margin: 0 }}>Rapport de visite</span>
      <p style={{ margin: 0 }}>Après une visite, des courses ou une démarche chez un parent, écrivez ce qui a été fait. Le rapport apparaît aussitôt dans l’espace de ses enfants référents.</p>
      {!ouvert ? <button className="btn" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Écrire un rapport</button>
        : <><EcrireRapport key={n} fini={() => setN((x) => x + 1)} /><button className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(false)}>Fermer</button></>}
    </div>
  );
}

/* ================================================================ Comment on vous accompagne */
export function Accompagne({ aller, valide }: { aller: Aller; valide: boolean }) {
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Comment on vous accompagne</h2>
        <p className="es-lead">Une retraite qui tarde, un courrier qu’on ne comprend pas, un enfant qui cherche un stage, un deuil… Voici comment la maison avance avec vous.</p></div>
      <div className="es-accomp-img" style={{ backgroundImage: 'url(/img/solidarite.webp)', borderRadius: 'var(--r-l)', minHeight: 240 }} role="img" aria-label="Silhouettes de dos, réunies" />
      <ol className="es-etapes4 clair">{ETAPES_ACCOMP.map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol>
      <div className="es-infos">
        <div className="es-info"><span>Ce que vous pouvez attendre de nous</span><b>Écoute, discrétion, sérieux</b><p>Les demandes de santé : seules les personnes du pôle Solidarité qui suivent votre demande la lisent.</p></div>
        <div className="es-info"><span>Et l’argent ?</span><b>Un service, pas une aide financière</b><p>Les aides du fonds d’avenir et de la réserve des épreuves passent par un dossier écrit et sont décidées par une commission, au cas par cas, selon des critères écrits et dans la limite des fonds disponibles. Cotiser donne des prix réduits, pas un droit à une aide.</p></div>
        <div className="es-info"><span>Ce que nous ne sommes pas</span><b>Ni avocat, ni notaire</b><p>Nous ne remplaçons ni l’avocat, ni le notaire, ni l’assistante sociale. Nous informons, expliquons, orientons, mettons en relation et accompagnons.</p></div>
      </div>
      <Urgence />
      {!valide && <BandeauCarte aller={aller} />}
      <button className="btn xl" style={{ justifySelf: 'start' }} onClick={() => aller('demandes', { nouvelle: true })}>{valide ? 'Faire une demande' : 'Découvrir les neuf services'}</button>
    </div>
  );
}
