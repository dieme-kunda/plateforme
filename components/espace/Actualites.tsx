'use client';
/**
 * Rubrique « Actualités » de l'espace membre : À la une, « Pour vous » (ce qu'un pôle vous a envoyé),
 * toutes les nouvelles de la maison, et, pour les pôles et la Communication, « Organiser l'accueil ».
 * « Pour vous » (PourMoi) est aussi monté sur l'Accueil.
 */
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import FilActualite from '@/components/FilActualite';
import { domaineDe } from '@/lib/liens';
import PageActualite from '@/components/actualites/PageActualite';
import OrganiserAccueil from '@/components/actualites/OrganiserAccueil';
import { lireActualites, type Actu } from '@/components/actualites/actualites';
import { nomCourt, usePolesCouleurs } from '@/components/activites/commun';
import type { Acces, Aller, R } from './base';

/** Ce qu'un pôle a envoyé à la personne (recommandations ; envois ciblés du lot L2). */
export function PourMoi({ aller, limite = 3, titre = 'Pour vous', marquerVu = false, absente }: { aller: Aller; limite?: number; titre?: string; marquerVu?: boolean; absente?: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const poles = usePolesCouleurs();
  const [l, setL] = useState<R[] | null>(null);
  useEffect(() => {
    sb.rpc('pour_moi', { p_limite: 20 }).then(({ data, error }) => {
      if (error) absente?.();
      const x = error ? [] : ((data as R[]) ?? []);
      setL(x);
      if (marquerVu && x.some((r) => !r.vu)) setTimeout(() => sb.rpc('marquer_recommandations_vues'), 1500);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, marquerVu]);
  if (!l || !l.length) return null;
  const nouveaux = l.filter((r) => !r.vu).length;
  return (
    <section className="pm" aria-labelledby="pm-t">
      <p className="es-lab" id="pm-t">{titre}{nouveaux ? <span className="pm-nouv"> · {nouveaux} nouveau{nouveaux > 1 ? 'x' : ''}</span> : null}</p>
      <ul className="pm-liste">
        {l.slice(0, limite).map((r) => {
          const pole = poles.find((p) => p.id === r.pole_id);
          return (
            <li key={r.id} className={`pm-ligne${r.vu ? '' : ' nouv'}`}>
              <span className="pm-txt">
                <small>{pole ? `Le pôle ${nomCourt(pole.nom)} vous l’envoie` : 'Envoyé par la maison'}{r.pour ? ` · pour ${r.pour}` : ''}</small>
                <b>{r.titre}</b>
                {r.message && <span className="pm-mot">« {r.message} »</span>}
                {!r.message && r.texte && <span className="pm-texte">{r.texte}</span>}
                {r.lien && /^https?:/i.test(r.lien) && <span className="pa-domaine" title={r.lien}>Ouvre : {domaineDe(r.lien)}</span>}
              </span>
              {r.lien
                ? <a className="btn sm" href={r.lien} target="_blank" rel="noopener noreferrer">Voir<span className="sr"> {r.titre} (nouvel onglet)</span></a>
                : <button type="button" className="btn sm o" onClick={() => aller('ressources')}>Détails</button>}
            </li>);
        })}
      </ul>
      {l.length > limite && <button type="button" className="lien" onClick={() => aller('ressources')}>Tout ce qui vous a été envoyé ({l.length})</button>}
    </section>
  );
}

export function Actualites({ aller, acces, gouv, ouvrirActivite }: { aller: Aller; acces: Acces | null; gouv: boolean; ouvrirActivite: (slug: string) => void }) {
  const [liste, setListe] = useState<Actu[] | null>(null);
  useEffect(() => { lireActualites(false).then(setListe).catch(() => setListe([])); }, []);
  const equipe = gouv || !!acces?.poles?.some((p) => p.fonction !== 'jeune_releve');
  return (
    <div className="es-pile">
      <FilActualite publicSeul={false} liste={liste} titre="À la une"
        ouvrirEvenement={(e) => ouvrirActivite(e.slug)} ouvrirOffre={() => aller('demandes')} />
      <PourMoi aller={aller} limite={5} marquerVu />
      <PageActualite publicSeul={false} liste={liste} niveau={1} titre="Les nouvelles de la maison"
        sousTitre="Rendez-vous, annonces, bons plans et offres que les pôles diffusent."
        ouvrirEvenement={(e) => ouvrirActivite(e.slug)} ouvrirOffre={() => aller('demandes')} />
      {equipe && <OrganiserAccueil />}
    </div>
  );
}
