// Envoi d'un message « courrier extérieur » déjà confirmé (courrier_confirmer) : la route lit le message avec la session
// de la personne qui l'a confirmé (courrier_a_envoyer, contrôlée par la base), joint les pièces du dossier qu'elle a le
// droit de lire, puis l'envoie par Brevo. Sans clé Brevo : le message reste en brouillon, avec un message clair.
// coffre_pieces : une pièce du COFFRE (« coffre » : true) a déjà été contrôlée par courrier_a_envoyer (référent ou responsable, ou à défaut adjoint,
// du pôle, engagement signé) ; elle est lue ici avec la clé de service, puis l'envoi RÉEL est noté au journal par ce serveur
// (coffre_noter_envoi, appelable seulement avec la clé de service, et seulement pour un courrier « envoyé »).
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as clientService } from '@supabase/supabase-js';
import { MAX_PIECE, MESSAGE_PAS_BRANCHE, envoiBranche, envoyerBrevo, type AEnvoyer } from '@/lib/courrier';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reponse = (corps: Record<string, unknown>, status = 200) => NextResponse.json(corps, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  const { message } = (await req.json().catch(() => ({}))) as { message?: string };
  if (!message || !UUID.test(message)) return reponse({ statut: 'erreur', message: 'Message inconnu.' }, 400);
  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return reponse({ statut: 'erreur', message: 'Reconnectez-vous, puis réessayez.' }, 401);

  const { data, error } = await sb.rpc('courrier_a_envoyer', { p_message: message });
  if (error || !data) return reponse({ statut: 'erreur', message: 'Ce message n’est pas prêt à partir.' }, 403);
  const m = data as AEnvoyer;
  const resultat = (p: Record<string, unknown>) => sb.rpc('courrier_resultat_envoi', { p_message: message, ...p });

  if (!envoiBranche()) {
    await resultat({ p_ok: false, p_pause: true });
    return reponse({ statut: 'brouillon', message: MESSAGE_PAS_BRANCHE });
  }

  // Pièces du dossier (rangement privé « pieces » : la session lit seulement ce que voit_pieces permet)
  const pieces: { name: string; content: string }[] = [];
  let total = 0;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;   // pas d'adresse de secours codée en dur
  const admin = service && url ? clientService(url, service, { auth: { persistSession: false } }) : null;
  for (const p of (m.pieces ?? []) as (AEnvoyer['pieces'][number] & { coffre?: boolean })[]) {
    if (p.coffre && !admin) {
      await resultat({ p_ok: false, p_erreur: `La pièce « ${p.nom} » est au coffre : son envoi n’est pas encore branché sur ce serveur.` });
      return reponse({ statut: 'echec', message: `La pièce « ${p.nom} » est au coffre et ne peut pas encore partir d’ici : rien n’est parti.` });
    }
    const { data: f, error: ef } = await (p.coffre && admin ? admin : sb).storage.from('pieces').download(p.chemin);
    if (ef || !f) {
      await resultat({ p_ok: false, p_erreur: `La pièce « ${p.nom} » n’a pas pu être lue.` });
      return reponse({ statut: 'echec', message: `La pièce « ${p.nom} » n’a pas pu être lue : rien n’est parti.` });
    }
    const b = Buffer.from(await f.arrayBuffer());
    total += b.byteLength;
    if (b.byteLength > MAX_PIECE || total > MAX_PIECE) {
      await resultat({ p_ok: false, p_erreur: 'Les pièces dépassent 10 Mo.' });
      return reponse({ statut: 'echec', message: 'Les pièces dépassent 10 Mo : retirez-en une.' });
    }
    pieces.push({ name: p.nom.slice(0, 120), content: b.toString('base64') });
  }

  const r = await envoyerBrevo(m, pieces);
  if (r.ok) {
    await resultat({ p_ok: true, p_id_fournisseur: r.id });
    if (admin && (m.pieces ?? []).some((p) => (p as { coffre?: boolean }).coffre)) {
      // (vérification 3) l'envoi d'une pièce du coffre DOIT être au journal de la famille : un second essai, puis on le dit
      let { error: ej } = await admin.rpc('coffre_noter_envoi', { p_message: message });
      if (ej) ({ error: ej } = await admin.rpc('coffre_noter_envoi', { p_message: message }));
      if (ej) {
        console.error('coffre_noter_envoi', message, ej.message);
        return reponse({ statut: 'envoye', avertissement: 'Le courrier est parti, mais l’envoi de la pièce protégée n’a pas pu être noté au journal de la famille. Prévenez la direction du pôle.' });
      }
    }
    return reponse({ statut: 'envoye' });
  }
  await resultat({ p_ok: false, p_erreur: r.erreur });
  return reponse({ statut: 'echec', message: r.erreur });
}
