'use client';
// Site public, accueil (habillage V9, validé par le président le 27/12).
// Le décor de la case, des palmiers et du fromager reste : c'est l'identité de la maison (président, 27/12, 15 h 34).
// Les affiches et visuels fabriqués des actualités, activités et forum sont retirés : vraie photo ou carte typographique.
// Aucune donnée ni aucun geste ne change : mêmes lectures (profils, compteur_forum), mêmes liens, même inscription au forum.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import ActivitesPubliques, { FILTRES_AGENDA } from '@/components/activites/ActivitesPubliques';
import ActualitesSite from '@/components/actualites/ActualitesSite';
import MotsJoolaPublic from '@/components/MotsJoolaPublic';
import MotDuJour from '@/components/joola/MotDuJour';
import CarteMembre from './CarteMembre';
import QR from './QR';
import NavSite from './site/NavSite';
import PiedSite from './site/PiedSite';
import Icone from './site/Icone';
import { POLES_SITE, URGENCE, URGENCE_TEL, lienDemande } from './site/poles';
import { DECALOGUE } from '@/lib/charte';
import { createClient } from '@/lib/supabase/client';
import { messageErreur } from '@/components/famille/commun';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur, telLisible } from '@/lib/telephone';
import Accompagnants, { ChoixLien, pourLaBase, type Enfant, type Personne } from '@/components/actualites/Accompagnants';
import { prixCotisantDe, useReglagesTarifs } from '@/lib/remise';
import { FORUM_DATE, FORUM_LIGNE, joursAvant } from '@/lib/donnees';
import { telechargerIcs } from '@/app/carte/cache';
import { avisCarte, etatCarte } from '@/lib/carte';

// Étape de vie → service et motif précis de la demande (le formulaire s'ouvre sur les bonnes questions)
const ETAPES = [
  ['Dès la naissance', 'Naître', 'Annonce à la famille, baptême, ouverture de la fiche du foyer.', 'famille', 'Naissance'],
  ['Enfance', 'Grandir', 'Cours de joola, sorties, rencontres entre cousins.', 'culture', 'Apprendre le joola'],
  ['Collège, lycée', 'Apprendre', 'Cours du soir en visio, aide aux devoirs, club de lecture.', 'jeunesse', 'Aide aux devoirs'],
  ['3e et après', 'S’orienter', 'Découverte des métiers, stages, rencontres avec des professionnels.', 'jeunesse', 'Orientation'],
  ['Premiers pas', 'Travailler, entreprendre', 'Réseau, offres d’emploi, projet accompagné, bourse permis.', 'projet', 'Créer mon entreprise'],
  ['Vie de couple', 'Fonder un foyer', 'Mariage ou PACS, livret de famille, protection du conjoint, logement du couple.', 'famille', 'Fonder un foyer'],
  ['Projets', 'Bâtir', 'Logement en France, terrain et maison au pays : vérifier avant d’acheter.', 'demarches', 'Biens au Sénégal'],
  ['À la retraite', 'Vieillir entouré', 'Retraite en France et au pays, visites, sorties des parents.', 'demarches', 'Retraite'],
  ['Toujours', 'Transmettre', 'Témoignages, archives, succession préparée sereinement.', 'culture', 'Récits des anciens'],
];

// Exemples seulement : les prix varient selon l'activité ; le prix cotisant se calcule avec la remise en vigueur.
const SIM: [string, number][] = [['Une sortie', 20], ['Un atelier', 15], ['Un cours du soir', 10]];
const eur = (n: number) => `${n.toFixed(n % 1 ? 2 : 0).replace('.', ',')} €`;
const ROMAINS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const UNE_MINUTE = [
  ['Qui sommes-nous ?', 'L’organisation familiale des Diémé et de leurs amis, ici en France et en Casamance. « Kunda », en joola, c’est la maison : pas les murs, les gens qui la tiennent debout.'],
  ['Pourquoi nous organiser ?', 'Nos parents vieillissent, nos enfants grandissent loin du village et, seul, chacun s’épuise. Ensemble, on va plus loin.'],
  ['Qui fait vivre la maison ?', 'Un gouvernement : le bureau et sept pôles, chacun avec son responsable (un huitième, Village & Développement, ouvrira plus tard). Des intervenants pour les cours, les visites aux parents et les permanences ; des accompagnants pour les sorties ; des bénévoles pour les événements ; et les jeunes de la relève.'],
];
const GESTES: [string, string][] = [
  ['S’entraider', 'Une visite aux parents, une démarche qui avance, une présence dans l’épreuve. On oublie qui a envoyé l’argent ; on n’oublie jamais qui est venu.'],
  ['Transmettre', 'Le nom, la langue joola, les coutumes, le village. Ce que nous ne disons pas à nos enfants, personne ne le leur dira.'],
  ['Bâtir', 'Les études, le permis, un projet, une maison. Un fonds d’avenir attribué sur dossier par une commission, sur des critères écrits.'],
];

