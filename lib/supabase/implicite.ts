'use client';
// Client sans PKCE, seulement pour ENVOYER un lien par e-mail (code, mot de passe oublié) :
// le lien reçu fonctionne alors dans n'importe quel navigateur (Gmail, Safari, autre appareil).
import { createClient as creer } from '@supabase/supabase-js';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co';
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll';

let c: ReturnType<typeof creer> | null = null;
export const clientLien = () => (c ??= creer(URL, KEY, { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }));
