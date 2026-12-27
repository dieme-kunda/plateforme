// Webhook « inbound parsing » de Brevo : chaque e-mail reçu sur *@reponses.diemekunda.com arrive ici en JSON
// (événement inboundEmailProcessed, tableau items). Protégé par COURRIER_WEBHOOK_SECRET (Authorization: Bearer,
// en-tête x-dk-secret ou ?secret=). Écrit par la clé de service (SUPABASE_SERVICE_ROLE_KEY) via courrier_recevoir(),
// qui trie, refuse le spam et ignore les doublons. Seul le jeton de l'adresse du dossier range tout seul (jamais un dossier
// de santé) ; sinon « Courrier à trier », dossier suggéré. Échec en base → 500 (Brevo renvoie). Rien du contenu n'est écrit
// dans les journaux du serveur.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { MAX_CORPS_WEBHOOK, MAX_PIECE, MAX_TOTAL_RECU, TYPES_PIECES, memeSecret, nomSur, secretRecu, telechargerPieceBrevo } from '@/lib/courrier';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type PieceBrevo = { Name?: string; ContentType?: string; ContentLength?: number; ContentID?: string | null; DownloadToken?: string };
type Item = Record<string, unknown> & { Attachments?: PieceBrevo[] };

const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co';
const reponse = (corps: Record<string, unknown>, status = 200) => NextResponse.json(corps, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  // Brevo n'appelle qu'en POST ; un GET ne dit rien de plus que « la route existe »
  return reponse({ ok: true, route: 'courrier-entrant' });
}

export async function POST(req: Request) {
  const secret = process.env.COURRIER_WEBHOOK_SECRET;
  if (!secret) return reponse({ erreur: 'Réception non branchée (COURRIER_WEBHOOK_SECRET manquant).' }, 503);
  if (!memeSecret(secretRecu(req), secret)) return reponse({ erreur: 'Refusé.' }, 401);

  const longueur = Number(req.headers.get('content-length') ?? 0);
  if (longueur > MAX_CORPS_WEBHOOK) return reponse({ erreur: 'Trop gros.' }, 413);
  const texte = await req.text();
  if (texte.length > MAX_CORPS_WEBHOOK) return reponse({ erreur: 'Trop gros.' }, 413);
  let j: unknown;
  try { j = JSON.parse(texte); } catch { return reponse({ erreur: 'JSON illisible.' }, 400); }
  const brut = (j as { items?: unknown })?.items;
  const items = (Array.isArray(brut) ? brut : Array.isArray(j) ? j : [j]).filter((x): x is Item => !!x && typeof x === 'object').slice(0, 20);

  const cleService = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cleService) return reponse({ erreur: 'Réception non branchée (clé de service manquante).' }, 503);
  const sb = createClient(URL_SB, cleService, { auth: { persistSession: false, autoRefreshToken: false } });

  const traites: string[] = [];
  for (const item of items) {
    const pieces = (Array.isArray(item.Attachments) ? item.Attachments : []).filter((p) => p && typeof p === 'object');
    const total = pieces.reduce((s, p) => s + (Number(p.ContentLength) || 0), 0);
    if (total > MAX_TOTAL_RECU) { traites.push('trop_gros'); continue; }
    // La base ne reçoit que ce qui sert au tri et à la lecture (ni HTML brut, ni en-têtes, ni pièces)
    const { RawHtmlBody: _h, Headers: _e, Attachments: _a, ...utile } = item;
    void _h; void _e; void _a;
    const { data, error } = await sb.rpc('courrier_recevoir', { p: utile });
    if (error || !data) { traites.push('erreur'); continue; }
    const r = data as { statut: string; id?: string };
    traites.push(r.statut);
    if (!r.id || !['range', 'a_trier'].includes(r.statut)) continue;

    // Pièces jointes : rangement privé « courrier » (10 au plus, 10 Mo chacune, types courants ; images en ligne ignorées)
    let n = 0;
    for (const p of pieces) {
      if (n >= 10) break;
      const type = String(p.ContentType ?? '').toLowerCase().split(';')[0].trim();
      if (p.ContentID || !p.DownloadToken || !TYPES_PIECES.has(type) || (Number(p.ContentLength) || 0) > MAX_PIECE) continue;
      const contenu = await telechargerPieceBrevo(p.DownloadToken);
      if (!contenu) continue;
      n += 1;
      const chemin = `${r.id}/${n}-${nomSur(p.Name)}`;
      const { error: eu } = await sb.storage.from('courrier').upload(chemin, contenu, { contentType: type, upsert: false });
      if (eu) { n -= 1; continue; }
      await sb.rpc('courrier_piece_recue', { p_message: r.id, p_chemin: chemin, p_nom: String(p.Name ?? 'piece').slice(0, 200), p_type: type, p_taille: contenu.byteLength });
    }
  }
  // Vérification 2 : si l'écriture en base a échoué pour un e-mail, on répond 500 pour que Brevo le renvoie
  // (les e-mails déjà enregistrés reviennent alors en « doublon » : rien n'est écrit deux fois).
  if (traites.includes('erreur')) return reponse({ ok: false, traites }, 500);
  // Brevo n'a besoin que d'un 200 : on ne renvoie que les statuts (aucun contenu, aucune adresse)
  return reponse({ ok: true, traites });
}
