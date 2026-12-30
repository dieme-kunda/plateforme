'use client';
// Espace membre, « Fonds d'avenir » : demander l'aide du fonds (permis, études, logement, outil, activité, village).
// Le membre voit AVANT de déposer ce qu'il peut demander (plafond indicatif du jour, forme, critères, échéancier simulé,
// versement au prestataire, contrat à signer), prépare son dossier guidé (montant demandé, pièces, aides publiques d'abord,
// lien avec sa demande), le dépose, le relit, signe son contrat, suit l'échéancier, ses quittances et ses documents.
// RPC : mes_dossiers_avenir, enregistrer_dossier_avenir, deposer_dossier_avenir, retirer_dossier_avenir, avenir_regles,
//       avenir_mes_demandes, ajouter_piece_avenir, retirer_piece_avenir, mon_suivi_avenir, avenir_document, renoncer_aide_avenir,
//       demander_amenagement_avenir, accord_accompagnant_avenir, dossiers_avenir_accompagnes, dossier_avenir_detail.
import { useCallback, useEffect, useState } from 'react';
import { fmtDate } from '@/lib/donnees';
import { Champ, Puces, messageErreur, sbClient } from '@/components/famille/commun';
import { AIDES_PUBLIQUES, FORMES, NATURES_PIECE, PIECES_CONSEILLEES, STATUTS_AIDE, TYPES_PROJET, euros, premiereMensualite, libForme, libPiece, libStatut, libType,
  nombre, resteACharge, simulerEcheancier, tonStatut, type Aide } from './commun';
import Contrat from './Contrat';
import { ouvrirDocument } from '@/components/bo/engagement/outils';
import { TITRES, ecrireAvenir } from './documents';
import './avenir.css';
import { confirmer } from '@/components/Confirmer';

type Dossier = Record<string, any>;
const ETAPES: [string, string][] = [
  ['Vous préparez', 'Votre projet, ce qu’il coûte, ce que vous demandez, les aides publiques déjà demandées, vos pièces (devis, bail…). Un membre du pôle concerné peut vous aider à remplir.'],
  ['La commission étudie', 'La présidence, la trésorerie et les membres désignés par le président lisent votre dossier. Un membre qui vous est proche se retire. S’il manque quelque chose, vous le voyez ici.'],
  ['Vous défendez votre projet', 'Vingt minutes en famille : vous présentez votre projet, la commission pose ses questions et vous donne des conseils. Huis clos ou visio si vous préférez.'],
  ['La commission décide', 'Vote sans vous, décision écrite et motivée, notifiée dans les 8 jours après la commission.'],
  ['Vous signez votre contrat', 'Dans l’application : vous écrivez vous-même la somme prêtée, vous signez, puis la présidence contresigne. Rien n’est versé avant.'],
  ['La maison paie directement', 'L’auto-école, l’école, le bailleur ou le fournisseur, par virement, sur présentation de la facture ou du devis. Jamais d’argent liquide.'],
  ['Vous rendez ce qui est prêté', 'Une part est donnée, une part est prêtée à 0 %, sans frais. Échéancier, quittances et rappels sont dans votre espace. En remboursant, vous permettez d’aider le suivant.'],
];
const DOCS_VISIBLES = ['decision', 'contrat', 'attestation_versement', 'quittance', 'rappel', 'mediation', 'mise_en_demeure', 'attestation_fin'];

