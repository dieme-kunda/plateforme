'use client';
// Finances & comptabilité (trésorerie : bureau ou pôle Finances hors jeune relève).
// Onglets : Tableau de bord · Registre · Dépôts & clôtures · Dépenses · Comptabilité · Assemblée générale.
// Adresses : #finances/<onglet>[/<identifiant>]
import { useEffect } from 'react';
import { Ico, useAdmin } from '../outils';
import TableauFinances from './TableauFinances';
import Registre from './Registre';
import Depots from './Depots';
import Depenses from './Depenses';
import Comptabilite from './Comptabilite';
import AssembleeGenerale from './AssembleeGenerale';
import HelloAsso from './HelloAsso';
import Cagnottes from './Cagnottes';
import Releve from './Releve';
import EnLigneASuivre from './EnLigneASuivre';
import { ReglagesBanque } from '../ReglagesTarifs';

// tresorerie (P20-14) : le bloc « Compte bancaire de la maison » (IBAN, BIC) est MASQUÉ en attendant l'arbitrage du président
// (aucun RIB de l'association stocké). Le composant ReglagesBanque est gardé : passer à true si le président le décide.
const IBAN_MAISON_VISIBLE = false;

export type Onglet = 'tableau' | 'helloasso' | 'cagnottes' | 'registre' | 'depots' | 'releve' | 'depenses' | 'compta' | 'ag';
const ONGLETS: [Onglet, string, string][] = [
  ['tableau', 'Tableau de bord', 'graphique'],
  ['helloasso', 'En ligne (HelloAsso)', 'nuage'],
  ['cagnottes', 'Cagnottes', 'rembourser'],
  ['registre', 'Registre', 'recu'],
  ['depots', 'Dépôts & clôtures', 'banque'],
  ['releve', 'Relevé bancaire', 'balance'],
  ['depenses', 'Dépenses', 'piece'],
  ['compta', 'Comptabilité', 'balance'],
  ['ag', 'Assemblée générale', 'imprimer'],
];

export default function Finances({ param }: { param?: string }) {
  const { aller, encaisser, tresorerie, finances } = useAdmin();
  // D3 : registre, HelloAsso, comptabilité… = voit_finances() (trésorier, adjoint, présidence) ;
  // qui encaisse sans voir les finances garde la caisse (Encaisser) et les dépôts de ses espèces.
  const onglets = finances ? ONGLETS : ONGLETS.filter(([k]) => k === 'depots');
  const [o, ...reste] = (param ?? '').split('/');
  const onglet: Onglet = onglets.some(([k]) => k === o) ? (o as Onglet) : onglets[0][0];
  const sous = reste.join('/') || undefined;
  useEffect(() => { if (o === 'encaisser') encaisser(null); }, [o]); // eslint-disable-line react-hooks/exhaustive-deps
  const vers = (k: Onglet, s?: string) => aller('finances', s ? `${k}/${s}` : k);

  if (!tresorerie && !finances) return <div className="ad-page"><p className="panneau"><Ico n="cadenas" taille={22} /> Les finances sont réservées au trésorier, à son adjoint et à la présidence.</p></div>;
  return (
    <div className="ad-page fin">
      <header className="ad-titre fin-non-imprime">
        <div><p className="lab">Trésorerie</p><h1>Finances</h1></div>
        {tresorerie && <button className="btn xl" onClick={() => encaisser(null)}><Ico n="caisse" /> Encaisser</button>}
      </header>
      {!finances && <p className="muted fin-non-imprime">Vous encaissez et déposez les espèces. Le registre des paiements et les comptes sont réservés au trésorier, à son adjoint et à la présidence.</p>}
      <nav className="fin-onglets fin-non-imprime" aria-label="Rubriques des finances">
        {onglets.map(([k, l, i]) => (
          <button key={k} aria-current={onglet === k ? 'page' : undefined} onClick={() => vers(k)}><Ico n={i} taille={24} /><span>{l}</span></button>
        ))}
      </nav>
      {onglet === 'tableau' && <TableauFinances vers={vers} />}
      {onglet === 'helloasso' && <><EnLigneASuivre /><HelloAsso /></>}
      {onglet === 'cagnottes' && <Cagnottes />}
      {onglet === 'registre' && <Registre recu={sous} vers={vers} />}
      {onglet === 'depots' && <><Depots />{IBAN_MAISON_VISIBLE && <ReglagesBanque />}</>}
      {onglet === 'releve' && <Releve />}
      {onglet === 'depenses' && <Depenses key={sous ?? ''} filtre={sous} />}
      {onglet === 'compta' && <Comptabilite />}
      {onglet === 'ag' && <AssembleeGenerale />}
    </div>
  );
}
