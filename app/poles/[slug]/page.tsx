// Page publique d'un pôle (/poles/juridique, /poles/solidarite…) : contenu fixe, rendu à la construction.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PagePole from '@/components/site/PagePole';
import { POLES_SITE, poleSite } from '@/components/site/poles';
import '../../site.css';

export const dynamicParams = false;
export function generateStaticParams() { return POLES_SITE.map((p) => ({ slug: p.id })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = poleSite(slug);
  if (!p) return { title: 'Les pôles — Diémé Kunda' };
  return { title: `${p.nom} — Diémé Kunda`, description: `${p.phrase} Ce que le pôle fait pour les familles de la maison Diémé Kunda.`,
    openGraph: { title: `${p.nom} — Diémé Kunda`, images: [{ url: '/img/partage-maison-1200x630.jpg', width: 1200, height: 630, type: 'image/jpeg', alt: 'Diémé Kunda, la maison familiale' }] } };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = poleSite(slug);
  if (!p) notFound();
  return <PagePole p={p} />;
}
