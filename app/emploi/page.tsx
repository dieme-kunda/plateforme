import CadreSite from '@/components/site/CadreSite';
import EmploiPublic from '@/components/emploi/EmploiPublic';
import '../site.css';
import '../pages.css';

export const metadata = {
  title: 'Emploi et stages — Diémé Kunda',
  description: 'Chercher un stage de 3e, une alternance, un job ou un emploi près de chez soi, et se faire accompagner par la maison Diémé Kunda.',
};

export default function Emploi() {
  return <CadreSite><EmploiPublic /></CadreSite>;
}
