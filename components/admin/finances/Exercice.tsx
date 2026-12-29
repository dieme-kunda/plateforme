'use client';
// Exercice comptable : fonds de solidarité, cartes à renouveler, clôture d'un exercice.
// RPC : etat_fonds, cartes_a_renouveler, liste_exercices, clore_exercice.
import { telCsv, telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Chargement, exporterCsv, messageErreur, type R } from '../outils';
import { Tuile, eur2, dateFr } from './commun';

/** Fonds de solidarité : part de chaque cotisation (carte comprise), aides versées, solde, réserve. */
export function FondsSolidarite({ debut, fin }: { debut: string; fin: string }) {
  const sb = createClient();
  const [f, setF] = useState<R | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setF(null);
    sb.rpc('etat_fonds', { p_debut: debut, p_fin: fin }).then(({ data, error }) => { if (error) setErr(messageErreur(error)); else { setErr(''); setF(data as R); } });
  }, [sb, debut, fin]);
  if (err) return <p className="erreur" role="alert">{err}</p>;
  if (!f) return <Chargement texte="Calcul du fonds…" />;
  return (
    <section className="ad-pile" aria-labelledby="t-fonds">
      <h2 id="t-fonds" className="ad-h2">Fonds de solidarité</h2>
      <p className="small" style={{ margin: 0 }}>{Number(f.part_pct)} % de chaque cotisation, carte comprise, va au fonds. Les aides sont les dépenses validées de la catégorie « Aides ». {Number(f.reserve_pct)} % du solde reste en réserve.</p>
      <div className="fin-tuiles">
        <Tuile libelle="Entrées sur la période" valeur={eur2(f.entrees_periode)} detail={`Sur ${eur2(f.cotisations_periode)} de cotisations`} />
        <Tuile libelle="Aides versées sur la période" valeur={eur2(f.aides_periode)} />
        <Tuile libelle="Solde du fonds" valeur={eur2(f.solde)} ton={Number(f.solde) < 0 ? 'err' : 'ok'} detail={`Depuis la création : ${eur2(f.entrees_total)} entrés, ${eur2(f.aides_total)} versés`} />
        {/* tresorerie (P20-1) : même nombre que « Disponible pour des projets » du Fonds d'avenir (prêts en cours et accords déduits) */}
        <Tuile libelle="Disponible pour des aides (aujourd’hui)" valeur={eur2(f.disponible_aujourdhui ?? f.disponible)}
          detail={f.avenir ? `Réserve gardée ${eur2(f.reserve)} · prêté en cours ${eur2(f.avenir.encours_prete)} · accordé non versé ${eur2(f.avenir.engage)}${Number(f.avenir.dons) ? ` · dons au Fonds d’avenir ${eur2(f.avenir.dons)}` : ''}` : `Réserve gardée : ${eur2(f.reserve)}`} />
      </div>
    </section>
  );
}

