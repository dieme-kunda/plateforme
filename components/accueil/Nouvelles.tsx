'use client';
// Nouvelles (onglet 2 de l'accueil, maquette 03) : une seule liste. D'abord « À la une » (3 au plus, ordre de la Communication, l'affiche
// validée, sinon la vraie photo, sinon le visuel de marque), puis tout le reste, du plus récent au plus ancien. 5 filtres simples.
// Plus de carrousel, plus de bloc « Pour vous » au milieu (c'est un filtre), 2 étiquettes au plus par carte. « Organiser la une » est
// dans le back-office (Activités et annonces) : un lien discret reste pour les pôles.
import { mesurer } from '@/lib/mesure';
import { useMemo, useState } from 'react';
import { construireFil, etiquettes, filtrer, FILTRES, libelleType, quandMots, trierNouvelles } from '@/lib/fil/regles';
import type { ElementFil, Filtre } from '@/lib/fil/types';
import { type Aller, Picto, type R } from '@/components/espace/base';
import { usePolesCouleurs, nomCourt } from '@/components/activites/commun';
import { domaineDe } from '@/lib/liens';
import { AfficheCadre, afficheValidee } from '@/components/affiches/Affiche';
import { BoutonFeliciter, PileAvatars, Vignette, geste, heure, jourMois, jourSemaine, listeMots, useFil } from './commun';

export default function Nouvelles({ aller, ouvrirActivite, equipe, filtreInitial }: { aller: Aller; ouvrirActivite: (slug: string) => void; equipe: boolean; filtreInitial?: Filtre }) {
  const s = useFil();
  const poles = usePolesCouleurs();
  const [filtre, setFiltre] = useState<Filtre>(filtreInitial && FILTRES.some(([k]) => k === filtreInitial) ? filtreInitial : 'tout');
  const now = s?.maintenant || Date.now();
  const { une, reste } = useMemo(() => (s ? trierNouvelles(construireFil(s), now) : { une: [], reste: [] }), [s, now]);
  const uneVue = filtrer(une, filtre);
  const resteVu = filtrer(reste, filtre);
  const pole = (id?: string | null) => poles.find((q) => q.id === id);

  return (
    <div className="ac">
      <h1 className="ac-titre-page">Les nouvelles de la maison</h1>
      <p className="ac-sous">Tout ce que la maison publie, le plus récent en haut.</p>
      <div className="ac-filtres" role="group" aria-label="Filtrer les nouvelles">
        {FILTRES.map(([k, l]) => <button key={k} type="button" aria-pressed={filtre === k} onClick={() => setFiltre(k)}>{l}</button>)}
      </div>
      {s === null ? <div className="ac-squel" style={{ marginTop: 24, height: 220 }} aria-busy="true" aria-label="Chargement des nouvelles" /> : (<>
        {uneVue.length > 0 && (
          <section aria-labelledby="ac-t-alaune">
            <h2 className="ac-sec" id="ac-t-alaune">À la une</h2>
            <ul className="ac-grandes">
              {uneVue.map((x) => <li key={x.cle} data-cle={x.cle}><Grande x={x} now={now} couleur={pole(x.pole)?.couleur} nomPole={pole(x.pole) ? nomCourt(pole(x.pole)!.nom).split(' & ')[0] : null} aller={aller} ouvrirActivite={ouvrirActivite} /></li>)}
            </ul>
          </section>)}
        <section aria-labelledby="ac-t-recent">
          <h2 className="ac-sec" id="ac-t-recent">{uneVue.length ? 'Plus récent' : filtre === 'tout' ? 'Le plus récent' : FILTRES.find(([k]) => k === filtre)?.[1]}</h2>
          {resteVu.length ? (
            <ul className="ac-fil">
              {resteVu.map((x) => <Ligne key={x.cle} x={x} now={now} couleur={pole(x.pole)?.couleur} aller={aller} ouvrirActivite={ouvrirActivite} />)}
            </ul>
          ) : <p className="ac-vide">{filtre === 'tout' ? 'Rien de nouveau pour le moment. Les pôles publient ici leurs nouvelles, leurs bons plans et leurs rendez-vous.' : 'Rien pour le moment avec ce filtre.'}</p>}
          {resteVu.length > 0 && <p className="ac-fin">Vous avez tout vu depuis un mois.</p>}
        </section>
      </>)}
      {equipe && <p className="ac-organiser"><a className="lien" href="/admin#une">Organiser la une</a></p>}
    </div>
  );
}

