'use client';
// Une tâche d'accompagnement (« Comment on l'accompagne ») : tuile + étiquette du type (couleur + icône + mot), ce qu'on fait,
// le détail en une ligne, qui s'en charge, et son état à droite. Un toucher ouvre la tâche (C'est fait, changer la date…).
import type { Accompagnement as TAcc } from '@/lib/bo/types';
import { typeDeTache } from '@/lib/bo/couleurs';
import { STATUTS_RELAIS } from '@/lib/bo/lexique';
import Etiquette, { TuileType } from '@/components/bo/commun/Etiquette';
import { QuiFait } from '@/components/bo/commun/Avatar';
import { ecartJours, heureMots, jourMots, quandMots } from './outils';

export function statutTache(a: TAcc): { mot: string; classe: string } {
  if (a.etat === 'fait') {
    if (a.type === 'relais') return { mot: 'Répondu', classe: 'riz' };
    if (a.type === 'expliquer' || a.type === 'orienter') return { mot: 'Envoyé', classe: 'riz' };
    return { mot: 'Fait', classe: 'riz' };
  }
  if (a.etat === 'propose') return { mot: 'Proposé', classe: 'clair' };
  if (a.etat === 'si_besoin') return { mot: 'Si besoin', classe: 'clair' };
  if (a.etat === 'annule') return { mot: 'Retiré', classe: 'clair' };
  if (a.type === 'relais' && a.relais_statut) return { mot: STATUTS_RELAIS[a.relais_statut], classe: a.relais_statut === 'pas_possible' ? 'lat' : '' };
  if (a.echeance) {
    const e = ecartJours(a.echeance);
    if (e < 0 || a.en_retard) return { mot: e < 0 ? `En retard de ${-e} j` : 'En retard', classe: 'lat' };
    if (e === 0) return { mot: 'Aujourd’hui', classe: 'mil' };
    if (e === 1) return { mot: 'Demain', classe: '' };
    return { mot: 'Prévu', classe: '' };
  }
  return { mot: 'À faire', classe: '' };
}

