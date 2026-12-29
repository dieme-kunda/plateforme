'use client';
// Les démarches de la famille, en étapes à cocher (maquettes 11 et 07c) : « Comment faire », ce qu'il faut savoir, la carte
// « À montrer au guichet », le service où aller, la fiche, et les trois boutons de la famille : « C'est fait », « J'y travaille »,
// « Je bloque ». La question du guide mariage (« Souhaitez-vous un référent spirituel ou des anciens pour la cérémonie ? »)
// s'affiche sous son étape. C'est la famille qui fait : l'écran ne propose jamais de faire à sa place.
import { telHref, telLisible } from '@/lib/telephone';
import { useState } from 'react';
import type { Demarche, EtatDemarche } from '@/lib/bo/types';
import { ETATS_DEMARCHE } from '@/lib/bo/lexique';
import Avancement from '@/components/bo/commun/Avancement';
import Guichet from './Guichet';
import { I } from './commun';

export type BesoinEspace = { id: string; libelle: string; sous_titre?: string; a_savoir?: string; a_la_maison: boolean; etat: string;
  progression: { faites: number; total: number }; demarches: Demarche[] };

const ICONE_ETAT: Record<EtatDemarche, string> = { a_faire: '', en_cours: 'horloge', fait: 'coche', bloque: 'alerte', plus_tard: 'calendrier' };
const ETIQUETTE: Partial<Record<EtatDemarche, string>> = { fait: 'Fait', en_cours: 'En cours', bloque: 'Bloqué', plus_tard: 'Plus tard' };
const BOUTONS: EtatDemarche[] = ['fait', 'en_cours', 'bloque'];

export type Actions = {
  cocher: (d: Demarche, etat: EtatDemarche, motif?: string) => Promise<string | void>;
  repondre: (d: Demarche, reponse: string | null) => Promise<string | void>;
};

