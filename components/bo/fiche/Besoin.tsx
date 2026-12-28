'use client';
// Un besoin = l'unité de travail (maquettes 01, 02a, 02b). À gauche « Ce qu'elle doit faire » (ses démarches et leur état),
// à droite « Comment on l'accompagne » (expliquer, orienter, faire le point, mobiliser, relais). Le besoin « Prévenir la famille »
// porte le bloc « Annoncer à la communauté » : une case jamais cochée d'avance, c'est la famille qui choisit.
import { useState } from 'react';
import type { Accompagnement as TAcc, Besoin as TBesoin, BonneNouvelle, Demarche as TDemarche, EtatAnnonce, FicheDemande } from '@/lib/bo/types';
import { BONNES_NOUVELLES, ETATS_BESOIN } from '@/lib/bo/lexique';
import Avancement from '@/components/bo/commun/Avancement';
import Icone from '@/components/bo/commun/Icone';
import Demarche from './Demarche';
import Accompagnement from './Accompagnement';
import { quandMots } from './outils';

/** Le besoin « le plus pressé » : celui de la prochaine chose, sinon celui d'une démarche bloquée. */
export function besoinPresse(f: FicheDemande): string | null {
  const cible = f.prochaine.cible_id;
  if (cible) {
    const b = f.besoins.find((x) => (x.demarches ?? []).some((d) => d.id === cible) || x.accompagnement.some((a) => a.id === cible));
    if (b) return b.id;
  }
  return f.besoins.find((x) => (x.demarches ?? []).some((d) => d.etat === 'bloque'))?.id ?? null;
}

/** Les moments à annoncer (bonnes nouvelles portées par les démarches), dans l'ordre du guide. */
export function momentsAnnonce(f: FicheDemande): BonneNouvelle[] {
  const vus: BonneNouvelle[] = [];
  for (const b of f.besoins) for (const d of b.demarches ?? []) if (d.bonne_nouvelle && !vus.includes(d.bonne_nouvelle)) vus.push(d.bonne_nouvelle);
  return vus;
}

const ETAT_ANNONCE_EQUIPE = (e: EtatAnnonce | undefined, prenom: string, le?: string): { mot: string; classe: string } => {
  switch (e) {
    case 'demandee': return { mot: 'Elle a coché : texte à préparer', classe: 'mil' };
    case 'a_relire': return { mot: `Texte à relire par ${prenom}`, classe: 'mil' };
    case 'validee': return { mot: 'Relu : à publier', classe: 'riz' };
    case 'publiee': return { mot: `Annoncé${le ? ` ${quandMots(le)}` : ''}`, classe: 'riz' };
    case 'retiree': return { mot: 'Retiré', classe: 'clair' };
    default: return { mot: 'Pas demandé', classe: 'clair' };
  }
};

export function AnnonceBloc({ fiche, besoin, prenom, court }: { fiche: FicheDemande; besoin: TBesoin; prenom: string; court?: boolean }) {
  const moments = momentsAnnonce(fiche);
  if (!besoin.a_la_maison || !moments.length) return null;
  const annonces = besoin.annonces ?? [];
  return (
    <section className="fd-annonce" id="fd-annonce" tabIndex={-1} aria-label="Annoncer à la communauté">
      <h4><Icone n="annonce" />Annoncer à la communauté</h4>
      {!court && <p className="bo-meta">Case jamais cochée d’avance. Elle relit le texte et choisit : prénoms seulement, ou plus.</p>}
      <ul>
        {moments.map((m) => {
          const a = annonces.find((x) => x.nature === m);
          const s = ETAT_ANNONCE_EQUIPE(a?.etat, prenom, a?.publiee_le);
          return (
            <li key={m}>
              <span>{BONNES_NOUVELLES[m]}</span>
              <span className={`fd-etq ${s.classe}`}>{s.mot}</span>
              {a?.etat === 'validee' && <a className="bo-lien" href="#annonces">Publier dans les Actualités</a>}
            </li>
          );
        })}
      </ul>
      <p className="bo-meta">{court ? 'Actualités des membres et Agenda, jamais le site public.' : 'Une fois partie : « Annoncé le… », dans les Actualités des membres et l’Agenda. Jamais sur le site public.'}</p>
    </section>
  );
}

