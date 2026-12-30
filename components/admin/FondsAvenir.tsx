'use client';
// Commission du fonds d'avenir (commission restreinte, décision du président du 29/12 : présidence + trésorerie + membres
// désignés). Dossiers déposés, déclaration de liens et déport automatique, audition, vote (7 critères), décision écrite et
// motivée, CONTRAT signé par le bénéficiaire puis contresigné par la présidence, versement au prestataire en double
// validation, échéancier, remboursements et quittances, aménagements, médiation, mise en demeure, fin. Tous les documents
// s'impriment (A4 à la charte, PDF) depuis la fiche.
// RPC : avenir_tableau, avenir_tresorerie, avenir_commission_liste, designer_membre_commission_avenir, dossiers_avenir_commission,
//       dossier_avenir_detail, declarer_liens_avenir, changer_statut_avenir, voter_avenir, decider_avenir, avenir_contrat,
//       contresigner_contrat_avenir, preparer_versement_avenir, valider_versement_avenir, rembourser_avenir, repondre_amenagement_avenir,
//       ouvrir_mediation_avenir, clore_mediation_avenir, etablir_mise_en_demeure_avenir, etablir_pv_avenir, avenir_document,
//       avenir_declaration_imprimable, avenir_rapport_ag, avenir_piece_ouvrir, lever_conditions_avenir, ecarter_conditions_avenir,
//       contresigner_conditions_avenir.
import { telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Chargement, Feuille, Vide, exporterCsv, messageErreur, useAdmin, type R } from './outils';
import { placeArgent } from './finances/accords';
import ChoixMembre from './ChoixMembre';
import { CRITERES, LIENS, STATUTS_AIDE, euros, libForme, libPiece, libStatut, libType, nombre, resteACharge, simulerEcheancier, premiereMensualite, tonStatut, type Aide } from '@/components/avenir/commun';
import Contrat from '@/components/avenir/Contrat';
import { TITRES, ecrireAvenir } from '@/components/avenir/documents';
import { ouvrirDocument } from '@/components/bo/engagement/outils';
import '@/components/avenir/avenir.css';
import { confirmer } from '@/components/Confirmer';

const EN_COURS = ['depose', 'incomplet', 'instruction', 'audition', 'deliberation', 'reporte', 'contrat_a_signer', 'en_retard'];
const AVIS: [string, string][] = [['accord', 'Accord'], ['accord_partiel', 'Accord en partie'], ['reporte', 'Reporter'], ['refuse', 'Refus']];
const PRET_EN_COURS = ['en_remboursement', 'en_retard', 'suspendu', 'mediation'];