/** Une étape : sa case, son titre, « Comment faire », et ce qu'il faut pour la faire. */
export function Etape({ d, n, actions, accompagnant, lectureSeule, active }: { d: Demarche; n: number; actions: Actions; accompagnant?: string; lectureSeule?: boolean;
  /** L'étape en cours (en cours, bloquée, ou la prochaine à faire) : ses boutons sont visibles ; les autres s'ouvrent d'un toucher. */
  active?: boolean }) {
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [motifOuvert, setMotifOuvert] = useState(false);
  const [motif, setMotif] = useState(d.bloque_motif ?? '');
  const [modifier, setModifier] = useState(false);
  const [ouvrir, setOuvrir] = useState(false);
  const cocher = async (etat: EtatDemarche, m?: string) => {
    setEnvoi(true); setErr('');
    const e = await actions.cocher(d, etat, m);
    setEnvoi(false);
    if (e) setErr(e); else { setMotifOuvert(false); setModifier(false); }
  };
  const repondre = async (r: string | null) => {
    setEnvoi(true); setErr('');
    const e = await actions.repondre(d, r);
    setEnvoi(false);
    if (e) setErr(e);
  };
  const choisir = (etat: EtatDemarche) => {
    if (etat === 'bloque') { setMotifOuvert(true); return; }
    cocher(etat === d.etat ? 'a_faire' : etat);
  };
  const montrerBoutons = !lectureSeule && ((d.etat !== 'fait' && (active || ouvrir || d.etat === 'en_cours' || d.etat === 'bloque')) || modifier);
  const idT = `ed-t-${d.id}`;
  return (
    <article className={`ed-etape ${d.etat}`} aria-labelledby={idT}>
      <div className="ed-etape-tete">
        <span className={`ed-case ${d.etat}`} aria-hidden="true">{ICONE_ETAT[d.etat] && <I n={ICONE_ETAT[d.etat]} />}</span>
        <div><div className="ed-n">Étape {n}</div><h3 className="ed-t" id={idT} style={{ margin: 0 }}>{d.libelle}</h3></div>
        {ETIQUETTE[d.etat] && <span className={`ed-etq ${d.etat}`}><I n={ICONE_ETAT[d.etat]} />{ETIQUETTE[d.etat]}</span>}
      </div>
      <div className="ed-corps">
        {d.comment_faire && <p className="ed-comment"><b>Comment faire</b>{d.comment_faire}</p>}
        {d.a_dire && <p className="ed-info"><I n="epingle" /><span>{d.a_dire}</span></p>}
        {d.ne_rien_noter && <p className="ed-savoir"><I n="cadenas" /><span>{d.ne_rien_noter}</span></p>}
        {d.guichet && <Guichet texte={d.guichet} />}
        {d.service && (
          <div className="ed-service">
            <b>{d.service.nom}</b>
            {d.service.adresse && <span>Adresse : {d.service.adresse}</span>}
            {d.service.horaires && <span>Horaires : {d.service.horaires}</span>}
            {d.service.telephone && <span>Téléphone du service : <a href={telHref(d.service.telephone)}>{telLisible(d.service.telephone)}</a></span>}
            {!!d.service.a_apporter?.length && <><span>À apporter :</span><ul>{d.service.a_apporter.map((x) => <li key={x}>{x}</li>)}</ul></>}
          </div>)}
        {(d.fiche || d.lien || d.service?.site) && (
          <div className="ed-liens">
            {d.fiche && <a className="ed-btn contour petit" href={d.fiche.lien} target="_blank" rel="noopener noreferrer"><I n="doc" />{d.fiche.titre}<span className="bo-sr"> (nouvel onglet)</span></a>}
            {d.lien && <a className="ed-btn contour petit" href={d.lien} target="_blank" rel="noopener noreferrer"><I n="lien-ext" />Ouvrir la page<span className="bo-sr"> (nouvel onglet)</span></a>}
            {!d.lien && d.service?.site && <a className="ed-btn contour petit" href={d.service.site} target="_blank" rel="noopener noreferrer"><I n="lien-ext" />Le site du service<span className="bo-sr"> (nouvel onglet)</span></a>}
          </div>)}
        {d.etat === 'bloque' && (
          <p className="ed-aide"><I n="pole" /><span>{d.bloque_motif ? `Vous avez dit : « ${d.bloque_motif} ». ` : ''}{accompagnant ? `${accompagnant} le voit et revient vers vous avec une aide.` : 'La maison le voit et revient vers vous avec une aide.'}</span></p>)}
        {montrerBoutons && (
          <div className="ed-pilules" role="group" aria-label={`Où en êtes-vous ? ${d.libelle}`}>
            {BOUTONS.map((e) => (
              <button key={e} type="button" className="ed-pil" aria-pressed={d.etat === e} disabled={envoi} onClick={() => choisir(e)}>
                {d.etat === e && <I n="coche" />}{ETATS_DEMARCHE[e].famille}</button>))}
          </div>)}
        {!lectureSeule && d.etat === 'fait' && !modifier && (
          <button type="button" className="ed-lien" onClick={() => setModifier(true)}>Changer ma réponse</button>)}
        {!lectureSeule && !montrerBoutons && d.etat !== 'fait' && (
          <button type="button" className="ed-lien" onClick={() => setOuvrir(true)}>Où en êtes-vous pour cette étape ?</button>)}
        {motifOuvert && (
          <div className="ed-motif">
            <label htmlFor={`ed-m-${d.id}`}>Qu’est-ce qui bloque ? <span style={{ fontWeight: 400 }}>(facultatif)</span></label>
            <input id={`ed-m-${d.id}`} className="ed-champ" value={motif} maxLength={200} onChange={(e) => setMotif(e.target.value)}
              placeholder="Par exemple : je ne trouve personne" />
            <div className="ed-pilules">
              <button type="button" className="ed-btn petit" disabled={envoi} onClick={() => cocher('bloque', motif.trim() || undefined)}>Prévenir la maison</button>
              <button type="button" className="ed-btn contour petit" disabled={envoi} onClick={() => setMotifOuvert(false)}>Revenir</button>
            </div>
          </div>)}
        {d.question && !!d.options?.length && (
          <div className="ed-question" role="group" aria-labelledby={`ed-q-${d.id}`}>
            <p id={`ed-q-${d.id}`}>{d.question}</p>
            <div className="ed-pilules">
              {d.options.map((o) => (
                <button key={o} type="button" className="ed-pil" aria-pressed={d.reponse === o} disabled={envoi || lectureSeule}
                  onClick={() => repondre(d.reponse === o ? null : o)}>{d.reponse === o && <I n="coche" />}{o}</button>))}
            </div>
            <p className="ed-meta">Vous pouvez changer d’avis quand vous voulez.</p>
          </div>)}
        {err && <p className="ed-erreur" role="alert">{err}</p>}
      </div>
    </article>
  );
}

