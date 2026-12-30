'use client';
/** Aide : questions fréquentes, installer l'application, notifications. */
import { prixCotisantDe, useReglagesTarifs } from '@/lib/remise';
import { type Aller, CONTACT } from './base';
import { Urgence } from './commun';
import { Installer, Notifications } from './Accueil';

/* ================================================================ Aide */
export function Aide({ aller, installEvt }: { aller: Aller; installEvt: any }) {
  const { pct, ageSenior } = useReglagesTarifs();
  const Q: [string, React.ReactNode][] = [
    ['Comment présenter ma carte à l’entrée ?', <><p>Touchez le gros bouton <b>« Ma carte »</b> au centre, en bas de l’écran, puis <b>« Présenter ma carte »</b>. Le QR s’affiche en grand : l’équipe le scanne. Montez la luminosité si on vous le demande.</p><a className="btn sm" href="/carte">Présenter ma carte</a></>],
    ['Ma carte marche-t-elle sans réseau ?', <p>Oui. Après une première ouverture avec internet, votre carte reste enregistrée sur ce téléphone. Dans une salle sans réseau, ouvrez simplement « Ma carte ».</p>],
    ['Comment activer ou renouveler ma carte ?', <p>Votre carte s’active dès que vos 30 € par an sont réglés, et vaut jusqu’au 31 décembre (payée à partir du 1er octobre : jusqu’au 31 décembre de l’année suivante). Payez en ligne par carte bancaire dans Mes paiements, au forum en espèces, ou auprès de la trésorerie toute l’année : un reçu numéroté à chaque fois. Une carte expirée se renouvelle de la même façon. Besoin d’aide ? Demandes › « Être rappelé pour ma carte », ouvert même sans carte.</p>],
    ['Combien ça coûte ?', <p>La carte : 30 € par an, obligatoire pour les services. La cotisation mensuelle (30 € par mois) est facultative ; seniors (à partir de {ageSenior} ans) : 10 €/mois, même remise que les cotisants. Elle donne jusqu’à −{pct} % sur les sorties, cours et ateliers, pour vous et vos enfants mineurs. Les prix varient selon l’activité : chaque activité affiche le prix normal et le prix cotisant ou senior. Exemple : une sortie à 20 € → {((n) => (n % 1 ? n.toFixed(2) : String(n)).replace('.', ','))(prixCotisantDe(20, pct))} € pour un cotisant.</p>],
    ['Qui voit mes informations ?', <p>Vos informations servent à la maison et à personne d’autre. Le répertoire, réservé aux membres, montre chaque membre adulte, jamais les mineurs ; votre téléphone et votre e-mail seulement si vous le choisissez dans « Moi ». Les demandes de santé : seules les personnes du pôle Solidarité qui suivent votre demande la lisent. Vous pouvez modifier vos choix dans « Ma fiche ».</p>],
    ['Je veux aider un parent à s’inscrire', <p>Créez son compte avec <b>sa propre adresse e-mail</b> : le code arrive dans sa boîte, vous le lisez ensemble. Il n’a pas d’e-mail ? Au forum ou à la maison, une personne de l’équipe fait l’inscription avec lui. Vous pouvez aussi régler sa carte pour lui.</p>],
    ['Que se passe-t-il après une demande ?', <><p>Une personne du pôle concerné la prend en charge et vous recontacte comme vous l’avez choisi. Vous suivez chaque étape dans « Mes demandes », comme un colis.</p><button className="btn sm o" onClick={() => aller('accompagne')}>Comment on vous accompagne</button></>],
    ['Mon téléphone ne sonne pas', <><p>Diémé Kunda envoie la notification ; c’est le téléphone qui décide s’il sonne, vibre ou reste silencieux. Sur iPhone, il faut d’abord ajouter Diémé Kunda à l’écran d’accueil. Ensuite, vérifiez les réglages du téléphone et faites un essai.</p><button className="btn sm o" onClick={() => { location.hash = 'moi/sonnerie'; }}>Sonnerie, vibreur ou silencieux</button></>],
    ['Comment modifier ma fiche ?', <><p>Allez dans « Ma fiche » et touchez « Modifier ma fiche ».</p><button className="btn sm o" onClick={() => aller('fiche')}>Ma fiche</button></>],
  ];
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Aide</h2><p>Les questions qu’on nous pose le plus souvent.</p></div>
      <div className="es-faq">{Q.map(([q, r]) => <details key={q}><summary>{q}</summary><div>{r}</div></details>)}</div>
      <Installer evt={installEvt} toujours />
      <Notifications toujours />
      <div className="panneau" style={{ display: 'grid', gap: 8 }}><h3>Nous écrire</h3>
        <p style={{ margin: 0 }}>Une question qui n’est pas ici ? Écrivez-nous à <a href={`mailto:${CONTACT}`}>{CONTACT}</a>, ou faites une demande « Adhésion & carte ».</p></div>
      <Urgence />
    </div>
  );
}
