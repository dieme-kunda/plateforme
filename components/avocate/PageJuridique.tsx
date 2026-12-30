'use client';
/** Page du pôle Juridique dans l'espace membre : ce qui est inclus pour les membres, ce qui est une prestation de l'avocate,
 *  la carte « L'avocate de la famille » (en tête) et les deux services. */
import { POLES } from '@/lib/donnees';
import CarteAvocate, { InclusPrestation } from './CarteAvocate';
import { type Avocate, type DemandeAvocat } from './commun';
import { LigneAvocat } from './SuiviAvocate';
import './avocate.css';

export default function PageJuridique({ a, demander, faireDemande, mesDemandes, ouvrir, retour }: {
  a: Avocate; demander: (t: 'rdv' | 'contrat') => void; faireDemande: () => void; mesDemandes: DemandeAvocat[]; ouvrir: (id: string) => void; retour: () => void;
}) {
  const pole = POLES.find((x) => x.id === 'juridique');
  return (
    <div className="es-pile">
      <button className="lien" style={{ justifySelf: 'start' }} onClick={retour}>← Mes demandes</button>
      <div className="es-titre"><span className="es-lab" style={{ margin: 0 }}>Pôle</span><h2>{pole?.nom ?? 'Juridique & Protection des familles'}</h2>
        <p>Vos droits, vos papiers, votre banque, vos contrats. Voici ce que la maison fait pour vous, et ce qui se fait avec l’avocate.</p></div>
      {/* Conseil produit (30/12) : l'avocate en tête de la page (le président veut la mettre en avant), puis ce qui est inclus. */}
      <CarteAvocate a={a} demander={demander} />
      {/* L'aide gratuite du pôle reste à portée, juste sous l'avocate (vérification 30/12, M9) */}
      <p className="es-reprise" style={{ margin: 0 }}><b>Une question, un courrier, un dossier ?</b> Le pôle Juridique vous aide gratuitement.{' '}
        <button type="button" className="lien" onClick={faireDemande}>Demander l’aide du pôle (inclus)</button></p>
      <InclusPrestation a={a} />
      <div className="es-actions" style={{ marginTop: 0 }}>
        <button type="button" className="btn o" onClick={faireDemande}>Demander l’aide du pôle (inclus)</button>
      </div>
      {mesDemandes.length > 0 && (
        <section style={{ display: 'grid', gap: 10 }} aria-labelledby="av-mes">
          <p className="es-lab" id="av-mes" style={{ margin: 0 }}>Mes demandes à l’avocate</p>
          {mesDemandes.map((d) => <LigneAvocat key={d.id} d={d} ouvrir={() => ouvrir(d.id)} />)}
        </section>)}
    </div>
  );
}