const ACCOMPAGNE = [
  ['Vous nous dites ce qui se passe.', 'Depuis votre espace, vous touchez le sujet qui vous concerne parmi nos neuf services. Quelques questions suffisent. Vous ne savez pas écrire votre demande ? Appelez-nous, ou faites-la avec un proche.', '<path d="M6 10h36v22H20l-10 8v-8H6z"/><path d="M14 18h20M14 24h12"/>'],
  ['Une personne de la maison vous recontacte.', 'Votre demande arrive au pôle concerné. Un référent la prend en charge et vous rappelle comme vous l’avez choisi. Vous suivez l’avancement dans votre espace.', '<path d="M14 6l6 10-5 4a24 24 0 0013 13l4-5 10 6-3 8C22 42 6 26 6 9z"/>'],
  ['Nous cherchons la solution avec vous.', 'Nous expliquons vos droits, nous aidons à remplir un dossier, nous orientons vers le bon organisme ou nous mettons en relation avec un professionnel de confiance, comme l’avocate de l’organisation.', '<circle cx="21" cy="21" r="12"/><path d="M30 30l11 11M16 21h10M21 16v10"/>'],
  ['Nous faisons le point ensemble.', 'Quand la demande est terminée, nous vous demandons si cette aide vous a servi. Votre réponse nous aide à mieux accompagner la famille suivante.', '<path d="M8 25l10 10L40 13"/>'],
];

const ENTRER = [
  ['Je crée mon compte', 'Mon e-mail et un mot de passe, choisis une fois. Je reste connecté sur mon téléphone.'],
  ['Je signe la charte', 'Je lis ou j’écoute le Décalogue, puis je signe avec le doigt. Je reçois mon numéro de membre.'],
  ['Je présente ma famille', 'Mes parents, mon village, mon foyer. Presque tout se fait en touchant des cases, et je peux compléter plus tard.'],
  ['Je reçois ma carte', 'Elle s’active dès que je règle mes 30 € : en ligne par carte bancaire, ou en espèces au forum. Elle vaut jusqu’au 31 décembre.'],
];

// Secteur 6 : faire vivre la maison
const DONNER: [string, string, string][] = [
  ['Bénévole ou en mission', 'Accompagner les sorties', 'Encadrer les jeunes et les familles. Chaque sortie vous est proposée, vous vous positionnez. Les conditions vous sont précisées dans votre engagement, une fois inscrit.'],
  ['Selon votre métier', 'Intervenir', 'Un cours de joola, du soutien scolaire, une visite aux parents, une permanence sur la retraite ou le logement : proposez votre aide depuis votre espace, les conditions sont fixées avec vous à l’engagement.'],
  ['Pour toutes les familles', 'Partager une bonne adresse', 'Une aide, une sortie gratuite, une formation, une association utile : proposez-la depuis votre espace. Le pôle la vérifie, puis chaque famille concernée la voit.'],
];

const FAQ = [
  ['Je ne suis pas Diémé. Puis-je entrer ?', 'Oui. Les amis de la maison sont les bienvenus : à l’inscription, vous indiquez simplement la personne qui vous présente.'],
  ['Je n’ai pas d’e-mail, ou mes parents n’en ont pas.', 'Au forum ou à la maison, une personne de l’équipe peut faire l’inscription avec vous. Un proche peut aussi créer le compte avec vous, à côté de vous.'],
  ['Combien ça coûte vraiment ?', 'La carte coûte 30 € par an et ouvre les services. La cotisation est facultative : 30 € par mois, ou, pour les seniors (à partir de {AGE} ans), 10 €/mois, même remise que les cotisants. Elle donne jusqu’à −{PCT} % sur les sorties, les cours et les ateliers, pour vous et vos enfants mineurs. Les prix varient selon l’activité.'],
  ['Jusqu’à quand ma carte est-elle valable ?', 'Jusqu’au 31 décembre. Si vous la prenez à partir du 1er octobre, elle vaut aussi pour toute l’année suivante : vous ne perdez rien à la prendre tôt. Le 1er octobre et le 1er décembre, un rappel apparaît dans votre espace. Après le 31 décembre, il n’y a pas de délai supplémentaire. Les cartes prises en 2026 valent jusqu’au 31 décembre 2027.'],
  ['Où va l’argent des cotisations ?', 'La moitié de chaque cotisation, carte comprise, va au fonds de solidarité ; l’autre moitié fait tourner la maison. Dans le fonds, 30 % restent en réserve pour les épreuves. Chaque paiement donne un reçu numéroté, et les comptes sont présentés chaque année en assemblée générale.'],
  ['Puis-je accompagner les sorties ?', 'Oui, et la maison en a besoin : un accompagnant jusqu’à 10 participants, puis un de plus par tranche de 5. Vous pouvez venir en bénévole, avec vos frais remboursés, ou en mission : les conditions vous sont précisées dans votre engagement, une fois inscrit. Indiquez-le dans votre espace : chaque sortie vous est proposée et vous vous positionnez vous-même.'],
  ['Qui voit mes informations ?', 'Votre fiche n’est vue que par vous et par le gouvernement. Les pôles ne voient les familles que si vous leur donnez votre accord, pour vous proposer ce qui vous concerne. Un besoin lié au handicap, au TDAH ou aux troubles DYS n’est vu que par le pôle Solidarité. Vous n’apparaissez dans le répertoire que si vous le choisissez ; les enfants n’y apparaissent jamais. Aucune question ne porte sur la religion.'],
  ['La cotisation donne-t-elle droit à une aide ?', 'Non. Elle donne des prix réduits. Les aides du fonds d’avenir et de la réserve des épreuves passent par un dossier écrit et sont décidées par une commission, au cas par cas, dans la limite des fonds disponibles.'],
];

