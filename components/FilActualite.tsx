'use client';
// Fil « À la une » : bannière des contenus mis en avant sur l'accueil (annonces, activités, bons plans, offres),
// dans l'ordre fixé par la Communication, complétée par les prochaines activités et les dernières nouvelles.
// WCAG 2.2.2 : jamais de défilement automatique sur un téléphone ; ailleurs, avance toutes les 7 s, s'arrête au survol,
// au focus, au toucher, et pour de bon dès qu'on touche ou qu'on appuie sur « Pause » ; rien si animations réduites.
import Affiche, { COULEURS, afficheValidee } from '@/components/affiches/Affiche';
import { useCallback, useEffect, useRef, useState } from 'react';
import { nomCourt, usePolesCouleurs, type R } from '@/components/activites/commun';
import VisuelMarque from '@/components/VisuelMarque';
import { lienActu, lireActualites, nomRubriqueFil, trierFil, trierUne, type Actu } from '@/components/actualites/actualites';
import '@/components/actualites/actualites.css';

// Illustration par défaut selon le pôle (quand le contenu n'a pas de photo)
// Règle du président (27/12, 12 h 01) : images réelles uniquement (la vraie photo de l'activité ou de la nouvelle).
// Jamais d'image d'illustration : sans photo, la carte reste typographique, sur la couleur du pôle.

