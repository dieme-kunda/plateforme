// L4 (décision D19) : un membre sans adresse e-mail (souvent un aîné) est inscrit par le secrétariat ou le gouvernement.
// PRÉPARÉ, FERMÉ PAR DÉFAUT : la route ne fait rien tant que Vercel n'a pas INSCRIPTION_SANS_EMAIL=1 ET la clé de service
// SUPABASE_SERVICE_ROLE_KEY (« sensible »). Décision : ouvert APRÈS le forum ; au forum, l'accueil inscrit sur papier.
// Le compte reçoit une adresse technique (sans-email+<id>@diemekunda.com) : la personne n'a pas besoin de se connecter,
// sa carte s'imprime avec le QR. Une vraie adresse s'ajoute plus tard (auth.admin.updateUserById) : la fiche suit (on_auth_user_email).
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { createClient as clientAdmin } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://hvgssknvcbuqqjclbzfm.supabase.co';
const ouvert = () => ['1', 'true', 'oui'].includes(String(process.env.INSCRIPTION_SANS_EMAIL ?? '').toLowerCase()) && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
const FERME = 'L’inscription d’un membre sans e-mail ouvre après le forum. En attendant, l’accueil l’inscrit sur papier.';
const texte = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** L'appelant est-il du secrétariat ou du gouvernement ? (avec son propre jeton, la base décide) */
async function appelant() {
  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return { erreur: NextResponse.json({ erreur: 'Connectez-vous.' }, { status: 401 }) };
  const { data: a } = await sb.rpc('mes_acces');
  const acces = (a ?? {}) as { secretariat?: boolean; gouvernement?: boolean };
  if (!acces.secretariat && !acces.gouvernement) return { erreur: NextResponse.json({ erreur: 'Réservé au secrétariat et au gouvernement.' }, { status: 403 }) };
  return { id: u.user.id };
}

export async function GET() {
  const a = await appelant();
  if (a.erreur) return a.erreur;
  return NextResponse.json({ actif: ouvert(), message: ouvert() ? null : FERME }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  const a = await appelant();
  if (a.erreur) return a.erreur;
  if (!ouvert()) return NextResponse.json({ actif: false, erreur: FERME }, { status: 503 });

  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const prenom = texte(b.prenom, 60), nom = texte(b.nom, 60), ville = texte(b.ville, 80);
  const telephone = texte(b.telephone, 20).replace(/[^\d+ ]/g, '');
  const naissance = texte(b.date_naissance, 10);
  if (prenom.length < 2 || nom.length < 2) return NextResponse.json({ erreur: 'Le prénom et le nom sont nécessaires.' }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(naissance)) return NextResponse.json({ erreur: 'La date de naissance est nécessaire (carte, âge senior).' }, { status: 400 });
  const majeur = new Date(naissance) <= new Date(Date.now() - 18 * 365.25 * 864e5);
  if (!majeur) return NextResponse.json({ erreur: 'Un mineur est inscrit par son parent, depuis le compte du parent.' }, { status: 400 });
  if (b.charte_papier !== true) return NextResponse.json({ erreur: 'Cochez « La personne a signé la charte sur papier ».' }, { status: 400 });

  const adm = clientAdmin(URL_SB, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `sans-email+${randomUUID()}@diemekunda.com`;
  const cree = await adm.auth.admin.createUser({ email, email_confirm: true, user_metadata: { prenom, nom, sans_email: true } });
  if (cree.error || !cree.data.user) {
    console.error('[membre-aide] création du compte :', cree.error?.message);
    return NextResponse.json({ erreur: 'Le compte n’a pas pu être créé. Réessayez.' }, { status: 500 });
  }
  const id = cree.data.user.id;
  const champs = {
    prenom, nom, telephone: telephone || null, date_naissance: naissance, ville: ville || null,
    saisie_aidee_par: a.id, charte_signee_le: new Date().toISOString(), charte_signature: 'papier (signée devant le secrétariat)',
    // Décision du président (28/12, 2 h 23) : tout adulte inscrit apparaît au répertoire (interne) ; le téléphone reste caché
    visible_annuaire: true, telephone_visible: false, consentement_rgpd: true,
  };
  // La fiche profils est créée par le déclencheur de la base à la création du compte ; on la complète.
  let maj = await adm.from('profils').update(champs).eq('id', id).select('id, numero_membre');
  if (!maj.error && !maj.data?.length) maj = await adm.from('profils').insert({ id, email, ...champs }).select('id, numero_membre');
  if (maj.error) {
    console.error('[membre-aide] fiche :', maj.error.message);
    await adm.auth.admin.deleteUser(id).catch(() => {});
    return NextResponse.json({ erreur: 'La fiche n’a pas pu être enregistrée. Rien n’a été créé.' }, { status: 500 });
  }
  await adm.from('journal').insert({ acteur_id: a.id, action: 'inscription d’un membre sans e-mail', objet: 'profils', objet_id: id }).then(() => {}, () => {});
  return NextResponse.json({ ok: true, id, numero: maj.data?.[0]?.numero_membre ?? null });
}
