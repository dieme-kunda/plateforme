// « Réglages de la maison » (menu de la personne) : l'organisation, les réglages, et tous les écrans actuels du back-office
// tant que les nouveaux ne les remplacent pas. Rien ne disparaît : chaque écran ouvert à la personne y a son lien.
import EnTetePage from '@/components/bo/commun/EnTetePage';
import Icone from '@/components/bo/commun/Icone';

export type LienMaison = { cle: string; mot: string; icone: string; pastille?: number };
export type GroupeMaison = { titre: string; aide?: string; liens: LienMaison[] };

export default function ReglagesMaison({ groupes, ouvrir }: { groupes: GroupeMaison[]; ouvrir: (cle: string) => void }) {
  return (
    <div className="ad-page bo-maison">
      <EnTetePage titre="Réglages de la maison" texte="L’organisation de la maison, ses réglages, et les écrans d’avant, toujours là pendant la mise en place du nouveau back-office." />
      {groupes.filter((g) => g.liens.length).map((g) => (
        <section key={g.titre} className="bo-maison-groupe" aria-labelledby={`maison-${g.titre}`}>
          <h2 id={`maison-${g.titre}`}>{g.titre}</h2>
          {g.aide && <p className="bo-meta">{g.aide}</p>}
          <ul>
            {g.liens.map((l) => (
              <li key={l.cle}>
                <button type="button" className="bo-maison-lien" onClick={() => ouvrir(l.cle)}>
                  <Icone n={l.icone} /><span>{l.mot}</span>
                  {!!l.pastille && <span className="ad-compte">{l.pastille}<span className="sr"> en attente</span></span>}
                  <Icone n="chevron" className="chev" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
