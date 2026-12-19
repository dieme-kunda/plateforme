// Envoie les notifications en attente (file notifications_push) sur les téléphones abonnés.
// Appelé sans attendre par l'espace et le back-office ; protégé côté base par le jeton PUSH_SECRET.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { VAPID_PUBLIC } from '@/lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Notif = { id: number; titre: string; corps: string; url: string; abonnements: { endpoint: string; p256dh: string; auth: string }[] | null };

export async function POST() {
  const jeton = process.env.PUSH_SECRET, prive = process.env.VAPID_PRIVATE_KEY;
  if (!jeton || !prive) return NextResponse.json({ actif: false });
  webpush.setVapidDetails('mailto:contactdiemekunda@gmail.com', VAPID_PUBLIC, prive);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', { auth: { persistSession: false } });
  const { data, error } = await sb.rpc('push_a_envoyer', { p_jeton: jeton });
  if (error) return NextResponse.json({ erreur: 'file' }, { status: 500 });
  const file = (data ?? []) as Notif[];
  const envoyees: number[] = []; const expires = new Set<string>();
  await Promise.all(file.map(async (n) => {
    const corps = JSON.stringify({ titre: n.titre, corps: n.corps, url: n.url, tag: `dk-${n.id}` });
    let ok = false;
    for (const a of n.abonnements ?? []) {
      try { await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, corps, { TTL: 86400 }); ok = true; }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) expires.add(a.endpoint); }
    }
    if (ok || !(n.abonnements ?? []).length) envoyees.push(n.id);
  }));
  if (envoyees.length || expires.size) await sb.rpc('push_envoyes', { p_jeton: jeton, p_ids: envoyees, p_expires: [...expires] });
  return NextResponse.json({ envoyees: envoyees.length });
}
