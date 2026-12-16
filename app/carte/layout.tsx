import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Ma carte — Diémé Kunda',
  description: 'Présenter ma carte Diémé Kunda en plein écran, même sans réseau.',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: '#1B283B', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
