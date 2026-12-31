'use client';
// Rapport pour l'assemblée générale : imprimable (PDF), projetable (plein écran), exportable (tableur).
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { usePolesCouleurs } from '@/components/activites/commun';
import TalentsAG from '@/components/talents/TalentsAG'; // coups_de_main : « Talents » (compteur sans nom)
import { Chargement, Ico, aujourdhui, eur, exporterCsv, messageErreur, type R } from '../outils';
import {
  BarreH, BarresMois, exerciceDe, C_DEPENSES, C_RECETTES, ChoixPeriode, Donut, Tuile, cents, couleurCategorie, couleurObjet, dateFr, eur2, infoPole, libCategorie, libMois, libObjet, libPeriode, montantCsv, usePeriode, type Part,
} from './commun';

const trier = (o?: Record<string, number>) => Object.entries(o ?? {}).map(([k, v]) => [k, Number(v)] as [string, number]).sort((a, b) => b[1] - a[1]);

export default function AssembleeGenerale() {
  const sb = createClient();
  const poles = usePolesCouleurs();
  // pendant l'exercice 1, il n'y a pas encore d'exercice précédent
  const [p, setP] = usePeriode(exerciceDe(aujourdhui()).premier ? 'annee' : 'annee_prec', false);
  const [r, setR] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const zone = useRef<HTMLDivElement>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('rapport_ag', { p_debut: p.debut, p_fin: p.fin });
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setR(data as R);
  }, [sb, p.debut, p.fin]);
  useEffect(() => { setR(null); charger(); }, [charger]);

  const parts = (o: Record<string, number> | undefined, lib: (k: string) => string, coul: (k: string) => string): Part[] =>
    Object.entries(o ?? {}).map(([k, v]) => ({ cle: k, libelle: lib(k), valeur: Number(v), couleur: coul(k) }));
  const produits = trier(r?.produits_par_compte), charges = trier(r?.charges_par_compte);
  const totP = produits.reduce((s, [, v]) => s + v, 0), totC = charges.reduce((s, [, v]) => s + v, 0);
  const maxCR = Math.max(1, ...produits.map(([, v]) => v), ...charges.map(([, v]) => v));
  const eq = r?.equilibre ?? {};
  const equilibre = cents(eq.debit) === cents(eq.credit);
  const actPole = trier(r?.activites?.par_pole);
  const demandes = Object.entries((r?.demandes as Record<string, R>) ?? {}).sort((a, b) => Number(b[1].total) - Number(a[1].total));
  const resultat = Number(r?.resultat ?? 0);
  // (bureau_releve, P01b-9) exercice pas encore clos : chiffres provisoires, trésorerie arrêtée à aujourd'hui (pas au 31/12 à venir)
  const provisoire = p.fin >= aujourdhui();
  const auTresorerie = (au?: string) => (au && au > aujourdhui() ? aujourdhui() : au);

  const pleinEcran = () => { const z = zone.current; if (!z) return; if (document.fullscreenElement) document.exitFullscreen(); else z.requestFullscreen?.().catch(() => {}); };
  const exporter = () => {
    if (!r) return;
    const L: any[][] = [];
    const ajout = (s: string, rub: string, v: any, m = true) => L.push([s, rub, m ? montantCsv(v) : String(v ?? '')]);
    ajout('Période', 'Du', dateFr(p.debut), false); ajout('Période', 'Au', dateFr(p.fin), false);
    ajout('Chiffres clés', 'Recettes encaissées', r.recettes); ajout('Chiffres clés', 'Remboursements', r.remboursements);
    ajout('Chiffres clés', 'Recettes nettes', r.recettes_nettes); ajout('Chiffres clés', 'Dépenses validées', r.depenses); ajout('Chiffres clés', 'Résultat', r.resultat);
    ajout('Chiffres clés', 'Nombre de reçus', r.nb_recus, false);
    ajout('Contrôle', 'Total débit', eq.debit); ajout('Contrôle', 'Total crédit', eq.credit); ajout('Contrôle', 'Équilibré', equilibre ? 'oui' : 'NON', false);
    for (const [k, v] of produits) ajout('Produits par compte', k, v);
    for (const [k, v] of charges) ajout('Charges par compte', k, v);
    for (const [k, v] of trier(r.par_objet)) ajout('Recettes par objet', libObjet(k), v);
    for (const [k, v] of trier(r.recettes_par_pole)) ajout('Recettes par pôle', infoPole(poles, k).nom, v);
    for (const [k, v] of trier(r.depenses_par_categorie)) ajout('Dépenses par catégorie', libCategorie(k), v);
    for (const [k, v] of trier(r.depenses_par_pole)) ajout('Dépenses par pôle', infoPole(poles, k).nom, v);
    for (const m of (r.par_mois as R[]) ?? []) { ajout('Par mois · recettes nettes', libMois(m.mois, true), m.recettes); ajout('Par mois · dépenses', libMois(m.mois, true), m.depenses); }
    for (const [k, l] of [['inscrits', 'Membres inscrits'], ['nouveaux_sur_periode', 'Nouveaux sur la période'], ['cartes_actives', 'Cartes actives'], ['cotisants', 'Cotisants'], ['seniors', 'Seniors']]) ajout('Membres', l, r.membres?.[k] ?? 0, false);
    ajout('Activités', 'Nombre', r.activites?.nombre ?? 0, false); ajout('Activités', 'Participants inscrits', r.activites?.participants ?? 0, false); ajout('Activités', 'Présents', r.activites?.presents ?? 0, false);
    for (const [k, v] of actPole) ajout('Activités par pôle', infoPole(poles, k).nom, v, false);
    for (const [k, v] of demandes) { ajout('Demandes par pôle · total', infoPole(poles, k).nom, v.total, false); ajout('Demandes par pôle · résolues', infoPole(poles, k).nom, v.resolues, false); }
    ajout('Trésorerie', 'Espèces à déposer', r.a_deposer?.especes); ajout('Trésorerie', 'Chèques à déposer', r.a_deposer?.cheques);
    // tresorerie (P20-7) : position de trésorerie, fonds, engagements
    const tr = r.tresorerie ?? {}, fs = r.fonds?.solidarite ?? {}, fa = r.fonds?.avenir ?? {}, en = r.engagements ?? {};
    ajout('Trésorerie', `Banque (512) au ${dateFr(tr.au)}`, tr.banque); ajout('Trésorerie', 'Caisse (530)', tr.caisse); ajout('Trésorerie', 'Chèques à encaisser (511)', tr.cheques);
    const ND = 'Fonds d’avenir : engagements et prêts — non détaillé (moins de 3 dossiers)';
    ajout('Trésorerie', 'Chez HelloAsso (467)', tr.helloasso);
    if (tr.fonds_avenir_non_detaille) ajout('Trésorerie', ND, 'non détaillé', false); else ajout('Trésorerie', 'Prêts du Fonds d’avenir en cours (2748)', tr.prets_en_cours);
    ajout('Fonds de solidarité', 'Entrées sur l’exercice', fs.entrees_periode); ajout('Fonds de solidarité', 'Aides versées', fs.aides_periode);
    ajout('Fonds de solidarité', 'Solde', fs.solde); ajout('Fonds de solidarité', 'Réserve', fs.reserve);
    ajout('Fonds de solidarité', 'Familles aidées', fs.familles_aidees_masque ? 'moins de 3' : fs.familles_aidees ?? 0, false);
    ajout('Fonds d’avenir', 'Dossiers déposés', fa.deposes ?? 0, false); ajout('Fonds d’avenir', 'Dossiers accordés', fa.accordes ?? 0, false);
    if (!fa.montants_masques) { ajout('Fonds d’avenir', 'Part donnée versée', fa.aide_versee); ajout('Fonds d’avenir', 'Part prêtée versée', fa.pret_verse); ajout('Fonds d’avenir', 'Remboursé', fa.rembourse); }
    if (fa.abandons != null) ajout('Fonds d’avenir', 'Dettes abandonnées (nombre)', fa.abandons, false);
    ajout('Fonds d’avenir', 'Aides à un dirigeant (nombre)', fa.dirigeants ?? 0, false);
    ajout('Engagements', 'Dépenses en attente d’accord', en.depenses_en_attente?.total); ajout('Engagements', 'Remboursements en attente', en.remboursements_en_attente?.total);
    if (en.fonds_avenir_non_detaille) ajout('Engagements', ND, 'non détaillé', false);
    else { ajout('Engagements', 'Versements du Fonds préparés', en.versements_prepares?.total); ajout('Engagements', 'Fonds d’avenir : accordé, pas encore versé', en.avenir_accorde_non_verse); }
    ajout('Engagements', 'Sorties de cagnotte en attente', en.sorties_cagnotte_en_attente?.total);
    exporterCsv(`rapport-ag-dieme-kunda-${p.debut}-${p.fin}.csv`, ['Section', 'Rubrique', 'Valeur'], L);
  };

  return (
    <section className="ad-pile" aria-label="Assemblée générale">
      <div className="fin-entete fin-non-imprime">
        <ChoixPeriode p={p} changer={setP} sansMois />
      </div>
      <div className="fin-ag-actions fin-non-imprime">
        <button className="btn xl" disabled={!r} onClick={() => window.print()}><Ico n="imprimer" /> Imprimer / PDF</button>
        <button className="btn o" disabled={!r} onClick={pleinEcran}><Ico n="tableau" /> Projeter en plein écran</button>
        <button className="btn o" disabled={!r} onClick={exporter}><Ico n="export" /> Exporter les données (tableur)</button>
      </div>
      <p className="erreur" role="alert">{err}</p>
      {!r ? (!err && <Chargement texte="Préparation du rapport…" />) : (
        <div className="fin-ag" ref={zone}>
          <header className="fin-ag-tete">
            <img src="/img/monogramme.png" alt="" />
            <div>
              <p className="lab">Organisation familiale Diémé Kunda</p>
              <h2>Rapport financier de l’assemblée générale</h2>
              <p>Exercice {libPeriode(p)} · établi le {fmtDate(new Date(), { dateStyle: 'long' })}</p>
              {provisoire && <p className="fin-ag-provisoire"><b>Provisoire :</b> l’exercice n’est pas clos. Les chiffres seront arrêtés à la clôture{p.fin ? ` du ${dateFr(p.fin)}` : ''}.</p>}
            </div>
          </header>

          <section className="fin-ag-bloc">
            <h3>Les chiffres clés</h3>
            <div className="fin-tuiles">
              <Tuile libelle="Recettes nettes" valeur={eur(r.recettes_nettes)} detail={`${r.nb_recus} reçus${Number(r.remboursements) ? ` · ${eur(r.remboursements)} remboursés` : ''}`} />
              <Tuile libelle="Dépenses" valeur={eur(r.depenses)} />
              <Tuile libelle={provisoire ? 'Résultat provisoire (exercice en cours)' : 'Résultat de l’exercice'} valeur={eur(resultat)} ton={resultat < 0 ? 'err' : 'ok'} detail={`${resultat < 0 ? 'Déficit' : 'Excédent'}${Number(r.ecarts?.depots ?? 0) ? `, écarts de dépôt inclus (${eur(r.ecarts.depots)})` : ''}`} />
              <Tuile libelle="Cartes actives" valeur={String(r.membres?.cartes_actives ?? 0)} detail={`${r.membres?.nouveaux_sur_periode ?? 0} nouveaux membres`} />
              <Tuile libelle="Activités" valeur={String(r.activites?.nombre ?? 0)} detail={`${r.activites?.participants ?? 0} participants · ${r.activites?.presents ?? 0} présents`} />
            </div>
            <p className={equilibre ? 'fin-ok' : 'fin-alerte petite'}><Ico n={equilibre ? 'ok' : 'alerte'} taille={22} />
              <span>{equilibre ? `Comptes contrôlés : débit = crédit = ${eur2(eq.debit ?? 0)}.` : `Contrôle : débit ${eur2(eq.debit ?? 0)} ≠ crédit ${eur2(eq.credit ?? 0)}. À corriger avant présentation.`}</span></p>
          </section>

          <section className="fin-ag-bloc">
            <h3>Compte de résultat simplifié</h3>
            <div className="fin-cr">
              <div>
                <h4>Produits</h4>
                {!produits.length ? <p className="muted">Aucun produit.</p> : <ul className="fin-barresh">{produits.map(([k, v]) => <BarreH key={k} libelle={k} valeur={v} max={maxCR} couleur={C_RECETTES} droite={eur2(v)} />)}</ul>}
                <p className="fin-cr-total"><span>Total des produits</span><b>{eur2(totP)}</b></p>
              </div>
              <div>
                <h4>Charges</h4>
                {!charges.length ? <p className="muted">Aucune charge.</p> : <ul className="fin-barresh">{charges.map(([k, v]) => <BarreH key={k} libelle={k} valeur={v} max={maxCR} couleur={C_DEPENSES} droite={eur2(v)} />)}</ul>}
                <p className="fin-cr-total"><span>Total des charges</span><b>{eur2(totC)}</b></p>
              </div>
            </div>
            <p className={`fin-cr-resultat ${totP - totC < 0 ? 'err' : 'ok'}`}><span>Résultat (produits − charges)</span><b>{eur2(totP - totC)}</b></p>
            <p className="small">Les écarts de caisse éventuels figurent en 658 (charges diverses) ou 758 (produits divers).</p>
          </section>

          <section className="fin-ag-bloc fin-saut">
            <h3>En images</h3>
            <div className="fin-graphs">
              <BarresMois titre="Recettes et dépenses par mois" mois={(r.par_mois as R[]) ?? []} />
              <Donut titre="D’où viennent les recettes" parts={parts(r.par_objet, libObjet, couleurObjet)} centre="recettes nettes" />
              <Donut titre="Recettes par pôle" parts={parts(r.recettes_par_pole, (k) => infoPole(poles, k).nom, (k) => infoPole(poles, k).couleur)} centre="recettes nettes" />
              <Donut titre="Où va l’argent" parts={parts(r.depenses_par_categorie, libCategorie, couleurCategorie)} centre="dépenses" vide="Aucune dépense validée." />
            </div>
            <table className="table fin-imprime-seul">
              <thead><tr><th>Mois</th><th className="num">Recettes nettes</th><th className="num">Dépenses</th><th className="num">Résultat</th></tr></thead>
              <tbody>{((r.par_mois as R[]) ?? []).map((m) => <tr key={m.mois}><td>{libMois(m.mois, true)}</td><td className="num">{eur2(m.recettes)}</td><td className="num">{eur2(m.depenses)}</td><td className="num">{eur2(Number(m.recettes) - Number(m.depenses))}</td></tr>)}</tbody>
            </table>
          </section>

          <section className="fin-ag-bloc fin-saut">
            <h3>La vie de la famille</h3>
            <div className="fin-tuiles">
              <Tuile libelle="Membres inscrits" valeur={String(r.membres?.inscrits ?? 0)} />
              <Tuile libelle="Nouveaux sur l’exercice" valeur={String(r.membres?.nouveaux_sur_periode ?? 0)} />
              <Tuile libelle="Cotisants" valeur={String(r.membres?.cotisants ?? 0)} />
              <Tuile libelle="Seniors" valeur={String(r.membres?.seniors ?? 0)} />
              <TalentsAG debut={p.debut} fin={p.fin} />
            </div>
            <div className="fin-cr">
              <div>
                <h4>Activités par pôle</h4>
                {!actPole.length ? <p className="muted">Aucune activité publiée.</p> : (
                  <ul className="fin-barresh">{actPole.map(([k, v]) => { const pl = infoPole(poles, k); return <BarreH key={k} libelle={pl.nom} valeur={v} max={Math.max(...actPole.map(([, x]) => x))} couleur={pl.couleur} droite={`${v}`} />; })}</ul>
                )}
              </div>
              <div>
                <h4>Demandes d’accompagnement par pôle</h4>
                {!demandes.length ? <p className="muted">Aucune demande.</p> : (
                  <table className="table">
                    <thead><tr><th>Pôle</th><th className="num">Reçues</th><th className="num">Résolues</th></tr></thead>
                    <tbody>{demandes.map(([k, v]) => <tr key={k}><td>{infoPole(poles, k).nom}</td><td className="num">{v.total}</td><td className="num">{v.resolues}</td></tr>)}</tbody>
                  </table>
                )}
              </div>
            </div>
          </section>

          {/* tresorerie (P20-7) : les fonds (jamais de nom ni de ligne par dossier), la trésorerie, les engagements */}
          {r.fonds && (
            <section className="fin-ag-bloc fin-saut">
              <h3>Les fonds de la famille</h3>
              <h4>Fonds de solidarité</h4>
              <p className="small">{Number(r.fonds.solidarite.part_pct)} % de chaque cotisation (carte comprise) ; {Number(r.fonds.solidarite.reserve_pct)} % du solde reste en réserve pour les épreuves.</p>
              <div className="fin-tuiles">
                <Tuile libelle="Entrées sur l’exercice" valeur={eur(r.fonds.solidarite.entrees_periode)} />
                <Tuile libelle="Aides versées" valeur={eur(r.fonds.solidarite.aides_periode)} detail={r.fonds.solidarite.familles_aidees_masque ? 'Moins de 3 familles aidées' : `${r.fonds.solidarite.familles_aidees ?? 0} familles aidées`} />
                <Tuile libelle="Solde du fonds" valeur={eur(r.fonds.solidarite.solde)} detail={`Dont réserve ${eur(r.fonds.solidarite.reserve)}`} />
              </div>
              <h4>Fonds d’avenir</h4>
              <div className="fin-tuiles">
                <Tuile libelle="Dossiers" valeur={String(r.fonds.avenir.deposes ?? 0)} detail={`déposés · ${r.fonds.avenir.accordes ?? 0} accordé(s)${Number(r.fonds.avenir.deports) ? ` · ${r.fonds.avenir.deports} déport(s)` : ''}`} />
                {r.fonds.avenir.montants_masques
                  ? <Tuile libelle="Montants" valeur="Non détaillés" detail="Moins de 3 dossiers : les montants du Fonds d’avenir (prêts, versements, engagements, dette abandonnée) ne sont détaillés nulle part dans ce rapport, pour qu’aucune somme individuelle ne se lise." />
                  : <>
                    <Tuile libelle="Versé aux prestataires" valeur={eur(Number(r.fonds.avenir.aide_versee ?? 0) + Number(r.fonds.avenir.pret_verse ?? 0))} detail={`Dont prêté ${eur(r.fonds.avenir.pret_verse)}`} />
                    <Tuile libelle="Rendu par les bénéficiaires" valeur={eur(r.fonds.avenir.rembourse)} />
                  </>}
                <Tuile libelle="Aides à un dirigeant" valeur={String(r.fonds.avenir.dirigeants ?? 0)} detail="Exigé par le cadre du fonds" />
                {Number(r.fonds.avenir.abandons) > 0 && <Tuile libelle="Dettes abandonnées par le bureau" valeur={String(r.fonds.avenir.abandons)} detail="En charge (654)" />}
              </div>
            </section>)}
          {r.tresorerie && (
            <section className="fin-ag-bloc">
              <h3>Position de trésorerie au {dateFr(auTresorerie(r.tresorerie.au))}</h3>
              <table className="table">
                <tbody>
                  <tr><td>Banque (512)</td><td className="num">{eur2(r.tresorerie.banque)}</td></tr>
                  <tr><td>Caisse (530)</td><td className="num">{eur2(r.tresorerie.caisse)}</td></tr>
                  <tr><td>Chèques à encaisser (511)</td><td className="num">{eur2(r.tresorerie.cheques)}</td></tr>
                  <tr><td>Chez HelloAsso, pas encore versé (467)</td><td className="num">{eur2(r.tresorerie.helloasso)}</td></tr>
                  {r.tresorerie.fonds_avenir_non_detaille
                    ? <tr><td colSpan={2}>Fonds d’avenir : engagements et prêts — non détaillé (moins de 3 dossiers)</td></tr>
                    : <tr><td>Prêts du Fonds d’avenir en cours (2748)</td><td className="num">{eur2(r.tresorerie.prets_en_cours)}</td></tr>}
                </tbody>
              </table>
              <p className="small">Soldes comptables (depuis le premier reçu). Le solde de la banque se contrôle au pointage du relevé.</p>
            </section>)}
          {r.engagements && (
            <section className="fin-ag-bloc">
              <h3>Engagements au {dateFr(r.engagements.au)}</h3>
              <table className="table">
                <tbody>
                  <tr><td>Dépenses proposées, en attente d’accord ({r.engagements.depenses_en_attente?.nombre ?? 0})</td><td className="num">{eur2(r.engagements.depenses_en_attente?.total)}</td></tr>
                  <tr><td>Remboursements en attente d’accord ({r.engagements.remboursements_en_attente?.nombre ?? 0})</td><td className="num">{eur2(r.engagements.remboursements_en_attente?.total)}</td></tr>
                  {r.engagements.fonds_avenir_non_detaille
                    ? <tr><td colSpan={2}>Fonds d’avenir : engagements et prêts — non détaillé (moins de 3 dossiers)</td></tr>
                    : <>
                      <tr><td>Versements du Fonds d’avenir préparés ({r.engagements.versements_prepares?.nombre ?? 0})</td><td className="num">{eur2(r.engagements.versements_prepares?.total)}</td></tr>
                      <tr><td>Fonds d’avenir : accordé, pas encore versé</td><td className="num">{eur2(r.engagements.avenir_accorde_non_verse)}</td></tr>
                    </>}
                  <tr><td>Sorties de cagnotte en attente ({r.engagements.sorties_cagnotte_en_attente?.nombre ?? 0})</td><td className="num">{eur2(r.engagements.sorties_cagnotte_en_attente?.total)}</td></tr>
                </tbody>
              </table>
            </section>)}

          <footer className="fin-ag-pied">
            <span>Diémé Kunda · rapport établi à partir du registre des reçus (aucun reçu n’est jamais effacé) et des dépenses validées.</span>
            <span>Signatures : le trésorier · le président</span>
          </footer>
        </div>
      )}
    </section>
  );
}
