'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Hutte from './Hutte';
import CarteMembre from './CarteMembre';
import QR from './QR';
import { DECALOGUE } from '@/lib/charte';
import { createClient } from '@/lib/supabase/client';

const POLES = [
  { n: 'Juridique & Protection des familles', t: 'Vos droits, vos papiers, votre banque.', i: '<path d="M24 6v34M14 40h20M10 12h28M10 12l-6 14h12zM38 12l-6 14h12z"/>', o: ['Bilan protection : assurances, rapatriement', 'Retraite, loyer, CAF, impôts', 'Succession, maison au pays', 'Permanence avec l’avocate'] },
  { n: 'Solidarité', t: 'Personne ne traverse seul une épreuve.', i: '<path d="M8 26c6-8 12-8 16-2 4-6 10-6 16 2-6 8-16 14-16 14S14 34 8 26z"/>', o: ['Visites aux parents isolés', 'Appels réguliers aux anciens', 'Permanences d’information', 'Cellule recueillement et protocole du deuil'] },
  { n: 'Finances & Développement', t: 'Une maison qui tient ses comptes.', i: '<circle cx="24" cy="24" r="16"/><path d="M24 14v20M19 18h8a3 3 0 010 6h-6a3 3 0 000 6h9"/>', o: ['Carte, cotisations, reçus', 'Avantages chez les partenaires', 'Places de CSE pour les sorties', 'Ateliers budget pour les jeunes'] },
  { n: 'Éducation & Jeunesse', t: 'Accompagner nos enfants toute l’année.', i: '<path d="M4 18l20-10 20 10-20 10zM12 22v10c6 5 18 5 24 0V22"/>', o: ['Cours du soir en visio', 'Stages et découverte des métiers', 'Sorties ; colonies et bootcamps bientôt', 'Voyage des jeunes au pays'] },
  { n: 'Culture & Patrimoine', t: 'Le nom, la langue, le village.', i: '<path d="M10 40V18l14-10 14 10v22M18 40V28h12v12"/>', o: ['Cours de joola', 'Mémoire des anciens', 'Coutumes : baptême, mariage, deuil', 'Registre des familles'] },
  { n: 'Communication, Média & Édition', t: 'Que chacun sache ce qui se passe.', i: '<path d="M8 20h8l14-8v24l-14-8H8zM36 18c3 3 3 9 0 12"/>', o: ['Annonces et comptes rendus', 'Vidéos pour les parents', 'Magazine et podcast', 'Archives photo et vidéo'] },
  { n: 'Entrepreneuriat', t: 'Commencer avec ce qu’on a.', i: '<path d="M6 40l12-14 8 8 16-20M32 14h10v10"/>', o: ['Accompagnement de projet', 'Statut, dossier de financement', 'Annuaire des services des membres', 'Offres de stages et d’emplois'] },
  { n: 'Village & Développement', t: 'La Casamance, notre adresse.', i: '<path d="M24 42s-14-12-14-24a14 14 0 0128 0c0 12-14 24-14 24z"/><circle cx="24" cy="18" r="5"/>', o: ['Séjours en familles coordonnés', 'Projets au village', 'Partenariats Casamance et Gambie', 'Fiches pratiques : terrain, construction'] },
];

const ETAPES = [
  ['Dès la naissance', 'Naître', 'Annonce à la famille, baptême, ouverture de la fiche du foyer.'],
  ['Enfance', 'Grandir', 'Cours de joola, sorties, rencontres entre cousins.'],
  ['Collège, lycée', 'Apprendre', 'Cours du soir en visio, aide aux devoirs, club de lecture.'],
  ['3e et après', 'S’orienter', 'Découverte des métiers, stages, rencontres avec des professionnels.'],
  ['Premiers pas', 'Travailler, entreprendre', 'Réseau, offres d’emploi, projet accompagné, bourse permis.'],
  ['Vie de couple', 'Fonder un foyer', 'Mariage, protection du conjoint, droits de la famille.'],
  ['Projets', 'Bâtir', 'Logement, accès à la propriété, terrain au pays.'],
  ['Après 60 ans', 'Vieillir entouré', 'Retraite en France et au pays, visites, sorties des parents.'],
  ['Toujours', 'Transmettre', 'Témoignages, archives, succession préparée sereinement.'],
];

