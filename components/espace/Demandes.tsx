'use client';
/** Demandes : liste, nouvelle demande (guide de questions), détail et suivi, actions de la famille. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import QuestionsGuide, { reponsesConnues } from '@/components/guides/QuestionsGuide';
import { valeursConnues } from '@/components/guides/connus';
import BlocRecherche, { rechercheEnBase, rechercheVide, type Recherche } from '@/components/emploi/BlocRecherche';
import SuiviEmploi from '@/components/emploi/SuiviEmploi';
import Pieces from '@/components/demandes/Pieces';
import SuiviParcours from '@/components/demandes/SuiviParcours';
import CoinEmploi from '@/components/emploi/CoinEmploi';
import { deposerPiece, estRechercheEmploi, libType, typeSelonAge } from '@/components/emploi/commun';
import { ACCORD_SANTE, COLONNES_GUIDE, demandeUrgence, guidePour, lireGuide, memeMotif, motifsDuService, pairesReponses, piecesDuMotif, questionDuBlocRecherche, questionEnDouble, questionVisible, reponsesLisibles, type Guide, type Valeurs } from '@/components/guides/guides';
import { messageErreur } from '@/components/famille/commun';
import { POLES, SERVICES, STATUTS_DEMANDE, fmtDate, fmtHeure } from '@/lib/donnees';
import { type Aller, ETAPES_ACCOMP, lireMesDemandes, MOTIFS, Picto, pictoService, type R, URGENCE, URGENCE_TEL } from './base';
import { FeuilleService, Urgence } from './commun';
import { BandeauCarte, CommentPayer } from './Paiements';

const MODES = [['appel', 'Par téléphone'], ['message', 'Par message (SMS, WhatsApp)'], ['email', 'Par e-mail']];
const CRENEAUX = ['Le matin', 'L’après-midi', 'Le soir', 'Le week-end'];
const FRISE = ['nouvelle', 'prise_en_charge', 'en_cours', 'resolue'];
const nomPole = (id?: string | null) => POLES.find((x) => x.id === id)?.nom ?? 'concerné';

export function Demandes({ p, valide, aller, extra }: { p: R; valide: boolean; aller: Aller; extra: R }) {
  const sb = createClient();
  const [services, setServices] = useState<R[]>(SERVICES as R[]);
  const [liste, setListe] = useState<R[] | null>(null);
  const [vue, setVue] = useState<'liste' | 'nouvelle' | 'detail'>(extra.service || extra.nouvelle ? 'nouvelle' : extra.voir ? 'detail' : 'liste');
  const [voir, setVoir] = useState<string | null>(extra.voir ?? null);
  const [depart, setDepart] = useState<{ service?: string; motif?: string; offre?: R }>({ service: extra.service, motif: extra.motif });
  // Sans carte : le service demandé (tuile de l'accueil, lien du site public) s'ouvre en feuille explicative
  const [decouvrir, setDecouvrir] = useState<R | null>(() => (!valide && extra.service ? (SERVICES as R[]).find((x) => x.id === extra.service) ?? null : null));
  const charger = useCallback(() => {
    sb.from('services').select('*').order('ordre').then(({ data }) => { if (data?.length) setServices(data); });
    lireMesDemandes(sb, p.id, 'id,service_id,pole_id,objet,motif,reponses,description,statut,urgente,sante,referent_id,created_at,updated_at,recherche,secteurs,pour_personne_id,auteur_id')
      .then(setListe);
  }, [sb, p.id]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [vue]);

  if (!valide) return (
    <div className="es-pile">
      <div className="es-titre"><h2>Demandes d’accompagnement</h2></div>
      <BandeauCarte aller={aller} />
      <Urgence compact />
      <p className="es-lab" style={{ margin: 0 }}>Touchez un service pour savoir ce qu’il fait pour vous</p>
      <div className="es-services" aria-label="Les neuf services">{services.map((s) => (
        <button key={s.id} type="button" className="tuile es-service verrou" aria-haspopup="dialog" onClick={() => setDecouvrir(s)}>
          <Picto n={pictoService(s.id)} /><b>{s.nom}</b><span>{s.description}</span>
          <span className="pastille att es-requise">Carte requise</span></button>))}</div>
      <div className="panneau" style={{ display: 'grid', gap: 14 }}>
        <span className="es-lab" style={{ margin: 0 }}><Picto n="cadenas" style={{ width: 22, height: 22, stroke: 'var(--bronze)', fill: 'none', strokeWidth: 1.9 }} />Avec la carte</span>
        <p style={{ margin: 0 }}>Avec la carte, vous pouvez demander un accompagnement dans nos neuf services, écrire dans les salons de la maison, profiter des prix membres et retrouver la famille dans le répertoire. 30 € par an.</p>
        <CommentPayer />
        <div className="es-actions"><button className="btn" onClick={() => aller('paiements')}>Activer ma carte</button><button className="btn o" onClick={() => aller('accompagne')}>Comment on vous accompagne</button></div>
      </div>
      {decouvrir && <FeuilleService s={decouvrir} aller={aller} fermer={() => setDecouvrir(null)} />}
    </div>
  );

  if (vue === 'nouvelle') return <NouvelleDemande key={`${depart.service}-${depart.motif}`} p={p} services={services} depart={depart.service} motifDepart={depart.motif} offre={depart.offre} pour={extra.pour} annuler={() => setVue('liste')}
    fini={(id) => { charger(); setVoir(id); setVue('detail'); }} />;

  const d = liste?.find((x) => x.id === voir);
  if (vue === 'detail' && d) return <DetailDemande p={p} d={d} services={services} actualiser={charger}
    retour={() => { if (location.hash.startsWith('#demandes/')) history.replaceState(null, '', '#demandes'); setVue('liste'); charger(); }} />;

  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Mes demandes</h2><p>Une question, un courrier, un projet, une épreuve : dites-le-nous, une personne de la maison vous recontacte.</p></div>
      <button className="btn xl" style={{ justifySelf: 'start' }} onClick={() => { setDepart({}); setVue('nouvelle'); }}><Picto n="plus" style={{ width: 24, height: 24, stroke: 'currentColor', fill: 'none', strokeWidth: 2.2 }} />Faire une demande</button>
      <Urgence compact />
      {liste === null ? <p className="muted">…</p> : liste.length ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {liste.map((x) => {
            const s = services.find((y) => y.id === x.service_id);
            return (
              <button key={x.id} className="es-dem" onClick={() => { setVoir(x.id); setVue('detail'); }}>
                <div className="es-dem-tete"><Picto n={pictoService(x.service_id)} /><div><b>{x.objet}</b><span>{s?.nom ?? 'Demande'}{x.pour_prenom ? ` · pour ${x.pour_prenom}` : ''} · envoyée le {fmtDate(x.created_at, { day: 'numeric', month: 'long' })}{x.urgente ? ' · urgente' : ''}</span></div></div>
                <Frise statut={x.statut} />
              </button>);
          })}
        </div>
      ) : (
        <div className="es-vide"><p>Vous n’avez pas encore fait de demande. Un courrier à comprendre, une question de retraite, un enfant qui cherche un stage ? Nous sommes là.</p>
          <button className="btn" onClick={() => { setDepart({}); setVue('nouvelle'); }}>Faire une demande</button></div>
      )}
      <button className="lien" style={{ justifySelf: 'start' }} onClick={() => aller('accompagne')}>Comment on vous accompagne →</button>
      <CoinEmploi p={p} demander={(service, motif, offre) => { setDepart({ service, motif, offre }); setVue('nouvelle'); }} />
    </div>
  );
}

/** Frise des statuts (mêmes mots que le back-office). Seule une demande résolue porte la coche finale ;
 *  une demande clôturée ou annulée l'affiche telle quelle, sans ✓. */
