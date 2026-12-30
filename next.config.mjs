/** @type {import('next').NextConfig} */
// Numéro de version gravé dans chaque build : l'application compare avec /api/version pour se mettre à jour toute seule
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || String(Date.now());
// En-têtes de sécurité : le site ne s'affiche pas dans le cadre d'un autre site, pas de fuite d'adresse, caméra pour le scan seulement
const ENTETES = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://*.helloasso.com https://*.helloasso-sandbox.com; object-src 'none'" },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=()' },
  // Fiabilité C8 (lot L1) : HTTPS imposé aussi aux sous-domaines (www) ; fenêtre isolée des autres sites,
  // les liens ouverts dans un nouvel onglet (WhatsApp, HelloAsso, itinéraire) continuent de marcher.
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
];
const nextConfig = {
  serverExternalPackages: ['qrcode'], experimental: { serverActions: { bodySizeLimit: '2mb' } }, env: { NEXT_PUBLIC_VERSION: VERSION },
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: ENTETES },
      // Encodeur MP3 des vocaux : fichiers versionnés par leur nom (lame-1.2.7.min.js, mp3-1.js) → gardés un an par le téléphone
      ...['/vocal/lame-1.2.7.min.js', '/vocal/mp3-1.js'].map((source) => ({ source, headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] })),
      // (perf) polices et images de /public : gardées par le téléphone au lieu d'être redemandées à chaque ouverture
      // (par défaut « max-age=0 » : un aller-retour par fichier à chaque visite, coûteux sur un réseau lent).
      // Une police change de nom de fichier si elle change ; une image garde 7 jours puis se revalide en arrière-plan.
      { source: '/polices/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      { source: '/img/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }] },
    ];
  },
};
export default nextConfig;