export default function FilActualite({ publicSeul, ouvrirEvenement, ouvrirAnnonce, ouvrirOffre, titre = 'À la une', exclure = [], liste: fournie }: {
  publicSeul: boolean; ouvrirEvenement: (e: R) => void; ouvrirAnnonce?: (a: R) => void; ouvrirOffre?: (o: R) => void;
  titre?: string; exclure?: string[];
  /** Fil déjà lu par le parent (évite une deuxième lecture) */
  liste?: Actu[] | null;
}) {
  const poles = usePolesCouleurs();
  const [lu, setLu] = useState<Actu[] | null>(null);
  const [i, setI] = useState(0);
  const [arret, setArret] = useState(false);      // pause demandée (bouton, toucher) : définitive jusqu'au prochain chargement
  const piste = useRef<HTMLDivElement>(null);
  const survol = useRef(false);

  useEffect(() => { if (fournie === undefined) lireActualites(publicSeul).then(setLu).catch(() => setLu([])); }, [publicSeul, fournie]);
  const brut = fournie !== undefined ? fournie : lu;
  const filtre = (brut ?? []).filter((x) => !(x.genre === 'evenement' && exclure.includes(x.slug ?? '')));
  const une = trierUne(filtre);
  // Au moins trois cartes : on complète avec le reste du fil (activités proches, nouvelles récentes)
  const vus = une.length >= 3 ? une.slice(0, 12) : [...une, ...trierFil(filtre).filter((x) => !x.une)].slice(0, 10);

  const aller = useCallback((n: number) => {
    const el = piste.current; if (!el || !vus.length) return;
    const k = (n + vus.length) % vus.length;
    const carte = el.children[k] as HTMLElement | undefined;
    if (carte) el.scrollTo({ left: carte.offsetLeft - el.offsetLeft, behavior: 'smooth' });
    setI(k);
  }, [vus.length]);

  // Suivre la carte visible quand on fait défiler au doigt
  useEffect(() => {
    const el = piste.current; if (!el) return;
    const surScroll = () => {
      const w = (el.children[0] as HTMLElement | undefined)?.offsetWidth || 1;
      setI(Math.round(el.scrollLeft / (w + 16)));
    };
    el.addEventListener('scroll', surScroll, { passive: true });
    return () => el.removeEventListener('scroll', surScroll);
  }, [vus.length]);

  // Avance seule : jamais sur un écran tactile, jamais si animations réduites, jamais après une pause
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    setAuto(!matchMedia('(pointer: coarse)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);
  useEffect(() => {
    if (!auto || arret || vus.length < 2) return;
    const t = setInterval(() => { if (!survol.current && document.visibilityState === 'visible') aller(i + 1); }, 7000);
    return () => clearInterval(t);
  }, [auto, arret, vus.length, i, aller]);

  if (!brut || !vus.length) return null;
  const arreter = () => setArret(true);
  return (
    <section className="fil" aria-roledescription="carrousel" aria-label={titre}
      onMouseEnter={() => { survol.current = true; }} onMouseLeave={() => { survol.current = false; }}
      onFocusCapture={() => { survol.current = true; }} onBlurCapture={() => { survol.current = false; }}
      onTouchStart={arreter} onPointerDown={(e) => { if (e.pointerType !== 'mouse') arreter(); }}>
      <div className="fil-tete">
        <h2 className="fil-titre">{titre}</h2>
        {vus.length > 1 && (
          <div className="fil-fleches">
            {auto && (
              <button type="button" className="fil-pause" onClick={() => setArret(!arret)}
                aria-label={arret ? 'Reprendre le défilement' : 'Mettre en pause le défilement'} aria-pressed={arret}>
                <span aria-hidden="true">{arret ? '▶' : '❚❚'}</span>
              </button>)}
            <button type="button" onClick={() => { arreter(); aller(i - 1); }} aria-label="Actualité précédente">‹</button>
            <button type="button" onClick={() => { arreter(); aller(i + 1); }} aria-label="Actualité suivante">›</button>
          </div>
        )}
      </div>
      <div className="fil-piste" ref={piste}>
        {vus.map((it, k) => {
          const pole = poles.find((p) => p.id === it.pole);
          const coul = pole?.couleur || '#1B283B';
          const affiche = it.genre === 'evenement' && afficheValidee(it.src);
          const l = lienActu(it);
          const bouton = it.genre === 'evenement'
            ? <button type="button" className="btn cr" onClick={() => ouvrirEvenement(it.src)}>Voir et s’inscrire</button>
            : it.genre === 'offre'
              ? (ouvrirOffre ? <button type="button" className="btn cr" onClick={() => ouvrirOffre(it.src)}>Voir l’offre</button> : null)
              : l ? <a className="btn cr" href={l.href} {...(l.externe ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{l.libelle}{l.externe && <span className="sr"> (nouvel onglet)</span>}</a>
                : it.genre === 'annonce' && ouvrirAnnonce ? <button type="button" className="btn cr" onClick={() => ouvrirAnnonce(it.src)}>Lire l’annonce</button> : null;
          return (
            <article key={it.cle} className={`fil-carte fil-${it.genre}${affiche ? ' avec-affiche' : it.image ? ' avec-image' : ' illus avec-marque'}`}
              style={{ ['--fc' as any]: affiche ? COULEURS[it.src.affiche.couleur % COULEURS.length] : coul }}
              aria-roledescription="diapositive" aria-label={`${k + 1} sur ${vus.length}`}>
              {affiche ? <div className="fil-affiche"><Affiche a={it.src.affiche} e={it.src as any} /></div>
                : it.image ? <img className="fil-img" src={it.image} alt="" loading={k ? 'lazy' : 'eager'} decoding="async" />
                  : <VisuelMarque pole={pole ? nomCourt(pole.nom) : null} couleur={pole?.couleur} date={it.quand} demo={it.demo} />}
              <div className="fil-voile" aria-hidden="true" />
              <div className="fil-corps">
                <div className="fil-etiquettes">
                  {it.demo && <span className="fil-demo">Démo</span>}
                  {it.une && <span className="fil-une">À la une</span>}
                  <span className="fil-genre">{nomRubriqueFil(it.rubrique)}</span>
                  {pole && <span className="fil-pole">{nomCourt(pole.nom)}</span>}
                  {it.membres && !publicSeul && <span className="fil-pole">Membres</span>}
                </div>
                {it.quand && <p className="fil-quand">{it.quand}{it.lieu ? ` · ${it.lieu}` : ''}</p>}
                <h3>{it.titre}</h3>
                {it.texte && <p className="fil-texte">{it.texte}</p>}
                {bouton}
              </div>
            </article>
          );
        })}
      </div>
      {vus.length > 1 && (
        <div className="fil-points" role="group" aria-label="Choisir une actualité">
          {vus.map((it, k) => <button key={it.cle} type="button" aria-label={`Actualité ${k + 1} : ${it.titre}`} aria-current={k === i ? 'true' : undefined} onClick={() => { arreter(); aller(k); }} />)}
        </div>
      )}
    </section>
  );
}
