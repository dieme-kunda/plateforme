'use client';
// Les cartes de Ma journée (maquettes 04a, 04b) : une carte = une chose, numérotée, avec UN bouton (CarteAction).
//  - CarteLigne : une demande (groupes urgent, points du jour, familles bloquées, familles qui ont avancé, à nous, à prendre).
//  - CarteElement : un rendez-vous (à heure fixe), une annonce à relire ou à publier, un relais reçu.
//  - CarteAncienne : ce que seul l'écran d'avant savait montrer (permanence décès, caisse, Fonds d'avenir, courrier…),
//    pour que rien ne se perde pendant la mise en place.
import type { ReactNode } from 'react';
import type { ElementJournee, LigneDemande, TypeChose } from '@/lib/bo/types';
import { BONNES_NOUVELLES } from '@/lib/bo/lexique';
import CarteAction, { type ActionCarte } from '@/components/bo/commun/CarteAction';
import { QuiFait } from '@/components/bo/commun/Avatar';
import { PastilleAlerte } from '@/components/bo/commun/Pastilles';
import type { LigneATraiter } from '@/components/admin/ATraiter';
import { adresseFiche, gesteDe, iconeDe, motEtiquette, prendreInterdit, quandMots, retardMots } from '@/components/bo/liste/actions';
import { attenteMots, ecritMots } from '@/components/bo/liste/LigneDemande';

const lienTitre = (numero: string | undefined, titre: ReactNode) =>
  numero ? <a className="bo-j-titre" href={`#demande/${numero}`}>{titre}</a> : titre;

/** « Mariage de son fils, pour Aïssatou, DOS-2026-0029 » */
const quoi = (l: Pick<LigneDemande, 'motif' | 'pour' | 'numero'>) => [l.motif, l.pour && `pour ${l.pour}`, l.numero].filter(Boolean).join(', ');

export function CarteLigne({ l, n, moi, principale, agir, enCours, aPrendre }: {
  l: LigneDemande; n: number; moi: string; principale: boolean; agir: (l: LigneDemande) => void; enCours: boolean; aPrendre?: boolean;
}) {
  const p = l.prochaine;
  const g = gesteDe(p.regle);
  const type: TypeChose = p.type;
  const retard = retardMots(l.en_retard_jours);
  const quand = l.urgent && type === 'urgence' ? `signalée ${quandMots(l.cree_le)}` : aPrendre ? `pôle ${l.pole_nom}, reçue ${quandMots(l.cree_le)}` : quandMots(p.echeance);
  // qui_fait_quoi : depuis quand elle attend (en rouge au-delà de 24 h), et la famille qui a écrit
  const attente = aPrendre ? attenteMots(l.attente_h) : null;
  const precision = <>{retard && <PastilleAlerte mot={retard} />}{retard && (attente || quand) ? ' ' : null}
    {attente && (attente.rouge ? <PastilleAlerte mot={attente.mot} forte /> : <span>{attente.mot}</span>)}{attente && quand ? ' ' : null}{quand && <span>{quand}</span>}</>;
  const ecrit = ecritMots(l.famille_a_ecrit_le);
  const suivi = l.suivie_par && l.suivie_par.id !== moi
    ? <QuiFait cle={l.suivie_par.id} prenom={l.suivie_par.prenom}>{l.suivie_par.prenom ?? 'Quelqu’un'} suit la demande</QuiFait> : undefined;
  return (
    <CarteAction type={type} motType={motEtiquette(l, type)} numero={n} precision={precision}
      titre={lienTitre(l.numero, p.titre)} texte={[p.raison, `${quoi(l)}.`, ecrit].filter(Boolean).join(' ')} qui={suivi}
      action={prendreInterdit(l)
        ? { mot: 'Voir la demande', href: adresseFiche(l.numero) }
        : { mot: p.bouton, icone: iconeDe(g), principale: principale || type === 'urgence', onClick: () => agir(l), desactivee: enCours }} />
  );
}

