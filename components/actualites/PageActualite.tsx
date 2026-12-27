'use client';
/**
 * Page d'actualité (accueil public, espace membre, /actualites) : tout ce que la maison diffuse, au-delà des activités :
 * annonces, bons plans et offres mis en avant par les pôles. Filtres par rubrique, « À la une » en tête.
 * Le carrousel « À la une » (FilActualite) et cette liste lisent le même fil (une seule lecture, passée par `liste`).
 */
import { useEffect, useMemo, useState } from 'react';
import { usePolesCouleurs, nomCourt, type R } from '@/components/activites/commun';
import { domaineDe } from '@/lib/liens';
import { lienActu, lireActualites, nomRubriqueFil, RUBRIQUES_FIL, trierFil, type Actu, type RubriqueFil } from './actualites';
import './actualites.css';

export default function PageActualite({ publicSeul, liste: fournie, limite, titre = 'Les nouvelles de la maison', sousTitre, toutVoir,
  ouvrirEvenement, ouvrirOffre, exclure = [], niveau = 2, filtres = true, rubriqueInitiale, surRubrique, sansUne = false }: {
  publicSeul: boolean; liste?: Actu[] | null; limite?: number; titre?: string; sousTitre?: string;
  /** Lien ou geste « Toutes les actualités » (affiché quand la liste est coupée) */
  toutVoir?: { href?: string; onClick?: () => void; libelle?: string };
  ouvrirEvenement?: (e: R) => void; ouvrirOffre?: (o: R) => void; exclure?: string[]; niveau?: 1 | 2; filtres?: boolean;
  rubriqueInitiale?: RubriqueFil | 'tout'; surRubrique?: (r: RubriqueFil | 'tout') => void;
  /** Le carrousel « À la une » est juste au-dessus : ne pas répéter ses contenus */
  sansUne?: boolean;
}) {
  const poles = usePolesCouleurs();
  const [lu, setLu] = useState<Actu[] | null>(null);
  const [rub, choisir] = useState<RubriqueFil | 'tout'>(rubriqueInitiale ?? 'tout');
  const setRub = (r: RubriqueFil | 'tout') => { choisir(r); surRubrique?.(r); };
  useEffect(() => { if (fournie === undefined) lireActualites(publicSeul).then(setLu).catch(() => setLu([])); }, [publicSeul, fournie]);
  const brut = fournie !== undefined ? fournie : lu;
  const tous = useMemo(() => trierFil((brut ?? []).filter((x) => !(x.genre === 'evenement' && exclure.includes(x.slug ?? '')) && !(sansUne && x.une))), [brut, exclure, sansUne]);
  const presentes = RUBRIQUES_FIL.filter(([k]) => tous.some((x) => x.rubrique === k));
  const vus = tous.filter((x) => rub === 'tout' || x.rubrique === rub);
  const coupes = limite ? vus.slice(0, limite) : vus;
  const H = niveau === 1 ? 'h1' : 'h2';
  // Tout est déjà dans « À la une » juste au-dessus : rien à répéter, seul le lien vers toutes les actualités reste
  if (sansUne && brut !== null && tous.length === 0) return toutVoir ? (toutVoir.href ? <a className="btn o pa-tout" href={toutVoir.href}>{toutVoir.libelle ?? 'Toutes les actualités'}</a> : <button type="button" className="btn o pa-tout" onClick={toutVoir.onClick}>{toutVoir.libelle ?? 'Toutes les actualités'}</button>) : null;

  return (
    <section className="pa" aria-labelledby="pa-titre">
      <div className="pa-tete">
        <H id="pa-titre" className="pa-titre" tabIndex={-1}>{titre}</H>
        {sousTitre && <p className="pa-sous">{sousTitre}</p>}
      </div>
      {filtres && presentes.length > 1 && (
        <div className="pa-rubs" role="group" aria-label="Choisir une rubrique">
          <button type="button" aria-pressed={rub === 'tout'} onClick={() => setRub('tout')}>Tout</button>
          {presentes.map(([k, t]) => <button key={k} type="button" aria-pressed={rub === k} onClick={() => setRub(k)}>{t}</button>)}
        </div>
      )}
      {brut === null ? (
        <ul className="pa-liste" aria-busy="true" aria-label="Chargement des actualités">
          {[0, 1, 2].map((k) => <li key={k} className="pa-squel" aria-hidden="true"><span /><span /></li>)}
        </ul>
      ) : coupes.length === 0 ? (
        <p className="pa-vide">{rub === 'tout' ? 'Rien de nouveau pour le moment. Les pôles publient ici leurs nouvelles, leurs bons plans et leurs rendez-vous.' : 'Rien pour le moment dans cette rubrique.'}</p>
      ) : (
        <ul className="pa-liste">
          {coupes.map((x) => {
            const pole = poles.find((p) => p.id === x.pole);
            const l = lienActu(x);
            const contenu = (
              <>
                {x.image ? <img className="pa-img" src={x.image} alt="" loading="lazy" decoding="async" /> : <span className={`pa-pastille r-${x.rubrique}`} aria-hidden="true" />}
                <span className="pa-txt">
                  <span className="pa-meta">
                    {x.demo && <span className="etq-demo">Démo</span>}
                    {x.une && <span className="pa-une">À la une</span>}
                    <span className={`pa-rub r-${x.rubrique}`}>{nomRubriqueFil(x.rubrique)}</span>
                    {x.quand && <span>{x.quand}</span>}
                    {pole && <span>{nomCourt(pole.nom)}</span>}
                    {x.membres && !publicSeul && <span className="pa-membres">Membres</span>}
                  </span>
                  <b className="pa-t">{x.titre}</b>
                  {x.texte && <span className="pa-texte">{x.texte}</span>}
                  {l?.externe && <span className="pa-domaine" title={l.href}>Ouvre : {domaineDe(l.href)}</span>}
                  {x.genre === 'ressource' && x.src.gratuit && <span className="pa-gratuit">Gratuit</span>}
                </span>
                <i className="pa-fleche" aria-hidden="true">{l?.externe ? '↗' : '›'}</i>
              </>
            );
            const geste = x.genre === 'evenement' && ouvrirEvenement ? () => ouvrirEvenement(x.src)
              : x.genre === 'offre' && ouvrirOffre ? () => ouvrirOffre(x.src) : null;
            return (
              <li key={x.cle}>
                {geste ? <button type="button" className="pa-carte" onClick={geste}>{contenu}</button>
                  : l ? <a className="pa-carte" href={l.href} {...(l.externe ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{contenu}{l.externe && <span className="sr"> (s’ouvre dans un nouvel onglet)</span>}</a>
                  : <div className="pa-carte sans-lien">{contenu}</div>}
              </li>
            );
          })}
        </ul>
      )}
      {toutVoir && (
        toutVoir.href ? <a className="btn o pa-tout" href={toutVoir.href}>{toutVoir.libelle ?? 'Toutes les actualités'}</a>
          : <button type="button" className="btn o pa-tout" onClick={toutVoir.onClick}>{toutVoir.libelle ?? 'Toutes les actualités'}</button>
      )}
    </section>
  );
}
