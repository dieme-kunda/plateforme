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

export default function LigneDemandeBo({ l, moi, montrerPole, agir, enCours }: {
  l: LigneDemande; moi: string; montrerPole: boolean; agir: (l: LigneDemande) => void; enCours: boolean;
}) {
  const p = l.prochaine;
  const g = gesteDe(p.regle);
  const bord = l.groupe === 'plus_tard' || l.groupe === 'terminees' ? '' : classeBord(TYPE_GROUPE[l.groupe] ?? p.type);
  const retard = retardMots(l.en_retard_jours);
  const e = l.elle_doit;
  const quand = l.groupe === 'a_prendre' ? 'dans les 24 h' : quandMots(p.echeance);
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
          {l.groupe === 'a_prendre' ? <PastilleEtat etat="recue" mot={`Reçue ${quandMots(l.cree_le)}`} />
            : l.c_est_a ? <PastilleCestA a={l.c_est_a} mot={l.c_est_a_mot} />
            : <PastilleEtat etat={l.etat} mot={l.etat_mot} />}
          {l.urgent && <PastilleAlerte mot="Urgent" forte />}
          {retard && <PastilleAlerte mot={retard} />}
        </div>
        {e.total > 0
          ? <Avancement compte={{ fait: e.faites, en_cours: e.en_cours, bloque: e.bloquees, total: e.total }} />
          : <span className="bo-meta">{l.groupe === 'a_prendre' ? 'plan proposé' : 'pas encore de démarche pour elle'}</span>}
      </div>
      <div className="bo-l-proch">
        {l.groupe !== 'plus_tard' && l.groupe !== 'terminees' && <Etiquette type={p.type} mot={motEtiquette(l, p.type)} />}
        <b>{p.titre}</b>
        {(p.raison || quand) && <span>{[p.raison, quand && l.groupe !== 'plus_tard' ? quand : ''].filter(Boolean).join(' · ')}</span>}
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
