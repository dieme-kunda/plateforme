'use client';
/**
 * Cartes d'actualité du site public (V9) : « À la une » en Nuit, cartes de l'accueil, rangées de /actualites.
 * Règle du président (V9.2) : seulement la vraie photo du contenu ; sans photo, la carte reste typographique
 * (type, pôle, titre, date). Jamais d'affiche fabriquée ni d'image de remplacement.
 * Chaque carte dit quel pôle l'a mise en avant, jamais un prénom.
 */
import Icone from '@/components/site/Icone';
import type { PoleInfo } from '@/components/activites/commun';
import { lienActu, type Actu, type RubriqueFil } from './actualites';
import { mesurer } from '@/lib/mesure';

const TYPE: Record<RubriqueFil, string> = {
  evenement: 'Événement', cours: 'Cours', information: 'Information', carnet: 'Nouvelle de la famille',
  appel: 'Appel aux dons', ressource: 'Aide et bon plan', offre: 'Offre et stage',
};
export const typeActu = (r: RubriqueFil) => TYPE[r] ?? 'Information';
/** « Juridique & Protection des familles » → « Juridique » : le nom court d'usage. */
export const poleCourt = (nom?: string) => (nom ?? '').split(/,| & | et /)[0].trim();

export type Gestes = { ouvrirEvenement?: (e: Record<string, any>) => void; ouvrirOffre?: (o: Record<string, any>) => void };

/** Ce que fait la carte quand on la touche : bouton (activité, offre) ou lien. null : carte sans suite. */
function action(x: Actu, g: Gestes): { onClick?: () => void; href?: string; externe?: boolean; libelle: string } | null {
  if (x.genre === 'evenement' && g.ouvrirEvenement) return { onClick: () => g.ouvrirEvenement!(x.src), libelle: x.slug === 'forum-2027' ? 'Voir le programme' : 'Voir et s’inscrire' };
  if (x.genre === 'offre') return g.ouvrirOffre ? { onClick: () => g.ouvrirOffre!(x.src), libelle: 'Voir l’offre' } : null;
  const l = lienActu(x);
  return l ? { href: l.href, externe: l.externe, libelle: l.libelle } : null;
}

function Declencheur({ a, className, children, suivi }: { a: NonNullable<ReturnType<typeof action>>; className?: string; children: React.ReactNode; suivi?: () => void }) {
  if (a.onClick) return <button type="button" className={className} onClick={() => { suivi?.(); a.onClick!(); }}>{children}</button>;
  return (
    <a className={className} href={a.href} onClick={suivi} {...(a.externe ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {children}{a.externe && <span className="sr"> (s’ouvre dans un nouvel onglet)</span>}
    </a>
  );
}

function Type({ x, pole, membres }: { x: Actu; pole?: PoleInfo; membres: boolean }) {
  return (
    <p className="type">
      <span className="etq">{typeActu(x.rubrique)}</span>
      {pole && <span>{`Pôle ${poleCourt(pole.nom)}`}</span>}
      {membres && <span className="etq att">Réservé aux membres</span>}
    </p>
  );
}

function Quand({ x }: { x: Actu }) {
  if (!x.quand) return null;
  return <p className="quand"><Icone n={x.genre === 'evenement' ? 'calendrier' : 'horloge'} />{x.quand}{x.genre === 'evenement' && x.lieu ? `, ${x.lieu}` : ''}</p>;
}

/** Carte « À la une » (Nuit) ou carte simple de l'accueil. */
export function CarteActu({ x, pole, une = false, membres, gestes, titre: Titre = 'h3' }: { x: Actu; pole?: PoleInfo; une?: boolean; membres: boolean; gestes: Gestes; titre?: 'h2' | 'h3' }) {
  const a = action(x, gestes);
  return (
    <article className={`actu${une ? ' alaune' : ''}${x.image ? '' : ' sans-img'}${a && !une ? ' cliquable' : ''}`}>
      {x.image && <img className="visuel" src={x.image} alt="" loading={une ? 'eager' : 'lazy'} decoding="async" />}
      <div className="corps">
        <Type x={x} pole={pole} membres={membres} />
        <Titre className="titre">{a && !une ? <Declencheur a={a} className="lien-carte">{x.titre}</Declencheur> : x.titre}</Titre>
        {x.texte && <p className="resume">{x.texte}</p>}
        <Quand x={x} />
        {a && une && <Declencheur a={a} className="btn clair" suivi={() => mesurer(x.genre === 'evenement' ? 'evenement' : 'publication', x.id, 'une')}>{a.libelle}</Declencheur>}
      </div>
    </article>
  );
}

/** Rangée de la page /actualites : visuel 220 px s'il y a une vraie photo, sinon texte seul. */
export function LigneActu({ x, pole, membres, gestes }: { x: Actu; pole?: PoleInfo; membres: boolean; gestes: Gestes }) {
  const a = action(x, gestes);
  return (
    <article className={`ligne-actu${x.image ? '' : ' sans-img'}${a ? ' cliquable' : ''}`}>
      {x.image && <img className="visuel" src={x.image} alt="" loading="lazy" decoding="async" />}
      <div className="corps">
        <Type x={x} pole={pole} membres={membres} />
        <h3 className="titre">{a ? <Declencheur a={a} className="lien-carte">{x.titre}</Declencheur> : x.titre}</h3>
        {x.texte && <p className="resume">{x.texte}</p>}
        <div className="bas">
          <Quand x={x} />
          {a && <span className="lire" aria-hidden="true">{a.libelle}</span>}
        </div>
      </div>
    </article>
  );
}

/** Squelette à la forme des cartes (lueur coupée si mouvement réduit). */
export function SqueletteActus({ n = 3, ligne = false }: { n?: number; ligne?: boolean }) {
  return (
    <div className={ligne ? 'liste-actus' : 'actus'} aria-busy="true" aria-label="Chargement des actualités">
      {Array.from({ length: n }, (_, k) => <div key={k} className={`squelette${ligne ? ' ligne' : ''}`} aria-hidden="true"><span /><span /><span /></div>)}
    </div>
  );
}
