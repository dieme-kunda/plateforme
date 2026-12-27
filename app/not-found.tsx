// Adresse inconnue : page en français, à la charte, avec les trois portes utiles.
import type { Metadata } from 'next';
import EnTetePublic from '@/components/EnTetePublic';
import './pages.css';

export const metadata: Metadata = { title: 'Page introuvable — Diémé Kunda', robots: { index: false } };

export default function Introuvable() {
  return (
    <>
      <EnTetePublic />
      <main className="w pp-corps" style={{ maxWidth: 620, textAlign: 'center', justifyItems: 'center' }}>
        <p className="lab" style={{ margin: 0 }}>Erreur 404</p>
        <h1 style={{ margin: 0, fontSize: 'clamp(32px, 7vw, 46px)', lineHeight: 1.1, textWrap: 'balance' }}>Cette page n’existe pas (ou plus)</h1>
        <p style={{ margin: 0 }}>Le lien est peut-être incomplet, ou la page a changé d’adresse. Choisissez où aller :</p>
        <div style={{ display: 'grid', gap: 12, width: '100%', maxWidth: 420 }}>
          <a className="btn xl plein" href="/">Retour à l’accueil</a>
          <a className="btn o plein" href="/espace">Mon espace</a>
          <a className="btn o plein" href="/carte">Présenter ma carte</a>
        </div>
      </main>
    </>
  );
}
