'use client';
/** « L'avocate de la famille » : carte de l'espace membre (jamais sur le site public) et blocs « Inclus / Prestation ». */
import { type Avocate, INCLUS, instagramUrl, PRESTATION } from './commun';
import './avocate.css';

/** Deux blocs bien distincts : ce qui est offert aux membres, et ce qui est une prestation de l'avocate. */
export function InclusPrestation({ a, titre = true }: { a?: Avocate | null; titre?: boolean }) {
  const qui = a?.affiche && a.prenom ? a.prenom : 'l’avocate de l’organisation';
  return (
    <div className="av-deux" role="group" aria-label="Ce qui est inclus, ce qui est une prestation">
      <section className="av-bloc inclus">
        <p className="av-qui">Inclus pour les membres · gratuit</p>
        {titre && <h3>Le pôle Juridique vous informe, vous conseille et vous oriente</h3>}
        <ul>{INCLUS.map((x) => <li key={x}>{x}</li>)}</ul>
      </section>
      <section className="av-bloc presta">
        <p className="av-qui">Prestation de l’avocate · sur rendez-vous</p>
        {titre && <h3>Pour être défendu, c’est avec {qui}</h3>}
        <ul>{PRESTATION.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="small" style={{ margin: 0 }}>Ses honoraires sont fixés avec vous dans une convention, avant tout engagement. L’organisation ne perçoit rien.</p>
      </section>
    </div>
  );
}

/** « Maître Afula, avocate au barreau de Paris » (sans le prénom, déjà en titre). */
export const sousTitre = (a: Avocate) => [a.nom_exercice ? `Maître ${a.nom_exercice}` : '', `avocate${a.barreau ? ` au barreau de ${a.barreau}` : ''}`].filter(Boolean).join(', ');

export function PhotoAvocate({ a, taille }: { a: Avocate; taille?: number }) {
  const st = taille ? { width: taille, height: taille } : undefined;
  if (a.affiche && a.photo_url) return <img className="av-photo" src={a.photo_url} alt={`Portrait de ${a.prenom ?? 'l’avocate'}`} style={st} />;
  return <span className="av-photo vide" aria-hidden="true" style={st}>{(a.affiche && a.prenom ? a.prenom : 'A').charAt(0)}</span>;
}

/** La carte. `demander` ouvre le formulaire (rendez-vous ou contrat à relire). */
export default function CarteAvocate({ a, demander }: { a: Avocate; demander?: (t: 'rdv' | 'contrat') => void }) {
  const nomme = a.affiche && !!a.prenom;
  const insta = instagramUrl(a.affiche ? a.instagram : null);
  return (
    <article className="av-carte" aria-labelledby="av-nom">
      <div className="av-carte-tete">
        <PhotoAvocate a={a} />
        <div>
          <p className="es-lab">L’avocate de la famille</p>
          <h3 id="av-nom" className="av-nom">{nomme ? a.prenom : 'L’avocate de l’organisation'}</h3>
          {nomme && <p className="av-titre">{sousTitre(a)}</p>}
        </div>
      </div>
      <p>{nomme ? `${a.prenom} est l’avocate de l’organisation.` : 'L’organisation a son avocate.'} Le pôle Juridique vous informe, vous conseille et vous oriente gratuitement. Pour être défendu, divorcer, faire valoir vos droits ou faire relire un contrat, prenez rendez-vous avec {nomme ? 'elle' : 'l’avocate'}.</p>
      {nomme && a.presentation && <p className="muted">{a.presentation}</p>}
      {nomme && !!a.domaines?.length && <ul className="av-domaines" aria-label="Ses domaines">{a.domaines.map((d) => <li key={d}>{d}</li>)}</ul>}
      {nomme && (a.modalites === 'creneaux' && a.creneaux ? <p><b>Rendez-vous :</b> {a.creneaux}</p> : <p><b>Rendez-vous :</b> sur demande, elle vous propose un créneau.</p>)}
      {nomme && (a.site_web || insta) && (
        <p className="av-liens">
          {a.site_web && <a href={a.site_web} target="_blank" rel="noopener noreferrer">Son site : {a.site_web.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
          {insta && <a href={insta} target="_blank" rel="noopener noreferrer">Instagram : {a.instagram?.startsWith('@') ? a.instagram : `@${a.instagram}`}</a>}
        </p>)}
      {demander && (
        <div className="av-actions">
          <button type="button" className="btn" onClick={() => demander('rdv')}>Prendre rendez-vous avec l’avocate</button>
          <button type="button" className="btn o" onClick={() => demander('contrat')}>Faire relire un contrat</button>
        </div>)}
    </article>
  );
}
