'use client';
// Une ligne de la liste (maquette 05 ; 03-ARCHITECTURE § 3.3) : 6 informations, pas plus, toutes données par la base.
//  1. Qui (avatar, prénom, « pour Aïssatou »)  2. Quoi (motif, DOS- en gras, ville ; le pôle en bronze hors « Mon pôle »)
//  3. C'est à qui (étiquette écrite) et qui suit  4. Urgent ou en retard  5. La barre d'avancement de SES démarches
//  6. La prochaine chose, avec UN bouton. Le nom ouvre la fiche (toute la ligne est cliquable ; le bouton garde son geste).
import type { LigneDemande } from '@/lib/bo/types';
import { classeBord, TYPE_GROUPE } from '@/lib/bo/couleurs';
import Avatar, { QuiFait } from '@/components/bo/commun/Avatar';
import Etiquette from '@/components/bo/commun/Etiquette';
import { PastilleAlerte, PastilleCestA, PastilleEtat } from '@/components/bo/commun/Pastilles';
import Avancement from '@/components/bo/commun/Avancement';
import Icone from '@/components/bo/commun/Icone';
import { gesteDe, iconeDe, motEtiquette, quandMots, retardMots, sansBouton } from './actions';
import { heureMots } from '@/components/bo/fiche/outils';

/** qui_fait_quoi : « en attente depuis 2 j 12 h » (rouge au-delà de 24 h) pour une demande que personne n'a prise. */
export function attenteMots(h?: number | null): { mot: string; rouge: boolean } | null {
  if (h == null) return null;
  const mot = h < 1 ? 'en attente depuis moins d’une heure' : h < 24 ? `en attente depuis ${h} h` : `en attente depuis ${Math.floor(h / 24)} j${h % 24 ? ` ${h % 24} h` : ''}`;
  return { mot, rouge: h >= 24 };
}
/** qui_fait_quoi : « La famille a écrit hier à 22 h 26. » */
export const ecritMots = (le?: string | null) => (le ? `La famille a écrit ${quandMots(le)} à ${heureMots(le)}.` : '');

export default function LigneDemandeBo({ l, moi, montrerPole, agir, enCours }: {
  l: LigneDemande; moi: string; montrerPole: boolean; agir: (l: LigneDemande) => void; enCours: boolean;
}) {
  const p = l.prochaine;
  const g = gesteDe(p.regle);
  const bord = l.groupe === 'plus_tard' || l.groupe === 'terminees' ? '' : classeBord(TYPE_GROUPE[l.groupe] ?? p.type);
  const retard = retardMots(l.en_retard_jours);
  const e = l.elle_doit;
  const prendre = l.groupe === 'a_prendre' || l.groupe === 'sans_referent';
  const attente = prendre ? attenteMots(l.attente_h) : null;
  const quand = prendre ? (attente && !attente.rouge ? 'à prendre dans les 24 h' : '') : quandMots(p.echeance);
  const ecrit = ecritMots(l.famille_a_ecrit_le);
  const suivi = l.suivie_par
    ? <QuiFait cle={l.suivie_par.id} prenom={l.suivie_par.prenom}>{l.suivie_par.id === moi ? 'Suivie par vous' : `Suivie par ${l.suivie_par.prenom ?? 'quelqu’un'}`}</QuiFait>
    : <span className="bo-meta">Personne ne la suit encore</span>;
  return (
    <li className={`bo-l-ligne ${bord}`}>
      <div className="bo-l-qui">
        <Avatar cle={l.numero} prenom={l.prenom} taille="m" />
        <div>
          <a className="bo-l-nom" id={`bo-l-n-${l.demande_id}`} href={`#demande/${l.numero}`}>{l.prenom || 'Une famille'}{l.pour ? `, pour ${l.pour}` : ''}</a>
          <p className="bo-l-quoi">{l.motif}, <b>{l.numero}</b>{l.ville ? `, ${l.ville}` : ''}</p>
          {montrerPole && <p className="bo-l-pole">pôle {l.pole_nom}</p>}
          <div className="bo-l-suivi">{suivi}</div>
        </div>
      </div>
      <div className="bo-l-ou">
        <div className="bo-l-cestaqui">
          {prendre ? <PastilleEtat etat="recue" mot={`Reçue ${quandMots(l.cree_le)}`} />
            : l.c_est_a ? <PastilleCestA a={l.c_est_a} mot={l.c_est_a_mot} />
            : <PastilleEtat etat={l.etat} mot={l.etat_mot} />}
          {l.urgent && <PastilleAlerte mot="Urgent" forte />}
          {retard && <PastilleAlerte mot={retard} />}
          {attente && (attente.rouge ? <PastilleAlerte mot={attente.mot} forte /> : <span className="bo-meta">{attente.mot}</span>)}
        </div>
        {e.total > 0
          ? <Avancement compte={{ fait: e.faites, en_cours: e.en_cours, bloque: e.bloquees, total: e.total }} />
          : <span className="bo-meta">{prendre ? 'plan proposé' : 'pas encore de démarche de son côté'}</span>}
      </div>
      <div className="bo-l-proch">
        {l.groupe !== 'plus_tard' && l.groupe !== 'terminees' && <Etiquette type={p.type} mot={motEtiquette(l, p.type)} />}
        <b>{p.titre}</b>
        {(p.raison || quand || ecrit) && <span>{[p.raison, quand && l.groupe !== 'plus_tard' ? quand : '', ecrit].filter(Boolean).join(' · ')}</span>}
      </div>
      <div className="bo-l-act">
        {!sansBouton(l) && (
          <button type="button" className={`bo-btn petit${p.type === 'urgence' || p.regle === 'prefere_appel' ? '' : ' contour'}`} disabled={enCours}
            aria-describedby={`bo-l-n-${l.demande_id}`} onClick={() => agir(l)}>
            {iconeDe(g) && <Icone n={iconeDe(g)!} />}{p.bouton}
          </button>)}
      </div>
    </li>
  );
}