/** Cartes de l'année qui expirent le 31 décembre sans renouvellement, avec la date des rappels vus. */
export function CartesARenouveler() {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const annee = new Date().getFullYear();
  useEffect(() => { sb.rpc('cartes_a_renouveler', { p_annee: annee }).then(({ data, error }) => setListe(error ? [] : ((data as R[]) ?? []))); }, [sb, annee]);
  if (!liste) return null;
  const mois = new Date().getMonth() + 1;
  const exporter = () => exporterCsv(`cartes-a-renouveler-${annee}.csv`, ['Nom', 'Numéro', 'Téléphone', 'Fin de carte', 'Rappel du 1er octobre vu le', 'Rappel du 1er décembre vu le'],
    liste.map((x) => [x.nom, x.numero ?? '', telCsv(x.telephone), dateFr(x.fin), x.rappel_octobre ? dateFr(x.rappel_octobre) : '', x.rappel_decembre ? dateFr(x.rappel_decembre) : '']));
  return (
    <section className="ad-pile" aria-labelledby="t-renouv">
      <h2 id="t-renouv" className="ad-h2">Cartes à renouveler pour {annee + 1}</h2>
      <p className="small" style={{ margin: 0 }}>
        {liste.length ? `${liste.length} carte${liste.length > 1 ? 's expirent' : ' expire'} le 31 décembre ${annee} sans avoir été renouvelée${liste.length > 1 ? 's' : ''}.` : `Aucune carte n’expire le 31 décembre ${annee}.`}
        {' '}{mois >= 10 ? 'Chaque membre voit un rappel dans son espace ; la date à laquelle il l’a vu est gardée.' : 'Les rappels apparaissent dans l’espace des membres à partir du 1er octobre.'} Il n’y a pas de délai après le 31 décembre.
      </p>
      {liste.length > 0 && (
        <div className="fin-entete" style={{ justifyContent: 'flex-start', gap: 8 }}>
          <button className="btn o sm" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert}>{ouvert ? 'Masquer la liste' : 'Voir la liste'}</button>
          <button className="btn o sm" onClick={exporter}>Exporter pour le tableur</button>
        </div>)}
      {ouvert && (
        <ul className="fin-liste" style={{ margin: 0, paddingLeft: 18 }}>
          {liste.map((x) => <li key={x.id}>{x.nom}{x.numero ? ` (${x.numero})` : ''}{x.telephone ? ` · ${telLisible(x.telephone)}` : ''} · rappels vus : {[x.rappel_octobre && `1er octobre le ${dateFr(x.rappel_octobre)}`, x.rappel_decembre && `1er décembre le ${dateFr(x.rappel_decembre)}`].filter(Boolean).join(', ') || 'aucun'}</li>)}
        </ul>)}
    </section>
  );
}

/** Exercices : en cours, clos ; clôture par la trésorerie ou la présidence (fin1) après la dernière journée. */
export function Exercices() {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const [confirme, setConfirme] = useState<number | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('liste_exercices');
    setListe(error ? [] : ((data as R[]) ?? []));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const clore = async (id: number) => {
    setMsg(null);
    const { error } = await sb.rpc('clore_exercice', { p_id: id });
    setConfirme(null);
    if (error) return setMsg({ t: messageErreur(error), ok: false });
    setMsg({ t: 'Exercice clos : plus aucune écriture ne peut y être ajoutée ni modifiée.', ok: true }); await charger();
  };
  if (!liste) return null;
  return (
    <section className="panneau" style={{ display: 'grid', gap: 10 }} aria-labelledby="t-exercices">
      <h3 id="t-exercices" style={{ margin: 0 }}>Exercices comptables</h3>
      <p className="small" style={{ margin: 0 }}>L’exercice se termine le 31 décembre. Une fois clos, il est verrouillé : on corrige par une nouvelle écriture sur l’exercice en cours.</p>
      {msg && <p className={msg.ok ? 'succes' : 'erreur'} role="status">{msg.t}</p>}
      {liste.map((e) => (
        <div key={e.id} style={{ display: 'grid', gap: 6 }}>
          <p style={{ margin: 0 }}><b>{e.libelle}</b>, du {fmtDate(e.debut, { dateStyle: 'long' })} au {fmtDate(e.fin, { dateStyle: 'long' })} · {e.clos_le ? `clos le ${fmtDate(e.clos_le, { dateStyle: 'long' })}` : e.en_cours ? 'en cours' : 'terminé, à clore'}</p>
          {!e.clos_le && !e.en_cours && (confirme === e.id ? (
            <div className="fa-confirmer">
              <p>Clore l’{e.libelle.toLowerCase()} ? Plus rien ne pourra y être ajouté ni modifié. Les espèces et chèques doivent déjà être déposés en banque.</p>
              <div className="fin-entete" style={{ justifyContent: 'flex-start', gap: 8 }}>
                <button className="btn sm" onClick={() => clore(e.id)}>Oui, clore l’exercice</button>
                <button className="btn o sm" onClick={() => setConfirme(null)}>Annuler</button>
              </div>
            </div>) : <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setConfirme(e.id)}>Clore cet exercice</button>)}
        </div>))}
    </section>
  );
}