const cartes = (lieu: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lieu)}`;

export function CarteElement({ e, n, relais }: {
  e: ElementJournee; n: number;
  relais?: { accepter: (e: ElementJournee) => void; pasPossible: (e: ElementJournee) => void; repondre: (e: ElementJournee) => void; enCours: boolean };
}) {
  if (e.genre === 'relais' && relais) {
    const envoye = e.relais_statut === 'envoye';
    return (
      <CarteAction type="relais" numero={n} precision={e.quand ? `pour ${quandMots(e.quand)}` : undefined} titre={e.titre}
        texte={`${e.raison ?? 'Demandé par un autre pôle'}${e.numero ? `, ${e.numero}` : ''}. Vous ne voyez que ce qu’il faut pour aider.`}
        qui={e.demande_par ? <QuiFait cle={e.demande_par} prenom={e.demande_par}>{e.demande_par} vous le demande</QuiFait> : undefined}
        action={envoye ? { mot: 'Accepter', icone: 'coche', onClick: () => relais.accepter(e), desactivee: relais.enCours }
          : { mot: e.bouton || 'Répondre', icone: 'bulle', onClick: () => relais.repondre(e), desactivee: relais.enCours }}
        secondaire={envoye ? { mot: 'Pas possible', onClick: () => relais.pasPossible(e) } : undefined} />
    );
  }
  if (e.genre === 'annonce') {
    const publier = e.etat === 'validee';
    const action: ActionCarte = publier
      ? { mot: e.bouton || 'Publier', icone: 'annonce', href: `#annonces/${e.annonce_id ?? ''}` }
      : { mot: e.bouton || 'Relire avec elle', href: e.numero ? `#demande/${e.numero}/annonce/${e.annonce_id ?? ''}` : undefined };
    return (
      <CarteAction type="mobiliser" motType="Annonce" numero={n} precision={publier ? 'relue par la famille, prête à partir' : 'à relire avec la famille'}
        titre={lienTitre(e.numero, `${e.titre}${e.nature ? ` : ${BONNES_NOUVELLES[e.nature].toLowerCase()}` : ''}`)}
        texte={publier ? 'Elle a relu le texte. Il part dans les Actualités et l’Agenda des membres, jamais au public.'
          : 'Elle relit le texte avec vous ; il part ensuite dans les Actualités et l’Agenda des membres.'}
        action={action} />
    );
  }
  // Rendez-vous du jour (rdv, appel ou déplacement à heure fixe)
  const passe = e.quand ? +new Date(e.quand) < Date.now() : false;
  const action: ActionCarte = passe && e.numero && e.accompagnement_id
    ? { mot: 'Noter le compte rendu', icone: 'crayon', href: adresseFiche(e.numero, 'tache', e.accompagnement_id) }
    : e.lieu ? { mot: 'Adresse', icone: 'lieu', href: cartes(e.lieu) }
    : { mot: 'Ouvrir la demande', href: e.numero ? adresseFiche(e.numero, 'tache', e.accompagnement_id) : undefined };
  return (
    <CarteAction type={e.type} numero={n} precision={[e.heure, e.lieu].filter(Boolean).join(', ')}
      titre={lienTitre(e.numero, `${e.prenom && !e.titre.includes(e.prenom) ? `${e.prenom} : ` : ''}${e.titre}`)}
      texte={e.numero ? `${e.numero}. On lui explique quoi faire et à qui s’adresser ; elle fait ses démarches elle-même.` : undefined}
      action={action} />
  );
}

/** Ce que l'écran d'avant montrait et que la nouvelle journée ne range pas encore (rien ne se perd). */
const ANCIENNES: Record<string, { type: TypeChose; mot: string }> = {
  deces_permanence: { type: 'urgence', mot: 'Permanence décès' },
  cagnotte_sortie: { type: 'mobiliser', mot: 'Caisse' },
  avenir_depose: { type: 'mobiliser', mot: 'Fonds d’avenir' },
  avenir_vote: { type: 'mobiliser', mot: 'Fonds d’avenir' },
  argent_a_valider: { type: 'mobiliser', mot: 'À valider' },
  especes_a_deposer: { type: 'mobiliser', mot: 'Caisse' },
  paiement_double: { type: 'mobiliser', mot: 'Caisse' },
  paiements_en_ligne: { type: 'expliquer', mot: 'Caisse' },
  accompagnement: { type: 'mobiliser', mot: 'Activité' },
  pole_sans_direction: { type: 'mobiliser', mot: 'Organisation' },
  courrier_a_trier: { type: 'expliquer', mot: 'Courrier' },
  tache_interne: { type: 'expliquer', mot: 'Tâche' },
};

export function CarteAncienne({ l, n, ouvrir }: { l: LigneATraiter; n: number; ouvrir: (l: LigneATraiter) => void }) {
  const def = ANCIENNES[l.type] ?? { type: 'expliquer' as TypeChose, mot: 'À faire' };
  const titre = l.titre.replace(/ \(urgente\)$/, '').replace(/^((?:DOS|DK)-\d{4}-\d+) · /, '');
  const numero = l.titre.match(/^((?:DOS|DK)-\d{4}-\d+) · /)?.[1];
  const perm = l.type === 'deces_permanence';
  return (
    <CarteAction type={def.type} motType={def.mot} numero={n} precision={l.en_retard ? <PastilleAlerte mot="En retard" /> : undefined}
      titre={titre} texte={[l.qui, numero].filter(Boolean).join(', ') || undefined}
      action={{ mot: perm ? 'Appeler la famille' : l.bouton || 'Ouvrir', icone: perm ? 'tel' : undefined, principale: perm, onClick: () => ouvrir(l) }} />
  );
}
