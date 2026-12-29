'use client';
// Page d'un pôle sur le site public (V9.1) : tuile Nuit et nom, ce que le pôle fait pour les membres, comment ça se passe.
// Pôle Juridique : deux blocs toujours séparés, « Inclus pour les membres » et « Prestation de l'avocate de l'organisation ».
// Sur le site, l'avocate n'est jamais nommée (dans l'espace membre, elle l'est). Aucun tarif, aucun prénom d'équipe.
// Rien de nouveau n'est promis : les listes viennent de l'accueil (poles.ts) et du lot avocate (components/avocate/commun.ts).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { GARDE_FOUS, INCLUS, PRESTATION } from '@/components/avocate/commun';
import NavSite from './NavSite';
import PiedSite from './PiedSite';
import Icone from './Icone';
import { ETAPES_DEMANDE, lienDemande, lienEspace, type PoleSite } from './poles';
import { avisCarte, etatCarte } from '@/lib/carte';

const QUESTIONS_JURIDIQUE: [string, string][] = [
  ['L’aide du pôle est-elle payante ?', 'Non. Comprendre un courrier, être orienté, se faire aider pour un dossier, les permanences et les fiches pratiques sont inclus pour les membres. Seule la prestation de l’avocate est payante, et elle vous facture directement.'],
  ['Dois-je passer par l’avocate de l’organisation ?', 'Non. Vous restez libre de choisir un autre avocat. Le pôle peut aussi vous orienter vers un point-justice.'],
  ['Qui connaît le détail de mon affaire ?', 'Seulement l’avocate. Vous ne racontez pas votre affaire dans la plateforme : vous en parlez directement avec elle, et cela reste couvert par le secret professionnel.'],
];

export default function PagePole({ p }: { p: PoleSite }) {
  const [connecte, setConnecte] = useState(false);
  const [avisCarteTexte, setAvisCarteTexte] = useState('');
  const [carteActive, setCarteActive] = useState<boolean | null>(null);
  const [ouverte, setOuverte] = useState<number | null>(0);
  useEffect(() => {
    const sb = createClient();
    sb.auth.getUser().then(({ data }) => {
      setConnecte(!!data.user);
      // La date compte aussi (une carte « active » dont le 31 décembre est passé est expirée)
      if (data.user) sb.from('profils').select('statut,carte_valide_jusquau').eq('id', data.user.id).maybeSingle()
        .then(({ data: pr }: { data: { statut?: string; carte_valide_jusquau?: string | null } | null }) => { if (pr) { setCarteActive(etatCarte(pr).etat === 'active'); setAvisCarteTexte(avisCarte(etatCarte(pr), 'demandes')); } });
    }).catch(() => {});
  }, []);
  const sansCarte = connecte && carteActive === false;
  const demande = lienDemande(connecte, p.service);
  const juridique = p.id === 'juridique';
  const inclus = juridique ? INCLUS : p.offres.filter((o) => !/avocate/i.test(o));

  return (
    <div className="site">
      <a className="evitement" href="#contenu">Aller au contenu</a>
      <NavSite connecte={connecte} />
      <main id="contenu">
        <section className="sec-site haut-pole"><div className="w">
          <nav className="fil-ariane" aria-label="Fil d’Ariane"><a href="/#poles">Les pôles</a><Icone n="chevron" /><span aria-current="page">{p.nom}</span></nav>
          <div className="tete-pole">
            <span className="pic" aria-hidden="true"><svg viewBox="0 0 48 48" dangerouslySetInnerHTML={{ __html: p.picto }} /></span>
            <div>
              <h1>{p.nom}</h1>
              <p>{juridique ? 'Vos droits, vos papiers, votre banque. Et, quand il le faut, une avocate de confiance.' : p.phrase}</p>
            </div>
            <div className="act">
              {p.bientot && <span className="etq att">Ouvre plus tard</span>}
              <Link className="btn" href={sansCarte ? '/espace#demandes' : demande}>{sansCarte ? 'Découvrir ce service' : 'Faire une demande'}</Link>
            </div>
          </div>
          {sansCarte && <p className="avis-carte" role="note">{avisCarteTexte || 'Les demandes s’ouvrent avec une carte valable (30 € par an). Vous pouvez déjà découvrir chaque service.'}</p>}

          <div className={`offre-pole${juridique ? '' : ' seule'}`}>
            <section className="bloc-offre inclus" aria-labelledby="inclus-titre">
              <span className="etq ok">Inclus pour les membres</span>
              <h2 id="inclus-titre">Ce que le pôle fait pour vous</h2>
              <p>Avec votre carte de membre, sans rien payer de plus.</p>
              <ul className="coches vert">{inclus.map((x) => <li key={x}><Icone n="coche" /><span>{x}</span></li>)}</ul>
              <Link className="btn" href={sansCarte ? '/espace#demandes' : demande}><Icone n="bulle" />Faire une demande au pôle</Link>
            </section>
            {juridique && (
              <section className="bloc-offre avocate" aria-labelledby="avocate-titre">
                <span className="etq">Prestation de l’avocate de l’organisation</span>
                <h2 id="avocate-titre">Quand il faut un avocat</h2>
                <p>L’avocate de l’organisation vous reçoit sur rendez-vous. Elle vous présente sa convention d’honoraires et vous facture directement.</p>
                <ul className="coches nuit">{PRESTATION.map((x) => <li key={x}><Icone n="balance" /><span>{x}</span></li>)}</ul>
                <div className="garde-fous">
                  {GARDE_FOUS.map((x) => <p key={x}><Icone n="coche" /><span>{x}</span></p>)}
                  <p><Icone n="cadenas" /><span>Le détail de votre affaire se dit à l’avocate, jamais dans la plateforme : il reste couvert par le secret professionnel.</span></p>
                </div>
                <Link className="btn contour" href={lienEspace(connecte, '/espace#demandes/juridique')}><Icone n="calendrier" />Demander un rendez-vous</Link>
              </section>
            )}
          </div>
        </div></section>

        <section className="sec-site blanc" aria-labelledby="etapes-titre"><div className="w">
          <h2 id="etapes-titre" className="titre-sec">Comment ça se passe</h2>
          <ol className="etapes-site">{ETAPES_DEMANDE.map(([t, x], k) => <li key={t}><span className="num" aria-hidden="true">{k + 1}</span><b>{t}</b><p>{x}</p></li>)}</ol>
        </div></section>

        {juridique && (
          <section className="sec-site" aria-labelledby="questions-pole"><div className="w w-etroit-site">
            <h2 id="questions-pole" className="titre-sec">Vos questions</h2>
            <div className="faq-site">{QUESTIONS_JURIDIQUE.map(([q, r], k) => (
              <div key={q} className={`faq-item${ouverte === k ? ' ouvert' : ''}`}>
                <h3><button type="button" aria-expanded={ouverte === k} aria-controls={`qp-${k}`} onClick={() => setOuverte(ouverte === k ? null : k)}><span>{q}</span><Icone n={ouverte === k ? 'moins' : 'plus'} /></button></h3>
                <div className="faq-rep" id={`qp-${k}`} hidden={ouverte !== k}><p>{r}</p></div>
              </div>))}</div>
          </div></section>
        )}

        <section className="sec-site banco" aria-label="Les autres pôles"><div className="w">
          <div className="encart encart-ligne">
            <p><b>Un autre sujet ?</b> Sept pôles, une seule maison : chacun a sa mission et son équipe.</p>
            <a className="lien-site" href="/#poles">Voir tous les pôles<Icone n="chevron" /></a>
          </div>
        </div></section>
      </main>
      <PiedSite />
    </div>
  );
}
