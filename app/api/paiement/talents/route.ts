// Don « Talents » (coups_de_main.sql) : le petit don choisi sur la carte « Merci ! » après une mise en relation.
// Même circuit que les autres dons : la base ouvre le paiement (talents_ouvrir_don → ouvrir_paiement_en_ligne, objet « don »,
// montant fixé par la base), HelloAsso encaisse, le webhook existant rapproche. Aucun argent ne passe entre membres.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { creerCheckout, helloassoActif, jetonRapprochement } from '@/lib/helloasso';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!helloassoActif()) return NextResponse.json({ erreur: 'Le paiement en ligne n’est pas encore ouvert. Vous pourrez remettre votre don à la trésorerie.' }, { status: 503 });
  let corps: { relation?: string } = {};
  try { corps = await req.json(); } catch { /* corps vide */ }
  if (!/^[0-9a-f-]{36}$/i.test(String(corps.relation ?? ''))) return NextResponse.json({ erreur: 'Don inconnu.' }, { status: 400 });

  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return NextResponse.json({ erreur: 'Connectez-vous pour donner en ligne.' }, { status: 401 });
  const { data: p, error } = await sb.rpc('talents_ouvrir_don', { p_relation: corps.relation });
  if (error || !p?.id) return NextResponse.json({ erreur: error?.code === 'P0001' ? error.message : 'Le don n’a pas pu s’ouvrir. Réessayez dans un moment.' }, { status: 400 });

  const origine = new URL(req.url).origin;
  const ref = p.id as string;
  try {
    const intention = await creerCheckout({
      montantCents: Math.round(Number(p.montant) * 100), libelle: String(p.libelle ?? 'Don à Diémé Kunda'), don: true, ref, echeances: 1,
      retour: `${origine}/paiement/retour?ref=${ref}`, erreur: `${origine}/paiement/retour?ref=${ref}&echec=1`, abandon: `${origine}/espace#talents`,
      payeur: { prenom: p.prenom, nom: p.nom, email: p.email },
    });
    const { error: e2 } = await sb.rpc('attacher_checkout', { p_id: ref, p_intent: intention.id, p_jeton: jetonRapprochement() });
    if (e2) return NextResponse.json({ erreur: 'Le don n’a pas pu s’ouvrir. Réessayez dans un instant.' }, { status: 500 });
    return NextResponse.json({ url: intention.redirectUrl });
  } catch (e) {
    console.error('[helloasso] don talents :', (e as Error).message);
    return NextResponse.json({ erreur: 'HelloAsso ne répond pas pour le moment. Réessayez dans quelques minutes.' }, { status: 502 });
  }
}
