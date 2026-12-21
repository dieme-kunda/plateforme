'use client';
// Fil d'actualité : bannière défilante des événements à venir de tous les pôles et des annonces de la maison.
// « À la une » passe en premier. Défilement au doigt, flèches, points ; avance seule toutes les 7 s (pause au survol,
// au focus, et jamais si la personne a demandé moins d'animations).
import Affiche, { COULEURS, afficheValidee } from '@/components/affiches/Affiche';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { aVenir, datesDe, dateLongue, nomCourt, prochaineDate, usePolesCouleurs, type R } from '@/components/activites/commun';
import { RUBRIQUES, nomRubrique, rubriqueActivite, type Rubrique } from '@/lib/rubriques';

type Item = { cle: string; genre: 'evenement' | 'annonce'; titre: string; texte?: string; quand?: string; lieu?: string;
  image?: string | null; couleur?: string; pole?: string; une: boolean; date: number; src: R; rubrique: Rubrique };

// Illustration par défaut selon le pôle (quand l'activité ou l'annonce n'a pas de photo)
const ILLUS: Record<string, string> = { culture: '/img/objets-culture.webp', education: '/img/cours-du-soir.webp', village: '/img/rizieres.webp', solidarite: '/img/hutte.webp' };
const illusDe = (pole?: string) => (pole && ILLUS[pole]) || '/img/pirogue.webp';

const COLS_EV = 'id,slug,titre,accroche,lieu,debut,fin,seances,type,pole_id,photo_url,statut,public,affiche,affiche_statut,age_min,age_max,tarif,prix_carte';
const COLS_PUB = 'id,titre,resume,publie_le,action,action_libelle,action_url,pole_id,evenement_id';
const COLS_PUB_PLUS = ',slug,rubrique';

