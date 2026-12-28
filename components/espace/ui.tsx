'use client';
/**
 * Briques V9 de l'espace membre : « À la une » au doigt, état vide, avatar teinté.
 * Aucune donnée nouvelle : ces composants affichent ce que les écrans lisent déjà.
 * Règle du président (27-28/12) : pas d'illustration fabriquée ; « À la une » montre le même visuel que la page
 * Actualités (affiche validée, sinon vraie photo, sinon visuel de marque) et seulement les contenus mis à la une.
 */
import { useEffect, useRef, useState } from 'react';
import { nomCourt, usePolesCouleurs, type R } from '@/components/activites/commun';
import { lienActu, trierUne, type Actu } from '@/components/actualites/actualites';
import { AfficheCadre, afficheValidee } from '@/components/affiches/Affiche';
import VisuelMarque from '@/components/VisuelMarque';
import { Avatar as AvatarPhoto } from '@/components/famille/Photo';
import { initialesDe, Picto, teinteDe } from './base';

/** Avatar rond : photo s'il y en a une (lue par lien signé), sinon les initiales dans la teinte de la personne. */
export function AvatarV9({ id, prenom, nom, photo, taille = '', alt }: { id?: string | null; prenom?: string | null; nom?: string | null; photo?: string | null; taille?: '' | 's' | 'l' | 'xl'; alt?: string }) {
  return (
    <span className={`av ${taille}`.trim()} data-t={teinteDe(id ?? `${prenom} ${nom}`)} aria-hidden={alt ? undefined : true}>
      <AvatarPhoto photo={photo} initiales={initialesDe(prenom, nom)} className="av-dedans" alt={alt} />
    </span>
  );
}

/** État vide : dit quoi faire et donne le bouton. */
export function Vide({ icone = 'feuille', titre, texte, action, actionLibelle }: { icone?: string; titre: string; texte?: React.ReactNode; action?: () => void; actionLibelle?: string }) {
  return (
    <div className="vide">
      <span className="rond" aria-hidden="true"><Picto n={icone} /></span>
      <h3>{titre}</h3>
      {texte && <p>{texte}</p>}
      {action && actionLibelle && <button type="button" className="btn" onClick={action}>{actionLibelle}</button>}
    </div>
  );
}

/** « À la une » de l'accueil membre : cartes nuit qui défilent au doigt (jamais seules), points de position,
 *  « Mis en avant par le pôle … ». Même fil que le site (lireActualites), mêmes actions. */
export function UneEspace({ liste, ouvrirEvenement, ouvrirOffre, ouvrirAnnonce }: { liste: Actu[] | null; ouvrirEvenement: (e: R) => void; ouvrirOffre?: (o: R) => void; ouvrirAnnonce?: (a: R) => void }) {
  const poles = usePolesCouleurs();
  const piste = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const une = trierUne(liste ?? []);
  // Seulement les contenus mis « à la une » : la liste « Les nouvelles de la maison » (sansUne) montre le reste, sans doublon.
  const vus = une.slice(0, 8);
  useEffect(() => {
    const el = piste.current; if (!el) return;
    const surScroll = () => { const w = (el.children[0] as HTMLElement | undefined)?.offsetWidth || 1; setI(Math.round(el.scrollLeft / (w + 12))); };
    el.addEventListener('scroll', surScroll, { passive: true });
    return () => el.removeEventListener('scroll', surScroll);
  }, [vus.length]);
  if (!liste || !vus.length) return null;
  const aller = (k: number) => {
    const el = piste.current; const c = el?.children[k] as HTMLElement | undefined;
    if (el && c) el.scrollTo({ left: c.offsetLeft - el.offsetLeft, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setI(k);
  };
  return (
    <section className="une-zone" aria-labelledby="t-une">
      <div className="section-tete"><h2 id="t-une">À la une</h2></div>
      <div className="une-piste" ref={piste}>
        {vus.map((it, k) => {
          const pole = poles.find((p) => p.id === it.pole);
          const l = lienActu(it);
          const action = it.genre === 'evenement' ? { t: 'Voir et s’inscrire', f: () => ouvrirEvenement(it.src) }
            : it.genre === 'offre' && ouvrirOffre ? { t: 'Voir l’offre', f: () => ouvrirOffre(it.src) }
              : !l && it.genre === 'annonce' && ouvrirAnnonce ? { t: 'Lire l’annonce', f: () => ouvrirAnnonce(it.src) } : null;
          return (
            <article key={it.cle} className="une avec-photo" aria-label={`${k + 1} sur ${vus.length} : ${it.titre}`}>
              {/* Même visuel que la page Actualités : affiche validée (entière, centrée sur sa couleur, comme les cartes d'activité), sinon vraie photo, sinon visuel de marque ; tous en 180 px */}
              {it.genre === 'evenement' && afficheValidee(it.src) ? <div className="une-affiche"><AfficheCadre e={it.src as any} /></div>
                : it.image ? <img src={it.image} alt="" loading={k ? 'lazy' : 'eager'} decoding="async" />
                  : <div className="une-marque"><VisuelMarque pole={pole ? nomCourt(pole.nom) : null} couleur={pole?.couleur} date={it.quand} demo={it.demo} /></div>}
              <div className="une-corps">
                <p className="une-par">{pole ? `Mis en avant par le pôle ${nomCourt(pole.nom)}` : 'Mis en avant par la maison'}</p>
                <h3>{it.titre}</h3>
                {it.quand && <p className="une-quand"><Picto n="calendrier" />{it.quand}{it.lieu ? `, ${it.lieu}` : ''}</p>}
                {action ? <button type="button" className="btn cr sm" onClick={action.f}>{action.t}</button>
                  : l ? <a className="btn cr sm" href={l.href} {...(l.externe ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{l.libelle}{l.externe && <span className="sr"> (nouvel onglet)</span>}</a> : null}
              </div>
            </article>);
        })}
      </div>
      {vus.length > 1 && (
        <div className="une-points" role="group" aria-label="Choisir une actualité">
          {vus.map((it, k) => <button key={it.cle} type="button" aria-label={`Actualité ${k + 1} : ${it.titre}`} aria-current={k === i ? 'true' : undefined} onClick={() => aller(k)} />)}
        </div>)}
    </section>
  );
}
