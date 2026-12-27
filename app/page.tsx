import { preload } from 'react-dom';
import Site from '@/components/Site';
import './site.css';

export default function Accueil() {
  // Les deux polices du premier écran (titre en Fraunces, texte en Atkinson) partent avec la page
  preload('/polices/fraunces-latin-variable.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  preload('/polices/atkinson-next-latin-400.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  return <div className="site"><Site /></div>;
}
