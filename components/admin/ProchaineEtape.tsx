'use client';
// Panneau « Prochaine étape » d'une demande : où en est le parcours, ce que la famille a déjà reçu, actions en un clic,
// message composé (salutation, un paragraphe par action cochée, signature), récapitulatif avant l'envoi.
// Aucune IA : les textes sont des modèles remplis par la base. Rien ne part vers la famille sans la feuille « Envoyer ».
// Repli : si la base n'a pas encore les fonctions du parcours, le panneau ne s'affiche pas (la fiche reste comme avant).
import { telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { MESSAGE_PIECE_INTERDITE, pieceInterdite } from '@/lib/piecesInterdites';
import { texteRefuse } from '@/lib/coffre';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import {
  ATTENDU, GENRES_INTERNES, GROUPES, RESULTATS, dansHeures, echeanceParDefaut, finDeJour, fonctionManquante, libGenre, libResultat, messageBase,
  type ActionParcours, type ProchaineEtape as PE, type ServiceDispo, type TacheInterne,
} from '@/lib/parcours';
import { Feuille, Ico, useAdmin } from './outils';
import Avatar from './Avatar';
import './parcours.css';
import { confirmer } from '@/components/Confirmer';
import { toast } from '@/components/Toast';
import { clarifierRefusPiece } from '@/lib/piecesInterdites';

type Interne = { responsable_id: string; echeance: string; accord: boolean };
const CHAMP = /\{[a-z_]+\}/g;
const majuscule = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
/** Découpe une lettre type : salutation (« Bonjour … , »), corps, signature (dernière ligne courte, sans ponctuation finale). */
function decouper(t: string) {
  const l = t.split('\n');
  const tete = /^Bonjour\b/.test(l[0] ?? '') ? l.shift()! : '';
  const der = (l[l.length - 1] ?? '').trim();
  const sig = der && der.length <= 40 && !/[.?!:;,]$/.test(der) ? (l.pop() ?? '').trim() : '';
  return { tete, corps: l.join('\n').trim(), sig };
}

export default function ProchaineEtape({ demande, onEnvoye, onCharge }: { demande: string; onEnvoye?: () => void; onCharge?: (present: boolean) => void }) {
  const sb = createClient();
  const { moi } = useAdmin();
  const [pe, setPe] = useState<PE | null>(null);
  const [absent, setAbsent] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [coches, setCoches] = useState<string[]>([]);
  const [renvoyer, setRenvoyer] = useState<string[]>([]);
  const [services, setServices] = useState<Record<string, string[]>>({});
  const [internes, setInternes] = useState<Record<string, Interne>>({});
  const [base, setBase] = useState('');          // réponse type choisie (lettre complète)
  const [message, setMessage] = useState('');
  const [modele, setModele] = useState('');
  const [auto, setAuto] = useState('');          // dernier texte composé : recomposé tant que la personne n'y a pas touché
  const [ajouts, setAjouts] = useState<{ libelle: string; lien: string }[]>([]);
  const [questions, setQuestions] = useState<string[]>([]);
  const [nouvelAjout, setNouvelAjout] = useState(''); const [question, setQuestion] = useState('');
  const [etapeSuivante, setEtapeSuivante] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [ouvert, setOuvert] = useState(true);
  const [recap, setRecap] = useState(false);

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('prochaine_etape', { p_demande: demande });
    if (error) {
      if (fonctionManquante(error)) { setAbsent(true); onCharge?.(false); return; }
      setErr(messageBase(error, 'Le parcours de cette demande n’a pas pu être chargé.')); return;
    }
    setPe(data as PE); setErr(''); onCharge?.(true);
  }, [sb, demande, onCharge]);
  useEffect(() => { charger(); }, [charger]);

  // Première réponse type proposée : celle de l'étape en cours
  useEffect(() => {
    if (!pe || base) return;
    const r = pe.reponses_preparees.find((x) => x.type === 'message' && x.courante) ?? pe.reponses_preparees.find((x) => x.type === 'message');
    if (r) { setBase(r.texte); setModele(r.action); setMessage(r.texte); setAuto(r.texte); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pe]);

  const preRempli = useCallback((cle: string) => pe?.reponses_preparees.find((r) => r.action === cle), [pe]);
  // G7 : le message suit les actions cochées (un paragraphe par action, décocher le retire)
  const composer = useCallback((b: string, c: string[], q: string[]) => {
    if (!pe) return b;
    const clore = c.map((k) => pe.actions.find((a) => a.cle === k)).find((a) => a?.type === 'clore');
    const lettre = clore ? (preRempli(clore.cle)?.texte || b) : b;
    const { tete, corps, sig } = decouper(lettre);
    const paragraphes = c.map((k) => pe.actions.find((a) => a.cle === k)).filter((a): a is ActionParcours => !!a && a.type !== 'clore')
      .map((a) => decouper(preRempli(a.cle)?.texte ?? '').corps).filter((t) => t && !corps.includes(t));
    const qs = q.map((x) => `Une question pour avancer : ${x}`);
    return [tete || (pe.prenom_famille ? `Bonjour ${pe.prenom_famille},` : ''), corps, ...paragraphes, ...qs, sig].filter(Boolean).join('\n');
  }, [pe, preRempli]);
  const recomposer = (b = base, c = coches, q = questions, forcer = false) => {
    const t = composer(b, c, q);
    if (forcer || message === auto || !message.trim()) { setMessage(t); }
    setAuto(t);
  };
  // « Insérer » depuis la fiche d'aide : ajouté au message du panneau (un seul chemin vers la famille)
  useEffect(() => {
    const f = (e: Event) => { const t = String((e as CustomEvent).detail ?? ''); if (!t) return; setMessage((m) => (m.trim() ? `${m.trimEnd()}\n${t}` : t)); setOuvert(true); };
    window.addEventListener('dk:pe-ajouter', f);
    return () => window.removeEventListener('dk:pe-ajouter', f);
  }, []);
  // Lien « Faire » d'une tâche (#tache-<id>) : on y va
  useEffect(() => {
    if (!pe) return;
    const m = location.hash.match(/#tache-([0-9a-f-]{36})/);
    if (m) requestAnimationFrame(() => document.getElementById(`tache-${m[1]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }, [pe]);

  const actionsVisibles = useMemo(() => (pe?.actions ?? []).filter((a) => a.statut !== 'archive' && a.type !== 'message' && a.type !== 'ranger_motif'
    && !(pe?.sante && a.type === 'demander_piece')), [pe]);
  const reponsesTypes = useMemo(() => {
    const vus = new Set<string>();
    return (pe?.reponses_preparees ?? []).filter((r) => r.type === 'message' && !vus.has(r.modele) && vus.add(r.modele))
      .sort((a, b) => Number(b.courante) - Number(a.courante) || a.etape - b.etape);
  }, [pe]);

  if (absent) return null;
  if (!pe) return err ? <section className="panneau ad-pile pe"><h2 className="ad-h2">Prochaine étape</h2><p className="erreur" role="alert">{err}</p></section> : null;

  const servicesDe = (a: ActionParcours): ServiceDispo[] => pe.services.filter((s) => s.type === a.payload?.type_service);
  const delaiH = (a: ActionParcours) => Number((pe.urgente ? a.payload?.delai_urgent_heures : a.payload?.delai_heures) ?? (pe.urgente ? 24 : 48));
  const estInterne = (a: ActionParcours) => a.type === 'action_interne' || a.type === 'proposer_rdv' || a.type === 'proposer_accompagnant';
  const fait = new Set(pe.actions_deja_faites);
  const enAttente = new Set(pe.actions_en_attente ?? pe.actions_deja_faites);
  const dejaEnvoye = (a: ActionParcours) => ['demander_piece', 'envoyer_fiche', 'orienter'].includes(a.type) && enAttente.has(a.cle);
  const attendAccord = (a: ActionParcours) => a.payload?.condition === 'accord_annonce' && pe.accord_annonce === false;

  const basculer = (a: ActionParcours) => {
    setOk(''); setErr('');
    const deja = coches.includes(a.cle);
    const c = deja ? coches.filter((x) => x !== a.cle) : [...coches, a.cle];
    setCoches(c);
    if (!deja) {
      if (a.type === 'orienter') {
        const l = servicesDe(a);
        const proche = l.find((s) => s.pres_de_la_personne) ?? l[0];
        if (proche && !services[a.cle]) setServices((s) => ({ ...s, [a.cle]: [proche.id] }));
      }
      if (estInterne(a) && !internes[a.cle]) setInternes((x) => ({ ...x, [a.cle]: { responsable_id: moi.id, echeance: echeanceParDefaut(delaiH(a)), accord: false } }));
    }
    recomposer(base, c, questions);
  };

  const champsRestants = [...new Set(message.match(CHAMP) ?? [])];
  const manqueAccord = coches.some((k) => { const a = pe.actions.find((x) => x.cle === k); return a?.payload?.genre === 'appeler_organisme' && !internes[k]?.accord; });
  const orientationSansService = coches.some((k) => { const a = pe.actions.find((x) => x.cle === k); return a?.type === 'orienter' && servicesDe(a).length > 1 && !(services[k]?.length); });
  const clore = coches.some((k) => pe.actions.find((x) => x.cle === k)?.type === 'clore');
  const pret = message.trim().length >= 10 && !champsRestants.length && !manqueAccord && !orientationSansService && !envoi;

  const ajouter = (libelle: string, lien = '') => {
    const l = libelle.trim(); if (l.length < 3) return false;
    if (pieceInterdite(l)) { setErr(MESSAGE_PIECE_INTERDITE); return false; }
    const refusTache = texteRefuse(l);
    if (refusTache) { setErr(refusTache); return false; }
    setErr(''); setAjouts((x) => [...x, { libelle: l.slice(0, 300), lien }]); return true;
  };
  const ajouterQuestion = () => {
    const q = question.trim(); if (q.length < 3) return;
    if (ajouter(`Répondre à la question : ${q}`)) { const qs = [...questions, q]; setQuestions(qs); recomposer(base, coches, qs); setQuestion(''); }
  };
  const retirerAjout = (i: number) => {
    const x = ajouts[i];
    setAjouts((l) => l.filter((_, j) => j !== i));
    const q = x.libelle.replace(/^Répondre à la question : /, '');
    if (q !== x.libelle) { const qs = questions.filter((y) => y !== q); setQuestions(qs); recomposer(base, coches, qs); }
  };

  // G8 : on relit avant d'envoyer
  const ouvrirRecap = () => {
    if (!pret) return;
    // coffre_pieces : un message entier n'est plus passé au filtre des pièces (« carte Vitale », « préfecture », « médecin traitant » passent)
    const refus = texteRefuse(message);
    if (refus) { setErr(refus); return; }
    setRecap(true);
  };
  const envoyer = async () => {
    setEnvoi(true); setErr(''); setOk('');
    const choisis = coches.flatMap((k) => services[k] ?? []);
    const p_internes = coches.filter((k) => internes[k]).map((k) => ({ action: k, responsable_id: internes[k].responsable_id, echeance: finDeJour(internes[k].echeance), accord: internes[k].accord }));
    const args: Record<string, unknown> = { p_demande: demande, p_actions: coches, p_message: message.trim(), p_taches: ajouts,
      p_etape: etapeSuivante ? Number(etapeSuivante) : null, p_services: choisis, p_internes };
    if (renvoyer.length) args.p_renvoyer = renvoyer.filter((k) => coches.includes(k));
    const { data, error } = await sb.rpc('appliquer_actions', args);
    setEnvoi(false); setRecap(false);
    if (error) { setErr(clarifierRefusPiece(messageBase(error, 'Rien n’est parti. Réessayez.'))); toast('Rien n’est parti : voir le message sous le bouton.', { type: 'err' }); return; }
    const r = data as { taches_famille: number; taches_internes: number; cloture: boolean };
    const t = r.cloture ? 'Envoyé. La demande est résolue.' : `Envoyé à la famille${r.taches_famille ? ` · ${r.taches_famille} chose(s) à faire dans sa liste` : ''}${r.taches_internes ? ` · ${r.taches_internes} tâche(s) interne(s)` : ''}.`;
    setOk(t); toast(t);
    setCoches([]); setRenvoyer([]); setServices({}); setInternes({}); setAjouts([]); setQuestions([]); setMessage(''); setAuto(''); setBase(''); setModele(''); setEtapeSuivante('');
    await charger(); onEnvoye?.();
  };

  const etapeC = pe.etapes.find((e) => e.ordre === pe.etape_courante);
  const note = (etapeC?.note ?? '').replace(/\s*\((proposition|M3|M4)[^)]*\)/g, '').trim();
  const nbFamille = coches.filter((k) => { const a = pe.actions.find((x) => x.cle === k); return a && ['demander_piece', 'envoyer_fiche', 'orienter', 'proposer_rdv', 'proposer_accompagnant', 'question'].includes(a.type); }).length + ajouts.length;
  const nbPieces = coches.filter((k) => pe.actions.find((x) => x.cle === k)?.type === 'demander_piece').length;
  const nom = (id: string) => (id === moi.id ? 'vous' : pe.membres.find((m) => m.id === id)?.nom ?? 'un membre');
  const listeActions = (l: ActionParcours[]) => l.map((a) => {
    const dispo = a.type === 'orienter' ? servicesDe(a) : [];
    const deja = dejaEnvoye(a);
    const bloque = attendAccord(a);
    const inactif = !a.actif || (a.type === 'orienter' && !dispo.length) || (deja && !renvoyer.includes(a.cle)) || bloque;
    const coche = coches.includes(a.cle);
    return (
      <div key={a.cle} className={`pe-action${coche ? ' coche' : ''}${deja ? ' pe-retenu' : ''}`}>
        <label className="pe-case">
          <input type="checkbox" checked={coche} disabled={inactif && !coche} onChange={() => basculer(a)} />
          <span>{a.libelle.replace(/^(Demander|Envoyer la fiche|Orienter vers|Proposer|Poser) ?: ?/, '')}
            <span className="pe-meta">Étape {a.etape}{fait.has(a.cle) ? ' · déjà envoyé' : ''}</span>
            {!a.actif && <span className="pastille att">À faire valider par le pôle</span>}
            {bloque && <span className="pe-meta pe-retard">En attente du « oui » de la famille pour l’annonce</span>}
            {a.type === 'orienter' && !dispo.length && <span className="pe-meta pe-retard">Aucun service disponible pour le département de la personne : complétez l’annuaire.</span>}
            {a.payload?.quand && <span className="pe-meta">{a.payload.quand}</span>}
          </span>
        </label>
        {deja && <label className="pe-case pe-meta"><input type="checkbox" checked={renvoyer.includes(a.cle)} onChange={(e) => setRenvoyer((r) => (e.target.checked ? [...r, a.cle] : r.filter((x) => x !== a.cle)))} /><span>Déjà envoyé et pas encore fait : renvoyer quand même</span></label>}
        {coche && a.type === 'orienter' && dispo.length > 0 && (
          <ul className="pe-services">{dispo.map((s) => (
            <li key={s.id}><label className="pe-case">
              <input type="checkbox" checked={(services[a.cle] ?? []).includes(s.id)} disabled={dispo.length === 1}
                onChange={(e) => setServices((x) => ({ ...x, [a.cle]: e.target.checked ? [...(x[a.cle] ?? []), s.id] : (x[a.cle] ?? []).filter((y) => y !== s.id) }))} />
              <span><b>{s.nom}</b>{s.pres_de_la_personne && <span className="pastille ok">Près de la personne</span>}
                {s.statut === 'a_reverifier' && <span className="pastille att">Coordonnées à revérifier</span>}
                <span className="pe-meta">{[s.telephone && `Tél. ${telLisible(s.telephone)}`, s.adresse, s.horaires].filter(Boolean).join(' · ')}</span>
                {!!s.a_apporter?.length && <span className="pe-meta">À apporter : {s.a_apporter.join(' ; ')}</span>}
                {s.site && <a className="pe-meta" href={s.site} target="_blank" rel="noopener noreferrer">{s.site.replace(/^https:\/\//, '')}</a>}
              </span></label></li>))}
          </ul>)}
        {coche && estInterne(a) && internes[a.cle] && (
          <div className="pe-interne">
            <label className="champ"><span>Responsable</span>
              <select className="input" value={internes[a.cle].responsable_id} onChange={(e) => setInternes((x) => ({ ...x, [a.cle]: { ...x[a.cle], responsable_id: e.target.value } }))}>
                {pe.membres.map((m) => <option key={m.id} value={m.id}>{m.id === moi.id ? 'Moi' : m.nom}</option>)}
              </select></label>
            <label className="champ"><span>Échéance (18 h, heure de Paris)</span>
              <input className="input" type="date" value={internes[a.cle].echeance} min={echeanceParDefaut(2)} onChange={(e) => setInternes((x) => ({ ...x, [a.cle]: { ...x[a.cle], echeance: e.target.value } }))} /></label>
            {a.payload?.genre === 'appeler_organisme' && (
              <label className="pe-case"><input type="checkbox" checked={internes[a.cle].accord} onChange={(e) => setInternes((x) => ({ ...x, [a.cle]: { ...x[a.cle], accord: e.target.checked } }))} />
                <span>La personne est d’accord pour que la maison appelle en son nom</span></label>)}
            {a.payload?.libelle_famille && <span className="pe-meta">La famille verra : « {a.payload.libelle_famille} »</span>}
          </div>)}
        {coche && a.type === 'clore' && <span className="pe-meta">La demande passera à « Résolue ».</span>}
      </div>);
  });

  return (
    <section className="panneau ad-pile pe" aria-labelledby="t-pe">
      <button type="button" className="pe-bascule" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        <span><span className="lab">Prochaine étape</span><b id="t-pe">{etapeC ? `${etapeC.ordre}. ${etapeC.titre}` : 'Parcours'}</b></span>
        {pe.urgente && <span className="etq err">Urgent</span>}
        {pe.en_retard && <span className="etq err">En retard</span>}
        {pe.prefere_oral && <span className="pastille att">Préfère l’oral</span>}
        <Ico n={ouvert ? 'haut' : 'bas'} />
      </button>
      {ouvert && <>
        <div className="pe-tete">
          <p className="small" style={{ margin: 0 }}>{pe.parcours?.libelle}{pe.numero ? ` · ${pe.numero}` : ''}
            {pe.parcours?.statut === 'propose' && <span className="pastille att">Parcours proposé, pas encore relu par le pôle</span>}</p>
          <ol className="pe-frise" aria-label="Étapes du parcours" tabIndex={0}>
            {pe.etapes.map((e) => (
              <li key={e.ordre} className={e.ordre < pe.etape_courante ? 'fait' : e.ordre === pe.etape_courante ? 'courante' : ''} aria-current={e.ordre === pe.etape_courante ? 'step' : undefined}>
                <span className="pe-pt" aria-hidden="true">{e.ordre < pe.etape_courante ? '✓' : e.ordre}</span><span>{e.titre.split(/[,:(]/)[0]}</span>
              </li>))}
          </ol>
          <p style={{ margin: 0 }}>Attendu de : <b>{ATTENDU[pe.attendu_de] ?? pe.attendu_de}</b>
            {pe.echeance_le && <> · échéance <b className={pe.en_retard ? 'pe-retard' : ''}>{fmtDate(pe.echeance_le, { dateStyle: 'medium', timeStyle: 'short' })}</b></>}
            {pe.relances > 0 && <> · relancé {pe.relances} fois</>}{pe.remontee_le && <> · remonté à la direction du pôle</>}</p>
          {note && <p className="small" style={{ margin: 0 }}>Délai cible : {note}</p>}
          {(pe.relances > 0 || pe.echeance_le || pe.remontee_le) && (
            <div className="pe-relances-bloc">
              <h3 className="pe-h3">Relances</h3>
              <ol className="relances">
                {pe.relances > 0 && <li className="fait"><span className="pt" aria-hidden="true"><Ico n="relance" taille={18} /></span><span><b>{pe.relances} relance{pe.relances > 1 ? 's' : ''} envoyée{pe.relances > 1 ? 's' : ''}</b><small>attendu de : {ATTENDU[pe.attendu_de] ?? pe.attendu_de}</small></span></li>}
                {pe.echeance_le && <li className={pe.remontee_le ? 'fait' : 'a-venir'}><span className="pt" aria-hidden="true"><Ico n="horloge" taille={18} /></span><span><b>{pe.en_retard ? 'Échéance dépassée' : 'Prochaine échéance'} : {fmtDate(pe.echeance_le, { weekday: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</b><small>{pe.en_retard ? 'la relance part si rien ne bouge' : 'seulement si rien n’a bougé'}</small></span></li>}
                <li className={pe.remontee_le ? 'fait' : 'a-venir'}><span className="pt" aria-hidden="true"><Ico n="alerte" taille={18} /></span><span><b>{pe.remontee_le ? 'Remontée à la direction du pôle' : 'Puis remontée à la direction du pôle'}</b><small>{pe.remontee_le ? fmtDate(pe.remontee_le, { dateStyle: 'medium' }) : 'si rien n’a bougé après les relances'}</small></span></li>
              </ol>
            </div>)}
          {pe.parcours?.alerte && <p className="pe-alerte"><Ico n="alerte" taille={22} /> {pe.parcours.alerte}</p>}
          {pe.parcours?.critere_cloture && <p className="small" style={{ margin: 0 }}>Demande réglée quand (repère interne) : {pe.parcours.critere_cloture}</p>}
        </div>

        {pe.deja_tente.length > 0 && (
          <div className="pe-bloc"><h3 className="pe-h3">Déjà tenté pour cette personne</h3>
            <ul className="pe-liste">{pe.deja_tente.slice(0, 6).map((t, i) => <li key={i}>{t.le ? fmtDate(t.le, { dateStyle: 'short' }) : ''} · {libGenre(t.genre)}{t.service ? ` · ${t.service}` : ''}{t.resultat ? ` · ${libResultat(t.resultat)}` : ''}</li>)}</ul>
          </div>)}

        <div className="pe-bloc">
          <h3 className="pe-h3">Suggéré maintenant</h3>
          <p className="small" style={{ margin: 0 }}>Cochez ce qui part avec le message : il se complète tout seul. Rien n’est envoyé avant le récapitulatif.</p>
          {GROUPES.map((g) => {
            const l = actionsVisibles.filter((a) => g.types.includes(a.type) && a.etape === pe.etape_courante);
            if (!l.length) return null;
            return <fieldset key={g.k} className="pe-groupe"><legend>{g.l}</legend>{listeActions(l)}</fieldset>;
          })}
          {(() => {
            const autres = actionsVisibles.filter((a) => a.etape !== pe.etape_courante);
            return (
              <details className="pe-autres" open={coches.some((k) => autres.some((a) => a.cle === k)) || undefined}>
                <summary>Autres actions ({autres.length})</summary>
                {GROUPES.map((g) => {
                  const l = autres.filter((a) => g.types.includes(a.type)).sort((a, b) => a.etape - b.etape);
                  if (!l.length) return null;
                  return <fieldset key={g.k} className="pe-groupe"><legend>{g.l}</legend>{listeActions(l)}</fieldset>;
                })}
              </details>);
          })()}
          <fieldset className="pe-groupe"><legend>Poser une question</legend>
            <div className="pe-ligne">
              <label className="champ"><span>Autre question (ajoutée au message et à sa liste)</span>
                <input className="input" value={question} maxLength={250} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouterQuestion(); } }} /></label>
              <button type="button" className="btn o sm" disabled={question.trim().length < 3} onClick={ajouterQuestion}>Ajouter</button>
            </div></fieldset>
          <fieldset className="pe-groupe"><legend>Nous agissons (tâche interne)</legend>
            <NouvelleTache demande={demande} pe={pe} fait={() => { setOk('Tâche interne créée : elle apparaît dans « À traiter » de son responsable.'); charger(); }} /></fieldset>
        </div>

        <div className="pe-bloc">
          <h3 className="pe-h3">Choses à faire pour la famille</h3>
          {ajouts.length > 0 && <ul className="pe-liste">{ajouts.map((x, i) => <li key={i}>{x.libelle} <button type="button" className="lien" onClick={() => retirerAjout(i)}>Retirer</button></li>)}</ul>}
          <div className="pe-ligne">
            <label className="champ"><span>Ajouter une chose à faire</span>
              <input className="input" value={nouvelAjout} maxLength={300} placeholder="Exemple : noter la date limite du courrier" onChange={(e) => setNouvelAjout(e.target.value)} /></label>
            <button type="button" className="btn o sm" disabled={nouvelAjout.trim().length < 3} onClick={() => { if (ajouter(nouvelAjout)) setNouvelAjout(''); }}>Ajouter</button>
          </div>
        </div>

        <div className="pe-bloc">
          <h3 className="pe-h3">Réponse type proposée pour cette étape</h3>
          {reponsesTypes.length > 0 && (
            <div className="puces pe-modeles" role="group" aria-label="Réponses types">
              {reponsesTypes.map((r) => (
                <button key={r.action} type="button" className="puce-choix" aria-pressed={modele === r.action}
                  onClick={async () => { if (message.trim() && message !== auto && !(await confirmer({ question: 'Remplacer le texte que vous avez modifié ?', oui: 'Remplacer' }))) return; setBase(r.texte); setModele(r.action); recomposer(r.texte, coches, questions, true); }}>
                  {majuscule(r.titre || r.libelle.replace(/^Envoyer (l’|la |le )?/, ''))}</button>))}
            </div>)}
          <label className="champ pe-modele"><span>{`Message à ${pe.prenom_famille || 'la famille'} (modifiable)`}</span>
            <textarea className="input pe-texte" value={message} maxLength={4000} onChange={(e) => { setMessage(e.target.value); setErr(''); }} rows={9} /></label>
          <AvisTexte texte={message} equipe />
          {message !== auto && auto && <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={async () => { if (await confirmer({ question: 'Recomposer le message à partir des actions cochées ? Vos retouches seront perdues.', oui: 'Recomposer' })) recomposer(base, coches, questions, true); }}>Mettre à jour le message selon les actions cochées</button>}
          {champsRestants.length > 0 && <p className="pe-retard small" style={{ margin: 0 }}>Complétez ou retirez : {champsRestants.join(', ')}</p>}
          {pe.etapes.length > 1 && (
            <label className="champ"><span>Étape suivante</span>
              <select className="input" value={etapeSuivante} onChange={(e) => setEtapeSuivante(e.target.value)}>
                <option value="">Automatique (selon les actions cochées)</option>
                {pe.etapes.filter((e) => e.ordre >= pe.etape_courante).map((e) => <option key={e.ordre} value={e.ordre}>{e.ordre}. {e.titre.split(/[,:(]/)[0]}</option>)}
              </select></label>)}
        </div>

        <div className="pe-envoi">
          {manqueAccord && <p className="small pe-retard" style={{ margin: 0 }}>Notez l’accord de la personne avant d’appeler un organisme en son nom.</p>}
          {orientationSansService && <p className="small pe-retard" style={{ margin: 0 }}>Choisissez le service à proposer.</p>}
          <button type="button" className="btn" disabled={!pret} onClick={ouvrirRecap}><Ico n="envoyer" taille={22} />{envoi ? 'Envoi…' : clore ? 'Relire, envoyer et clore' : 'Relire et envoyer à la famille'}</button>
          {ok && <p className="succes" role="status">{ok}</p>}
          <p className="erreur" role="alert">{err}</p>
        </div>

        <Feuille titre="Avant d’envoyer" ouverte={recap} fermer={() => setRecap(false)} large
          pied={<span className="em-actions"><button type="button" className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer'}</button><button type="button" className="btn o" onClick={() => setRecap(false)}>Modifier</button></span>}>
          <div className="pe-recap">
            <p style={{ margin: 0 }}><b>{pe.prenom_famille || 'La famille'} recevra :</b></p>
            <ul>
              <li>1 message</li>
              {nbFamille > 0 && <li>{nbFamille} chose(s) dans « Ce que vous devez faire »{nbPieces ? `, dont ${nbPieces} pièce(s) à envoyer` : ''}</li>}
            </ul>
            {coches.some((k) => internes[k]) && <><p style={{ margin: 0 }}><b>L’équipe :</b></p>
              <ul>{coches.filter((k) => internes[k]).map((k) => <li key={k}>{pe.actions.find((a) => a.cle === k)?.libelle} · {nom(internes[k].responsable_id)}, échéance le {fmtDate(finDeJour(internes[k].echeance) ?? '', { dateStyle: 'medium', timeStyle: 'short' })}</li>)}</ul></>}
            <p style={{ margin: 0 }}>Étape suivante : {etapeSuivante ? pe.etapes.find((e) => String(e.ordre) === etapeSuivante)?.titre.split(/[,:(]/)[0] : 'selon les actions cochées'}</p>
            {clore && <p className="clore" style={{ margin: 0 }}>La demande sera close.</p>}
            <pre className="pe-apercu" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{message.trim()}</pre>
          </div>
        </Feuille>

        <SuiviTaches pe={pe} recharger={charger} />
      </>}
    </section>
  );
}

/** « + Tâche interne » : sans message à la famille ; visible dans « À traiter » du responsable. */
function NouvelleTache({ demande, pe, fait }: { demande: string; pe: PE; fait: () => void }) {
  const sb = createClient();
  const { moi } = useAdmin();
  const [ouvert, setOuvert] = useState(false);
  const [genre, setGenre] = useState('action_maison');
  const [libelle, setLibelle] = useState(''); const [libFam, setLibFam] = useState('');
  const [resp, setResp] = useState(moi.id); const [ech, setEch] = useState(echeanceParDefaut(48)); const [accord, setAccord] = useState(false);
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  if (!ouvert) return <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>+ Créer une tâche interne</button>;
  const valider = async () => {
    if (pieceInterdite(libelle) || pieceInterdite(libFam)) { setErr('Formulation interdite par les règles de la maison.'); return; }
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('ajouter_tache_interne', { p_demande: demande, p_genre: genre, p_libelle: libelle.trim(), p_libelle_famille: libFam.trim() || null,
      p_responsable: resp, p_echeance: finDeJour(ech), p_service: null, p_accord: accord });
    setEnvoi(false);
    if (error) { setErr(messageBase(error)); return; }
    setOuvert(false); setLibelle(''); setLibFam(''); setAccord(false); fait();
  };
  return (
    <div className="pe-interne">
      <label className="champ"><span>Type</span>
        <select className="input" value={genre} onChange={(e) => setGenre(e.target.value)}>{GENRES_INTERNES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="champ"><span>Ce qu’il faut faire (pour l’équipe)</span><input className="input" value={libelle} maxLength={300} onChange={(e) => setLibelle(e.target.value)} /></label>
      <label className="champ"><span>Ce que la famille verra (facultatif)</span><input className="input" value={libFam} maxLength={300} placeholder="Nous appelons la mairie pour vous" onChange={(e) => setLibFam(e.target.value)} />
        <AvisTexte texte={`${libelle}\n${libFam}`} equipe libre /></label>
      <label className="champ"><span>Responsable</span>
        <select className="input" value={resp} onChange={(e) => setResp(e.target.value)}>{pe.membres.map((m) => <option key={m.id} value={m.id}>{m.id === moi.id ? 'Moi' : m.nom}</option>)}</select></label>
      <label className="champ"><span>Échéance</span><input className="input" type="date" value={ech} min={echeanceParDefaut(2)} onChange={(e) => setEch(e.target.value)} /></label>
      {genre === 'appeler_organisme' && <label className="pe-case"><input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} /><span>La personne est d’accord pour que la maison appelle en son nom</span></label>}
      <span className="em-actions">
        <button type="button" className="btn sm" disabled={envoi || libelle.trim().length < 3 || (genre === 'appeler_organisme' && !accord)} onClick={valider}>{envoi ? '…' : 'Créer la tâche'}</button>
        <button type="button" className="btn sm o" onClick={() => setOuvert(false)}>Annuler</button></span>
      <p className="erreur" role="alert">{err}</p>
    </div>);
}

/** Tâches en cours : internes (terminer avec un résultat, réattribuer, annuler) et liste de la famille. */
function SuiviTaches({ pe, recharger }: { pe: PE; recharger: () => Promise<void> }) {
  const sb = createClient();
  const { moi } = useAdmin();
  const [err, setErr] = useState('');
  const [fin, setFin] = useState<{ id: string; resultat: string; note: string } | null>(null);
  const [reatt, setReatt] = useState<{ id: string; resp: string; ech: string } | null>(null);
  const appel = async (f: string, args: Record<string, any>) => {
    setErr(''); const { error } = await sb.rpc(f, args);
    if (error) { setErr(messageBase(error)); return false; }
    await recharger(); return true;
  };
  const internes = pe.taches_internes.filter((t) => t.statut === 'a_faire');
  const faites = pe.taches_internes.filter((t) => t.statut === 'fait');
  if (!internes.length && !faites.length && !pe.taches_famille.length) return null;
  const peutGerer = (t: TacheInterne) => pe.peut_ajuster || t.responsable_id === moi.id;
  return (
    <div className="pe-bloc">
      <h3 className="pe-h3">Tâches <span className="pe-n">{internes.length + pe.taches_famille.filter((t) => !t.faite_le).length} en cours</span></h3>
      {internes.length > 0 && <ul className="pe-taches">{internes.map((t) => (
        <li key={t.id} id={`tache-${t.id}`} className={t.en_retard ? 'retard' : ''}>
          <span className="pe-t-txt"><b>{t.libelle}</b><span className="pe-meta">Tâche interne</span>
            {t.libelle_famille && <span className="pe-meta">La famille voit : « {t.libelle_famille} »</span>}</span>
          <span className="pe-t-droite">
            <span className="pe-qui"><Avatar cle={t.responsable_id} prenom={(t.responsable ?? '').split(' ')[0]} nom={(t.responsable ?? '').split(' ').slice(1).join(' ')} taille="xs" />{t.responsable_id === moi.id ? 'Vous' : t.responsable}</span>
            <span className={`echeance${t.en_retard ? ' err' : ''}`}><Ico n={t.en_retard ? 'alerte' : 'horloge'} taille={16} />{t.en_retard ? 'en retard, ' : ''}{fmtDate(t.echeance, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          </span>
          {peutGerer(t) && <span className="em-actions">
            <button type="button" className="btn sm o" onClick={() => setFin({ id: t.id, resultat: 'fait', note: '' })}>Terminer</button>
            {pe.peut_ajuster && <button type="button" className="btn sm o" onClick={() => setReatt({ id: t.id, resp: t.responsable_id, ech: echeanceParDefaut(48) })}>Réattribuer</button>}
            <button type="button" className="lien" onClick={async () => { if (await confirmer({ question: 'Annuler cette tâche ?', oui: 'Annuler la tâche', non: 'Garder' })) appel('annuler_tache_interne', { p_tache: t.id }); }}>Annuler</button></span>}
          {fin?.id === t.id && (
            <div className="pe-interne">
              <label className="champ"><span>Résultat</span>
                <select className="input" value={fin.resultat} onChange={(e) => setFin({ ...fin, resultat: e.target.value })}>{RESULTATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="champ"><span>Note (280 caractères, sans détail médical)</span><input className="input" value={fin.note} maxLength={280} onChange={(e) => setFin({ ...fin, note: e.target.value })} /></label>
              {fin.resultat === 'coordonnees_fausses' && <span className="pe-meta">Le service repassera « à revérifier » pour la direction du pôle.</span>}
              <span className="em-actions"><button type="button" className="btn sm" onClick={async () => { if (await appel('terminer_tache_interne', { p_tache: t.id, p_resultat: fin.resultat, p_note: fin.note || null })) setFin(null); }}>Enregistrer</button>
                <button type="button" className="btn sm o" onClick={() => setFin(null)}>Annuler</button></span>
            </div>)}
          {reatt?.id === t.id && (
            <div className="pe-interne">
              <label className="champ"><span>Nouveau responsable</span>
                <select className="input" value={reatt.resp} onChange={(e) => setReatt({ ...reatt, resp: e.target.value })}>{pe.membres.map((m) => <option key={m.id} value={m.id}>{m.id === moi.id ? 'Moi' : m.nom}</option>)}</select></label>
              <label className="champ"><span>Nouvelle échéance</span><input className="input" type="date" value={reatt.ech} onChange={(e) => setReatt({ ...reatt, ech: e.target.value })} /></label>
              <span className="em-actions"><button type="button" className="btn sm" onClick={async () => { if (await appel('reassigner_tache_interne', { p_tache: t.id, p_responsable: reatt.resp, p_echeance: finDeJour(reatt.ech) })) setReatt(null); }}>Réattribuer</button>
                <button type="button" className="btn sm o" onClick={() => setReatt(null)}>Annuler</button></span>
            </div>)}
        </li>))}</ul>}
      {faites.length > 0 && <p className="small" style={{ margin: 0 }}>Fait : {faites.map((t) => `${t.libelle}${t.resultat ? ` (${libResultat(t.resultat)})` : ''}`).join(' · ')}</p>}
      {pe.taches_famille.length > 0 && <>
        <p className="lab" style={{ margin: '8px 0 0' }}>Liste de la famille · {pe.taches_famille.filter((t) => t.faite_le).length} sur {pe.taches_famille.length} faites</p>
        <ul className="pe-taches">{pe.taches_famille.map((t) => (
          <li key={t.id}>
            <span className="pe-t-txt"><b className={t.faite_le ? 'fait' : ''}>{t.faite_le && <Ico n="ok" taille={18} />}{t.libelle}</b>
              {t.faite_le ? <span className="echeance ok"><Ico n="ok" taille={16} />fait</span> : <span className="etq att">À faire par la famille</span>}
              {t.type === 'piece' && <span className="pe-meta">Se coche quand la pièce est acceptée</span>}{t.reponse && <span className="pe-meta">Réponse : {t.reponse}</span>}</span>
            <span className="em-actions">
              {t.type !== 'piece' && <button type="button" className="lien" onClick={() => appel('cocher_tache', { p_tache: t.id, p_faite: !t.faite_le })}>{t.faite_le ? 'Décocher' : 'Cocher'}</button>}
              <button type="button" className="lien" onClick={async () => { if (await confirmer({ question: 'Retirer cette ligne de la liste de la famille ?', oui: 'Retirer' })) appel('annuler_tache', { p_tache: t.id }); }}>Retirer</button></span>
          </li>))}</ul></>}
      <p className="erreur" role="alert">{err}</p>
    </div>);
}

