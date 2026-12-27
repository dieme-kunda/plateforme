'use client';
// Famille de la personne : son foyer (renvoyé par dossier_personne quand on y a droit) et son fromager
// (components/famille/Arbre, la base filtre ce que chacun voit). Le lien d'alliance n'est jamais affiché.
import { useState } from 'react';
import Arbre from '@/components/famille/Arbre';
import { ROLES_FOYER, nomPersonne, type FoyerDossier } from '@/lib/dossier';
import { Ico, useAdmin } from '../outils';

export default function FamilleDossier({ personneId, nom, foyers }: { personneId: string; nom: string; foyers?: FoyerDossier[] }) {
  const { aller } = useAdmin();
  const [fromager, setFromager] = useState(true);
  return (
    <div className="ad-pile">
      {foyers && (
        <section className="panneau ad-pile" aria-labelledby="t-do-foyer">
          <h2 id="t-do-foyer" className="ad-h2">Son foyer</h2>
          {!foyers.length ? <p className="muted">Aucun foyer n’est encore rattaché à cette fiche.</p> : foyers.map((f) => (
            <div key={f.foyer_id} className="ad-pile">
              {f.mon_role && <p className="small" style={{ margin: 0 }}>{nom} : {(ROLES_FOYER[f.mon_role] ?? f.mon_role).toLowerCase()}</p>}
              {!f.membres.length ? <p className="muted">Seul dans ce foyer.</p> : (
                <ul className="ad-liste">
                  {f.membres.map((m) => (
                    <li key={m.personne_id}>
                      <button type="button" className="ad-ligne-membre" disabled={!m.ouvrable} onClick={() => m.ouvrable && aller('dossier', m.personne_id)}>
                        <span className="ad-lm-txt">
                          <b>{nomPersonne(m)}</b>
                          <span>{[m.role ? ROLES_FOYER[m.role] ?? m.role : '', m.age != null ? `${m.age} ans` : '', m.est_membre ? 'membre' : 'sans compte'].filter(Boolean).join(' · ')}</span>
                          {!!m.dossiers_ouverts && <span className="ad-lm-tags"><em className="att">{m.dossiers_ouverts} dossier{m.dossiers_ouverts > 1 ? 's' : ''} en cours</em></span>}
                        </span>
                        {m.ouvrable && <Ico n="suite" />}
                      </button>
                    </li>))}
                </ul>)}
            </div>))}
        </section>)}
      <section className="panneau ad-pile" aria-labelledby="t-do-fromager">
        <div className="ad-titre">
          <h2 id="t-do-fromager" className="ad-h2" style={{ margin: 0 }}>Son fromager</h2>
          <button type="button" className="btn o sm" aria-expanded={fromager} onClick={() => setFromager((v) => !v)}>{fromager ? 'Replier' : 'Voir son fromager'}</button>
        </div>
        <p className="small" style={{ margin: 0 }}>Les fiches que la famille n’a pas choisi de montrer restent privées, ici aussi. « Voir sa fiche » sur un membre ouvre son dossier.</p>
        {fromager && <Arbre depart={{ id: personneId, nom }} ancre vueEquipe onMembre={(p) => aller('dossier', p.id)} />}
      </section>
    </div>
  );
}
