import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export const supabaseConfigured = () =>
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient((process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co'), (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll'), {
    cookies: {
      getAll() { return cookieStore.getAll(); },
      setAll(list) {
        try { list.forEach(({ name, value, options }) => cookieStore.set(name, value, options)); } catch { /* appel depuis un composant serveur */ }
      },
    },
  });
}
