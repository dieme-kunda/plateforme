import type { Metadata, Viewport } from 'next';
import '@fontsource/fraunces/900.css';
import '@fontsource/fraunces/600.css';
import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/400-italic.css';
import '@fontsource/eb-garamond/500.css';
import '@fontsource/eb-garamond/600.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import './globals.css';
import MiseAJour from '@/components/MiseAJour';
import { FORUM_DATE } from '@/lib/donnees';

export const metadata: Metadata = {
  title: 'Diémé Kunda — la maison familiale',
  description: `Diémé Kunda, organisation familiale : s'entraider, transmettre, bâtir. Forum des familles le ${FORUM_DATE.libelle}.`,
  icons: { icon: '/favicon.ico', apple: '/apple-touch-icon.png' },
  manifest: '/manifest.webmanifest',
};
export const viewport: Viewport = { themeColor: '#1B283B', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        {/* Taille du texte choisie dans « Moi » : posée avant l'affichage pour éviter un saut */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('dk-texte')==='grand')document.documentElement.dataset.texte='grand'}catch(e){}" }} />
      </head>
      <body>{children}<MiseAJour /></body>
    </html>
  );
}
