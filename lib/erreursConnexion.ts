// Messages exacts pour les erreurs d'authentification Supabase (codes de connexion, inscription, mot de passe oublié).
// Chaque message donne une porte de sortie : mot de passe, attendre, ou l'accueil du forum.

type ErreurAuth = { message?: string; code?: string; status?: number } | null | undefined;

const CONTACT = 'contactdiemekunda@gmail.com';

/** Envoi d'un e-mail (code, confirmation, lien) refusé. `avecMdp` : proposer d'entrer avec le mot de passe. */
export function erreurEnvoi(e: ErreurAuth, avecMdp = true): string {
  const c = e?.code ?? '';
  const m = (e?.message ?? '').toLowerCase();
  const mdp = avecMdp ? ' Si vous avez un mot de passe, entrez avec lui.' : '';
  if (c === 'over_email_send_rate_limit' || m.includes('email rate limit'))
    return `Beaucoup d’e-mails sont partis depuis le site cette heure-ci : réessayez dans une heure.${mdp} Au forum, l’accueil peut vous inscrire ; sinon écrivez à ${CONTACT}.`;
  if (c === 'email_address_not_authorized')
    return `L’envoi des e-mails du site est en cours de réglage.${mdp} Sinon, demandez à l’accueil du forum ou écrivez à ${CONTACT}.`;
  if (c === 'email_address_invalid' || m.includes('invalid email') || m.includes('is invalid'))
    return 'Cette adresse e-mail n’est pas acceptée. Vérifiez-la (exemple : prenom.nom@gmail.com).';
  if (c === 'over_request_rate_limit' || e?.status === 429 || m.includes('rate') || m.includes('security purposes'))
    return 'Trop de demandes d’affilée depuis ce téléphone. Patientez une minute, puis réessayez.';
  if (c === 'signup_disabled' || c === 'otp_disabled')
    return `Les inscriptions en ligne sont fermées pour le moment. Écrivez à ${CONTACT}, ou inscrivez-vous à l’accueil du forum.`;
  if (/failed to fetch|network|fetch failed|load failed/i.test(m))
    return 'Pas de connexion internet pour le moment. Vérifiez le réseau, puis réessayez.';
  return 'L’envoi n’a pas fonctionné. Vérifiez l’adresse et votre connexion, puis réessayez.';
}

/** Code à 6 chiffres refusé. */
export function erreurCode(e: ErreurAuth): string {
  const c = e?.code ?? '';
  const m = (e?.message ?? '').toLowerCase();
  if (c === 'over_request_rate_limit' || e?.status === 429 || m.includes('rate'))
    return 'Trop d’essais d’affilée. Patientez une minute, puis retapez le code le plus récent.';
  if (/failed to fetch|network|fetch failed|load failed/i.test(m))
    return 'Pas de connexion internet pour le moment. Vérifiez le réseau, puis touchez « Entrer ».';
  return 'Ce code ne correspond pas ou a expiré. Utilisez le dernier code reçu, ou demandez-en un nouveau ci-dessous.';
}