/** Une grande carte « À la une ». */
function Grande({ x, now, couleur, nomPole, aller, ouvrirActivite }: { x: ElementFil; now: number; couleur?: string; nomPole: string | null; aller: Aller; ouvrirActivite: (slug: string) => void }) {
  const g = geste(x, aller, ouvrirActivite);
  const src = (x.ref.src ?? {}) as R;
  // L'affiche validée par la Communication, sinon la vraie photo, sinon le visuel de marque (jamais d'illustration fabriquée)
  const affiche = x.type === 'activite' && afficheValidee(src)
    ? <div className="ac-affiche af" aria-hidden="true"><AfficheCadre e={src as never} />{x.demo && <span className="ac-etq demo coin">Démo</span>}</div>
    : x.image
    ? <div className="ac-affiche photo"><img className="photo" src={x.image} alt="" loading="lazy" decoding="async" />{x.demo && <span className="ac-etq demo coin">Démo</span>}</div>
    : (
      <div className="ac-affiche" style={{ ['--pole' as string]: couleur ?? '#A9824F' }} aria-hidden="true">
        <img className="mono" src="/img/monogramme-96.webp" alt="" /><span className="marque">Diémé Kunda</span>
        {x.demo && <span className="ac-etq demo coin">Démo</span>}
        <span className="gros">{x.date ? jourMois(x.date) : libelleType(x)}</span><span className="fil" />
        {nomPole && <span className="d">Pôle {nomPole}</span>}
      </div>);
  const libGeste = x.type === 'activite' ? (x.inscrit ? 'Voir mon billet' : x.demo ? 'Voir' : 'Voir et s’inscrire')
    : x.type === 'ressource' ? (x.lien && /^https:/i.test(x.lien) ? 'Voir le site' : 'Voir') : x.type === 'offre' ? 'Voir l’offre' : 'Lire la suite';
  return (
    <article className="ac-grande" aria-labelledby={`ac-g-${x.cle}`}>
      {affiche}
      <div className="corps">
        <p className="ac-meta">{x.inscrit && <span className="ac-etq ok">Vous êtes inscrit</span>}<span className="type">{x.demo ? 'Démo' : libelleType(x)}</span>
          {x.type === 'activite' && x.date ? `, ${jourSemaine(x.date).toLowerCase()} ${jourMois(x.date)} à ${heure(x.date)}${x.lieu ? `, ${x.lieu}` : ''}` : `, ${quandMots(x.publieLe, now)}`}</p>
        <h3 id={`ac-g-${x.cle}`}>{x.titre}</h3>
        {x.texte && <p>{x.texte}</p>}
        {x.type === 'ressource' && x.lien && /^https:/i.test(x.lien) && <p className="ac-meta">Ouvre : {domaineDe(x.lien)}</p>}
        {g && <div className="actions"><button type="button" className="btn" onClick={() => { if (src.id && (x.type === 'activite' || x.type === 'annonce')) mesurer(x.type === 'activite' ? 'evenement' : 'publication', String(src.id), 'une'); g(); }}>{libGeste}<span className="sr"> : {x.titre}</span></button></div>}
      </div>
    </article>
  );
}

/** Une ligne du fil : vignette, 2 étiquettes, titre, une phrase, et le geste de la chose (Je serai présent, Féliciter, Les voir). */
function Ligne({ x, now, couleur, aller, ouvrirActivite }: { x: ElementFil; now: number; couleur?: string; aller: Aller; ouvrirActivite: (slug: string) => void }) {
  const g = geste(x, aller, ouvrirActivite);
  const [e1, e2] = etiquettes(x, now);
  const titre = x.type === 'arrivees' ? `${listeMots(((x.ref.arrivees ?? []) as R[]).slice(0, 3).map((r) => r.prenom).filter(Boolean))}${(x.ref.arrivees ?? []).length > 3 ? ' et d’autres' : ''} ${(x.ref.arrivees ?? []).length > 1 ? 'ont' : 'a'} rejoint la maison` : x.titre;
  const texte = x.type === 'arrivees' ? 'Faites-leur coucou, ou écrivez-leur.' : x.type === 'ressource' && x.pourMoi && x.ref.organisme ? `${x.texte ?? ''}`.trim() || x.ref.organisme : x.texte;
  return (
    <li data-cle={x.cle}>
      {x.type === 'arrivees' ? <PileAvatars liste={x.ref.arrivees ?? []} /> : <Vignette x={x} couleur={couleur} />}
      <div className="ac-txt">
        <p className="ac-meta">{e1 === 'Démo' ? <span className="ac-etq demo">Démo</span> : <span className="type">{e1}</span>}{e2 ? `${e1 === 'Démo' ? '' : ', '}${e2}` : ''}{x.pourMoi && x.type === 'ressource' ? ', envoyé pour vous' : ''}</p>
        {g ? <button type="button" className="ac-titre-lien" onClick={g}>{titre}</button> : <b>{titre}</b>}
        {texte && <span className="r">{texte}</span>}
        {x.type === 'deuil' && <div className="actions"><button type="button" className="btn o sm" onClick={() => aller('deuil', { deuil: x.ref.deuil })}>Je serai présent<span className="sr"> : {x.titre}</span></button></div>}
        {x.type === 'bonne_nouvelle' && <div className="actions"><BoutonFeliciter x={x} /></div>}
        {x.type === 'arrivees' && <div className="actions"><button type="button" className="btn o sm" onClick={() => aller('accueil', { arrivees: true })}>Les voir</button></div>}
      </div>
      {g && x.type !== 'arrivees' && <Picto n="chevron" className="ac-chev" />}
    </li>
  );
}
