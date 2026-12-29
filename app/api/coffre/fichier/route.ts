// Ouvrir une pièce du COFFRE côté équipe (coffre_pieces, vérification I4). La personne ne signe jamais le lien elle-même :
// 1. coffre_ouvrir avec SA session (la base vérifie référent ou responsable du pôle, ou à défaut son adjoint, + engagement signé, et écrit le journal
//    que la famille voit) ; 2. ce serveur signe un lien de 60 secondes avec la clé de service, pour ce seul chemin.
// La clé de service vient de l'environnement du serveur (jamais du navigateur, jamais d'un fichier).
import { NextResponse } from 'next/server';
import { createClient as clientService } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reponse = (corps: Record<string, unknown>, status = 200) => NextResponse.json(corps, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  const { piece, telecharger } = (await req.json().catch(() => ({}))) as { piece?: string; telecharger?: boolean };
  if (!piece || !UUID.test(piece)) return reponse({ erreur: 'Pièce inconnue.' }, 400);
  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return reponse({ erreur: 'Reconnectez-vous, puis réessayez.' }, 401);
  // contrôle + journal par la base, avec la session de la personne
  const { data, error } = await sb.rpc('coffre_ouvrir', { p_piece: piece, p_telecharger: !!telecharger });
  if (error || !data) return reponse({ erreur: error?.message || 'Cette pièce ne s’ouvre pas.' }, 403);
  const { chemin, nom_fichier } = data as { chemin?: string; nom_fichier?: string };
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chemin || !service) return reponse({ erreur: 'L’ouverture des pièces du coffre n’est pas encore branchée sur ce serveur.' }, 503);
  const admin = clientService(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co', service, { auth: { persistSession: false } });
  const { data: s, error: es } = await admin.storage.from('pieces').createSignedUrl(chemin, 60, telecharger ? { download: nom_fichier || true } : undefined);
  if (es || !s?.signedUrl) return reponse({ erreur: 'La pièce ne s’ouvre pas. Réessayez.' }, 500);
  return reponse({ url: s.signedUrl });
}
