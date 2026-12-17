'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import ActivitesPubliques from '@/components/activites/ActivitesPubliques';
import FilActualite from '@/components/FilActualite';
import MotsJoolaPublic from '@/components/MotsJoolaPublic';
import CarteMembre from './CarteMembre';
import QR from './QR';
import { DECALOGUE } from '@/lib/charte';
import { createClient } from '@/lib/supabase/client';
import { messageErreur } from '@/components/famille/commun';
import { prixCotisantDe, useReglagesTarifs } from '@/lib/remise';

const URGENCE = '06 52 35 89 60';
const URGENCE_TEL = '+33652358960';

const POLES: { n: string; t: string; s: string; i: string; o: string[]; bientot?: boolean }[] = [
  { n: 'Juridique & Protection des familles', t: 'Vos droits, vos papiers, votre banque.', s: 'demarches', i: '<path d="M24 6v34M14 40h20M10 12h28M10 12l-6 14h12zM38 12l-6 14h12z"/>', o: ['Bilan protection : assurances, rapatriement', 'Retraite, loyer, CAF, impôts', 'Succession, maison au pays', 'Permanence avec l’avocate'] },
  { n: 'Solidarité', t: 'Personne ne traverse seul une épreuve.', s: 'sante', i: '<path d="M8 26c6-8 12-8 16-2 4-6 10-6 16 2-6 8-16 14-16 14S14 34 8 26z"/>', o: ['Visites aux parents isolés', 'Appels réguliers aux anciens', 'Permanences d’information', 'Cellule recueillement et protocole du deuil'] },
  { n: 'Finances & Développement', t: 'Une maison qui tient ses comptes.', s: 'adhesion', i: '<circle cx="24" cy="24" r="16"/><path d="M24 14v20M19 18h8a3 3 0 010 6h-6a3 3 0 000 6h9"/>', o: ['Carte, cotisations, reçus', 'Avantages chez les partenaires', 'Places de CSE pour les sorties', 'Ateliers budget pour les jeunes'] },
  { n: 'Éducation & Jeunesse', t: 'Préparer le prochain pas.', s: 'jeunesse', i: '<path d="M4 18l20-10 20 10-20 10zM12 22v10c6 5 18 5 24 0V22"/>', o: ['Orientation et avenir : de la 3e aux études, stages et alternance', 'Programme citoyen : visiter les institutions', 'Culture et sorties toute l’année', 'Voyage Sénégal 2027 pour les 18-23 ans', 'Cours du soir en petits groupes'] },
  { n: 'Culture & Patrimoine', t: 'Le nom, la langue, le village.', s: 'culture', i: '<path d="M10 40V18l14-10 14 10v22M18 40V28h12v12"/>', o: ['Cours de joola', 'Mémoire des anciens', 'Coutumes : baptême, mariage, deuil', 'Registre et arbre des familles'] },
  { n: 'Communication, Média & Édition', t: 'Que chacun sache ce qui se passe.', s: 'adhesion', i: '<path d="M8 20h8l14-8v24l-14-8H8zM36 18c3 3 3 9 0 12"/>', o: ['Annonces et comptes rendus', 'Vidéos pour les parents', 'Magazine et podcast', 'Archives photo et vidéo'] },
  { n: 'Entrepreneuriat', t: 'Commencer avec ce qu’on a.', s: 'projet', i: '<path d="M6 40l12-14 8 8 16-20M32 14h10v10"/>', o: ['Accompagnement de projet', 'Statut, dossier de financement', 'Annuaire des services des membres', 'Offres de stages et d’emplois'] },
  { n: 'Village & Développement', bientot: true, t: 'La Casamance, notre adresse. Un pôle en préparation.', s: 'village', i: '<path d="M24 42s-14-12-14-24a14 14 0 0128 0c0 12-14 24-14 24z"/><circle cx="24" cy="18" r="5"/>', o: ['Séjours en familles coordonnés', 'Projets au village', 'Partenariats Casamance et Gambie', 'Fiches pratiques : terrain, construction'] },
];

const ETAPES = [
  ['Dès la naissance', 'Naître', 'Annonce à la famille, baptême, ouverture de la fiche du foyer.', 'famille'],
  ['Enfance', 'Grandir', 'Cours de joola, sorties, rencontres entre cousins.', 'culture'],
  ['Collège, lycée', 'Apprendre', 'Cours du soir en visio, aide aux devoirs, club de lecture.', 'jeunesse'],
  ['3e et après', 'S’orienter', 'Découverte des métiers, stages, rencontres avec des professionnels.', 'emploi'],
  ['Premiers pas', 'Travailler, entreprendre', 'Réseau, offres d’emploi, projet accompagné, bourse permis.', 'projet'],
  ['Vie de couple', 'Fonder un foyer', 'Mariage, protection du conjoint, droits de la famille.', 'demarches'],
  ['Projets', 'Bâtir', 'Logement, accès à la propriété, terrain au pays.', 'village'],
  ['À la retraite', 'Vieillir entouré', 'Retraite en France et au pays, visites, sorties des parents.', 'demarches'],
  ['Toujours', 'Transmettre', 'Témoignages, archives, succession préparée sereinement.', 'culture'],
];

