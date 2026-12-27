// Désinscription des e-mails, sans connexion (V8, lot L3).
// POST : clic « Se désabonner » de la messagerie (RFC 8058, corps « List-Unsubscribe=One-Click ») ou formulaire de
//        /desabonnement. Lit j (jeton) et c (catégorie, facultative) dans l'adresse ou le corps, appelle
//        desabonner_email avec la clé publique (fonction ouverte aux visiteurs) et répond par une phrase.
// GET  : n'effectue rien (les antivirus des messageries ouvrent les liens) ; renvoie vers la page de confirmation.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES = ['demandes', 'famille', 'messages', 'activites', 'engagement', 'annonces', 'equipe'];
const NEUTRE = 'Ce lien n’est plus valable. Vous pouvez régler vos e-mails dans votre espace.';

async function lire(req: Request) {
  const u = new URL(req.url);
  let j = u.searchParams.get('j'), c = u.searchParams.get('c');
  const type = req.headers.get('content-type') ?? '';
  try {
    if (type.includes('application/json')) { const b = await req.json(); j = b?.j ?? j; c = b?.c ?? c; }
    else if (type.includes('form')) { const f = await req.formData(); j = (f.get('j') as string) ?? j; c = (f.get('c') as string) ?? c; }
  } catch { /* corps vide ou illisible : on garde l'adresse */ }
  return { j: j && UUID.test(j) ? j : null, c: c && CATEGORIES.includes(c) ? c : null };
}

export async function POST(req: Request) {
  const { j, c } = await lire(req);
  if (!j) return new NextResponse(NEUTRE, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', { auth: { persistSession: false } });
  const { data, error } = await sb.rpc('desabonner_email', { p_jeton: j, p_categorie: c });
  if (error) return new NextResponse('La désinscription n’a pas pu se faire pour le moment. Réessayez plus tard, ou écrivez à contactdiemekunda@gmail.com.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new NextResponse(String(data ?? NEUTRE), { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const dest = new URL('/desabonnement', u.origin);
  const j = u.searchParams.get('j'), c = u.searchParams.get('c');
  if (j && UUID.test(j)) dest.searchParams.set('j', j);
  if (c && CATEGORIES.includes(c)) dest.searchParams.set('c', c);
  return NextResponse.redirect(dest, 303);
}
