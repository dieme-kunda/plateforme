import EnTetePublic from '@/components/EnTetePublic';
import EmploiPublic from '@/components/emploi/EmploiPublic';
import '../pages.css';

export const metadata = {
  title: 'Emploi & stages — Diémé Kunda',
  description: 'Chercher un stage de 3e, une alternance, un job ou un emploi près de chez soi, et se faire accompagner par la maison Diémé Kunda.',
};

export default function Emploi() {
  return <><EnTetePublic /><main className="w pp-corps"><EmploiPublic /></main></>;
}