export default function FondsAvenir({ decide, ouvrirId }: { decide: boolean; ouvrirId?: string }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null>(null);
  const [tb, setTb] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [ouvert, setOuvert] = useState<string | null>(ouvrirId || null);
  // #avenir/<dossier> (Ma journée, notification « versement annulé ») : le dossier s'ouvre directement
  useEffect(() => { if (ouvrirId) setOuvert(ouvrirId); }, [ouvrirId]);
  const [vue, setVue] = useState<'dossiers' | 'commission' | 'tresorerie'>('dossiers');
  const charger = useCallback(async () => {
    const [a, b] = await Promise.all([sb.rpc('dossiers_avenir_commission'), sb.rpc('avenir_tableau')]);
    if (a.error) setErr(messageErreur(a.error)); else { setL((a.data ?? []) as R[]); setErr(''); }
    if (!b.error) setTb(b.data as R);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const enCours = (l ?? []).filter((d) => EN_COURS.includes(d.statut));
  const suivis = (l ?? []).filter((d) => !EN_COURS.includes(d.statut));
  return (
    <div className="ad-page">
      <header className="ad-titre"><div>
        <p className="lab">Commission de solidarité</p>
        <h1>Fonds d’avenir</h1>
        <p className="ad-sous">Les projets des membres : permis, études, logement, outil, activité, village. Une part donnée, une part prêtée à 0 %, versée directement au prestataire après la signature du contrat. La commission : la présidence, la trésorerie et les membres désignés par le président. Un membre se retire de tout dossier d’un proche (foyer, conjoint, parents, enfants, frères et sœurs, grands-parents) ou d’un dossier qu’il accompagne.</p>
      </div></header>
      {err && <p className="erreur" role="alert">{err}</p>}
      {tb && (
        <div className="av-chiffres" aria-label="Le fonds">
          <div><b>{euros(tb.disponible)}</b><span>Disponible pour des projets{Number(tb.dons_avenir) > 0 ? ` (dont ${euros(tb.dons_avenir)} de dons au fonds)` : ''}</span></div>
          <div><b>{euros(tb.engage)}</b><span>Engagé : accordé, pas encore versé (réservé)</span></div>
          <div><b>{euros(tb.encours_prete)}</b><span>Prêté, en cours de remboursement</span></div>
          <div><b>{euros(tb.plafond)}</b><span>Plafond d’une aide ({tb.plafond_pct} % du disponible)</span></div>
          <div><b>{euros(tb.reserve_epreuves)}</b><span>Réserve des épreuves (jamais utilisée ici)</span></div>
        </div>)}
      <div className="puces" role="tablist" aria-label="Rubrique">
        {([['dossiers', 'Dossiers'], ['commission', 'La commission'], ['tresorerie', 'Trésorerie du fonds']] as const).map(([k, t]) =>
          <button key={k} type="button" role="tab" className="puce-choix" aria-selected={vue === k} aria-pressed={vue === k} onClick={() => setVue(k)}>{t}</button>)}
      </div>
      {vue === 'commission' && <Commission />}
      {vue === 'tresorerie' && <Tresorerie />}
      {vue === 'dossiers' && (!l ? <Chargement /> : !l.length ? <Vide titre="Aucun dossier pour l’instant." texte="Les membres déposent leur dossier depuis leur espace, rubrique « Fonds d’avenir »." /> : (<>
        {enCours.length > 0 && <section><h2 className="ad-h2">À traiter ({enCours.length})</h2><ul className="mj-liste">{enCours.map((d) => <Ligne key={d.id} d={d} ouvrir={() => setOuvert(d.id)} />)}</ul></section>}
        {suivis.length > 0 && <section><h2 className="ad-h2">Décidés et suivis</h2><ul className="mj-liste">{suivis.map((d) => <Ligne key={d.id} d={d} ouvrir={() => setOuvert(d.id)} />)}</ul></section>}
      </>))}
      {ouvert && <Fiche id={ouvert} decide={decide} fermer={() => setOuvert(null)} recharger={charger} />}
    </div>
  );
}

function Ligne({ d, ouvrir }: { d: R; ouvrir: () => void }) {
  if (d.deport_moi) return <li><div className="mj-carte"><span className="mj-mot" style={{ fontSize: 22 }}>{d.numero} · Dossier confidentiel</span><span className="mj-sens">Vous êtes déporté de ce dossier : vous n’en voyez pas le contenu.</span><span className={`pastille ${tonStatut(d.statut)}`}>{libStatut(d.statut)}</span></div></li>;
  return (
    <li><button className="mj-carte" onClick={ouvrir}>
      <span className="mj-mot" style={{ fontSize: 22 }}>{d.numero} · {d.demandeur}</span>
      <span className="mj-sens">{libType(d.type)} · {d.titre}{d.beneficiaire ? ` (pour ${d.beneficiaire})` : ''} · {Number(d.montant_demande) > 0 ? `demandé ${euros(d.montant_demande)}` : euros(d.cout_total)}{d.date_limite ? ` · avant le ${fmtDate(d.date_limite, { dateStyle: 'short' })}` : ''}</span>
      <span className={`pastille ${tonStatut(d.statut)}`}>{libStatut(d.statut)}{['instruction', 'audition', 'deliberation', 'reporte'].includes(d.statut) ? ` · ${d.votes} vote${d.votes > 1 ? 's' : ''}` : ''}{d.amenagement_attente ? ' · demande d’aménagement' : ''}</span>
    </button></li>
  );
}

type Agir = (fn: string, args: R, ok: string) => Promise<boolean>;

function Fiche({ id, decide, fermer, recharger }: { id: string; decide: boolean; fermer: () => void; recharger: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [d, setD] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('dossier_avenir_detail', { p_id: id });
    if (error) setErr(messageErreur(error)); else setD(data as R);
  }, [sb, id]);
  useEffect(() => { charger(); }, [charger]);
  const agir: Agir = async (fn, args, ok) => {
    setEnvoi(true); setErr(''); setMsg('');
    const { error } = await sb.rpc(fn, args);
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return false; }
    setMsg(ok); charger(); recharger(); return true;
  };
  const ouvrirDoc = async (doc: R) => {
    const f = ouvrirDocument();
    if (doc.nature === 'contrat') {
      const r = await sb.rpc('avenir_contrat', { p_id: id });
      if (r.error) { f.w?.close(); return setErr(messageErreur(r.error)); }
      return ecrireAvenir(f, 'contrat', r.data as R);
    }
    const r = await sb.rpc('avenir_document', { p_doc: doc.id });
    if (r.error) { f.w?.close(); return setErr(messageErreur(r.error)); }
    ecrireAvenir(f, (r.data as R).nature, (r.data as R).donnees);
  };
  const ouvrirPiece = async (p: R) => {
    const r = await sb.rpc('avenir_piece_ouvrir', { p_piece: p.id });
    if (r.error) return setErr(messageErreur(r.error));
    const s = await sb.storage.from('avenir').createSignedUrl(String(r.data), 60);
    if (s.data?.signedUrl) window.open(s.data.signedUrl, '_blank', 'noopener');
  };

  if (d?.vue === 'deporte') return (
    <Feuille titre={`${d.numero} · Dossier confidentiel`} ouverte fermer={fermer}>
      <p className="fa-note" role="note"><span>Vous êtes déporté de ce dossier ({d.motif_deport_moi}). Vous ne participez ni à l’audition, ni au vote, ni aux signatures, et vous n’en voyez pas le contenu. Un autre membre de la commission vous remplace.</span></p>
    </Feuille>);

  const aides = (d?.aides ?? []) as Aide[];
  const place: string | null = d?.place ?? null;
  const decl = !!d?.ma_declaration?.signee;
  return (
    <Feuille titre={d ? `${d.numero} · ${d.demandeur}` : 'Dossier'} ouverte large fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p>{msg && <p className="succes" role="status">{msg}</p>}</>}>
      {!d ? <Chargement /> : (
        <div className="ad-pile">
          <p><span className={`pastille ${tonStatut(d.statut)}`}>{libStatut(d.statut)}</span> · déposé le {fmtDate(d.depose_le, { dateStyle: 'long' })} · {d.numero_membre}{d.ville ? ` · ${d.ville}` : ''}{d.autres_dossiers > 0 ? ` · ${d.autres_dossiers} autre(s) dossier(s)` : ''}{d.dirigeant ? ' · exerce une fonction de direction (signalé au rapport AG)' : ''}</p>
          <section className="av-carte">
            <div className="av-tete"><div><b>{d.titre}</b><span>{libType(d.type)}{d.beneficiaire ? ` · pour ${d.beneficiaire}${d.beneficiaire_mineur ? ' (mineur)' : ''}` : ''}</span></div></div>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.description}</p>
            <p style={{ margin: 0 }}>Coût : <b>{euros(d.cout_total)}</b>{Number(d.apport) > 0 ? ` · apport du membre : ${euros(d.apport)}` : ' · pas d’apport'} · reste à financer : <b>{euros(resteACharge(Number(d.cout_total), aides, Number(d.apport)))}</b> · demandé : <b>{d.montant_demande != null ? euros(d.montant_demande) : 'non indiqué'}</b>{d.forme_souhaitee ? ` (${libForme(d.forme_souhaitee)})` : ''}</p>
            {(() => { const r = resteACharge(Number(d.cout_total), aides, Number(d.apport)); const pl = Number(d.tableau?.plafond ?? 0);
              return pl > 0 && r > pl ? <p className="fa-note" role="note" style={{ margin: 0 }}><span>Le reste à financer vaut {(r / pl).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} fois le plafond du jour ({euros(pl)}) : un accord en partie ou d’autres aides sont à envisager.</span></p> : null; })()}
            {d.audition_tenue_le && <p className="small" style={{ margin: 0 }}>{d.sans_audition_motif ? `Pas d’audition : ${d.sans_audition_motif}` : `Audition tenue le ${fmtDate(d.audition_tenue_le, { dateStyle: 'long' })} · présents : ${d.audition_presents}`}</p>}
            {aides.length > 0 && <ul style={{ margin: 0 }}>{aides.map((a, i) => <li key={i}>{a.nom} : {STATUTS_AIDE.find(([k]) => k === a.statut)?.[1] ?? a.statut}{a.statut === 'obtenue' && a.montant ? ` (${euros(nombre(a.montant))})` : ''}</li>)}</ul>}
            {d.aides_explication && <p className="small" style={{ margin: 0 }}>Aides non demandées : « {d.aides_explication} »</p>}
            {(d.prestataire || d.devis_reference || d.date_limite) && <p style={{ margin: 0 }}>{d.prestataire ? `Prestataire : ${d.prestataire}` : ''}{d.devis_reference ? ` · ${d.devis_reference}` : ''}{d.date_limite ? ` · date limite : ${fmtDate(d.date_limite, { dateStyle: 'long' })}` : ''}</p>}
            {(d.pieces ?? []).length > 0 && <p style={{ margin: 0 }}>Pièces : {(d.pieces as R[]).map((p) => <span key={p.id} style={{ marginRight: 10 }}><button type="button" className="lien" onClick={() => ouvrirPiece(p)}>{libPiece(p.nature)}</button>{justifie(p)}</span>)}<span className="small">(chaque ouverture est notée au journal)</span></p>}
            {d.place && ['accorde', 'accorde_partiel', 'verse_partiel', 'verse', 'en_remboursement'].includes(d.statut) && <DeposerFacture d={d} recharger={charger} />}
            {(d.accompagnant || d.demande_numero) && <p className="small" style={{ margin: 0 }}>{d.demande_numero ? `Suite de la demande ${d.demande_numero}. ` : ''}{d.accompagnant ? `Accompagné par ${d.accompagnant} (déporté d’office, ne vote pas).` : ''}</p>}
            <p className="small" style={{ margin: 0 }}>Audition souhaitée : {d.audition_mode === 'famille' ? `en famille${d.famille_invitee ? ` (avec ${d.famille_invitee})` : ''}` : d.audition_mode === 'huis_clos' ? 'à huis clos' : 'en visio'}{d.telephone ? ` · tél. ${telLisible(d.telephone)}` : ''}</p>
          </section>

          {d.decision_a_confirmer && <Reprise d={d} envoi={envoi} agir={agir} />}
          {d.pilote && !d.decide_le && <Accompagnant d={d} envoi={envoi} agir={agir} />}
          {['depose', 'incomplet', 'instruction', 'audition', 'deliberation', 'reporte'].includes(d.statut) && !decl && <Declaration d={d} envoi={envoi} agir={agir} />}
          {decl && d.pilote && ['depose', 'incomplet', 'instruction'].includes(d.statut) && <Etude d={d} envoi={envoi} agir={agir} />}
          {decl && ['instruction', 'audition', 'reporte'].includes(d.statut) && !d.audition_tenue_le && <Audition d={d} envoi={envoi} agir={agir} />}
          {decl && d.audition_tenue_le && ['instruction', 'audition', 'deliberation', 'reporte'].includes(d.statut) && <Vote d={d} envoi={envoi} agir={agir} />}
          {decide && place && decl && d.audition_tenue_le && ['instruction', 'audition', 'deliberation', 'reporte'].includes(d.statut) && <Decision d={d} envoi={envoi} agir={agir} />}
          {d.decide_le && (
            <section className="av-decision">
              <p><b>Décision du {fmtDate(d.decide_le, { dateStyle: 'long' })} : {libStatut(d.decision ?? d.statut)}</b></p>
              {Number(d.montant_aide) > 0 && <p>Part donnée : {euros(d.montant_aide)}</p>}
              {Number(d.montant_pret) > 0 && <p>Part prêtée à 0 % : {euros(d.montant_pret)} sur {d.duree_mois} mois (≈ {euros(simulerEcheancier(Number(d.montant_pret), d.duree_mois).m)} par mois), {premiereMensualite(d.differe_mois)}</p>}
              {d.motifs && <p>Motifs : {d.motifs}</p>}
              {d.conditions && <p>Conditions : {d.conditions}</p>}
              {d.conditions_suspensives && <p>Condition suspensive : {d.conditions_suspensives}{d.conditions_avant ? `, avant le ${fmtDate(d.conditions_avant, { dateStyle: 'long' })}` : ''} · {d.conditions_levees_le ? `${d.conditions_issue === 'ecartee' ? 'écartée' : 'levée'} le ${fmtDate(d.conditions_levees_le, { dateStyle: 'short' })} (${d.conditions_justificatif})${d.conditions_contresigne_par_nom ? ` — ${d.conditions_levees_par_nom ?? '—'} et ${d.conditions_contresigne_par_nom}` : ''}` : 'pas encore levée'}</p>}
              <details><summary>Les votes ({(d.votes ?? []).filter((v: R) => !v.deport).length}) et les déports</summary>
                {(d.votes ?? []).map((v: R, i: number) => <div key={i} className="av-vote"><b>{v.votant}</b><span>{v.deport ? v.commentaire : `${AVIS.find(([k]) => k === v.avis)?.[1] ?? '—'} · ${v.total}/100${v.commentaire ? ` · « ${v.commentaire} »` : ''}${v.avis && v.compte === false ? ' · ne compte pas (hors commission au moment du vote)' : ''}`}</span></div>)}
              </details>
            </section>)}
          {place && ['contrat_a_signer', 'accorde', 'accorde_partiel'].includes(d.statut) && !d.decision_a_confirmer && !(d.versements ?? []).some((v: R) => v.valide_le && !v.annule_le) && <Clore d={d} envoi={envoi} agir={agir} />}
          {place && d.conditions_suspensives && !d.conditions_levees_le && ['contrat_a_signer', 'accorde', 'accorde_partiel'].includes(d.statut) && <Conditions d={d} envoi={envoi} agir={agir} />}
          {d.contrat && <Contrat dossierId={d.id} role={place === 'presidence' ? 'presidence' : 'lecture'} fini={() => { charger(); recharger(); }} />}
          {decide && place && ['accorde', 'accorde_partiel', 'verse_partiel', 'verse', 'en_remboursement'].includes(d.statut) && ((d.contrat?.contresigne_le && (!d.conditions_suspensives || d.conditions_levees_le)) || (d.versements ?? []).some((v: R) => !v.valide_le && !v.annule_le)) && <Versements d={d} envoi={envoi} agir={agir} />}
          {Number(d.montant_pret) > 0 && (d.echeances ?? []).length > 0 && <Remboursements d={d} decide={decide} place={place} envoi={envoi} agir={agir} />}
          {d.decide_le && <Documents d={d} ouvrir={ouvrirDoc} envoi={envoi} agir={agir} />}
        </div>)}
    </Feuille>
  );
}

