'use client';
// Accueil « À traiter » du back-office : le gouvernement garde son tableau (À traiter en tête, puis chiffres) ;
// les autres rôles (secrétariat, trésorerie, pôles, bénévoles) voient leur liste « À traiter » et leurs raccourcis.
import { fmtDate } from '@/lib/donnees';
import Tableau from './Tableau';
import BlocATraiter from './ATraiter';
import { Ico, useAdmin, type Vue } from './outils';

export default function Accueil({ raccourcis }: { raccourcis: [Vue, string, string][] }) {
  const { gouv, moi, aller } = useAdmin();
  if (gouv) return <Tableau />;
  const heure = new Date().getHours();
  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div><p className="lab">{fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>{heure < 18 ? 'Bonjour' : 'Bonsoir'} {moi.prenom ?? ''}</h1></div>
      </header>
      <BlocATraiter siErreur="rien" />
      {raccourcis.length > 0 && (
        <section aria-labelledby="t-raccourcis" className="ad-pile">
          <h2 id="t-raccourcis" className="ad-h2">Aller à</h2>
          <div className="ad-actions">
            {raccourcis.map(([k, l, i]) => (
              <button key={k} type="button" className="ad-action" onClick={() => aller(k)}><Ico n={i} /><b>{l}</b></button>))}
          </div>
        </section>)}
    </div>
  );
}
