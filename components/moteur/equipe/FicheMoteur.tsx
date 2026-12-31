'use client';
// La fiche d'une demande du nouveau moteur, côté équipe (§ 4) : un onglet par aide. Dans chaque onglet : l'état (frise, barre,
// « à qui »), le premier retour, l'appel (script et compte rendu), le dossier, répondre en cochant, la fiche de route en lecture,
// terminer. En plus : « Réponse programmée pour 8 h » (Modifier, Annuler), « Ajouter une aide » et « Urgence ».
// L'ancien écran (Composer, FeuillePoint, BilanCloture, « Résolue ») n'est jamais monté pour une demande moteur = 2.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { ajouterAide, annulerDiffere, catalogueDepot, espaceMoteur, ficheEquipe, personneDemande, phraseErreur, reglerUrgence } from '@/lib/moteur/api';
import { telHref, telLisible } from '@/lib/telephone';
import { aidesActives, aidesHistorique } from '@/lib/moteur/affichage';
import { heureMots, instantMots } from '@/lib/moteur/composer';
import type { Aide, CatalogueDepot, EspaceMoteur, FicheEquipe, Niveau } from '@/lib/moteur/types';
import { disponible, voiesVers } from '@/lib/moteur/ajoutAide';
import { useAdmin } from '@/components/admin/outils';
import { useBandeau } from '@/components/bo/commun/Bandeau';
import Frise from '../Frise';
import BarreAide from '../BarreAide';
import LigneTour from '../LigneTour';
import TexteSur from '../TexteSur';
import FicheDeRoute from './FicheDeRoute';
import PremierRetour from './PremierRetour';
import ScriptAppel from './ScriptAppel';
import DossierAide from './DossierAide';
import ComposerBlocs from './ComposerBlocs';
import FeuilleTerminer from './FeuilleTerminer';
import '../moteur.css';

export type CtxMoteur = {
  sb: SupabaseClient; e: EspaceMoteur; prenom: string; signature: string;
  /** Champs remplis d'office dans les textes de la fiche : prénom, accompagnante, pôle, objectif, papiers qui manquent. */
  valeurs: (a: Aide) => Record<string, string>;
  fait: (message: string) => void;
};
type Sous = 'premier' | 'appel' | 'dossier' | 'repondre' | 'route' | 'terminer';
const SOUS: [Sous, string][] = [['premier', 'Premier retour'], ['appel', 'Appel'], ['dossier', 'Dossier'], ['repondre', 'Répondre'], ['route', 'Fiche de route'], ['terminer', 'Terminer']];
/** L'état d'un relais vers un autre pôle (v3, v4 C3 : rien n'est partagé avant l'accord de la famille). */
function phraseRelais(r: { pole?: string | null; statut?: string | null; par?: string | null }, prenom: string): string {
  const pole = r.pole ? `le pôle ${r.pole}` : 'l’autre pôle';
  if (r.statut === 'propose') return `Relais vers ${pole} : en attente de l’accord de la famille. ${prenom} a reçu la proposition ; rien n’est partagé avant son « D’accord ».`;
  if (r.statut === 'pas_maintenant') return `La famille a répondu « Pas maintenant » : rien n’est partagé avec ${pole}, l’aide reste suivie ici.`;
  if (r.statut === 'accepte') return `Relais : ${pole}, accepté${r.par ? ` par ${r.par}` : ''}.`;
  return `Relais : ${pole}, envoyé, pas encore accepté par le pôle.`;
}
const NIVEAUX: Record<Niveau, string> = { rouge: 'Urgent', orange: 'À traiter vite', vert: 'Normal' };