/** Décision d'avant la mise à jour (sans contrat, parfois signée par une personne qui n'est plus habilitée) : confirmer ou refaire.
 *  Confirmer exige le quorum (3 au moins) des votes VALIDES : membres de la commission AU MOMENT DU VOTE, hors déport ; sinon seul « refaire ».
 *  Une condition « avant versement » écrite en texte libre devient TOUJOURS une condition suspensive à lever (7e passage : plus de
 *  « pas de condition » ; si elle n'a plus lieu d'être, elle est écartée ensuite par la présidence ET la trésorerie). */
function Reprise({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [motif, setMotif] = useState('');
  const [cond, setCond] = useState(''); const [avant, setAvant] = useState('');
  const vv = d.votes_valides ?? {};
  const valides = Number(vv.valides ?? 0), quorum = Number(vv.quorum ?? 3), horsCom = Number(vv.hors_commission ?? 0);
  const quorumOk = valides >= quorum;
  const majoriteOk = Number(vv.pour ?? 0) > Number(vv.refus ?? 0) && Number(vv.pour ?? 0) > Number(vv.report ?? 0);
  const condOk = !d.condition_dans_texte || (cond.trim().length >= 5 && !!avant);
  const nbVersements = (d.versements ?? []).filter((v: R) => !v.valide_le && !v.annule_le).length;
  const args: R = { p_id: d.id };
  if (cond.trim()) { args.p_conditions_suspensives = cond.trim(); args.p_conditions_avant = avant || null; }
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Décision d’avant la mise à jour : à confirmer ou à refaire</h3>
      <p style={{ margin: 0 }}>Signée par {d.decide_par_nom ?? '—'}{d.decide_le ? ` le ${fmtDate(d.decide_le, { dateStyle: 'long' })}` : ''}{d.decide_par_habilite === false ? <b className="erreur"> — cette personne n’est pas habilitée à signer une décision du fonds.</b> : ''}. Part donnée {euros(d.montant_aide)}, part prêtée {euros(d.montant_pret)}. Aucun contrat n’existe encore.</p>
      <p style={{ margin: 0 }} className={quorumOk && majoriteOk ? '' : 'erreur'}>
        <b>Votes valides : {valides}/{quorum}</b> (membres de la commission au moment du vote, hors déport){horsCom > 0 ? ` ; ${horsCom} vote(s) de personnes hors commission ne comptent pas` : ''}.
        {' '}{!quorumOk ? 'Quorum non atteint : cette décision ne peut pas être confirmée, refaites-la (retour au vote).' : !majoriteOk ? 'La décision ne suit pas la majorité des votes valides : refaites-la.' : 'Le quorum est atteint.'}
      </p>
      {!d.place ? <p className="small" style={{ margin: 0 }}>Le président ou la trésorière confirme ou refait la décision.</p> : (<>
        {quorumOk && majoriteOk && d.condition_dans_texte && (
          <div className="ad-pile">
            <p style={{ margin: 0 }}>La décision pose une condition avant versement : « {d.conditions} ». Reportez-la comme condition à lever (avec sa date limite) : aucun versement ne sera possible avant sa levée, avec justificatif.</p>
            <label className="champ"><span>Condition à lever avant tout versement</span><input className="input" value={cond} maxLength={600} onChange={(e) => setCond(e.target.value)} placeholder="Ex. accord écrit d’Initiative France ou de la banque" /></label>
            <label className="champ"><span>Au plus tard le</span><input className="input" type="date" value={avant} onChange={(e) => setAvant(e.target.value)} /></label>
            <p className="small" style={{ margin: 0 }}>Si cette condition n’a plus lieu d’être, reportez-la quand même : elle pourra ensuite être écartée, avec un motif écrit, par la présidence et la trésorerie (deux signatures).</p>
          </div>)}
        <button className="btn" disabled={envoi || !quorumOk || !majoriteOk || !condOk} title={!quorumOk ? `Votes valides ${valides}/${quorum}` : undefined}
          onClick={() => agir('confirmer_decision_avenir', args, `Décision confirmée : le contrat est prêt à signer dans l’espace du demandeur.${nbVersements ? ` ${nbVersements} versement(s) préparé(s) sans contrat ont été annulés ; la trésorerie est prévenue.` : ''}`)}>
          Confirmer la décision (le contrat est préparé{nbVersements ? `, ${nbVersements} versement(s) préparé(s) annulé(s)` : ''})</button>
        <label className="champ"><span>Ou la refaire (motif)</span><input className="input" value={motif} maxLength={300} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. quorum non atteint ; décision signée par une personne non habilitée" /></label>
        <button className={quorumOk && majoriteOk ? 'btn o sm' : 'btn sm'} disabled={envoi || motif.trim().length < 10} onClick={() => agir('refaire_decision_avenir', { p_id: d.id, p_motif: motif }, 'Le dossier revient au vote de la commission ; les versements préparés sont annulés.')}>Refaire la décision</button>
      </>)}
    </section>
  );
}

