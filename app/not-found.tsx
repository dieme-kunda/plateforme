// Adresse inconnue : page en français, à la charte, avec les trois portes utiles.
import type { Metadata } from 'next';
import CadreSite from '@/components/site/CadreSite';
import './site.css';

export const metadata: Metadata = { title: 'Page introuvable — Diémé Kunda', robots: { index: false } };

export default function Introuvable() {
  return (
    <CadreSite etroit>
      <div className="introuvable">
        <p className="sur-titre">Erreur 404</p>
        <h1>Cette page n’existe pas (ou plus)</h1>
        <p>Le lien est peut-être incomplet, ou la page a changé d’adresse. Choisissez où aller :</p>
        <div className="introuvable-btns">
          <a className="btn" href="/">Retour à l’accueil</a>
          <a className="btn contour" href="/espace">Mon espace</a>
          <a className="btn contour" href="/carte">Présenter ma carte</a>
        </div>
      </div>
    </CadreSite>
  );
}
