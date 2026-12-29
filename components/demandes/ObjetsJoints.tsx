'use client';
// demandes_defauts (lot A, 29/12) : ce qui part AVEC un message de la maison (demande_message_objets) — le guide de famille, une fiche
// démarche, les coordonnées d'un service. Règle du président : « je vous envoie le guide » = le guide est joint.
// Une carte sous le message (« Pièce jointe : Le guide … »), qui s'ouvre dans une feuille lisible sur téléphone. Le texte du message
// reste sans lien (lecture à voix haute) : la carte est hors du texte. Utilisé côté famille (espace) et côté accompagnant (fiche).
// Le lien public partageable et le PDF du guide viendront au lot B.
import { telHref, telLisible } from '@/lib/telephone';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GuideFamille, ObjetJoint } from '@/lib/bo/types';
import { guideFamille } from '@/lib/bo/api';
import './objets.css';

type Sb = SupabaseClient<any, any, any>;
type Fiche = { titre: string; pour_qui?: string | null; etapes?: unknown; a_garder?: string | null; lien_officiel?: string | null; source_titre?: string | null };

const MOT: Record<ObjetJoint['type'], string> = { guide: 'Guide', fiche: 'Fiche', service: 'Où aller' };

/** Les cartes d'un message (rien s'il n'a pas d'objet). */
export function ObjetsDuMessage({ sb, objets, sombre }: { sb: Sb; objets: ObjetJoint[]; sombre?: boolean }) {
  const [ouvert, setOuvert] = useState<ObjetJoint | null>(null);
  if (!objets.length) return null;
  return (
    <>
      <ul className={`oj-liste${sombre ? ' sombre' : ''}`} aria-label="Joint à ce message">
        {objets.map((o) => (
          <li key={`${o.type}:${o.ref}`}>
            <button type="button" className="oj-carte" onClick={() => setOuvert(o)}>
              <span className="oj-pic" aria-hidden="true">{o.type === 'service' ? '⌖' : '▤'}</span>
              <span className="oj-txt"><small>Pièce jointe · {MOT[o.type]}</small><b>{o.titre}</b></span>
              <span className="oj-ouvrir">Ouvrir</span>
            </button>
          </li>
        ))}
      </ul>
      {ouvert && <FeuilleObjet sb={sb} objet={ouvert} fermer={() => setOuvert(null)} />}
    </>
  );
}

/** Un seul bouton « Ouvrir » (bloc « Comment on vous accompagne », fiche accompagnant). */
export function OuvrirObjet({ sb, objet, mot = 'Ouvrir' }: { sb: Sb; objet: ObjetJoint; mot?: string }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <button type="button" className="oj-lien" onClick={() => setOuvert(true)}>{mot}</button>
      {ouvert && <FeuilleObjet sb={sb} objet={objet} fermer={() => setOuvert(false)} />}
    </>
  );
}