// Forum des familles : tout vient de FORUM_DATE (lib/donnees.ts), rien n'est écrit en dur ici.
const FORUM_DEBUT = new Date(FORUM_DATE.debut);
const FORUM_FIN = new Date(FORUM_DATE.fin);
const FORUM_ADRESSE = `${FORUM_DATE.lieu}, ${FORUM_DATE.adresse}`;
const FORUM_CARTE = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(FORUM_DATE.adresse)}`;
// « 12 h – 17 h » → « de 12 h à 17 h » ; « 75019 Paris » → « Paris 19e »
const FORUM_HEURES = `de ${FORUM_DATE.heures.replace(/\s*–\s*/, ' à ')}`;
const FORUM_VILLE = (() => { const m = FORUM_DATE.adresse.match(/\b750(\d{2})\b/); return m ? `Paris ${Number(m[1])}${Number(m[1]) === 1 ? 'er' : 'e'}` : FORUM_DATE.adresse.split(',').pop()?.trim() ?? ''; })();
// Heure courante, rafraîchie chaque minute (la vignette du forum disparaît seule après la journée)
function useMaintenant() {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), 60_000); return () => clearInterval(i); }, []);
  return t;
}

export default function Site() {
  const sb = createClient();
  const [connecte, setConnecte] = useState(false);
  const [avisCarteTexte, setAvisCarteTexte] = useState('');
  const [carteActive, setCarteActive] = useState<boolean | null>(null); // null : inconnu ou non connecté
  const [inscrits, setInscrits] = useState<number | null>(null);
  const [filtre, setFiltre] = useState('tous');
  const [formule, setFormule] = useState<'carte' | 'coti'>('carte');
  const { pct, ageSenior } = useReglagesTarifs();
  const [lu, setLu] = useState(-1);
  const [lecture, setLecture] = useState(false);
  const [faq, setFaq] = useState<number | null>(0);
  const fen = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    sb.auth.getUser().then(({ data }) => {
      setConnecte(!!data.user);
      // La date compte aussi (une carte « active » dont le 31 décembre est passé est expirée)
      if (data.user) sb.from('profils').select('statut,carte_valide_jusquau').eq('id', data.user.id).maybeSingle()
        .then(({ data: pr }: { data: { statut?: string; carte_valide_jusquau?: string | null } | null }) => { if (pr) { setCarteActive(etatCarte(pr).etat === 'active'); setAvisCarteTexte(avisCarte(etatCarte(pr), 'demandes')); } });
    }).catch(() => {});
    sb.rpc('compteur_forum').then(({ data }) => { if (typeof data === 'number') setInscrits(data); });
  }, [sb]);

  const ecouter = () => {
    try {
      const s = speechSynthesis;
      if (lecture) { s.cancel(); setLecture(false); setLu(-1); return; }
      setLecture(true);
      DECALOGUE.forEach(([a, b], k) => {
        const u = new SpeechSynthesisUtterance(`${a} ${b}`); u.lang = 'fr-FR'; u.rate = .9;
        u.onstart = () => setLu(k);
        if (k === DECALOGUE.length - 1) u.onend = () => { setLecture(false); setLu(-1); };
        s.speak(u);
      });
    } catch { setLecture(false); }
  };
  const ouvrir = () => fen.current?.showModal();
  const creer = connecte ? '/espace' : '/connexion?creer=1'; // les boutons d'inscription ouvrent directement « Créer mon compte »
  const demande = (s: string, m?: string) => lienDemande(connecte, s, m);
  // Connecté sans carte active : on le dit AVANT le clic (la demande s'ouvre dès que la carte est activée)
  const sansCarte = connecte && carteActive === false;
  const AVIS_CARTE = avisCarteTexte || 'Les demandes s’ouvrent avec une carte valable (30 € par an). Vous pouvez déjà découvrir chaque service.';
  const maintenant = useMaintenant();
  const forumAVenir = maintenant < FORUM_FIN.getTime();
  // Jours de calendrier, heure de Paris (le 16 à 10 h : « Demain », plus « Dans 2 jours »)
  const jours = Math.max(0, joursAvant(FORUM_DEBUT, maintenant));
  const quandForum = jours > 1 ? `Dans ${jours} jours` : jours === 1 ? 'Demain' : 'Aujourd’hui';

  return (
    <>
      <a className="evitement" href="#contenu">Aller au contenu</a>
      <NavSite connecte={connecte} />
      <main id="contenu">
      <section className="hero-site" id="haut" aria-labelledby="hero-titre">
        {/* Le décor de la maison (case, palmiers, fromager) : identité gardée, fondu dans le fond kapok */}
        <div className="scene" aria-hidden="true">
          <picture><source media="(max-width: 900px)" srcSet="/img/hutte-mobile.webp" /><img src="/img/hutte.webp" alt="" fetchPriority="high" decoding="async" /></picture>
          <svg className="vols" viewBox="0 0 400 120"><g fill="none" stroke="#1B283B" strokeWidth="2.2" strokeLinecap="round">
            <path d="M20 60 q9 -8 18 0 q9 -8 18 0" /><path d="M80 36 q7 -6 14 0 q7 -6 14 0" /><path d="M50 90 q6 -5 12 0 q6 -5 12 0" /></g></svg>
        </div>
        <div className="w"><div className="hero-texte">
          <h1 id="hero-titre"><span>Kunda,</span><span>c’est la maison.</span></h1>
          <p className="sous">Pas le bâtiment : les gens qui la tiennent debout. La famille Diémé et ses amis, ici et en Casamance, réunis pour s’entraider, transmettre et bâtir.</p>
          <div className="ctas">
            <Link className="btn" href={connecte ? '/espace' : creer}>{connecte ? 'Mon espace' : 'Entrer dans la maison'}</Link>
            <a className="btn contour" href="#maison">La maison en 1 minute</a>
          </div>
          {forumAVenir ? (
            <div className="vignette-forum">
              <span className="date" aria-hidden="true"><b>{FORUM_DATE.jour}</b><span>{FORUM_DATE.moisCourt}</span></span>
              <div>
                <h2>Le forum des familles</h2>
                <p>{FORUM_DATE.libelleMaj}, {FORUM_HEURES}, {FORUM_VILLE}. Gratuit, entrée libre, restauration offerte.</p>
                <p className="compte-a-rebours"><Icone n="horloge" />{quandForum}{inscrits ? `, ${inscrits} personnes inscrites` : ''}</p>
                <div className="act">
                  <button type="button" className="btn petit" onClick={ouvrir}>Je m’inscris</button>
                  <a className="btn petit contour" href="#forum">Le programme</a>
                </div>
              </div>
            </div>
          ) : (
            <div className="preuve">
              <p><b>7</b><span>pôles au service des familles</span></p>
              <p><b>10 min</b><span>pour entrer dans la maison</span></p>
            </div>
          )}
        </div></div>
      </section>

      <section className="sec-site blanc" id="actualites" aria-labelledby="nouvelles-titre"><div className="w">
        <ActualitesSite connecte={connecte} exclure={forumAVenir ? ['forum-2027'] : []} ouvrirForum={ouvrir} />
      </div></section>

      <section className="sec-site" id="forum" aria-labelledby="forum-titre"><div className="w">
        <div className="forum-site">
          <span className="date-forum" aria-hidden="true"><b>{FORUM_DATE.jour}</b><span>{FORUM_DATE.moisCourt}</span></span>
          {forumAVenir ? (
          <div className="forum-texte">
            <p className="sur-titre">{FORUM_DATE.libelleMaj}, {FORUM_HEURES} (heure de Paris)</p>
            <h2 id="forum-titre">Le forum des familles</h2>
            <p>Toutes les familles se retrouvent pour découvrir les pôles, poser leurs questions et prendre leur carte de membre. Gratuit, entrée libre, restauration offerte : venez avec les enfants et les anciens.</p>
            <p className="forum-lieu"><Icone n="lieu" /><span><b>{FORUM_ADRESSE}</b> <a className="lien-site" href={FORUM_CARTE} target="_blank" rel="noopener">Itinéraire<span className="sr"> (s’ouvre dans un nouvel onglet)</span></a></span></p>
            <div className="ctas">
              <button type="button" className="btn" onClick={ouvrir}>Je m’inscris au forum</button>
              <a className="btn contour" href="/forum/depliant-dieme-kunda.pdf" target="_blank" rel="noopener" download><Icone n="telecharger" />Le dépliant</a>
              <a className="btn contour" href="/forum/programmes-forum-dieme-kunda.pdf" target="_blank" rel="noopener" download><Icone n="telecharger" />Le programme</a>
            </div>
            {inscrits !== null && inscrits > 0 && <p className="compte-a-rebours"><Icone n="horloge" />{quandForum}, {inscrits} personnes déjà inscrites.</p>}
          </div>
          ) : (
          <div className="forum-texte">
            <p className="sur-titre">{FORUM_DATE.libelleMaj}</p>
            <h2 id="forum-titre">Merci d’être venus !</h2>
            <p>Le forum des familles a réuni la maison. Merci à chaque famille, aux anciens, aux enfants et à l’équipe des événements. Les photos et les nouvelles arrivent dans les actualités.</p>
            <div className="ctas">
              <Link className="btn" href="/actualites">Voir les actualités</Link>
              <Link className="btn contour" href={connecte ? '/espace' : creer}>{connecte ? 'Mon espace' : 'Entrer dans la maison'}</Link>
              <a className="btn contour" href="/forum/depliant-dieme-kunda.pdf" target="_blank" rel="noopener" download>Le dépliant de la maison</a>
            </div>
          </div>
          )}
          {/* Règle du président : pour le forum, seulement les vraies photos de l'événement, jamais une image créée.
              Les photos du 17 janvier pourront être ajoutées ici après le forum. */}
        </div>
      </div></section>

      <section className="sec-site banco" id="maison" aria-labelledby="maison-titre"><div className="w">
        <div className="minute-grille">
          <div>
            <p className="sur-titre">La maison en 1 minute</p>
            <h2 id="maison-titre" className="titre-sec">Une famille qui s’organise pour durer.</h2>
            <dl className="minute-dl">{UNE_MINUTE.map(([q, r]) => <div key={q}><dt>{q}</dt><dd>{r}</dd></div>)}</dl>
          </div>
          <div className="minute-image"><img src="/img/rassemblement.webp" alt="Des familles, vues de dos, marchent ensemble vers un grand fromager orné de fanions" loading="lazy" decoding="async" width={1680} height={944} /></div>
        </div>
        <ol className="gestes-site" aria-label="Nos trois gestes">
          {GESTES.map(([t, x]) => <li key={t}><h3>{t}</h3><p>{x}</p></li>)}
        </ol>
        <div className="minute-bas">
          <p><b>Ce que nous ne sommes pas :</b> nous ne remplaçons ni l’avocat, ni le notaire, ni l’assistante sociale. Nous informons, expliquons, orientons, mettons en relation et accompagnons.</p>
          <div className="ctas"><Link className="btn" href={connecte ? '/espace' : creer}>{connecte ? 'Mon espace' : 'Entrer dans la maison'}</Link><a className="btn contour" href="#accompagne">Comment on vous accompagne</a></div>
        </div>
      </div></section>

      <section className="bande-emploi" aria-labelledby="emploi-titre"><div className="w bande-emploi-in">
        <div><p className="sur-titre">Emploi et stages</p>
          <h2 id="emploi-titre">Votre enfant cherche un stage de 3e ? Une alternance ? Un premier emploi ?</h2>
          <p>Cherchez les offres près de chez vous, sans compte. Et la maison vous accompagne : CV, lettre, entretien, et le réseau des familles.</p></div>
        <Link className="btn clair" href="/emploi">Chercher un stage ou un emploi</Link>
      </div></section>

      <section className="sec-site" id="accompagne" aria-labelledby="accompagne-titre"><div className="w">
        <div className="tete-sec">
          <div><h2 id="accompagne-titre">Vous n’êtes jamais seul devant un problème.</h2>
            <p>Une retraite qui tarde, un courrier qu’on ne comprend pas, un enfant qui cherche un stage, un deuil… Sept pôles, une seule maison : chacun a sa mission, son équipe et ce qu’il propose aux familles. Touchez un pôle pour voir ce qu’il fait pour vous.</p></div>
        </div>
        {sansCarte && <p className="avis-carte" role="note">{AVIS_CARTE}</p>}
        <h3 className="sr" id="poles">Les pôles</h3>
        <ul className="poles-site">{POLES_SITE.map((p) => (
          <li key={p.id}><a className="pole-site" href={`/poles/${p.id}`}>
            <span className="pic" aria-hidden="true"><svg viewBox="0 0 48 48" dangerouslySetInnerHTML={{ __html: p.picto }} /></span>
            <b className="nom">{p.nom}</b><span className="phrase">{p.phrase}</span>
            {p.bientot ? <span className="etq att">Ouvre plus tard</span> : <span className="voir">Voir ce qu’il fait pour vous</span>}
          </a></li>))}
        </ul>
        <div className="bande-deces">
          <span className="rond" aria-hidden="true"><Icone n="tel" /></span>
          <p><b>Un décès dans la famille, une hospitalisation ?</b><span>N’attendez pas : la cellule de la maison répond de jour comme de nuit.</span></p>
          <a className="btn" href={`tel:${URGENCE_TEL}`}><Icone n="tel" />{URGENCE}</a>
        </div>

        <h3 className="titre-sous" id="vie">À chaque étape de la vie</h3>
        <ul className="vie-site">{ETAPES.map(([a2, t, x, s2, m2]) => (
          <li key={t}><Link href={demande(s2, m2)}><span className="quand-vie">{a2}</span><b>{t}</b><span>{x}</span></Link></li>))}
        </ul>

        <h3 className="titre-sous">Comment ça se passe</h3>
        <ol className="etapes-site">{ACCOMPAGNE.map(([t, x], k) => (
          <li key={t}><span className="num" aria-hidden="true">{k + 1}</span><b>{t}</b><p>{x}</p></li>))}
        </ol>
        <div className="encart">
          <p><b>Ce que vous pouvez attendre de nous.</b> De l’écoute, de la discrétion et du sérieux. Les demandes de santé ne sont lues que par les personnes du pôle Solidarité qui suivent la demande.</p>
          <p><b>Et l’argent ?</b> Une demande d’accompagnement est un service, pas une aide financière. Les aides du fonds d’avenir et de la réserve des épreuves passent par un dossier écrit et sont décidées par une commission, au cas par cas, dans la limite des fonds disponibles.</p>
        </div>
        <div className="ctas"><Link className="btn" href={sansCarte ? '/espace#demandes' : demande('demarches')}>{sansCarte ? 'Découvrir les services' : 'Faire une demande'}</Link></div>
      </div></section>

      <section className="sec-site blanc" aria-labelledby="entrer-titre"><div className="w">
        <p className="sur-titre">Comment ça marche</p>
        <h2 id="entrer-titre" className="titre-sec">Entrer dans la maison, en quatre étapes.</h2>
        <ol className="etapes-site">{ENTRER.map(([t, x], k) => <li key={t}><span className="num" aria-hidden="true">{k + 1}</span><b>{t}</b><p>{x}</p></li>)}</ol>
        <p className="texte-sec">Comptez dix minutes. Vous pouvez vous arrêter à tout moment : tout est enregistré à chaque étape. <b>Pas d’e-mail ?</b> Au forum, une personne de l’équipe fait l’inscription avec vous.</p>
        <div className="ctas"><Link className="btn" href={creer}>Je commence</Link></div>
      </div></section>

      <section className="sec-site" aria-labelledby="deca-titre"><div className="w">
        <div className="tete-sec">
          <div><h2 id="deca-titre">Le Décalogue</h2><p>Dix phrases courtes, lues à voix haute à l’ouverture de chaque assemblée, et signées par chaque membre le jour où il entre.</p></div>
          <button type="button" className="btn contour" onClick={ecouter}><Icone n="hautparleur" />{lecture ? 'Arrêter la lecture' : 'Écouter le Décalogue'}</button>
        </div>
        <ol className="deca-site">{DECALOGUE.map(([a, b], k) => <li key={k} className={lu === k ? 'lu' : undefined}><span className="n" aria-hidden="true">{ROMAINS[k]}</span><div><b>{a}</b><span>{b}</span></div></li>)}</ol>
      </div></section>

      <section className="sec-site banco mots-sec" aria-labelledby="mots-titre"><div className="w">
        <div className="tete-sec">
          <div><h2 id="mots-titre">Notre langue, le diola fogny</h2>
            <p>La langue se transmet d’abord par les mots de tous les jours. Le pôle Culture et patrimoine les vérifie avec les anciens, en publie un chaque jour, et organise l’initiation pour les petits comme pour les grands.</p></div>
        </div>
        <MotDuJour public connecte={connecte} />
        <MotsJoolaPublic titre="Quelques mots du lexique" limite={6} />
        <p className="mots-cours"><Link className="btn contour" href={demande('culture', 'Apprendre le joola')}>Initiation au joola : je m’inscris</Link>
          <span>Pour les enfants comme pour les parents, en petits groupes. Dites-nous qui veut apprendre : la Culture vous recontacte.</span></p>
      </div></section>

      <section className="sec-site blanc" id="sorties" aria-labelledby="agenda-titre"><div className="w">
        <div className="tete-sec">
          <div><h2 id="agenda-titre">L’agenda</h2><p>Sorties, cours et rendez-vous des pôles. Touchez une activité pour tout lire et vous inscrire.</p></div>
        </div>
        <div className="filtres-site" role="group" aria-label="Afficher">{FILTRES_AGENDA.map(([v, l]) => <button key={v} type="button" className="filtre" aria-pressed={filtre === v} onClick={() => setFiltre(v)}>{l}</button>)}</div>
        <div className="agenda-grille">
          <ActivitesPubliques connecte={connecte} filtre={filtre} exclure={forumAVenir ? ['forum-2027'] : []} />
        </div>
        <div className="encart encart-ligne">
          <p><b>Les nouvelles de la maison</b> (naissances, mariages, deuils, annonces des pôles) sont dans les actualités.</p>
          <a className="lien-site" href="/actualites">Toutes les actualités<Icone n="chevron" /></a>
        </div>
      </div></section>

      <section className="sec-site" id="adherer" aria-labelledby="adherer-titre"><div className="w adh-grille">
        <div>
          <h2 id="adherer-titre" className="titre-sec">Votre participation</h2>
          <p className="texte-sec">Le site est ouvert à tous. Avec la carte (30 € par an, jusqu’au 31 décembre), vous accédez à toutes les activités et à l’accompagnement. Avec la cotisation (30 €/mois), ou 10 €/mois pour les seniors à partir de {ageSenior} ans, jusqu’à −{pct} % sur les sorties, cours et ateliers. Les prix varient selon l’activité. Rien n’est gratuit, pour que la maison tourne et rémunère ceux qui la font vivre.</p>
          <ul className="formules">
            <li className="requise"><b>Carte d’adhésion</b><span className="p">30 €<small> par an</small></span><span className="d">Obligatoire pour les services : espace membre, messagerie, demandes d’accompagnement, carte QR. Valable jusqu’au 31 décembre ; prise à partir du 1er octobre, elle vaut aussi l’année suivante.</span></li>
            <li><b>Cotisation mensuelle</b><span className="p">30 €<small> par mois</small></span><span className="d">Facultative, pour ceux qui le peuvent, chaque mois jusqu’en décembre. Jusqu’à −{pct} % sur les sorties, cours et ateliers, pour vous et vos enfants mineurs.</span></li>
            <li><b>Cotisation senior</b><span className="p">10 €<small> par mois</small></span><span className="d">Seniors (à partir de {ageSenior} ans) : 10 €/mois, même remise que les cotisants : jusqu’à −{pct} %. Facultative.</span></li>
          </ul>
          <p className="texte-sec"><b>Comment payer ?</b> En ligne par carte bancaire depuis votre espace, ou en espèces à l’accueil du forum. Chaque paiement donne un reçu numéroté et la carte s’active tout de suite. La moitié de chaque cotisation va au fonds de solidarité.</p>
          <Link className="btn" href={creer}>Créer mon compte</Link>
        </div>
        <div className="sim" aria-live="polite">
          <h3>Ce que vous économisez</h3><p>Les prix varient selon l’activité. Avec la cotisation, jusqu’à −{pct} %. Choisissez votre formule :</p>
          <div className="bascule" role="group" aria-label="Formule">
            <button type="button" aria-pressed={formule === 'carte'} onClick={() => setFormule('carte')}>Carte seule</button>
            <button type="button" aria-pressed={formule === 'coti'} onClick={() => setFormule('coti')}>Avec cotisation</button></div>
          {SIM.map(([l, a]) => { const v = formule === 'coti' ? prixCotisantDe(a, pct) : a; return (
            <div className="ligne-sim" key={l}><b>{l} <small className="sim-ex">exemple</small></b><span className="v">{eur(v)}</span><span className="barre"><i style={{ width: `${(v / 20) * 100}%` }} /></span></div>); })}
          <p className="gain">{formule === 'coti'
            ? `Exemple : une sortie à 20 € revient à ${eur(prixCotisantDe(20, pct))} pour un cotisant ou un senior. Vous économisez ${eur(SIM.reduce((s, [, a]) => s + a - prixCotisantDe(a, pct), 0))} sur ces trois exemples.`
            : 'Avec la carte seule, vous payez le prix normal de chaque activité.'}</p>
        </div>
      </div></section>

      <section className="sec-site banco" aria-labelledby="caisses-titre"><div className="w">
        <h2 id="caisses-titre" className="titre-sec">Trois caisses, jamais mélangées</h2>
        <ul className="cartes-3">
          {[['Attribué sur dossier, par la commission', 'Le fonds d’avenir', 'Études, bourse permis, formation, outil de travail, projet d’entreprise ou au village. On présente son projet ; la commission décide sur des critères écrits et suit la suite.'],
            ['Mise de côté pour les épreuves', 'La réserve des épreuves', 'Décès, rapatriement, billets d’avion de la famille proche, maladie grave. 30 % du fonds, mis de côté ; les aides sont versées dans la limite des fonds disponibles.'],
            ['Ouvertes au cas par cas', 'Les cagnottes', 'Le recueillement après un décès, en trois enveloppes suivies en direct : les courses, les obsèques ou le rapatriement, et l’après. L’argent va à la famille.']].map(([l, t, x]) => (
            <li key={t}><span className="sur-titre">{l}</span><h3>{t}</h3><p>{x}</p></li>))}
        </ul>
        <p className="texte-sec">D’où vient l’argent : la moitié de chaque cotisation, carte comprise, va au fonds de solidarité. Chaque paiement a son reçu numéroté, les comptes sont tenus par exercice, du 1er janvier au 31 décembre, et présentés chaque année en assemblée générale.</p>
        <p className="principe">Diémé Kunda ne remplace pas les professionnels : elle informe, explique, oriente, met en relation et accompagne.</p>
      </div></section>

      <section className="sec-site" aria-labelledby="carte-titre"><div className="w carte-grille">
        <div><CarteMembre c={{ exemple: true, formule: 'cotisant', prenom: 'Votre', nom: 'nom' }} /></div>
        <div>
          <h2 id="carte-titre" className="titre-sec">Votre carte, toujours sur vous</h2>
          <p className="texte-sec">Après la charte et la fiche famille, vous recevez votre carte. Elle s’ajoute à l’écran de votre téléphone, s’ouvre en plein écran d’un geste, même sans réseau, et sert de billet au forum et aux sorties.</p>
          <ul className="coches">{['Un e-mail et un mot de passe, et vous restez connecté.', 'Votre famille, votre fromager et le répertoire des membres.', 'Demandes d’accompagnement suivies pas à pas.', 'Inscriptions aux sorties et aux cours du soir, au bon tarif.', 'Des idées choisies pour votre foyer : aides, sorties, formations, organismes utiles.'].map((x) => <li key={x}><Icone n="coche" /><span>{x}</span></li>)}</ul>
          <Link className="btn" href={creer}>Prendre ma carte</Link>
        </div>
      </div></section>

      <section className="sec-site banco" id="donner" aria-labelledby="donner-titre"><div className="w">
        <p className="sur-titre">Faire vivre la maison</p>
        <h2 id="donner-titre" className="titre-sec">Chacun peut donner un peu de ce qu’il a.</h2>
        <p className="texte-sec">La maison ne tient que par ceux qui la font vivre. Votre temps, votre voiture, une bonne adresse : tout compte, et le travail est reconnu.</p>
        <ul className="cartes-3 blanches">
          {DONNER.map(([l, t, x]) => <li key={t}><span className="sur-titre">{l}</span><h3>{t}</h3><p>{x}</p></li>)}
        </ul>
        <div className="ctas">
          <Link className="btn" href={connecte ? '/espace#accompagner' : `/connexion?suite=${encodeURIComponent('/espace#accompagner')}`}>Je veux accompagner des sorties</Link>
          <Link className="btn contour" href={connecte ? '/espace#ressources' : creer}>Partager une bonne adresse</Link>
        </div>
      </div></section>

      <section className="sec-site" id="questions" aria-labelledby="questions-titre"><div className="w w-etroit-site">
        <h2 id="questions-titre" className="titre-sec">Vos questions</h2>
        <div className="faq-site">{FAQ.map(([q, r], k) => (
          <div key={q} className={`faq-item${faq === k ? ' ouvert' : ''}`}>
            <h3><button type="button" aria-expanded={faq === k} aria-controls={`faq-${k}`} onClick={() => setFaq(faq === k ? null : k)}><span>{q}</span><Icone n={faq === k ? 'moins' : 'plus'} /></button></h3>
            <div className="faq-rep" id={`faq-${k}`} hidden={faq !== k}><p>{r.replace('{PCT}', String(pct)).replace('{AGE}', String(ageSenior))}</p></div>
          </div>))}</div>
      </div></section>
      </main>

      <PiedSite />

      <InscriptionForum refFen={fen} connecte={connecte} onInscrit={() => setInscrits((n) => (n ?? 0) + 1)} />
    </>
  );
}

function InscriptionForum({ refFen, connecte, onInscrit }: { refFen: React.RefObject<HTMLDialogElement | null>; connecte: boolean; onInscrit: () => void }) {
  const sb = createClient();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [v, setV] = useState({ nom: '', tel: '', email: '', lien: '', accord: false });
  const [avec, setAvec] = useState<Personne[]>([]);
  // Membre connecté : on ne redemande pas ce que la maison sait (nom, téléphone, e-mail, lien) ; ses enfants en une touche.
  const [connu, setConnu] = useState<string>('');
  const [modifier, setModifier] = useState(false);
  const [enfants, setEnfants] = useState<Enfant[]>([]);
  useEffect(() => {
    if (!connecte) return;
    let vif = true;
    (async () => {
      const u = await sb.auth.getUser();
      if (!u.data.user) return;
      const [{ data: pr }, { data: enf }] = await Promise.all([
        sb.from('profils').select('prenom, nom, telephone, email, lien').eq('id', u.data.user.id).maybeSingle(),
        sb.rpc('mes_enfants'),
      ]);
      if (!vif) return;
      if (pr) {
        const nom = [pr.prenom, pr.nom].filter(Boolean).join(' ');
        const lien = pr.lien === 'ami' ? 'ami' : pr.lien ? 'dieme' : '';
        setV((x) => ({ ...x, nom: x.nom || nom, tel: x.tel || (pr.telephone ?? ''), email: x.email || (pr.email ?? u.data.user?.email ?? ''), lien: x.lien || lien }));
        setConnu(nom);
      }
      setEnfants(((enf ?? []) as Enfant[]));
    })();
    return () => { vif = false; };
  }, [connecte]); // eslint-disable-line react-hooks/exhaustive-deps

  const valider = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!v.nom.trim()) return setErr('Indiquez votre nom et prénom.');
    if (!v.tel.trim() && !v.email.trim()) return setErr('Indiquez un téléphone ou un e-mail pour vous retrouver.');
    if (avec.some((x) => !x.prenom.trim() && (x.nom.trim() || x.telephone.trim()))) return setErr('Indiquez le prénom de chaque personne qui vient avec vous.');
    { const et = telErreur(v.tel) ?? avec.map((x) => telErreur(x.telephone)).find(Boolean); if (et) return setErr(et); }
    setEnvoi(true);
    const { data, error } = await sb.rpc('inscrire_evenement_complet', { ev_slug: 'forum-2027', p_nom: v.nom.trim(), p_tel: v.tel.trim() || null, p_email: v.email.trim() || null, p_lien: v.lien || null, p_contact_ok: v.accord, p_personnes: pourLaBase(avec) });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setCode(String(data)); onInscrit();
  };
  return (
    <dialog className="fen" ref={refFen} aria-labelledby="fenT">
      {!code ? (
        <form className="corps" onSubmit={valider} noValidate>
          <h3 id="fenT">Je m’inscris au forum</h3>
          <p className="small" style={{ margin: 0 }}>{FORUM_DATE.libelleMaj}, de 12 h à 17 h (heure de Paris), à Paris 19e. Gratuit, entrée libre, restauration offerte. Votre billet s’affiche tout de suite{connecte ? ' et reste dans votre espace' : ''}.</p>
          {connu && !modifier ? (
            <div className="panneau" role="status" style={{ display: 'grid', gap: 4 }}>
              <span>Inscription au nom de <b>{v.nom}</b></span>
              <span className="small">{[telLisible(v.tel), v.email].filter(Boolean).join(' · ') || 'Sans téléphone ni e-mail : touchez Modifier.'}</span>
              <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setModifier(true)}>Modifier</button>
            </div>
          ) : (<>
          <label className="champ"><span>Nom et prénom</span><input className="input" autoComplete="name" value={v.nom} onChange={(e) => setV({ ...v, nom: e.target.value })} /></label>
          <div className="grille2">
            <ChampTelephone label="Téléphone" valeur={v.tel} onChange={(x) => setV((w) => ({ ...w, tel: x }))} />
            <label className="champ"><span>E-mail</span><input className="input" type="email" autoComplete="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
          </div>
          <ChoixLien id="lien-forum" valeur={v.lien} changer={(x) => setV({ ...v, lien: x })} />
          </>)}
          <Accompagnants liste={avec} changer={setAvec} libelle="Accompagnant" enfants={enfants} avecAge={enfants.length > 0} />
          <label className="coche"><input type="checkbox" checked={v.accord} onChange={(e) => setV({ ...v, accord: e.target.checked })} /><span>{avec.length ? 'Ces personnes et moi acceptons' : 'J’accepte'} de recevoir les nouvelles de la maison. Nos coordonnées ne sont ni vendues ni transmises.</span></label>
          <p className="erreur" role="alert">{err}</p>
          <div className="boutons"><button className="btn" disabled={envoi}>{envoi ? 'Un instant…' : 'Recevoir mon billet'}</button><button type="button" className="btn o" onClick={() => refFen.current?.close()}>Fermer</button></div>
        </form>
      ) : (
        <div className="corps">
          <h3>Votre billet</h3>
          <div className="billet"><span className="lab" style={{ color: 'var(--sable)' }}>Forum des familles · {FORUM_DATE.courtAnnee}</span><QR valeur={code} taille={200} /><div className="code">{code}</div><span>{v.nom}{pourLaBase(avec).length ? ` · ${1 + pourLaBase(avec).length} personnes` : ''}</span>
            <small className="billet-quand">{FORUM_DATE.libelleMaj} · {FORUM_DATE.heures}<br />{FORUM_DATE.lieu}, {FORUM_DATE.adresse}</small></div>
          <p className="small" style={{ margin: 0 }}>Montrez ce billet à l’entrée.{pourLaBase(avec).length ? ' Chaque personne a aussi son billet : ouvrez-les tous pour les imprimer ou les envoyer.' : ''} Faites une capture d’écran pour le garder.</p>
          <div className="boutons">
            <a className="btn" href={`/activites/forum-2027?billet=${code}`}>{pourLaBase(avec).length ? 'Voir et imprimer tous les billets' : 'Imprimer mon billet'}</a>
            <button type="button" className="btn o" onClick={() => telechargerIcs({ slug: FORUM_DATE.slug, titre: 'Forum des familles Diémé Kunda', debut: FORUM_DATE.debut, fin: FORUM_DATE.fin, lieu: FORUM_DATE.lieu, adresse: FORUM_DATE.adresse, description: `Billet ${code}` })}>Ajouter à mon calendrier</button>
            <a className="btn o" href={`https://wa.me/?text=${encodeURIComponent(`Mon billet pour le forum des familles Diémé Kunda : ${FORUM_LIGNE}. https://diemekunda.com/activites/forum-2027?billet=${code}`)}`} target="_blank" rel="noopener">Envoyer sur WhatsApp</a>
            {!connecte && <Link className="btn o" href="/connexion?creer=1">Créer mon compte</Link>}
            <button className="btn o" onClick={() => { setCode(''); refFen.current?.close(); }}>Terminé</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
