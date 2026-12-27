'use client';
/**
 * Page d'actualité de l'accueil public (components/Site.tsx, section #actualites), habillage V9 :
 * une carte « À la une » en Nuit (ce que les pôles mettent en avant, dans l'ordre de la Communication), puis quatre cartes,
 * et le renvoi « Toutes les actualités ». Un visiteur voit ce qui est public ; un membre connecté, tout.
 * Mêmes données et mêmes gestes qu'avant (lireActualites, trierUne, trierFil, lienActu) : seul l'habillage change.
 */
import { useEffect, useMemo, useState } from 'react';
import { usePolesCouleurs } from '@/components/activites/commun';
import Icone from '@/components/site/Icone';
import { lireActualites, trierFil, trierUne, type Actu } from './actualites';
import { CarteActu, SqueletteActus } from './CartesSite';

export default function ActualitesSite({ connecte, exclure, ouvrirForum }: { connecte: boolean; exclure: string[]; ouvrirForum: () => void }) {
  const poles = usePolesCouleurs();
  const [liste, setListe] = useState<Actu[] | null>(null);
  useEffect(() => { setListe(null); lireActualites(!connecte).then(setListe).catch(() => setListe([])); }, [connecte]);
  const gestes = {
    ouvrirEvenement: (e: Record<string, any>) => { if (e.slug === 'forum-2027') { ouvrirForum(); return; } location.href = `/activites/${encodeURIComponent(e.slug)}`; },
    ouvrirOffre: () => { location.href = '/espace#demandes'; },
  };
  const { une, autres } = useMemo(() => {
    const vus = (liste ?? []).filter((x) => !(x.genre === 'evenement' && exclure.includes(x.slug ?? '')));
    const enTete = trierUne(vus)[0] ?? trierFil(vus)[0];
    return { une: enTete, autres: trierFil(vus).filter((x) => x !== enTete).slice(0, 4) };
  }, [liste, exclure]);
  const pole = (x: Actu) => poles.find((p) => p.id === x.pole);

  return (
    <div className="nouvelles">
      <div className="tete-sec">
        <div>
          <h2 id="nouvelles-titre">Les nouvelles de la maison</h2>
          <p>Les événements, les aides, les offres et les nouvelles que les pôles ont vérifiés pour vous.{connecte ? '' : ' Certaines nouvelles sont réservées aux membres.'}</p>
        </div>
        <a className="lien-site" href="/actualites">Toutes les actualités<Icone n="chevron" /></a>
      </div>
      {liste === null ? <SqueletteActus n={3} /> : !une ? (
        <p className="vide-site">Rien de nouveau pour le moment. Les pôles publient ici leurs nouvelles, leurs bons plans et leurs rendez-vous.</p>
      ) : (
        <div className={`actus n${autres.length}`}>
          <CarteActu x={une} pole={pole(une)} une membres={une.membres && connecte} gestes={gestes} />
          {autres.map((x) => <CarteActu key={x.cle} x={x} pole={pole(x)} membres={x.membres && connecte} gestes={gestes} />)}
        </div>
      )}
    </div>
  );
}
