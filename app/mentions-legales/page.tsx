import CadreSite from '@/components/site/CadreSite';
import '../site.css';
import versionMetiers from '@/lib/referentiels/donnees/metiers-version.json';

// V8 (L3) : un seul texte, qui fusionne les propositions des rapports fiabilité, notifications et gouvernance.
// Durées : décision D15 du président (27/12/2026). Fournisseur d'e-mail : Brevo (D2).
export const metadata = { title: 'Mentions légales et données — Diémé Kunda' };

const DUREES: [string, string][] = [
  ['Votre compte et votre fiche', 'Tant que vous êtes membre. Sans connexion pendant 3 ans, le compte est rendu anonyme ; nous vous prévenons 3 mois avant.'],
  ['Votre adresse postale (si vous l’avez donnée)', 'Tant que votre accord dure. Elle est effacée tout de suite quand vous retirez votre accord, quand vous quittez la maison ou quand votre compte est effacé.'],
  ['Le contenu de vos demandes et les messages échangés', '2 ans après la clôture de la demande, puis effacé (il ne reste que le service et les dates).'],
  ['Les documents envoyés pour une demande', '6 mois après la clôture de la demande.'],
  ['Les inscriptions aux activités : téléphone et e-mail des personnes sans compte, contact d’urgence, remarque', '3 mois après l’activité.'],
  ['Les notifications de votre espace', '90 jours après lecture, 1 an au plus.'],
  ['Les reçus de paiement', '10 ans (obligation comptable).'],
  ['Le journal de l’organisation (qui a fait quoi, et quand)', 'Aucun téléphone, aucune date de naissance, aucune langue : seulement le nom des informations modifiées. Journal technique 13 mois, journal du bureau 5 ans.'],
];

