import type { Metadata } from 'next';
import EnTetePublic from '@/components/EnTetePublic';
import FicheActivite from '@/components/actualites/FicheActivite';
import { lecturePublique } from '@/lib/lecturePublique';
import '../../pages.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { data } = await lecturePublique().from('evenements').select('titre,accroche,photo_url').eq('slug', slug).eq('statut', 'publie').eq('public', true).maybeSingle();
    if (!data) return { title: 'Activité — Diémé Kunda' };
    return { title: `${data.titre} — Diémé Kunda`, description: data.accroche ?? undefined,
      openGraph: { title: data.titre, description: data.accroche ?? undefined, images: data.photo_url ? [data.photo_url] : ['/img/rassemblement.webp'] } };
  } catch { return { title: 'Activité — Diémé Kunda' }; }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <><EnTetePublic /><main className="w-etroit pp-corps"><FicheActivite slug={slug} /></main></>;
}