const MOT_MODE: Record<string, string> = { appel: 'au téléphone', visio: 'en visio', visite: 'visite', sur_place: 'sur place' };
/** qui_fait_quoi : « 2 h », « 45 min » */
export const dureeMots = (m?: number | null) => (!m ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`);

export function titreTache(a: TAcc) {
  if ((a.type === 'point_suivi' || a.type === 'appel') && a.etat === 'fait') return `${a.mode === 'visio' ? 'Visio' : 'Point de suivi'}${a.fait_le ? ` du ${jourMots(a.fait_le)}` : ''}`;
  if ((a.type === 'rdv' || a.type === 'deplacement') && a.etat === 'fait') return `${a.libelle}${a.fait_le ? `, ${jourMots(a.fait_le)}` : ''}`;
  if ((a.type === 'point_suivi' || a.type === 'appel') && a.question) return `« ${a.question} »`;
  return a.libelle;
}

const NOMS_POLES: Record<string, string> = { culture: 'Culture & Patrimoine', communication: 'Communication', juridique: 'Juridique', education: 'Éducation & Jeunesse',
  solidarite: 'Solidarité', entrepreneuriat: 'Entrepreneuriat', village: 'Village & Développement', finances: 'Finances' };

export function detailTache(a: TAcc): string {
  const pole = a.pole_relais_nom ?? NOMS_POLES[a.pole_relais ?? ''] ?? a.pole_relais;
  switch (a.type) {
    case 'relais':
      if (a.etat === 'fait') return `Le pôle ${pole} a répondu ${a.fait_le ? quandMots(a.fait_le) : ''}${a.relais_reponse ? ` : « ${a.relais_reponse} »` : '.'}`;
      if (a.relais_statut === 'pas_possible') return `Pas possible pour le pôle ${pole}${a.relais_motif ? ` : ${a.relais_motif}` : '.'}`;
      return `Relais au pôle ${pole}${a.echeance ? `, pour ${quandMots(a.echeance)}` : ''}.`;
    case 'expliquer':
      if (a.etat === 'fait') return `Envoyé ${a.fait_le ? quandMots(a.fait_le) : ''}. La famille le retrouve dans son espace, sous le message.`;
      return a.detail ?? (a.echeance ? `À lui envoyer ${quandMots(a.echeance)}.` : 'À lui envoyer.');
    case 'orienter':
      if (a.etat === 'fait') return `${a.service?.nom ? `${a.service.nom}. ` : ''}Avec la carte « À montrer au guichet », dans son espace.${a.retour_prevu_le ? ` Point de retour ${quandMots(a.retour_prevu_le)}.` : ''}`;
      return a.detail ?? (a.service?.nom ? `Vers ${a.service.nom}.` : 'Le bon service, la marche à suivre, la carte à montrer.');
    case 'point_suivi': case 'appel':
      if (a.etat === 'fait') return `Fait ${a.fait_le ? quandMots(a.fait_le) : ''}${a.duree_min ? `, ${dureeMots(a.duree_min)}` : ''}${a.compte_rendu ? ` : ${a.compte_rendu}` : '.'}`;
      if (a.echeance) { const q = quandMots(a.echeance); return `${q.charAt(0).toUpperCase()}${q.slice(1)}, ${MOT_MODE[a.mode ?? 'appel'] ?? 'au téléphone'}, ${a.mode ? `à ${heureMots(a.echeance)}` : a.creneau ?? `vers ${heureMots(a.echeance)}`}.`; }
      return 'Date à fixer avec la famille.';
    case 'rdv': case 'deplacement':
      // qui_fait_quoi : une visite faite dit ce qui s'est passé, en combien de temps et par qui (le compte rendu n'était lu nulle part)
      if (a.etat === 'fait') return `Fait ${a.fait_le ? quandMots(a.fait_le) : ''}${a.fait_par ? ` par ${a.fait_par}` : ''}${a.duree_min ? `, ${dureeMots(a.duree_min)}` : ''}${a.compte_rendu ? ` : ${a.compte_rendu}` : '.'}`;
      return `${a.rdv_le ? `${jourMots(a.rdv_le)}, ${heureMots(a.rdv_le)}` : a.echeance ? quandMots(a.echeance) : 'Date à fixer'}${a.mode ? `, ${MOT_MODE[a.mode]}` : ''}${a.lieu ? `, ${a.lieu}` : ''}.`;
    default:
      if (a.etat === 'fait') return `Fait ${a.fait_le ? quandMots(a.fait_le) : ''}${a.compte_rendu ? ` : ${a.compte_rendu}` : '.'}`;
      return a.detail ?? (a.echeance ? `Pour ${quandMots(a.echeance)}.` : '');
  }
}

export default function Accompagnement({ a, referentId, ouvrir }: { a: TAcc; referentId?: string | null; ouvrir?: (a: TAcc) => void }) {
  const t = typeDeTache(a.type);
  const st = statutTache(a);
  const autre = a.responsable && a.responsable.id !== referentId && a.type !== 'relais';
  const motType = a.type === 'appel' ? 'Appel' : a.type === 'deplacement' ? 'Déplacement' : undefined;
  return (
    <li className={`fd-acc${a.etat === 'fait' ? ' fait' : ''}`}>
      <TuileType type={t} />
      <div className="corps">
        <Etiquette type={t} mot={motType} />
        {ouvrir
          ? <button type="button" className="l fd-acc-ouvrir" onClick={() => ouvrir(a)}>{titreTache(a)}</button>
          : <div className="l">{titreTache(a)}</div>}
        <div className="d">{detailTache(a)}</div>
        {a.condition && a.etat !== 'fait' && <div className="cond">{a.condition}</div>}
        {autre && <div className="qui"><QuiFait cle={a.responsable!.id} prenom={a.responsable!.prenom}>Avec {a.responsable!.prenom}</QuiFait></div>}
      </div>
      <span className={`fd-etq ${st.classe}`}>{st.mot}</span>
    </li>
  );
}
