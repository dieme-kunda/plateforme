import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const brut = url.searchParams.get('suite') || '';
  // Seulement un chemin interne : jamais de redirection vers un autre site
  const suite = brut.startsWith('/') && !brut.startsWith('//') && !brut.startsWith('/\\') ? brut : '/espace';
  if (code) {
    const sb = await createClient();
    await sb.auth.exchangeCodeForSession(code);
    const { data } = await sb.from('profils').select('charte_signee_le, fiche_complete').single();
    if (!data?.charte_signee_le || !data?.fiche_complete) return NextResponse.redirect(new URL('/bienvenue', url.origin));
  }
  return NextResponse.redirect(new URL(suite, url.origin));
}
