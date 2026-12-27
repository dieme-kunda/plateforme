import type { Metadata } from 'next';
import CadreSite from '@/components/site/CadreSite';
import FicheActivite from '@/components/actualites/FicheActivite';
import { lecturePublique } from '@/lib/lecturePublique';
import '../../site.css';
import '../../pages.css';

// Sans vraie photo : l'aperçu de partage est généré aux couleurs de la maison (/partage : titre, pôle, date ; jamais une illustration).
const PARTAGE_MAISON = { url: '/img/partage-maison-1200x630.jpg', width: 1200, height: 630, type: 'image/jpeg', alt: 'Diémé Kunda, la maison familiale' };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { data } = await lecturePublique().from('evenements').select('titre,accroche,photo_url').eq('slug', slug).eq('statut', 'publie').eq('public', true).maybeSingle();
    // Jamais d'aperçu de partage pour un contenu de démonstration (« Essai · »)
    if (!data || /^\s*essai([^\p{L}]|$)/iu.test(data.titre ?? '')) return { title: 'Activité — Diémé Kunda' };
    return { title: `${data.titre} — Diémé Kunda`, description: data.accroche ?? undefined,
      openGraph: { title: data.titre, description: data.accroche ?? undefined, images: data.photo_url ? [data.photo_url] : [{ ...PARTAGE_MAISON, url: `/partage?e=${encodeURIComponent(slug)}`, type: 'image/png' }] } };
  } catch { return { title: 'Activité — Diémé Kunda' }; }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <CadreSite etroit><FicheActivite slug={slug} /></CadreSite>;
}
