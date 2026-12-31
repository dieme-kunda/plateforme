// La ligne « à qui », datée : « C'est à vous : … » ou « C'est à nous : … ».
import { ligneTour } from '@/lib/moteur/affichage';
import type { Aide } from '@/lib/moteur/types';

export default function LigneTour({ aide }: { aide: Aide }) {
  const t = ligneTour(aide);
  if (!t.texte) return null;
  return <p className={`mt-tour ${t.genre}`} data-tour={t.genre}>{t.texte}</p>;
}
