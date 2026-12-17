// Notification HelloAsso (à déclarer dans le compte HelloAsso : https://diemekunda.com/api/helloasso/notification).
// Le contenu reçu n'est jamais cru tel quel : on relit le paiement chez HelloAsso avant d'écrire le reçu.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { argumentsConfirmation, helloassoActif, jetonRapprochement, lireCheckout, paiementAutorise } from '@/lib/helloasso';

export const dynamic = 'force-dynamic';

const anonyme = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', { auth: { persistSession: false } });

export async function POST(req: Request) {
  if (!helloassoActif()) return NextResponse.json({ ok: true });
  let n: any = {};
  try { n = await req.json(); } catch { return NextResponse.json({ ok: true }); }
  try {
    const sb = anonyme();
    let intent: number | null = Number(n?.data?.checkoutIntentId ?? n?.data?.order?.checkoutIntentId ?? n?.checkoutIntentId) || null;
    const ref = n?.metadata?.ref ?? n?.data?.metadata?.ref;
    if (!intent && typeof ref === 'string' && /^[0-9a-f-]{36}$/i.test(ref)) {
      const { data } = await sb.rpc('intention_du_paiement', { p_ref: ref, p_jeton: jetonRapprochement() });
      intent = data ? Number(data) : null;
    }
    if (!intent) return NextResponse.json({ ok: true });
    const c = await lireCheckout(intent);
    if (paiementAutorise(c)) {
      const { error } = await sb.rpc('confirmer_paiement_en_ligne', argumentsConfirmation(intent, c));
      if (error) { console.error('[helloasso] notification :', error.message); return NextResponse.json({ ok: false }, { status: 500 }); }
    }
  } catch (e) {
    console.error('[helloasso] notification :', (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 }); // HelloAsso renverra la notification
  }
  return NextResponse.json({ ok: true });
}
