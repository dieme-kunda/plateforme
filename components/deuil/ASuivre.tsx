'use client';
import { Ico } from '@/components/admin/outils';
import { momentFr } from '@/lib/deuil';
import { useLecture, type R } from './commun';

/** (deuil) Les deuils ouverts, pour le pôle Solidarité, la permanence décès et la présidence : ceux que personne ne suit d'abord,
 *  « Je prends ce deuil » / « Confier à… » dans le suivi. Ni nom ni demande : le numéro, depuis quand, l'étape, qui suit. */
export default function ASuivre({ ouvrir }: { ouvrir: (id: string) => void }) {
  const { data } = useLecture<R[]>('deuils_a_suivre', {});
  const liste = (data ?? []) as R[];
  if (!liste.length) return null;
  const sans = liste.filter((x) => x.sans_accompagnant).length;
  const ISS: R = { joint: 'famille jointe', pas_joint: 'pas de réponse', rappeler: 'rappel promis' };
  return (
    <section className="panneau ad-pile dl-asuivre" aria-labelledby="dl-asuivre-t">
      <h2 id="dl-asuivre-t" className="ad-h2"><Ico n="relance" /> Deuils à suivre {sans > 0 && <span className="etq err">{sans} sans accompagnant</span>}</h2>
      <ul className="dl-asuivre-liste">
        {liste.map((x) => (
          <li key={x.demande_id}>
            <button type="button" className="ad-carte-demande" onClick={() => ouvrir(x.demande_id)}>
              <span className="ad-cd-haut"><span className="etq err">Deuil</span><span className="small">{x.numero} · signalé {momentFr(x.signale_le)}</span></span>
              <b>{x.etape_libelle}</b>
              <span className="small">{x.sans_accompagnant ? 'Personne ne le suit encore : le prendre ou le confier' : `Suivi par ${x.moi ? 'vous' : x.accompagnant ?? 'un membre du pôle'}`}
                {x.dernier_appel ? ` · dernier appel : ${ISS[x.dernier_appel.issue] ?? ''}, ${momentFr(x.dernier_appel.le)}` : ' · aucun appel noté'}</span>
              {/* (E0) l'accompagnant n'a rien fait depuis qu'on lui a confié le deuil (ou depuis longtemps) */}
              {x.sans_geste && <span className="small dl-suivi-alerte">{x.moi ? 'Rien de noté par vous' : `Rien de noté par ${x.accompagnant ?? 'l’accompagnant'}`}
                {x.sans_geste.jamais ? ` depuis qu’on ${x.moi ? 'vous' : 'lui'} a confié ce deuil (${x.sans_geste.duree})` : ` depuis ${x.sans_geste.duree}`}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
