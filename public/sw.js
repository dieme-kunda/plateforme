/* Diémé Kunda — service worker « Ma carte hors ligne »
   - garde en cache la page /carte et ses ressources (scripts, styles, polices, images) ;
   - /carte : réseau d'abord (2,5 s max), sinon la copie en cache ;
   - fichiers /_next/static : cache d'abord (ils ne changent jamais de contenu) ;
   - toute autre page demandée sans réseau : renvoi vers /carte.
   Ne touche jamais aux requêtes vers Supabase ni aux requêtes non GET. */
const VERSION = 'dk-carte-v3';
const ESSENTIELS = ['/carte', '/img/monogramme-96.webp', '/img/monogramme-192.webp', '/manifest.webmanifest', '/img/icon-192.png'];

async function precharger() {
  const cache = await caches.open(VERSION);
  await Promise.all(ESSENTIELS.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => null)));
  // Ressources de la page /carte : on lit son HTML pour récupérer scripts et styles
  try {
    const rep = await cache.match('/carte');
    if (!rep) return;
    const html = await rep.clone().text();
    const urls = new Set((html.match(/\/_next\/static\/[^"'\s)\\]+/g) || []));
    await Promise.all([...urls].map((u) => cache.add(u).catch(() => null)));
    // Polices citées dans les feuilles de style
    for (const u of urls) {
      if (!u.endsWith('.css')) continue;
      const css = await cache.match(u);
      if (!css) continue;
      const t = await css.text();
      const medias = t.match(/\/_next\/static\/media\/[^"')\s]+/g) || [];
      await Promise.all(medias.map((m) => cache.add(m).catch(() => null)));
    }
  } catch (e) { /* la carte reste disponible, sans ses polices au pire */ }
}

self.addEventListener('install', (e) => {
  e.waitUntil(precharger().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((c) => c.startsWith('dk-carte') && c !== VERSION).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

function avecDelai(promesse, ms) {
  return new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error('delai')), ms);
    promesse.then((r) => { clearTimeout(t); ok(r); }, (e) => { clearTimeout(t); ko(e); });
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // Supabase et autres : jamais en cache
  if (url.searchParams.has('_rsc') || req.headers.get('RSC')) return; // navigation interne de Next

  // Scripts, styles, polices : immuables
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const deja = await cache.match(req);
        if (deja) return deja;
        const rep = await fetch(req);
        if (rep.ok) cache.put(req, rep.clone());
        return rep;
      })
    );
    return;
  }

  // Images de la marque
  if (url.pathname.startsWith('/img/')) {
    e.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const deja = await cache.match(req);
        const reseau = fetch(req).then((rep) => { if (rep.ok) cache.put(req, rep.clone()); return rep; }).catch(() => deja);
        return deja || reseau;
      })
    );
    return;
  }

  if (req.mode !== 'navigate') return;

  // La page de la carte : réseau d'abord, copie en cache sinon
  if (url.pathname === '/carte') {
    e.respondWith(
      caches.open(VERSION).then(async (cache) => {
        try {
          const rep = await avecDelai(fetch(req), 2500);
          if (rep.ok && !rep.redirected) cache.put('/carte', rep.clone());
          return rep;
        } catch (err) {
          const copie = await cache.match('/carte');
          return copie || Response.error();
        }
      })
    );
    return;
  }

  // Autres pages : réseau ; sans réseau, on montre la carte
  e.respondWith(
    fetch(req).catch(async () => {
      const cache = await caches.open(VERSION);
      const copie = await cache.match('/carte');
      return copie ? Response.redirect('/carte', 302) : Response.error();
    })
  );
});

/* ---------- Notifications sur le téléphone ---------- */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { corps: e.data ? e.data.text() : '' }; }
  // notifications_activation (28/12) : le téléphone sonne et vibre (vibrate : Android ; l'iPhone suit ses propres réglages).
  // renotify : une notification qui remplace une autre (même tag) sonne de nouveau. requireInteraction : seulement pour un deuil
  // ou une urgence (la notification reste affichée jusqu'à ce qu'on la touche). Le son lui-même, c'est le téléphone qui le choisit.
  const tag = d.tag || 'dk';
  const options = {
    body: d.corps || '', icon: '/img/icon-192.png', badge: '/img/icon-192.png', tag, renotify: true, silent: false,
    vibrate: d.urgente ? [300, 120, 300, 120, 300] : [200, 100, 200], data: { url: d.url || '/espace' }, lang: 'fr',
  };
  if (d.urgente === true) options.requireInteraction = true;
  e.waitUntil(self.registration.showNotification(d.titre || 'Diémé Kunda', options)
    .catch(() => self.registration.showNotification(d.titre || 'Diémé Kunda', { body: d.corps || '', icon: '/img/icon-192.png', tag: d.tag, data: { url: d.url || '/espace' }, lang: 'fr' })));
});
// Lot M (messagerie_defauts) : toucher la notification la marque lue dans la cloche, sinon le fil reste « non lu »
// et les messages suivants se regroupent sans sonner. Appel à notre propre site (même origine, cookie de session de
// la personne) : /api/notifications/lue ne marque que SES notifications. L'étiquette « dk-<id> » donne le numéro.
function marquerLue(tag) {
  const m = /^dk-(\d{1,18})$/.exec(tag || '');
  if (!m) return Promise.resolve();
  return fetch('/api/notifications/lue', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: Number(m[1]) }) }).catch(() => null);
}
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // Jamais de lien vers un autre site depuis une notification
  let u = new URL((e.notification.data && e.notification.data.url) || '/espace', self.location.origin);
  if (u.origin !== self.location.origin) u = new URL('/espace', self.location.origin);
  const url = u.href;
  e.waitUntil(Promise.all([marquerLue(e.notification.tag), self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fen) => {
    for (const f of fen) { if (f.url.startsWith(self.location.origin) && 'focus' in f) { f.navigate(url); return f.focus(); } }
    return self.clients.openWindow(url);
  })]));
});