/** Noter le membre qui a aidé à préparer le dossier : il est déporté d'office (il lit seulement avec l'accord du demandeur). */
function Accompagnant({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [m, setM] = useState<R | null>(null);
  return (
    <details className="panneau"><summary>{d.accompagnant ? `Accompagnant : ${d.accompagnant}` : 'Noter l’accompagnant du dossier'}</summary>
      <div className="ad-pile" style={{ marginTop: 8 }}>
        <ChoixMembre valeur={m} changer={setM} libelle="Le membre qui a aidé à préparer ce dossier" aide="Il est déporté d’office : il ne vote pas et ne signe rien pour ce dossier." />
        <button className="btn o sm" disabled={envoi || !m} onClick={() => m && agir('noter_accompagnant_avenir', { p_id: d.id, p_profil: m.id }, 'Accompagnant noté (déporté d’office).')}>Noter l’accompagnant</button>
      </div>
    </details>
  );
}

/** Clore un accord qui ne sera pas utilisé (aucun versement) : libère le montant réservé. */
function Clore({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [motif, setMotif] = useState('');
  return (
    <details className="panneau"><summary>Clore cet accord (le montant réservé est libéré)</summary>
      <div className="ad-pile" style={{ marginTop: 8 }}>
        <label className="champ"><span>Pourquoi</span><input className="input" value={motif} maxLength={1000} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. condition non remplie ; projet abandonné" /></label>
        <button className="btn o sm" disabled={envoi || motif.trim().length < 10} onClick={async () => (await confirmer({ question: 'Clore cet accord ?', detail: 'Rien ne sera versé ; le contrat est annulé et le montant réservé redevient disponible.', oui: 'Clore l’accord', danger: true })) && agir('changer_statut_avenir', { p_id: d.id, p_statut: 'clos', p_message: motif }, 'Accord clos : le montant est libéré.')}>Clore l’accord</button>
      </div>
    </details>
  );
}

/** Lever (justificatif reçu, jamais « supposé ») ou écarter (motif écrit) la condition suspensive de la décision : deux signatures,
 *  l'une pour la présidence, l'autre pour la trésorerie (7e passage). L'un propose, l'autre contresigne ou refuse. */
function Conditions({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [j, setJ] = useState(''); const [motif, setMotif] = useState('');
  const autre = d.conditions_propose_qualite === 'presidence' ? 'la trésorerie' : 'la présidence';
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Condition suspensive à lever</h3>
      <p style={{ margin: 0 }}>« {d.conditions_suspensives} »{d.conditions_avant ? `, avant le ${fmtDate(d.conditions_avant, { dateStyle: 'long' })}` : ''}. Aucun versement avant. Lever ou écarter la condition demande deux signatures : la présidence et la trésorerie.</p>
      {d.conditions_proposition ? (
        <div className="ad-pile">
          <p style={{ margin: 0 }}><b>{d.conditions_proposition === 'levee' ? 'Levée proposée' : 'Mise à l’écart proposée'}</b> par {d.conditions_propose_par_nom ?? '—'}{d.conditions_propose_le ? ` le ${fmtDate(d.conditions_propose_le, { dateStyle: 'short' })}` : ''} : « {d.conditions_propose_texte} ». {d.peut_contresigner_conditions ? 'Votre contresignature est attendue.' : `En attente de la contresignature de ${autre}.`}</p>
          {d.peut_contresigner_conditions && (
            <div className="puces">
              <button className="btn" disabled={envoi} onClick={() => agir('contresigner_conditions_avenir', { p_id: d.id, p_accord: true }, d.conditions_proposition === 'levee' ? 'Condition levée (deux signatures) : le versement peut être préparé.' : 'Condition écartée (deux signatures) : le versement peut être préparé.')}>Contresigner</button>
              <button className="btn o sm" disabled={envoi} onClick={() => agir('contresigner_conditions_avenir', { p_id: d.id, p_accord: false }, 'Proposition refusée : la condition reste à lever.')}>Refuser</button>
            </div>)}
        </div>
      ) : (<>
        <label className="champ"><span>Justificatif reçu</span><input className="input" value={j} maxLength={300} onChange={(e) => setJ(e.target.value)} placeholder="Ex. lettre d’accord d’Initiative France du 12/03, jointe au dossier" /></label>
        <button className="btn" disabled={envoi || j.trim().length < 8} onClick={() => agir('lever_conditions_avenir', { p_id: d.id, p_justificatif: j }, 'Levée proposée : elle prend effet à la contresignature de l’autre signataire (présidence ou trésorerie).')}>Proposer la levée</button>
        <details><summary>La condition n’a plus lieu d’être : l’écarter</summary>
          <div className="ad-pile" style={{ marginTop: 8 }}>
            <label className="champ"><span>Pourquoi (30 caractères au moins, noté au journal du dossier)</span><input className="input" value={motif} maxLength={300} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. Initiative France a fermé son dispositif : la famille finance seule le reste" /></label>
            <button className="btn o sm" disabled={envoi || motif.trim().length < 30} onClick={() => agir('ecarter_conditions_avenir', { p_id: d.id, p_motif: motif }, 'Mise à l’écart proposée : elle prend effet à la contresignature de l’autre signataire.')}>Proposer d’écarter la condition</button>
          </div>
        </details>
      </>)}
    </section>
  );
}

/** L'audition tenue (présents) ouvre le vote ; sans audition, la raison est écrite. */
function Audition({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [presents, setPresents] = useState(''); const [sans, setSans] = useState(false); const [motif, setMotif] = useState('');
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Audition{d.audition_le ? ` du ${fmtDate(d.audition_le, { dateStyle: 'long', timeStyle: 'short' })}${d.audition_lieu ? `, ${d.audition_lieu}` : ''}` : ''}</h3>
      <p className="small" style={{ margin: 0 }}>Le vote s’ouvre quand l’audition est notée comme tenue. La commission et le demandeur ont reçu la convocation dans leur espace.</p>
      {!d.pilote ? <p className="small" style={{ margin: 0 }}>La présidence, la trésorerie ou le secrétaire de séance note l’audition.</p> : (<>
        {!sans ? <label className="champ"><span>Présents à l’audition</span><input className="input" value={presents} maxLength={500} onChange={(e) => setPresents(e.target.value)} placeholder="Le demandeur, les membres de la commission, les proches venus le soutenir" /></label>
          : <label className="champ"><span>Pourquoi il n’y a pas d’audition</span><input className="input" value={motif} maxLength={500} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. le demandeur y a renoncé ; urgence" /></label>}
        <label className="coche"><input type="checkbox" checked={sans} onChange={(e) => setSans(e.target.checked)} /><span>Il n’y aura pas d’audition</span></label>
        <button className="btn" disabled={envoi || (sans ? motif.trim().length < 10 : presents.trim().length < 3)} onClick={() => agir('noter_audition_avenir', { p_id: d.id, p_presents: sans ? null : presents, p_sans_audition_motif: sans ? motif : null }, 'Audition notée : le vote est ouvert, les membres sont prévenus.')}>{sans ? 'Ouvrir le vote sans audition' : 'L’audition est tenue : ouvrir le vote'}</button>
      </>)}
    </section>
  );
}

/** Déclaration de liens et engagement de confidentialité, avant d'étudier ou de voter. */
function Declaration({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [liens, setLiens] = useState<string[]>([]);
  const [precision, setPrecision] = useState('');
  const [retrait, setRetrait] = useState(false);
  const [lu, setLu] = useState(false);
  const [titre, ...corps] = String(d.ma_declaration?.texte ?? '').split('\n');
  const fort = liens.some((l) => LIENS.find(([k]) => k === l)?.[2]);
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>{titre || 'Déclaration de liens'}</h3>
      {corps.map((p, i) => <p key={i} className="small" style={{ margin: 0 }}>{p}</p>)}
      <fieldset className="av-aides"><legend>Mes liens avec la personne</legend>
        {LIENS.map(([k, t]) => <label key={k} className="coche"><input type="checkbox" checked={liens.includes(k)} onChange={(e) => setLiens(e.target.checked ? [...liens, k] : liens.filter((x) => x !== k))} /><span>{t}</span></label>)}
        {liens.includes('autre') && <input className="input" maxLength={300} value={precision} onChange={(e) => setPrecision(e.target.value)} placeholder="Précisez le lien" aria-label="Précisez le lien" />}
        {!fort && <label className="coche"><input type="checkbox" checked={retrait} onChange={(e) => setRetrait(e.target.checked)} /><span>Je préfère me retirer de ce dossier.</span></label>}
      </fieldset>
      {fort && <p className="fa-note" role="note"><span>Avec ce lien, vous vous retirez : vous ne participez ni à l’audition, ni au vote, ni à la signature de la décision.</span></p>}
      <label className="coche"><input type="checkbox" checked={lu} onChange={(e) => setLu(e.target.checked)} /><span>J’ai lu la déclaration et je m’engage à la confidentialité.</span></label>
      <button className="btn" disabled={envoi || !lu || (liens.includes('autre') && precision.trim().length < 3)}
        onClick={() => agir('declarer_liens_avenir', { p_id: d.id, p_liens: liens, p_precision: precision || null, p_me_retirer: retrait, p_version: d.ma_declaration?.version }, fort || retrait ? 'Votre déport est noté.' : 'Déclaration signée : vous pouvez étudier et voter.')}>
        Signer ma déclaration{liens.length === 0 ? ' (aucun lien)' : ''}</button>
    </section>
  );
}

function Etude({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [message, setMessage] = useState('');
  const [quand, setQuand] = useState('');
  const [lieu, setLieu] = useState(d.audition_mode === 'visio' ? 'En visio (lien envoyé dans l’espace)' : '');
  const [urgence, setUrgence] = useState('');
  const h = quand ? new Date(quand).getHours() : 12;
  const horsRegle = !!quand && (new Date(quand).getTime() < Date.now() + 48 * 3600e3 || h < 8 || h >= 21);
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Étudier le dossier</h3>
      <label className="champ"><span>Message au demandeur (facultatif)</span><input className="input" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ex. merci d’ajouter le devis de l’auto-école" /></label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {d.statut !== 'instruction' && <button className="btn" disabled={envoi} onClick={() => agir('changer_statut_avenir', { p_id: d.id, p_statut: 'instruction', p_message: message || null }, 'Le dossier passe à l’étude.')}>Dossier complet : l’étudier</button>}
        <button className="btn o" disabled={envoi || !message.trim()} onClick={() => agir('changer_statut_avenir', { p_id: d.id, p_statut: 'incomplet', p_message: message }, 'Le demandeur voit ce qu’il doit ajouter.')}>Demander des pièces</button>
      </div>
      {d.statut === 'instruction' && (<>
        <div className="grille2">
          <label className="champ"><span>Audition le</span><input className="input" type="datetime-local" value={quand} onChange={(e) => setQuand(e.target.value)} /></label>
          <label className="champ"><span>Lieu ou visio</span><input className="input" value={lieu} onChange={(e) => setLieu(e.target.value)} /></label>
        </div>
        {horsRegle && <label className="champ"><span>Motif d’urgence (moins de 48 heures, ou avant 8 h / après 21 h)</span><input className="input" value={urgence} maxLength={300} onChange={(e) => setUrgence(e.target.value)} placeholder="Ex. bail à signer vendredi" /></label>}
        <button className="btn" disabled={envoi || !quand || lieu.trim().length < 3 || (horsRegle && urgence.trim().length < 10)} onClick={() => agir('fixer_audition_avenir', { p_id: d.id, p_le: new Date(quand).toISOString(), p_lieu: lieu, p_urgence_motif: horsRegle ? urgence : null }, 'Audition fixée : le demandeur et la commission sont convoqués dans leur espace.')}>Fixer l’audition (20 minutes)</button>
        <p className="small" style={{ margin: 0 }}>Au moins 48 heures à l’avance, entre 8 h et 21 h, sauf urgence motivée.</p>
      </>)}
    </section>
  );
}

function Vote({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const moi = (d.votes ?? []).find((v: R) => v.moi);
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(moi?.notes ?? {}).map(([k, v]) => [k, String(v)])));
  const [avis, setAvis] = useState<string>(moi?.avis ?? '');
  const [com, setCom] = useState<string>(moi?.commentaire ?? '');
  const total = CRITERES.reduce((s, [k, , max]) => s + Math.min(max, Math.max(0, Number(notes[k] || 0))), 0);
  const votes = (d.votes ?? []) as R[];
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Vote de la commission ({votes.filter((v) => v.compte ?? (!v.deport && v.avis)).length} vote(s) valide(s) sur {Math.max(3, Number(d.tableau?.quorum ?? 3))} nécessaires)</h3>
      {votes.map((v, i) => <div key={i} className="av-vote"><b>{v.votant}{v.moi ? ' (vous)' : ''}</b><span>{v.deport ? v.commentaire : `${AVIS.find(([k]) => k === v.avis)?.[1] ?? '—'} · ${v.total}/100${v.commentaire ? ` · « ${v.commentaire} »` : ''}${v.avis && v.compte === false ? ' · ne compte pas (hors commission au moment du vote)' : ''}`}</span>
        {v.deport && v.deport_auto && d.place === 'presidence' && !v.moi && /oncle/.test(v.commentaire ?? '') && !(d.deports_leves ?? []).some((l: R) => l.profil_id === v.votant_id) && <LeverDeport d={d} v={v} envoi={envoi} agir={agir} />}</div>)}
      {(d.deports_leves ?? []).map((l: R, i: number) => <div key={`l${i}`} className="small" style={{ display: 'grid', gap: 4 }}>
        <span>Levée du déport de {l.nom} proposée par {l.propose_par} : « {l.motif} » — {l.contresigne_le ? `contresignée par ${l.contresigne_par} (notée au PV, dans la décision et au rapport AG)` : 'en attente de la contresignature de la trésorière'}.</span>
        {!l.contresigne_le && d.peut_contresigner_levee && <button className="btn o sm" style={{ justifySelf: 'start' }} disabled={envoi} onClick={() => agir('contresigner_levee_deport_avenir', { p_id: d.id, p_profil: l.profil_id }, 'Levée contresignée : le membre peut signer sa déclaration et voter.')}>Contresigner la levée</button>}
      </div>)}
      {moi?.deport ? <p className="fa-note" role="note"><span>Vous vous êtes retiré de ce dossier.</span></p> : (<>
        <div className="av-grille">{CRITERES.map(([k, t, max, aide]) => (
          <label key={k} className="av-critere"><b>{t} (sur {max})</b><input className="input" inputMode="numeric" value={notes[k] ?? ''} onChange={(e) => setNotes({ ...notes, [k]: e.target.value.replace(/\D/g, '').slice(0, 2) })} aria-label={`${t}, sur ${max}`} /><small>{aide}</small></label>))}</div>
        <p style={{ margin: 0 }}>Total : <b>{total}/100</b>{total > 0 && <span className="small"> · repère : moins de 50 refus ou report avec conseils, 50 à 69 plutôt prêt, 70 et plus aide ou mixte</span>}</p>
        <div className="puces" role="radiogroup" aria-label="Mon avis">{AVIS.map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={avis === k} onClick={() => setAvis(k)}>{t}</button>)}</div>
        <label className="champ"><span>Mon commentaire (facultatif)</span><input className="input" value={com} onChange={(e) => setCom(e.target.value)} /></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button className="btn" disabled={envoi || !avis} onClick={() => agir('voter_avenir', { p_id: d.id, p_deport: false, p_notes: notes, p_avis: avis, p_commentaire: com || null }, 'Votre vote est enregistré.')}>{moi ? 'Modifier mon vote' : 'Voter'}</button>
          <button className="btn o" disabled={envoi} onClick={async () => (await confirmer({ question: 'Vous vous retirez de ce dossier (lien proche, conflit d’intérêts) ?', oui: 'Je me retire' })) && agir('voter_avenir', { p_id: d.id, p_deport: true, p_notes: {}, p_avis: null, p_commentaire: null }, 'Votre déport est noté.')}>Je me retire</button>
        </div>
      </>)}
    </section>
  );
}

