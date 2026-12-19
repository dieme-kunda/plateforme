/** @type {import('next').NextConfig} */
// Numéro de version gravé dans chaque build : l'application compare avec /api/version pour se mettre à jour toute seule
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || String(Date.now());
const nextConfig = { serverExternalPackages: ['qrcode'], experimental: { serverActions: { bodySizeLimit: '2mb' } }, env: { NEXT_PUBLIC_VERSION: VERSION } };
export default nextConfig;