export default function FilActualite({ publicSeul, ouvrirEvenement, ouvrirAnnonce, titre = 'À la une', exclure = [] }: {
  publicSeul: boolean; ouvrirEvenement: (e: R) => void; ouvrirAnnonce?: (a: R) => void; titre?: string; exclure?: string[];
}) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [items, setItems] = useState<Item[] | null>(null);
  const [i, setI] = useState(0);
  const [rub, setRub] = useState<Rubrique | 'tout'>('tout');
  const liste = useMemo(() => (items ? (rub === 'tout' ? items : items.filter((x) => x.rubrique === rub)) : null), [items, rub]);
  const piste = useRef<HTMLDivElement>(null);
  const pause = useRef(false);

  useEffect(() => {
    (async () => {
      // Les colonnes « à la une » et « image » arrivent avec la mise à jour de la base : repli sans elles si elles manquent encore
      const lireEv = async (extra: string) => {
        let q = sb.from('evenements').select(COLS_EV + extra).eq('statut', 'publie').gte('debut', new Date(Date.now() - 200 * 864e5).toISOString()).order('debut').limit(40);
        if (publicSeul) q = q.eq('public', true);
        return q;
      };
      const lirePub = async (extra: string) => {
        let q = sb.from('publications').select(COLS_PUB + extra).eq('publie', true).order('publie_le', { ascending: false }).limit(10);
        if (publicSeul) q = q.eq('public', true);
        return q;
      };
      let [ev, pub] = await Promise.all([lireEv(',a_la_une'), lirePub(',image_url,a_la_une' + COLS_PUB_PLUS)]);
      if (pub.error) pub = await lirePub(',image_url,a_la_une');
      if (ev.error) ev = await lireEv('');
      if (pub.error) pub = await lirePub('');
      const evs: Item[] = ((ev.data ?? []) as R[]).filter((e) => aVenir(e) && e.slug !== 'forum-2027-cache' && !exclure.includes(e.slug)).map((e) => {
        const d = datesDe(e);
        return { cle: `e${e.id}`, genre: 'evenement', titre: e.titre, texte: e.accroche, lieu: e.lieu,
          quand: d.length > 1 ? `${d.length} séances, dès le ${dateLongue(d[0])}` : dateLongue(prochaineDate(e)),
          image: e.photo_url, pole: e.pole_id, une: !!e.a_la_une, date: +new Date(prochaineDate(e)), src: e, rubrique: rubriqueActivite(e.type) };
      });
      const pubs: Item[] = ((pub.data ?? []) as R[]).filter((a) => !a.evenement_id || !evs.some((e) => e.src.id === a.evenement_id)).map((a) => ({
        cle: `a${a.id}`, genre: 'annonce', titre: a.titre, texte: a.resume, quand: a.publie_le ? new Date(a.publie_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : undefined,
        image: a.image_url, pole: a.pole_id, une: !!a.a_la_une, date: +new Date(a.publie_le ?? 0), src: a, rubrique: (a.rubrique ?? 'information') as Rubrique,
      }));
      // À la une d'abord, puis les événements les plus proches, puis les annonces les plus récentes
      const tri = [...evs.filter((x) => x.une), ...pubs.filter((x) => x.une), ...evs.filter((x) => !x.une).slice(0, 8), ...pubs.filter((x) => !x.une).slice(0, 6)];
      setItems(tri.slice(0, 14));
    })();
  }, [sb, publicSeul]);

  const aller = useCallback((n: number) => {
    const el = piste.current; if (!el || !liste?.length) return;
    const k = (n + liste.length) % liste.length;
    const carte = el.children[k] as HTMLElement | undefined;
    if (carte) el.scrollTo({ left: carte.offsetLeft - el.offsetLeft, behavior: 'smooth' });
    setI(k);
  }, [liste]);

  // Suivre la carte visible quand on fait défiler au doigt
  useEffect(() => {
    const el = piste.current; if (!el) return;
    const surScroll = () => {
      const w = (el.children[0] as HTMLElement | undefined)?.offsetWidth || 1;
      setI(Math.round(el.scrollLeft / (w + 16)));
    };
    el.addEventListener('scroll', surScroll, { passive: true });
    return () => el.removeEventListener('scroll', surScroll);
  }, [liste]);

  // Avance seule (sauf animations réduites)
  useEffect(() => {
    if (!liste || liste.length < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => { if (!pause.current && document.visibilityState === 'visible') aller(i + 1); }, 7000);
    return () => clearInterval(t);
  }, [liste, i, aller]);

  const tous = items;
  if (!tous || !tous.length) return null;
  const presentes = RUBRIQUES.filter(([k]) => tous.some((x) => x.rubrique === k));
  const vus = liste ?? [];
  return (
    <section className="fil" aria-roledescription="carrousel" aria-label={titre}
      onMouseEnter={() => { pause.current = true; }} onMouseLeave={() => { pause.current = false; }}
      onFocusCapture={() => { pause.current = true; }} onBlurCapture={() => { pause.current = false; }}>
      <div className="fil-tete">
        <h2 className="fil-titre">{titre}</h2>
        {vus.length > 1 && (
          <div className="fil-fleches">
            <button type="button" onClick={() => aller(i - 1)} aria-label="Actualité précédente">‹</button>
            <button type="button" onClick={() => aller(i + 1)} aria-label="Actualité suivante">›</button>
          </div>
        )}
      </div>
      {presentes.length > 1 && (
        <div className="fil-rubs" role="group" aria-label="Rubriques">
          <button type="button" aria-pressed={rub === 'tout'} onClick={() => { setRub('tout'); setI(0); piste.current?.scrollTo({ left: 0 }); }}>Tout</button>
          {presentes.map(([k, t]) => <button key={k} type="button" aria-pressed={rub === k} onClick={() => { setRub(k); setI(0); piste.current?.scrollTo({ left: 0 }); }}>{t}</button>)}
          <a href="/actualites">Toutes les actualités</a>
        </div>
      )}
      <div className="fil-piste" ref={piste}>
        {vus.map((it, k) => {
          const pole = poles.find((p) => p.id === it.pole);
          const coul = pole?.couleur || '#1B283B';
          return (
            <article key={it.cle} className={`fil-carte${afficheValidee(it.src) ? ' avec-affiche' : it.image ? ' avec-image' : ' illus'}`} style={{ ['--fc' as any]: afficheValidee(it.src) ? COULEURS[it.src.affiche.couleur % COULEURS.length] : coul }}
              aria-roledescription="diapositive" aria-label={`${k + 1} sur ${vus.length}`}>
              {afficheValidee(it.src) ? <div className="fil-affiche"><Affiche a={it.src.affiche} e={it.src as any} /></div>
                : <img className="fil-img" src={it.image || illusDe(it.pole)} alt="" loading={k ? 'lazy' : 'eager'} />}
              <div className="fil-voile" aria-hidden="true" />
              <div className="fil-corps">
                <div className="fil-etiquettes">
                  {it.une && <span className="fil-une">À la une</span>}
                  <span className="fil-genre">{nomRubrique(it.rubrique)}</span>
                  {pole && <span className="fil-pole">{nomCourt(pole.nom)}</span>}
                </div>
                {it.quand && <p className="fil-quand">{it.quand}{it.lieu ? ` · ${it.lieu}` : ''}</p>}
                <h3>{it.titre}</h3>
                {it.texte && <p className="fil-texte">{it.texte}</p>}
                {it.genre === 'evenement'
                  ? <button type="button" className="btn cr" onClick={() => ouvrirEvenement(it.src)}>Voir et s’inscrire</button>
                  : it.src.slug
                    ? <a className="btn cr" href={`/actualites/${it.src.slug}`}>{it.rubrique === 'appel' ? 'Voir et participer' : 'Lire la suite'}</a>
                    : it.src.action_url && /^(https:\/\/|\/[^/])/i.test(it.src.action_url)
                    ? <a className="btn cr" href={it.src.action_url}>{it.src.action_libelle || 'En savoir plus'}</a>
                    : it.src.slug ? <a className="btn cr" href={`/actualites/${it.src.slug}`}>Lire la suite</a>
                    : ouvrirAnnonce ? <button type="button" className="btn cr" onClick={() => ouvrirAnnonce(it.src)}>Lire l’annonce</button> : null}
              </div>
            </article>
          );
        })}
      </div>
      {vus.length > 1 && (
        <div className="fil-points" role="group" aria-label="Choisir une actualité">
          {vus.map((it, k) => <button key={it.cle} type="button" aria-label={`Actualité ${k + 1}`} aria-current={k === i ? 'true' : undefined} onClick={() => aller(k)} />)}
        </div>
      )}
    </section>
  );
}
