// Envoie les notifications en attente (table notifications, lot 0) : push sur les téléphones abonnés,
// et e-mail quand la personne n'a pas d'appareil ou que la notification est urgente.
// V8 (L3) : la base décide déjà ce qui part (catégories, heures calmes, plafond, désinscription) : sans adresse,
// pas d'e-mail. Fournisseur : Brevo (décision D2), Resend en repli s'il est seul configuré. Chaque e-mail porte
// un lien de désinscription et l'en-tête List-Unsubscribe (désinscription en un clic, RFC 8058). Le texte d'un
// e-mail ne reprend jamais le contenu d'une demande, d'un message ni du back-office (email_corps vide) :
// seulement le titre et le lien.
// Appelée toutes les 2 minutes par la base (pg_cron + pg_net), avec l'en-tête x-dk-jeton égal à PUSH_SECRET.
// (L’ancienne route /api/push, morte et ouverte, a été supprimée en V8.)
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { VAPID_PUBLIC } from '@/lib/push';
// Une seule règle pour « sonne tout de suite » ('high') ou « peut attendre » ('normal') : lib/push-urgence.ts
import { urgencePush } from '@/lib/push-urgence';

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
  /** V8 (L3) : texte permis dans l'e-mail (null = titre et lien seulement), jeton du lien de désinscription, catégorie */
  email_corps?: string | null;
  desabonnement?: string | null;
  categorie?: string | null;
  urgente?: boolean | null;
  /** notifications_activation : le type (deuil.*, message.*, resume.nuit…) pour la règle de sonnerie (lib/push-urgence.ts) */
  type?: string | null;
};

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://diemekunda.com').replace(/\/+$/, '');
const EXPEDITEUR = process.env.EMAIL_EXPEDITEUR || 'Diémé Kunda <notifications@diemekunda.com>';
const CONTACT = 'contactdiemekunda@gmail.com';
/** « Nom <adresse> » → { name, email } (format Brevo) */
function expediteur() {
  const m = EXPEDITEUR.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1] || 'Diémé Kunda', email: m[2] } : { name: 'Diémé Kunda', email: EXPEDITEUR.trim() };
}
const CATEGORIES: Record<string, string> = {
  demandes: 'Mes demandes et mon compte', famille: 'Famille', messages: 'Messages', activites: 'Activités',
  engagement: 'Mon engagement bénévole', annonces: 'Annonces de la maison', equipe: 'Mon pôle et le bureau',
};
const jetonValide = (j?: string | null) => !!j && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(j);
function liensDesabonnement(n: AEnvoyer) {
  if (!jetonValide(n.desabonnement)) return null;
  const j = encodeURIComponent(n.desabonnement!);
  const c = n.categorie && CATEGORIES[n.categorie] ? `&c=${encodeURIComponent(n.categorie)}` : '';
  return { page: `${SITE}/desabonnement?j=${j}${c}`, unClic: `${SITE}/api/desabonner?j=${j}` };
}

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

/** Courriel simple et sobre. Aucun contenu privé : le texte vient de email_corps (vide pour les demandes, les messages,
 *  l'engagement et le back-office) ; notification sensible (santé) : seulement le titre neutre et le lien. */
function courriel(n: AEnvoyer) {
  const lien = lienAbsolu(n.url);
  const corps = n.sensible ? '' : (n.email_corps ?? '').trim();
  const d = liensDesabonnement(n);
  const pied = 'Vous recevez ce message parce que vous avez un compte dans l’espace Diémé Kunda, l’organisation familiale.';
  const reglages = `${SITE}/espace#moi/notifications`;
  const text = [n.titre, corps, `Ouvrir dans mon espace : ${lien}`, `— ${pied}`, `Régler mes notifications : ${reglages}`,
    d ? `Ne plus recevoir d’e-mail : ${d.page}` : ''].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#F8F3EF;font-family:Georgia,'Times New Roman',serif;color:#1B283B">
<div style="max-width:560px;margin:0 auto;padding:28px 22px">
  <p style="margin:0 0 18px;font:600 15px Arial,sans-serif;letter-spacing:.06em;color:#7A5D40;text-transform:uppercase">Diémé Kunda</p>
  <h1 style="margin:0 0 14px;font-size:24px;line-height:1.3;color:#1B283B">${echapper(n.titre)}</h1>
  ${corps ? `<p style="margin:0 0 22px;font-size:18px;line-height:1.55;white-space:pre-wrap">${echapper(corps)}</p>` : ''}
  <p style="margin:0 0 28px"><a href="${echapper(lien)}" style="display:inline-block;background:#1B283B;color:#F8F3EF;text-decoration:none;font:600 17px Arial,sans-serif;padding:14px 24px;border-radius:999px">Ouvrir dans mon espace</a></p>
  <p style="margin:0 0 8px;font-size:15px;color:#5b5b5b">Si le bouton ne marche pas, copiez ce lien : <a href="${echapper(lien)}" style="color:#7A5D40">${echapper(lien)}</a></p>
  <p style="margin:24px 0 0;padding-top:14px;border-top:1px solid #d9cbbb;font-size:13px;line-height:1.5;color:#6b6b6b">${echapper(pied)}<br>
    <a href="${echapper(reglages)}" style="color:#7A5D40">Régler mes notifications</a>${d ? ` · <a href="${echapper(d.page)}" style="color:#7A5D40">Ne plus recevoir d’e-mail</a>` : ''}</p>
</div></body></html>`;
  return { subject: n.titre, html, text };
}

/** En-têtes de désinscription en un clic (Gmail, Yahoo, Outlook) */
function entetes(n: AEnvoyer): Record<string, string> {
  const d = liensDesabonnement(n);
  return d ? { 'List-Unsubscribe': `<${d.unClic}>, <mailto:${CONTACT}?subject=desinscription>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {};
}

