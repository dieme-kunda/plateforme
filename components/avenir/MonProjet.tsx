'use client';
// Espace membre, « Mon projet » : demander l'aide du fonds d'avenir (permis, études, logement, outil, activité, village).
// Le membre prépare son dossier (brouillon), le dépose, suit les étapes et, s'il y a un prêt, son remboursement.
// RPC : mes_dossiers_avenir, enregistrer_dossier_avenir, deposer_dossier_avenir, retirer_dossier_avenir.
import { useCallback, useEffect, useState } from 'react';
import { fmtDate } from '@/lib/donnees';
import { Champ, Puces, messageErreur, sbClient } from '@/components/famille/commun';
import { AIDES_PUBLIQUES, STATUTS_AIDE, TYPES_PROJET, euros, libStatut, libType, mensualite, nombre, resteACharge, tonStatut, type Aide } from './commun';
import './avenir.css';
import { confirmer } from '@/components/Confirmer';

type Dossier = Record<string, any>;
const ETAPES: [string, string][] = [
  ['Vous préparez', 'Votre projet, ce qu’il coûte, les aides publiques déjà demandées. Un membre du pôle concerné peut vous aider à remplir.'],
  ['La commission étudie', 'Le président, la trésorière et le pôle Juridique lisent votre dossier. S’il manque quelque chose, vous le voyez ici.'],
  ['Vous défendez votre projet', 'Vingt minutes en famille : vous présentez votre projet, la commission pose ses questions et vous donne des conseils. Huis clos ou visio si vous préférez.'],
  ['La commission décide', 'Vote sans vous, décision écrite et motivée sous 15 jours. Quelqu’un de votre proche famille ne vote jamais sur votre dossier.'],
  ['La maison paie directement', 'L’auto-école, l’école, le bailleur ou le fournisseur : jamais d’argent liquide.'],
  ['Vous rendez ce qui est prêté', 'Une part est donnée, une part est prêtée à 0 %, sans frais. En remboursant, vous permettez d’aider le suivant.'],
];

export default function MonProjet() {
  const sb = sbClient();
  const [l, setL] = useState<Dossier[] | null>(null);
  const [edit, setEdit] = useState<Dossier | null>(null);
  const [info, setInfo] = useState('');
  const charger = useCallback(() => sb.rpc('mes_dossiers_avenir').then(({ data }) => setL((data ?? []) as Dossier[])), [sb]);
  useEffect(() => { charger(); }, [charger]);

  if (edit) return <Formulaire initial={edit} fini={(m) => { setEdit(null); setInfo(m); charger(); }} annuler={() => setEdit(null)} />;
  const enCours = (l ?? []).filter((d) => !['clos', 'abandonne', 'solde', 'refuse'].includes(d.statut));
  return (
    <div className="es-pile av-projet">
      <header className="es-titre">
        <h2>Mon projet</h2>
        <p>Permis, études, logement, outil de travail, activité, projet au village : la maison peut vous aider à financer ce qui compte pour votre avenir. Une part est donnée, une part est prêtée sans intérêt, et vous défendez votre projet devant la commission, en famille.</p>
      </header>
      {info && <p className="succes" role="status">{info}</p>}

      {l === null ? <p>…</p> : l.map((d) => <CarteDossier key={d.id} d={d} modifier={() => setEdit(d)} recharger={charger} />)}
      {l !== null && !enCours.length && (
        <button className="btn xl" onClick={() => setEdit({ type: 'permis', aides: [], audition_mode: 'famille' })}>Préparer mon dossier</button>)}

      <section className="av-etapes" aria-labelledby="t-av-etapes">
        <h2 id="t-av-etapes">Comment ça se passe</h2>
        <ol>{ETAPES.map(([t, x]) => <li key={t}><b>{t}</b><span>{x}</span></li>)}</ol>
        <p className="small">La maison demande toujours d’abord les aides publiques (bourses, permis à 1 € par jour, Visale, Initiative France…) : le fonds complète ce qui reste à payer. Elle ne se porte pas caution et ne remplace pas la banque ; pour un prêt bancaire, elle vous aide à préparer votre dossier.</p>
      </section>
    </div>
  );
}

