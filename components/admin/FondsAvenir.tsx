'use client';
// Commission du fonds d'avenir : dossiers déposés par les membres, étude, audition, vote (7 critères, déport pour lien proche),
// décision écrite et motivée (part donnée + part prêtée à 0 %), versement au prestataire en double validation, remboursements.
// RPC : avenir_tableau, dossiers_avenir_commission, dossier_avenir_detail, changer_statut_avenir, voter_avenir, decider_avenir,
//       preparer_versement_avenir, valider_versement_avenir, rembourser_avenir.
import { telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Chargement, Feuille, Vide, messageErreur, useAdmin, type R } from './outils';
import { placeArgent } from './finances/accords';
import { CRITERES, STATUTS_AIDE, euros, libStatut, libType, mensualite, nombre, resteACharge, tonStatut, type Aide } from '@/components/avenir/commun';
import '@/components/avenir/avenir.css';
import { confirmer } from '@/components/Confirmer';

const EN_COURS = ['depose', 'incomplet', 'instruction', 'audition', 'deliberation', 'reporte'];
const AVIS: [string, string][] = [['accord', 'Accord'], ['accord_partiel', 'Accord en partie'], ['reporte', 'Reporter'], ['refuse', 'Refus']];

export default function FondsAvenir({ decide }: { decide: boolean }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null>(null);
  const [tb, setTb] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [ouvert, setOuvert] = useState<string | null>(null);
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
        <p className="ad-sous">Les projets des membres : permis, études, logement, outil, activité, village. Une part donnée, une part prêtée à 0 %, versée directement au prestataire. Un membre de la commission ne vote jamais pour un proche (même foyer, conjoint, parents, enfants, frères et sœurs).</p>
      </div></header>
      {err && <p className="erreur" role="alert">{err}</p>}
      {tb && (
        <div className="av-chiffres" aria-label="Le fonds">
          <div><b>{euros(tb.disponible)}</b><span>Disponible pour des projets</span></div>
          <div><b>{euros(tb.encours_prete)}</b><span>Prêté, en cours de remboursement</span></div>
          <div><b>{euros(tb.plafond)}</b><span>Plafond d’une aide ({tb.plafond_pct} % du disponible)</span></div>
          <div><b>{euros(tb.reserve_epreuves)}</b><span>Réserve des épreuves (jamais utilisée ici)</span></div>
        </div>)}
      {!l ? <Chargement /> : !l.length ? <Vide titre="Aucun dossier pour l’instant." texte="Les membres déposent leur dossier depuis leur espace, rubrique « Mon projet »." /> : (<>
        {enCours.length > 0 && <section><h2 className="ad-h2">À étudier ({enCours.length})</h2><ul className="mj-liste">{enCours.map((d) => <Ligne key={d.id} d={d} ouvrir={() => setOuvert(d.id)} />)}</ul></section>}
        {suivis.length > 0 && <section><h2 className="ad-h2">Décidés et suivis</h2><ul className="mj-liste">{suivis.map((d) => <Ligne key={d.id} d={d} ouvrir={() => setOuvert(d.id)} />)}</ul></section>}
      </>)}
      {ouvert && <Fiche id={ouvert} decide={decide} fermer={() => setOuvert(null)} recharger={charger} />}
    </div>
  );
}

