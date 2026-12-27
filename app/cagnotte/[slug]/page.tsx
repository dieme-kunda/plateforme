import type { Metadata } from 'next';
import CadreSite from '@/components/site/CadreSite';
import CagnotteBloc from '@/components/actualites/CagnotteBloc';
import { lecturePublique } from '@/lib/lecturePublique';
import '../../site.css';
import '../../pages.css';

// Sans vraie photo : l'aperçu de partage reprend l'identité de la maison (jamais une illustration d'activité).
const PARTAGE_MAISON = { url: '/img/partage-maison-1200x630.jpg', width: 1200, height: 630, type: 'image/jpeg', alt: 'Diémé Kunda, la maison familiale' };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { data } = await lecturePublique().from('cagnottes').select('titre').eq('slug', slug).eq('public', true).maybeSingle();
    const t = data?.titre ?? 'Cagnotte de recueillement';
    return { title: `${t} — Diémé Kunda`, description: 'La maison Diémé Kunda accompagne la famille. Chaque participation compte.',
      openGraph: { title: t, description: 'La maison Diémé Kunda accompagne la famille.', images: [PARTAGE_MAISON] } };
  } catch { return { title: 'Cagnotte — Diémé Kunda' }; }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <CadreSite etroit><CagnotteBloc slug={slug} /></CadreSite>;
}
