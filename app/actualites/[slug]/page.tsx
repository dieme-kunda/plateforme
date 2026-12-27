import type { Metadata } from 'next';
import CadreSite from '@/components/site/CadreSite';
import FicheActualite from '@/components/actualites/FicheActualite';
import { redirect } from 'next/navigation';
import { lecturePublique } from '@/lib/lecturePublique';
import { ANCIENNES_ADRESSES } from '@/lib/donnees';
import '../../site.css';
import '../../pages.css';

// Sans vraie photo : l'aperçu de partage est généré aux couleurs de la maison (/partage : titre, pôle, date ; jamais une illustration).
const PARTAGE_MAISON = { url: '/img/partage-maison-1200x630.jpg', width: 1200, height: 630, type: 'image/jpeg', alt: 'Diémé Kunda, la maison familiale' };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { data } = await lecturePublique().from('publications').select('titre,resume,image_url').eq('slug', slug).eq('publie', true).eq('public', true).maybeSingle();
    // Jamais d'aperçu de partage pour un contenu de démonstration (« Essai · »)
    if (!data || /^\s*essai([^\p{L}]|$)/iu.test(data.titre ?? '')) return { title: 'Actualité — Diémé Kunda' };
    return { title: `${data.titre} — Diémé Kunda`, description: data.resume ?? undefined,
      openGraph: { title: data.titre, description: data.resume ?? undefined, images: data.image_url ? [data.image_url] : [{ ...PARTAGE_MAISON, url: `/partage?a=${encodeURIComponent(slug)}`, type: 'image/png' }] } };
  } catch { return { title: 'Actualité — Diémé Kunda' }; }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Lien ancien partagé sur WhatsApp : si la publication a été renommée (C6), on renvoie vers la nouvelle adresse
  const nouvelle = ANCIENNES_ADRESSES[slug];
  if (nouvelle) {
    let existe = true;
    try { const { data } = await lecturePublique().from('publications').select('id').eq('slug', slug).maybeSingle(); existe = !!data; } catch { /* base injoignable : on garde l'adresse */ }
    if (!existe) redirect(`/actualites/${nouvelle}`);
  }
  return <CadreSite etroit><FicheActualite slug={slug} /></CadreSite>;
}