const SORTIES = [
  { p: 'jeunes', d: 'Chaque semaine · en visio', t: 'Cours du soir', x: 'Mathématiques, anglais, aide aux devoirs, donnés par des intervenants de la maison.', pr: 'remise' },
  { p: 'parents', d: 'En préparation', t: 'Bateau-mouche pour les parents', x: 'Une sortie sur la Seine pour les anciens, encadrée par des bénévoles.', pr: 'remise' },
  { p: 'familles', d: 'En préparation', t: 'Tour Eiffel en familles', x: 'Avec les places obtenues par les comités d’entreprise des membres.', pr: 'remise' },
  { p: 'jeunes', d: 'En préparation', t: 'Découverte des métiers', x: 'Visite d’un lieu de travail : médias, logistique, petite enfance.', pr: 'Réservé aux porteurs de la carte' },
  { p: 'familles', d: 'En préparation', t: 'Cours de joola', x: 'Salutations, mots de la maison, en salle et en visio, pour enfants et adultes.', pr: 'remise' },
];
const PUBLICS = [['tous', 'Tout'], ['jeunes', 'Jeunes'], ['familles', 'Familles'], ['parents', 'Parents et anciens']];
// Exemples seulement : les prix varient selon l'activité ; le prix cotisant se calcule avec la remise en vigueur.
const SIM: [string, number][] = [['Une sortie', 20], ['Un atelier', 15], ['Un cours du soir', 10]];
const eur = (n: number) => `${n.toFixed(n % 1 ? 2 : 0).replace('.', ',')} €`;
const ROMAINS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const UNE_MINUTE = [
  ['Qui sommes-nous ?', 'L’organisation familiale des Diémé et de leurs amis, ici en France et en Casamance. « Kunda », en joola, c’est la maison : pas les murs, les gens qui la tiennent debout.'],
  ['Pourquoi nous organiser ?', 'Nos parents vieillissent, nos enfants grandissent loin du village et, seul, chacun s’épuise. Ensemble, nous nous entraidons, nous transmettons la langue et les coutumes, et nous bâtissons des projets.'],
  ['Qui fait vivre la maison ?', 'Un gouvernement : le bureau et huit pôles, chacun avec son responsable de pôle. Des intervenants rémunérés pour les cours du soir, les visites aux parents et les permanences. Des bénévoles pour les événements, et les jeunes de la relève qui apprennent à nos côtés.'],
  ['Ce que nous ne sommes pas', 'Nous ne remplaçons ni l’avocat, ni le notaire, ni l’assistante sociale. Nous informons, expliquons, orientons, mettons en relation et accompagnons.'],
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
  ['Je reçois ma carte', 'Elle s’active quand je règle mes 30 € : en espèces au forum, ou en ligne dès que le paiement sera ouvert.'],
];

const FAQ = [
  ['Je ne suis pas Diémé. Puis-je entrer ?', 'Oui. Les amis de la maison sont les bienvenus : à l’inscription, vous indiquez simplement la personne qui vous présente.'],
  ['Je n’ai pas d’e-mail, ou mes parents n’en ont pas.', 'Au forum ou à la maison, une personne de l’équipe peut faire l’inscription avec vous. Un proche peut aussi créer le compte avec vous, à côté de vous.'],
  ['Combien ça coûte vraiment ?', 'La carte coûte 30 € par an et ouvre les services. La cotisation est facultative : 30 € par mois, ou, pour les seniors (à partir de {AGE} ans), 10 €/mois, même remise que les cotisants. Elle donne jusqu’à −{PCT} % sur les sorties, les cours et les ateliers, pour vous et vos enfants mineurs. Les prix varient selon l’activité.'],
  ['Qui voit mes informations ?', 'Votre fiche n’est vue que par vous et par le gouvernement. Vous n’apparaissez dans le répertoire des membres que si vous le choisissez. Les enfants n’y apparaissent jamais. Aucune question ne porte sur la religion.'],
  ['La cotisation donne-t-elle droit à une aide ?', 'Non. Elle donne des prix réduits. Les aides du fonds d’avenir et de la réserve des épreuves passent par un dossier écrit et sont décidées par une commission, au cas par cas, dans la limite des fonds disponibles.'],
];

