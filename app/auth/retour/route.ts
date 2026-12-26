import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

// Seulement un chemin interne : jamais de redirection vers un autre site.
// On analyse l'adresse (les tabulations, retours à la ligne et « \ » sont normalisés par le navigateur)
// et on exige la même origine que le site.
function cheminInterne(brut: string, origine: string): string | null {
  if (!brut.startsWith('/') || brut.startsWith('//') || brut.startsWith('/\\') || /[\u0000-\u001f\\]/.test(brut)) return null;
  try {
    const u = new URL(brut, origine);
    if (u.origin !== origine) return null;
    return u.pathname + u.search + u.hash;
  } catch { return null; }
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  const suite = cheminInterne(url.searchParams.get('suite') || '', url.origin) ?? '/espace';
  const versMdp = new URL(suite, url.origin).pathname === '/mot-de-passe';
  if (code || (tokenHash && type)) {
    const sb = await createClient();
    // Lien classique (?code=…, même navigateur que la demande) ou modèle d'e-mail « token_hash » (fonctionne sur tout appareil)
    const { data: ex } = code ? await sb.auth.exchangeCodeForSession(code) : await sb.auth.verifyOtp({ token_hash: tokenHash!, type: type! });
    const user = ex?.user ?? (await sb.auth.getUser()).data.user; // lien rouvert alors qu'on est déjà connecté
    if (!user) {
      // Lien expiré, déjà utilisé, ou ouvert dans un autre navigateur que celui de la demande
      const retour = new URL('/connexion', url.origin);
      retour.searchParams.set('erreur', versMdp ? 'lien-mdp' : 'lien');
      return NextResponse.redirect(retour);
    }
    // Confirmation d'un compte créé avec mot de passe (signUp renvoie ici, sans « suite ») : on note qu'il a un mot de passe,
    // pour ne plus lui proposer « Créer mon mot de passe » dans « À faire ».
    if (type === 'signup' || (code && !url.searchParams.has('suite'))) {
      await sb.from('profils').update({ mot_de_passe_le: new Date().toISOString() }).eq('id', user.id).is('mot_de_passe_le', null);
    }
    const { data } = await sb.from('profils').select('charte_signee_le, fiche_complete').eq('id', user.id).maybeSingle();
    if (!versMdp && (!data?.charte_signee_le || !data?.fiche_complete)) return NextResponse.redirect(new URL('/bienvenue', url.origin));
  }
  return NextResponse.redirect(new URL(suite, url.origin));
}
