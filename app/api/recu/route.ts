// Reçu PDF d'un paiement (P57-9, P46-9) : la personne, le membre qui a réglé pour elle, la trésorerie. Lecture par mon_recu
// (contrôle des droits en base) ; rien pour un visiteur non connecté.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { pdfRecu } from '@/lib/pdf-recu';

export const dynamic = 'force-dynamic';

const OBJETS: Record<string, string> = {
  carte: 'Carte de membre', cotisation_mensuelle: 'Cotisation mensuelle', cotisation_senior: 'Cotisation senior',
  evenement: 'Événement', service: 'Service', don: 'Don', cagnotte: 'Cagnotte',
};
const MOYENS: Record<string, string> = { especes: 'Espèces', helloasso: 'En ligne (HelloAsso)', prelevement: 'Prélèvement', virement: 'Virement', cheque: 'Chèque', carte_bancaire: 'Carte bancaire' };
const jour = (d: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'long' }) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...opts }).format(new Date(d.length === 10 ? `${d}T12:00:00Z` : d)).replace(/(^|\s)1 (?=\p{L})/u, (_m, a: string) => `${a}1er `);
const euros = (n: number) => `${n.toFixed(2).replace('.', ',').replace(/,00$/, '')} €`;

export async function GET(req: Request) {
  const numero = (new URL(req.url).searchParams.get('n') ?? '').trim();
  if (!/^[RA]-\d{4}-\d{3,7}$/.test(numero)) return NextResponse.json({ erreur: 'Reçu inconnu.' }, { status: 400 });
  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return NextResponse.json({ erreur: 'Connectez-vous pour télécharger ce reçu.' }, { status: 401 });
  const { data: r, error } = await sb.rpc('mon_recu', { p_numero: numero });
  if (error || !r) return NextResponse.json({ erreur: 'Reçu introuvable.' }, { status: 404 });

  const x = r as Record<string, any>;
  const remb = x.sens === 'remboursement';
  const periode = x.periode_du && x.periode_au
    ? (x.objet === 'carte' ? `Carte ${String(x.periode_au).slice(0, 4)}, valable jusqu’au ${jour(x.periode_au)}` : `Du ${jour(x.periode_du)} au ${jour(x.periode_au)}`)
    : null;
  const titre = remb ? `Remboursement · ${OBJETS[x.objet] ?? x.objet}`
    : x.objet === 'carte' && x.periode_au ? `Carte ${String(x.periode_au).slice(0, 4)}`
    : (x.objet === 'cotisation_mensuelle' || x.objet === 'cotisation_senior') && x.periode_du && x.periode_au
      ? `${OBJETS[x.objet]} · du ${jour(x.periode_du, { day: 'numeric', month: 'short' })} au ${jour(x.periode_au, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : OBJETS[x.objet] ?? x.objet;
  const lignes: [string, string][] = [];
  if (x.beneficiaire) lignes.push([x.objet === 'don' && !x.numero_membre ? 'Donateur' : 'Membre', String(x.beneficiaire)]);
  if (x.numero_membre) lignes.push(['N° de membre', String(x.numero_membre)]);
  lignes.push(['Objet', OBJETS[x.objet] ?? x.objet]);
  if (periode) lignes.push(['Période couverte', periode]);
  lignes.push(['Moyen de paiement', MOYENS[x.moyen] ?? x.moyen]);
  if (x.reference) lignes.push(['Référence', String(x.reference)]);
  if (x.regle_par) lignes.push(['Réglé par', String(x.regle_par)]);
  if (x.prochain) lignes.push(['Prochain paiement', x.objet === 'carte' ? `Renouvellement à partir du ${jour(x.prochain)}` : `Le ${jour(x.prochain)}`]);
  if (x.note) lignes.push(['Note', String(x.note)]);

  const pdf = pdfRecu({
    numero: String(x.numero),
    titre,
    montant: `${remb ? '+ ' : ''}${euros(Number(x.montant))}`,
    le: `${remb ? 'Remboursé' : 'Payé'} le ${jour(x.le, { dateStyle: 'long', timeStyle: 'short' })}`,
    lignes,
    pied: [
      `Diémé Kunda${x.rna ? ` · RNA ${x.rna}` : ''}${x.siege ? ` · Siège : ${x.siege}` : ''}`,
      'Ce reçu atteste un paiement à Diémé Kunda. Ce n’est pas un reçu fiscal.',
      `Établi depuis l’espace membre le ${jour(new Date().toISOString(), { dateStyle: 'long' })}.`,
    ],
  });
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="recu-${numero}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