function useRevele() {
  useEffect(() => {
    const els = document.querySelectorAll('.revele');
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.setAttribute('data-vu', '')); return; }
    const io = new IntersectionObserver((ent) => ent.forEach((e) => { if (e.isIntersecting) { e.target.setAttribute('data-vu', ''); io.unobserve(e.target); } }), { threshold: 0.15 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
}

// Forum des familles du 10 janvier 2027 : plan des espaces (7 pôles présents) et affiches des salles
const FORUM_DEBUT = new Date('2027-01-10T12:00:00+01:00');
const FORUM_FIN = new Date('2027-01-10T17:00:00+01:00');
const FORUM_ADRESSE = 'École Plaisir d’Enfance, 56 rue du Pré-Saint-Gervais, 75019 Paris';
const FORUM_CARTE = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('56 rue du Pré-Saint-Gervais 75019 Paris')}`;
const FORUM_PLAN: [string, string][] = [
  ['Accueil', 'Inscription, carte de membre, plan du forum'],
  ['Salle 1', 'Communication, Média & Édition'],
  ['Salle 2', 'Solidarité'],
  ['Salle 3', 'Finances & Juridique'],
  ['Grande salle', 'Culture & Patrimoine · Éducation & Jeunesse · Entrepreneuriat & Réseau'],
  ['Restauration', 'À table, en famille'],
];
type Affiche = { src: string; vignette: string; titre: string };
const FORUM_AFFICHES: [string, string][] = [
  ['accueil', 'Accueil'], ['communication', 'Communication'], ['solidarite', 'Solidarité'], ['finances-juridique', 'Finances & Juridique'],
  ['culture', 'Culture & Patrimoine'], ['education', 'Éducation & Jeunesse'], ['entrepreneuriat', 'Entrepreneuriat & Réseau'], ['restauration', 'Restauration'],
];
const AFFICHES_SALLES: Affiche[] = FORUM_AFFICHES.map(([f, t]) => ({ src: `/forum/kakemono-${f}-grand.webp`, vignette: `/forum/kakemono-${f}.webp`, titre: t }));
const AFFICHES_EDUCATION: Affiche[] = ['Éducation & Jeunesse', 'Orientation et avenir', 'Programme citoyen', 'Culture et sorties', 'Voyage Sénégal 2027', 'Cours du soir']
  .map((titre, k) => ({ src: `/forum/education-${k + 1}-grand.webp`, vignette: `/forum/education-${k + 1}.webp`, titre }));

// Visionneuse plein écran : affiche nette, précédente / suivante, fermeture par Échap ou en touchant le fond
function Visionneuse({ vue, fermer, changer }: { vue: { liste: Affiche[]; k: number } | null; fermer: () => void; changer: (k: number) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (vue && !d.open) d.showModal(); if (!vue && d.open) d.close(); }, [vue]);
  useEffect(() => {
    if (!vue) return;
    const t = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') changer((vue.k + 1) % vue.liste.length); if (e.key === 'ArrowLeft') changer((vue.k - 1 + vue.liste.length) % vue.liste.length); };
    window.addEventListener('keydown', t); return () => window.removeEventListener('keydown', t);
  }, [vue, changer]);
  const a = vue?.liste[vue.k];
  return (
    <dialog className="visionneuse" ref={ref} onClose={fermer} onClick={(e) => { if (e.target === e.currentTarget) fermer(); }} aria-label={a ? `Affiche : ${a.titre}` : 'Affiche'}>
      {vue && a && (<>
        <img src={a.src} alt={`Affiche : ${a.titre}`} />
        <div className="vis-barre">
          <button type="button" className="btn sm" onClick={() => changer((vue.k - 1 + vue.liste.length) % vue.liste.length)} aria-label="Affiche précédente">‹</button>
          <span>{a.titre} · {vue.k + 1}/{vue.liste.length}</span>
          <button type="button" className="btn sm" onClick={() => changer((vue.k + 1) % vue.liste.length)} aria-label="Affiche suivante">›</button>
          <a className="btn o sm" href={a.src} download>Télécharger</a>
          <button type="button" className="btn o sm" onClick={fermer}>Fermer</button>
        </div>
      </>)}
    </dialog>
  );
}


// Heure courante, rafraîchie chaque minute (le bloc du forum disparaît seul après la journée)
function useMaintenant() {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), 60_000); return () => clearInterval(i); }, []);
  return t;
}

export default function Site() {
  const sb = createClient();
  const [connecte, setConnecte] = useState(false);
  const [carteActive, setCarteActive] = useState<boolean | null>(null); // null : inconnu ou non connecté
  const [inscrits, setInscrits] = useState<number | null>(null);
  const [filtre, setFiltre] = useState('tous');
  const [formule, setFormule] = useState<'carte' | 'coti'>('carte');
  const { pct, ageSenior } = useReglagesTarifs();
  const [retourne, setRetourne] = useState<number[]>([]);
  const [lu, setLu] = useState(-1);
  const [lecture, setLecture] = useState(false);
  const [menu, setMenu] = useState(false);
  const [faq, setFaq] = useState<number | null>(0);
  const track = useRef<HTMLDivElement>(null);
  const fen = useRef<HTMLDialogElement>(null);
  useRevele();

  useEffect(() => {
    sb.auth.getUser().then(({ data }) => {
      setConnecte(!!data.user);
      if (data.user) sb.from('profils').select('statut').eq('id', data.user.id).maybeSingle()
        .then(({ data: pr }: { data: { statut?: string } | null }) => { if (pr) setCarteActive(pr.statut === 'active'); });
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
  const pas = (d: number) => { const t = track.current; if (t?.firstElementChild) t.scrollBy({ left: d * ((t.firstElementChild as HTMLElement).offsetWidth + 18), behavior: 'smooth' }); };
  const ouvrir = () => fen.current?.showModal();
  const entrer = connecte ? '/espace' : '/connexion';
  const creer = connecte ? '/espace' : '/connexion?creer=1'; // les boutons d'inscription ouvrent directement « Créer mon compte »
  const demande = (s: string) => (connecte ? `/espace?service=${s}#demandes` : `/connexion?suite=${encodeURIComponent(`/espace?service=${s}#demandes`)}`);
  // Connecté sans carte active : on le dit AVANT le clic (la demande s'ouvre dès que la carte est activée)
  const sansCarte = connecte && carteActive === false;
  const AVIS_CARTE = 'Votre carte est en attente : les demandes s’ouvrent dès qu’elle est activée (30 € par an, réglés au forum ou auprès du bureau). Vous pouvez déjà découvrir chaque service.';
  useEffect(() => {
    if (!menu) return;
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    const large = () => { if (window.innerWidth > 1080) setMenu(false); };
    window.addEventListener('keydown', touche); window.addEventListener('resize', large);
    return () => { window.removeEventListener('keydown', touche); window.removeEventListener('resize', large); };
  }, [menu]);
  const [vue, setVue] = useState<{ liste: Affiche[]; k: number } | null>(null);
  const maintenant = useMaintenant();
  const forumAVenir = maintenant < FORUM_FIN.getTime();
  const jours = Math.max(0, Math.ceil((FORUM_DEBUT.getTime() - maintenant) / 864e5));
  const NAV = [['#maison', 'La maison'], ['#forum', 'Le forum'], ['/actualites', 'Actualités'], ['#poles', 'Les pôles'], ['#sorties', 'Agenda'], ['#adherer', 'Adhérer'], ['#accompagne', 'Accompagnement'], ['#questions', 'Questions']];

  return (
    <>
      <nav className="nav"><div className="w">
        <a className="marque" href="#haut"><img src="/img/monogramme.png" alt="" /><b>Diémé Kunda</b></a>
        <ul>{NAV.slice(0, 6).map(([h, l]) => <li key={h}><a href={h}>{l}</a></li>)}</ul>
        <Link className="btn sm nav-entrer" href={entrer}>{connecte ? 'Mon espace' : 'Se connecter'}</Link>
        <button className={`burger ${menu ? 'ouvert' : ''}`} aria-expanded={menu} aria-controls="menu-mobile" aria-label={menu ? 'Fermer le menu' : 'Ouvrir le menu'} onClick={() => setMenu(!menu)}><span /><span /><span /></button>
      </div>
        {menu && <div className="menu-mobile" id="menu-mobile">
          {NAV.map(([h, l]) => <a key={h} href={h} onClick={() => setMenu(false)}>{l}</a>)}
          <Link className="btn" href={entrer}>{connecte ? 'Retourner dans mon espace' : 'Se connecter'}</Link>
          {!connecte && <Link className="btn o" href={creer}>Créer mon compte</Link>}
        </div>}
      </nav>

      <header className="hero" id="haut"><div className="w hero-texte">
        <div>
          <h1><span>Kunda,</span><span>c’est la maison.</span></h1>
          <p className="sous">Pas le bâtiment : les gens qui la tiennent debout. La famille Diémé et ses amis, ici et en Casamance, réunis pour s’entraider, transmettre et bâtir.</p>
          <div className="ctas">
            <Link className="btn" href={connecte ? '/espace' : creer}>{connecte ? 'Mon espace' : 'Entrer dans la maison'}</Link>
            <a className="btn o" href="#maison">La maison en 1 minute</a>
          </div>
          {forumAVenir ? (
            <a className="hero-forum" href="#forum">
              <span className="hero-forum-date"><b>10</b><span>janv.</span></span>
              <span className="hero-forum-txt">
                <b>Le forum des familles</b>
                <span>Dimanche, de 12 h à 17 h · Paris 19e · Entrée libre</span>
                <span className="hero-forum-plus">{jours > 1 ? `Dans ${jours} jours` : jours === 1 ? 'Demain' : 'Aujourd’hui'}{inscrits ? ` · ${inscrits} inscrits` : ''} · Voir le programme</span>
              </span>
            </a>
          ) : (
            <div className="preuve">
              <div><b>7</b><span>pôles au service des familles</span></div>
              <div><b>10 min</b><span>pour entrer dans la maison</span></div>
            </div>
          )}
        </div>
      </div>
        <div className="scene" aria-hidden="true">
          <picture><source media="(max-width: 900px)" srcSet="/img/hutte-mobile.webp" /><img src="/img/hutte.webp" alt="" /></picture>
          <span className="anneau a1" /><span className="anneau a2" />
          <svg className="vols" viewBox="0 0 400 120"><g fill="none" stroke="#1B283B" strokeWidth="2.2" strokeLinecap="round">
            <path className="o1" d="M20 60 q9 -8 18 0 q9 -8 18 0" /><path className="o2" d="M80 36 q7 -6 14 0 q7 -6 14 0" /><path className="o3" d="M50 90 q6 -5 12 0 q6 -5 12 0" /></g></svg>
          <span className="lueur" />
        </div>
      </header>

      <section className="fil-sec" id="actualites"><div className="w">
        <FilActualite publicSeul={!connecte} titre="Actualités de la maison"
          ouvrirEvenement={(e) => { if (e.slug === 'forum-2027') { ouvrir(); return; } const suite = `/espace?activite=${encodeURIComponent(e.slug)}`; location.href = connecte ? suite : `/connexion?suite=${encodeURIComponent(suite)}`; }}
          ouvrirAnnonce={() => { location.href = connecte ? '/espace' : '/connexion'; }} />
      </div></section>

      <section className="forum" id="forum"><div className="w">
        <div className="forum-haut">
          <div className="forum-texte">
            <p className="lab revele">Dimanche 10 janvier 2027 · 12 h – 17 h</p>
            <h2 className="revele">Le forum des familles</h2>
            <p className="revele">Toutes les familles se retrouvent pour découvrir les pôles, poser leurs questions et prendre leur carte de membre. Entrée libre, venez avec les enfants et les anciens.</p>
            <p className="forum-lieu revele"><b>{FORUM_ADRESSE}</b> <a className="lien" href={FORUM_CARTE} target="_blank" rel="noopener">Itinéraire</a></p>
            <ul className="forum-plan revele" aria-label="Le plan du forum">
              {FORUM_PLAN.map(([lieu, quoi]) => <li key={lieu}><b>{lieu}</b><span>{quoi}</span></li>)}
            </ul>
            <div className="ctas2 revele">
              <button className="btn" onClick={ouvrir}>Je m’inscris au forum</button>
              <a className="btn o" href="/forum/depliant-dieme-kunda.pdf" target="_blank" rel="noopener">Le dépliant (PDF)</a>
            </div>
            {inscrits !== null && inscrits > 0 && <p className="small revele">{inscrits} personnes déjà inscrites.</p>}
          </div>
          <img className="forum-dessin revele" src="/forum/forum-accueil.webp" alt="Une famille accueillie au forum" loading="lazy" />
        </div>

        <h3 className="forum-sous revele">Les affiches des salles</h3>
        <div className="forum-galerie" role="list">
          {FORUM_AFFICHES.map(([f, t], k) => (
            <button key={f} type="button" role="listitem" className="forum-affiche" onClick={() => setVue({ liste: AFFICHES_SALLES, k })} aria-label={`Agrandir l’affiche : ${t}`}>
              <img src={`/forum/kakemono-${f}.webp`} alt={`Affiche : ${t}`} loading="lazy" width={440} height={1035} /><span>{t}</span></button>))}
        </div>

        <h3 className="forum-sous revele">Éducation & Jeunesse : les programmes</h3>
        <div className="forum-galerie a4" role="list">
          {AFFICHES_EDUCATION.map((a, k) => (
            <button key={a.src} type="button" role="listitem" className="forum-affiche" onClick={() => setVue({ liste: AFFICHES_EDUCATION, k })} aria-label={`Agrandir l’affiche : ${a.titre}`}>
              <img src={a.vignette} alt={`Affiche : ${a.titre}`} loading="lazy" width={520} height={735} /><span>{a.titre}</span></button>))}
        </div>
        <p className="small"><a className="lien" href="/forum/affiches-education-jeunesse.pdf" target="_blank" rel="noopener">Télécharger les affiches Éducation & Jeunesse (PDF)</a></p>
      </div></section>

      <section className="minute" id="maison"><div className="w minute-grille">
        <div className="minute-texte">
          <p className="lab revele">La maison en 1 minute</p>
          <h2 className="revele">Une famille qui s’organise pour durer.</h2>
          <dl>{UNE_MINUTE.map(([q, r], k) => <div key={q} className="revele" style={{ transitionDelay: `${k * 80}ms` }}><dt>{q}</dt><dd>{r}</dd></div>)}</dl>
          <div className="ctas2 revele"><Link className="btn" href={entrer}>Entrer dans la maison</Link><a className="btn o" href="#accompagne">Comment on vous accompagne</a></div>
        </div>
        <div className="minute-image revele"><img src="/img/rassemblement.webp" alt="Des familles, vues de dos, marchent ensemble vers un grand baobab orné de fanions" loading="lazy" /></div>
      </div></section>

      <div className="gestes"><div className="w">
        {[['S’entraider', 'Une visite aux parents, une démarche qui avance, une présence dans l’épreuve. On oublie qui a envoyé l’argent ; on n’oublie jamais qui est venu.'],
          ['Transmettre', 'Le nom, la langue joola, les coutumes, le village. Ce que nous ne disons pas à nos enfants, personne ne le leur dira.'],
          ['Bâtir', 'Les études, le permis, un projet, une maison. Un fonds d’avenir attribué sur dossier par une commission, sur des critères écrits.']].map(([t, x], k) => (
          <div key={t} className="revele" style={{ transitionDelay: `${k * 120}ms` }}><h3>{t}</h3><p>{x}</p></div>))}
      </div></div>

      <section className="accompagne" id="accompagne"><div className="w">
        <div className="acc-haut">
          <div><p className="lab revele">Comment on vous accompagne</p>
            <h2 className="revele">Vous n’êtes jamais seul devant un problème.</h2>
            <p className="muted revele">Une retraite qui tarde, un courrier qu’on ne comprend pas, un enfant qui cherche un stage, un deuil… Voici comment la maison avance avec vous.</p></div>
          <img className="revele" src="/img/solidarite.webp" alt="Un jeune, vu de dos, soutient une ancienne en marchant vers le soleil couchant" loading="lazy" />
        </div>
        <ol className="acc-etapes">{ACCOMPAGNE.map(([t, x, i], k) => (
          <li key={t} className="revele" style={{ transitionDelay: `${k * 110}ms` }}>
            <span className="num">{k + 1}</span><svg viewBox="0 0 48 48" aria-hidden="true" dangerouslySetInnerHTML={{ __html: i }} /><h3>{t}</h3><p>{x}</p></li>))}
        </ol>
        <div className="acc-bas">
          <div className="panneau revele"><p className="lab">Ce que vous pouvez attendre de nous</p><p>De l’écoute, de la discrétion et du sérieux. Les demandes de santé ne sont lues que par le référent du pôle Solidarité.</p>
            <p className="lab">Et l’argent ?</p><p style={{ margin: 0 }}>Une demande d’accompagnement est un service, pas une aide financière. Les aides du fonds d’avenir et de la réserve des épreuves passent par un dossier écrit et sont décidées par une commission, au cas par cas, dans la limite des fonds disponibles.</p></div>
          <a className="urgence revele" href={`tel:${URGENCE_TEL}`}><span className="lab">En cas de décès ou d’hospitalisation</span><b>{URGENCE}</b><span>N’attendez pas : appelez directement la cellule de la maison.</span></a>
        </div>
        {sansCarte && <p className="avis-carte" role="note">{AVIS_CARTE}</p>}
        <div className="revele" style={{ marginTop: sansCarte ? 14 : 30 }}><Link className="btn" href={sansCarte ? '/espace#demandes' : demande('demarches')}>{sansCarte ? 'Découvrir les services' : 'Faire une demande'}</Link></div>
      </div></section>

      <section id="poles"><div className="w">
        <div className="tete"><h2 className="revele">Sept pôles, une seule maison</h2><p className="revele">Chaque pôle a sa mission, son équipe et ce qu’il propose aux familles. Touchez une carte pour voir ce qu’il fait pour vous.</p></div>
        {sansCarte && <p className="avis-carte" role="note">{AVIS_CARTE}</p>}
        <div className="pg">{POLES.map((p, k) => (
          <div key={p.n} className={`pole-c revele ${retourne.includes(k) ? 'on' : ''}`} style={{ transitionDelay: `${(k % 4) * 70}ms` }}>
            <div className="pole-c-in">
              <button className="f" inert={retourne.includes(k)} aria-expanded={retourne.includes(k)} aria-label={`${p.n} : voir ce que propose le pôle`} onClick={(e) => { const carte = e.currentTarget.closest('.pole-c'); setRetourne((r) => [...r, k]); requestAnimationFrame(() => carte?.querySelector<HTMLElement>('.b a')?.focus({ preventScroll: true })); }}>
                <svg viewBox="0 0 48 48" aria-hidden="true" dangerouslySetInnerHTML={{ __html: p.i }} /><h3>{p.n}</h3><p>{p.t}</p>{p.bientot && <span className="pastille att">Ouvre plus tard</span>}<span className="voir">Voir ce qu’il propose</span></button>
              <div className="b" inert={!retourne.includes(k)}><div className="lab">Ce que le pôle propose</div><ul>{p.o.map((x) => <li key={x}>{x}</li>)}</ul>
                <div className="b-actions">{sansCarte && <span className="pastille att">Carte requise</span>}<Link className="btn cr sm" href={demande(p.s)}>{sansCarte ? 'Découvrir ce service' : 'Faire une demande'}</Link><button className="lien clair" onClick={(e) => { const carte = e.currentTarget.closest('.pole-c'); setRetourne((r) => r.filter((x) => x !== k)); requestAnimationFrame(() => carte?.querySelector<HTMLElement>('.f')?.focus({ preventScroll: true })); }}>Retourner</button></div></div>
            </div>
          </div>))}
        </div>
      </div></section>

      <section className="vie" id="vie"><div className="w">
        <div className="tete"><h2 className="revele">À chaque étape de la vie</h2><div><p className="revele">De la naissance à la transmission, la maison sait ce qu’elle peut faire pour vous.</p>
          <div className="fleches" style={{ marginTop: 16 }}><button className="btn sm" aria-label="Étape précédente" onClick={() => pas(-1)}>‹</button><button className="btn sm" aria-label="Étape suivante" onClick={() => pas(1)}>›</button></div></div></div>
        <div className="track" ref={track} tabIndex={0} aria-label="Les étapes de la vie"
          onKeyDown={(e) => { if (e.key === 'ArrowRight') pas(1); if (e.key === 'ArrowLeft') pas(-1); }}>
          {ETAPES.map(([a, t, x, s]) => <div className="st" key={t}><div className="lab">{a}</div><h3>{t}</h3><p>{x}</p><Link className="lien" href={demande(s)}>Ce qui me concerne</Link></div>)}
        </div>
      </div></section>

      <section className="entrer-sec"><div className="w">
        <p className="lab revele">Comment ça marche</p>
        <h2 className="revele">Entrer dans la maison, en quatre étapes.</h2>
        <ol className="entrer">{ENTRER.map(([t, x], k) => <li key={t} className="revele" style={{ transitionDelay: `${k * 110}ms` }}><span className="num">{k + 1}</span><h3>{t}</h3><p>{x}</p></li>)}</ol>
        <p className="muted revele">Comptez dix minutes. Vous pouvez vous arrêter à tout moment : tout est enregistré à chaque étape. <b>Pas d’e-mail ?</b> Au forum, une personne de l’équipe fait l’inscription avec vous.</p>
        <div className="revele"><Link className="btn" href={creer}>Je commence</Link></div>
      </div></section>

      <section className="deca"><div className="w">
        <div className="tete"><h2 className="revele">Le Décalogue</h2><div><p className="revele">Dix phrases courtes, lues à voix haute à l’ouverture de chaque assemblée, et signées par chaque membre le jour où il entre.</p>
          <button className="btn" style={{ marginTop: 16 }} onClick={ecouter}>{lecture ? 'Arrêter la lecture' : 'Écouter le Décalogue'}</button></div></div>
        <ol className="dl">{DECALOGUE.map(([a, b], k) => <li key={k} className={`revele ${lu === k ? 'lu' : ''}`}><div className="n">{ROMAINS[k]}</div><div><b>{a}</b><span>{b}</span></div></li>)}</ol>
      </div></section>

      <section className="mots-sec"><div className="w">
        <MotsJoolaPublic grand titre="Quelques mots en joola" intro="La langue se transmet d’abord par les mots de tous les jours. Le pôle Culture & Patrimoine en ajoute régulièrement." />
      </div></section>

      <section className="sorties" id="sorties"><div className="w">
        <div className="tete"><h2 className="revele">Agenda et sorties</h2>
          <div className="chips" role="group" aria-label="Filtrer par public">{PUBLICS.map(([v, l]) => <button key={v} aria-pressed={filtre === v} onClick={() => setFiltre(v)}>{l}</button>)}</div></div>
        <div className="ev">
          <article className="e big revele"><img className="e-fond" src="/img/rassemblement.webp" alt="" aria-hidden="true" /><div className="e-txt"><div className="lab">Dimanche 10 janvier 2027 · 12 h – 17 h</div><h3>Forum des familles Diémé Kunda</h3>
            <p>École Plaisir d’Enfance, Paris 19e. Accueil, restauration, salles des pôles et parcours Culture, Jeunesse, Entrepreneuriat. On y découvre la maison, on y prend sa carte.</p>
            <div className="prix">Entrée libre · 150 places{inscrits !== null ? ` · ${inscrits} inscrits` : ''}</div>
            <button className="btn cr" onClick={ouvrir}>Je m’inscris</button></div></article>
          <ActivitesPubliques connecte={connecte} />
          {SORTIES.filter((e) => filtre === 'tous' || e.p === filtre).map((e) => (
            <article className="e revele" key={e.t}><div className="lab">{e.d}</div><h3>{e.t}</h3><p>{e.x}</p><div className="prix">{e.pr === 'remise' ? `Prix selon l’activité · jusqu’à −${pct} % avec la cotisation` : e.pr}</div></article>))}
        </div>
        <p className="small" style={{ marginTop: 16 }}>Les sorties « en préparation » seront datées ici dès que les places seront confirmées.</p>
      </div></section>

      <section className="adh" id="adherer"><div className="w">
        <div>
          <h2 className="revele">Votre participation</h2>
          <p className="muted revele" style={{ marginTop: 16 }}>Le site est ouvert à tous. Avec la carte (30 € par an), vous accédez à toutes les activités et à l’accompagnement. Avec la cotisation (30 €/mois) — ou 10 €/mois pour les seniors, à partir de {ageSenior} ans — jusqu’à −{pct} % sur les sorties, cours et ateliers. Les prix varient selon l’activité. Rien n’est gratuit, pour que la maison tourne et rémunère ceux qui la font vivre.</p>
          <div className="fm">
            <div className="fo req revele"><b>Carte d’adhésion</b><div className="p">30 €<small> /an</small></div><span>Obligatoire pour les services : espace membre, messagerie, demandes d’accompagnement, carte QR.</span></div>
            <div className="fo revele"><b>Cotisation mensuelle</b><div className="p">30 €<small> /mois</small></div><span>Facultative, pour ceux qui le peuvent. Jusqu’à −{pct} % sur les sorties, cours et ateliers, pour vous et vos enfants mineurs.</span></div>
            <div className="fo revele"><b>Cotisation senior</b><div className="p">10 €<small> /mois</small></div><span>Seniors (à partir de {ageSenior} ans) : 10 €/mois, même remise que les cotisants : jusqu’à −{pct} %. Facultative.</span></div>
          </div>
          <p className="revele"><b>Comment payer ?</b> En espèces à l’accueil du forum, avec un reçu numéroté : la carte s’active tout de suite. Le paiement en ligne et le prélèvement arrivent bientôt.</p>
          <Link className="btn revele" href={creer}>Créer mon compte</Link>
        </div>
        <div className="sim revele" aria-live="polite">
          <h3>Ce que vous économisez</h3><p>Les prix varient selon l’activité. Avec la cotisation, jusqu’à −{pct} %. Choisissez votre formule :</p>
          <div className="tg" role="group" aria-label="Formule">
            <button aria-pressed={formule === 'carte'} onClick={() => setFormule('carte')}>Carte seule</button>
            <button aria-pressed={formule === 'coti'} onClick={() => setFormule('coti')}>Avec cotisation</button></div>
          {SIM.map(([l, a]) => { const v = formule === 'coti' ? prixCotisantDe(a, pct) : a; return (
            <div className="ligne" key={l}><b>{l} <small className="sim-ex">exemple</small></b><div className="v">{eur(v)}</div><div className="barre"><i style={{ width: `${(v / 20) * 100}%` }} /></div></div>); })}
          <div className="gain">{formule === 'coti'
            ? `Exemple : une sortie à 20 € → ${eur(prixCotisantDe(20, pct))} pour un cotisant ou un senior. Vous économisez ${eur(SIM.reduce((s, [, a]) => s + a - prixCotisantDe(a, pct), 0))} sur ces trois exemples.`
            : 'Avec la carte seule, vous payez le prix normal de chaque activité.'}</div>
        </div>
      </div></section>

      <section className="caisses"><div className="w">
        <h2 className="revele">Trois caisses, jamais mélangées</h2>
        <div className="cg" style={{ marginTop: 36 }}>
          {[['Attribué sur dossier, par la commission', 'Le fonds d’avenir', 'Études, bourse permis, formation, outil de travail, projet d’entreprise ou au village. On présente son projet ; la commission décide sur des critères écrits et suit la suite.'],
            ['Mise de côté pour les épreuves', 'La réserve des épreuves', 'Décès, rapatriement, billets d’avion de la famille proche, maladie grave. 30 % du fonds, mis de côté ; les aides sont versées dans la limite des fonds disponibles.'],
            ['Ouvertes au cas par cas', 'Les cagnottes', 'Le recueillement après un décès, en trois enveloppes suivies en direct : les courses, les obsèques ou le rapatriement, et l’après. L’argent va à la famille.']].map(([l, t, x], k) => (
            <div key={t} className="revele" style={{ transitionDelay: `${k * 110}ms` }}><span className="lab">{l}</span><h3>{t}</h3><p>{x}</p></div>))}
        </div>
        <p className="principe revele">Diémé Kunda ne remplace pas les professionnels : elle informe, explique, oriente, met en relation et accompagne.</p>
      </div></section>

      <section className="carte-sec"><div className="w">
        <div className="revele"><CarteMembre c={{ exemple: true, formule: 'cotisant', prenom: 'Votre', nom: 'nom' }} /></div>
        <div>
          <h2 className="revele">Votre carte, toujours sur vous</h2>
          <p className="muted revele">Après la charte et la fiche famille, vous recevez votre carte. Elle s’ajoute à l’écran de votre téléphone, s’ouvre en plein écran d’un geste, même sans réseau, et sert de billet au forum et aux sorties.</p>
          <ul className="revele"><li>Un e-mail et un mot de passe, et vous restez connecté.</li><li>Votre famille, votre arbre et le répertoire des membres.</li><li>Demandes d’accompagnement suivies pas à pas.</li><li>Inscriptions aux sorties et aux cours du soir, au bon tarif.</li></ul>
          <Link className="btn revele" href={creer}>Prendre ma carte</Link>
        </div>
      </div></section>

      <section className="faq" id="questions"><div className="w-etroit">
        <h2 className="revele">Vos questions</h2>
        <div className="faq-liste">{FAQ.map(([q, r], k) => (
          <div key={q} className={`faq-item revele ${faq === k ? 'ouvert' : ''}`}>
            <button aria-expanded={faq === k} onClick={() => setFaq(faq === k ? null : k)}><span>{q}</span><i aria-hidden="true">+</i></button>
            <div className="faq-rep" hidden={faq !== k}><p>{r.replace('{PCT}', String(pct)).replace('{AGE}', String(ageSenior))}</p></div>
          </div>))}</div>
      </div></section>

      <footer className="pied"><div className="w">
        <div><b>Diémé Kunda</b><p>Organisation familiale · Héritage, culture, solidarité, transmission.</p><p>Siège : Deuil-la-Barre (Val-d’Oise) · RNA W952016533</p>
          <p>Urgence décès ou hospitalisation : <a href={`tel:${URGENCE_TEL}`}>{URGENCE}</a></p></div>
        <div className="pied-liens"><p><a href="#maison">La maison en 1 minute</a></p><p><a href="#accompagne">Comment on vous accompagne</a></p><p><a href="#poles">Les pôles</a></p><p><a href="#sorties">Agenda</a></p><p><Link href={entrer}>Mon espace</Link></p><p><Link href="/mentions-legales">Mentions légales et données</Link></p></div>
        <div><p>Contact : <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a></p><p>Vos données ne sont ni vendues ni transmises. Vous pouvez les consulter et les corriger depuis votre espace, et les faire supprimer sur simple demande par e-mail.</p></div>
      </div></footer>

      <Visionneuse vue={vue} fermer={() => setVue(null)} changer={(k) => setVue((v) => (v ? { ...v, k } : v))} />
      <InscriptionForum refFen={fen} connecte={connecte} onInscrit={() => setInscrits((n) => (n ?? 0) + 1)} />
    </>
  );
}