function Ligne({ d, ouvrir }: { d: R; ouvrir: () => void }) {
  return (
    <li><button className="mj-carte" onClick={ouvrir}>
      <span className="mj-mot" style={{ fontSize: 22 }}>{d.numero} · {d.demandeur}</span>
      <span className="mj-sens">{libType(d.type)} · {d.titre}{d.beneficiaire ? ` (pour ${d.beneficiaire})` : ''} · {euros(d.cout_total)}</span>
      <span className={`pastille ${tonStatut(d.statut)}`}>{libStatut(d.statut)}{EN_COURS.includes(d.statut) ? ` · ${d.votes} vote${d.votes > 1 ? 's' : ''}` : ''}</span>
    </button></li>
  );
}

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
  const agir = async (fn: string, args: R, ok: string) => {
    setEnvoi(true); setErr(''); setMsg('');
    const { error } = await sb.rpc(fn, args);
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setMsg(ok); charger(); recharger();
  };

  const aides = (d?.aides ?? []) as Aide[];
  return (
    <Feuille titre={d ? `${d.numero} · ${d.demandeur}` : 'Dossier'} ouverte large fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p>{msg && <p className="succes" role="status">{msg}</p>}</>}>
      {!d ? <Chargement /> : (
        <div className="ad-pile">
          <p><span className={`pastille ${tonStatut(d.statut)}`}>{libStatut(d.statut)}</span> · déposé le {fmtDate(d.depose_le, { dateStyle: 'long' })} · {d.numero_membre}{d.ville ? ` · ${d.ville}` : ''}{d.autres_dossiers > 0 ? ` · ${d.autres_dossiers} autre(s) dossier(s)` : ''}</p>
          <section className="av-carte">
            <div className="av-tete"><div><b>{d.titre}</b><span>{libType(d.type)}{d.beneficiaire ? ` · pour ${d.beneficiaire}` : ''}</span></div></div>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.description}</p>
            <p style={{ margin: 0 }}>Coût : <b>{euros(d.cout_total)}</b>{Number(d.apport) > 0 ? ` · apport du membre : ${euros(d.apport)}` : ' · pas d’apport'} · reste à financer : <b>{euros(resteACharge(Number(d.cout_total), aides, Number(d.apport)))}</b></p>
            {aides.length > 0 && <ul style={{ margin: 0 }}>{aides.map((a, i) => <li key={i}>{a.nom} : {STATUTS_AIDE.find(([k]) => k === a.statut)?.[1] ?? a.statut}{a.statut === 'obtenue' && a.montant ? ` (${euros(nombre(a.montant))})` : ''}</li>)}</ul>}
            {d.prestataire && <p style={{ margin: 0 }}>Prestataire : {d.prestataire}</p>}
            <p className="small" style={{ margin: 0 }}>Audition souhaitée : {d.audition_mode === 'famille' ? `en famille${d.famille_invitee ? ` (avec ${d.famille_invitee})` : ''}` : d.audition_mode === 'huis_clos' ? 'à huis clos' : 'en visio'}{d.telephone ? ` · tél. ${telLisible(d.telephone)}` : ''}</p>
          </section>

          {['depose', 'incomplet', 'instruction'].includes(d.statut) && <Etude d={d} envoi={envoi} agir={agir} />}
          {['instruction', 'audition', 'deliberation', 'reporte'].includes(d.statut) && <Vote d={d} envoi={envoi} agir={agir} />}
          {decide && ['instruction', 'audition', 'deliberation', 'reporte'].includes(d.statut) && <Decision d={d} envoi={envoi} agir={agir} />}
          {d.decide_le && (
            <section className="av-decision">
              <p><b>Décision du {fmtDate(d.decide_le, { dateStyle: 'long' })} : {libStatut(d.statut)}</b></p>
              {Number(d.montant_aide) > 0 && <p>Part donnée : {euros(d.montant_aide)}</p>}
              {Number(d.montant_pret) > 0 && <p>Part prêtée à 0 % : {euros(d.montant_pret)} sur {d.duree_mois} mois (≈ {euros(mensualite(Number(d.montant_pret), d.duree_mois))} par mois){d.differe_mois ? `, après ${d.differe_mois} mois` : ''}</p>}
              {d.motifs && <p>Motifs : {d.motifs}</p>}
              {d.conditions && <p>Conditions : {d.conditions}</p>}
            </section>)}
          {decide && ['accorde', 'accorde_partiel', 'verse', 'en_remboursement'].includes(d.statut) && <Versements d={d} envoi={envoi} agir={agir} />}
          {Number(d.montant_pret) > 0 && ['en_remboursement', 'mediation', 'solde', 'abandonne'].includes(d.statut) && <Remboursements d={d} decide={decide} envoi={envoi} agir={agir} />}
        </div>)}
    </Feuille>
  );
}

type Agir = (fn: string, args: R, ok: string) => Promise<void>;

