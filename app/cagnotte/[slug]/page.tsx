import type { Metadata } from 'next';
import EnTetePublic from '@/components/EnTetePublic';
import CagnotteBloc from '@/components/actualites/CagnotteBloc';
import { lecturePublique } from '@/lib/lecturePublique';
import '../../pages.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { data } = await lecturePublique().from('cagnottes').select('titre').eq('slug', slug).eq('public', true).maybeSingle();
    const t = data?.titre ?? 'Cagnotte de recueillement';
    return { title: `${t} — Diémé Kunda`, description: 'La maison Diémé Kunda accompagne la famille. Chaque participation compte.',
      openGraph: { title: t, description: 'La maison Diémé Kunda accompagne la famille.', images: ['/img/solidarite.webp'] } };
  } catch { return { title: 'Cagnotte — Diémé Kunda' }; }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <><EnTetePublic /><main className="w-etroit pp-corps"><CagnotteBloc slug={slug} /></main></>;
}
