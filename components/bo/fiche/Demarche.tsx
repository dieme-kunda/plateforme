'use client';
// Une démarche de la famille (« Ce qu'elle doit faire ») : son état (rond + mot), le détail en une ligne, et « Comment faire »
// replié. L'équipe ne la coche pas ici : la famille la coche dans son espace, ou nous au point de suivi (maquettes 01, 02a).
import type { Demarche as TDemarche, EtatDemarche } from '@/lib/bo/types';
import { ETATS_DEMARCHE } from '@/lib/bo/lexique';
import Icone from '@/components/bo/commun/Icone';
import { premierePhrase, quandMots } from './outils';

const ICONE: Record<EtatDemarche, string | null> = { fait: 'coche', en_cours: 'horloge', bloque: 'alerte', a_faire: null, plus_tard: null };
const CLASSE_ETQ: Record<EtatDemarche, string> = { fait: 'riz', en_cours: 'mil', bloque: 'lat', a_faire: '', plus_tard: 'plus-tard' };

export function detailDemarche(d: TDemarche, prenom: string): { texte: string; classe?: string } | null {
  if (d.etat === 'bloque') return { texte: `Bloqué${d.bloque_motif ? ` : ${d.bloque_motif}` : ''}`, classe: 'pb' };
  if (d.etat === 'fait' && d.coche_le) {
    const q = quandMots(d.coche_le);
    if (d.coche_source === 'famille') return { texte: `Coché par ${prenom} ${q}` };
    if (d.coche_source === 'point') return { texte: `Noté au point de suivi ${q}` };
    return { texte: `Fait ${q}${d.coche_par ? `, noté par ${d.coche_par}` : ''}` };
  }
  if (d.ne_rien_noter) return { texte: d.ne_rien_noter };
  if (d.question) return { texte: d.reponse ? `Sa réponse : ${d.reponse}` : `À lui demander : « ${d.question} »` };
  if (d.etat === 'en_cours' && d.coche_le && d.coche_source === 'famille') return { texte: `${prenom} y travaille depuis ${quandMots(d.coche_le)}` };
  const c = premierePhrase(d.comment_faire);
  return c ? { texte: c } : null;
}

export default function Demarche({ d, prenom, surbrillance }: { d: TDemarche; prenom: string; surbrillance?: boolean }) {
  const det = detailDemarche(d, prenom);
  // « Comment faire » replié : seulement pour ce qu'elle a à faire maintenant (pas pour le fait, ni pour le « plus tard »)
  const actif = d.etat === 'a_faire' || d.etat === 'en_cours' || d.etat === 'bloque';
  const plus = actif && (!!(d.comment_faire && premierePhrase(d.comment_faire) !== d.comment_faire) || !!d.a_dire || !!d.guichet || !!d.fiche || !!d.service);
  const ic = ICONE[d.etat];
  const titre = d.libelle;
  return (
    <li className={`fd-dm e-${d.etat}${surbrillance ? ' surbrillance' : ''}`} id={`dm-${d.id}`} tabIndex={surbrillance ? -1 : undefined}>
      <span className="st" aria-hidden="true">{ic && <Icone n={ic} />}</span>
      <div className="corps">
        <div className="l">{titre}</div>
        {det && <div className={`d${det.classe ? ` ${det.classe}` : ''}`}>{det.texte}</div>}
        {plus && (
          <details className="fd-comment">
            <summary>Comment faire</summary>
            {d.comment_faire && <p>{d.comment_faire}</p>}
            {d.a_dire && <p><b>À dire :</b> « {d.a_dire} »</p>}
            {d.guichet && <p className="fd-guichet-mini"><b><Icone n="groupe" />À montrer au guichet</b> « {d.guichet} »</p>}
            {d.service && <p><b>Service :</b> {d.service.nom}{d.service.horaires ? `, ${d.service.horaires}` : ''}</p>}
            {d.fiche && <p><a className="bo-lien" href={d.fiche.lien} target="_blank" rel="noreferrer"><Icone n="lien-ext" />Fiche « {d.fiche.titre} »</a></p>}
          </details>
        )}
      </div>
      <span className={`fd-etq ${CLASSE_ETQ[d.etat]}`}>{d.question && d.reponse ? 'Répondu' : ETATS_DEMARCHE[d.etat].equipe}</span>
    </li>
  );
}
