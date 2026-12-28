// Back-office : vue HelloAsso (paiements reçus, versements, campagnes). Noms et e-mails des payeurs : réservé à
// voit_finances() (trésorier, adjoint, président, vice-président ; compte actif), vérifié ici côté serveur (fin1).
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { helloassoActif, helloassoEnPause, lireCampagnes, lirePaiements, modeTest } from '@/lib/helloasso';

export const dynamic = 'force-dynamic';

export async function GET() {
  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return NextResponse.json({ erreur: 'Connectez-vous.' }, { status: 401 });
  const { data: ok, error } = await sb.rpc('voit_finances');
  if (error || ok !== true) return NextResponse.json({ erreur: 'Réservé au trésorier, à son adjoint et à la présidence.' }, { status: 403 });
  if (!helloassoActif()) return NextResponse.json({ actif: false, pause: helloassoEnPause() });

  const [p, c] = await Promise.allSettled([lirePaiements(), lireCampagnes()]);
  const err = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? String((r.reason as Error)?.message ?? r.reason) : null);
  if (p.status === 'rejected') console.error('[helloasso] back-office paiements :', err(p));
  if (c.status === 'rejected') console.error('[helloasso] back-office campagnes :', err(c));
  return NextResponse.json({
    actif: true, test: modeTest(), le: new Date().toISOString(),
    paiements: p.status === 'fulfilled' ? p.value.paiements : null, complet: p.status === 'fulfilled' ? p.value.complet : true,
    campagnes: c.status === 'fulfilled' ? c.value : null,
    erreurPaiements: p.status === 'rejected' ? 'HelloAsso ne donne pas encore la liste des paiements.' : null,
    erreurCampagnes: c.status === 'rejected' ? 'HelloAsso ne donne pas encore la liste des campagnes.' : null,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
