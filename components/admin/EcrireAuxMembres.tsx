'use client';
// L4 (bureau A4) : « Écrire aux membres ». Le bureau (présidence, secrétariat) et le gouvernement envoient une notification
// à un groupe : tous, cartes actives, un village, un pôle, les inscrits d'une activité… Compteur en direct, aperçu,
// modèle « Convocation à l'AG » (15 jours au moins, statuts art. 18), historique « lu par N ».
// Base : ecrire_aux_membres (p_essai = compteur), mes_envois_groupes. Jamais aux mineurs ; 3 envois par jour au plus.
// Communication (30/12, P30-3) : même parcours que la Diffusion (components/bo/envoi/Envoi.tsx) : envoi d'essai à soi-même,
// heure programmée (programmer_envoi), confirmation, suivi « Lu par N / total » et envois programmés (suivi_envois).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Chargement, Ico, Puces, Vide, aujourdhui, messageErreur, type R } from './outils';
import { BoutonEssai, ChoixMoment, MOMENT_DEPART, SuiviEnvois, confirmerEnvoi, programmer, rechargerSuivi, type Moment } from '@/components/bo/envoi/Envoi';

type Cible = 'tous' | 'carte_active' | 'sans_carte' | 'village' | 'pole' | 'activite' | 'nouveaux' | 'bureau';
type Modele = 'libre' | 'convocation' | 'rappel';
const CIBLES: [Cible, string][] = [
  ['tous', 'Tous les membres'], ['carte_active', 'Cartes actives'], ['sans_carte', 'Sans carte'], ['village', 'Un village'],
  ['pole', 'Un pôle'], ['activite', 'Inscrits à une activité'], ['nouveaux', 'Nouveaux (7 jours)'], ['bureau', 'Le bureau'],
];
const LIB_CIBLE: Record<string, string> = Object.fromEntries(CIBLES);
const MAX_TITRE = 120, MAX_CORPS = 300;
const absente = (e: any) => e && (e.code === 'PGRST202' || e.code === '42883');

/** Date AAAA-MM-JJ dans n jours (heure de Paris). */
const dansJours = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

