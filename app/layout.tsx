import type { Metadata, Viewport } from 'next';
import '@fontsource/fraunces/900.css';
import '@fontsource/fraunces/600.css';
import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/400-italic.css';
import '@fontsource/eb-garamond/500.css';
import '@fontsource/eb-garamond/600.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import './jetons-v9.css';
import './globals.css';
import MiseAJour from '@/components/MiseAJour';
import Toasts from '@/components/Toast';
import Confirmations from '@/components/Confirmer';
import { FORUM_DATE } from '@/lib/donnees';

const DESCRIPTION = `Diémé Kunda, organisation familiale : s'entraider, transmettre, bâtir. Forum des familles le ${FORUM_DATE.libelle}.`;
export const metadata: Metadata = {
  metadataBase: new URL('https://diemekunda.com'),
  title: 'Diémé Kunda — la maison familiale',
  description: DESCRIPTION,
  icons: { icon: '/favicon.ico', apple: '/apple-touch-icon.png' },
  manifest: '/manifest.webmanifest',
  // Aperçu des liens partagés (WhatsApp, Facebook, SMS) : image JPG 1200×630 (WhatsApp n'affiche pas le WebP)
  openGraph: {
    type: 'website', locale: 'fr_FR', siteName: 'Diémé Kunda', url: '/',
    title: 'Diémé Kunda — la maison familiale',
    description: `Forum des familles le ${FORUM_DATE.libelle}. S'entraider, transmettre, bâtir.`,
    images: [{ url: '/img/partage-1200x630.jpg', width: 1200, height: 630, type: 'image/jpeg', alt: `Forum des familles Diémé Kunda, ${FORUM_DATE.libelle}` }],
  },
  twitter: { card: 'summary_large_image', images: ['/img/partage-1200x630.jpg'] },
  // Ajoutée à l'écran d'accueil d'un iPhone : ouverte comme une application, nom court
  appleWebApp: { capable: true, title: 'Diémé Kunda', statusBarStyle: 'default' },
};
export const viewport: Viewport = { themeColor: '#1B283B', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        {/* Taille du texte choisie dans « Moi » : posée avant l'affichage pour éviter un saut */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('dk-texte')==='grand')document.documentElement.dataset.texte='grand'}catch(e){}" }} />
      </head>
      <body>{children}<MiseAJour /><Toasts /><Confirmations /></body>
    </html>
  );
}