/** La feuille qui montre l'objet : guide (étapes, ce qu'il faut savoir), fiche (étapes, source), service (adresse, horaires). */
export function FeuilleObjet({ sb, objet, fermer }: { sb: Sb; objet: ObjetJoint; fermer: () => void }) {
  const id = useId().replace(/:/g, '');
  const ref = useRef<HTMLDivElement>(null);
  const [guide, setGuide] = useState<GuideFamille | null>(null);
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'absent'>(objet.type === 'service' ? 'ok' : 'charge');
  useEffect(() => {
    let fini = false;
    if (objet.type === 'guide') guideFamille(sb, objet.ref).then(({ data }) => { if (!fini) { setGuide(data); setEtat(data ? 'ok' : 'absent'); } });
    if (objet.type === 'fiche') sb.from('fiches_demarches').select('titre,pour_qui,etapes,a_garder,lien_officiel,source_titre').eq('cle', objet.ref).maybeSingle()
      .then(({ data }) => { if (!fini) { setFiche((data as Fiche | null) ?? null); setEtat(data ? 'ok' : 'absent'); } });
    return () => { fini = true; };
  }, [sb, objet]);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', touche);
    return () => { document.removeEventListener('keydown', touche); avant?.focus?.(); };
  }, [fermer]);
  const etapesFiche = Array.isArray(fiche?.etapes) ? (fiche!.etapes as unknown[]).map((x) => (typeof x === 'string' ? x : String((x as any)?.texte ?? (x as any)?.titre ?? ''))).filter(Boolean) : [];
  const d = objet.detail ?? {};
  // rendue dans <body> : au-dessus de l'en-tête et de la barre du bas, sans hériter des styles de la liste qui l'ouvre
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="oj-voile" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) fermer(); }}>
      <div className="oj-feuille" role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} tabIndex={-1} ref={ref}>
        <div className="oj-tete">
          <small>{MOT[objet.type]} de la maison</small>
          <button type="button" className="oj-fermer" onClick={fermer} aria-label="Fermer">×</button>
        </div>
        {etat === 'charge' && <p className="oj-meta" role="status">Ouverture…</p>}
        {etat === 'absent' && <p className="oj-meta">Ce document n’est plus disponible. Demandez-le à votre accompagnant.</p>}
        {objet.type === 'guide' && guide && (
          <article className="oj-doc">
            <h2 id={`${id}-t`}>{guide.titre}</h2>
            {guide.intro && <p className="oj-chapo">{guide.intro}</p>}
            <ol className="oj-etapes">
              {guide.etapes.map((e) => (
                <li key={e.n}>
                  <span className="oj-n" aria-hidden="true">{e.n}</span>
                  <div>
                    <h3>{e.titre}</h3>
                    {e.comment_faire && <p>{e.comment_faire}</p>}
                    {e.a_dire && <p className="oj-note"><b>À savoir : </b>{e.a_dire}</p>}
                    {e.a_noter && <p className="oj-note"><b>Rien n’est noté : </b>{e.a_noter}</p>}
                  </div>
                </li>
              ))}
            </ol>
            {guide.a_savoir && <div className="oj-encadre"><h3>Ce qu’il faut savoir</h3><p>{guide.a_savoir}</p></div>}
            <p className="oj-meta">Guide de Diémé Kunda, version {guide.version}. Il ne contient aucune information sur votre famille : vous pouvez le montrer à vos oncles et à vos anciens.</p>
          </article>
        )}
        {objet.type === 'fiche' && fiche && (
          <article className="oj-doc">
            <h2 id={`${id}-t`}>{fiche.titre}</h2>
            {fiche.pour_qui && <p className="oj-chapo">{fiche.pour_qui}</p>}
            {etapesFiche.length > 0 && <ol className="oj-etapes simple">{etapesFiche.map((t, i) => <li key={i}><span className="oj-n" aria-hidden="true">{i + 1}</span><div><p>{t}</p></div></li>)}</ol>}
            {fiche.a_garder && <div className="oj-encadre"><h3>À garder</h3><p>{fiche.a_garder}</p></div>}
            {fiche.lien_officiel && <p className="oj-meta">Source : <a href={fiche.lien_officiel} target="_blank" rel="noreferrer">{fiche.source_titre || 'le site officiel'}</a></p>}
          </article>
        )}
        {objet.type === 'service' && (
          <article className="oj-doc">
            <h2 id={`${id}-t`}>{d.nom || objet.titre}</h2>
            <dl className="oj-service">
              {d.adresse && <><dt>Adresse</dt><dd>{d.adresse}</dd></>}
              {d.horaires && <><dt>Horaires</dt><dd>{d.horaires}</dd></>}
              {d.telephone && <><dt>Téléphone</dt><dd><a href={telHref(d.telephone)}>{telLisible(d.telephone)}</a></dd></>}
              {d.a_apporter && d.a_apporter.length > 0 && <><dt>À apporter</dt><dd><ul>{d.a_apporter.map((x) => <li key={x}>{x}</li>)}</ul></dd></>}
              {d.site && <><dt>Site</dt><dd><a href={d.site} target="_blank" rel="noreferrer">{d.site.replace(/^https?:\/\//, '')}</a></dd></>}
            </dl>
          </article>
        )}
        <div className="oj-pied"><button type="button" className="oj-btn" onClick={fermer}>Fermer</button></div>
      </div>
    </div>,
    document.body,
  );
}
