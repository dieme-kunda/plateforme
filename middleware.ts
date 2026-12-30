import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  let user: unknown = null;
  try { user = (await supabase.auth.getUser()).data.user; } catch { /* réseau indisponible */ }
  const p = request.nextUrl.pathname;
  if (!user && (p.startsWith('/espace') || p.startsWith('/admin') || p.startsWith('/bienvenue') || p.startsWith('/mot-de-passe'))) {
    const url = request.nextUrl.clone();
    url.pathname = '/connexion';
    url.search = '';
    url.searchParams.set('suite', p + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return response;
}

// /api/referentiels (suggestions pendant la saisie, données publiques) et /vocal/ (encodeur MP3 des vocaux, fichiers fixes) :
// pas de session à rafraîchir, réponse plus rapide
export const config = { matcher: ['/((?!_next/static|_next/image|img/|vocal/|favicon.ico|apple-touch-icon.png|manifest.webmanifest|api/referentiels).*)'] };