function Decision({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [dec, setDec] = useState('accorde');
  const [aide, setAide] = useState(''); const [pret, setPret] = useState('');
  const [differe, setDiffere] = useState('1'); const [duree, setDuree] = useState('12');
  const [motifs, setMotifs] = useState(''); const [cond, setCond] = useState('');
  const [ecart, setEcart] = useState('');
  const [susp, setSusp] = useState(''); const [suspAvant, setSuspAvant] = useState('');
  const accord = dec === 'accorde' || dec === 'accorde_partiel';
  const tot = nombre(aide) + nombre(pret);
  const plafond = Number(d.tableau?.plafond ?? 0);
  const sim = simulerEcheancier(nombre(pret), Number(duree) || 0);
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Décision écrite et motivée</h3>
      <p className="small" style={{ margin: 0 }}>La décision suit la majorité des votes ; égalité des voix : report. Seul un report peut s’écarter de la majorité, avec un motif. Un accord ouvre l’étape « Contrat à signer » : rien n’est versé avant la signature du bénéficiaire et la contresignature de la présidence. La décision est notifiée dans les 8 jours.</p>
      <div className="puces" role="radiogroup" aria-label="Décision">{AVIS.map(([k, t]) => { const v = k === 'accord' ? 'accorde' : k === 'accord_partiel' ? 'accorde_partiel' : k; return <button key={k} type="button" className="puce-choix" aria-pressed={dec === v} onClick={() => setDec(v)}>{t}</button>; })}</div>
      {accord && (<>
        <div className="grille2">
          <label className="champ"><span>Part donnée (€)</span><input className="input" inputMode="decimal" value={aide} onChange={(e) => setAide(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          <label className="champ"><span>Part prêtée à 0 % (€)</span><input className="input" inputMode="decimal" value={pret} onChange={(e) => setPret(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
        </div>
        <p className="small" style={{ margin: 0 }}>Demandé : <b>{d.montant_demande != null ? euros(d.montant_demande) : 'non indiqué'}</b>{d.forme_souhaitee ? ` (${libForme(d.forme_souhaitee)})` : ''}. Repère : foyer modeste, environ un quart prêté ; revenus moyens, moitié-moitié ; revenus confortables, tout prêté. Plafond aujourd’hui : <b>{euros(plafond)}</b>{tot > plafond ? <b className="erreur"> · dépassé</b> : ''}.</p>
        {nombre(pret) > 0 && <div className="grille2">
          <label className="champ"><span>Première mensualité après (mois)</span><input className="input" inputMode="numeric" value={differe} onChange={(e) => setDiffere(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
          <label className="champ"><span>Durée du remboursement (mois, 48 au plus)</span><input className="input" inputMode="numeric" value={duree} onChange={(e) => setDuree(e.target.value.replace(/\D/g, '').slice(0, 2))} /><small>{sim.n} mensualités de {euros(sim.m)}{sim.derniere !== sim.m ? ` (la dernière de ${euros(sim.derniere)})` : ''}, sans frais.</small></label>
        </div>}
      </>)}
      {accord && <div className="grille2">
        <label className="champ"><span>Condition suspensive (facultatif)</span><input className="input" value={susp} maxLength={600} onChange={(e) => setSusp(e.target.value)} placeholder="Ex. accord écrit d’Initiative France ou de la banque" /><small>Rien n’est versé avant qu’elle soit levée avec son justificatif.</small></label>
        <label className="champ"><span>À remplir avant le</span><input className="input" type="date" value={suspAvant} onChange={(e) => setSuspAvant(e.target.value)} /><small>Passé cette date, l’accord tombe et le montant est libéré.</small></label>
      </div>}
      <label className="champ"><span>Motifs (2 à 4 lignes, liés aux critères)</span><textarea className="input" rows={3} value={motifs} onChange={(e) => setMotifs(e.target.value)} /></label>
      <label className="champ"><span>Motif (obligatoire pour un report qui va contre la majorité des votes)</span><textarea className="input" rows={2} value={ecart} onChange={(e) => setEcart(e.target.value)} maxLength={1000} /><small>20 caractères au moins dans ce cas. Il est conservé avec la décision et écrit au journal.</small></label>
      <label className="champ"><span>{dec === 'refuse' || dec === 'reporte' ? 'Conseils pour la suite (aides à demander, dossier à améliorer)' : 'Conditions (pièces, délai d’utilisation)'}</span><textarea className="input" rows={2} value={cond} onChange={(e) => setCond(e.target.value)} /></label>
      <button className="btn" disabled={envoi || !motifs.trim() || (accord && (tot <= 0 || tot > plafond)) || (accord && !!susp.trim() && !suspAvant)}
        onClick={() => agir('decider_avenir', { p_id: d.id, p_decision: dec, p_aide: accord ? nombre(aide) : 0, p_pret: accord ? nombre(pret) : 0, p_motifs: motifs, p_conditions: cond || null, p_differe: Number(differe) || 0, p_duree: Number(duree) || 0, p_motif_ecart: ecart.trim() || null, p_conditions_suspensives: accord && susp.trim() ? susp : null, p_conditions_avant: accord && susp.trim() ? suspAvant : null }, accord ? 'Décision enregistrée : le contrat est prêt à signer dans l’espace du demandeur.' : 'La décision est enregistrée : le demandeur la voit dans son espace.')}>Enregistrer la décision</button>
    </section>
  );
}

function Versements({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const { moi } = useAdmin();
  const place = placeArgent(moi?.fonction_bureau);
  const [part, setPart] = useState(Number(d.montant_aide) > 0 ? 'aide' : 'pret');
  const [montant, setMontant] = useState(''); const [presta, setPresta] = useState(d.prestataire ?? ''); const [ref, setRef] = useState('');
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Versement au prestataire</h3>
      <p className="small" style={{ margin: 0 }}>Virement direct à l’auto-école, l’école, le bailleur ou le fournisseur, sur facture ou devis signé, en une ou deux fois par part. Jamais d’espèces. Le RIB du prestataire n’est jamais tapé ici : il est saisi dans l’espace de la banque (bénéficiaire vérifié). Deux accords : l’un de la présidence, l’autre de la trésorerie.</p>
      {(d.versements ?? []).map((v: R) => (
        <div key={v.id} className="av-vote"><b>{v.part === 'aide' ? 'Part donnée' : 'Part prêtée'} · {euros(v.montant)} → {v.prestataire}{v.reference ? ` (${v.reference})` : ''}</b>
          <span>Préparé par {v.prepare_par}{v.valide_le ? ` · validé par ${v.valide_par} le ${fmtDate(v.valide_le, { dateStyle: 'short' })} · attestation ${v.numero}` : ''}{v.annule_le ? ` · annulé : ${v.annule_motif}` : ''}</span>
          {!v.valide_le && !v.annule_le && <AnnulerVersement v={v} envoi={envoi} agir={agir} />}
          {!v.valide_le && !v.annule_le && !v.validable && <span className="small erreur">Préparé sans contrat signé ou sans facture ni devis reçus : à annuler, puis à préparer de nouveau.</span>}
          {!v.valide_le && !v.annule_le && v.validable && (v.prepare_moi ? <span className="small">En attente de l’accord de {place === 'presidence' ? 'la trésorière' : 'la présidence'}.</span>
            : !place ? <span className="small">En attente de la validation (présidence ou trésorière).</span>
            : v.prepare_place && v.prepare_place === place ? <span className="small">Préparé par {v.prepare_place === 'presidence' ? 'la présidence' : 'la trésorerie'} : en attente de l’accord de {v.prepare_place === 'presidence' ? 'la trésorière' : 'la présidence'}.</span>
            : <Valider d={d} v={v} envoi={envoi} agir={agir} />)}
          {!v.valide_le && !v.annule_le && v.validable && <span className="small">{v.piece ? `Pièce rattachée : ${v.piece}` : 'Aucune facture ni devis rattaché pour l’instant.'}</span>}
        </div>))}
      <div className="puces" role="radiogroup" aria-label="Part">
        {Number(d.montant_aide) > 0 && <button type="button" className="puce-choix" aria-pressed={part === 'aide'} onClick={() => setPart('aide')}>Part donnée ({euros(d.montant_aide)})</button>}
        {Number(d.montant_pret) > 0 && <button type="button" className="puce-choix" aria-pressed={part === 'pret'} onClick={() => setPart('pret')}>Part prêtée ({euros(d.montant_pret)})</button>}
      </div>
      <div className="grille2">
        <label className="champ"><span>Montant (€)</span><input className="input" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
        <label className="champ"><span>Payé à</span><input className="input" value={presta} onChange={(e) => setPresta(e.target.value)} /></label>
      </div>
      <label className="champ"><span>Référence de la facture ou du devis signé</span><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></label>
      {place && <button className="btn" disabled={envoi || nombre(montant) <= 0 || !presta.trim() || ref.trim().length < 3} onClick={() => agir('preparer_versement_avenir', { p_id: d.id, p_part: part, p_montant: nombre(montant), p_prestataire: presta, p_reference: ref }, 'Versement préparé : il attend l’accord de l’autre partie (présidence ou trésorière).')}>Préparer le versement</button>}
    </section>
  );
}

/** Le président lève un déport d'office posé sur un lien erroné (motif écrit, journal, PV). */
/** Valider un versement : la facture ou le devis (pièce du dossier) est rattaché, puis vérifié par la personne qui valide. */
function Valider({ d, v, envoi, agir }: { d: R; v: R; envoi: boolean; agir: Agir }) {
  const sb = useMemo(() => createClient(), []);
  const pieces = ((d.pieces ?? []) as R[]).filter((p) => p.nature === 'facture' || p.nature === 'devis');
  const [piece, setPiece] = useState<string>(v.piece_id ?? '');
  const [verifie, setVerifie] = useState(false);
  const [err, setErr] = useState('');
  const [mtFacture, setMtFacture] = useState('');
  const deposer = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024 || !/^(application\/pdf|image\/(jpeg|png|webp|heic))$/.test(f.type)) return setErr('PDF ou photo, 10 Mo au plus.');
    const chemin = `${d.id}/${crypto.randomUUID()}.${(f.name.split('.').pop() ?? 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'pdf'}`;
    const up = await sb.storage.from('avenir').upload(chemin, f, { contentType: f.type, upsert: false });
    if (up.error) return setErr('Le fichier n’a pas pu être envoyé.');
    const r = await sb.rpc('ajouter_piece_avenir', { p_id: d.id, p_nature: 'facture', p_libelle: `Facture ${v.prestataire}`.slice(0, 120), p_chemin: chemin, p_nom_fichier: f.name.slice(0, 200), p_taille: f.size, p_montant: nombre(mtFacture) > 0 ? nombre(mtFacture) : null });
    if (r.error) return setErr(messageErreur(r.error));
    setPiece(String(r.data)); setErr(''); await agir('rattacher_piece_versement_avenir', { p_versement: v.id, p_piece: r.data }, 'Facture déposée et rattachée au versement.');
  };
  return (
    <div className="ad-pile" style={{ gap: 6 }}>
      {!v.piece_id && (<>
        {pieces.length > 0 && <label className="champ"><span>Facture ou devis du dossier</span>
          <select className="input" value={piece} onChange={(e) => setPiece(e.target.value)}><option value="">Choisir</option>{pieces.map((p) => <option key={p.id} value={p.id}>{libPiece(p.nature)} · {p.nom_fichier}{justifie(p)}</option>)}</select></label>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {pieces.length > 0 && <button className="btn o sm" disabled={envoi || !piece} onClick={() => agir('rattacher_piece_versement_avenir', { p_versement: v.id, p_piece: piece }, 'Pièce rattachée au versement.')}>Rattacher</button>}
          <label className="champ" style={{ maxWidth: 190 }}><span>Montant de la facture (€, facultatif)</span><input className="input" inputMode="decimal" value={mtFacture} onChange={(e) => setMtFacture(e.target.value)} /></label>
          <label className="btn o sm" style={{ alignSelf: 'end' }}>Déposer la facture<input type="file" className="sr" accept="application/pdf,image/*" onChange={(e) => { deposer(e.target.files?.[0]); e.target.value = ''; }} /></label>
        </div></>)}
      {v.piece_id && <label className="coche"><input type="checkbox" checked={verifie} onChange={(e) => setVerifie(e.target.checked)} /><span>J’ai vérifié la facture ou le devis : prestataire, montant et référence correspondent.</span></label>}
      <button className="btn sm" style={{ justifySelf: 'start' }} disabled={envoi || !v.piece_id || !verifie} onClick={() => agir('valider_versement_avenir', { p_versement: v.id, p_piece_verifiee: true }, 'Versement validé : le bénéficiaire est prévenu et reçoit son attestation.')}>Valider ce versement</button>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

/** Montant d'une pièce et ce qu'elle a déjà justifié (versements validés). */
function justifie(p: R) {
  if (p.nature !== 'facture' && p.nature !== 'devis') return '';
  return `${p.montant != null ? ` · ${euros(p.montant)}` : ''} · déjà justifié ${euros(p.deja_justifie ?? 0)}`;
}

/** La trésorière ou le président dépose la facture reçue du prestataire dans les pièces privées du dossier. */
function DeposerFacture({ d, recharger }: { d: R; recharger: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [mt, setMt] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const deposer = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024 || !/^(application\/pdf|image\/(jpeg|png|webp|heic))$/.test(f.type)) return setErr('PDF ou photo, 10 Mo au plus.');
    const chemin = `${d.id}/${crypto.randomUUID()}.${(f.name.split('.').pop() ?? 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'pdf'}`;
    const up = await sb.storage.from('avenir').upload(chemin, f, { contentType: f.type, upsert: false });
    if (up.error) return setErr('Le fichier n’a pas pu être envoyé.');
    const r = await sb.rpc('ajouter_piece_avenir', { p_id: d.id, p_nature: 'facture', p_libelle: `Facture ${d.prestataire ?? ''}`.trim().slice(0, 120), p_chemin: chemin, p_nom_fichier: f.name.slice(0, 200), p_taille: f.size, p_montant: nombre(mt) > 0 ? nombre(mt) : null });
    if (r.error) return setErr(messageErreur(r.error));
    setErr(''); setMt(''); setOk('Facture ajoutée aux pièces du dossier.'); recharger();
  };
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
      <label className="champ" style={{ maxWidth: 190 }}><span>Montant de la facture (€, facultatif)</span><input className="input" inputMode="decimal" value={mt} onChange={(e) => setMt(e.target.value)} /></label>
      <label className="btn o sm">Déposer une facture reçue<input type="file" className="sr" accept="application/pdf,image/*" onChange={(e) => { deposer(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {ok && <span className="small" role="status">{ok}</span>}
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

function LeverDeport({ d, v, envoi, agir }: { d: R; v: R; envoi: boolean; agir: Agir }) {
  const [motif, setMotif] = useState(''); const [ouvert, setOuvert] = useState(false);
  if (!ouvert) return <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Lien éloigné erroné ? Proposer la levée</button>;
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
      <label className="champ" style={{ flex: 1, minWidth: 200 }}><span>Pourquoi, précisément (30 caractères au moins ; PV, décision, rapport AG)</span><input className="input" value={motif} maxLength={300} onChange={(e) => setMotif(e.target.value)} /></label>
      <button className="btn o sm" disabled={envoi || motif.trim().length < 30} onClick={() => agir('lever_deport_avenir', { p_id: d.id, p_profil: v.votant_id, p_motif: motif }, 'Levée proposée : elle attend la contresignature de la trésorière.')}>Lever le déport</button>
    </div>
  );
}

function AnnulerVersement({ v, envoi, agir }: { v: R; envoi: boolean; agir: Agir }) {
  const [motif, setMotif] = useState(''); const [ouvert, setOuvert] = useState(false);
  if (!ouvert) return <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Annuler ce versement</button>;
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
      <label className="champ" style={{ flex: 1, minWidth: 200 }}><span>Motif de l’annulation</span><input className="input" value={motif} maxLength={300} onChange={(e) => setMotif(e.target.value)} /></label>
      <button className="btn o sm" disabled={envoi || motif.trim().length < 10} onClick={() => agir('annuler_versement_avenir', { p_versement: v.id, p_motif: motif }, 'Versement annulé (noté au journal).')}>Annuler</button>
    </div>
  );
}

function Remboursements({ d, decide, place, envoi, agir }: { d: R; decide: boolean; place: string | null; envoi: boolean; agir: Agir }) {
  const [montant, setMontant] = useState(''); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [moyen, setMoyen] = useState('virement');
  const [aine, setAine] = useState(''); const [medLe, setMedLe] = useState(''); const [issue, setIssue] = useState('');
  const [rep, setRep] = useState(''); const [bureauLe, setBureauLe] = useState(''); const [delai, setDelai] = useState('30'); const [abandon, setAbandon] = useState('');
  const reste = Math.max(Number(d.prete) - Number(d.rembourse), 0);
  const attente = (d.amenagements ?? []).find((a: R) => a.statut === 'demande');
  const enCours = PRET_EN_COURS.includes(d.statut) || d.statut === 'verse_partiel';
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Remboursement du prêt</h3>
      <p style={{ margin: 0 }}>Prêté : <b>{euros(d.prete)}</b> · rendu : <b>{euros(d.rembourse)}</b> · reste : <b>{euros(reste)}</b>{Number(d.jours_retard) > 0 ? <b className="erreur"> · {d.jours_retard} jours de retard</b> : ''}</p>
      <table className="av-table"><thead><tr><th>N°</th><th>Date</th><th>Montant</th><th>État</th></tr></thead><tbody>
        {(d.echeances as R[]).map((e) => <tr key={e.rang}><td>{e.rang}</td><td>{fmtDate(e.date_echeance, { dateStyle: 'short' })}</td><td>{euros(e.montant)}</td><td>{e.etat === 'payee' ? 'Payée' : e.etat === 'partielle' ? `En partie (${euros(e.paye)})` : e.etat === 'en_retard' ? `En retard (${e.jours_retard} j)` : 'À venir'}</td></tr>)}
      </tbody></table>
      {attente && (
        <div className="av-vote"><b>Demande : {attente.nature === 'suspension' ? 'une pause' : 'plus de temps'} de {attente.mois} mois</b>{attente.motif && <span>« {attente.motif} »</span>}
          {decide && place && <>
            <label className="champ"><span>Réponse écrite au bénéficiaire</span><input className="input" value={rep} onChange={(e) => setRep(e.target.value)} /></label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn sm" disabled={envoi || rep.trim().length < 5} onClick={() => agir('repondre_amenagement_avenir', { p_amenagement: attente.id, p_accepte: true, p_reponse: rep }, 'Accepté : l’échéancier est mis à jour.')}>Accepter</button>
              <button className="btn o sm" disabled={envoi || rep.trim().length < 5} onClick={() => agir('repondre_amenagement_avenir', { p_amenagement: attente.id, p_accepte: false, p_reponse: rep }, 'Réponse envoyée.')}>Refuser</button>
            </div></>}
        </div>)}
      {decide && enCours && reste > 0 && (<>
        <div className="grille2">
          <label className="champ"><span>Montant reçu (€)</span><input className="input" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          <label className="champ"><span>Reçu le</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <div className="puces">{['virement', 'prelevement', 'especes', 'cheque'].map((m) => <button key={m} type="button" className="puce-choix" aria-pressed={moyen === m} onClick={() => setMoyen(m)}>{m === 'prelevement' ? 'Virement permanent' : m.charAt(0).toUpperCase() + m.slice(1)}</button>)}</div>
        <button className="btn" disabled={envoi || nombre(montant) <= 0} onClick={() => agir('rembourser_avenir', { p_id: d.id, p_montant: nombre(montant), p_date: date, p_moyen: moyen }, 'Remboursement noté : la quittance est dans l’espace du bénéficiaire.')}>Noter ce remboursement</button>
      </>)}
      {decide && PRET_EN_COURS.includes(d.statut) && (<>
        <p className="small" style={{ margin: 0 }}>En cas de retard : rappel bienveillant à 15 jours (automatique, dans l’espace), appel de la trésorerie à 1 mois, médiation familiale avec un aîné à 3 mois, décision du bureau à 6 mois (mise en demeure ou abandon). Jamais de nom affiché, jamais de pénalité.</p>
        {!d.pilote ? null : d.statut !== 'mediation' ? (
          <div className="grille2">
            <label className="champ"><span>Aîné choisi pour la médiation</span><input className="input" value={aine} maxLength={120} onChange={(e) => setAine(e.target.value)} /></label>
            <label className="champ"><span>Rencontre le</span><input className="input" type="date" value={medLe} onChange={(e) => setMedLe(e.target.value)} /></label>
            <button className="btn o sm" disabled={envoi || aine.trim().length < 2} onClick={() => agir('ouvrir_mediation_avenir', { p_id: d.id, p_aine: aine, p_le: medLe || null }, 'Médiation familiale proposée au bénéficiaire.')}>Proposer une médiation</button>
          </div>) : (
          <div className="ad-pile">
            <p style={{ margin: 0 }}>Médiation avec {d.mediation_aine}{d.mediation_le ? ` le ${fmtDate(d.mediation_le, { dateStyle: 'long' })}` : ''}.</p>
            <label className="champ"><span>Ce qui a été convenu</span><textarea className="input" rows={2} value={issue} onChange={(e) => setIssue(e.target.value)} /></label>
            <button className="btn o sm" disabled={envoi || issue.trim().length < 5} onClick={() => agir('clore_mediation_avenir', { p_id: d.id, p_issue: issue, p_reprise: true }, 'Remboursement repris selon l’accord.')}>Noter l’accord et reprendre</button>
          </div>)}
        {place === 'presidence' && ['en_retard', 'mediation'].includes(d.statut) && (
          <details><summary>Décision du bureau (6 mois de retard)</summary>
            <div className="ad-pile" style={{ marginTop: 8 }}>
              <div className="grille2">
                <label className="champ"><span>Date de la décision du bureau</span><input className="input" type="date" value={bureauLe} onChange={(e) => setBureauLe(e.target.value)} /></label>
                <label className="champ"><span>Délai laissé (jours)</span><input className="input" inputMode="numeric" value={delai} onChange={(e) => setDelai(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
              </div>
              <button className="btn o sm" disabled={envoi || !bureauLe} onClick={() => agir('etablir_mise_en_demeure_avenir', { p_id: d.id, p_decision_bureau_le: bureauLe, p_delai_jours: Number(delai) || 30 }, 'Mise en demeure préparée : la faire relire par Maître Afula avant l’envoi en recommandé.')}>Préparer la mise en demeure</button>
              <label className="champ"><span>Ou : abandon de la dette (décision du bureau, date et motif)</span><textarea className="input" rows={2} value={abandon} onChange={(e) => setAbandon(e.target.value)} /></label>
              <button className="btn o sm" disabled={envoi || abandon.trim().length < 10} onClick={async () => (await confirmer({ question: 'Abandonner le reste de la dette ?', detail: 'Décision du bureau, notée en comptabilité. Une attestation de clôture est remise au bénéficiaire.', oui: 'Abandonner la dette', danger: true })) && agir('changer_statut_avenir', { p_id: d.id, p_statut: 'abandonne', p_message: abandon }, 'La dette est abandonnée.')}>Abandonner la dette</button>
            </div></details>)}
      </>)}
    </section>
  );
}

/** Documents du dossier (décision, PV, contrat, attestations, quittances, rappels…), PV à établir, déclarations à imprimer. */
function Documents({ d, ouvrir, envoi, agir }: { d: R; ouvrir: (doc: R) => void; envoi: boolean; agir: Agir }) {
  const sb = useMemo(() => createClient(), []);
  const [secr, setSecr] = useState(''); const [lieu, setLieu] = useState(''); const [obs, setObs] = useState('');
  const [membres, setMembres] = useState<R[]>([]);
  useEffect(() => { sb.rpc('avenir_commission_liste').then(({ data }) => setMembres(((data as R)?.membres ?? []) as R[])); }, [sb]);
  const deportes = new Set((d.declarations ?? []).filter((x: R) => x.deport).map((x: R) => x.profil_id));
  const imprimerDecl = async (x: R) => {
    const f = ouvrirDocument();
    const r = await sb.rpc('avenir_declaration_imprimable', { p_id: d.id, p_profil: x.profil_id });
    if (r.error) { f.w?.close(); return; }
    ecrireAvenir(f, 'declaration_liens', r.data as R, `Déclaration de liens ${d.numero}`);
  };
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Documents du dossier</h3>
      <ul className="av-liste">{(d.documents ?? []).map((x: R) => <li key={x.id}><button type="button" className="lien" onClick={() => ouvrir(x)}>{TITRES[x.nature] ?? x.nature} {x.numero}</button> <span className="small">· {fmtDate(x.le, { dateStyle: 'medium' })}</span></li>)}</ul>
      {(d.declarations ?? []).length > 0 && <p className="small" style={{ margin: 0 }}>Déclarations de liens : {(d.declarations as R[]).map((x) => <button key={x.profil_id} type="button" className="lien" style={{ marginRight: 8 }} onClick={() => imprimerDecl(x)}>{x.nom}{x.deport ? ' (déport)' : ''}</button>)}</p>}
      {d.pilote && <details><summary>Établir le procès-verbal de la séance</summary>
        <div className="ad-pile" style={{ marginTop: 8 }}>
          <label className="champ"><span>Secrétaire de séance</span>
            <select className="input" value={secr} onChange={(e) => setSecr(e.target.value)}><option value="">Choisir</option>{membres.filter((m) => !deportes.has(m.profil_id)).map((m) => <option key={m.profil_id} value={m.profil_id}>{m.nom}</option>)}</select></label>
          <label className="champ"><span>Lieu</span><input className="input" value={lieu} onChange={(e) => setLieu(e.target.value)} /></label>
          <label className="champ"><span>Observations (facultatif)</span><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></label>
          <button className="btn o sm" disabled={envoi || !secr} onClick={() => agir('etablir_pv_avenir', { p_id: d.id, p_secretaire: secr, p_lieu: lieu || null, p_observations: obs || null }, 'Procès-verbal établi (confidentiel, réservé à la commission et au bureau).')}>Établir le PV</button>
        </div></details>}
    </section>
  );
}

/** Composition de la commission : membres de droit (présidence, trésorerie) et membres désignés par la présidence. */
function Commission() {
  const sb = useMemo(() => createClient(), []);
  const [c, setC] = useState<R | null>(null);
  const [choix, setChoix] = useState<R | null>(null);
  const [qualite, setQualite] = useState('membre');
  const [err, setErr] = useState('');
  const charger = useCallback(() => sb.rpc('avenir_commission_liste').then(({ data, error }) => { if (error) setErr(messageErreur(error)); else setC(data as R); }), [sb]);
  useEffect(() => { charger(); }, [charger]);
  const designer = async (profil: string, q: string, actif: boolean) => {
    const { error } = await sb.rpc('designer_membre_commission_avenir', { p_profil: profil, p_qualite: q, p_actif: actif });
    if (error) return setErr(messageErreur(error));
    setChoix(null); charger();
  };
  if (!c) return err ? <p className="erreur">{err}</p> : <Chargement />;
  return (
    <section className="panneau ad-pile">
      <h2 className="ad-h2" style={{ margin: 0 }}>La commission ({c.membres.length} membres · quorum {c.quorum})</h2>
      <ul className="av-liste">{(c.membres as R[]).map((m) => <li key={m.profil_id}><b>{m.nom}</b> · {m.qualite}{m.de_droit ? ' (de droit)' : ''}
        {c.peut_designer && !m.de_droit && <button type="button" className="lien" style={{ marginLeft: 8 }} onClick={() => designer(m.profil_id, m.qualite, false)}>Retirer</button>}</li>)}</ul>
      <p className="small" style={{ margin: 0 }}>Oncles, tantes, neveux et nièces : {c.deport_oncles === 'oui' ? 'déport d’office' : 'déclarés et notés au PV, sans déport d’office'} (réglage du bureau).</p>
      {c.peut_designer && (
        <div className="ad-pile">
          <ChoixMembre valeur={choix} changer={setChoix} libelle="Désigner un membre" aide="Majeur, actif, charte signée. Il signe une déclaration de liens pour chaque dossier." />
          <div className="puces">{[['membre', 'Membre'], ['suppleant', 'Suppléant'], ['secretaire', 'Secrétaire de séance']].map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={qualite === k} onClick={() => setQualite(k)}>{t}</button>)}</div>
          <button className="btn" disabled={!choix} onClick={() => choix && designer(choix.id, qualite, true)}>Désigner</button>
        </div>)}
      {err && <p className="erreur" role="alert">{err}</p>}
    </section>
  );
}

/** Trésorerie du fonds : encours, rendu, taux de remboursement, retards, écritures proposées, rapport à l'AG. */
function Tresorerie() {
  const sb = useMemo(() => createClient(), []);
  const [t, setT] = useState<R | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { sb.rpc('avenir_tresorerie').then(({ data, error }) => { if (error) setErr(messageErreur(error)); else setT(data as R); }); }, [sb]);
  const rapport = async () => {
    const f = ouvrirDocument();
    const fin = new Date().toISOString().slice(0, 10); const debut = `${Number(fin.slice(0, 4)) - 1}${fin.slice(4)}`;
    const r = await sb.rpc('avenir_rapport_ag', { p_debut: debut, p_fin: fin });
    if (r.error) { f.w?.close(); return setErr(messageErreur(r.error)); }
    ecrireAvenir(f, 'rapport_ag', r.data as R, 'Fonds d’avenir — rapport à l’AG');
  };
  if (!t) return err ? <p className="erreur">{err}</p> : <Chargement />;
  const e = (t.ecritures ?? []) as R[];
  return (
    <section className="panneau av-tresor">
      <div className="av-chiffres">
        <div><b>{euros(t.engage)}</b><span>Engagé (accordé, pas encore versé)</span></div>
        <div><b>{euros(Number(t.aide_versee) + Number(t.prete_total))}</b><span>Versé aux prestataires (dont {euros(t.aide_versee)} donnés)</span></div>
        <div><b>{euros(t.prete_total)}</b><span>Prêté depuis le début</span></div>
        <div><b>{euros(t.rembourse_total)}</b><span>Rendu par les bénéficiaires</span></div>
        <div><b>{t.taux_remboursement ?? '—'}{t.taux_remboursement != null ? ' %' : ''}</b><span>Taux de remboursement (rendu sur échu)</span></div>
        <div><b>{t.en_retard}</b><span>Prêt(s) en retard ou en médiation · {euros(t.montant_en_retard)} échus impayés</span></div>
        <div><b>{euros(t.abandonne)}</b><span>Dettes abandonnées par le bureau</span></div>
        <div><b>{euros(t.dons_avenir)}</b><span>Dons affectés au fonds (100 % au fonds, hors réserve)</span></div>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn o sm" disabled={!e.length} onClick={() => exporterCsv('fonds-avenir-ecritures.csv', ['Date', 'Pièce', 'Libellé', 'Débit', 'Crédit', 'Montant'], e.map((x) => [x.date, x.piece, x.libelle, x.debit, x.credit, x.montant]))}>Écritures proposées (tableur)</button>
        <button className="btn o sm" onClick={rapport}>Rapport à l’AG (sans nom)</button>
      </div>
      <p className="small" style={{ margin: 0 }}>{t.note}</p>
      <DonsAuFonds />
      {e.length > 0 && <table className="av-table"><thead><tr><th>Date</th><th>Pièce</th><th>Débit</th><th>Crédit</th><th>Montant</th></tr></thead>
        <tbody>{e.slice(-12).map((x, i) => <tr key={i}><td>{x.date}</td><td>{x.piece}</td><td>{x.debit}</td><td>{x.credit}</td><td>{euros(x.montant)}</td></tr>)}</tbody></table>}
    </section>
  );
}

/** tresorerie : affecter un don manuel (espèces, chèque, virement) au Fonds d'avenir (affecter_don_avenir). Trésorerie et présidence
 *  seulement (voit_finances) ; les dons en ligne hors cagnotte vont d'office au fonds. */
function DonsAuFonds() {
  const sb = useMemo(() => createClient(), []);
  const { finances } = useAdmin();
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState('');
  const charger = useCallback(() => { sb.rpc('dons_affectables_avenir').then(({ data, error }) => { if (error) setErr(error.code === 'PGRST202' ? '' : messageErreur(error)); else setL((data as R[]) ?? []); }); }, [sb]);
  useEffect(() => { if (finances) charger(); }, [finances, charger]);
  if (!finances || (!l && !err)) return null;
  const basculer = async (x: R) => {
    setEnvoi(x.id);
    const { error } = await sb.rpc('affecter_don_avenir', { p_paiement: x.id, p_oui: !x.affecte });
    setEnvoi('');
    if (error) { setErr(messageErreur(error)); return; }
    charger();
  };
  const manuels = (l ?? []).filter((x) => !x.automatique && Number(x.rembourse) < Number(x.montant));
  return (
    <section className="ad-pile" aria-labelledby="t-dons-fonds">
      <h3 id="t-dons-fonds" style={{ margin: 0 }}>Dons manuels affectés au fonds</h3>
      <p className="small" style={{ margin: 0 }}>Un don reçu en espèces, par chèque ou par virement pour le Fonds d’avenir compte à 100 % au fonds (hors réserve) une fois affecté ici. Les dons en ligne hors cagnotte y vont d’office.</p>
      {err && <p className="erreur" role="alert">{err}</p>}
      {!manuels.length ? <p className="muted" style={{ margin: 0 }}>Aucun don manuel sur les douze derniers mois.</p> : (
        <table className="av-table"><thead><tr><th>Reçu</th><th>Date</th><th>Donateur</th><th>Montant</th><th>Au fonds</th></tr></thead>
          <tbody>{manuels.map((x) => (
            <tr key={x.id}><td>{x.numero_recu}</td><td>{fmtDate(x.le, { dateStyle: 'short' })}</td><td>{x.donateur}</td><td>{euros(x.montant)}</td>
              <td><label className="coche"><input type="checkbox" checked={!!x.affecte} disabled={envoi === x.id} onChange={() => basculer(x)} /><span>{x.affecte ? 'Affecté' : 'Affecter'}</span></label></td></tr>))}
          </tbody></table>)}
    </section>
  );
}