export default function FicheMoteur({ demande, numero }: { demande: string; numero: string }) {
  const sb = useMemo(() => createClient(), []);
  const { moi, direction, poles } = useAdmin();
  const { montrer } = useBandeau();
  const [e, setE] = useState<EspaceMoteur | null>(null);
  const [fiches, setFiches] = useState<Record<string, FicheEquipe | null>>({});
  const [etat, setEtat] = useState<'charge' | 'ok' | 'erreur'>('charge');
  const [msg, setMsg] = useState('');
  const [onglet, setOnglet] = useState<string | null>(null);
  const [sous, setSous] = useState<Sous | null>(null);
  const [info, setInfo] = useState('');
  const [modifier, setModifier] = useState<string | null>(null);
  const [personne, setPersonne] = useState<{ prenom: string | null; telephone: string | null }>({ prenom: null, telephone: null });
  useEffect(() => { personneDemande(sb, demande).then(setPersonne); }, [sb, demande]);

  const charger = useCallback(async () => {
    const r = await espaceMoteur(sb, demande);
    if (r.error || !r.data) { setMsg(phraseErreur(r.error, 'La demande ne s’affiche pas. Réessayez dans un instant.')); setEtat('erreur'); return; }
    setE(r.data); setEtat('ok');
    const cles = [...new Set(r.data.aides.map((a) => a.fiche_cle))];
    const lues = await Promise.all(cles.map(async (c) => [c, (await ficheEquipe(sb, c)).data] as const));
    setFiches(Object.fromEntries(lues));
  }, [sb, demande]);
  useEffect(() => { charger(); sb.rpc('marquer_demande_lue', { p_demande: demande }).then(() => {}, () => {}); }, [charger, sb, demande]);

  if (etat === 'charge') return <p className="ad-charge" role="status">Ouverture de la demande {numero}…</p>;
  if (etat === 'erreur' || !e) return <div className="mt"><a className="mt-retour" href="#journee">Ma journée</a><p>{msg}</p><button type="button" className="btn o" onClick={charger}>Réessayer</button></div>;

  // Supervision (gouvernement, présidence) et résumé (secrétariat) : lecture seule, l'état des aides et leurs délais, aucun échange
  if (e.niveau === 'supervision' || e.niveau === 'resume') return (
    <div className="mt" data-fiche-moteur={e.demande.id} data-lecture-seule>
      <a className="mt-retour" href="#journee"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Ma journée</a>
      <h1 className="mt-titre">{e.demande.numero ?? numero}</h1>
      <p className="mt-conf">Lecture seule : l’état et les délais. Les échanges et les papiers sont lus seulement par le pôle qui suit.</p>
      {e.aides.map((a) => (
        <section key={a.id} className="mt-section" data-aide-resume={a.fiche_cle}>
          <h3>{a.titre}</h3><Frise etat={a.etat} />
          <p className="mt-sous" style={{ margin: 0 }}>Urgence : {NIVEAUX[a.niveau_urgence] ?? a.niveau_urgence}{a.objectif_reponse_le ? ` · réponse promise avant ${instantMots(a.objectif_reponse_le)}` : ''}{a.premiere_reponse_le ? ' · premier contact fait' : ''}</p>
        </section>))}
    </div>
  );
  const actives = aidesActives(e.aides);
  const historique = aidesHistorique(e.aides);
  const choisie = actives.find((a) => a.id === onglet) ?? (onglet === 'historique' ? null : actives[0] ?? null);
  const prenom = e.demande.personne_prenom || personne.prenom || 'la personne';
  const monPrenom = String(moi?.prenom ?? '').trim();
  const fiche = choisie ? fiches[choisie.fiche_cle] : null;
  const differe = choisie ? e.differes?.find((d) => d.aide_id === choisie.id) : undefined;
  const ctx: CtxMoteur = {
    sb, e, prenom,
    // presidence_partout : la présidence qui répond hors de ses pôles signe au titre de la présidence
    signature: direction && !poles.some((x) => x.nom === (choisie?.pole_affiche ?? e.demande.pole_affiche)) ? `${monPrenom}, présidence de Diémé Kunda` : `${monPrenom}${choisie?.pole_affiche ? `, pôle ${choisie.pole_affiche}` : ''}, Diémé Kunda`,
    valeurs: (a) => ({
      prenom, accompagnante: e.demande.accompagnante?.prenom ?? monPrenom, pole: a.pole_affiche ?? e.demande.pole_affiche ?? '',
      aide: a.titre, objectif: a.objectif_mots ?? '',
      lignes_manquantes: e.dossier.filter((l) => l.aide_id === a.id && l.demandee && (l.etat === 'attendue' || l.etat === 'a_refaire')).map((l) => l.nom.charAt(0).toLowerCase() + l.nom.slice(1)).join(', '),
    }),
    fait: (m) => { setInfo(m); montrer(m); setModifier(null); charger(); },
  };
  // v3 : vue « relais » (le pôle d'une aide d'un autre pôle) : cette aide seule ; ni Terminer, ni Ajouter une aide, ni « Bien reçu »
  const relais = e.niveau === 'relais';
  const sousActif: Sous = sous ?? (choisie?.etat === 'recue' && !differe ? 'premier' : 'repondre');

  const annuler = async (aide: string) => {
    const r = await annulerDiffere(sb, aide);
    if (r.error) { setInfo(phraseErreur(r.error)); return; }
    ctx.fait('La réponse programmée est annulée : rien ne partira à 8 h.');
  };

  return (
    <div className="mt" data-fiche-moteur={e.demande.id}>
      <a className="mt-retour" href="#journee"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Ma journée</a>
      <header style={{ display: 'grid', gap: 6 }}>
        <h1 className="mt-titre">{prenom}</h1>
        <p className="mt-sous">{e.demande.numero ?? numero}{e.demande.pole_affiche ? ` · pôle ${e.demande.pole_affiche}` : ''}{e.demande.accompagnante ? ` · accompagnée par ${e.demande.accompagnante.prenom}` : ' · personne ne la suit encore'}</p>
        {personne.telephone && <p style={{ margin: 0 }}><a className="btn o sm" data-appeler href={telHref(personne.telephone) ?? `tel:${personne.telephone.replace(/[^\d+]/g, '')}`}>Appeler {prenom} : {telLisible(personne.telephone)}</a></p>}
        {e.demande.sante && <p className="mt-conf">Demande confidentielle : seules les personnes qui la suivent la lisent.</p>}
      </header>
      {relais && <p className="mt-alerte" data-vue-relais>Votre pôle est relais pour cette aide seulement. Le fil reste suivi par {e.demande.accompagnante?.prenom ?? 'son accompagnante'}, dans son pôle : la clôture et l’ajout d’une aide restent à l’accompagnante du fil.</p>}
      {(e.demande.canal_prefere || e.demande.creneau_prefere) && <p className="mt-sous" style={{ margin: 0 }}>Pour la joindre : {[e.demande.canal_prefere === 'message' ? 'par message' : e.demande.canal_prefere === 'appel' ? 'par téléphone' : e.demande.canal_prefere, e.demande.creneau_prefere].filter(Boolean).join(', ')}</p>}
      {info && <p className="mt-ok" role="status">{info}</p>}
      <div className="mt-onglets" role="tablist" aria-label="Les aides de cette demande">
        {actives.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={choisie?.id === a.id} data-onglet={a.fiche_cle} onClick={() => { setOnglet(a.id); setSous(null); }}>
            {a.niveau_urgence === 'rouge' && <span className="pastille-u" aria-label="Urgent" />}{a.titre}{a.relais && typeof a.relais === 'object' ? ` · relais ${a.relais.pole ?? ''}`.trimEnd() : ''}</button>))}
        {historique.length > 0 && <button type="button" role="tab" aria-selected={onglet === 'historique'} onClick={() => setOnglet('historique')}>Terminées ({historique.length})</button>}
      </div>

      {onglet === 'historique' && historique.map((a) => (
        <section key={a.id} className="mt-section" data-aide-terminee={a.fiche_cle}><h3>{a.titre}</h3><Frise etat={a.etat} /><BarreAide aide={a} mesure={false} />{a.phrase_fin && <TexteSur texte={a.phrase_fin} />}</section>))}

      {choisie && (
        <div className="mt" data-aide-onglet={choisie.fiche_cle} data-aide-id={choisie.id}>
          <section className="mt-section" aria-label="Où en est l’aide">
            <h3>{choisie.titre}</h3>
            {choisie.relais && typeof choisie.relais === 'object' && <p className={choisie.relais.statut === 'propose' ? 'mt-alerte' : 'mt-note'} data-relais-aide data-relais-statut={choisie.relais.statut ?? ''}>{phraseRelais(choisie.relais, prenom)}</p>}
            {choisie.niveau_urgence === 'rouge' && !choisie.premiere_reponse_le && <p className="mt-rouge">Urgent : appeler {choisie.objectif_reponse_le ? `avant ${instantMots(choisie.objectif_reponse_le)}` : 'au plus vite'}.</p>}
            <Frise etat={choisie.etat} />
            <BarreAide aide={choisie} mesure={false} />
            <LigneTour aide={choisie} />
            <Urgence ctx={ctx} aide={choisie} />
          </section>
          {differe && (
            <div className="mt-programmee" data-differe={choisie.id}>
              <b>Réponse programmée pour {heureMots(differe.part_le)} par {differe.auteur_prenom || 'l’équipe'}</b>
              {differe.apercu && <TexteSur texte={differe.apercu} className="mt-sous" />}
              <span className="mt-sous" style={{ color: 'inherit' }}>La nuit, rien ne part : la réponse et tout ce qu’elle fait avancer partent ensemble à {heureMots(differe.part_le)}.</span>
              <div className="rang">
                <button type="button" className="btn o sm" onClick={() => { setModifier(differe.apercu ?? ''); setSous('repondre'); }}>Modifier</button>
                <button type="button" className="btn o sm" onClick={() => annuler(choisie.id)}>Annuler</button>
              </div>
            </div>)}
          {!fiche ? <p className="mt-sous">La fiche de cette aide se charge…</p> : <>
            <div className="mt-onglets" role="tablist" aria-label="Que faire">
              {SOUS.filter(([k]) => (k !== 'premier' || choisie.etat === 'recue') && !(relais && k === 'terminer')).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={sousActif === k} data-sous={k} onClick={() => setSous(k)}>{l}</button>)}
            </div>
            <section className="mt-section" data-sous-actif={sousActif}>
              <h3>{SOUS.find(([k]) => k === sousActif)?.[1]}</h3>
              {sousActif === 'premier' && <PremierRetour ctx={ctx} aide={choisie} fiche={fiche} />}
              {sousActif === 'appel' && <ScriptAppel ctx={ctx} aide={choisie} fiche={fiche} />}
              {sousActif === 'dossier' && <DossierAide ctx={ctx} aide={choisie} fiche={fiche} e={e} />}
              {sousActif === 'repondre' && <ComposerBlocs key={`${choisie.id}-${modifier ?? ''}`} ctx={ctx} aide={choisie} fiche={fiche} depart={modifier} />}
              {sousActif === 'route' && <FicheDeRoute aide={choisie} fiche={fiche} />}
              {sousActif === 'terminer' && !relais && <FeuilleTerminer ctx={ctx} aide={choisie} fiche={fiche} />}
            </section>
            {!relais && <AjouterAide ctx={ctx} aide={choisie} fiche={fiche} />}
          </>}
          <section className="mt-section" aria-label="Le fil">
            <h3>Le fil avec {prenom}</h3>
            <div className="mt-fil">
              {e.messages.filter((m) => !m.aide_id || m.aide_id === choisie.id).map((m) => {
                const famille = m.genre === 'famille' || (!!m.auteur_id && m.auteur_id === e.demande.auteur_id);
                const auto = m.genre === 'auto' || m.genre === 'accuse';
                return (
                  <div key={m.id} className={`mt-bulle ${famille ? 'auto' : 'maison'}`} data-message={m.id}>
                    <span className="de">{famille ? prenom : auto && !m.auteur_nom ? 'Message automatique' : m.auteur_nom || 'Diémé Kunda'}</span><TexteSur texte={m.contenu} /><span className="h">{instantMots(m.created_at)}</span>
                  </div>);
              })}
            </div>
          </section>
        </div>)}
    </div>
  );
}