function Etude({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  const [message, setMessage] = useState('');
  const [quand, setQuand] = useState('');
  const [lieu, setLieu] = useState(d.audition_mode === 'visio' ? 'En visio (lien envoyé dans l’espace)' : '');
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
        <button className="btn" disabled={envoi || !quand} onClick={() => agir('changer_statut_avenir', { p_id: d.id, p_statut: 'audition', p_message: message || null, p_audition_le: new Date(quand).toISOString(), p_audition_lieu: lieu }, 'L’audition est annoncée au demandeur dans son espace.')}>Fixer l’audition (20 minutes)</button>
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
      <h3 style={{ margin: 0 }}>Vote de la commission ({votes.filter((v) => !v.deport && v.avis).length} sur {d.tableau?.quorum ?? 3} nécessaires)</h3>
      {votes.map((v, i) => <div key={i} className="av-vote"><b>{v.votant}{v.moi ? ' (vous)' : ''}</b><span>{v.deport ? v.commentaire : `${AVIS.find(([k]) => k === v.avis)?.[1] ?? '—'} · ${v.total}/100${v.commentaire ? ` · « ${v.commentaire} »` : ''}`}</span></div>)}
      {d.lien_proche_moi ? <p className="fa-note" role="note"><span>Vous êtes un proche du demandeur : vous ne participez ni à l’audition ni au vote. Un suppléant vous remplace.</span></p> : (<>
        <div className="av-grille">{CRITERES.map(([k, t, max, aide]) => (
          <label key={k} className="av-critere"><b>{t} (sur {max})</b><input className="input" inputMode="numeric" value={notes[k] ?? ''} onChange={(e) => setNotes({ ...notes, [k]: e.target.value.replace(/\D/g, '').slice(0, 2) })} aria-label={`${t}, sur ${max}`} /><small>{aide}</small></label>))}</div>
        <p style={{ margin: 0 }}>Total : <b>{total}/100</b>{total > 0 && <span className="small"> · repère : moins de 50 refus ou report avec conseils, 50 à 69 plutôt prêt, 70 et plus aide ou mixte</span>}</p>
        <div className="puces" role="radiogroup" aria-label="Mon avis">{AVIS.map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={avis === k} onClick={() => setAvis(k)}>{t}</button>)}</div>
        <label className="champ"><span>Mon commentaire (facultatif)</span><input className="input" value={com} onChange={(e) => setCom(e.target.value)} /></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button className="btn" disabled={envoi || !avis} onClick={() => agir('voter_avenir', { p_id: d.id, p_deport: false, p_notes: notes, p_avis: avis, p_commentaire: com || null }, 'Votre vote est enregistré.')}>{moi ? 'Modifier mon vote' : 'Voter'}</button>
          <button className="btn o" disabled={envoi} onClick={async () => (await confirmer({ question: 'Vous vous retirez de ce dossier (lien proche, conflit d’intérêts) ?', oui: 'Je me retire' })) && agir('voter_avenir', { p_id: d.id, p_deport: true, p_notes: {}, p_avis: null, p_commentaire: null }, 'Votre déport est noté.')}>Je me retire (lien proche)</button>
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
  // Décision contraire à la majorité des votes : decider_avenir exige ce motif (20 caractères au moins), écrit au journal.
  const [ecart, setEcart] = useState('');
  const accord = dec === 'accorde' || dec === 'accorde_partiel';
  const tot = nombre(aide) + nombre(pret);
  const plafond = Number(d.tableau?.plafond ?? 0);
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Décision écrite et motivée</h3>
      <div className="puces" role="radiogroup" aria-label="Décision">{AVIS.map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={dec === (k === 'accord' ? 'accorde' : k === 'accord_partiel' ? 'accorde_partiel' : k)} onClick={() => setDec(k === 'accord' ? 'accorde' : k === 'accord_partiel' ? 'accorde_partiel' : k)}>{t}</button>)}</div>
      {accord && (<>
        <div className="grille2">
          <label className="champ"><span>Part donnée (€)</span><input className="input" inputMode="decimal" value={aide} onChange={(e) => setAide(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          <label className="champ"><span>Part prêtée à 0 % (€)</span><input className="input" inputMode="decimal" value={pret} onChange={(e) => setPret(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
        </div>
        <p className="small" style={{ margin: 0 }}>Repère : foyer modeste, environ un quart prêté ; revenus moyens, moitié-moitié ; revenus confortables, tout prêté. Plafond aujourd’hui : <b>{euros(plafond)}</b>{tot > plafond ? <b className="erreur"> · dépassé</b> : ''}.</p>
        {nombre(pret) > 0 && <div className="grille2">
          <label className="champ"><span>Première mensualité après (mois)</span><input className="input" inputMode="numeric" value={differe} onChange={(e) => setDiffere(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
          <label className="champ"><span>Durée du remboursement (mois)</span><input className="input" inputMode="numeric" value={duree} onChange={(e) => setDuree(e.target.value.replace(/\D/g, '').slice(0, 2))} /><small>≈ {euros(mensualite(nombre(pret), Number(duree) || 0))} par mois, sans frais.</small></label>
        </div>}
      </>)}
      <label className="champ"><span>Motifs (2 à 4 lignes, liés aux critères)</span><textarea className="input" rows={3} value={motifs} onChange={(e) => setMotifs(e.target.value)} /></label>
      <label className="champ"><span>Motif (obligatoire si la décision va contre la majorité des votes)</span><textarea className="input" rows={2} value={ecart} onChange={(e) => setEcart(e.target.value)} maxLength={1000} /><small>20 caractères au moins dans ce cas. Il est conservé avec la décision et écrit au journal.</small></label>
      <label className="champ"><span>{dec === 'refuse' || dec === 'reporte' ? 'Conseils pour la suite (aides à demander, dossier à améliorer)' : 'Conditions (pièces, délai d’utilisation)'}</span><textarea className="input" rows={2} value={cond} onChange={(e) => setCond(e.target.value)} /></label>
      <button className="btn" disabled={envoi || !motifs.trim() || (accord && (tot <= 0 || tot > plafond))}
        onClick={() => agir('decider_avenir', { p_id: d.id, p_decision: dec, p_aide: accord ? nombre(aide) : 0, p_pret: accord ? nombre(pret) : 0, p_motifs: motifs, p_conditions: cond || null, p_differe: Number(differe) || 0, p_duree: Number(duree) || 0, p_motif_ecart: ecart.trim() || null }, 'La décision est enregistrée : le demandeur la voit dans son espace.')}>Enregistrer la décision</button>
    </section>
  );
}

function Versements({ d, envoi, agir }: { d: R; envoi: boolean; agir: Agir }) {
  // fin1 : la règle unique du double accord. Qui prépare et qui valide : l'un de la présidence, l'autre de la trésorerie.
  const { moi } = useAdmin();
  const place = placeArgent(moi?.fonction_bureau);
  const [part, setPart] = useState(Number(d.montant_aide) > 0 ? 'aide' : 'pret');
  const [montant, setMontant] = useState(''); const [presta, setPresta] = useState(d.prestataire ?? ''); const [ref, setRef] = useState('');
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Versement au prestataire</h3>
      <p className="small" style={{ margin: 0 }}>Virement direct à l’auto-école, l’école, le bailleur ou le fournisseur, sur facture ou devis signé, en une ou deux fois. Jamais d’espèces. Deux accords : la personne qui prépare et celle qui valide sont l’une de la présidence, l’autre de la trésorerie.</p>
      {(d.versements ?? []).map((v: R) => (
        <div key={v.id} className="av-vote"><b>{v.part === 'aide' ? 'Part donnée' : 'Part prêtée'} · {euros(v.montant)} → {v.prestataire}</b>
          <span>Préparé par {v.prepare_par}{v.valide_le ? ` · validé par ${v.valide_par} le ${fmtDate(v.valide_le, { dateStyle: 'short' })}` : ''}</span>
          {!v.valide_le && (v.prepare_moi ? <span className="small">En attente de l’accord de {place === 'presidence' ? 'la trésorière' : 'la présidence'}.</span>
            : !place ? <span className="small">En attente de la validation (présidence ou trésorière).</span>
            : v.prepare_place && v.prepare_place === place ? <span className="small">Préparé par {v.prepare_place === 'presidence' ? 'la présidence' : 'la trésorerie'} : en attente de l’accord de {v.prepare_place === 'presidence' ? 'la trésorière' : 'la présidence'}.</span>
            : <button className="btn sm" style={{ justifySelf: 'start' }} disabled={envoi} onClick={() => agir('valider_versement_avenir', { p_versement: v.id }, 'Versement validé.')}>Valider ce versement</button>)}
        </div>))}
      <div className="puces" role="radiogroup" aria-label="Part">
        {Number(d.montant_aide) > 0 && <button type="button" className="puce-choix" aria-pressed={part === 'aide'} onClick={() => setPart('aide')}>Part donnée ({euros(d.montant_aide)})</button>}
        {Number(d.montant_pret) > 0 && <button type="button" className="puce-choix" aria-pressed={part === 'pret'} onClick={() => setPart('pret')}>Part prêtée ({euros(d.montant_pret)})</button>}
      </div>
      <div className="grille2">
        <label className="champ"><span>Montant (€)</span><input className="input" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
        <label className="champ"><span>Payé à</span><input className="input" value={presta} onChange={(e) => setPresta(e.target.value)} /></label>
      </div>
      <label className="champ"><span>Référence (facture, devis)</span><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></label>
      {place && <button className="btn" disabled={envoi || nombre(montant) <= 0 || !presta.trim()} onClick={() => agir('preparer_versement_avenir', { p_id: d.id, p_part: part, p_montant: nombre(montant), p_prestataire: presta, p_reference: ref || null }, 'Versement préparé : il attend l’accord de l’autre partie (présidence ou trésorière).')}>Préparer le versement</button>}
    </section>
  );
}

function Remboursements({ d, decide, envoi, agir }: { d: R; decide: boolean; envoi: boolean; agir: Agir }) {
  const [montant, setMontant] = useState(''); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [moyen, setMoyen] = useState('virement');
  const reste = Math.max(Number(d.prete) - Number(d.rembourse), 0);
  return (
    <section className="panneau ad-pile">
      <h3 style={{ margin: 0 }}>Remboursement du prêt</h3>
      <p style={{ margin: 0 }}>Prêté : <b>{euros(d.prete)}</b> · rendu : <b>{euros(d.rembourse)}</b> · reste : <b>{euros(reste)}</b></p>
      {(d.remboursements ?? []).length > 0 && <ul style={{ margin: 0 }}>{d.remboursements.map((r: R, i: number) => <li key={i}>{fmtDate(r.date, { dateStyle: 'short' })} · {euros(r.montant)}{r.moyen ? ` · ${r.moyen}` : ''}</li>)}</ul>}
      {decide && reste > 0 && (<>
        <div className="grille2">
          <label className="champ"><span>Montant reçu (€)</span><input className="input" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          <label className="champ"><span>Reçu le</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <div className="puces">{['virement', 'prelevement', 'especes', 'cheque'].map((m) => <button key={m} type="button" className="puce-choix" aria-pressed={moyen === m} onClick={() => setMoyen(m)}>{m === 'prelevement' ? 'Virement permanent' : m.charAt(0).toUpperCase() + m.slice(1)}</button>)}</div>
        <button className="btn" disabled={envoi || nombre(montant) <= 0} onClick={() => agir('rembourser_avenir', { p_id: d.id, p_montant: nombre(montant), p_date: date, p_moyen: moyen }, 'Remboursement noté.')}>Noter ce remboursement</button>
        <p className="small" style={{ margin: 0 }}>En cas de retard : un rappel bienveillant, un appel, puis une médiation familiale avec un ancien choisi par les deux. Si la difficulté est réelle, le bureau abandonne la dette. Jamais de tribunal, jamais de nom affiché.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {d.statut !== 'mediation' && <button className="btn o sm" disabled={envoi} onClick={() => agir('changer_statut_avenir', { p_id: d.id, p_statut: 'mediation', p_message: 'Un membre de la famille vous propose une rencontre pour trouver ensemble une solution.' }, 'Médiation familiale ouverte.')}>Ouvrir une médiation familiale</button>}
          {d.statut === 'mediation' && <button className="btn o sm" disabled={envoi} onClick={() => agir('changer_statut_avenir', { p_id: d.id, p_statut: 'en_remboursement', p_message: 'Le remboursement reprend selon ce qui a été convenu.' }, 'Remboursement repris.')}>Reprise du remboursement</button>}
          <button className="btn o sm" disabled={envoi} onClick={async () => (await confirmer({ question: 'Abandonner le reste de la dette ?', detail: 'Décision du bureau, notée en comptabilité.', oui: 'Abandonner la dette', danger: true })) && agir('changer_statut_avenir', { p_id: d.id, p_statut: 'abandonne', p_message: 'La famille a décidé de ne plus vous demander le reste. Prenez soin de vous.' }, 'La dette est abandonnée.')}>Abandonner la dette</button>
        </div>
      </>)}
    </section>
  );
}
