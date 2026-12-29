// Lot M (messagerie_defauts) : le service worker appelle cette route quand on touche une notification sur le téléphone.
// Elle marque lue CETTE notification, pour la personne connectée seulement (cookie de session, fonction
// marquer_notification_touchee qui vérifie que la notification est à elle). Même origine exigée : un autre site
// ne peut pas la déclencher. Rien n'est renvoyé d'autre qu'un statut.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function memeOrigine(req: Request) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const origine = req.headers.get('origin');
  if (!origine) return site === 'same-origin';
  try { return new URL(origine).host === (req.headers.get('x-forwarded-host') ?? req.headers.get('host')); } catch { return false; }
}

export async function POST(req: Request) {
  if (!memeOrigine(req)) return new NextResponse(null, { status: 403 });
  let id: unknown;
  try { ({ id } = await req.json()); } catch { return new NextResponse(null, { status: 400 }); }
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return new NextResponse(null, { status: 400 });
  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return new NextResponse(null, { status: 401 });
  const { error } = await sb.rpc('marquer_notification_touchee', { p_id: id });
  return new NextResponse(null, { status: error ? 500 : 204 });
}