/** Ses démarches (colonne de gauche, ou onglet « Ses démarches » sur téléphone). `replier` : les étapes « plus tard » en une ligne. */
export function DemarchesBesoin({ besoin, prenom, surbrillance, replier }: { besoin: TBesoin; prenom: string; surbrillance: string | null; replier?: boolean }) {
  const [tout, setTout] = useState(false);
  const ds = besoin.demarches ?? [];
  const tard = ds.filter((d) => d.etat === 'plus_tard');
  const montrer: TDemarche[] = replier && !tout && tard.length > 1 ? ds.filter((d) => d.etat !== 'plus_tard') : ds;
  const caches = ds.length - montrer.length;
  if (!ds.length) return <p className="bo-meta fd-vide">Rien à faire de son côté pour ce besoin.</p>;
  return (
    <>
      <ul className="fd-dms">{montrer.map((d) => <Demarche key={d.id} d={d} prenom={prenom} surbrillance={surbrillance === d.id} />)}</ul>
      {caches > 0 && (
        <button type="button" className="fd-replie" aria-expanded={false} onClick={() => setTout(true)}>
          <Icone n="calendrier" />
          <span className="txt">{caches} étape{caches > 1 ? 's' : ''} plus tard<small>{tard.slice(0, 4).map((d) => d.libelle.toLowerCase()).join(', ')}</small></span>
          <Icone n="bas" className="chev" />
        </button>
      )}
    </>
  );
}

/** Notre accompagnement pour ce besoin (colonne de droite, ou onglet « Notre aide »). */
export function AideBesoin({ besoin, referentId, ouvrir }: { besoin: TBesoin; referentId?: string | null; ouvrir?: (a: TAcc) => void }) {
  const questions = (besoin.demarches ?? []).filter((d) => d.question && !d.reponse);
  if (!besoin.accompagnement.length && !questions.length) return <p className="bo-meta fd-vide">Rien de prévu pour ce besoin. Ajoutez une explication, une orientation ou un point de suivi.</p>;
  return (
    <>
      <ul className="fd-accs">{besoin.accompagnement.map((a) => <Accompagnement key={a.id} a={a} referentId={referentId} ouvrir={ouvrir} />)}</ul>
      {questions.map((d) => (
        <p key={d.id} className="fd-q"><Icone n="bulle" /><span><b>À lui demander :</b> « {d.question} »</span></p>
      ))}
    </>
  );
}

export function EnTeteBesoin({ besoin, presse, niveau = 3 }: { besoin: TBesoin; presse: boolean; niveau?: 3 | 4 }) {
  const H = `h${niveau}` as 'h3';
  const termine = besoin.etat === 'regle' || besoin.etat === 'oriente' || besoin.etat === 'abandonne';
  const p = besoin.progression;
  return (
    <div className="fd-b-tete">
      <H>{besoin.libelle}</H>
      {presse && !termine && <span className="fd-etq mil">Le plus pressé</span>}
      {besoin.a_la_maison && <span className="fd-etq nuit">C’est à la maison</span>}
      {termine && <span className="fd-etq riz"><Icone n="coche" />{ETATS_BESOIN[besoin.etat]}</span>}
      {p.total > 0 && <span className="fd-b-prog"><Avancement compte={{ fait: p.faites, total: p.total }} texte={`${p.faites} sur ${p.total}`} /></span>}
    </div>
  );
}

/** La carte d'un besoin, sur ordinateur : deux colonnes et « Réglé quand… » en pied. */
export default function Besoin({ fiche, besoin, prenom, surbrillance, presse, ouvrirTache }: {
  fiche: FicheDemande; besoin: TBesoin; prenom: string; surbrillance: string | null; presse: boolean; ouvrirTache?: (a: TAcc) => void;
}) {
  const restreint = !besoin.demarches;
  return (
    <section className="fd-besoin" aria-label={besoin.libelle}>
      <EnTeteBesoin besoin={besoin} presse={presse} />
      <div className="fd-b-corps">
        <div className="fd-b-elle">
          {besoin.sous_titre && <p className="fd-qui-fait">{besoin.sous_titre}</p>}
          {restreint
            ? <p className="bo-meta">{besoin.progression.faites} démarche{besoin.progression.faites > 1 ? 's' : ''} faite{besoin.progression.faites > 1 ? 's' : ''} sur {besoin.progression.total}. Le détail est lu seulement par le pôle qui suit.</p>
            : <DemarchesBesoin besoin={besoin} prenom={prenom} surbrillance={surbrillance} />}
          <AnnonceBloc fiche={fiche} besoin={besoin} prenom={prenom} />
        </div>
        <div className="fd-b-nous"><AideBesoin besoin={besoin} referentId={fiche.prochaine.suivie_par?.id} ouvrir={ouvrirTache} /></div>
      </div>
      {besoin.regle_quand && <p className="fd-regle"><Icone n="cible" />{besoin.regle_quand}</p>}
    </section>
  );
}
