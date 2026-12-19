// Version en ligne : comparée par l'application ouverte sur les téléphones (composant MiseAJour)
export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json({ version: process.env.NEXT_PUBLIC_VERSION ?? '' }, { headers: { 'Cache-Control': 'no-store' } });
}
