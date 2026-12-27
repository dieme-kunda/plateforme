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