/** « Urgence » : monter le niveau (toute l'équipe qui peut répondre) ; le descendre (la direction du pôle, avec une raison). */
function Urgence({ ctx, aide }: { ctx: CtxMoteur; aide: Aide }) {
  const [ouvert, setOuvert] = useState(false);
  const [niveau, setNiveau] = useState<Niveau>(aide.niveau_urgence);
  const [raison, setRaison] = useState('');
  const [err, setErr] = useState('');
  const regler = async () => {
    setErr('');
    if (niveau === aide.niveau_urgence) { setOuvert(false); return; }
    if (!raison.trim()) { setErr('Dites pourquoi en quelques mots (c’est noté).'); return; }
    const r = await reglerUrgence(ctx.sb, aide.id, niveau, raison.trim());
    if (r.error) { setErr(phraseErreur(r.error)); return; }
    setOuvert(false); ctx.fait(`Urgence : ${NIVEAUX[niveau].toLowerCase()}.`);
  };
  return (
    <div className="mt-rangee">
      <span className="mt-sous">Urgence : <b>{NIVEAUX[aide.niveau_urgence]}</b></span>
      {!ouvert ? <button type="button" className="btn o sm" onClick={() => setOuvert(true)}>Changer</button> : (
        <div style={{ display: 'grid', gap: 8, width: '100%' }}>
          <div className="mt-pilules">{(['rouge', 'orange', 'vert'] as Niveau[]).map((n) => <button key={n} type="button" aria-pressed={niveau === n} onClick={() => setNiveau(n)}>{NIVEAUX[n]}</button>)}</div>
          <input className="mt-champ" placeholder="Pourquoi" aria-label="Pourquoi" maxLength={200} value={raison} onChange={(e) => setRaison(e.target.value)} />
          <p className="mt-note">Baisser l’urgence : seulement la direction du pôle.</p>
          <div className="mt-rangee"><button type="button" className="btn sm" onClick={regler}>Enregistrer</button><button type="button" className="btn o sm" onClick={() => setOuvert(false)}>Fermer</button></div>
          {err && <p className="mt-erreur" role="alert">{err}</p>}
        </div>)}
    </div>
  );
}

