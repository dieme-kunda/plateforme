/** @type {import('next').NextConfig} */
const nextConfig = { serverExternalPackages: ['qrcode'], experimental: { serverActions: { bodySizeLimit: '2mb' } } };
export default nextConfig;
