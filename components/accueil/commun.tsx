'use client';
// Outils partagés d'Aujourd'hui et de Nouvelles : la lecture du fil (une seule, partagée), la vignette (vraie photo ou visuel de marque),
// l'ouverture d'un contenu, les gestes communs (féliciter).
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { lireFil, oublierFil, surChangementFil } from '@/lib/fil/lire';
import type { ElementFil, Sources } from '@/lib/fil/types';
import type { Aller } from '@/components/espace/base';
import { teinteDe } from '@/components/espace/base';
import { toast } from '@/components/Toast';
import './accueil.css';

export const SOURCES_VIDES: Sources = { maintenant: 0, actualites: [], deuils: [], bonnesNouvelles: [], arrivees: [], pourMoi: [], sollicitations: [], evenementsDemo: [], inscriptions: [] };

/** Le fil, relu au retour dans l'appli après 5 minutes et après un geste qui le change. */
export function useFil(): Sources | null {
  const [s, setS] = useState<Sources | null>(null);
  const [tour, setTour] = useState(0);
  useEffect(() => {
    let vivant = true;
    lireFil(tour > 0).then((x) => { if (vivant) setS(x); }).catch(() => { if (vivant) setS({ ...SOURCES_VIDES, maintenant: Date.now() }); });
    return () => { vivant = false; };
  }, [tour]);
  useEffect(() => {
    let cache = 0;
    const vis = () => { if (document.visibilityState === 'hidden') cache = Date.now(); else if (cache && Date.now() - cache > 5 * 60e3) setTour((t) => t + 1); };
    document.addEventListener('visibilitychange', vis);
    const fin = surChangementFil(() => setTour((t) => t + 1));
    return () => { document.removeEventListener('visibilitychange', vis); fin(); };
  }, []);
  return s;
}

/** Ordinateur (maquette 02) : deux colonnes. */
export function useLarge(min = 1000) {
  const [l, setL] = useState(false);
  useEffect(() => {
    const m = matchMedia(`(min-width: ${min}px)`);
    const f = () => setL(m.matches); f();
    m.addEventListener('change', f); return () => m.removeEventListener('change', f);
  }, [min]);
  return l;
}

const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...o }).format(new Date(t));
export const jourMois = (t: number) => fmt(t, { day: 'numeric', month: 'long' });
export const jourCourt = (t: number) => ({ j: fmt(t, { day: 'numeric' }), m: fmt(t, { month: 'short' }) });
export const heure = (t: number) => fmt(t, { hour: 'numeric', minute: '2-digit' }).replace(':00', ' h').replace(':', ' h ');
export const jourSemaine = (t: number) => { const s = fmt(t, { weekday: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1); };
export const initiales = (prenom?: string | null, nom?: string | null) => `${(prenom ?? '').trim().charAt(0)}${(nom ?? '').trim().charAt(0)}`.toUpperCase() || '·';
export const listeMots = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}` : l[0] ?? '');

/** La vignette d'une rangée : la vraie photo, sinon le visuel de marque (monogramme, couleur du pôle). */
export function Vignette({ x, couleur }: { x: ElementFil; couleur?: string }) {
  if (x.image) return <span className="ac-vig photo" aria-hidden="true"><img className="photo" src={x.image} alt="" loading="lazy" decoding="async" /></span>;
  return <span className="ac-vig" aria-hidden="true" style={{ ['--pole' as string]: couleur ?? '#A9824F' }}><img className="mono" src="/img/monogramme-96.webp" alt="" /></span>;
}

export function PileAvatars({ liste }: { liste: { profil_id: string; prenom?: string; nom?: string }[] }) {
  return (
    <span className="ac-pile" aria-hidden="true">
      {liste.slice(0, 3).map((a) => <span key={a.profil_id} className={`ac-av t${teinteDe(a.profil_id) % 4}`}>{initiales(a.prenom, a.nom)}</span>)}
    </span>
  );
}

/** Ouvrir un contenu à l'endroit de la chose. `null` : rien à ouvrir (la rangée n'est pas cliquable). */
export function geste(x: ElementFil, aller: Aller, ouvrirActivite: (slug: string) => void): (() => void) | null {
  switch (x.type) {
    case 'deuil': return x.ref.deuil ? () => aller('deuil', { deuil: x.ref.deuil }) : null;
    case 'arrivees': return () => aller('accueil', { arrivees: true });
    case 'bonne_nouvelle': return x.ref.evt?.slug ? () => ouvrirActivite(x.ref.evt.slug) : null;
    case 'activite': return x.slug ? () => ouvrirActivite(x.slug!) : () => aller('agenda');
    case 'offre': return () => aller('demandes');
    case 'ressource': return x.lien ? () => ouvrirLien(x.lien!) : () => aller('ressources');
    case 'annonce':
      if (x.demo) return null;
      if (x.slug) return () => { location.href = `/actualites/${encodeURIComponent(x.slug!)}`; };
      if (x.lien) return () => ouvrirLien(x.lien!);
      return null;
  }
}
export function ouvrirLien(l: string) {
  if (/^https:\/\//i.test(l)) window.open(l, '_blank', 'noopener,noreferrer');
  else if (/^\/(?!\/)/.test(l)) location.href = l;   // seulement un chemin de la maison (jamais « javascript: » ni « //autre-site »)
}

/** « Féliciter » une bonne nouvelle (bo2 : un geste par personne). */
export async function feliciterAnnonce(annonce: string): Promise<boolean> {
  const { error } = await createClient().rpc('feliciter', { p_annonce: annonce });
  if (error) { toast(error.message || 'Ce n’est pas parti. Réessayez.', { type: 'err' }); return false; }
  toast('La famille saura que vous l’avez félicitée.');
  oublierFil();
  return true;
}

export function BoutonFeliciter({ x, petit = true }: { x: ElementFil; petit?: boolean }) {
  const [fait, setFait] = useState(!!x.ref.felicite);
  const [envoi, setEnvoi] = useState(false);
  if (!x.ref.annonce || x.ref.de_ma_famille) return null;
  if (fait) return <span className="ac-etq ok" role="status">Félicitée</span>;
  if (!x.ref.peut_feliciter) return null;
  return <button type="button" className={`btn o${petit ? ' sm' : ''}`} disabled={envoi}
    onClick={async () => { setEnvoi(true); if (await feliciterAnnonce(x.ref.annonce)) setFait(true); setEnvoi(false); }}>Féliciter<span className="sr"> : {x.titre}</span></button>;
}