export default function EcrireAuxMembres({ param }: { param?: string }) {
  const sb = createClient();
  const [cible, setCible] = useState<Cible>('tous');
  const [valeur, setValeur] = useState('');
  const [modele, setModele] = useState<Modele>(param === 'convocation' ? 'convocation' : 'libre');
  const [titre, setTitre] = useState('');
  const [corps, setCorps] = useState('');
  const [ag, setAg] = useState({ date: dansJours(21), heure: '14:00', lieu: '', ordre: '' });
  const [nb, setNb] = useState<number | null>(null);
  const [comptage, setComptage] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [indispo, setIndispo] = useState(false);
  const [villages, setVillages] = useState<R[]>([]);
  const [activites, setActivites] = useState<R[]>([]);
  const [historique, setHistorique] = useState<R[] | null>(null);
  const [moment, setMoment] = useState<Moment>(MOMENT_DEPART);
  const [suiviOk, setSuiviOk] = useState(true);

  useEffect(() => {
    sb.from('villages').select('id,nom').eq('valide', true).order('nom').then(({ data }) => setVillages((data as R[]) ?? []));
    sb.from('evenements').select('id,titre,debut,slug,public').gte('debut', new Date(Date.now() - 864e5).toISOString()).order('debut').limit(60)
      .then(({ data }) => setActivites((data as R[]) ?? []));
  }, [sb]);

  const chargerHistorique = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_envois_groupes', { p_limite: 20 });
    if (absente(error)) { setIndispo(true); setHistorique([]); return; }
    setHistorique(error ? [] : ((data as R[]) ?? []));
  }, [sb]);
  useEffect(() => { chargerHistorique(); }, [chargerHistorique]);
  // Le suivi partagé (envois programmés + « Lu par ») remplace la liste ; base sans suivi_envois : l'ancienne liste
  useEffect(() => { sb.rpc('suivi_envois', { p_limite: 1 }).then(({ error }) => setSuiviOk(!error)); }, [sb]);

  // Modèle « Convocation à l'assemblée générale » : titre et texte composés, date à 15 jours au moins (statuts, art. 18)
  // Statuts, art. 18 : 15 jours au moins entre le DÉPART de la convocation et l'AG (départ programmé compris)
  const departAg = moment.mode === 'programme' && /^\d{4}-\d{2}-\d{2}/.test(moment.le) ? moment.le.slice(0, 10) : dansJours(0);
  const agMin = new Date(new Date(`${departAg}T12:00:00Z`).getTime() + 15 * 864e5).toISOString().slice(0, 10);
  const agTropTot = modele === 'convocation' && (!ag.date || ag.date < agMin);
  const dateAg = ag.date ? fmtDate(`${ag.date}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const titreFinal = modele === 'convocation' ? `Convocation à l’assemblée générale du ${dateAg}` : titre;
  const corpsFinal = modele === 'convocation'
    ? [`Vous êtes convoqué(e) à l’assemblée générale le ${dateAg} à ${ag.heure.replace(':', ' h ')}${ag.lieu.trim() ? `, ${ag.lieu.trim()}` : ''}.`,
       ag.ordre.trim() ? `Ordre du jour : ${ag.ordre.trim().replace(/\s*\n\s*/g, ' ; ')}.` : '', 'Les documents sont dans votre espace.'].filter(Boolean).join(' ')
    : corps;

  // Compteur en direct (p_essai) : « 87 personnes recevront »
  const minuteur = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (['village', 'pole', 'activite'].includes(cible) && !valeur) { setNb(null); return; }
    clearTimeout(minuteur.current);
    setComptage(true);
    minuteur.current = setTimeout(async () => {
      const { data, error } = await sb.rpc('ecrire_aux_membres', { p_cible: cible, p_valeur: valeur || null, p_titre: 'essai', p_corps: null, p_essai: true });
      setComptage(false);
      if (absente(error)) { setIndispo(true); setNb(null); return; }
      if (error) { setErr(messageErreur(error)); setNb(null); return; }
      setErr(''); setNb(Number((data as R)?.nb ?? 0));
    }, 350);
    return () => clearTimeout(minuteur.current);
  }, [sb, cible, valeur]);

  const choisirCible = (c: Cible) => { setCible(c); setValeur(''); };
  const choisirModele = (m: Modele) => {
    setModele(m);
    if (m === 'rappel') { setCible('activite'); if (!titre) setTitre('Rappel : '); }
  };

  const pret = !indispo && !envoi && !!nb && titreFinal.trim().length >= 3 && corpsFinal.length <= MAX_CORPS && titreFinal.length <= MAX_TITRE && !agTropTot;
  const nomValeur = useMemo(() => cible === 'village' ? villages.find((v) => String(v.id) === valeur)?.nom
    : cible === 'pole' ? POLES.find((p) => p.id === valeur)?.nom
    : cible === 'activite' ? activites.find((a) => a.id === valeur)?.titre : '', [cible, valeur, villages, activites]);

  const envoyer = async () => {
    if (!pret || !nb) return;
    if (!(await confirmerEnvoi({ nb, titre: titreFinal, cible, nomValeur, m: moment }))) return;
    setEnvoi(true); setErr('');
    // R-C2 b : une convocation « Maintenant » part aussi par l'envoi programmé (dans les minutes qui suivent) : la base y
    // contrôle la date de l'AG et les 15 jours (statuts, article 18)
    const convocMaintenant = modele === 'convocation' && moment.mode !== 'programme';
    if (convocMaintenant) {
      // corr2 (C-2) : la base choisit le départ (dans quelques minutes ; le soir, demain 8 h) et contrôle les 15 jours
      const { data, error } = await sb.rpc('programmer_convocation_maintenant', { p_cible: cible, p_valeur: valeur || null, p_titre: titreFinal.trim(),
        p_corps: corpsFinal.trim() || null, p_url: '/espace', p_ag_le: ag.date || null });
      setEnvoi(false);
      if (error) { setErr(messageErreur(error)); toast(messageErreur(error), { type: 'err' }); return; }
      const le = (data as R)?.le;
      toast(`Convocation enregistrée : départ ${le ? fmtDate(le, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'dans quelques minutes'} (suivi ci-dessous, annulable jusque-là).`, { type: 'ok' });
      setTitre(''); setCorps(''); setAg({ ...ag, ordre: '' }); setMoment(MOMENT_DEPART()); rechargerSuivi();
      return;
    }
    if (moment.mode === 'programme') {
      const m = moment;
      const e = await programmer({ cible, valeur: valeur || null, titre: titreFinal, corps: corpsFinal, url: '/espace', m,
        modele: modele === 'libre' ? null : modele, agLe: modele === 'convocation' ? ag.date : null });
      setEnvoi(false);
      if (e) { setErr(e); toast(e, { type: 'err' }); return; }
      toast('Envoi programmé : il est dans le suivi, annulable jusqu’à l’heure du départ.', { type: 'ok' });
      setTitre(''); setCorps(''); setAg({ ...ag, ordre: '' }); setMoment(MOMENT_DEPART()); rechargerSuivi();
      return;
    }
    const { data, error } = await sb.rpc('ecrire_aux_membres', {
      p_cible: cible, p_valeur: valeur || null, p_titre: titreFinal.trim(), p_corps: corpsFinal.trim() || null,
      p_url: '/espace', p_essai: false, p_modele: modele === 'libre' ? null : modele,
    });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); toast(messageErreur(error), { type: 'err' }); return; }
    toast(`Envoyé à ${(data as R)?.nb ?? nb} personne${Number((data as R)?.nb ?? nb) > 1 ? 's' : ''}.`, { type: 'ok' });
    setTitre(''); setCorps(''); setAg({ ...ag, ordre: '' });
    chargerHistorique(); rechargerSuivi();
  };

  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Communication</p><h1>Écrire aux membres</h1></div></header>
      {indispo && <p className="ad-horsligne" role="status">L’envoi groupé arrive avec la prochaine mise à jour de la base. En attendant : « Copier pour WhatsApp » dans les annonces.</p>}

      <section className="panneau ad-pile" aria-labelledby="ecr-dest">
        <h2 id="ecr-dest" className="ad-h2">1. À qui ?</h2>
        <Puces<Cible> label="Destinataires" valeur={cible} changer={choisirCible} options={CIBLES} />
        {cible === 'village' && (
          <label className="champ"><span>Village</span>
            <select className="input" value={valeur} onChange={(e) => setValeur(e.target.value)}>
              <option value="">Choisir un village…</option>
              {villages.map((v) => <option key={v.id} value={String(v.id)}>{v.nom}</option>)}
            </select></label>)}
        {cible === 'pole' && (
          <label className="champ"><span>Pôle</span>
            <select className="input" value={valeur} onChange={(e) => setValeur(e.target.value)}>
              <option value="">Choisir un pôle…</option>
              {POLES.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select></label>)}
        {cible === 'activite' && (
          <label className="champ"><span>Activité</span>
            <select className="input" value={valeur} onChange={(e) => setValeur(e.target.value)}>
              <option value="">Choisir une activité…</option>
              {activites.map((a) => <option key={a.id} value={a.id}>{a.titre} · {fmtDate(a.debut, { dateStyle: 'medium' })}</option>)}
            </select></label>)}
        <p className="ad-compteur" role="status" aria-live="polite">
          {comptage ? 'Calcul…' : nb === null ? 'Choisissez les destinataires.' : nb === 0 ? 'Personne ne correspond.' : <><b>{nb}</b> personne{nb > 1 ? 's' : ''} recevr{nb > 1 ? 'ont' : 'a'} ce message.</>}
        </p>
        <small className="aide">Seuls les membres majeurs qui ont signé la charte reçoivent un envoi groupé. Aucun envoi aux mineurs.</small>
      </section>

      <section className="panneau ad-pile" aria-labelledby="ecr-msg">
        <h2 id="ecr-msg" className="ad-h2">2. Le message</h2>
        <Puces<Modele> label="Modèle" valeur={modele} changer={choisirModele}
          options={[['libre', 'Message libre'], ['convocation', 'Convocation à l’AG'], ['rappel', 'Rappel d’activité']]} />
        {modele === 'convocation' ? (
          <div className="ad-pile">
            <div className="grille2">
              <label className="champ"><span>Date de l’assemblée</span>
                <input className="input" type="date" min={agMin} value={ag.date} onChange={(e) => setAg({ ...ag, date: e.target.value })} aria-invalid={agTropTot} /></label>
              <label className="champ"><span>Heure (heure de Paris)</span>
                <input className="input" type="time" value={ag.heure} onChange={(e) => setAg({ ...ag, heure: e.target.value })} /></label>
            </div>
            {agTropTot && <p className="erreur" role="alert">La convocation part au moins 15 jours avant l’assemblée (statuts, article 18{moment.mode === 'programme' ? ', comptés depuis le départ programmé' : ''}) : choisissez le {fmtDate(`${agMin}T12:00:00`, { dateStyle: 'long' })} ou plus tard.</p>}
            <label className="champ"><span>Lieu (ou « en visio »)</span>
              <input className="input" value={ag.lieu} maxLength={80} onChange={(e) => setAg({ ...ag, lieu: e.target.value })} /></label>
            <label className="champ"><span>Ordre du jour (un point par ligne)</span>
              <textarea className="input" rows={4} value={ag.ordre} onChange={(e) => setAg({ ...ag, ordre: e.target.value })} /></label>
          </div>
        ) : (
          <div className="ad-pile">
            <label className="champ"><span>Titre</span>
              <input className="input" value={titre} maxLength={MAX_TITRE} onChange={(e) => setTitre(e.target.value)} /></label>
            <label className="champ"><span>Texte</span>
              <textarea className="input" rows={4} value={corps} maxLength={MAX_CORPS} onChange={(e) => setCorps(e.target.value)} />
              <small>{corps.length} / {MAX_CORPS} caractères</small></label>
          </div>
        )}
        {corpsFinal.length > MAX_CORPS && <p className="erreur" role="alert">Le texte dépasse {MAX_CORPS} caractères ({corpsFinal.length}) : raccourcissez l’ordre du jour, les documents sont dans l’espace.</p>}
        <small className="aide">Jamais de demande de RIB, de numéro de sécurité sociale ni de situation administrative : la base refuse ces messages.</small>
      </section>

      <section className="panneau ad-pile" aria-labelledby="ecr-apercu">
        <h2 id="ecr-apercu" className="ad-h2">3. Aperçu sur le téléphone</h2>
        <div className="ad-apercu-notif" aria-hidden={!titreFinal}>
          <img src="/img/monogramme-96.webp" alt="" width={36} height={36} />
          <div><b>{titreFinal || 'Titre du message'}</b><p>{corpsFinal || 'Le texte apparaît ici.'}</p></div>
        </div>
        <small className="aide">Les notifications ne partent pas la nuit (21 h – 8 h) : un message envoyé le soir arrive le matin.{cible === 'activite' ? ' Un toucher ouvre la fiche de l’activité.' : ''}</small>
        <BoutonEssai className="btn o" titre={titreFinal} corps={corpsFinal} url="/espace" cible={cible} valeur={valeur || null} />
        <ChoixMoment m={moment} changer={setMoment} peutProgrammer />
        <p className="erreur" role="alert">{err}</p>
        <button className="btn xl plein" disabled={!pret} onClick={envoyer}><Ico n="message" /> {envoi ? 'Envoi…' : moment.mode === 'programme' ? `Programmer l’envoi${nb ? ` à ${nb} personne${nb > 1 ? 's' : ''}` : ''}` : nb ? `Envoyer à ${nb} personne${nb > 1 ? 's' : ''}` : 'Envoyer'}</button>
      </section>

      <SuiviEnvois titre="Envois programmés et derniers envois" limite={20} />
      {!suiviOk && <section className="ad-pile" aria-labelledby="ecr-hist">
        <h2 id="ecr-hist" className="ad-h2">Derniers envois</h2>
        {historique === null ? <Chargement /> : !historique.length ? <Vide titre="Aucun envoi groupé pour le moment." /> : (
          <ul className="ad-liste">
            {historique.map((h) => (
              <li key={h.id} className="ad-item">
                <div className="ad-item-txt"><b>{h.titre}</b>
                  <span>{[fmtDate(h.le, { dateStyle: 'medium', timeStyle: 'short' }), LIB_CIBLE[h.cible] ?? h.cible, h.auteur].filter(Boolean).join(' · ')}</span></div>
                <span className="pastille">Lu par {h.lus ?? 0} / {h.nb}</span>
              </li>))}
          </ul>
        )}
        <small className="aide">Pour une annonce durable (site et espace), passez par « Annonces et événements ». Aujourd’hui : {fmtDate(`${aujourdhui()}T12:00:00`, { dateStyle: 'long' })}.</small>
      </section>}
    </div>
  );
}