const SORTIES = [
  { p: 'jeunes', d: 'Chaque semaine · en visio', t: 'Cours du soir', x: 'Mathématiques, anglais, aide aux devoirs, donnés par des intervenants de la maison.', pr: '3 € la séance avec cotisation · 10 € avec la carte' },
  { p: 'parents', d: 'En préparation', t: 'Bateau-mouche pour les parents', x: 'Une sortie sur la Seine pour les anciens, encadrée par des bénévoles.', pr: '5 € avec cotisation · 10 € avec la carte' },
  { p: 'familles', d: 'En préparation', t: 'Tour Eiffel en familles', x: 'Avec les places obtenues par les comités d’entreprise des membres.', pr: '5 € avec cotisation · 10 € avec la carte' },
  { p: 'jeunes', d: 'En préparation', t: 'Découverte des métiers', x: 'Visite d’un lieu de travail : médias, logistique, petite enfance.', pr: 'Réservé aux porteurs de la carte' },
  { p: 'familles', d: 'En préparation', t: 'Cours de joola', x: 'Salutations, mots de la maison, en salle et en visio, pour enfants et adultes.', pr: '3 € avec cotisation · 10 € avec la carte' },
];
const PUBLICS = [['tous', 'Tout'], ['jeunes', 'Jeunes'], ['familles', 'Familles'], ['parents', 'Parents et anciens']];
const SIM: [string, number, number][] = [['Une sortie', 10, 5], ['Un cours du soir', 10, 3], ['Une séance d’aide aux devoirs', 10, 3]];
const ROMAINS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

