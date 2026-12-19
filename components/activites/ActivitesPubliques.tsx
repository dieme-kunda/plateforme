'use client';
// Site public : activités publiées et ouvertes à tous (photo, pôle à sa couleur), inscription après connexion.
// S'insère dans la grille « .ev » de la section Agenda du site (articles « .e »).
import { AfficheCadre, afficheValidee } from '@/components/affiches/Affiche';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { Picto, datesDe, dateLongue, euros, libType, nomCourt, prixDe, prochaineDate, publicDe, stylePole, aVenir, textePlaces, usePlacesRestantes, usePolesCouleurs, type R } from './commun';
import { pctEconomie } from '@/lib/remise';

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
      .then(({ data }) => setL(((data ?? []) as R[]).filter((e) => aVenir(e) && !exclure.includes(e.slug))
        .sort((a, b) => +new Date(prochaineDate(a)) - +new Date(prochaineDate(b)))));
  }, [sb]);
  const vus = l.filter((e) => filtre === 'tous' || familleDe(e.type) === filtre).slice(0, 9);
  if (!vus.length) return <p className="ev-vide">{l.length ? 'Rien de prévu dans cette catégorie pour l’instant. Les prochaines dates s’afficheront ici.' : 'Les prochaines sorties, cours et rendez-vous s’afficheront ici dès qu’ils seront datés.'}</p>;
  return (
    <>
      {vus.map((e) => {
        const pole = poles.find((p) => p.id === e.pole_id);
        const d = datesDe(e);
        const px = prixDe(e, false);
        const reste = e.capacite ? places[e.id] : null;
        const suite = `/activites/${encodeURIComponent(e.slug)}`;
        return (
          <article key={e.id} className="e act-pub" style={stylePole(pole?.couleur)}>
            <div className="act-pub-visuel">
              {afficheValidee(e) ? <AfficheCadre e={e as any} /> : e.photo_url ? <img src={e.photo_url} alt="" loading="lazy" /> : <div className="act-carte-sans"><Picto n={e.type || 'evenement'} taille={56} /></div>}
              <div className="act-carte-pastilles">
                {pole && <span className="act-pastille-pole">{nomCourt(pole.nom)}</span>}
                <span className="act-pastille-type"><Picto n={e.type || 'evenement'} taille={20} />{libType(e.type)}</span>
                {e.format && e.format !== 'sur_place' && <span className="act-pastille-type">{e.format === 'visio' ? 'En visio' : 'Sur place + visio'}</span>}
              </div>
            </div>
            <div className="act-pub-txt">
              <div className="lab">{d.length > 1 ? `${d.length} séances · dès le ${dateLongue(d[0])}` : dateLongue(e.debut)}</div>
              <h3><Link className="act-pub-lien" href={suite}>{e.titre}</Link></h3>
              {e.accroche && <p>{e.accroche}</p>}
              {(e.lieu || publicDe(e)) && <p className="small">{[e.lieu, publicDe(e) ? `pour ${publicDe(e)}` : ''].filter(Boolean).join(' · ')}</p>}
              <div className="prix">{px ? `${euros(px.plein)}${px.reduit < px.plein ? ` · cotisants et seniors ${euros(px.reduit)} (−${pctEconomie(px.plein, px.reduit)} %)` : ''}` : (e.tarif || 'Entrée libre')}{e.capacite && reste !== 0 ? ` · ${textePlaces(e, reste)}` : ''}</div>
              {reste === 0 ? <span className="pastille att" style={{ alignSelf: 'flex-start', marginTop: 'auto' }}>Complet</span> : <span className="btn sm" aria-hidden="true">Voir et s’inscrire</span>}
            </div>
          </article>
        );
      })}
    </>
  );
}
