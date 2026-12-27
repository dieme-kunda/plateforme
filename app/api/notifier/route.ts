// Envoie les notifications en attente (table notifications, lot 0) : push sur les téléphones abonnés,
// et e-mail par Resend quand la personne n'a pas d'appareil ou que la notification est urgente (priorité 2).
// Appelée toutes les 2 minutes par la base (pg_cron + pg_net), avec l'en-tête x-dk-jeton égal à PUSH_SECRET.
// (L’ancienne route /api/push, morte et ouverte, a été supprimée en V8.)
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { VAPID_PUBLIC } from '@/lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Abonnement = { endpoint: string; p256dh: string; auth: string };
/** Ligne renvoyée par notifications_a_envoyer (voir lot0_front_NOTES.md pour les noms attendus). */
type AEnvoyer = {
  id: number; titre: string; corps: string | null; url: string | null;
  priorite: number | null; sensible: boolean | null;
  abonnements: Abonnement[] | null;
  email: string | null;
  email_le?: string | null;
};

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://diemekunda.com').replace(/\/+$/, '');
const EXPEDITEUR = process.env.EMAIL_EXPEDITEUR || 'Diémé Kunda <notifications@diemekunda.com>';

function memeJeton(recu: string, attendu: string) {
  const a = Buffer.from(recu), b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}
const lienAbsolu = (url?: string | null) => {
  const u = url || '/espace';
  if (/^https?:\/\//i.test(u)) return u;
  return `${SITE}${u.startsWith('/') ? '' : '/'}${u}`;
};
const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Courriel simple et sobre. Notification sensible (santé) : seulement le titre neutre et le lien. */
function courriel(n: AEnvoyer) {
  const lien = lienAbsolu(n.url);
  const corps = n.sensible ? '' : (n.corps ?? '').trim();
  const pied = 'Vous recevez ce message parce que vous avez un compte dans l’espace Diémé Kunda, l’organisation familiale. Les notifications se règlent dans votre espace.';
  const text = [n.titre, corps, `Ouvrir dans mon espace : ${lien}`, `— ${pied}`].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#F8F3EF;font-family:Georgia,'Times New Roman',serif;color:#1B283B">
<div style="max-width:560px;margin:0 auto;padding:28px 22px">
  <p style="margin:0 0 18px;font:600 15px Arial,sans-serif;letter-spacing:.06em;color:#7A5D40;text-transform:uppercase">Diémé Kunda</p>
  <h1 style="margin:0 0 14px;font-size:24px;line-height:1.3;color:#1B283B">${echapper(n.titre)}</h1>
  ${corps ? `<p style="margin:0 0 22px;font-size:18px;line-height:1.55;white-space:pre-wrap">${echapper(corps)}</p>` : ''}
  <p style="margin:0 0 28px"><a href="${echapper(lien)}" style="display:inline-block;background:#1B283B;color:#F8F3EF;text-decoration:none;font:600 17px Arial,sans-serif;padding:14px 24px;border-radius:999px">Ouvrir dans mon espace</a></p>
  <p style="margin:0 0 8px;font-size:15px;color:#5b5b5b">Si le bouton ne marche pas, copiez ce lien : <a href="${echapper(lien)}" style="color:#7A5D40">${echapper(lien)}</a></p>
  <p style="margin:24px 0 0;padding-top:14px;border-top:1px solid #d9cbbb;font-size:13px;color:#6b6b6b">${echapper(pied)}</p>
</div></body></html>`;
  return { subject: n.titre, html, text };
}

async function envoyerCourriel(cle: string, n: AEnvoyer): Promise<boolean> {
  if (!n.email) return false;
  const { subject, html, text } = courriel(n);
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json', 'Idempotency-Key': `dk-notif-${n.id}` },
      body: JSON.stringify({ from: EXPEDITEUR, to: [n.email], subject, html, text }),
    });
    return r.ok;
  } catch { return false; }
}

export async function POST(req: Request) {
  const jeton = process.env.PUSH_SECRET;
  if (!jeton) return NextResponse.json({ actif: false });
  if (!memeJeton(req.headers.get('x-dk-jeton') ?? '', jeton)) return NextResponse.json({ erreur: 'jeton' }, { status: 401 });

  const prive = process.env.VAPID_PRIVATE_KEY;
  const cleResend = process.env.RESEND_API_KEY;
  if (prive) webpush.setVapidDetails('mailto:contactdiemekunda@gmail.com', VAPID_PUBLIC, prive);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_B46V03qnjB-wBSW3jg4GHA_1g_wy7Ll', { auth: { persistSession: false } });

  const { data, error } = await sb.rpc('notifications_a_envoyer', { p_jeton: jeton });
  if (error) return NextResponse.json({ erreur: 'file' }, { status: 500 });
  const file = (data ?? []) as AEnvoyer[];

  const pushOk: number[] = [], sansAppareil: number[] = [], emailOk: number[] = [];
  const expires = new Set<string>();

  await Promise.all(file.map(async (n) => {
    const abonnements = n.abonnements ?? [];
    let pousse = false, tous_expires = abonnements.length > 0;
    if (abonnements.length && prive) {
      // Sensible : le titre est déjà neutre en base ; on n'envoie pas non plus le texte sur l'écran verrouillé
      const charge = JSON.stringify({ titre: n.titre, corps: n.sensible ? '' : (n.corps ?? ''), url: n.url || '/espace', tag: `dk-${n.id}` });
      for (const a of abonnements) {
        try {
          await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, charge, { TTL: 86400, urgency: n.priorite === 2 ? 'high' : 'normal' });
          pousse = true; tous_expires = false;
        } catch (e: any) {
          if (e?.statusCode === 404 || e?.statusCode === 410) expires.add(a.endpoint); else tous_expires = false;
        }
      }
    } else if (abonnements.length) tous_expires = false; // pas de clé VAPID : on n'abandonne pas le push, on réessaiera
    const aucunAppareil = !abonnements.length || tous_expires;
    if (pousse) pushOk.push(n.id); else if (aucunAppareil) sansAppareil.push(n.id);
    // E-mail : seulement si Resend est configuré, quand il n'y a pas d'appareil ou que c'est urgent, et une seule fois
    // Jamais d'e-mail pour une simple information (priorité 0 : activité publiée, nouvel inscrit…).
    if (cleResend && n.email && !n.email_le && (n.priorite ?? 1) > 0 && (aucunAppareil || n.priorite === 2)) {
      if (await envoyerCourriel(cleResend, n)) emailOk.push(n.id);
    }
  }));

  if (pushOk.length || sansAppareil.length || emailOk.length || expires.size) {
    const { error: e2 } = await sb.rpc('notifications_envoyees', {
      // p_email_ok à null quand Resend n'est pas configuré : la base note alors 'pas_de_fournisseur' (et non 'echec').
      p_jeton: jeton, p_push_ok: pushOk, p_sans_appareil: sansAppareil, p_email_ok: cleResend ? emailOk : null, p_expires: [...expires],
    });
    if (e2) return NextResponse.json({ erreur: 'retour', push: pushOk.length, email: emailOk.length }, { status: 500 });
  }
  return NextResponse.json({ file: file.length, push: pushOk.length, sans_appareil: sansAppareil.length, email: cleResend ? emailOk.length : 'pas_de_fournisseur' });
}
