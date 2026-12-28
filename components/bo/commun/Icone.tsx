// Pictogrammes du nouveau back-office : le jeu des maquettes « version relais » (trait 1,75 sur grille 24, bouts arrondis,
// jamais de personnage). Toujours décoratifs (aria-hidden) : le mot écrit à côté porte le sens.
import type { ReactNode } from 'react';
import type { TypeChose } from '@/lib/bo/types';

const P: Record<string, ReactNode> = {
  'accueil': <><path d="M3.5 10.5 12 4l8.5 6.5V19.5a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z" /></>,
  'ajout-personne': <><circle cx="10" cy="8" r="3.8" /><path d="M3 20c.9-3.4 3.7-5.2 7-5.2 1.4 0 2.7.3 3.8.9M18 13.5v6M15 16.5h6" /></>,
  'alerte': <><path d="M12 4 2.8 19.5h18.4z" /><path d="M12 10v4.5M12 17.2v.1" /></>,
  'annonce': <><path d="M4 10v4a1 1 0 0 0 1 1h2.5l7.5 4.5v-15L7.5 9H5a1 1 0 0 0-1 1z" /><path d="M18.5 9.5a3.5 3.5 0 0 1 0 5" /><path d="M8 15l1.2 4.5" /></>,
  'balance': <><path d="M12 4v16M7.5 20h9M5 7.5h14" /><path d="M5 7.5 2.8 13a2.3 2.3 0 0 0 4.4 0zM19 7.5 16.8 13a2.3 2.3 0 0 0 4.4 0z" /></>,
  'bas': <><path d="m6 9 6 6 6-6" /></>,
  'bulle': <><path d="M20.5 11.5c0 4.1-3.8 7.5-8.5 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6c-1.1-1.4-1.8-3.1-1.8-4.9C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.5z" /></>,
  'cadenas': <><rect x="5.5" y="10.5" width="13" height="10" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  'caisse': <><rect x="3.5" y="6.5" width="17" height="11" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6.5 9.5v.1M17.5 14.5v.1" /></>,
  'calendrier': <><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  'carnet': <><rect x="5" y="3.5" width="14" height="17" rx="2" /><circle cx="12" cy="10" r="2.6" /><path d="M8.5 16.5c.6-1.8 2-2.8 3.5-2.8s2.9 1 3.5 2.8M3 8h2M3 12h2M3 16h2" /></>,
  'carte': <><rect x="2.75" y="5.75" width="18.5" height="12.5" rx="2" /><path d="M6.5 10h5M6.5 13.5h3.5" /><rect x="14.5" y="9.25" width="3.5" height="3.5" rx=".5" /></>,
  'case': <><path d="M2.5 11.5C6 9.3 9 6.8 12 3.5c3 3.3 6 5.8 9.5 8" /><path d="M5.5 10.5v9.5h13v-9.5" /><path d="M10.5 20v-4.5h3V20" /></>,
  'chemin': <><circle cx="12" cy="5.5" r="2" /><path d="M12 8.5v5l-3 6.5M12 13.5l3 6.5M8.5 11.5h7" /></>,
  'chevron': <><path d="m9 5 7 7-7 7" /></>,
  'cible': <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r=".8" /></>,
  'cloche': <><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  'coche': <><path d="m5 12.5 4.5 4.5L19 7.5" /></>,
  'coche2': <><path d="m2.5 12.5 4.5 4.5L16.5 7.5" /><path d="m11.5 16.5.5.5 9.5-9.5" /></>,
  'copier': <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></>,
  'couple': <><circle cx="9" cy="12" r="5" /><circle cx="15" cy="12" r="5" /></>,
  'crayon': <><path d="M4 20h4L19.2 8.8a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  'croix': <><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></>,
  'demandes': <><path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2H19A1.5 1.5 0 0 1 20.5 9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" /><path d="m9 13.5 2.1 2.1L15.2 11.5" /></>,
  'doc': <><path d="M6.5 3.5h7l4 4v13h-11z" /><path d="M13.5 3.5v4h4M9 12.5h6M9 16h6" /></>,
  'envoyer': <><path d="M20.5 3.5 10.5 13.5" /><path d="M20.5 3.5 14 20.5l-3.5-7-7-3.5z" /></>,
  'epingle': <><path d="M9 4h6l-1 5.5 3 2.5H7l3-2.5z" /><path d="M12 12v8" /></>,
  'feuille': <><path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z" /><path d="M5 19 13 11" /></>,
  'fromager': <><path d="M3.5 9.2C3.5 6.6 7.3 4.5 12 4.5s8.5 2.1 8.5 4.7c0 1-.9 1.6-2.4 1.6H5.9c-1.5 0-2.4-.6-2.4-1.6z" /><path d="M12 10.8v7" /><path d="M8.8 10.8 12 13.6l3.2-2.8" /><path d="M12 17.8c-1.6 1.6-3.6 2.6-6.5 3.2M12 17.8c1.6 1.6 3.6 2.6 6.5 3.2M12 17.8V21" /></>,
  'garder': <><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" /><path d="m9.5 9.5 1.8 1.8 3.4-3.6" /></>,
  'groupe': <><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5c.7-3 3-4.6 6-4.6s5.3 1.6 6 4.6" /><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.5 14.9c1.8.5 3 1.9 3.5 4.1" /></>,
  'hautparleur': <><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>,
  'horloge': <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  'lien-ext': <><path d="M14 4.5h5.5V10M19.5 4.5l-8 8" /><path d="M17.5 13.5v5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h5" /></>,
  'lieu': <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.2" /></>,
  'lire': <><path d="M7 4.5v15l12-7.5z" /></>,
  'liste': <><path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12" /><path d="M4 6.5h.1M4 12h.1M4 17.5h.1" /></>,
  'loupe': <><circle cx="10.75" cy="10.75" r="6.5" /><path d="m15.6 15.6 4.9 4.9" /></>,
  'menu': <><path d="M4 7h16M4 12h16M4 17h16" /></>,
  'micro': <><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3" /></>,
  'moi': <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c1-3.6 4-5.5 7.5-5.5s6.5 1.9 7.5 5.5" /></>,
  'photo': <><path d="M4 8.5a1.5 1.5 0 0 1 1.5-1.5h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z" /><circle cx="12" cy="13" r="3.2" /></>,
  'plus': <><path d="M12 5v14M5 12h14" /></>,
  'points': <><circle cx="12" cy="5.5" r="1.1" /><circle cx="12" cy="12" r="1.1" /><circle cx="12" cy="18.5" r="1.1" /></>,
  'pole': <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></>,
  'qr': <><rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" /><rect x="14" y="3.5" width="6.5" height="6.5" rx="1" /><rect x="3.5" y="14" width="6.5" height="6.5" rx="1" /><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 20.5h1M20.5 14v1.5" /></>,
  'reglages': <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  'relance': <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4.5v4h-4" /><path d="M12 8.5V12l2.5 1.5" /></>,
  'retour': <><path d="M15 5l-7 7 7 7" /></>,
  'scan': <><path d="M3.5 8V5.5a2 2 0 0 1 2-2H8M16 3.5h2.5a2 2 0 0 1 2 2V8M20.5 16v2.5a2 2 0 0 1-2 2H16M8 20.5H5.5a2 2 0 0 1-2-2V16" /><path d="M7 12h10" /></>,
  'silence': <><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" /><path d="m16 10 4 4M20 10l-4 4" /></>,
  'soleil': <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>,
  'sortie': <><path d="M10 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h4" /><path d="M14.5 8l4 4-4 4M18.5 12H9.5" /></>,
  'tableau': <><rect x="3.5" y="3.5" width="7" height="8" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="3.5" y="14.5" width="7" height="6" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /></>,
  'taches': <><path d="m4 6.5 1.6 1.6L8.5 5M4 12.5l1.6 1.6 2.9-3.1M4 18.5l1.6 1.6 2.9-3.1" /><path d="M11.5 7h9M11.5 13h9M11.5 19h6" /></>,
  'tel': <><path d="M7.5 3.5 10 8l-2 1.8a11 11 0 0 0 6.2 6.2L16 14l4.5 2.5-.8 3a2 2 0 0 1-2.1 1.4C10.4 20.3 3.7 13.6 3.1 6.4A2 2 0 0 1 4.5 4.3z" /></>,};
