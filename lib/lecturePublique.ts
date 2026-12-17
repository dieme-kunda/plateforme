// Lecture côté serveur, sans session (titres et images pour les aperçus de partage WhatsApp).
import { createClient } from '@supabase/supabase-js';
export const lecturePublique = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', { auth: { persistSession: false } });
