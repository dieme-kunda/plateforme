'use client';
// Tableau de bord de la trésorerie : grandes tuiles, alertes, graphiques (période au choix).
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { usePolesCouleurs } from '@/components/activites/commun';
import { Chargement, Ico, eur, messageErreur, type R } from '../outils';
import {
  BarresMois, ChoixPeriode, Donut, PALETTE, Tuile, couleurCategorie, couleurObjet, controleJournal, dateFr, infoPole, libCategorie, libMoyen, libObjet, toutesLesLignes, usePeriode, type Ecriture, type Part,
} from './commun';
import type { Onglet } from './Finances';
import { CartesARenouveler, FondsSolidarite } from './Exercice';

const ORDRE_MOYENS = ['especes', 'cheque', 'virement', 'helloasso', 'carte_bancaire', 'prelevement'];
const jours = (d?: string | null) => (d ? Math.max(0, Math.floor((Date.now() - +new Date(`${d}T12:00:00`)) / 864e5)) : 0);

export default function TableauFinances({ vers }: { vers: (o: Onglet, s?: string) => void }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [p, setP] = usePeriode('mois');
  const [t, setT] = useState<R | null>(null);
  const [ctrl, setCtrl] = useState<ReturnType<typeof controleJournal> | null>(null);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    setErr('');
    const [a, b] = await Promise.all([
      sb.rpc('finances_tableau', { p_debut: p.debut, p_fin: p.fin }),
      toutesLesLignes<Ecriture>((de, a) => sb.rpc('export_comptable', { p_debut: p.debut, p_fin: p.fin }).range(de, a)),
    ]);
    if (a.error) { setErr(messageErreur(a.error)); setT(null); return; }
    setT(a.data as R);
    setCtrl(b.error ? null : controleJournal((b.data as Ecriture[]) ?? []));
  }, [sb, p.debut, p.fin]);
  useEffect(() => { setT(null); charger(); }, [charger]);

  const parts = (o: Record<string, number> | undefined, lib: (k: string) => string, coul: (k: string) => string): Part[] =>
    Object.entries(o ?? {}).map(([k, v]) => ({ cle: k, libelle: lib(k), valeur: Number(v), couleur: coul(k) }));

  const ad = t?.a_deposer ?? {};
  const anc = jours(ad.plus_ancien);
  const ecartDep = Number(t?.ecarts?.depots ?? 0), ecartClo = Number(t?.ecarts?.clotures ?? 0);
  const resultat = Number(t?.resultat ?? 0);

  return (
    <section className="ad-pile fin-tableau" aria-label="Tableau de bord">
      <div className="fin-entete">
        <ChoixPeriode p={p} changer={setP} />
        <button className="btn o sm" onClick={charger}>Actualiser</button>
      </div>
      <p className="erreur" role="alert">{err}</p>
      {!t ? (!err && <Chargement texte="Calcul des chiffres…" />) : (<>
        {ctrl && !ctrl.equilibre && (
          <div className="fin-alerte" role="alert">
            <Ico n="alerte" />
            <div>
              <b>Attention : le journal comptable de la période n’est pas équilibré.</b>
              <span>Débit {eur(ctrl.debit)} · Crédit {eur(ctrl.credit)}{ctrl.sansCompte.length ? ` · ${ctrl.sansCompte.length} ligne(s) sans compte` : ''}{ctrl.piecesKo.length ? ` · pièce(s) : ${ctrl.piecesKo.slice(0, 4).join(', ')}` : ''}. Vérifiez le plan comptable avant tout export.</span>
              <button className="btn o sm" onClick={() => vers('compta')}>Ouvrir la comptabilité</button>
            </div>
          </div>
        )}
        {ctrl?.equilibre && <p className="fin-ok" role="status"><Ico n="ok" taille={22} /> Journal équilibré : débit = crédit = {eur(ctrl.debit)} ({ctrl.n} lignes).</p>}

        <div className="fin-tuiles">
          <Tuile libelle="Recettes nettes" valeur={eur(t.recettes_nettes)} onClick={() => vers('registre')}
            detail={<>{t.nb_recus} reçu{t.nb_recus > 1 ? 's' : ''}{Number(t.remboursements) > 0 ? ` · ${eur(t.remboursements)} remboursés` : ''}</>} />
          <Tuile libelle="Dépenses validées" valeur={eur(t.depenses)} onClick={() => vers('depenses')} />
          <Tuile libelle="Résultat" valeur={eur(resultat)} ton={resultat < 0 ? 'err' : 'ok'}
            detail={`${resultat < 0 ? 'Les dépenses dépassent les recettes' : 'Recettes moins dépenses'}${ecartDep ? `, écarts de dépôt inclus (${eur(ecartDep)})` : ''}`} />
          <Tuile libelle="Espèces à déposer" valeur={eur(ad.especes)} ton={Number(ad.especes) > 0 && anc > 7 ? 'err' : Number(ad.especes) > 0 ? 'att' : ''} onClick={() => vers('depots')}
            detail={Number(ad.especes) + Number(ad.cheques) > 0 && ad.plus_ancien ? `Le plus ancien : ${dateFr(ad.plus_ancien)} (${anc} j)` : 'Tout est déposé'} />
          <Tuile libelle="Chèques à déposer" valeur={eur(ad.cheques)} ton={Number(ad.cheques) > 0 && anc > 7 ? 'err' : Number(ad.cheques) > 0 ? 'att' : ''} onClick={() => vers('depots')} />
          <Tuile libelle="Dépenses à valider" valeur={String(t.depenses_a_valider ?? 0)} ton={t.depenses_a_valider > 0 ? 'att' : ''} onClick={() => vers('depenses', 'a_valider')}
            detail={t.depenses_a_valider > 0 ? 'Proposées par les pôles' : 'Rien en attente'} />
          <Tuile libelle="Écarts de caisse" valeur={eur(Math.abs(ecartDep) + Math.abs(ecartClo))} ton={ecartDep || ecartClo ? 'err' : 'ok'} onClick={() => vers('depots')}
            detail={ecartDep || ecartClo ? `Manques et surplus cumulés · dépôts ${eur(ecartDep)} · clôtures ${eur(ecartClo)}` : 'Aucun écart'} />
        </div>

        <div className="fin-graphs">
          <BarresMois titre="Recettes et dépenses par mois" mois={(t.par_mois as R[]) ?? []} />
          <Donut titre="Recettes par objet" parts={parts(t.par_objet, libObjet, couleurObjet)} centre="recettes nettes" />
          <Donut titre="Recettes par pôle" parts={parts(t.recettes_par_pole, (k) => infoPole(poles, k).nom, (k) => infoPole(poles, k).couleur)} centre="recettes nettes" />
          <Donut titre="Dépenses par catégorie" parts={parts(t.depenses_par_categorie, libCategorie, couleurCategorie)} centre="dépenses" vide="Aucune dépense validée sur cette période." />
          <Donut titre="Dépenses par pôle" parts={parts(t.depenses_par_pole, (k) => infoPole(poles, k).nom, (k) => infoPole(poles, k).couleur)} centre="dépenses" vide="Aucune dépense validée sur cette période." />
          <Donut titre="Recettes par moyen de paiement" parts={parts(t.par_moyen, libMoyen, (k) => PALETTE[ORDRE_MOYENS.indexOf(k)] ?? '#9a948c')} centre="recettes nettes" />
        </div>

        <section className="ad-pile" aria-labelledby="t-adh">
          <h2 id="t-adh" className="ad-h2">Adhésions aujourd’hui</h2>
          <div className="fin-tuiles">
            <Tuile libelle="Cartes actives" valeur={String(t.adhesion?.cartes_actives ?? 0)} />
            <Tuile libelle="Cotisants à jour" valeur={String(t.adhesion?.cotisants_a_jour ?? 0)} />
            <Tuile libelle="Cotisations attendues par mois" valeur={eur(t.adhesion?.cotisations_mensuelles_attendues)} detail="Mensuelles et seniors, cartes actives" />
          </div>
        </section>
        <FondsSolidarite debut={p.debut} fin={p.fin} />
        <CartesARenouveler />
      </>)}
    </section>
  );
}
