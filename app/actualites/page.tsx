import CadreSite from '@/components/site/CadreSite';
import ListeActualites from '@/components/actualites/ListeActualites';
import '../site.css';

export const metadata = { title: 'Actualités — Diémé Kunda', description: 'Les rendez-vous, les cours, les nouvelles et le carnet des familles de la maison Diémé Kunda.' };

export default function Actualites() {
  return <CadreSite><ListeActualites /></CadreSite>;
}