function InscriptionForum({ refFen, connecte, onInscrit }: { refFen: React.RefObject<HTMLDialogElement | null>; connecte: boolean; onInscrit: () => void }) {
  const sb = createClient();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [v, setV] = useState({ nom: '', tel: '', email: '', nb: 1 });

  const valider = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!v.nom.trim()) return setErr('Indiquez votre nom et prénom.');
    if (!v.tel.trim() && !v.email.trim()) return setErr('Indiquez un téléphone ou un e-mail pour vous retrouver.');
    if (!Number.isInteger(v.nb) || v.nb < 1 || v.nb > 20) return setErr('Le nombre de personnes va de 1 à 20. Pour un groupe plus grand, écrivez-nous.');
    setEnvoi(true);
    const { data, error } = await sb.rpc('inscrire_evenement', { ev_slug: 'forum-2027', p_nom: v.nom, p_tel: v.tel || null, p_email: v.email || null, p_nb: v.nb || 1 });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setCode(String(data)); onInscrit();
  };
  return (
    <dialog className="fen" ref={refFen} aria-labelledby="fenT">
      {!code ? (
        <form className="corps" onSubmit={valider} noValidate>
          <h3 id="fenT">Je m’inscris au forum</h3>
          <p className="small" style={{ margin: 0 }}>Dimanche 10 janvier 2027, de 12 h à 17 h, à Paris 19e. Entrée libre. Votre billet s’affiche tout de suite{connecte ? ' et reste dans votre espace' : ''}.</p>
          <label className="champ"><span>Nom et prénom</span><input className="input" autoComplete="name" value={v.nom} onChange={(e) => setV({ ...v, nom: e.target.value })} /></label>
          <div className="grille2">
            <label className="champ"><span>Téléphone</span><input className="input" type="tel" autoComplete="tel" value={v.tel} onChange={(e) => setV({ ...v, tel: e.target.value })} /></label>
            <label className="champ"><span>E-mail</span><input className="input" type="email" autoComplete="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
          </div>
          <label className="champ"><span>Nombre de personnes</span><input className="input" type="number" min={1} max={20} value={v.nb} onChange={(e) => setV({ ...v, nb: +e.target.value })} /></label>
          <p className="small" style={{ margin: 0 }}>Vos coordonnées servent uniquement à vous accueillir au forum.</p>
          <p className="erreur" role="alert">{err}</p>
          <div className="boutons"><button className="btn" disabled={envoi}>{envoi ? 'Un instant…' : 'Recevoir mon billet'}</button><button type="button" className="btn o" onClick={() => refFen.current?.close()}>Fermer</button></div>
        </form>
      ) : (
        <div className="corps">
          <h3>Votre billet</h3>
          <div className="billet"><span className="lab" style={{ color: 'var(--sable)' }}>Forum des familles · 10 janvier 2027</span><QR valeur={code} taille={200} /><div className="code">{code}</div><span>{v.nom}{v.nb > 1 ? ` · ${v.nb} personnes` : ''}</span></div>
          <p className="small" style={{ margin: 0 }}>Montrez ce billet à l’entrée. Faites une capture d’écran pour le garder. Pour le retrouver à tout moment, créez votre compte.</p>
          <div className="boutons"><Link className="btn" href="/connexion">Créer mon compte</Link><button className="btn o" onClick={() => { setCode(''); refFen.current?.close(); }}>Terminé</button></div>
        </div>
      )}
    </dialog>
  );
}
