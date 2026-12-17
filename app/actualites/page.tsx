import EnTetePublic from '@/components/EnTetePublic';
import ListeActualites from '@/components/actualites/ListeActualites';
import '../pages.css';

export const metadata = { title: 'Actualités — Diémé Kunda', description: 'Les rendez-vous, les cours, les nouvelles et le carnet des familles de la maison Diémé Kunda.' };

export default function Actualites() {
  return <><EnTetePublic /><main className="w pp-corps"><ListeActualites /></main></>;
}