export default function MentionsLegales() {
  return (
    <CadreSite etroit><div className="legal">
      <h1>Mentions légales et données personnelles</h1>

      <h2>Qui publie ce site</h2>
      <p>Diémé Kunda, association régie par la loi du 1<sup>er</sup> juillet 1901 (organisation familiale), déclarée sous le numéro RNA W952016533.
        Siège : Deuil-la-Barre (Val-d’Oise). Contact : <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a>.</p>
      <p>Directeur de la publication : John Diémé, président. L’association est responsable des données de ses membres.</p>

      <h2>Hébergement et prestataires</h2>
      <ul>
        <li><b>Site</b> : Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis (transfert encadré par les clauses contractuelles types de la Commission européenne).</li>
        <li><b>Données des membres</b> : Supabase, dans un centre de données situé en Irlande (Union européenne).</li>
        <li><b>E-mails</b> : Brevo (France), seulement pour les e-mails que vous acceptez de recevoir et les codes de connexion que vous demandez.</li>
        <li><b>Notifications sur le téléphone</b> : le service de votre navigateur (Google, Apple ou Mozilla) les transporte chiffrées et ne peut pas les lire.</li>
        <li><b>Paiements</b> : HelloAsso (France). Nous ne voyons jamais votre numéro de carte bancaire.</li>
        <li><b>Suggestions pendant la saisie</b> (villes, adresses, écoles, formations, entreprises) : notre serveur interroge les services publics français geo.api.gouv.fr, data.geopf.fr (IGN, Base Adresse Nationale), data.education.gouv.fr, data.enseignementsup-recherche.gouv.fr et recherche-entreprises.api.gouv.fr (API Recherche d’entreprises de l’État). Seul le texte tapé leur est envoyé, sans votre nom ni votre adresse IP, et nous ne l’enregistrons pas. Une adresse, une école, une formation ou une entreprise tapée ne passe jamais dans l’adresse de la page (elle n’apparaît donc pas dans les journaux techniques de l’hébergeur), et une adresse n’est gardée nulle part. Pour une entreprise, nous ne reprenons que son nom et sa commune : jamais ses dirigeants, et jamais un entrepreneur individuel (son nom est celui d’une personne). Les recherches de villes et de métiers, moins personnelles, peuvent figurer quelques jours dans ces journaux techniques. Vous pouvez toujours écrire librement ce qui n’est pas proposé.</li>
        <li><b>Sources des listes</b> : métiers, Répertoire opérationnel des métiers et des emplois (ROME 4.0) de France Travail, Licence Ouverte 2.0, version importée le {new Date(versionMetiers.importe_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} ; communes, adresses, établissements scolaires et formations Parcoursup, données publiques de l’État sous Licence Ouverte 2.0 ; entreprises et organismes, répertoire Sirene de l’Insee et Registre national des entreprises de l’INPI, par l’API Recherche d’entreprises (DINUM), Licence Ouverte 2.0 ; régions et départements du Sénégal recoupés avec GeoNames (licence CC BY 4.0).</li>
      </ul>
      <p>Vos données ne sont jamais vendues ni transmises à d’autres, ni utilisées pour de la publicité.</p>

      <h2>Les données que nous gardons, et pourquoi</h2>
      <p>Quand vous créez votre compte, nous gardons ce que vous nous confiez : votre identité, vos coordonnées, votre lien avec la famille,
        les membres de votre foyer et ce que vous souhaitez apporter. Ces informations servent uniquement à gérer votre adhésion,
        à vous accueillir aux activités, à vous accompagner dans vos démarches et à faire vivre le registre des familles.</p>
      <ul>
        <li>Votre téléphone, votre e-mail et votre date de naissance ne sont jamais montrés aux autres membres, sauf si vous le choisissez.</li>
        <li>Votre adresse postale complète n’est gardée que si vous la donnez, en cochant la case d’accord (Moi › Compléter ma fiche). Elle sert seulement à vous écrire par courrier.
          Elle n’est jamais dans le répertoire ni montrée aux autres membres ou à votre famille : seuls le gouvernement de la maison (bureau et responsables de pôle), le secrétariat, la trésorerie (reçus de dons) et la personne qui traite votre demande peuvent la lire, et chaque lecture est inscrite au journal (sans l’adresse). Retirer votre accord l’efface aussitôt. Nous ne la demandons jamais pour un proche : seule la personne peut la donner.</li>
        <li>Votre diplôme ou votre formation, si vous l’indiquez, n’est vu que par vous et par les pôles Éducation & Jeunesse et Entrepreneuriat (pour vous proposer formations, stages et offres), et jamais dans le répertoire.</li>
        <li>Ce que vous dites de vos proches reste dans votre foyer, sauf si vous choisissez de le montrer, avec leur accord.</li>
        <li>Nous ne posons aucune question sur la religion, la nationalité ou la situation administrative.</li>
        <li>Nous ne demandons jamais de RIB ni de numéro de sécurité sociale dans les échanges.</li>
      </ul>
      <p>La base légale est votre consentement, donné en cochant la case au moment de signer la charte, et l’exécution de votre adhésion.
        Vous pouvez retirer un accord à tout moment depuis votre espace (Moi › Ce que les autres voient).</p>

      <h2>Santé</h2>
      <p>Une information de santé (une demande au pôle Solidarité, un handicap, une hospitalisation) n’est enregistrée qu’avec votre accord explicite.
        Elle n’est vue que par le référent qui suit votre demande et la direction du pôle Solidarité. Le gouvernement de l’organisation ne lit jamais les échanges privés.</p>

      <h2>Enfants</h2>
      <p>Les informations d’un enfant mineur sont saisies par son parent. Sa photo n’est vue que de sa famille, et ses coordonnées ne sont jamais montrées aux autres membres.</p>

      <h2>Combien de temps nous gardons</h2>
      <dl style={{ display: 'grid', gap: 10, margin: 0 }}>
        {DUREES.map(([q, d]) => <div key={q}><dt style={{ fontWeight: 600 }}>{q}</dt><dd style={{ margin: '2px 0 0' }}>{d}</dd></div>)}
      </dl>

      <h2>Vos notifications</h2>
      <p>Vous choisissez dans votre espace ce que vous recevez, sur le téléphone et par e-mail (Moi › Notifications et e-mails).
        Rien ne sonne la nuit (21 h – 8 h, à l’heure de votre téléphone), sauf un deuil ou une urgence, et 6 notifications par jour au plus : le reste arrive dans le résumé de 18 h.
        Un e-mail ne contient jamais le contenu de vos demandes ni de vos messages. Chaque e-mail a un lien pour ne plus en recevoir.</p>

      <h2>Vos droits</h2>
      <p>Dans votre espace, <b>Moi › Mes données</b> montre tout ce que nous gardons sur vous. Vous pouvez le télécharger, le corriger,
        demander une copie complète (les notes de suivi écrites par l’équipe vous sont alors communiquées après relecture, pour protéger les autres personnes citées),
        ou demander la suppression de votre compte (vous avez 30 jours pour changer d’avis). Nous répondons dans un délai d’un mois.</p>
      <p>Vous pouvez aussi écrire à <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a>.
        Si vous estimez que vos droits ne sont pas respectés, vous pouvez saisir la CNIL (<a href="https://www.cnil.fr" target="_blank" rel="noopener noreferrer">cnil.fr</a>).</p>

      <h2>Sur votre téléphone</h2>
      <p>Le site n’utilise ni publicité ni pistage. Il garde seulement ce qui est nécessaire pour que vous restiez connecté, la taille du texte choisie,
        et une copie de votre carte pour qu’elle s’ouvre même sans réseau.</p>
      <p>Les messages vocaux sont convertis en MP3 sur votre téléphone par lamejs, portage de l’encodeur LAME (<a href="https://lame.sourceforge.net" target="_blank" rel="noopener noreferrer">lame.sourceforge.net</a>), sous licence LGPL-3.0 : <a href="/vocal/LICENCE-LAME.txt">licence</a>, <a href="/vocal/LGPL-3.0.txt">LGPL-3.0</a>, <a href="/vocal/GPL-3.0.txt">GPL-3.0</a>.</p>
    </div></CadreSite>
  );
}