export default function Site() {
  const sb = createClient();
  const [connecte, setConnecte] = useState(false);
  const [inscrits, setInscrits] = useState<number | null>(null);
  const [filtre, setFiltre] = useState('tous');
  const [formule, setFormule] = useState<'carte' | 'coti'>('carte');
  const [retourne, setRetourne] = useState<number[]>([]);
  const [lu, setLu] = useState(-1);
  const [lecture, setLecture] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const fen = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    sb.auth.getUser().then(({ data }) => setConnecte(!!data.user)).catch(() => {});
    sb.rpc('compteur_forum').then(({ data }) => { if (typeof data === 'number') setInscrits(data); });
  }, [sb]);

  const ecouter = () => {
    try {
      const s = speechSynthesis;
      if (lecture) { s.cancel(); setLecture(false); setLu(-1); return; }
      setLecture(true);
      DECALOGUE.forEach(([a, b], k) => {
        const u = new SpeechSynthesisUtterance(`${a} ${b}`); u.lang = 'fr-FR'; u.rate = .92;
        u.onstart = () => setLu(k);
        if (k === DECALOGUE.length - 1) u.onend = () => { setLecture(false); setLu(-1); };
        s.speak(u);
      });
    } catch { setLecture(false); }
  };
  const pas = (d: number) => { const t = track.current; if (t?.firstElementChild) t.scrollBy({ left: d * ((t.firstElementChild as HTMLElement).offsetWidth + 18), behavior: 'smooth' }); };
  const ouvrir = () => fen.current?.showModal();

  return (
    <>
      <div className="ban">Forum des familles · dimanche 10 janvier 2027, 12 h – 17 h, Paris 19e — <button onClick={ouvrir}>je m’inscris</button></div>
      <nav className="nav"><div className="w">
        <a className="marque" href="#haut"><img src="/img/monogramme.png" alt="" /><b>Diémé Kunda</b></a>
        <ul><li><a href="#maison">La maison</a></li><li><a href="#poles">Les pôles</a></li><li><a href="#vie">À chaque étape</a></li><li><a href="#sorties">Agenda</a></li><li><a href="#adherer">Adhérer</a></li></ul>
        <Link className="btn sm" href={connecte ? '/espace' : '/connexion'}>{connecte ? 'Mon espace' : 'Se connecter'}</Link>
      </div></nav>

      <header className="hero" id="haut"><div className="w">
        <div>
          <h1><span>Kunda,</span><span>c’est la maison.</span></h1>
          <p className="sous">Pas le bâtiment : les gens qui la tiennent debout. La famille Diémé et ses amis, ici et en Casamance, réunis pour s’entraider, transmettre et bâtir.</p>
          <div className="ctas"><Link className="btn" href="/connexion">Entrer dans la maison</Link><button className="btn o" onClick={ouvrir}>Venir au forum le 10 janvier</button></div>
          <div className="preuve">
            <div><b>8</b><span>pôles au service des familles</span></div>
            <div><b>{inscrits ?? '—'}</b><span>personnes inscrites au forum</span></div>
            <div><b>2026</b><span>organisation déclarée · RNA W952016533</span></div>
          </div>
        </div>
        <div className="cadre-hutte"><Hutte /></div>
      </div></header>

      <div className="gestes" id="maison"><div className="w">
        <div><h3>S’entraider</h3><p>Une visite aux parents, une démarche qui avance, une présence dans l’épreuve. On oublie qui a envoyé l’argent ; on n’oublie jamais qui est venu.</p></div>
        <div><h3>Transmettre</h3><p>Le nom, la langue joola, les coutumes, le village. Ce que nous ne disons pas à nos enfants, personne ne le leur dira.</p></div>
        <div><h3>Bâtir</h3><p>Les études, le permis, un projet, une maison. Un fonds d’avenir attribué sur dossier par une commission, sur des critères écrits.</p></div>
      </div></div>

      <section id="poles"><div className="w">
        <div className="tete"><h2>Huit pôles, une seule maison</h2><p>Chaque pôle a sa mission, son équipe et ce qu’il propose aux familles. Touchez une carte pour voir ce qu’il fait pour vous.</p></div>
        <div className="pg">{POLES.map((p, k) => (
          <div key={p.n} className={`pc ${retourne.includes(k) ? 'on' : ''}`}>
            <button aria-pressed={retourne.includes(k)} aria-label={`${p.n} : voir ce que propose le pôle`}
              onClick={() => setRetourne((r) => (r.includes(k) ? r.filter((x) => x !== k) : [...r, k]))}>
              <div className="f"><svg viewBox="0 0 48 48" dangerouslySetInnerHTML={{ __html: p.i }} /><h3>{p.n}</h3><p>{p.t}</p></div>
              <div className="b"><div className="lab">Ce que le pôle propose</div><ul>{p.o.map((x) => <li key={x}>{x}</li>)}</ul><span className="go">Faire une demande depuis mon espace</span></div>
            </button>
          </div>))}
        </div>
      </div></section>

      <section className="vie" id="vie"><div className="w">
        <div className="tete"><h2>À chaque étape de la vie</h2><div><p>De la naissance à la transmission, la maison sait ce qu’elle peut faire pour vous.</p>
          <div className="fleches" style={{ marginTop: 16 }}><button className="btn sm" aria-label="Étape précédente" onClick={() => pas(-1)}>‹</button><button className="btn sm" aria-label="Étape suivante" onClick={() => pas(1)}>›</button></div></div></div>
        <div className="track" ref={track} tabIndex={0} aria-label="Les étapes de la vie"
          onKeyDown={(e) => { if (e.key === 'ArrowRight') pas(1); if (e.key === 'ArrowLeft') pas(-1); }}>
          {ETAPES.map(([a, t, x]) => <div className="st" key={t}><div className="lab">{a}</div><h3>{t}</h3><p>{x}</p></div>)}
        </div>
      </div></section>

      <section><div className="w">
        <div className="tete"><h2>Le Décalogue</h2><div><p>Dix phrases courtes, lues à voix haute à l’ouverture de chaque assemblée, et signées par chaque membre le jour où il entre.</p>
          <button className="btn" style={{ marginTop: 16 }} onClick={ecouter}>{lecture ? 'Arrêter la lecture' : 'Écouter le Décalogue'}</button></div></div>
        <ol className="dl">{DECALOGUE.map(([a, b], k) => <li key={k} className={lu === k ? 'lu' : ''}><div className="n">{ROMAINS[k]}</div><div><b>{a}</b><span>{b}</span></div></li>)}</ol>
      </div></section>

      <section className="sorties" id="sorties"><div className="w">
        <div className="tete"><h2>Agenda et sorties</h2>
          <div className="chips" role="group" aria-label="Filtrer par public">{PUBLICS.map(([v, l]) => <button key={v} aria-pressed={filtre === v} onClick={() => setFiltre(v)}>{l}</button>)}</div></div>
        <div className="ev">
          <article className="e big"><div className="lab">Dimanche 10 janvier 2027 · 12 h – 17 h</div><h3>Forum des familles Diémé Kunda</h3>
            <p>École Plaisir d’Enfance, Paris 19e. Accueil, restauration, salles des pôles et parcours Culture, Jeunesse, Entrepreneuriat. On y découvre la maison, on y prend sa carte.</p>
            <div className="prix">Entrée libre · 150 places{inscrits !== null ? ` · ${inscrits} inscrits` : ''}</div>
            <button className="btn cr" onClick={ouvrir}>Je m’inscris</button></article>
          {SORTIES.filter((e) => filtre === 'tous' || e.p === filtre).map((e) => (
            <article className="e" key={e.t}><div className="lab">{e.d}</div><h3>{e.t}</h3><p>{e.x}</p><div className="prix">{e.pr}</div></article>))}
        </div>
        <p className="small" style={{ marginTop: 16 }}>Les sorties « en préparation » seront datées ici dès que les places sont confirmées.</p>
      </div></section>

      <section className="adh" id="adherer"><div className="w">
        <div>
          <h2>Entrer dans la maison</h2>
          <p className="muted" style={{ marginTop: 16 }}>Le site est ouvert à tous. La carte ouvre les services ; la cotisation, facultative, les rend accessibles à 3 ou 5 €. Rien n’est gratuit, pour que la maison tourne et rémunère ceux qui la font vivre.</p>
          <div className="fm">
            <div className="fo req"><b>Carte d’adhésion</b><div className="p">30 €<small> /an</small></div><span>Obligatoire pour les services : espace membre, messagerie, demandes d’accompagnement, carte QR.</span></div>
            <div className="fo"><b>Cotisation mensuelle</b><div className="p">30 €<small> /mois</small></div><span>Facultative, pour ceux qui le peuvent. Cours du soir à 3 €, sorties à 5 €, pour vous et vos enfants mineurs.</span></div>
            <div className="fo"><b>Cotisation senior</b><div className="p">10 €<small> /mois</small></div><span>Facultative, pour les parents de plus de 60 ans à la retraite. Les mêmes prix réduits.</span></div>
          </div>
          <Link className="btn" href="/connexion">Créer mon compte</Link>
        </div>
        <div className="sim" aria-live="polite">
          <h3>Ce que vous payez</h3><p>Choisissez votre formule : les prix se mettent à jour.</p>
          <div className="tg" role="group" aria-label="Formule">
            <button aria-pressed={formule === 'carte'} onClick={() => setFormule('carte')}>Carte seule</button>
            <button aria-pressed={formule === 'coti'} onClick={() => setFormule('coti')}>Avec cotisation</button></div>
          {SIM.map(([l, a, b]) => { const v = formule === 'coti' ? b : a; return (
            <div className="ligne" key={l}><b>{l}</b><div className="v">{v} €</div><div className="barre"><i style={{ width: `${v * 10}%` }} /></div></div>); })}
          <div className="gain">{formule === 'coti' ? `Vous économisez ${SIM.reduce((s, [, a, b]) => s + a - b, 0)} € sur ces trois services.` : ''}</div>
        </div>
      </div></section>

      <section className="caisses"><div className="w">
        <h2>Trois caisses, jamais mélangées</h2>
        <div className="cg" style={{ marginTop: 36 }}>
          <div><span className="lab">Attribué sur dossier, par la commission</span><h3>Le fonds d’avenir</h3><p>Études, bourse permis, formation, outil de travail, projet d’entreprise ou au village. On présente son projet ; la commission décide sur des critères écrits et suit la suite.</p></div>
          <div><span className="lab">Mise de côté pour les épreuves</span><h3>La réserve des épreuves</h3><p>Décès, rapatriement, billets d’avion de la famille proche, maladie grave. 30 % du fonds, mis de côté ; les aides sont versées dans la limite des fonds disponibles.</p></div>
          <div><span className="lab">Ouvertes au cas par cas</span><h3>Les cagnottes</h3><p>Le recueillement après un décès, en trois enveloppes suivies en direct : les courses, les obsèques ou le rapatriement, et l’après. L’argent va à la famille.</p></div>
        </div>
        <p className="principe">Diémé Kunda ne remplace pas les professionnels : elle informe, explique, oriente, met en relation et accompagne.</p>
      </div></section>

      <section className="carte-sec"><div className="w">
        <CarteMembre c={{ exemple: true, formule: 'cotisant', prenom: 'Votre', nom: 'nom' }} />
        <div>
          <h2>Votre carte, votre espace</h2>
          <p className="muted">Après la charte signée au doigt et la fiche famille, vous recevez votre carte. Elle sert de billet au forum et aux sorties, et de justificatif chez les partenaires.</p>
          <ul><li>Connexion par un code reçu par e-mail, sans mot de passe.</li><li>Annonces, messagerie de la maison, salons des pôles.</li><li>Demandes d’accompagnement suivies pas à pas.</li><li>Inscriptions aux sorties et aux cours du soir, au bon tarif.</li></ul>
          <Link className="btn" href="/connexion">Prendre ma carte</Link>
        </div>
      </div></section>

      <footer className="pied"><div className="w">
        <div><b>Diémé Kunda</b><p>Organisation familiale · Héritage, culture, solidarité, transmission.</p><p>Siège : Deuil-la-Barre (Val-d’Oise) · RNA W952016533</p></div>
        <div><p><a href="#maison">La maison et la charte</a></p><p><a href="#poles">Les pôles</a></p><p><a href="#sorties">Agenda</a></p><p><Link href="/connexion">Mon espace</Link></p></div>
        <div><p>Contact : <a href="mailto:contactdiemekunda@gmail.com">contactdiemekunda@gmail.com</a></p></div>
      </div></footer>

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
    setEnvoi(true);
    const { data, error } = await sb.rpc('inscrire_evenement', { ev_slug: 'forum-2027', p_nom: v.nom, p_tel: v.tel || null, p_email: v.email || null, p_nb: v.nb || 1 });
    setEnvoi(false);
    if (error) return setErr(error.message);
    setCode(String(data)); onInscrit();
    if (v.email) sb.functions.invoke('billet', { body: { code: data } }).catch(() => {});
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
          <p className="small" style={{ margin: 0 }}>Montrez ce billet à l’entrée. {v.email ? 'Une copie part par e-mail.' : 'Faites une capture d’écran pour le garder.'} Pour le retrouver à tout moment, créez votre compte.</p>
          <div className="boutons"><Link className="btn" href="/connexion">Créer mon compte</Link><button className="btn o" onClick={() => { setCode(''); refFen.current?.close(); }}>Terminé</button></div>
        </div>
      )}
    </dialog>
  );
}
