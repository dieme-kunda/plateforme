'use client';
// Petits outils partagés par l'espace de la famille (D) : pictogramme, dates en mots, initiale.
import Icone from '@/components/bo/commun/Icone';

/** Pictogramme décoratif (le mot écrit à côté porte le sens). */
export const I = ({ n, className }: { n: string; className?: string }) => <Icone n={n} className={className ? `ed-i ${className}` : 'ed-i'} />;

const TZ = 'Europe/Paris';
/** « lundi 25 janvier » (une date AAAA-MM-JJ est lue à midi, pour ne jamais changer de jour). */
export const jourMots = (d?: string | null, annee = false) => {
  if (!d) return '';
  const x = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d);
  return new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', ...(annee ? { year: 'numeric' } : {}) }).format(x);
};
/** Pastille de date de l'agenda : « mar. », « 9 », « nov. » */
export const pastilleDate = (d: string) => {
  const x = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, ...o }).format(x);
  return { jour: f({ weekday: 'short' }), num: f({ day: 'numeric' }), mois: f({ month: 'short' }) };
};
export const initiale = (p?: string | null) => (p ?? '').trim().charAt(0).toUpperCase() || '·';
/** Première lettre en majuscule (les phrases de la base commencent parfois par une minuscule). */
export const majuscule = (s?: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

/** Pastille de date de l'agenda (aperçu et carte des membres). */
export function JourAgenda({ date }: { date: string }) {
  const p = pastilleDate(date);
  return <div className="ed-jour" aria-hidden="true"><span>{p.jour}</span><b>{p.num}</b><span>{p.mois}</span></div>;
}
