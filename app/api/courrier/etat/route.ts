// État de la mise en service du courrier (page de la présidence) : seulement des oui / non, jamais une valeur de clé.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { courrierEnPause } from '@/lib/courrier';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const sb = await createClient();
  const { error } = await sb.rpc('courrier_etat');
  if (error) return NextResponse.json({ erreur: 'Réservé à la présidence.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://diemekunda.com').replace(/\/+$/, '');
  return NextResponse.json({
    brevo: !!process.env.BREVO_API_KEY,
    secret: !!process.env.COURRIER_WEBHOOK_SECRET,
    service: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    pause: courrierEnPause(),
    webhook: `${site}/api/courrier/entrant`,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
