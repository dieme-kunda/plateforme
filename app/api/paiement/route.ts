// Paiement en ligne : ouvre un paiement HelloAsso pour le membre connecté (le montant est fixé par la base)
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { creerCheckout, helloassoActif, helloassoEnPause, jetonRapprochement, modeTest } from '@/lib/helloasso';

export const dynamic = 'force-dynamic';

export async function GET() {
  // En pause (HELLOASSO_PAUSE) : actif=false, les écrans gardent « paiement en ligne bientôt ouvert, payez au forum »
  return NextResponse.json({ actif: helloassoActif(), pause: helloassoEnPause(), test: helloassoActif() && modeTest() });
}

const OBJETS = ['carte', 'cotisation_mensuelle', 'cotisation_senior', 'don', 'cotisation_par_carte', 'pour_proche', 'cagnotte'];

export async function POST(req: Request) {
  if (!helloassoActif()) return NextResponse.json({ erreur: 'Le paiement en ligne n’est pas encore ouvert. Payez au forum ou auprès de la trésorerie.' }, { status: 503 });
  let corps: { objet?: string; montant?: number; numero?: string; nom?: string; pour?: string; echeances?: number; slug?: string; enveloppe?: string; email?: string } = {};
  try { corps = await req.json(); } catch { /* corps vide */ }
  if (!corps.objet || !OBJETS.includes(corps.objet)) return NextResponse.json({ erreur: 'Paiement inconnu.' }, { status: 400 });

  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  const cagnotte = corps.objet === 'cagnotte';              // don à une cagnotte : possible sans compte si elle est publique
  if (!u.user && !cagnotte) return NextResponse.json({ erreur: 'Connectez-vous pour payer en ligne.' }, { status: 401 });
  const slugCagnotte = cagnotte && /^[a-z0-9-]{3,80}$/.test(String(corps.slug ?? '')) ? String(corps.slug) : '';
  if (cagnotte && !slugCagnotte) return NextResponse.json({ erreur: 'Cagnotte inconnue.' }, { status: 400 });

  const proche = corps.objet === 'pour_proche';             // payer la carte ou la cotisation d'un parent, d'un oncle…
  if (proche && !['carte', 'cotisation_mensuelle'].includes(String(corps.pour))) return NextResponse.json({ erreur: 'Paiement inconnu.' }, { status: 400 });
  const mensuelle = corps.objet === 'cotisation_par_carte'; // 12 mensualités débitées chaque mois sur la carte
  const { data: p, error } = cagnotte
    ? await sb.rpc('ouvrir_don_cagnotte', { p_slug: slugCagnotte, p_enveloppe: String(corps.enveloppe ?? ''), p_montant: Number(corps.montant), p_nom: String(corps.nom ?? ''), p_email: String(corps.email ?? '') })
    : proche
    ? await sb.rpc('ouvrir_paiement_pour', { p_numero: String(corps.numero ?? ''), p_nom: String(corps.nom ?? ''), p_objet: corps.pour, p_echeances: corps.echeances === 12 ? 12 : 1 })
    : mensuelle
    ? await sb.rpc('ouvrir_cotisation_mensuelle')
    : await sb.rpc('ouvrir_paiement_en_ligne', { p_objet: corps.objet, p_montant: corps.objet === 'don' ? Number(corps.montant) : null });
  // Seuls les messages écrits pour les familles (levés par la base) sont montrés ; le reste reste interne
  if (error || !p) return NextResponse.json({ erreur: error?.code === 'P0001' ? error.message : 'Le paiement n’a pas pu s’ouvrir. Réessayez dans un moment.' }, { status: 400 });
  // ouvrir_paiement_pour renvoie { erreur } (au lieu d'une exception) pour que l'essai raté reste compté dans la limite de 10 par heure
  if (typeof p.erreur === 'string') return NextResponse.json({ erreur: p.erreur }, { status: 400 });
  if (!p.id) return NextResponse.json({ erreur: 'Le paiement n’a pas pu s’ouvrir. Réessayez dans un moment.' }, { status: 400 });

  const origine = new URL(req.url).origin;
  const ref = p.id as string;
  try {
    const intention = await creerCheckout({
      // carte_renouvellement : en décembre l'échéancier couvre l'année suivante (12 mois) : la base donne le libellé exact
      montantCents: Math.round(Number(p.montant) * 100), libelle: Number(p.echeances) > 1 ? (p.libelle_echeancier ?? `${p.libelle} (${p.echeances} mois)`) : p.libelle,
      don: corps.objet === 'don' || cagnotte, ref, echeances: Number(p.echeances ?? 1),
      retour: `${origine}/paiement/retour?ref=${ref}${slugCagnotte ? `&c=${slugCagnotte}` : ''}`,
      erreur: `${origine}/paiement/retour?ref=${ref}&echec=1${slugCagnotte ? `&c=${slugCagnotte}` : ''}`,
      abandon: slugCagnotte ? `${origine}/cagnotte/${slugCagnotte}` : `${origine}/espace#paiements`,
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