/** « Ajouter une aide » : les passages de main de la fiche vers une autre fiche (par exemple la suite d'une procédure). L'aide
 *  ajoutée garde le même fil et la même accompagnante ; une suite reprend à son étape d'entrée, la barre ne chute pas.
 *  (essai du 31/12, G2) Seules les aides du catalogue servi par la base sont proposées ; si la fiche se choisit par un tri, la
 *  question du tri est posée ici avec ses réponses. */
function AjouterAide({ ctx, aide, fiche }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe }) {
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [cat, setCat] = useState<CatalogueDepot | null | undefined>(undefined);
  const [tri, setTri] = useState<string | null>(null);
  useEffect(() => { let vivant = true; catalogueDepot(ctx.sb).then((r) => { if (vivant) setCat(r.data); }); return () => { vivant = false; }; }, [ctx.sb]);
  const passages = (fiche.passage_main ?? []).filter((x) => x.vers?.fiche && cat !== undefined && disponible(cat, x.vers.fiche, !!x.vers.entree));
  const ouvre = ((fiche.premier_retour?.a_l_appel ?? []).filter((x) => (x as { ouvre?: string }).ouvre) as { id: string; texte: string; sert?: string | null; ouvre: string }[])
    .filter((x) => cat !== undefined && disponible(cat, x.ouvre));
  if (!passages.length && !ouvre.length) return null;
  // ajouter_aide prend une tuile (et le choix de son tri) : la voie vient du catalogue. Une suite (J1 → J2) passe par l'aide de
  // départ : la base lit l'étape d'entrée dans sa fiche.
  const envoyer = async (tuile: string, choix: number | null, suite: boolean, k: string) => {
    setErr(''); setEnvoi(k);
    const r = await ajouterAide(ctx.sb, ctx.e.demande.id, tuile, choix, suite ? aide.id : null);
    setEnvoi(null);
    if (r.error) { setErr(phraseErreur(r.error)); return; }
    setTri(null);
    const propose = r.data?.relais === 'propose';
    ctx.fait(`${suite ? 'La demande continue avec la nouvelle aide.' : 'L’aide est ajoutée au même fil.'}${propose ? ` Elle relève d’un autre pôle : ${ctx.prenom} reçoit une proposition, et rien n’est partagé avant son accord.` : ''}`);
  };
  const ajouter = (cle: string, suite: boolean, k: string) => {
    if (suite) return envoyer(aide.tuile_id, null, true, k);
    const a = voiesVers(cat, cle);
    if (a.voies.length === 1) return envoyer(a.voies[0].tuile, a.voies[0].choix, false, k);
    setErr(''); setTri(tri === k ? null : k);
  };
  const questionTri = (cle: string, k: string) => {
    if (tri !== k) return null;
    const a = voiesVers(cat, cle);
    return (
      <div style={{ display: 'grid', gap: 6, marginTop: 8 }} data-tri-ajout={cle}>
        {a.question && <span className="mt-sous">{a.question}</span>}
        <div className="mt-pilules">{a.voies.map((v, i) => (
          <button key={i} type="button" disabled={!!envoi} data-choix-tri={v.choix ?? ''} onClick={() => envoyer(v.tuile, v.choix, false, k)}>{v.texte}</button>))}</div>
      </div>);
  };
  return (
    <details className="mt-section" data-ajouter-aide>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Ajouter une aide</summary>
      <div className="mt" style={{ marginTop: 10 }}>
        {passages.map((x, i) => {
          const suite = !!x.vers?.entree;
          return (
            <div key={`p${i}`} className="mt-coche" style={{ gridTemplateColumns: '1fr' }}>
              <div><b><TexteSur texte={x.situation} comme="span" /></b>
                <div className="mt-rangee" style={{ marginTop: 8 }}>
                  <button type="button" className="btn o sm" disabled={!!envoi} data-passage={x.vers!.fiche!} onClick={() => ajouter(x.vers!.fiche!, suite, `p${i}`)}>{suite ? 'Continuer avec la suite' : 'Ajouter cette aide'}</button>
                  {x.vers?.numero && <span className="mt-sous">Numéro à donner tout de suite : <b>{x.vers.numero}</b></span>}
                </div>
                {questionTri(x.vers!.fiche!, `p${i}`)}</div>
            </div>);
        })}
        {ouvre.map((x) => (
          <div key={x.id} className="mt-coche" style={{ gridTemplateColumns: '1fr' }}>
            <div><b>{x.texte}</b>{x.sert && <span className="txt"><TexteSur texte={x.sert} comme="span" /></span>}
              <div style={{ marginTop: 8 }}><button type="button" className="btn o sm" disabled={!!envoi} data-passage={x.ouvre} onClick={() => ajouter(x.ouvre, false, x.id)}>Ajouter cette aide</button></div>
              {questionTri(x.ouvre, x.id)}</div>
          </div>))}
        {err && <p className="mt-erreur" role="alert">{err}</p>}
      </div>
    </details>
  );
}