/** Noms de lib/bo/couleurs.ts (TYPES[t].icone) → dessin des maquettes. */
const ALIAS: Record<string, string> = {
  telephone: 'tel', boussole: 'lien-ext', relais: 'pole', groupe: 'annonce', livre: 'doc', coche: 'coche2',
  recherche: 'loupe', fermer: 'croix', suite: 'chevron', message: 'bulle', journee: 'soleil', personnes: 'carnet',
  activites: 'calendrier', finances: 'caisse', bilan: 'tableau', maison: 'accueil', ok: 'coche',
  // noms de l'ancien jeu (components/admin/outils Ico) pour les liens vers les écrans actuels
  equipe: 'groupe', guide: 'doc', journal: 'doc', mail: 'bulle', dossier: 'demandes', demande: 'demandes', mots: 'bulle', agenda: 'calendrier',
};
/** Le dessin de chaque type de chose (légende des maquettes 04 et 05). */
export const ICONE_TYPE: Record<TypeChose, string> = {
  urgence: 'alerte', point_suivi: 'tel', rdv: 'horloge', orienter: 'lien-ext', relais: 'pole', mobiliser: 'annonce', lire: 'coche2', expliquer: 'doc',
};
export const nomsIcones = () => Object.keys(P);

export default function Icone({ n, taille = 24, className }: { n: string; taille?: number; className?: string }) {
  const dessin = P[n] ?? P[ALIAS[n] ?? ''] ?? null;
  return (
    <svg className={`bo-i${className ? ` ${className}` : ''}`} width={taille} height={taille} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">{dessin}</svg>
  );
}
