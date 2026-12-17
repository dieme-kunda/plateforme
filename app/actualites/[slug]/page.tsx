import type { Metadata } from 'next';
import EnTetePublic from '@/components/EnTetePublic';
import FicheActualite from '@/components/actualites/FicheActualite';
import { lecturePublique } from '@/lib/lecturePublique';
import '../../pages.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { data } = await lecturePublique().from('publications').select('titre,resume,image_url').eq('slug', slug).eq('publie', true).eq('public', true).maybeSingle();
    if (!data) return { title: 'Actualité — Diémé Kunda' };
    return { title: `${data.titre} — Diémé Kunda`, description: data.resume ?? undefined,
      openGraph: { title: data.titre, description: data.resume ?? undefined, images: data.image_url ? [data.image_url] : ['/img/hutte.webp'] } };
  } catch { return { title: 'Actualité — Diémé Kunda' }; }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <><EnTetePublic /><main className="w-etroit pp-corps"><FicheActualite slug={slug} /></main></>;
}
