'use client';
/**
 * Page d'actualité de l'accueil public (components/Site.tsx, section #actualites) :
 * « À la une » (ce que les pôles mettent en avant, dans l'ordre de la Communication), puis les dernières nouvelles,
 * avec les rubriques, et le lien vers toutes les actualités. Un visiteur voit ce qui est public ; un membre connecté, tout.
 */
import { useEffect, useState } from 'react';
import FilActualite from '@/components/FilActualite';
import PageActualite from './PageActualite';
import { lireActualites, type Actu } from './actualites';

export default function ActualitesSite({ connecte, exclure, ouvrirForum }: { connecte: boolean; exclure: string[]; ouvrirForum: () => void }) {
  const [liste, setListe] = useState<Actu[] | null>(null);
  useEffect(() => { setListe(null); lireActualites(!connecte).then(setListe).catch(() => setListe([])); }, [connecte]);
  const ouvrirEvenement = (e: Record<string, any>) => { if (e.slug === 'forum-2027') { ouvrirForum(); return; } location.href = `/activites/${encodeURIComponent(e.slug)}`; };
  return (
    <>
      <FilActualite publicSeul={!connecte} liste={liste} titre="À la une" exclure={exclure}
        ouvrirEvenement={ouvrirEvenement} ouvrirOffre={() => { location.href = '/espace#demandes'; }}
        ouvrirAnnonce={() => { location.href = connecte ? '/espace#actualites' : '/actualites'; }} />
      <PageActualite publicSeul={!connecte} liste={liste} limite={6} sansUne exclure={exclure} titre="Les nouvelles de la maison"
        sousTitre={connecte ? 'Rendez-vous, annonces, bons plans et offres diffusés par les pôles.' : 'Rendez-vous, annonces et bons plans diffusés par les pôles. Certaines nouvelles sont réservées aux membres.'}
        toutVoir={{ href: '/actualites', libelle: 'Toutes les actualités' }}
        ouvrirEvenement={ouvrirEvenement} ouvrirOffre={() => { location.href = '/espace#demandes'; }} />
    </>
  );
}
