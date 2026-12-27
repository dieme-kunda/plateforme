// Retour de HelloAsso : on vérifie le paiement auprès de HelloAsso avant d'écrire le reçu
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { confirmerTout, helloassoConfigure, jetonRapprochement, lireCheckout, paiementAutorise } from '@/lib/helloasso';

export const dynamic = 'force-dynamic';

// Client sans session : le reçu en ligne n'est « encaissé » par personne
const anonyme = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', { auth: { persistSession: false } });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const echec = !!url.searchParams.get('echec');
  const c = url.searchParams.get('c');
  const cagnotte = c && /^[a-z0-9-]{3,80}$/.test(c) ? c : null;   // don à une cagnotte : retour sur sa page
  const vers = (etat: string, recu?: string | null) => {
    const d = new URL(cagnotte ? `/cagnotte/${cagnotte}` : '/espace', url.origin);
    d.searchParams.set('paiement', etat);
    if (recu) d.searchParams.set('recu', recu);
    if (!cagnotte) d.hash = 'paiements';
    return NextResponse.redirect(d);
  };
  if (!helloassoConfigure()) return vers(echec ? 'echec' : 'attente');
  try {
    const sb = anonyme();
    let intent = Number(url.searchParams.get('checkoutIntentId')) || null;
    const ref = url.searchParams.get('ref');
    if (!intent && ref && /^[0-9a-f-]{36}$/i.test(ref)) {
      const { data } = await sb.rpc('intention_du_paiement', { p_ref: ref, p_jeton: jetonRapprochement() });
      intent = data ? Number(data) : null;
    }
    if (!intent) return vers(echec ? 'echec' : 'attente');
    const c = await lireCheckout(intent);
    if (!paiementAutorise(c)) return vers(echec ? 'echec' : 'attente');
    const recu = await confirmerTout(sb, intent, c);
    if (!recu) return vers('attente');
    return vers('ok', recu);
  } catch {
    return vers('attente');
  }
}
