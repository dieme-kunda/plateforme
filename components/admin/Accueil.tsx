'use client';
// Accueil du back-office : « À traiter » en trois parties pour tout le monde (V9.1). Le tableau de bord du président
// est une rubrique à part (Tableau.tsx). Les rôles sans tableau gardent leurs raccourcis « Aller à » en bas.
import BlocATraiter from './ATraiter';
import { Ico, useAdmin, type Vue } from './outils';

export default function Accueil({ raccourcis }: { raccourcis: [Vue, string, string][] }) {
  const { gouv, aller } = useAdmin();
  return (
    <div className="ad-page">
      <BlocATraiter siErreur="rien" entete />
      {!gouv && raccourcis.length > 0 && (
        <section aria-labelledby="t-raccourcis" className="ad-pile">
          <h2 id="t-raccourcis" className="ad-h2">Aller à</h2>
          <div className="ad-actions">
            {raccourcis.map(([k, l, i]) => (
              <button key={k} type="button" className="ad-action" onClick={() => aller(k)}><span className="ad-action-rond"><Ico n={i} /></span><b>{l}</b></button>))}
          </div>
        </section>)}
    </div>
  );
}