function Frise({ statut, annulee }: { statut: string; annulee?: boolean }) {
  const close = statut === 'close';
  const i = close || statut === 'resolue' ? 3 : Math.max(0, FRISE.indexOf(statut));
  const libFin = close ? (annulee ? 'Annulée' : STATUTS_DEMANDE.close) : STATUTS_DEMANDE.resolue;
  return (
    <ol className="es-frise" aria-label={`Étape : ${close ? libFin : STATUTS_DEMANDE[statut] ?? statut}`}>
      {FRISE.map((s, j) => (
        // Clôturée ou annulée : on ne coche pas des étapes qui n'ont peut-être pas eu lieu (seule « Nouvelle » est sûre)
        <li key={s} className={close ? (j === 0 ? 'fait' : j === 3 ? 'clos' : '') : j < i ? 'fait' : j === i ? (statut === 'resolue' ? 'fait' : 'ici') : ''} aria-current={j === i ? 'step' : undefined}>
          <i>{close ? (j === 0 ? '✓' : j === 3 ? '–' : '') : j < i || (j === 3 && statut === 'resolue') ? '✓' : ''}</i>{j === 3 ? libFin : STATUTS_DEMANDE[s]}</li>))}
    </ol>
  );
}

function NouvelleDemande({ p, services, depart, motifDepart, offre, pour, annuler, fini }: { p: R; services: R[]; depart?: string; motifDepart?: string; offre?: R; pour?: string; annuler: () => void; fini: (id: string) => void }) {
  const sb = createClient();
  const [etape, setEtape] = useState(depart ? 2 : 1);
  const [sens, setSens] = useState<'d' | 'g'>('d');
  const [f, setF] = useState({ service_id: depart ?? '', objet: offre ? `Offre de la famille : ${offre.titre}`.slice(0, 200) : motifDepart ?? '', motif: motifDepart ?? '', precisions: '', urgente: false as boolean | null,
    mode: p.telephone ? 'appel' : 'email', tel: p.telephone ?? '', email: p.email ?? '', creneaux: [] as string[] });
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [envoyee, setEnvoyee] = useState<string | null>(null);
  // Demande pour un parent dont je suis référent (ses autres référents la suivent aussi)
  const [proches, setProches] = useState<R[]>([]);
  const [pourQui, setPourQui] = useState<string>(pour ?? '');
  const [pourAutre, setPourAutre] = useState(''); // « Un autre proche (précisez) » : prénom et lien, en texte
  const [accord, setAccord] = useState(false);    // santé : accord explicite avant les questions
  const [pieceDepot, setPieceDepot] = useState<File | null>(null); // pièce « au dépôt » (photo du courrier, CV)
  // Coordonnées déjà connues : l'étape « Comment vous joindre ? » ne s'ouvre que pour les changer
  const contactConnu = !!(p.telephone || p.email);
  const [contactOuvert, setContactOuvert] = useState(!contactConnu);
  useEffect(() => { sb.rpc('mes_proches_suivis').then(({ data }) => setProches(((data as R[]) ?? []).filter((x) => x.referent && !x.decede))); }, [sb]);
  // Mes enfants (même sans l'application) : stage, emploi, orientation, c'est souvent le parent qui fait la demande
  const [enfants, setEnfants] = useState<R[]>([]);
  useEffect(() => { sb.rpc('mes_enfants').then(({ data }) => setEnfants(((data as R[]) ?? []).map((x) => ({ ...x, personne_id: x.id, enfant: true })))); }, [sb]);
  const [recherche, setRecherche] = useState<Recherche>(() => rechercheVide());
  const [avert, setAvert] = useState('');
  // « Pour qui ? » : moi, mes proches suivis, mes enfants, ou un autre proche (BACKOFFICE_CONTRAT §6.2)
  const pourEnfants = ['emploi', 'jeunesse', 'demarches', 'sante', 'culture'].includes(f.service_id);
  const pourListe = [...(pourEnfants ? enfants : []), ...proches.filter((x) => !enfants.some((e) => e.personne_id === x.personne_id) || !pourEnfants)];
  const procheChoisi = pourListe.find((x) => x.personne_id === pourQui);
  const pourUnAutre = pourEnfants && pourQui === 'autre';
  const blocEmploi = estRechercheEmploi(f.service_id, f.motif);
  // Le type suit le motif et la personne : « Trouver un stage » pour un enfant de 14 ans → stage de 3e
  const enfantChoisi = enfants.find((x) => x.personne_id === pourQui);
  useEffect(() => {
    if (!blocEmploi) return;
    const a = enfantChoisi?.age as number | undefined;
    const t = offre?.type ?? (/stage/i.test(f.motif) ? (a != null && a < 16 ? 'stage_observation' : 'stage')
      : /emploi/i.test(f.motif) ? (a != null && a < 18 ? 'job' : enfantChoisi ? typeSelonAge(a) : 'emploi') : null);
    if (t) setRecherche((rr) => (rr.type === t ? rr : { ...rr, type: t }));
  }, [blocEmploi, f.motif, enfantChoisi, offre]);
  const nomProche = (x: R) => (x.prenom ? x.prenom.charAt(0).toUpperCase() + x.prenom.slice(1) : 'mon proche');
  const objetRef = useRef<HTMLInputElement>(null);
  // Guides d'accompagnement : motifs proposés et questions posées tout de suite à la famille (sans guide : comme avant)
  const [guides, setGuides] = useState<Guide[]>([]);
  const [valeurs, setValeurs] = useState<Valeurs>({});
  useEffect(() => {
    let fini = false;
    sb.from('guides').select(COLONNES_GUIDE).eq('actif', true).order('ordre').then(({ data, error }) => { if (!fini && !error && Array.isArray(data)) setGuides(data.map(lireGuide)); });
    return () => { fini = true; };
  }, [sb]);
  const guideBrut = guidePour(guides, f.service_id, f.motif);
  // « Est-ce urgent ? » seulement pour les motifs qui peuvent l'être (santé, deuil, logement, présence, danger, expulsion)
  const urgenceDemandee = demandeUrgence(guideBrut, f.service_id, f.motif);
  // Rien n'est demandé deux fois : « Pour qui ? », l'urgence, le mode de réponse… sont déjà dans le formulaire ;
  // le bloc « recherche » (emploi) pose déjà le type, le métier, les dates, le CV et la lettre.
  const guide = guideBrut ? { ...guideBrut, questions: guideBrut.questions.filter((q) => !questionEnDouble(guideBrut, q) && !(blocEmploi && questionDuBlocRecherche(q))) } : undefined;
  // Ce que la maison sait déjà (profil, fiche du proche, enfants) : montré, pas redemandé
  const connus = valeursConnues(guide, { p, proche: procheChoisi, autre: pourUnAutre, enfants });
  const s = services.find((x) => x.id === f.service_id);
  const confidentiel = !!s?.confidentiel || f.service_id === 'sante';
  // Santé : accord explicite (case non cochée) avant les questions ; texte de la base, sinon le même texte par défaut
  const texteAccord = confidentiel && guide && guide.questions.length ? (guide.accord ?? ACCORD_SANTE) : null;
  const questionsOuvertes = !texteAccord || accord;
  const reponses = questionsOuvertes ? { ...reponsesConnues(guide, valeurs, connus), ...reponsesLisibles(guide ? { ...guide, questions: guide.questions.filter((q) => questionVisible(q, valeurs)) } : undefined, valeurs) } : {};
  if (pourUnAutre && pourAutre.trim()) reponses.pour_qui = `Un autre proche : ${pourAutre.trim()}`.slice(0, 200);
  const paires = pairesReponses(reponses, guide);
  // Pièce attendue dès le dépôt (courrier à comprendre, CV) : bouton visible sous les questions
  const pieces = piecesDuMotif(guideBrut, f.service_id, f.motif);
  const natureDepot = !blocEmploi && pieces.mode === 'au_depot' ? (pieces.types[0] ?? 'autre') : null;
  const pas = (n: number) => { setErr(''); setSens(n > etape ? 'd' : 'g'); setEtape(n); window.scrollTo({ top: 0 }); };
  // Depuis la vérification, « Revenir » saute l'étape des coordonnées quand elle n'a pas été ouverte
  const precedente = etape === 4 && contactConnu && !contactOuvert ? 2 : etape - 1;

  const suite2 = () => {
    // « En une phrase » n'est demandé que si aucun motif n'est choisi (« Autre chose »)
    if (!f.motif && !f.objet.trim()) { setErr('Dites-nous en quelques mots de quoi il s’agit (touchez un motif ou écrivez).'); objetRef.current?.focus(); return; }
    if (pourUnAutre && !pourAutre.trim()) return setErr('Dites-nous pour qui est la demande (prénom et lien, par exemple « ma tante Awa »).');
    if (texteAccord && !accord && Object.values(valeurs).some((v) => (Array.isArray(v) ? v.length : String(v ?? '').trim()))) return setErr('Cochez la case d’accord pour envoyer vos réponses, ou effacez-les.');
    pas(contactConnu && !contactOuvert ? 4 : 3);
  };
  const suite3 = () => {
    if ((f.mode === 'appel' || f.mode === 'message') && f.tel.replace(/\D/g, '').length < 9) return setErr('Indiquez un numéro de téléphone pour qu’on vous rappelle.');
    if (f.mode === 'email' && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return setErr('Indiquez une adresse e-mail valide.');
    pas(4);
  };
  const joindre = `${MODES.find((m) => m[0] === f.mode)?.[1]}${f.mode === 'email' ? ` : ${f.email.trim()}` : ` : ${f.tel.trim()}`}${f.creneaux.length ? `, de préférence ${f.creneaux.join(', ').toLowerCase()}` : ''}`;

  const envoyer = async () => {
    setErr(''); setEnvoi(true);
    const description = [f.precisions.trim(), `— Pour me recontacter : ${joindre}.`].filter(Boolean).join('\n\n');
    const ligne: R = { service_id: f.service_id, objet: (f.objet.trim() || f.motif).slice(0, 200), description, urgente: urgenceDemandee && !!f.urgente };
    if (f.motif) ligne.motif = f.motif.slice(0, 80);
    if (procheChoisi) ligne.pour_personne_id = procheChoisi.personne_id;
    if (Object.keys(reponses).length) ligne.reponses = reponses;
    // Date de l'accord santé : seulement quand la base a la colonne (guides.accord lu = migration passée)
    if (texteAccord && accord && guide?.accord !== undefined) ligne.accord_sante_le = new Date().toISOString();
    if (blocEmploi) { ligne.recherche = rechercheEnBase(recherche); ligne.secteurs = recherche.secteurs; }
    if (offre?.id) ligne.offre_id = offre.id;
    const { data, error } = await sb.from('demandes').insert(ligne).select('id').single();
    if (!error && data?.id && (blocEmploi || (natureDepot && pieceDepot))) {
      const ennuis = (await Promise.all(blocEmploi
        ? [recherche.cv && deposerPiece(data.id, 'cv', recherche.cv), recherche.lettre && deposerPiece(data.id, 'lettre', recherche.lettre)]
        : [pieceDepot && natureDepot && deposerPiece(data.id, natureDepot, pieceDepot)])).filter(Boolean);
      if (ennuis.length) setAvert(`${ennuis.join(' ')} Vous pourrez l’ajouter depuis le suivi de la demande.`);
    }
    setEnvoi(false);
    // La base donne la vraie raison d'un refus (charte, carte expirée le…, personne non suivie) : on l'affiche telle quelle
    if (error && (error as R).hint === 'dk_demande_refusee' && error.message) return setErr(error.message);
    if (error) return setErr(/row-level security|permission denied/i.test(error.message ?? '') || error.code === '42501'
      ? 'La demande n’est pas partie : votre carte doit être active et la charte signée. Si c’est le cas, appelez-nous, nous la saisissons avec vous.'
      : 'La demande n’est pas partie. Vérifiez votre connexion et réessayez. Si cela continue, appelez-nous.');
    setEnvoyee(data?.id ?? '');
  };

  if (envoyee !== null) return (
    <div className="es-pile">
      <div className="es-envoye">
        <svg viewBox="0 0 120 120" aria-hidden="true"><g className="env"><rect x="22" y="34" width="76" height="52" rx="6" /><path d="M22 40l38 26 38-26" /></g><path d="M38 100h44" /></svg>
        <h2 style={{ fontSize: 'clamp(32px,5vw,44px)' }}>Votre demande est bien partie</h2>
        <p style={{ margin: 0, maxWidth: '52ch' }}>Elle est arrivée au pôle {nomPole(s?.pole_id)}. Une personne de la maison vous recontacte {f.mode === 'email' ? 'par e-mail' : f.mode === 'message' ? 'par message' : 'par téléphone'}. Vous suivez tout ici, et la cloche en haut de l’écran vous prévient quand elle avance.</p>
        {avert && <p className="erreur" style={{ margin: 0 }}>{avert}</p>}
        {urgenceDemandee && f.urgente && <p style={{ margin: 0 }}><b>C’est urgent ?</b> Pour un décès ou une hospitalisation, appelez aussi le <a href={URGENCE_TEL}>{URGENCE}</a>.</p>}
      </div>
      <Frise statut="nouvelle" />
      <div className="panneau"><p className="es-lab">Ce qui va se passer</p><ol className="es-etapes4 clair">{ETAPES_ACCOMP.map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol></div>
      <div className="es-actions"><button className="btn xl" onClick={() => fini(envoyee)}>Suivre ma demande</button></div>
    </div>
  );

  return (
    <div className="es-pile es-assistant">
      <div className="es-assistant-tete">
        <div className="haut"><button className="lien" onClick={() => (etape === 1 ? annuler() : pas(precedente))}>← {etape === 1 ? 'Mes demandes' : 'Revenir'}</button><span>Étape {etape} sur 4</span></div>
        <div className="es-progres" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={etape}><i style={{ width: `${etape * 25}%` }} /></div>
      </div>

      <div key={etape} className="es-vue es-pile" data-sens={sens}>
        {etape === 1 && (<>
          <Urgence compact />
          <h2>Pour quoi avez-vous besoin de nous ?</h2>
          <div className="es-services" role="radiogroup" aria-label="Le service">
            {services.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={f.service_id === x.id} className="tuile es-service"
                onClick={() => { if (f.service_id !== x.id) setValeurs({}); setF({ ...f, service_id: x.id, objet: f.service_id === x.id ? f.objet : '', motif: f.service_id === x.id ? f.motif : '' }); setSens('d'); setEtape(2); window.scrollTo({ top: 0 }); }}>
                <Picto n={pictoService(x.id)} /><b>{x.nom}</b><span>{x.description}</span>
                {(x.confidentiel || x.id === 'sante') && <span className="conf">Confidentiel</span>}</button>))}
          </div>
          <p className="muted" style={{ margin: 0 }}>Pas sûr ? Choisissez le plus proche, nous transmettrons au bon pôle.</p>
        </>)}

        {etape === 2 && (<>
          <div className="es-titre"><span className="es-lab" style={{ margin: 0 }}>{s?.nom}</span><h2>Expliquez-nous</h2><p>Quelques mots suffisent. Vous pourrez en dire plus à la personne qui vous recontacte.</p></div>
          {confidentiel && <div className="es-conf"><Picto n="cadenas" />Cette demande est confidentielle. Seules les personnes du pôle Solidarité qui suivent votre demande la lisent.</div>}
          {(pourListe.length > 0 || pourEnfants) && (
            <div className="champ"><span>Pour qui ?</span>
              <div className="puces" role="radiogroup" aria-label="Pour qui">
                <button type="button" role="radio" className="puce-choix" aria-checked={!pourQui} onClick={() => setPourQui('')}>Pour moi</button>
                {pourListe.map((x) => <button key={x.personne_id} type="button" role="radio" className="puce-choix" aria-checked={pourQui === x.personne_id}
                  onClick={() => setPourQui(x.personne_id)}>Pour {nomProche(x)}{x.enfant && x.age != null ? ` (${x.age} ans)` : ''}</button>)}
                {pourEnfants && <button type="button" role="radio" className="puce-choix" aria-checked={pourUnAutre} onClick={() => setPourQui('autre')}>Un autre proche</button>}
              </div>
              {pourUnAutre && <label className="champ" style={{ marginTop: 8 }}><span>Pour qui ? (prénom et lien)</span>
                <input className="input" value={pourAutre} maxLength={120} onChange={(e) => setPourAutre(e.target.value)} placeholder="Exemple : ma tante Awa" /></label>}
              {procheChoisi?.enfant && <small>Vous suivez la demande pour {nomProche(procheChoisi)}, même s’il n’a pas l’application.</small>}
              {procheChoisi && !procheChoisi.enfant && <small>{confidentiel ? 'Demande confidentielle : vous seul la suivez.' : `Les autres référents de ${nomProche(procheChoisi)} la suivent aussi, et les rapports arrivent dans « Suivi de mes proches ».`}</small>}</div>
          )}
          <div className="champ"><span>De quoi s’agit-il ?</span>
            <div className="puces">{motifsDuService(guides, f.service_id, MOTIFS[f.service_id] ?? []).map((m) => (
              <button key={m} type="button" className="puce-choix" aria-pressed={m !== 'Autre chose' && f.motif === m}
                onClick={() => { if (m === 'Autre chose') { setF({ ...f, objet: offre ? f.objet : '', motif: '' }); setTimeout(() => objetRef.current?.focus(), 30); } else setF({ ...f, objet: f.objet === f.motif ? '' : f.objet, motif: m }); }}>{m}</button>))}</div></div>
          {/* Le motif dit déjà de quoi il s'agit : « En une phrase » seulement pour « Autre chose » */}
          {!f.motif && <label className="champ"><span>En une phrase</span>
            <input ref={objetRef} className="input" value={f.objet} maxLength={200} onChange={(e) => setF({ ...f, objet: e.target.value })}
              placeholder={confidentiel ? 'Exemple : j’aimerais une visite pour ma mère' : 'Exemple : je n’ai pas reçu ma retraite de mars'} aria-invalid={!!err && !f.objet.trim()} /></label>}
          {offre && <div className="es-conf" style={{ borderColor: 'var(--bronze)' }}><Picto n="emploi" />Pour l’offre de la famille : <b>{offre.titre}</b>{offre.structure ? ` (${offre.structure})` : ''}. Le pôle fait le lien avec le membre qui la propose.</div>}
          {blocEmploi && <BlocRecherche r={recherche} changer={setRecherche} prenom={procheChoisi ? nomProche(procheChoisi) : undefined} />}
          {texteAccord && (
            <label className="gd-accord"><input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
              <span>{texteAccord}<small style={{ display: 'block', marginTop: 4 }}>{accord ? 'Merci. Les questions sont ci-dessous, toutes facultatives.' : 'Les quelques questions s’affichent quand vous cochez. Vous pouvez aussi ne rien cocher et tout dire à l’appel.'}</small></span></label>)}
          {guide && questionsOuvertes && <QuestionsGuide guide={guide} valeurs={valeurs} changer={setValeurs} connus={connus} />}
          {natureDepot && (
            <div className="champ"><span>{natureDepot === 'cv' ? 'Votre CV (facultatif)' : 'Une photo du courrier (facultatif)'}</span>
              {pieceDepot ? (
                <span className="em-fichier-choisi"><b>{pieceDepot.name}</b>
                  <button type="button" className="lien" onClick={() => setPieceDepot(null)}>Retirer</button></span>
              ) : (
                <label className="btn o sm" style={{ justifySelf: 'start' }}>{natureDepot === 'cv' ? 'Joindre votre CV' : 'Joindre une photo du courrier'}
                  <input type="file" className="sr" accept={natureDepot === 'cv' ? 'image/*,application/pdf,.doc,.docx' : 'image/*,application/pdf'}
                    onChange={(e) => { const fi = e.target.files?.[0] ?? null; e.target.value = ''; if (fi) setPieceDepot(fi); }} /></label>)}
              <small>{natureDepot === 'cv' ? 'PDF, Word ou photo, 10 Mo au plus. Seuls vous et la personne qui suit la demande le voient.' : 'Masquez les numéros (sécurité sociale, allocataire, compte) avant la photo. Photo ou PDF, 10 Mo au plus.'}</small></div>)}
          <label className="champ"><span>Précisions (facultatif)</span>
            <textarea className="input" value={f.precisions} onChange={(e) => setF({ ...f, precisions: e.target.value })}
              placeholder={confidentiel ? 'Ce dont vous avez besoin concrètement (sans détail médical)' : 'Ce qui s’est passé, les dates, ce que vous avez déjà essayé…'} />
            <small>Sur téléphone, vous pouvez dicter avec le micro du clavier.</small></label>
          {urgenceDemandee && <div className="champ"><span>Est-ce urgent ?</span>
            <div className="tuiles petites" role="radiogroup">
              <button type="button" role="radio" className="tuile" aria-checked={f.urgente === true} onClick={() => setF({ ...f, urgente: true })}><b>Oui, c’est urgent</b><span>Ça ne peut pas attendre quelques jours</span></button>
              <button type="button" role="radio" className="tuile" aria-checked={f.urgente === false} onClick={() => setF({ ...f, urgente: false })}><b>Ça peut attendre</b><span>Quelques jours, c’est possible</span></button>
            </div>
            {f.urgente && <small>Pour un décès ou une hospitalisation, appelez tout de suite le <a href={URGENCE_TEL}>{URGENCE}</a>.</small>}</div>}
        </>)}

        {etape === 3 && (<>
          <div className="es-titre"><h2>Comment vous joindre ?</h2><p>Nous avons repris vos coordonnées : vérifiez-les.</p></div>
          <div className="champ"><span>Je préfère être recontacté…</span>
            <div className="tuiles petites" role="radiogroup">{MODES.map(([k, l]) => (
              <button key={k} type="button" role="radio" className="tuile" aria-checked={f.mode === k} onClick={() => setF({ ...f, mode: k })}><b>{l}</b></button>))}</div></div>
          {f.mode !== 'email'
            ? <label className="champ"><span>Mon numéro de téléphone</span><input className="input" type="tel" inputMode="tel" autoComplete="tel" value={f.tel} onChange={(e) => setF({ ...f, tel: e.target.value })} /></label>
            : <label className="champ"><span>Mon adresse e-mail</span><input className="input" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>}
          <div className="champ"><span>Plutôt… (facultatif)</span>
            <div className="puces">{CRENEAUX.map((c) => (
              <button key={c} type="button" className="puce-choix" aria-pressed={f.creneaux.includes(c)}
                onClick={() => setF({ ...f, creneaux: f.creneaux.includes(c) ? f.creneaux.filter((x) => x !== c) : [...f.creneaux, c] })}>{c}</button>))}</div></div>
        </>)}

        {etape === 4 && (<>
          <div className="es-titre"><h2>Vérifiez et envoyez</h2></div>
          <div className="es-recap">
            <div><span>Service</span>{s?.nom}{confidentiel ? ' · confidentiel' : ''}</div>
            {procheChoisi && <div><span>Pour</span>{nomProche(procheChoisi)} {procheChoisi.nom ?? ''}</div>}
            {pourUnAutre && pourAutre.trim() && <div><span>Pour</span>{pourAutre.trim()}</div>}
            <div><span>Objet</span>{f.objet.trim() || f.motif}</div>
            {blocEmploi && <div><span>La recherche</span>{[libType(recherche.type), recherche.metier, recherche.ville].filter(Boolean).join(' · ')}{(recherche.cv || recherche.lettre) ? ` · joints : ${[recherche.cv && 'CV', recherche.lettre && 'lettre'].filter(Boolean).join(' et ')}` : ''}</div>}
            {paires.length > 0 && <div><span>Vos réponses</span><ul className="gd-recap">{paires.map(([q, r]) => <li key={q}><span>{q}</span><b>{r}</b></li>)}</ul></div>}
            {f.precisions.trim() && <div><span>Précisions</span><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{f.precisions.trim()}</p></div>}
            {natureDepot && pieceDepot && <div><span>Pièce jointe</span>{pieceDepot.name}</div>}
            {urgenceDemandee && f.urgente && <div><span>Urgent</span>Oui</div>}
            <div><span>Pour me recontacter</span>{joindre}{' '}<button type="button" className="lien" onClick={() => { setContactOuvert(true); pas(3); }}>Modifier</button></div>
          </div>
          <div className="panneau"><p className="es-lab">Ce qui va se passer</p>
            <ol className="es-etapes4 clair">{ETAPES_ACCOMP.map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol>
            <p className="muted" style={{ margin: '14px 0 0' }}>Nous informons, orientons, mettons en relation et accompagnons.{/deuil/i.test(f.motif) ? '' : ' Une demande d’accompagnement est un service, pas une aide financière.'}</p></div>
        </>)}
      </div>

      <p className="erreur" role="alert">{err}</p>
      {etape > 1 && (
        <div className="es-pied colle">
          <button className="btn o" onClick={() => pas(precedente)}>Revenir</button>
          {etape === 2 && <button className="btn" onClick={suite2}>Continuer</button>}
          {etape === 3 && <button className="btn" onClick={suite3}>Continuer</button>}
          {etape === 4 && <button className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer ma demande'}</button>}
        </div>
      )}
    </div>
  );
}

type Suivi = { referent_prenom: string | null; pole_nom: string | null; statut: string | null; delai_texte: string | null; en_retard: boolean | null };
const OUVERTE = (statut?: string) => statut === 'nouvelle' || statut === 'prise_en_charge' || statut === 'en_cours';

/** Bandeau « [Prénom] (pôle X) suit votre demande · réponse sous … » (suivi_demande). */
function BandeauSuivi({ s, statut }: { s: Suivi; statut: string }) {
  const pole = s.pole_nom ? (/^p[ôo]le\b/i.test(s.pole_nom) ? s.pole_nom.replace(/^P/, 'p') : `pôle ${s.pole_nom}`) : 'pôle concerné';
  const delai = (s.delai_texte ?? '').trim().replace(/^réponse\s+/i, '');
  const qui = s.referent_prenom ? <><b>{s.referent_prenom}</b> ({pole}) suit votre demande</> : <>Le <b>{pole}</b> a bien votre demande</>;
  return (
    <div className={`dm-suivi${s.en_retard ? ' retard' : ''}`} role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      <div style={{ display: 'grid', gap: 4 }}>
        <p>{qui}{OUVERTE(statut) && delai ? <> · réponse {delai}</> : null}.</p>
        {OUVERTE(statut) && s.en_retard && <p>La réponse tarde un peu. Vous pouvez relancer l’équipe avec le bouton « Relancer » ci-dessous.</p>}
      </div>
    </div>
  );
}

const ACTIONS_FAMILLE: Record<'reglee' | 'relancer' | 'annuler', { bouton: string; question: string; oui: string; fait: string }> = {
  reglee: { bouton: 'C’est réglé', question: 'Votre souci est réglé ? La demande sera marquée comme terminée et l’équipe en sera prévenue.', oui: 'Oui, c’est réglé', fait: 'Merci ! Votre demande est marquée comme réglée. L’équipe est prévenue.' },
  relancer: { bouton: 'Relancer', question: 'L’équipe reçoit un rappel pour votre demande. Vous pouvez relancer une fois tous les deux jours.', oui: 'Envoyer la relance', fait: 'Votre relance est partie : l’équipe est prévenue.' },
  annuler: { bouton: 'Annuler ma demande', question: 'Vous n’avez plus besoin de cette aide ? La demande sera fermée et l’équipe prévenue. Vous pourrez en faire une nouvelle à tout moment.', oui: 'Oui, annuler la demande', fait: 'Votre demande est annulée. L’équipe est prévenue.' },
};

/** Boutons de la famille : C'est réglé, Relancer, Annuler (famille_demande), avec une confirmation douce. */
function ActionsFamille({ d, fait }: { d: R; fait: (message: string) => void }) {
  const sb = createClient();
  const [action, setAction] = useState<keyof typeof ACTIONS_FAMILLE | null>(null);
  const [mot, setMot] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const confirmer = async () => {
    if (!action) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('famille_demande', { p_id: d.id, p_action: action, p_message: mot.trim() || null });
    setEnvoi(false);
    if (error) {
      setErr(action === 'relancer' && /48|déjà|deja|trop t[ôo]t|attend/i.test(error.message ?? '')
        ? 'Vous avez déjà relancé il y a moins de deux jours. L’équipe a bien votre rappel ; vous pourrez relancer de nouveau ensuite.'
        : messageErreur(error));
      return;
    }
    const message = ACTIONS_FAMILLE[action].fait;
    setAction(null); setMot('');
    fait(message); // le message est affiché par le détail : il reste visible même si la demande se ferme
  };
  return (
    <div className="panneau dm-actions">
      <p className="es-lab">Où en êtes-vous ?</p>
      {!action ? (
        <div className="es-actions" style={{ marginTop: 0 }}>
          <button type="button" className="btn o sm" onClick={() => setAction('reglee')}>{ACTIONS_FAMILLE.reglee.bouton}</button>
          <button type="button" className="btn o sm" onClick={() => setAction('relancer')}>{ACTIONS_FAMILLE.relancer.bouton}</button>
          <button type="button" className="lien" onClick={() => setAction('annuler')}>{ACTIONS_FAMILLE.annuler.bouton}</button>
        </div>
      ) : (
        <div className="dm-confirme" role="group" aria-label={ACTIONS_FAMILLE[action].bouton}>
          <p>{ACTIONS_FAMILLE[action].question}</p>
          <label className="champ"><span>Un mot pour l’équipe (facultatif)</span>
            <textarea className="input" style={{ minHeight: 90 }} value={mot} maxLength={1000} onChange={(e) => setMot(e.target.value)} /></label>
          <div className="es-actions" style={{ marginTop: 0 }}>
            <button type="button" className="btn sm" disabled={envoi} onClick={confirmer}>{envoi ? 'Envoi…' : ACTIONS_FAMILLE[action].oui}</button>
            <button type="button" className="btn o sm" disabled={envoi} onClick={() => { setAction(null); setErr(''); }}>Non, revenir</button>
          </div>
        </div>
      )}
      <p className="erreur" role="alert">{err}</p>
    </div>
  );
}

function DetailDemande({ p, d, services, retour, actualiser }: { p: R; d: R; services: R[]; retour: () => void; actualiser: () => void }) {
  const sb = createClient();
  // Qui suit la demande, le délai de réponse annoncé, le retard (suivi_demande) ; sans réponse de la base : pas de bandeau
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  const chargerSuivi = useCallback(() => {
    sb.rpc('suivi_demande', { p_id: d.id }).then(({ data, error }) => {
      if (error || !data) { setSuivi(null); return; }
      setSuivi(((Array.isArray(data) ? data[0] : data) as Suivi | undefined) ?? null);
    });
  }, [sb, d.id]);
  useEffect(() => { chargerSuivi(); }, [chargerSuivi, d.statut, d.referent_id]);
  const [resultat, setResultat] = useState('');
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState(''); const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [avis, setAvis] = useState(false);
  const s = services.find((x) => x.id === d.service_id);
  // Guide du motif : libellés des réponses et mode des pièces jointes (guides.pieces)
  const [guideD, setGuideD] = useState<Guide | undefined>();
  const aReponses = !!d.reponses && typeof d.reponses === 'object' && Object.keys(d.reponses).length > 0;
  useEffect(() => {
    if (!d.service_id || !(d.motif || d.objet)) return;
    let fini = false;
    sb.from('guides').select(COLONNES_GUIDE).eq('service_id', d.service_id).then(({ data }) => {
      if (!fini && Array.isArray(data)) setGuideD(data.map(lireGuide).find((g) => memeMotif(g.motif, d.motif || d.objet)));
    });
    return () => { fini = true; };
  }, [sb, d.service_id, d.motif, d.objet]);
  const piecesD = piecesDuMotif(guideD, d.service_id, d.motif || d.objet);
  const vosReponses = aReponses ? pairesReponses(d.reponses, guideD) : [];
  const [prenomPour, setPrenomPour] = useState('');
  useEffect(() => {
    if (!d.pour_personne_id) return;
    sb.from('personnes').select('prenom').eq('id', d.pour_personne_id).maybeSingle().then(({ data }) => { const x = (data?.prenom as string | undefined)?.trim(); if (x) setPrenomPour(x.charAt(0).toUpperCase() + x.slice(1)); });
  }, [sb, d.pour_personne_id]);
  useEffect(() => {
    sb.from('demande_messages').select('id,auteur_id,auteur_nom,contenu,created_at').eq('demande_id', d.id).eq('interne', false).order('created_at')
      .then(({ data }) => setMsgs(data ?? []));
    const ch = sb.channel(`dm-${d.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'demande_messages', filter: `demande_id=eq.${d.id}` },
      (pl: any) => { if (!pl.new.interne) setMsgs((m) => (m.some((x) => x.id === pl.new.id) ? m : [...m, pl.new])); }).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, d.id]);
  const ecrire = async (contenu: string) => {
    setErr(''); if (!contenu.trim()) return false;
    setEnvoi(true);
    const { data, error } = await sb.from('demande_messages').insert({ demande_id: d.id, contenu: contenu.trim() }).select('id,auteur_id,auteur_nom,contenu,created_at').single();
    setEnvoi(false);
    // Refus de la base (IBAN, n° de sécurité sociale…) : afficher sa raison, sinon la famille réessaie en boucle
    if (error) { setErr(error.hint === 'dk_message_interdit' && error.message ? error.message : 'Le message n’est pas parti. Réessayez.'); return false; }
    if (data) setMsgs((m) => (m.some((x) => x.id === data.id) ? m : [...m, data]));
    return true;
  };
  const referent = d.referent_id ? (msgs.find((m) => m.auteur_id === d.referent_id)?.auteur_nom ?? suivi?.referent_prenom ?? null) : null;
  // Annulée par la famille : la base passe la demande en « close » et écrit ce message dans le fil
  const annulee = d.statut === 'close' && msgs.some((m) => typeof m.contenu === 'string' && m.contenu.startsWith('La famille a annulé la demande'));
  const aide: Record<string, string> = {
    nouvelle: `Votre demande est bien arrivée au pôle ${nomPole(d.pole_id ?? s?.pole_id)}. Une personne va la prendre en charge.`,
    prise_en_charge: `${referent ? referent.split(' ')[0] : 'Votre accompagnant'} s’occupe de votre demande et va vous recontacter.`,
    en_cours: 'Nous avançons avec vous. Les échanges apparaissent ci-dessous.',
    resolue: 'Cette demande est résolue. Cette aide vous a-t-elle servi ? Votre réponse compte.',
    close: annulee ? 'Vous avez annulé cette demande. Vous pouvez en faire une nouvelle à tout moment.' : 'Cette demande est clôturée. Si le besoin revient, faites une nouvelle demande.',
  };
  // « L'aide a-t-elle servi ? » seulement pour une demande résolue (jamais après une annulation ou une clôture)
  const fini = d.statut === 'resolue';
  const dejaAvis = avis || msgs.some((m) => m.auteur_id === p.id && m.contenu.startsWith('Mon retour :'));
  return (
    <div className="es-pile">
      <button className="lien" style={{ justifySelf: 'start' }} onClick={retour}>← Mes demandes</button>
      <div className="es-dem-tete" style={{ display: 'flex', gap: 14 }}><Picto n={pictoService(d.service_id)} style={{ width: 44, height: 44, stroke: 'var(--bronze)', fill: 'none', strokeWidth: 1.8 }} />
        <div className="es-titre" style={{ gap: 4 }}><span className="es-lab" style={{ margin: 0 }}>{s?.nom}{d.urgente ? ' · urgente' : ''}</span><h2 style={{ fontSize: 'clamp(28px,4vw,38px)' }}>{d.objet}</h2>
          <p>Envoyée le {fmtDate(d.created_at, { dateStyle: 'long' })}{prenomPour ? ` · pour ${prenomPour}` : ''}{referent ? ` · Suivie par ${referent}` : ''}</p></div></div>
      {d.sante && <div className="es-conf"><Picto n="cadenas" />Cette demande est confidentielle. Seules les personnes du pôle Solidarité qui suivent votre demande la lisent.</div>}
      {suivi && OUVERTE(d.statut) && <BandeauSuivi s={suivi} statut={d.statut} />}
      <div className="panneau" style={{ display: 'grid', gap: 18 }}>
        <Frise statut={d.statut} annulee={annulee} />
        <p style={{ margin: 0 }}>{aide[d.statut]}</p>
        {fini && (dejaAvis ? <span className="pastille ok" style={{ justifySelf: 'start' }}>Merci pour votre retour</span> : (
          <div className="es-actions">
            {['Oui, cette aide m’a servi', 'Un peu', 'Pas vraiment'].map((r) => (
              <button key={r} className="btn o sm" disabled={envoi} onClick={async () => { if (await ecrire(`Mon retour : ${r}.`)) setAvis(true); }}>{r}</button>))}
          </div>))}
      </div>
      {/* Parcours de réponse : « Nous nous en occupons », « Ce que vous devez faire », fiches et services (rien si la base n'est pas à jour) */}
      <SuiviParcours demande={d.id} ouverte={OUVERTE(d.statut)} onAgi={chargerSuivi} />
      {d.description && <div className="panneau"><p className="es-lab">Ce que vous avez écrit</p><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.description}</p></div>}
      {resultat && <p className="succes" role="status">{resultat}</p>}
      {OUVERTE(d.statut) && <ActionsFamille d={d} fait={(m) => { setResultat(m); actualiser(); chargerSuivi(); }} />}
      {vosReponses.length > 0 && <div className="panneau"><p className="es-lab">Vos réponses{d.motif ? ` · ${d.motif}` : ''}</p><ul className="gd-recap">{vosReponses.map(([q, r]) => <li key={q}><span>{q}</span><b>{r}</b></li>)}</ul></div>}
      {/* Pièces : rien par défaut ; « La maison vous demande » quand le pôle a demandé un document ; lien discret si le motif le permet */}
      {(d.recherche || estRechercheEmploi(d.service_id, d.motif)) ? <SuiviEmploi d={d} prenom={prenomPour || undefined} /> : (
        <Pieces demande={d.id} modifiable={OUVERTE(d.statut)} mode={d.sante ? 'sur_demande' : piecesD.mode} types={piecesD.types} cadre titre="Documents" />)}

      <section aria-labelledby="t-echanges" style={{ display: 'grid', gap: 14 }}>
        <p className="es-lab" id="t-echanges" style={{ margin: 0 }}>Échanges avec la maison</p>
        <div className="es-fil" aria-live="polite">
          {msgs.length ? msgs.map((m) => (
            <div key={m.id} className={`es-bulle${m.auteur_id === p.id ? ' moi' : ''}`}>
              <small>{m.auteur_id === p.id ? 'Vous' : m.auteur_nom || 'La maison'} · {fmtDate(m.created_at, { day: 'numeric', month: 'short' })} à {fmtHeure(m.created_at)}</small>
              <p>{m.contenu}</p></div>))
            : <p className="muted" style={{ margin: 0 }}>Pas encore d’échange. La personne qui prend votre demande en charge vous écrira ici ou vous recontactera directement.</p>}
        </div>
        {d.statut !== 'close' && (
          <form className="es-ecrire" onSubmit={async (e) => { e.preventDefault(); if (await ecrire(texte)) setTexte(''); }}>
            <label className="sr" htmlFor="dm-texte">Votre message</label>
            <textarea id="dm-texte" className="input" value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Écrire à la maison…" maxLength={4000} />
            <button className="btn" disabled={envoi || !texte.trim()}>Envoyer</button>
          </form>)}
        <p className="erreur" role="alert">{err}</p>
      </section>
    </div>
  );
}
