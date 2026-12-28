// Notifications sur le téléphone (Web Push). La clé publique n'est pas un secret : elle identifie le site auprès du téléphone.
export const VAPID_PUBLIC = 'BPRxvQvFkBhhqcSJWEDGm3O64NpZbTc7iM0s4eKDsAXGXpQzn5pseYNdCEpP03pR2vyfUYZESkz2f3e-13Q-RHU';

/**
 * Neutralisée (lot 0) : seule la base envoie, toutes les 2 minutes (pg_cron → /api/notifier).
 * Appeler l'envoi depuis les pages créerait des doublons. Gardée vide pour les anciens appels.
 */
export function envoyerNotifications() { /* rien : l'envoi est planifié côté base */ }

const base64EnOctets = (b64: string) => {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export type EtatNotif = 'indisponible' | 'installer_iphone' | 'refusees' | 'actives' | 'a_activer';

/** Où en sont les notifications sur cet appareil. */
export async function etatNotifications(): Promise<EtatNotif> {
  if (typeof window === 'undefined') return 'indisponible';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installe = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios && !installe ? 'installer_iphone' : 'indisponible';
  if (Notification.permission === 'denied') return 'refusees';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted') return 'actives';
  } catch { /* rien */ }
  return 'a_activer';
}

/** Active les notifications (à appeler sur un toucher) et enregistre l'abonnement. */
export async function activerNotifications(sb: { rpc: (f: string, a?: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }> }) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Les notifications ne sont pas autorisées sur ce téléphone. Vous pouvez les autoriser dans les réglages du téléphone.');
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64EnOctets(VAPID_PUBLIC) }));
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { error } = await sb.rpc('enregistrer_abonnement_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_appareil: navigator.userAgent.slice(0, 120) });
  if (error) throw new Error(error.message);
}

/**
 * À la déconnexion (avant signOut) : retire l'abonnement de ce téléphone pour le compte qui part,
 * puis le désabonne. Sur un téléphone partagé, les notifications d'un membre n'arrivent plus chez un autre.
 * Jamais bloquant : sans réseau, sans service worker ou si la fonction manque en base, on continue la déconnexion.
 */
export async function desactiverNotifications(sb: { rpc: (f: string, a?: Record<string, unknown>) => PromiseLike<{ error: unknown }> }) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const travail = (async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (!sub) return;
      try { await sb.rpc('retirer_abonnement_push', { p_endpoint: sub.endpoint }); } catch { /* fonction absente : repli silencieux */ }
      await sub.unsubscribe().catch(() => {});
    } catch { /* rien */ }
  })();
  await Promise.race([travail, new Promise((r) => setTimeout(r, 3000))]);
}

/**
 * V8 (L3) : enregistre le fuseau du téléphone (« Africa/Dakar ») pour les heures calmes, sans rien demander.
 * Une fois par session d'onglet ; la base n'écrit que s'il a changé. Jamais bloquant, repli silencieux si la
 * fonction poser_fuseau n'existe pas encore en base.
 */
export function poserFuseau(sb: { rpc: (f: string, a?: Record<string, unknown>) => PromiseLike<{ error: unknown }> }) {
  if (typeof window === 'undefined') return;
  try {
    const f = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!f || sessionStorage.getItem('dk-fuseau') === f) return;
    Promise.resolve(sb.rpc('poser_fuseau', { p_fuseau: f })).then(({ error }) => { if (!error) { try { sessionStorage.setItem('dk-fuseau', f); } catch { /* rien */ } } }, () => {});
  } catch { /* rien */ }
}

/* ---------- notifications_activation (décision du président, 28/12, 18 h 09) ---------- */

