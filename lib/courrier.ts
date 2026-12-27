// Courrier avec l'extérieur (lot L13), côté serveur seulement : Brevo (envoi transactionnel, pièces reçues).
// Aucune clé dans le code : BREVO_API_KEY, COURRIER_WEBHOOK_SECRET et SUPABASE_SERVICE_ROLE_KEY sont des variables Vercel.
import { timingSafeEqual } from 'node:crypto';

/** Adresse de l'API Brevo (modifiable seulement pour les essais locaux). */
export const BREVO_API = (process.env.BREVO_API_URL || 'https://api.brevo.com/v3').replace(/\/+$/, '');

/** COURRIER_PAUSE=1 (ou true, oui) : l'envoi reste en brouillon même avec la clé (comme HELLOASSO_PAUSE). */
export const courrierEnPause = () => /^(1|true|oui|yes)$/i.test((process.env.COURRIER_PAUSE ?? '').trim());
export const envoiBranche = () => !!process.env.BREVO_API_KEY && !courrierEnPause();
export const MESSAGE_PAS_BRANCHE = 'L’envoi d’e-mails n’est pas encore branché : le message est gardé en brouillon. Le président doit d’abord poser la clé Brevo (Réglages › Mise en service du courrier).';

/** Taille maximale d'une pièce reçue ou envoyée, et du total d'un message. */
export const MAX_PIECE = 10 * 1024 * 1024;
export const MAX_TOTAL_RECU = 25 * 1024 * 1024;
export const MAX_CORPS_WEBHOOK = 5 * 1024 * 1024;
export const TYPES_PIECES = new Set([
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.oasis.opendocument.text', 'text/plain',
]);

export function memeSecret(recu: string | null | undefined, attendu: string) {
  if (!recu) return false;
  const a = Buffer.from(recu), b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Secret du webhook : « Authorization: Bearer … » (réglage auth de Brevo), en-tête x-dk-secret, ou ?secret= (repli). */
export function secretRecu(req: Request): string | null {
  const auth = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (m) return m[1].trim();
  const basic = /^Basic\s+(.+)$/i.exec(auth.trim());
  if (basic) { try { const [, mdp] = Buffer.from(basic[1], 'base64').toString('utf8').split(':'); if (mdp) return mdp; } catch { /* illisible */ } }
  const h = req.headers.get('x-dk-secret');
  if (h) return h.trim();
  return new URL(req.url).searchParams.get('secret');
}

/** Nom de fichier sûr pour le rangement : lettres, chiffres, points, tirets ; 80 caractères au plus. */
export function nomSur(nom?: string | null) {
  const n = (nom || 'piece').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return (n || 'piece').slice(-80);
}

const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** Version HTML sobre du texte (paragraphes, retours à la ligne), sans image ni lien de suivi. */
export function texteEnHtml(t: string) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1E2633">${
    echapper(t).split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>`;
}

export type AEnvoyer = {
  id: string; expediteur: { nom: string; email: string }; repondre_a: string | null; a: string; a_nom?: string | null;
  objet: string; texte: string; numero: string; pieces: { chemin: string; nom: string; type?: string | null }[];
};

/** Envoi par l'API transactionnelle de Brevo. Renvoie l'identifiant du message, ou une erreur lisible. */
export async function envoyerBrevo(m: AEnvoyer, pieces: { name: string; content: string }[]): Promise<{ ok: true; id: string | null } | { ok: false; erreur: string }> {
  const cle = process.env.BREVO_API_KEY;
  if (!cle) return { ok: false, erreur: MESSAGE_PAS_BRANCHE };
  const corps: Record<string, unknown> = {
    sender: { name: m.expediteur.nom, email: m.expediteur.email },
    to: [{ email: m.a, ...(m.a_nom ? { name: m.a_nom } : {}) }],
    subject: m.objet,
    textContent: m.texte,
    htmlContent: texteEnHtml(m.texte),
    headers: { 'X-DK-Dossier': m.numero },
    tags: ['courrier-exterieur'],
  };
  if (m.repondre_a) corps.replyTo = { email: m.repondre_a, name: m.expediteur.nom };
  if (pieces.length) corps.attachment = pieces;
  try {
    const r = await fetch(`${BREVO_API}/smtp/email`, {
      method: 'POST', cache: 'no-store',
      headers: { 'api-key': cle, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(corps),
    });
    if (!r.ok) {
      const raison = r.status === 401 ? 'la clé Brevo est refusée' : r.status === 400 ? 'Brevo refuse le message (adresse ou domaine non authentifié ?)' : r.status === 429 ? 'trop d’envois, réessayez dans une minute' : `Brevo répond ${r.status}`;
      return { ok: false, erreur: `L’envoi a échoué : ${raison}.` };
    }
    const j = (await r.json().catch(() => ({}))) as { messageId?: string };
    return { ok: true, id: j.messageId ?? null };
  } catch {
    return { ok: false, erreur: 'L’envoi a échoué : Brevo ne répond pas. Réessayez.' };
  }
}

/** Télécharge une pièce reçue chez Brevo (jeton de téléchargement de l'inbound parsing). */
export async function telechargerPieceBrevo(jeton: string): Promise<ArrayBuffer | null> {
  const cle = process.env.BREVO_API_KEY;
  if (!cle || !jeton) return null;
  try {
    const r = await fetch(`${BREVO_API}/inbound/attachments/${encodeURIComponent(jeton)}`, { headers: { 'api-key': cle }, cache: 'no-store' });
    if (!r.ok) return null;
    const b = await r.arrayBuffer();
    return b.byteLength <= MAX_PIECE ? b : null;
  } catch { return null; }
}