type Fournisseur = { nom: 'brevo' | 'resend'; cle: string };
function fournisseur(): Fournisseur | null {
  if (process.env.BREVO_API_KEY) return { nom: 'brevo', cle: process.env.BREVO_API_KEY };
  if (process.env.RESEND_API_KEY) return { nom: 'resend', cle: process.env.RESEND_API_KEY };
  return null;
}

async function envoyerCourriel(f: Fournisseur, n: AEnvoyer): Promise<boolean> {
  if (!n.email) return false;
  const { subject, html, text } = courriel(n);
  try {
    const r = f.nom === 'brevo'
      ? await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': f.cle, 'Content-Type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ sender: expediteur(), to: [{ email: n.email }], subject, htmlContent: html, textContent: text,
            headers: { ...entetes(n), 'X-DK-Notification': String(n.id) }, tags: ['notification', n.categorie || 'autre'] }),
        })
      : await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${f.cle}`, 'Content-Type': 'application/json', 'Idempotency-Key': `dk-notif-${n.id}` },
          body: JSON.stringify({ from: EXPEDITEUR, to: [n.email], subject, html, text, headers: entetes(n) }),
        });
    return r.ok;
  } catch { return false; }
}

export async function POST(req: Request) {
  const jeton = process.env.PUSH_SECRET;
  if (!jeton) return NextResponse.json({ actif: false });
  if (!memeJeton(req.headers.get('x-dk-jeton') ?? '', jeton)) return NextResponse.json({ erreur: 'jeton' }, { status: 401 });

  const prive = process.env.VAPID_PRIVATE_KEY;
  const four = fournisseur();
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
      // notifications_activation : priorite et urgente servent au téléphone (vibreur, notification qui reste à l'écran pour un deuil)
      const charge = JSON.stringify({ titre: n.titre, corps: n.sensible ? '' : (n.corps ?? ''), url: n.url || '/espace', tag: `dk-${n.id}`,
        priorite: n.priorite ?? 1, urgente: !!(n.urgente ?? false) });
      for (const a of abonnements) {
        try {
          await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, charge, { TTL: 86400, urgency: urgencePush(n) });
          pousse = true; tous_expires = false;
        } catch (e: any) {
          if (e?.statusCode === 404 || e?.statusCode === 410) expires.add(a.endpoint); else tous_expires = false;
        }
      }
    } else if (abonnements.length) tous_expires = false; // pas de clé VAPID : on n'abandonne pas le push, on réessaiera
    const aucunAppareil = !abonnements.length || tous_expires;
    if (pousse) pushOk.push(n.id); else if (aucunAppareil) sansAppareil.push(n.id);
    // E-mail : seulement si un fournisseur est configuré, que la base a donné une adresse (e-mail permis), quand il n'y a
    // pas d'appareil ou que c'est urgent, et une seule fois. Jamais pour une simple information (priorité 0).
    const urgent = n.urgente ?? n.priorite === 2;
    if (four && n.email && !n.email_le && (n.priorite ?? 1) > 0 && (aucunAppareil || urgent)) {
      if (await envoyerCourriel(four, n)) emailOk.push(n.id);
    }
  }));

  if (pushOk.length || sansAppareil.length || emailOk.length || expires.size) {
    const { error: e2 } = await sb.rpc('notifications_envoyees', {
      // p_email_ok à null quand aucun fournisseur n'est configuré : la base note alors 'pas_de_fournisseur' (et non 'echec').
      p_jeton: jeton, p_push_ok: pushOk, p_sans_appareil: sansAppareil, p_email_ok: four ? emailOk : null, p_expires: [...expires],
    });
    if (e2) return NextResponse.json({ erreur: 'retour', push: pushOk.length, email: emailOk.length }, { status: 500 });
  }
  return NextResponse.json({ file: file.length, push: pushOk.length, sans_appareil: sansAppareil.length, email: four ? emailOk.length : 'pas_de_fournisseur', fournisseur: four?.nom ?? null });
}