export default function MonProjet() {
  const sb = sbClient();
  const [l, setL] = useState<Dossier[] | null>(null);
  const [regles, setRegles] = useState<Dossier | null>(null);
  const [accomp, setAccomp] = useState<Dossier[]>([]);
  const [edit, setEdit] = useState<Dossier | null>(null);
  const [info, setInfo] = useState('');
  const charger = useCallback(() => {
    sb.rpc('mes_dossiers_avenir').then(({ data }) => setL((data ?? []) as Dossier[]));
    sb.rpc('avenir_regles').then(({ data }) => setRegles((data as Dossier) ?? null));
    sb.rpc('dossiers_avenir_accompagnes').then(({ data }) => setAccomp((data ?? []) as Dossier[]));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  if (edit) return <Formulaire initial={edit} regles={regles} fini={(m) => { setEdit(null); setInfo(m); charger(); }} annuler={() => { setEdit(null); charger(); }} />;
  const enCours = (l ?? []).filter((d) => !['clos', 'abandonne', 'solde', 'refuse'].includes(d.statut));
  return (
    <div className="es-pile av-projet">
      <header className="es-titre">
        <h2>Fonds d’avenir</h2>
        <p>Permis, études, logement, outil de travail, activité, projet au village : la maison peut vous aider à financer ce qui compte pour votre avenir. Une part est donnée, une part est prêtée sans intérêt, et vous défendez votre projet devant la commission, en famille.</p>
      </header>
      {info && <p className="succes" role="status">{info}</p>}

      {l === null ? <p>…</p> : l.map((d) => <CarteDossier key={d.id} d={d} modifier={() => setEdit(d)} recharger={charger} />)}
      {l !== null && !enCours.length && (
        <button className="btn xl" onClick={() => setEdit({ type: 'permis', aides: [], audition_mode: 'famille' })}>Préparer mon dossier</button>)}

      {regles && <CeQueVousPouvezDemander r={regles} />}

      {accomp.length > 0 && (
        <section className="av-etapes" aria-labelledby="t-av-accomp">
          <h2 id="t-av-accomp">Les dossiers que j’accompagne</h2>
          <p className="small">Avec l’accord de la personne. Vous pouvez la conseiller ; vous ne votez jamais sur son dossier.</p>
          <ul className="av-liste">{accomp.map((a) => <li key={a.id}><b>{a.numero} · {a.demandeur}</b> — {a.titre} · <span className={`pastille ${tonStatut(a.statut)}`}>{libStatut(a.statut)}</span>{a.message_commission ? <span className="small"> · « {a.message_commission} »</span> : ''}</li>)}</ul>
        </section>)}

      <section className="av-etapes" aria-labelledby="t-av-etapes">
        <h2 id="t-av-etapes">Comment ça se passe</h2>
        <ol>{ETAPES.map(([t, x]) => <li key={t}><b>{t}</b><span>{x}</span></li>)}</ol>
        <p className="small">La maison demande toujours d’abord les aides publiques (bourses, permis à 1 € par jour, Visale, Avance Loca-Pass, Initiative France…) : le fonds complète ce qui reste à payer. Elle ne se porte pas caution et ne remplace pas la banque ; pour un prêt bancaire, elle vous aide à préparer votre dossier.</p>
      </section>
    </div>
  );
}

/** Ce que l'on peut demander, AVANT de déposer : plafond du jour, forme, critères, contrat, versement. */
function CeQueVousPouvezDemander({ r }: { r: Dossier }) {
  const ex = simulerEcheancier(440, 10);
  return (
    <section className="av-etapes" aria-labelledby="t-av-regles">
      <h2 id="t-av-regles">Ce que vous pouvez demander</h2>
      <ul className="av-liste">
        <li><b>Jusqu’à environ {euros(r.plafond)} aujourd’hui</b> : une aide ne dépasse pas {r.plafond_pct} % de ce que le fonds a de disponible le jour de la décision. Ce plafond bouge avec les cotisations, les dons et les remboursements.</li>
        <li><b>Une part donnée, une part prêtée à 0 %, ou les deux</b> : vous dites ce que vous préférez, la commission décide selon votre situation.</li>
        <li><b>Le prêt est sans intérêt, sans frais, sans pénalité</b> : jusqu’à {r.duree_max_mois} mois, avec un délai avant la première mensualité si besoin (jusqu’à {r.differe_max_mois} mois). Par exemple, {euros(440)} sur 10 mois = {ex.n} mensualités de {euros(ex.m)}.</li>
        <li><b>Un contrat écrit, signé dans l’application</b> : vous écrivez vous-même la somme prêtée, puis la présidence contresigne. Rien n’est versé avant.</li>
        <li><b>L’argent va directement au prestataire</b> (auto-école, école, bailleur, fournisseur), par virement, sur présentation de la facture ou du devis, avec l’accord de deux personnes (présidence et trésorerie).</li>
        <li><b>Une réponse écrite et motivée, dans les {r.delai_decision_jours} jours</b> après la commission.</li>
      </ul>
      <h3 className="av-h3">Les critères de la commission (sur 100)</h3>
      <ul className="av-criteres">{(r.criteres ?? []).map((c: Dossier) => <li key={c.cle}><span>{c.titre}</span><b>{c.sur}</b></li>)}</ul>
    </section>
  );
}

function CarteDossier({ d, modifier, recharger }: { d: Dossier; modifier: () => void; recharger: () => void }) {
  const sb = sbClient();
  const [err, setErr] = useState('');
  const [relire, setRelire] = useState(false);
  const pret = Number(d.montant_pret ?? 0), aide = Number(d.montant_aide ?? 0), rendu = Number(d.rembourse ?? 0);
  const brouillon = ['brouillon', 'incomplet'].includes(d.statut);
  const decide = !['brouillon', 'depose', 'incomplet', 'instruction', 'audition', 'deliberation'].includes(d.statut);
  const retirer = async () => {
    if (!(await confirmer({ question: 'Retirer ce dossier ?', detail: 'Vous pourrez en déposer un autre plus tard.', oui: 'Retirer le dossier' }))) return;
    const { error } = await sb.rpc('retirer_dossier_avenir', { p_id: d.id });
    if (error) setErr(messageErreur(error)); else recharger();
  };
  const renoncer = async () => {
    if (!(await confirmer({ question: 'Renoncer à cette aide ?', detail: 'Le dossier sera clos et rien ne sera versé.', oui: 'Renoncer', danger: true }))) return;
    const { error } = await sb.rpc('renoncer_aide_avenir', { p_id: d.id });
    if (error) setErr(messageErreur(error)); else recharger();
  };
  return (
    <article className="av-carte">
      <div className="av-tete">
        <div><b>{d.titre || libType(d.type)}</b><span>{libType(d.type)}{d.beneficiaire ? ` · pour ${d.beneficiaire}` : ''}{d.numero ? ` · dossier ${d.numero}` : ''}{Number(d.montant_demande) > 0 ? ` · demandé ${euros(d.montant_demande)}` : ''}</span></div>
        <span className={`pastille ${tonStatut(d.statut)}`}>{libStatut(d.statut)}</span>
      </div>
      {brouillon && Number(d.cout_total) > 0 && <p className="small" style={{ margin: 0 }}>Coût {euros(d.cout_total)} · reste à financer {euros(resteACharge(Number(d.cout_total), d.aides ?? [], Number(d.apport ?? 0)))}{d.pieces ? ` · ${d.pieces} pièce(s)` : ''}</p>}
      {/* le message d'étape de la commission (ex. « passe à l'étude… pour l'audition ») n'a plus de sens une fois la décision prise */}
      {!decide && d.message_commission && <p className="av-msg"><b>La commission :</b> {d.message_commission}</p>}
      {d.statut === 'audition' && d.audition_le && <p className="av-msg"><b>Votre audition :</b> {fmtDate(d.audition_le, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}{d.audition_lieu ? `, ${d.audition_lieu}` : ''}. Préparez 5 minutes pour présenter votre projet : pourquoi, combien, ce que vous avez déjà fait.</p>}
      {decide && ['contrat_a_signer', 'accorde', 'accorde_partiel', 'verse_partiel', 'verse', 'en_remboursement', 'en_retard', 'suspendu', 'mediation', 'solde'].includes(d.statut) && (
        <div className="av-decision">
          {aide > 0 && <p><b>{euros(aide)}</b> donnés par la maison</p>}
          {pret > 0 && <p><b>{euros(pret)}</b> prêtés à 0 %, sans frais : {simulerEcheancier(pret, d.duree_mois).n} mensualités d’environ {euros(simulerEcheancier(pret, d.duree_mois).m)}{(d.echeances ?? []).length ? `, la première le ${fmtDate(d.echeances[0].date_echeance, { dateStyle: 'long' })}` : `, ${premiereMensualite(d.differe_mois)}`}.</p>}
          {pret > 0 && Number(d.prete) > 0 && <p>Déjà rendu : <b>{euros(rendu)}</b> · reste : <b>{euros(Math.max(Number(d.prete) - rendu, 0))}</b></p>}
          {d.motifs && <p className="small">« {d.motifs} »</p>}
          {d.conditions && <p className="small"><b>Conditions :</b> {d.conditions}</p>}
          {d.conditions_suspensives && <p className="small"><b>Avant tout versement :</b> {d.conditions_suspensives}{d.conditions_avant ? `, avant le ${fmtDate(d.conditions_avant, { dateStyle: 'long' })}` : ''}{d.conditions_levees_le ? (d.conditions_issue === 'ecartee' ? ' — la commission a écarté cette condition.' : ' — c’est fait.') : '. Envoyez le justificatif à la commission dès que vous l’avez (pièce jointe).'}</p>}
        </div>)}
      {d.statut === 'contrat_a_signer' && <Contrat dossierId={d.id} role="beneficiaire" fini={recharger} />}
      {['refuse', 'reporte'].includes(d.statut) && d.motifs && <p className="av-msg"><b>Pourquoi :</b> {d.motifs}{d.conditions ? ` ${d.conditions}` : ''}</p>}
      {decide && d.statut !== 'contrat_a_signer' && <Suivi d={d} recharger={recharger} />}
      {relire && <Relecture d={d} />}
      {err && <p className="erreur" role="alert">{err}</p>}
      <div className="av-actions">
        {brouillon && <button className="btn sm" onClick={modifier}>{d.statut === 'incomplet' ? 'Compléter mon dossier' : 'Continuer mon dossier'}</button>}
        {!brouillon && <button className="lien" aria-expanded={relire} onClick={() => setRelire(!relire)}>{relire ? 'Fermer' : 'Relire mon dossier'}</button>}
        {['brouillon', 'depose', 'incomplet', 'instruction', 'audition'].includes(d.statut) && <button className="lien" onClick={retirer}>Retirer ce dossier</button>}
        {d.statut === 'contrat_a_signer' && <button className="lien" onClick={renoncer}>Renoncer à cette aide</button>}
      </div>
    </article>
  );
}

/** Ce que le membre a déposé, tel que la commission le lit. */
function Relecture({ d }: { d: Dossier }) {
  return (
    <div className="av-relecture">
      <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{d.description}</p>
      <p className="small" style={{ margin: 0 }}>Coût {euros(d.cout_total)}{Number(d.apport) > 0 ? ` · apport ${euros(d.apport)}` : ''} · demandé {euros(d.montant_demande)}{d.forme_souhaitee ? ` · ${libForme(d.forme_souhaitee)}` : ''}{d.prestataire ? ` · payé à ${d.prestataire}` : ''}{d.devis_reference ? ` · ${d.devis_reference}` : ''}{d.date_limite ? ` · avant le ${fmtDate(d.date_limite, { dateStyle: 'long' })}` : ''}</p>
      {(d.aides ?? []).length > 0 && <p className="small" style={{ margin: 0 }}>Aides : {(d.aides as Aide[]).map((a) => `${a.nom} (${STATUTS_AIDE.find(([k]) => k === a.statut)?.[1] ?? a.statut})`).join(', ')}{d.aides_explication ? ` — ${d.aides_explication}` : ''}</p>}
      {d.accompagnant && <p className="small" style={{ margin: 0 }}>Vous êtes accompagné par {d.accompagnant}{d.accord_accompagnant ? ', qui peut lire ce dossier' : ''}.</p>}
    </div>
  );
}

/** Après la décision : documents, versements, échéancier, quittances, demande de pause ou d'allongement. */
function Suivi({ d, recharger }: { d: Dossier; recharger: () => void }) {
  const sb = sbClient();
  const [s, setS] = useState<Dossier | null>(null);
  const [err, setErr] = useState('');
  const [am, setAm] = useState<{ nature: string; mois: string; motif: string } | null>(null);
  const charger = useCallback(() => sb.rpc('mon_suivi_avenir', { p_id: d.id }).then(({ data, error }) => { if (error) setErr(messageErreur(error)); else setS(data as Dossier); }), [sb, d.id]);
  useEffect(() => { charger(); }, [charger]);
  if (!s) return err ? <p className="erreur">{err}</p> : null;
  const ouvrir = async (doc: Dossier) => {
    const f = ouvrirDocument();
    if (doc.nature === 'contrat') {
      const { data, error } = await sb.rpc('avenir_contrat', { p_id: d.id });
      if (error) { f.w?.close(); return setErr(messageErreur(error)); }
      return ecrireAvenir(f, 'contrat', data as Dossier);
    }
    const { data, error } = await sb.rpc('avenir_document', { p_doc: doc.id });
    if (error) { f.w?.close(); return setErr(messageErreur(error)); }
    ecrireAvenir(f, (data as Dossier).nature, (data as Dossier).donnees);
  };
  const echeancier = () => { const f = ouvrirDocument(); ecrireAvenir(f, 'echeancier', { dossier: d.numero, echeances: s.echeances, prete: s.prete, rendu: s.rendu, reste: s.reste, montant_pret: d.montant_pret }, `Échéancier ${d.numero}`); };
  const demander = async () => {
    if (!am) return;
    const { error } = await sb.rpc('demander_amenagement_avenir', { p_id: d.id, p_nature: am.nature, p_mois: Number(am.mois) || 0, p_motif: am.motif || null });
    if (error) return setErr(messageErreur(error));
    setAm(null); charger(); recharger();
  };
  const enAttente = (s.amenagements ?? []).find((a: Dossier) => a.statut === 'demande');
  const enCoursPret = ['en_remboursement', 'en_retard', 'suspendu', 'mediation'].includes(d.statut);
  return (
    <div className="av-suivi">
      {(s.versements ?? []).length > 0 && (<>
        <h3 className="av-h3">Ce que la maison a payé</h3>
        <ul className="av-liste">{s.versements.map((v: Dossier) => <li key={v.numero}>{fmtDate(v.le, { dateStyle: 'medium' })} · {euros(v.montant)} à {v.prestataire} ({v.part === 'aide' ? 'part donnée' : 'part prêtée'})</li>)}</ul>
      </>)}
      {(s.echeances ?? []).length > 0 && (<>
        <h3 className="av-h3">Mon échéancier <button type="button" className="lien" onClick={echeancier}>imprimer</button></h3>
        {Number(s.jours_retard) > 0 && <p className="av-msg">Une mensualité a du retard. Si c’est difficile en ce moment, demandez une pause ou plus de temps ci-dessous : c’est sans frais.</p>}
        <table className="av-table"><thead><tr><th>Date</th><th>Montant</th><th>État</th></tr></thead><tbody>
          {s.echeances.map((e: Dossier) => <tr key={e.rang}><td>{fmtDate(e.date_echeance, { dateStyle: 'medium' })}</td><td>{euros(e.montant)}</td><td>{e.etat === 'payee' ? 'Payée' : e.etat === 'partielle' ? `En partie (${euros(e.paye)})` : e.etat === 'en_retard' ? 'En retard' : 'À venir'}</td></tr>)}
        </tbody></table>
        <p className="small" style={{ margin: 0 }}>Rendu : {euros(s.rendu)} · reste : {euros(s.reste)}. Vous pouvez rembourser plus tôt, sans frais.</p>
      </>)}
      {enCoursPret && !enAttente && !am && <button type="button" className="btn o sm" onClick={() => setAm({ nature: 'suspension', mois: '2', motif: '' })}>Demander une pause ou plus de temps</button>}
      {enAttente && <p className="small">Votre demande ({enAttente.nature === 'suspension' ? 'pause' : 'plus de temps'}, {enAttente.mois} mois) attend la réponse écrite de la commission.</p>}
      {(s.amenagements ?? []).filter((a: Dossier) => a.statut !== 'demande').map((a: Dossier) => <p key={a.id} className="small" style={{ margin: 0 }}>{a.nature === 'suspension' ? 'Pause' : 'Allongement'} de {a.mois} mois : {a.statut === 'accepte' ? 'acceptée' : 'refusée'}. « {a.reponse} »</p>)}
      {am && (
        <div className="panneau ad-pile">
          <Puces multiple={false} label="Ce que je demande" options={[['suspension', 'Une pause'], ['allongement', 'Plus de temps']]} valeur={am.nature} onChange={(v: string) => v && setAm({ ...am, nature: v })} />
          <label className="champ"><span>Combien de mois ? (1 à 12)</span><input className="input" inputMode="numeric" value={am.mois} onChange={(e) => setAm({ ...am, mois: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
          <label className="champ"><span>Ce qui se passe (facultatif, reste confidentiel)</span><textarea className="input" rows={2} maxLength={1000} value={am.motif} onChange={(e) => setAm({ ...am, motif: e.target.value })} /></label>
          <div className="fa-boutons"><button className="btn" onClick={demander}>Envoyer ma demande</button><button className="lien" onClick={() => setAm(null)}>Annuler</button></div>
        </div>)}
      {(s.documents ?? []).length > 0 && (<>
        <h3 className="av-h3">Mes documents</h3>
        <ul className="av-liste">{s.documents.filter((x: Dossier) => DOCS_VISIBLES.includes(x.nature)).map((x: Dossier) => <li key={x.id}><button type="button" className="lien" onClick={() => ouvrir(x)}>{TITRES[x.nature] ?? x.nature} {x.numero}</button> <span className="small">· {fmtDate(x.le, { dateStyle: 'medium' })}</span></li>)}</ul>
      </>)}
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

function Formulaire({ initial, regles, fini, annuler }: { initial: Dossier; regles: Dossier | null; fini: (m: string) => void; annuler: () => void }) {
  const sb = sbClient();
  const [f, setF] = useState<Dossier>({
    id: initial.id ?? null, type: initial.type ?? 'permis', beneficiaire: initial.beneficiaire ?? '', beneficiaire_mineur: !!initial.beneficiaire_mineur, titre: initial.titre ?? '',
    description: initial.description ?? '', cout_total: initial.cout_total ? String(initial.cout_total) : '', apport: initial.apport && Number(initial.apport) > 0 ? String(initial.apport) : '',
    montant_demande: initial.montant_demande ? String(initial.montant_demande) : '', forme_souhaitee: initial.forme_souhaitee ?? 'mixte',
    prestataire: initial.prestataire ?? '', devis_reference: initial.devis_reference ?? '', date_limite: initial.date_limite ?? '',
    aides_explication: initial.aides_explication ?? '', demande_id: initial.demande_id ?? '', accord_accompagnant: !!initial.accord_accompagnant,
    audition_mode: initial.audition_mode ?? 'famille', famille_invitee: initial.famille_invitee ?? '',
  });
  const [aides, setAides] = useState<Aide[]>(() => {
    const deja = (initial.aides ?? []) as Aide[];
    return deja.length ? deja : (AIDES_PUBLIQUES[initial.type ?? 'permis'] ?? []).map((nom) => ({ nom, statut: 'a_demander', montant: '' }));
  });
  const [demandes, setDemandes] = useState<Dossier[]>([]);
  const [pieces, setPieces] = useState<Dossier[]>([]);
  const [natPiece, setNatPiece] = useState('devis');
  const [autreAide, setAutreAide] = useState('');
  const [duree, setDuree] = useState('10');
  const [accord, setAccord] = useState(false);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => { sb.rpc('avenir_mes_demandes').then(({ data }) => setDemandes((data ?? []) as Dossier[])); }, [sb]);
  const chargerPieces = useCallback((id: string) => sb.rpc('mon_suivi_avenir', { p_id: id }).then(({ data }) => setPieces(((data as Dossier)?.pieces ?? []) as Dossier[])), [sb]);
  useEffect(() => { if (f.id) chargerPieces(f.id); }, [f.id, chargerPieces]);
  const maj = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const changerType = (t: string) => {
    maj('type', t);
    setAides((a) => [...a.filter((x) => x.statut !== 'a_demander'), ...(AIDES_PUBLIQUES[t] ?? []).filter((n) => !a.some((x) => x.nom === n && x.statut !== 'a_demander')).map((nom) => ({ nom, statut: 'a_demander', montant: '' }))]);
  };
  const reste = resteACharge(nombre(f.cout_total), aides, nombre(f.apport));
  const demande = nombre(f.montant_demande);
  const plafond = Number(regles?.plafond ?? 0);
  const partPret = f.forme_souhaitee === 'pret' ? demande : f.forme_souhaitee === 'mixte' ? Math.round(demande / 2) : 0;
  const sim = simulerEcheancier(partPret, Number(duree) || 0);
  const toutesADemander = aides.filter((a) => a.nom.trim()).length > 0 && aides.filter((a) => a.nom.trim()).every((a) => a.statut === 'a_demander');
  const demandeChoisie = demandes.find((x) => x.id === f.demande_id);

  const sauver = async (): Promise<string | null> => {
    const { data: id, error } = await sb.rpc('enregistrer_dossier_avenir', { p: { ...f, demande_id: f.demande_id || null, date_limite: f.date_limite || null, aides: aides.filter((a) => a.nom.trim()) } });
    if (error) { setErr(messageErreur(error)); return null; }
    maj('id', id); return id as string;
  };
  const enregistrer = async (deposer: boolean) => {
    setErr(''); setEnvoi(true);
    const id = await sauver();
    if (!id) return setEnvoi(false);
    if (!deposer) { setEnvoi(false); return fini('Votre dossier est enregistré en brouillon. Vous pouvez le reprendre quand vous voulez.'); }
    const { data: num, error: e2 } = await sb.rpc('deposer_dossier_avenir', { p_id: id, p_consentement: accord });
    setEnvoi(false);
    if (e2) return setErr(messageErreur(e2));
    fini(`Votre dossier ${num} est déposé. La commission vous répond ici ; vous serez prévenu de chaque étape.`);
  };
  const joindre = async (fichier: File | undefined) => {
    if (!fichier) return;
    if (fichier.size > 10 * 1024 * 1024) return setErr('Fichier trop lourd : 10 Mo au plus.');
    if (!/^(application\/pdf|image\/(jpeg|png|webp|heic))$/.test(fichier.type)) return setErr('Joignez un PDF ou une photo (JPG, PNG).');
    setErr(''); setEnvoi(true);
    const id = f.id ?? (await sauver());
    if (!id) return setEnvoi(false);
    const ext = (fichier.name.split('.').pop() ?? 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'pdf';
    const chemin = `${id}/${crypto.randomUUID()}.${ext}`;
    const up = await sb.storage.from('avenir').upload(chemin, fichier, { contentType: fichier.type, upsert: false });
    if (up.error) { setEnvoi(false); return setErr('Le fichier n’a pas pu être envoyé. Réessayez.'); }
    const { error } = await sb.rpc('ajouter_piece_avenir', { p_id: id, p_nature: natPiece, p_libelle: libPiece(natPiece), p_chemin: chemin, p_nom_fichier: fichier.name.slice(0, 200), p_taille: fichier.size });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    chargerPieces(id);
  };
  const retirerPiece = async (p: Dossier) => {
    const { error } = await sb.rpc('retirer_piece_avenir', { p_piece: p.id });
    if (error) return setErr(messageErreur(error));
    if (f.id) chargerPieces(f.id);
  };
  const voirPiece = async (p: Dossier) => {
    const { data } = await sb.storage.from('avenir').createSignedUrl(p.chemin, 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
  };

  return (
    <div className="es-pile av-projet">
      <header className="es-titre"><h2>{f.id ? 'Mon dossier' : 'Préparer mon dossier'}</h2>
        <p>Prenez votre temps : tout est gardé en brouillon jusqu’à ce que vous le déposiez.</p></header>
      <div className="panneau av-form">
        <Champ label="Quel projet ?"><Puces multiple={false} label="Type de projet" options={TYPES_PROJET} valeur={f.type} onChange={(v: string) => v && changerType(v)} /></Champ>
        {f.type === 'pret_bancaire' && <p className="fa-note" role="note"><span>La maison ne prête pas à la place de la banque et ne se porte pas caution. Elle vous aide à préparer le dossier (budget, justificatifs) et peut aider pour l’apport.</span></p>}
        <Champ label="Pour qui ?" facultatif aide="Laissez vide si c’est pour vous. Pour un enfant, écrivez son prénom : c’est vous qui signez le contrat."><input className="input" maxLength={60} value={f.beneficiaire} onChange={(e) => maj('beneficiaire', e.target.value)} placeholder="Par exemple : Elijah" /></Champ>
        {f.beneficiaire.trim() && <label className="coche"><input type="checkbox" checked={f.beneficiaire_mineur} onChange={(e) => maj('beneficiaire_mineur', e.target.checked)} /><span>C’est un enfant mineur dont je suis le représentant légal.</span></label>}
        <Champ label="Le projet en quelques mots"><input className="input" maxLength={140} value={f.titre} onChange={(e) => maj('titre', e.target.value)} placeholder="Par exemple : Permis B pour aller travailler" /></Champ>
        <Champ label="Racontez votre projet" aide="Pourquoi ce projet, pourquoi maintenant, ce qu’il va changer pour vous. Sur téléphone, vous pouvez dicter avec le micro du clavier. N’écrivez ni RIB ni numéro de sécurité sociale.">
          <textarea className="input" rows={5} maxLength={3000} value={f.description} onChange={(e) => maj('description', e.target.value)} /></Champ>
        <div className="grille2">
          <Champ label="Combien coûte le projet ?"><input className="input" inputMode="decimal" value={f.cout_total} onChange={(e) => maj('cout_total', e.target.value.replace(/[^\d.,]/g, ''))} placeholder="En euros" /></Champ>
          <Champ label="Ce que vous mettez vous-même" facultatif aide="Pas obligatoire. Même une petite somme montre votre engagement."><input className="input" inputMode="decimal" value={f.apport} onChange={(e) => maj('apport', e.target.value.replace(/[^\d.,]/g, ''))} placeholder="En euros" /></Champ>
        </div>

        <fieldset className="av-aides"><legend>D’abord, les aides publiques</legend>
          <p className="small" style={{ margin: 0 }}>La maison complète ce que l’État, la Région, le Département, Action Logement ou la Caf ne paient pas. Dites où vous en êtes pour chaque aide ; le pôle concerné peut vous aider à les demander. Pour déposer, demandez-en au moins une, ou expliquez pourquoi vous n’y avez pas droit.</p>
          {aides.map((a, i) => (
            <div key={i} className="av-aide">
              <b>{a.nom}</b>
              <div className="puces" role="radiogroup" aria-label={a.nom}>
                {STATUTS_AIDE.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={a.statut === k} className="puce-choix" aria-pressed={a.statut === k} onClick={() => setAides(aides.map((x, j) => (j === i ? { ...x, statut: k } : x)))}>{t}</button>)}
              </div>
              {a.statut === 'obtenue' && <input className="input" inputMode="decimal" style={{ maxWidth: 180 }} value={a.montant ?? ''} onChange={(e) => setAides(aides.map((x, j) => (j === i ? { ...x, montant: e.target.value.replace(/[^\d.,]/g, '') } : x)))} placeholder="Montant obtenu" aria-label={`Montant obtenu : ${a.nom}`} />}
            </div>))}
          <div className="av-ajout"><input className="input" value={autreAide} maxLength={120} onChange={(e) => setAutreAide(e.target.value)} placeholder="Une autre aide demandée ?" />
            <button type="button" className="btn o sm" disabled={!autreAide.trim()} onClick={() => { setAides([...aides, { nom: autreAide.trim(), statut: 'demandee', montant: '' }]); setAutreAide(''); }}>Ajouter</button></div>
          {(toutesADemander || aides.some((a) => a.statut === 'pas_droit')) && (
            <Champ label="Pourquoi ces aides ne sont pas demandées ?" aide="Par exemple : « j’ai 31 ans, le permis à 1 € s’arrête à 25 ans »."><textarea className="input" rows={2} maxLength={1000} value={f.aides_explication} onChange={(e) => maj('aides_explication', e.target.value)} /></Champ>)}
        </fieldset>

        {nombre(f.cout_total) > 0 && <p className="av-reste">Reste à financer : <b>{euros(reste)}</b></p>}
        <Champ label="Combien demandez-vous à la maison ?" aide={plafond > 0 ? `Plafond indicatif aujourd’hui : environ ${euros(plafond)}. La commission décide du montant.` : 'La commission décide du montant.'}>
          <input className="input" inputMode="decimal" value={f.montant_demande} onChange={(e) => maj('montant_demande', e.target.value.replace(/[^\d.,]/g, ''))} placeholder={reste > 0 ? `Par exemple ${euros(reste)}` : 'En euros'} /></Champ>
        {demande > plafond && plafond > 0 && <p className="fa-note" role="note"><span>C’est au-dessus du plafond du jour : la commission pourra accorder une partie, ou vous conseiller d’autres aides.</span></p>}
        <Champ label="Sous quelle forme ?" aide="Vous dites ce que vous préférez ; la commission décide selon votre situation.">
          <div className="tuiles petites" role="radiogroup">
            {FORMES.map(([k, t, x]) => <button key={k} type="button" role="radio" aria-checked={f.forme_souhaitee === k} className="tuile" aria-pressed={f.forme_souhaitee === k} onClick={() => maj('forme_souhaitee', k)}><b>{t}</b>{x && <span>{x}</span>}</button>)}
          </div></Champ>
        {partPret > 0 && (
          <div className="av-simul">
            <label className="champ"><span>Simulation : rembourser {euros(partPret)} en</span>
              <select className="input" value={duree} onChange={(e) => setDuree(e.target.value)}>{[6, 10, 12, 18, 24, 36, 48].map((n) => <option key={n} value={n}>{n} mois</option>)}</select></label>
            <p style={{ margin: 0 }}><b>{sim.n} mensualités de {euros(sim.m)}</b>{sim.derniere !== sim.m ? ` (la dernière de ${euros(sim.derniere)})` : ''}, sans intérêt ni frais. Ce n’est qu’une simulation : la commission fixe la durée avec vous.</p>
          </div>)}
        <Champ label="À qui la maison paierait-elle ?" facultatif aide="L’auto-école, l’école, le bailleur, le magasin… La maison paie toujours directement, par virement, sur présentation de la facture ou du devis."><input className="input" maxLength={140} value={f.prestataire} onChange={(e) => maj('prestataire', e.target.value)} /></Champ>
        <div className="grille2">
          <Champ label="Référence du devis" facultatif><input className="input" maxLength={140} value={f.devis_reference} onChange={(e) => maj('devis_reference', e.target.value)} placeholder="Par exemple : devis n° 118 du 12/12" /></Champ>
          <Champ label="Date limite" facultatif aide="Signature du bail, début de la formation…"><input className="input" type="date" value={f.date_limite ?? ''} onChange={(e) => maj('date_limite', e.target.value)} /></Champ>
        </div>

        <fieldset className="av-aides"><legend>Mes pièces</legend>
          <p className="small" style={{ margin: 0 }}>Conseillé pour ce projet : {(PIECES_CONSEILLEES[f.type] ?? ['devis']).map(libPiece).join(', ')}. PDF ou photo, 10 Mo au plus. Seuls vous, la commission (sauf un membre qui s’est retiré) et la personne qui vous accompagne, si vous l’acceptez, peuvent les ouvrir. Elles sont effacées 30 jours après la fin du dossier.</p>
          {pieces.map((p) => <div key={p.id} className="av-piece"><button type="button" className="lien" onClick={() => voirPiece(p)}>{libPiece(p.nature)} · {p.nom_fichier}</button><button type="button" className="lien" onClick={() => retirerPiece(p)}>Retirer</button></div>)}
          <div className="av-ajout">
            <select className="input" value={natPiece} onChange={(e) => setNatPiece(e.target.value)} aria-label="Type de pièce">{NATURES_PIECE.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
            <label className="btn o sm">Joindre un fichier<input type="file" className="sr" accept="application/pdf,image/*" onChange={(e) => { joindre(e.target.files?.[0]); e.target.value = ''; }} /></label>
          </div>
        </fieldset>

        {demandes.length > 0 && (
          <Champ label="Ce dossier fait suite à une demande ?" facultatif aide="Reliez-le à votre demande : la personne qui la suit peut vous accompagner.">
            <select className="input" value={f.demande_id ?? ''} onChange={(e) => maj('demande_id', e.target.value)}>
              <option value="">Non</option>{demandes.map((x) => <option key={x.id} value={x.id}>{x.numero} · {x.objet}</option>)}
            </select></Champ>)}
        {demandeChoisie?.referent && <label className="coche"><input type="checkbox" checked={f.accord_accompagnant} onChange={(e) => maj('accord_accompagnant', e.target.checked)} /><span>J’accepte que {demandeChoisie.referent}, qui suit ma demande, lise ce dossier pour m’accompagner. Elle ou il ne vote jamais sur mon dossier.</span></label>}

        <Champ label="Mon audition">
          <div className="tuiles petites" role="radiogroup">
            {([['famille', 'En famille', 'Des proches que vous choisissez peuvent venir vous soutenir.'], ['huis_clos', 'À huis clos', 'Seulement vous et la commission.'], ['visio', 'En visio', 'Si vous êtes loin.']] as const).map(([k, t, x]) => (
              <button key={k} type="button" role="radio" aria-checked={f.audition_mode === k} className="tuile" aria-pressed={f.audition_mode === k} onClick={() => maj('audition_mode', k)}><b>{t}</b><span>{x}</span></button>))}
          </div></Champ>
        {f.audition_mode === 'famille' && <Champ label="Qui voulez-vous à vos côtés ?" facultatif aide="Un ancien, un parrain, un parent… Ils écoutent et encouragent, ils ne votent pas."><input className="input" maxLength={300} value={f.famille_invitee} onChange={(e) => maj('famille_invitee', e.target.value)} /></Champ>}
        <label className="coche"><input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} /><span>J’accepte que la commission du Fonds d’avenir (la présidence, la trésorerie et les membres désignés par le président) lise mon dossier et mes pièces. Elle le garde confidentiel ; un membre qui m’est proche se retire.</span></label>
        {err && <p className="erreur" role="alert">{err}</p>}
        <div className="fa-boutons fa-actions">
          <button className="btn" disabled={envoi || !accord || demande <= 0} onClick={() => enregistrer(true)}>{envoi ? 'Envoi…' : 'Déposer mon dossier'}</button>
          <button className="btn o" disabled={envoi} onClick={() => enregistrer(false)}>Garder en brouillon</button>
          <button className="lien" disabled={envoi} onClick={annuler}>Annuler</button>
        </div>
      </div>
    </div>
  );
}