/** « 2 étapes faites sur 9 » et la barre (la phrase dit tout ; la barre est décorative). */
export function AvancementBesoin({ b }: { b: BesoinEspace }) {
  const f = b.progression.faites, t = b.progression.total;
  if (!t) return null;
  return <div className="ed-avance"><Avancement etats={b.demarches.map((d) => d.etat)} texte={`${f} ${f > 1 ? 'étapes faites' : 'étape faite'} sur ${t}`} /></div>;
}

/** La prochaine étape à faire (la première « à faire », sinon la première « plus tard ») : ses boutons sont visibles d'office. */
const prochaine = (b: BesoinEspace) => (b.demarches.find((d) => d.etat === 'a_faire') ?? b.demarches.find((d) => d.etat === 'plus_tard'))?.id;

/** Le guide principal : toutes ses étapes, ouvertes (maquette 11). */
export function GuidePrincipal({ b, actions, accompagnant, lectureSeule }: { b: BesoinEspace; actions: Actions; accompagnant?: string; lectureSeule?: boolean }) {
  return (
    <section className="ed-sec" aria-labelledby={`ed-b-${b.id}`}>
      <div>
        <h2 className="ed-h" id={`ed-b-${b.id}`}>{b.libelle}</h2>
        <p className="ed-chapo">{b.sous_titre ? `${b.sous_titre} ` : ''}C’est vous qui faites ; nous vous guidons.</p>
      </div>
      <AvancementBesoin b={b} />
      {b.a_savoir && <p className="ed-savoir"><I n="cadenas" /><span>{b.a_savoir}</span></p>}
      {b.demarches.map((d, i) => <Etape key={d.id} d={d} n={i + 1} actions={actions} accompagnant={accompagnant} lectureSeule={lectureSeule} active={d.id === prochaine(b)} />)}
    </section>
  );
}

const resume = (b: BesoinEspace) => {
  const c = b.demarches.filter((d) => d.etat === 'en_cours').length;
  const bl = b.demarches.filter((d) => d.etat === 'bloque').length;
  const g = b.demarches.some((d) => d.guichet) ? ', avec la carte « À montrer au guichet »' : '';
  return [`${b.progression.faites} sur ${b.progression.total}`, c ? `${c} en cours` : '', bl ? `${bl} ${bl > 1 ? 'bloquées' : 'bloquée'}` : ''].filter(Boolean).join(', ') + g;
};

/** Les autres besoins, repliés : un toucher les ouvre (maquette 11, « Vos autres démarches »). */
export function AutresDemarches({ besoins, actions, accompagnant, lectureSeule }: { besoins: BesoinEspace[]; actions: Actions; accompagnant?: string; lectureSeule?: boolean }) {
  const [ouvert, setOuvert] = useState<string | null>(() => besoins.find((b) => b.demarches.some((d) => d.etat === 'bloque'))?.id ?? null);
  if (!besoins.length) return null;
  return (
    <section className="ed-sec" aria-labelledby="ed-autres">
      <h2 className="ed-h" id="ed-autres">Vos autres démarches</h2>
      <div className="ed-autres">
        {besoins.map((b) => {
          const o = ouvert === b.id;
          return (
            <div key={b.id}>
              <button type="button" className="ed-replie" aria-expanded={o} aria-controls={`ed-r-${b.id}`} onClick={() => setOuvert(o ? null : b.id)}>
                <I n={b.demarches.some((d) => d.guichet) ? 'case' : b.a_la_maison ? 'groupe' : 'liste'} />
                <span><b>{b.libelle}</b><small>{resume(b)}</small></span>
                <I n="chevron" className="ed-chev" />
              </button>
              {o && (
                <div className="ed-replie-corps" id={`ed-r-${b.id}`}>
                  {b.sous_titre && <p className="ed-chapo" style={{ margin: 0 }}>{b.sous_titre}</p>}
                  {b.a_savoir && <p className="ed-savoir"><I n="cadenas" /><span>{b.a_savoir}</span></p>}
                  {b.demarches.map((d, i) => <Etape key={d.id} d={d} n={i + 1} actions={actions} accompagnant={accompagnant} lectureSeule={lectureSeule} active={d.id === prochaine(b)} />)}
                </div>)}
            </div>);
        })}
      </div>
    </section>
  );
}
