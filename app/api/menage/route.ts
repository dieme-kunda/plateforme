// Ménage des fichiers du stockage (V8, lot L3 ; durées D15). La base ne peut pas effacer un fichier elle-même
// (storage.protect_objects_delete) : elle donne la liste (fichiers_a_effacer, réservée à la clé de service), cette
// route efface par paquets de 100, puis le dit à la base (fichiers_effaces).
// Appelée par la base (pg_cron + pg_net, tâche dk-menage-fichiers, à planifier quand la clé est posée), avec
// l'en-tête x-dk-jeton égal à PUSH_SECRET. Tant que reglages.menage_mode vaut « essai » (D32), elle compte seulement,
// SAUF les pièces des messages (lot L14, rangements « vocaux » et « pieces_messages ») : leur effacement n'est pas une durée
// de conservation mais la suite d'un geste (message retiré, compte effacé, envoi abandonné), il se fait toujours.
// Idem pour les fichiers du coffre des demandes (coffre_pieces, raison « coffre : … »).
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function memeJeton(recu: string, attendu: string) {
  const a = Buffer.from(recu), b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const jeton = process.env.PUSH_SECRET;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!jeton || !service) return NextResponse.json({ actif: false });
  if (!memeJeton(req.headers.get('x-dk-jeton') ?? '', jeton)) return NextResponse.json({ erreur: 'jeton' }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co', service, { auth: { persistSession: false } });

  const { data, error } = await sb.rpc('fichiers_a_effacer');
  if (error) return NextResponse.json({ erreur: 'liste' }, { status: 500 });
  const liste = (data ?? []) as { bucket: string; chemin: string; raison: string }[];
  const { data: mode } = await sb.from('reglages').select('valeur').eq('cle', 'menage_mode').maybeSingle();
  const essai = (mode?.valeur ?? 'essai') !== 'reel';
  // Période d'essai terminée (demo_visible_membres autre que « oui ») : plus aucune inscription d'essai ne doit rester
  // (la base les efface déjà au changement de réglage ; ceci rattrape tout reste). Sans la fonction : rien.
  let essais = 0;
  const { data: demo } = await sb.from('reglages').select('valeur').eq('cle', 'demo_visible_membres').maybeSingle();
  // même règle que la base (_demo_membres) : tout sauf « oui » masque la démo
  if ((demo?.valeur ?? 'oui') !== 'oui') { const { data: n, error: ep } = await sb.rpc('purger_inscriptions_essai'); if (!ep) essais = Number(n ?? 0); }
  const PIECES_MESSAGES = ['vocaux', 'pieces_messages'];
  // coffre_pieces : un fichier du coffre (raison « coffre : … ») est retiré par la famille, effacé après la démarche ou arrivé au
  // bout du délai après la clôture : ce n'est pas une durée à essayer, c'est une promesse faite à la famille. Toujours effacé.
  const aEffacer = essai ? liste.filter((f) => PIECES_MESSAGES.includes(f.bucket) || f.raison.startsWith('coffre')) : liste;
  // avenir_documents : pièces du Fonds d'avenir retirées par le demandeur ou dont le dossier est clos depuis 30 jours (promesse
  // faite au demandeur, toujours effacées). Sans la fonction (lot non appliqué) : rien.
  const { data: av } = await sb.rpc('avenir_pieces_a_effacer');
  for (const f of ((av ?? []) as { bucket: string; chemin: string; raison: string }[])) aEffacer.push(f);
  if (essai && !aEffacer.length) return NextResponse.json({ essai: true, fichiers: liste.length, inscriptions_essai: essais });

  const parBucket = new Map<string, string[]>();
  for (const f of aEffacer) parBucket.set(f.bucket, [...(parBucket.get(f.bucket) ?? []), f.chemin]);
  const effaces: string[] = [];
  for (const [bucket, chemins] of parBucket) {
    for (let i = 0; i < chemins.length; i += 100) {
      const paquet = chemins.slice(i, i + 100);
      const { error: e } = await sb.storage.from(bucket).remove(paquet);
      if (!e) effaces.push(...paquet);
    }
  }
  if (effaces.length) await sb.rpc('fichiers_effaces', { p_chemins: effaces });
  const effacesAvenir = effaces.filter((c) => ((av ?? []) as { chemin: string }[]).some((f) => f.chemin === c));
  if (effacesAvenir.length) await sb.rpc('avenir_pieces_effacees', { p_chemins: effacesAvenir });
  return NextResponse.json({ essai, fichiers: liste.length, effaces: effaces.length, inscriptions_essai: essais });
}
