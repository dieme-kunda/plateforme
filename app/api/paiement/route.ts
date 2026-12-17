// Paiement en ligne : ouvre un paiement HelloAsso pour le membre connecté (le montant est fixé par la base)
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { creerCheckout, helloassoActif, jetonRapprochement, modeTest } from '@/lib/helloasso';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ actif: helloassoActif(), test: helloassoActif() && modeTest() });
}

const OBJETS = ['carte', 'cotisation_mensuelle', 'cotisation_senior', 'don', 'cotisation_par_carte', 'pour_proche'];

export async function POST(req: Request) {
  if (!helloassoActif()) return NextResponse.json({ erreur: 'Le paiement en ligne n’est pas encore ouvert. Payez au forum ou auprès de la trésorerie.' }, { status: 503 });
  let corps: { objet?: string; montant?: number; numero?: string; nom?: string; pour?: string; echeances?: number } = {};
  try { corps = await req.json(); } catch { /* corps vide */ }
  if (!corps.objet || !OBJETS.includes(corps.objet)) return NextResponse.json({ erreur: 'Paiement inconnu.' }, { status: 400 });

  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return NextResponse.json({ erreur: 'Connectez-vous pour payer en ligne.' }, { status: 401 });

  const proche = corps.objet === 'pour_proche';             // payer la carte ou la cotisation d'un parent, d'un oncle…
  if (proche && !['carte', 'cotisation_mensuelle'].includes(String(corps.pour))) return NextResponse.json({ erreur: 'Paiement inconnu.' }, { status: 400 });
  const mensuelle = corps.objet === 'cotisation_par_carte'; // 12 mensualités débitées chaque mois sur la carte
  const { data: p, error } = proche
    ? await sb.rpc('ouvrir_paiement_pour', { p_numero: String(corps.numero ?? ''), p_nom: String(corps.nom ?? ''), p_objet: corps.pour, p_echeances: corps.echeances === 12 ? 12 : 1 })
    : mensuelle
    ? await sb.rpc('ouvrir_cotisation_mensuelle')
    : await sb.rpc('ouvrir_paiement_en_ligne', { p_objet: corps.objet, p_montant: corps.objet === 'don' ? Number(corps.montant) : null });
  if (error || !p) return NextResponse.json({ erreur: error?.message ?? 'Le paiement n’a pas pu s’ouvrir.' }, { status: 400 });

  const origine = new URL(req.url).origin;
  const ref = p.id as string;
  try {
    const intention = await creerCheckout({
      montantCents: Math.round(Number(p.montant) * 100), libelle: Number(p.echeances) > 1 ? `${p.libelle} (12 mois, débitée chaque mois)` : p.libelle,
      don: corps.objet === 'don', ref, echeances: Number(p.echeances ?? 1),
      retour: `${origine}/paiement/retour?ref=${ref}`,
      erreur: `${origine}/paiement/retour?ref=${ref}&echec=1`,
      abandon: `${origine}/espace#carte`,
      payeur: { prenom: p.prenom, nom: p.nom, email: p.email },
    });
    const { error: e2 } = await sb.rpc('attacher_checkout', { p_id: ref, p_intent: intention.id, p_jeton: jetonRapprochement() });
    if (e2) return NextResponse.json({ erreur: 'Le paiement n’a pas pu s’ouvrir. Réessayez dans un instant.' }, { status: 500 });
    return NextResponse.json({ url: intention.redirectUrl });
  } catch (e) {
    console.error('[helloasso] ouverture du paiement :', (e as Error).message);
    return NextResponse.json({ erreur: 'HelloAsso ne répond pas pour le moment. Réessayez dans quelques minutes.' }, { status: 502 });
  }
}
