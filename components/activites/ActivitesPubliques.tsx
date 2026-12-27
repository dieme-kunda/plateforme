'use client';
// Site public : activités publiées et ouvertes à tous, inscription après connexion (habillage V9).
// S'insère dans la grille « .agenda-grille » de la section Agenda du site (articles « .act-site »).
// Règle du président (27/12) : plus d'affiche fabriquée sur le site. La vraie photo de l'activité si elle existe,
// sinon une carte typographique (grande date, type, pôle) : jamais d'image de remplacement.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { datesDe, dateLongue, euros, libType, prixDe, prochaineDate, publicDe, aVenir, textePlaces, usePlacesRestantes, usePolesCouleurs, type R } from './commun';
import { poleCourt } from '@/components/actualites/CartesSite';
import { pctEconomie } from '@/lib/remise';
import { titreEssai } from '@/components/actualites/actualites';

// Colonnes publiques seulement (jamais le lien visio ni les infos réservées aux inscrits)
const COLONNES = 'id,slug,titre,accroche,lieu,adresse,debut,fin,seances,type,pole_id,photo_url,prix_carte,prix_cotisant,tarif,public_cible,age_min,age_max,capacite,reserve_porteurs,statut,public,format,affiche,affiche_statut';

/** Familles de l'agenda public : sorties, cours, rendez-vous (ateliers, réunions, événements). */
export const FILTRES_AGENDA: [string, string][] = [['tous', 'Tout'], ['sortie', 'Sorties'], ['cours', 'Cours'], ['rdv', 'Ateliers et rendez-vous']];
const familleDe = (t?: string | null) => (t === 'sortie' || t === 'cours' ? t : 'rdv');

export default function ActivitesPubliques({ connecte, exclure = [], filtre = 'tous' }: { connecte: boolean; exclure?: string[]; filtre?: string }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [l, setL] = useState<R[]>([]);
  const [places] = usePlacesRestantes(l);
  useEffect(() => {
    sb.from('evenements').select(COLONNES).eq('statut', 'publie').eq('public', true)
      .gte('debut', new Date(Date.now() - 200 * 864e5).toISOString()).order('debut').limit(60)
      // Démonstration (« Essai · ») : jamais sur le site public, même publiée et ouverte à tous par erreur
      .then(({ data }) => setL(((data ?? []) as R[]).filter((e) => aVenir(e) && !titreEssai(e.titre) && !exclure.includes(e.slug))
        .sort((a, b) => +new Date(prochaineDate(a)) - +new Date(prochaineDate(b)))));
  }, [sb]);
  const vus = l.filter((e) => filtre === 'tous' || familleDe(e.type) === filtre).slice(0, 9);
  if (!vus.length) return <p className="vide-site">{l.length ? 'Rien de prévu dans cette catégorie pour l’instant. Les prochaines dates s’afficheront ici.' : 'Les prochaines sorties, cours et rendez-vous s’afficheront ici dès qu’ils seront datés.'}</p>;
  return (
    <>
      {vus.map((e) => {
        const pole = poles.find((p) => p.id === e.pole_id);
        const d = datesDe(e);
        const px = prixDe(e, false);
        const reste = e.capacite ? places[e.id] : null;
        const suite = `/activites/${encodeURIComponent(e.slug)}`;
        const quand = new Date(prochaineDate(e));
        return (
          <article key={e.id} className={`act-site${e.photo_url ? '' : ' sans-img'}`}>
            {e.photo_url ? <img className="visuel" src={e.photo_url} alt="" loading="lazy" decoding="async" /> : (
              <div className="date-typo" aria-hidden="true">
                <b>{quand.toLocaleDateString('fr-FR', { day: 'numeric', timeZone: 'Europe/Paris' })}</b>
                <span>{quand.toLocaleDateString('fr-FR', { month: 'long', timeZone: 'Europe/Paris' })}</span>
              </div>
            )}
            <div className="corps">
              <p className="type">
                <span className="etq">{libType(e.type)}</span>
                {pole && <span>Pôle {poleCourt(pole.nom)}</span>}
                {e.format && e.format !== 'sur_place' && <span className="etq">{e.format === 'visio' ? 'En visio' : 'Sur place et en visio'}</span>}
              </p>
              <h3 className="titre"><Link className="lien-carte" href={suite}>{e.titre}</Link></h3>
              <p className="quand">{d.length > 1 ? `${d.length} séances, dès le ${dateLongue(d[0])}` : dateLongue(e.debut)}</p>
              {e.accroche && <p className="resume">{e.accroche}</p>}
              {(e.lieu || publicDe(e)) && <p className="meta">{[e.lieu, publicDe(e) ? `pour ${publicDe(e)}` : ''].filter(Boolean).join(', ')}</p>}
              <p className="prix">{px ? `${euros(px.plein)}${px.reduit < px.plein ? `, cotisants et seniors ${euros(px.reduit)} (−${pctEconomie(px.plein, px.reduit)} %)` : ''}` : (e.tarif || 'Entrée libre')}{e.capacite && reste !== 0 ? `, ${textePlaces(e, reste)}` : ''}</p>
              {reste === 0 ? <span className="etq att">Complet</span> : <span className="lire" aria-hidden="true">Voir et s’inscrire</span>}
            </div>
          </article>
        );
      })}
    </>
  );
}
