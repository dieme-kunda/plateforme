// « M'envoyer une notification de test » (notifications_activation, décision du président du 28/12) : envoi IMMÉDIAT de
// l'essai que la personne vient de demander (envoyer_notification_test), sans attendre le passage des 2 minutes.
// Sécurité :
//  - la personne est reconnue par SA session Supabase (cookies, vérifiée par auth.getUser() auprès de Supabase) ;
//  - la route ne peut envoyer que les notifications de type test.notification de CETTE personne, créées il y a moins de
//    10 minutes et pas encore parties (notification_test_a_envoyer) : rien d'autre, rien pour personne d'autre ;
//  - le jeton d'envoi (PUSH_SECRET) reste sur le serveur, il n'est jamais renvoyé au navigateur ;
//  - les essais sont limités par la base (3 par heure et par personne).
// Les heures calmes ne s'appliquent pas à l'essai : la personne vient de le demander (documenté dans notifications_activation.sql).
import { NextResponse } from 'next/server';
import { createClient as clientPublic } from '@supabase/supabase-js';
import webpush from 'web-push';
import { VAPID_PUBLIC } from '@/lib/push';
import { urgencePush } from '@/lib/push-urgence';
import { createClient as clientSession } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Essai = { id: number; titre: string; corps: string | null; url: string | null; priorite: number | null; urgente?: boolean | null;
  abonnements: { endpoint: string; p256dh: string; auth: string }[] | null };

export async function POST(req: Request) {
  // Même origine seulement (pas d'appel depuis un autre site avec les cookies de la personne).
  // Vérification : on compare l'Origin envoyée par le navigateur à l'hôte auquel la requête est adressée (Host, ou
  // X-Forwarded-Host derrière Vercel) et non à req.url, dont l'hôte peut être « localhost » côté serveur (constaté avec
  // next start : toute requête légitime était refusée). Origin illisible ou « null » : refusé. Sec-Fetch-Site cross-site : refusé.
  if (req.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ erreur: 'origine' }, { status: 403 });
  const origine = req.headers.get('origin');
  if (origine) {
    const hote = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0].trim().toLowerCase();
    let hoteOrigine = '';
    try { hoteOrigine = new URL(origine).host.toLowerCase(); } catch { /* « null » ou illisible */ }
    if (!hote || !hoteOrigine || hoteOrigine !== hote) return NextResponse.json({ erreur: 'origine' }, { status: 403 });
  }

  const jeton = process.env.PUSH_SECRET;
  const prive = process.env.VAPID_PRIVATE_KEY;
  if (!jeton || !prive) return NextResponse.json({ envoyees: 0, raison: 'envoi_planifie' }); // l'envoi des 2 minutes s'en charge

  const session = await clientSession();
  const { data: u } = await session.auth.getUser();
  const moi = u.user?.id;
  if (!moi) return NextResponse.json({ erreur: 'connexion' }, { status: 401 });

  const sb = clientPublic(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', { auth: { persistSession: false } });
  const { data, error } = await sb.rpc('notification_test_a_envoyer', { p_jeton: jeton, p_profil: moi });
  if (error) return NextResponse.json({ envoyees: 0, raison: 'base' });
  const essais = (data ?? []) as Essai[];

  webpush.setVapidDetails('mailto:contactdiemekunda@gmail.com', VAPID_PUBLIC, prive);
  let envoyees = 0;
  for (const n of essais) {
    const expires: string[] = [];
    let ok = false;
    const charge = JSON.stringify({ titre: n.titre, corps: n.corps ?? '', url: n.url || '/espace', tag: `dk-${n.id}`, priorite: n.priorite ?? 1, urgente: false });
    for (const a of n.abonnements ?? []) {
      try {
        await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, charge, { TTL: 3600, urgency: urgencePush({ type: 'test.notification', priorite: n.priorite }) });
        ok = true;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) expires.push(a.endpoint);
      }
    }
    // Toujours noter le résultat (même en cas d'échec), pour ne pas laisser l'essai « en cours »
    await sb.rpc('notification_test_envoyee', { p_jeton: jeton, p_profil: moi, p_id: n.id, p_ok: ok, p_expires: expires });
    if (ok) envoyees++;
  }
  return NextResponse.json({ envoyees });
}