function CarteDossier({ d, modifier, recharger }: { d: Dossier; modifier: () => void; recharger: () => void }) {
  const sb = sbClient();
  const [err, setErr] = useState('');
  const pret = Number(d.montant_pret ?? 0), aide = Number(d.montant_aide ?? 0), rendu = Number(d.rembourse ?? 0);
  const brouillon = ['brouillon', 'incomplet'].includes(d.statut);
  const retirer = async () => {
    if (!(await confirmer({ question: 'Retirer ce dossier ?', detail: 'Vous pourrez en déposer un autre plus tard.', oui: 'Retirer le dossier' }))) return;
    const { error } = await sb.rpc('retirer_dossier_avenir', { p_id: d.id });
    if (error) setErr(messageErreur(error)); else recharger();
  };
  return (
    <article className="av-carte">
      <div className="av-tete">
        <div><b>{d.titre || libType(d.type)}</b><span>{libType(d.type)}{d.beneficiaire ? ` · pour ${d.beneficiaire}` : ''}{d.numero ? ` · dossier ${d.numero}` : ''}</span></div>
        <span className={`pastille ${tonStatut(d.statut)}`}>{libStatut(d.statut)}</span>
      </div>
      {d.message_commission && <p className="av-msg"><b>La commission :</b> {d.message_commission}</p>}
      {d.statut === 'audition' && d.audition_le && <p className="av-msg"><b>Votre audition :</b> {fmtDate(d.audition_le, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}{d.audition_lieu ? `, ${d.audition_lieu}` : ''}. Préparez 5 minutes pour présenter votre projet : pourquoi, combien, ce que vous avez déjà fait.</p>}
      {['accorde', 'accorde_partiel', 'verse', 'en_remboursement', 'mediation', 'solde'].includes(d.statut) && (
        <div className="av-decision">
          {aide > 0 && <p><b>{euros(aide)}</b> donnés par la maison</p>}
          {pret > 0 && <p><b>{euros(pret)}</b> prêtés à 0 %, sans frais : {d.duree_mois} mensualités d’environ {euros(mensualite(pret, d.duree_mois))}{d.differe_mois ? `, la première ${d.differe_mois} mois après le versement` : ''}.</p>}
          {pret > 0 && Number(d.prete) > 0 && <p>Déjà rendu : <b>{euros(rendu)}</b> · reste : <b>{euros(Math.max(Number(d.prete) - rendu, 0))}</b></p>}
          {d.motifs && <p className="small">« {d.motifs} »</p>}
          {d.conditions && <p className="small"><b>Conditions :</b> {d.conditions}</p>}
          {pret > 0 && <p className="small">Un coup dur (perte d’emploi, maladie) ? Prévenez la trésorerie : l’échéancier peut être suspendu ou rallongé, sans pénalité.</p>}
        </div>)}
      {['refuse', 'reporte'].includes(d.statut) && d.motifs && <p className="av-msg"><b>Pourquoi :</b> {d.motifs}{d.conditions ? ` ${d.conditions}` : ''}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      <div className="av-actions">
        {brouillon && <button className="btn sm" onClick={modifier}>{d.statut === 'incomplet' ? 'Compléter mon dossier' : 'Continuer mon dossier'}</button>}
        {['brouillon', 'depose', 'incomplet', 'instruction', 'audition'].includes(d.statut) && <button className="lien" onClick={retirer}>Retirer ce dossier</button>}
      </div>
    </article>
  );
}

function Formulaire({ initial, fini, annuler }: { initial: Dossier; fini: (m: string) => void; annuler: () => void }) {
  const sb = sbClient();
  const [f, setF] = useState<Dossier>({
    id: initial.id ?? null, type: initial.type ?? 'permis', beneficiaire: initial.beneficiaire ?? '', titre: initial.titre ?? '',
    description: initial.description ?? '', cout_total: initial.cout_total ? String(initial.cout_total) : '', apport: initial.apport && Number(initial.apport) > 0 ? String(initial.apport) : '',
    prestataire: initial.prestataire ?? '', audition_mode: initial.audition_mode ?? 'famille', famille_invitee: initial.famille_invitee ?? '',
  });
  const [aides, setAides] = useState<Aide[]>(() => {
    const deja = (initial.aides ?? []) as Aide[];
    return deja.length ? deja : (AIDES_PUBLIQUES[initial.type ?? 'permis'] ?? []).map((nom) => ({ nom, statut: 'a_demander', montant: '' }));
  });
  const [autreAide, setAutreAide] = useState('');
  const [accord, setAccord] = useState(false);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const maj = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const changerType = (t: string) => {
    maj('type', t);
    // Garder les aides déjà renseignées, proposer celles du nouveau type
    setAides((a) => [...a.filter((x) => x.statut !== 'a_demander'), ...(AIDES_PUBLIQUES[t] ?? []).filter((n) => !a.some((x) => x.nom === n && x.statut !== 'a_demander')).map((nom) => ({ nom, statut: 'a_demander', montant: '' }))]);
  };
  const reste = resteACharge(nombre(f.cout_total), aides, nombre(f.apport));

  const enregistrer = async (deposer: boolean) => {
    setErr(''); setEnvoi(true);
    const { data: id, error } = await sb.rpc('enregistrer_dossier_avenir', { p: { ...f, aides: aides.filter((a) => a.nom.trim()) } });
    if (error) { setEnvoi(false); return setErr(messageErreur(error)); }
    if (!deposer) { setEnvoi(false); return fini('Votre dossier est enregistré en brouillon. Vous pouvez le reprendre quand vous voulez.'); }
    const { data: num, error: e2 } = await sb.rpc('deposer_dossier_avenir', { p_id: id, p_consentement: accord });
    setEnvoi(false);
    if (e2) { maj('id', id); return setErr(messageErreur(e2)); }
    fini(`Votre dossier ${num} est déposé. La commission vous répond ici ; vous serez prévenu de chaque étape.`);
  };

  return (
    <div className="es-pile av-projet">
      <header className="es-titre"><h2>{f.id ? 'Mon dossier' : 'Préparer mon dossier'}</h2>
        <p>Prenez votre temps : tout est gardé en brouillon jusqu’à ce que vous le déposiez.</p></header>
      <div className="panneau av-form">
        <Champ label="Quel projet ?"><Puces multiple={false} label="Type de projet" options={TYPES_PROJET} valeur={f.type} onChange={(v: string) => v && changerType(v)} /></Champ>
        {f.type === 'pret_bancaire' && <p className="fa-note" role="note"><span>La maison ne prête pas à la place de la banque et ne se porte pas caution. Elle vous aide à préparer le dossier (budget, justificatifs) et peut aider pour l’apport.</span></p>}
        <Champ label="Pour qui ?" facultatif aide="Laissez vide si c’est pour vous. Pour un enfant, écrivez son prénom."><input className="input" maxLength={60} value={f.beneficiaire} onChange={(e) => maj('beneficiaire', e.target.value)} placeholder="Par exemple : Elijah" /></Champ>
        <Champ label="Le projet en quelques mots"><input className="input" maxLength={140} value={f.titre} onChange={(e) => maj('titre', e.target.value)} placeholder="Par exemple : Permis B pour aller travailler" /></Champ>
        <Champ label="Racontez votre projet" aide="Pourquoi ce projet, pourquoi maintenant, ce qu’il va changer pour vous. Sur téléphone, vous pouvez dicter avec le micro du clavier.">
          <textarea className="input" rows={5} maxLength={3000} value={f.description} onChange={(e) => maj('description', e.target.value)} /></Champ>
        <div className="grille2">
          <Champ label="Combien coûte le projet ?"><input className="input" inputMode="decimal" value={f.cout_total} onChange={(e) => maj('cout_total', e.target.value.replace(/[^\d.,]/g, ''))} placeholder="En euros" /></Champ>
          <Champ label="Ce que vous mettez vous-même" facultatif aide="Pas obligatoire. Même une petite somme montre votre engagement."><input className="input" inputMode="decimal" value={f.apport} onChange={(e) => maj('apport', e.target.value.replace(/[^\d.,]/g, ''))} placeholder="En euros" /></Champ>
        </div>

        <fieldset className="av-aides"><legend>Les aides publiques</legend>
          <p className="small" style={{ margin: 0 }}>La maison complète ce que l’État, la Région, le Département ou la Caf ne paient pas. Dites où vous en êtes pour chaque aide ; le pôle concerné peut vous aider à les demander.</p>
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
        </fieldset>

        {nombre(f.cout_total) > 0 && <p className="av-reste">Reste à financer : <b>{euros(reste)}</b></p>}
        <Champ label="À qui la maison paierait-elle ?" facultatif aide="L’auto-école, l’école, le bailleur, le magasin… La maison paie toujours directement, jamais en espèces."><input className="input" maxLength={140} value={f.prestataire} onChange={(e) => maj('prestataire', e.target.value)} /></Champ>
        <Champ label="Mon audition">
          <div className="tuiles petites" role="radiogroup">
            {([['famille', 'En famille', 'Des proches que vous choisissez peuvent venir vous soutenir.'], ['huis_clos', 'À huis clos', 'Seulement vous et la commission.'], ['visio', 'En visio', 'Si vous êtes loin.']] as const).map(([k, t, x]) => (
              <button key={k} type="button" role="radio" aria-checked={f.audition_mode === k} className="tuile" aria-pressed={f.audition_mode === k} onClick={() => maj('audition_mode', k)}><b>{t}</b><span>{x}</span></button>))}
          </div></Champ>
        {f.audition_mode === 'famille' && <Champ label="Qui voulez-vous à vos côtés ?" facultatif aide="Un ancien, un parrain, un parent… Ils écoutent et encouragent, ils ne votent pas."><input className="input" maxLength={300} value={f.famille_invitee} onChange={(e) => maj('famille_invitee', e.target.value)} /></Champ>}
        <label className="coche"><input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} /><span>J’accepte que la commission (président, trésorière, pôle Juridique) lise mon dossier. Elle le garde confidentiel.</span></label>
        {err && <p className="erreur" role="alert">{err}</p>}
        <div className="fa-boutons fa-actions">
          <button className="btn" disabled={envoi || !accord} onClick={() => enregistrer(true)}>{envoi ? 'Envoi…' : 'Déposer mon dossier'}</button>
          <button className="btn o" disabled={envoi} onClick={() => enregistrer(false)}>Garder en brouillon</button>
          <button className="lien" disabled={envoi} onClick={annuler}>Annuler</button>
        </div>
      </div>
    </div>
  );
}
