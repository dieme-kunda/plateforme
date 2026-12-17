import Link from 'next/link';

export const metadata = { title: 'Mentions légales et données — Diémé Kunda' };

export default function MentionsLegales() {
  return (
    <main className="w legal" style={{ maxWidth: 760, padding: '48px 20px 80px', display: 'grid', gap: 18 }}>
      <p><Link className="lien" href="/">← Retour au site</Link></p>
      <h1>Mentions légales et données personnelles</h1>

      <h2>Qui publie ce site</h2>
      <p>Diémé Kunda, association régie par la loi du 1<sup>er</sup> juillet 1901 (organisation familiale), déclarée sous le numéro RNA W952016533.
        Siège : Deuil-la-Barre (Val-d’Oise). Contact : <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a>.</p>
      <p>Directeur de la publication : John Diémé, président.</p>

      <h2>Hébergement</h2>
      <p>Le site est hébergé par Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis.
        Les données des membres sont stockées par Supabase dans un centre de données situé en Irlande (Union européenne).</p>

      <h2>Les données que nous gardons, et pourquoi</h2>
      <p>Quand vous créez votre compte, nous gardons ce que vous nous confiez : votre identité, vos coordonnées, votre lien avec la famille,
        les membres de votre foyer et ce que vous souhaitez apporter. Ces informations servent uniquement à gérer votre adhésion,
        à vous accueillir aux événements, à vous accompagner dans vos démarches et à faire vivre le registre des familles.</p>
      <ul>
        <li>Elles ne sont jamais vendues ni transmises à des tiers.</li>
        <li>Votre téléphone, votre e-mail et votre date de naissance ne sont jamais montrés aux autres membres.</li>
        <li>Ce que vous dites de vos proches reste dans votre foyer, sauf si vous choisissez de le montrer, avec leur accord.</li>
        <li>Nous ne posons aucune question sur la religion, la nationalité ou la situation administrative.</li>
        <li>Les informations sur un enfant mineur sont saisies par son parent.</li>
      </ul>
      <p>La base légale est votre consentement, donné en cochant la case au moment de signer la charte, et l’exécution de votre adhésion.
        Vos données sont gardées tant que vous êtes membre, puis effacées ou rendues anonymes au plus tard trois ans après votre dernier contact,
        sauf les reçus de paiement, que la loi nous oblige à garder dix ans.</p>

      <h2>Paiements</h2>
      <p>Les paiements en ligne sont traités par HelloAsso. Nous ne voyons jamais votre numéro de carte bancaire.</p>

      <h2>Cookies</h2>
      <p>Le site n’utilise ni publicité ni pistage. Il garde seulement ce qui est nécessaire pour que vous restiez connecté
        et que votre carte s’ouvre même sans réseau.</p>

      <h2>Vos droits</h2>
      <p>Vous pouvez consulter et corriger votre fiche à tout moment depuis votre espace. Pour demander une copie de vos données,
        leur suppression ou vous opposer à un usage, écrivez à <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a> :
        nous répondons dans un délai d’un mois. Si vous estimez que vos droits ne sont pas respectés, vous pouvez saisir la CNIL (cnil.fr).</p>
    </main>
  );
}