/** Ce qu'on sait de l'appareil, pour montrer les bons gestes. Rien n'est enregistré ni envoyé : on lit le navigateur, c'est tout. */
export type Appareil = {
  /** iphone : iPhone ou iPad ; android ; ordinateur ; autre (téléphone sans gestes connus) */
  genre: 'iphone' | 'android' | 'ordinateur' | 'autre';
  /** Ouvert depuis l'icône de l'écran d'accueil */
  installe: boolean;
  /** iPhone : ouvert dans Safari (les autres navigateurs et les applis comme Instagram ne savent pas toujours ajouter l'icône) */
  safari: boolean;
  /** iPhone : système trop ancien pour les notifications (avant iOS 16.4) */
  iosAncien: boolean;
  /** Le navigateur sait envoyer des notifications ici et maintenant */
  pushIci: boolean;
};

export function detecterAppareil(): Appareil {
  if (typeof window === 'undefined') return { genre: 'autre', installe: false, safari: false, iosAncien: false, pushIci: false };
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /android/i.test(ua);
  const mobile = ios || android || /mobile/i.test(ua);
  const installe = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  // Chrome, Firefox, Edge, Opera sur iPhone, et les navigateurs intégrés (Facebook, Instagram, appli Google, Snapchat…)
  const autre = /crios|fxios|edgios|opios|opt\/|fban|fbav|instagram|gsa\/|snapchat|line\/|musical_ly|tiktok/i.test(ua);
  const v = ua.match(/OS (\d+)[._](\d+)/i);
  const iosAncien = ios && !!v && (Number(v[1]) < 16 || (Number(v[1]) === 16 && Number(v[2]) < 4));
  const pushIci = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  return { genre: ios ? 'iphone' : android ? 'android' : mobile ? 'autre' : 'ordinateur', installe, safari: ios && !autre, iosAncien, pushIci };
}

/**
 * Remet l'abonnement de cet appareil dans la base s'il en manque (une fois par onglet, sans rien demander) :
 * un téléphone qui avait dit oui mais dont l'abonnement a été perdu sonne de nouveau. Jamais bloquant.
 */
export function resynchroniserAbonnement(sb: { rpc: (f: string, a?: Record<string, unknown>) => PromiseLike<{ error: unknown }> }) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try { if (sessionStorage.getItem('dk-push-sync') === '1') return; } catch { /* rien */ }
  (async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (!sub) return;
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const { error } = await sb.rpc('enregistrer_abonnement_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_appareil: navigator.userAgent.slice(0, 120) });
      if (!error) { try { sessionStorage.setItem('dk-push-sync', '1'); } catch { /* rien */ } }
    } catch { /* rien */ }
  })();
}

export type ResultatTest = { direct: boolean; appareils: number; restants: number };

/**
 * « M'envoyer une notification de test » : la base crée la notification (envoyer_notification_test, 3 par heure),
 * puis la route serveur /api/notifier/essai l'envoie tout de suite (session vérifiée côté serveur ; le jeton d'envoi reste
 * sur le serveur). Si la route ne répond pas, l'envoi toutes les 2 minutes s'en charge : direct = false.
 * Repli : sans la fonction en base, l'essai d'avant (notification_essai), qui part dans les 2 minutes.
 */
export async function envoyerNotificationTest(sb: { rpc: (f: string, a?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> }): Promise<ResultatTest> {
  let { data, error } = await sb.rpc('envoyer_notification_test');
  if (error && (error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist|schema cache/i.test(error.message))) {
    ({ data, error } = await sb.rpc('notification_essai'));
    if (error) throw new Error(error.message);
    return { direct: false, appareils: Number((data as { appareils?: number })?.appareils ?? 0), restants: 1 };
  }
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as { appareils?: number; restants?: number };
  let direct = false;
  if (Number(d.appareils ?? 0) > 0) {
    try {
      const r = await fetch('/api/notifier/essai', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const j = (await r.json().catch(() => ({}))) as { envoyees?: number };
      direct = r.ok && Number(j.envoyees ?? 0) > 0;
    } catch { /* l'envoi toutes les 2 minutes prend le relais */ }
  }
  return { direct, appareils: Number(d.appareils ?? 0), restants: Number(d.restants ?? 0) };
}
