'use client';
/**
 * Messages, façon messagerie du téléphone : la LISTE des conversations (nom de l'autre, aperçu, heure, non-lus),
 * puis le FIL en plein écran (« ‹ Messages » ou le bouton Retour du téléphone ramènent à la liste).
 * Base (lot L6) : mes_conversations, marquer_canal_lu, retirer_mon_message ; L4 : bloquer_membre, garde des envois ;
 * lot communauté : signaler_contenu (repli si absent). Repli complet si les fonctions L6 manquent (lecture des salons).
 * Le message envoyé s'affiche tout de suite (« Envoi… »), puis l'heure ; en cas de refus, « Non envoyé · Réessayer »
 * et le texte revient dans le champ.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { messageErreur } from '@/components/famille/commun';
import { type Aller, initialesDe, Picto, type R, teinteDe } from './base';
import { BandeauCarte } from './Paiements';
import './messages.css';

type Conv = { id: string; type: string; section: 'prive' | 'salon' | 'annonces' | 'pole'; nom: string; description?: string | null;
  lecture_seule: boolean; peut_ecrire: boolean; pole_id?: string | null; autre_id?: string | null; bloque?: boolean;
  dernier_contenu?: string | null; dernier_auteur?: string | null; dernier_moi?: boolean; dernier_le?: string | null; non_lus: number; ordre?: number };
type Msg = R & { etat?: 'envoi' | 'erreur'; erreur?: string };

const MOTIFS: [string, string][] = [
  ['blessant', 'Blessant ou insultant'], ['faux', 'Faux ou trompeur'], ['prive', 'Dévoile la vie privée de quelqu’un'],
  ['mineur', 'Met un enfant en danger ou en scène'], ['arnaque', 'Arnaque ou vente'], ['division', 'Propos qui divisent la famille'], ['autre', 'Autre raison'],
];
const fonctionAbsente = (e: any) => /does not exist|PGRST202|Could not find the function/i.test(String(e?.message ?? ''));

const ini = (nom: string) => { const m = nom.trim().split(/\s+/); return initialesDe(m[0], m.length > 1 ? m[m.length - 1] : ''); };

/** Avatar d'une conversation (V9) : personnes en rond teinté, maison, pôles et salons en carré arrondi. */
function AvConv({ c, taille = 'l' }: { c: Conv; taille?: 's' | 'l' }) {
  if (c.section === 'prive') return <span className={`av ${taille}`} data-t={teinteDe(c.autre_id ?? c.nom)} aria-hidden="true">{ini(c.nom)}</span>;
  if (c.section === 'salon') return <span className={`av ${taille} salon`} data-t="3" aria-hidden="true"><Picto n="groupe" /></span>;
  return <span className={`av ${taille} pole`} aria-hidden="true"><Picto n={c.section === 'annonces' ? 'accueil' : c.pole_id === 'juridique' ? 'balance' : 'pole'} /></span>;
}
type FiltreConv = 'tout' | 'non_lus' | 'prive' | 'pole' | 'salon';
const FILTRES_CONV: [FiltreConv, string][] = [['tout', 'Tout'], ['non_lus', 'Non lus'], ['prive', 'Personnes'], ['pole', 'Pôles'], ['salon', 'Salons']];

// Dernier état connu de la liste : réaffiché tout de suite au retour sur Messages, puis actualisé
let cacheListe: Conv[] | null = null;

/** « 14 h 05 », « hier », « lundi », « 3 janv. » */
function quandCourt(d?: string | null) {
  if (!d) return '';
  const t = new Date(d), maintenant = new Date();
  const jour = (x: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(x);
  const ecart = (+new Date(jour(maintenant)) - +new Date(jour(t))) / 864e5;
  if (ecart <= 0) return fmtHeure(d);
  if (ecart === 1) return 'Hier';
  if (ecart < 7) { const j = fmtDate(d, { weekday: 'short' }); return j.charAt(0).toUpperCase() + j.slice(1); }
  return fmtDate(d, { day: 'numeric', month: 'short' });
}

/** Séparateur de jour : « Aujourd'hui », « Hier », sinon « lundi 22 décembre ». */
function jourLisible(d: string) {
  const jour = (x: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(x);
  const ecart = (+new Date(jour(new Date())) - +new Date(jour(new Date(d)))) / 864e5;
  if (ecart <= 0) return 'Aujourd’hui';
  if (ecart === 1) return 'Hier';
  return fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' });
}

function depuisCanaux(l: R[], moi: string): Conv[] {
  return l.map((c) => ({
    id: c.id, type: c.type, section: c.type === 'prive' ? 'prive' : c.type === 'annonces' ? 'annonces' : c.type === 'pole' ? 'pole' : 'salon',
    nom: c.type === 'prive' ? (String(c.nom).split(' · ').find((n: string) => n !== moi) ?? c.nom) : c.nom,
    description: c.description, lecture_seule: !!c.lecture_seule, peut_ecrire: !c.lecture_seule, pole_id: c.pole_id, non_lus: 0, ordre: c.ordre,
  }));
}

/* ================================================================ Messages */
export function Messages({ p, valide, aller, canalInitial }: { p: R; valide: boolean; aller: Aller; canalInitial?: string | null }) {
  const sb = useMemo(() => createClient(), []);
  const [liste, setListe] = useState<Conv[] | null>(cacheListe);
  const [ouvert, setOuvert] = useState<string | null>(canalInitial ?? null);
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState<FiltreConv>('tout');
  const pousse = useRef(false); // l'entrée d'historique du fil vient de cet écran (Retour = history.back())

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_conversations');
    let l: Conv[];
    if (error || !Array.isArray(data)) {
      const { data: c } = await sb.from('canaux').select('*').order('ordre');
      l = depuisCanaux((c as R[]) ?? [], `${p.prenom ?? ''} ${p.nom ?? ''}`.trim());
    } else l = data as Conv[];
    cacheListe = l; setListe(l);
  }, [sb, p.prenom, p.nom]);
  useEffect(() => { charger(); }, [charger]);
  // Retour dans l'appli : la liste a pu changer pendant la veille
  useEffect(() => {
    const vis = () => { if (document.visibilityState === 'visible' && !ouvert) charger(); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [charger, ouvert]);

  const ouvrir = (id: string) => {
    setOuvert(id); pousse.current = true;
    history.pushState(null, '', `#messages/${encodeURIComponent(id)}`);
    window.scrollTo({ top: 0 });
  };
  const fermer = () => {
    if (pousse.current) { history.back(); return; }           // la coquille remonte Messages sur la liste
    history.replaceState(null, '', '#messages'); setOuvert(null); charger();
  };

  const conv = liste?.find((c) => c.id === ouvert) ?? null;
  if (ouvert && (conv || liste === null)) {
    return conv ? <Fil p={p} conv={conv} valide={valide} aller={aller} fermer={fermer} recharger={charger} />
      : <p className="muted" aria-live="polite">Ouverture de la conversation…</p>;
  }

  const q = recherche.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tous = liste ?? [];
  const cherches = tous.filter((c) => !q || c.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q));
  // Annonces épinglées en tête, puis les conversations par dernier message (ordre de la base)
  const ranges = [...cherches.filter((c) => c.section === 'annonces'), ...cherches.filter((c) => c.section !== 'annonces')];
  const visibles = ranges.filter((c) => filtre === 'tout' ? true : filtre === 'non_lus' ? c.non_lus > 0 && !c.bloque
    : filtre === 'salon' ? c.section === 'salon' || c.section === 'annonces' : c.section === filtre);
  const total = tous.filter((c) => !c.bloque).reduce((n, c) => n + (c.non_lus || 0), 0);
  const nbNonLues = tous.filter((c) => c.non_lus > 0 && !c.bloque).length;
  const libFiltre = FILTRES_CONV.find(([k]) => k === filtre)?.[1] ?? '';

  return (
    <div className="msg-liste-ecran">
      <div className="msg-tete">
        <h1 tabIndex={-1}>Messages{total ? <span className="sr">, {total} non lu{total > 1 ? 's' : ''}</span> : null}</h1>
        {valide && <button type="button" className="btn-icone doux msg-ecrire" onClick={() => aller('repertoire')} aria-label="Nouveau message : choisir quelqu’un dans le répertoire" title="Nouveau message"><Picto n="crayon" /></button>}
      </div>
      {!valide && <BandeauCarte aller={aller} texte="Votre carte est en attente : vous lisez déjà les annonces officielles. Les salons de la maison, pour écrire à la famille, s’ouvrent dès qu’elle est activée (30 € par an, réglés au forum ou auprès du bureau)." />}
      <label className="recherche msg-recherche"><Picto n="loupe" /><span className="sr">Chercher une personne, un salon</span>
        <input className="input" type="search" placeholder="Chercher une personne, un salon" value={recherche} onChange={(e) => setRecherche(e.target.value)} /></label>
      <div className="filtres" role="group" aria-label="Trier les conversations">
        {FILTRES_CONV.map(([k, l]) => (
          <button key={k} type="button" className="filtre" aria-pressed={filtre === k} onClick={() => setFiltre(k)}>
            {l}{k === 'non_lus' && nbNonLues > 0 && <span className="compte" aria-hidden="true">{nbNonLues}</span>}
            {k === 'non_lus' && nbNonLues > 0 && <span className="sr"> ({nbNonLues})</span>}</button>))}
      </div>
      {liste === null ? (
        <ul className="msg-liste" aria-busy="true" aria-label="Chargement des conversations">{[0, 1, 2, 3].map((k) => <li key={k} className="msg-squel" aria-hidden="true"><span className="squel o" /><span><span className="squel l1" /><span className="squel l2" /></span></li>)}</ul>
      ) : visibles.length ? (
        <ul className="msg-liste" aria-label={filtre === 'tout' ? 'Conversations' : `Conversations : ${libFiltre}`}>
          {visibles.map((c) => {
            const nl = c.non_lus > 0 && !c.bloque;
            const apercu = c.bloque ? 'Membre bloqué' : c.dernier_contenu
              ? `${c.dernier_moi ? '' : c.section === 'prive' ? '' : c.dernier_auteur ? `${c.dernier_auteur.split(' ')[0]} : ` : ''}${c.dernier_contenu}`
              : c.section === 'annonces' ? 'Les informations officielles de la maison' : 'Aucun message pour l’instant';
            return (
              <li key={c.id}>
                <button type="button" className={`msg-ligne${nl ? ' non-lu' : ''}${c.bloque ? ' bloque' : ''}`} onClick={() => ouvrir(c.id)}>
                  <AvConv c={c} />
                  <span className="msg-corps">
                    <b className="msg-nom">{c.nom}{c.section === 'annonces' && <><Picto n="epingle" className="msg-epingle" /><span className="sr"> (épinglé)</span></>}</b>
                    <span className="msg-apercu">{c.dernier_moi && c.dernier_contenu && !c.bloque && <><Picto n="coche" className="msg-coche" /><span className="sr">Vous : </span></>}{apercu}</span>
                  </span>
                  <span className="msg-cote">
                    <time className="msg-heure" dateTime={c.dernier_le ?? undefined}>{quandCourt(c.dernier_le)}</time>
                    {nl && <span className="msg-pastille"><span aria-hidden="true">{c.non_lus > 98 ? '99+' : c.non_lus}</span><span className="sr">{c.non_lus} non lu{c.non_lus > 1 ? 's' : ''}</span></span>}
                  </span>
                </button>
              </li>);
          })}
        </ul>
      ) : filtre !== 'tout' || q ? (
        <div className="vide"><h3>{filtre === 'non_lus' && !q ? 'Tout est lu' : 'Aucune conversation ici'}</h3>
          <p>{q ? `Personne ne correspond à « ${recherche.trim()} ».` : filtre === 'non_lus' ? 'Vous avez lu tous vos messages.' : `Aucune conversation dans « ${libFiltre} ».`}</p>
          <button type="button" className="btn o" onClick={() => { setFiltre('tout'); setRecherche(''); }}>{q ? `Retirer « ${recherche.trim()} »` : 'Voir toutes les conversations'}</button></div>
      ) : (
        <div className="vide"><span className="rond" aria-hidden="true"><Picto n="bulle" /></span>
          <h3>Personne ne vous a encore écrit</h3>
          <p>Retrouvez quelqu’un de la famille dans le répertoire et touchez « Écrire ».</p>
          {valide && <button type="button" className="btn" onClick={() => aller('repertoire')}>Ouvrir le répertoire</button>}</div>
      )}
    </div>
  );
}

/* ================================================================ Une conversation, en plein écran */
function Fil({ p, conv, valide, aller, fermer, recharger }: { p: R; conv: Conv; valide: boolean; aller: Aller; fermer: () => void; recharger: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [texte, setTexte] = useState('');
  const [annonce, setAnnonce] = useState('');
  const [action, setAction] = useState<Msg | 'canal' | null>(null);
  const [signaler, setSignaler] = useState<Msg | null>(null);
  const defil = useRef<HTMLDivElement>(null);
  const enBas = useRef(true);
  const champ = useRef<HTMLTextAreaElement>(null);
  const ecran = useRef<HTMLDivElement>(null);

  const marquerLu = useCallback(() => {
    sb.rpc('marquer_canal_lu', { p_canal: conv.id }).then(() => dispatchEvent(new Event('dk:messages-lus')));
  }, [sb, conv.id]);
  const lire = useCallback(async () => {
    const { data } = await sb.from('messages').select('*').eq('canal_id', conv.id).order('created_at', { ascending: false }).limit(200);
    const recus = ((data as Msg[]) ?? []).reverse();
    setMsgs((m) => {
      const enCours = (m ?? []).filter((x) => x.etat);   // garder les bulles « Envoi… » et « Non envoyé »
      return [...recus, ...enCours];
    });
  }, [sb, conv.id]);

  useEffect(() => {
    lire(); marquerLu();
    const ch = sb.channel(`c-${conv.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `canal_id=eq.${conv.id}` }, (pl: any) => {
        const n = pl.new as Msg;
        setMsgs((m) => ((m ?? []).some((x) => x.id === n.id) ? m : [...(m ?? []), n]));
        if (n.auteur_id !== p.id) {
          setAnnonce(`Nouveau message de ${n.auteur_nom || 'un membre'} : ${String(n.contenu).slice(0, 120)}`);
          if (document.visibilityState === 'visible') marquerLu();
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `canal_id=eq.${conv.id}` }, (pl: any) => {
        setMsgs((m) => (m ?? []).map((x) => (x.id === pl.new.id ? { ...x, ...pl.new } : x)));
      })
      .subscribe();
    // Le temps réel a pu couper pendant la veille : relire en revenant
    const vis = () => { if (document.visibilityState === 'visible') { lire(); marquerLu(); } };
    document.addEventListener('visibilitychange', vis);
    return () => { sb.removeChannel(ch); document.removeEventListener('visibilitychange', vis); };
  }, [sb, conv.id, p.id, lire, marquerLu]);

  useEffect(() => { const el = defil.current; if (el && enBas.current) el.scrollTop = el.scrollHeight; }, [msgs]);
  useEffect(() => { ecran.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }); }, []);

  const envoyer = async (contenu: string, remplace?: string) => {
    const tmp: Msg = { id: remplace ?? `tmp-${Date.now()}`, canal_id: conv.id, auteur_id: p.id, auteur_nom: 'Vous', contenu, created_at: new Date().toISOString(), etat: 'envoi' };
    setMsgs((m) => (remplace ? (m ?? []).map((x) => (x.id === remplace ? tmp : x)) : [...(m ?? []), tmp]));
    enBas.current = true;
    const { data, error } = await sb.from('messages').insert({ canal_id: conv.id, contenu }).select('*').single();
    if (error || !data) {
      const raison = conv.lecture_seule ? 'Seul le gouvernement écrit dans les annonces.' : messageErreur(error);
      setMsgs((m) => (m ?? []).map((x) => (x.id === tmp.id ? { ...x, etat: 'erreur', erreur: raison } : x)));
      setTexte((t) => t || contenu);   // le texte tapé n'est jamais perdu
      toast(raison, { type: 'err' });
      return;
    }
    setMsgs((m) => { const sans = (m ?? []).filter((x) => x.id !== tmp.id); return sans.some((x) => x.id === (data as Msg).id) ? sans : [...sans, data as Msg]; });
  };
  const soumettre = (e: React.FormEvent) => {
    e.preventDefault(); const c = texte.trim(); if (!c) return;
    setTexte(''); envoyer(c); champ.current?.focus();
  };

  const retirer = async (m: Msg) => {
    setAction(null);
    if (!(await confirmer({ question: 'Retirer ce message ?', detail: 'Les autres verront « Message retiré par son auteur ».', oui: 'Retirer', danger: true }))) return;
    let { error } = await sb.rpc('retirer_mon_message', { p_id: m.id });
    if (error && fonctionAbsente(error)) ({ error } = await sb.from('messages').delete().eq('id', m.id));
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('Message retiré.'); lire();
  };
  const bloquer = async (autre: string | null | undefined, nom: string) => {
    setAction(null);
    if (!autre) return;
    if (!(await confirmer({ question: `Bloquer ${nom} ?`, detail: 'Cette personne ne pourra plus vous écrire ni vous envoyer de notification. Vous pourrez la débloquer dans Moi, Sécurité.', oui: 'Bloquer', danger: true }))) return;
    const { error } = await sb.rpc('bloquer_membre', { p_autre: autre });
    if (error) { toast(fonctionAbsente(error) ? 'Le blocage arrive avec la prochaine mise à jour. En attendant, écrivez à la maison.' : messageErreur(error), { type: 'err' }); return; }
    toast(`${nom} est bloqué.`); recharger(); if (conv.section === 'prive') fermer();
  };
  const copier = async (m: Msg) => { setAction(null); try { await navigator.clipboard.writeText(m.contenu); toast('Texte copié.'); } catch { toast('Copie impossible sur ce téléphone.', { type: 'err' }); } };

  // Appui long sur une bulle (téléphone) ou clic droit : les gestes du message
  const appui = useRef<number | null>(null);
  const gestes = (m: Msg) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === 'mouse' || m.etat || m.retire_le) return; appui.current = window.setTimeout(() => setAction(m), 500); },
    onPointerUp: () => { if (appui.current) clearTimeout(appui.current); },
    onPointerLeave: () => { if (appui.current) clearTimeout(appui.current); },
    onPointerCancel: () => { if (appui.current) clearTimeout(appui.current); },
    onContextMenu: (e: React.MouseEvent) => { if (m.etat || m.retire_le) return; e.preventDefault(); setAction(m); },
  });

  const groupes = useMemo(() => {
    const g: { jour: string; m: Msg[] }[] = [];
    (msgs ?? []).forEach((m) => {
      const j = jourLisible(m.created_at);
      if (g.length && g[g.length - 1].jour === j) g[g.length - 1].m.push(m); else g.push({ jour: j, m: [m] });
    });
    return g;
  }, [msgs]);
  const ecrire = conv.peut_ecrire && !conv.bloque && (valide || conv.section !== 'salon');

  return (
    <div className="msg-fil-ecran" ref={ecran}>
      <header className="msg-fil-tete">
        <button type="button" className="msg-retour" onClick={fermer} aria-label="Revenir à la liste des messages"><Picto n="retour" /><span className="msg-retour-l">Messages</span></button>
        <AvConv c={conv} taille="s" />
        <span className="msg-fil-nom"><h1 tabIndex={-1}>{conv.nom}</h1>
          <small>{conv.section === 'prive' ? 'Conversation privée, vous deux seulement' : conv.description || (conv.section === 'annonces' ? 'Informations officielles' : 'Salon de la maison')}</small></span>
        {conv.section === 'prive' && conv.autre_id && <button type="button" className="btn-icone msg-opt-tete" onClick={() => setAction('canal')} aria-label={`Options de la conversation avec ${conv.nom}`}><Picto n="points" /></button>}
      </header>

      <div className="msg-defil" ref={defil} onScroll={(e) => { const el = e.currentTarget; enBas.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        <div className="sr" aria-live="polite">{annonce}</div>
        {msgs === null ? <p className="muted">…</p> : msgs.length === 0 ? (
          <p className="msg-vide">{conv.lecture_seule ? 'Aucune annonce pour l’instant. Le gouvernement publie ici les informations officielles.'
            : conv.section === 'prive' ? `Écrivez le premier message à ${conv.nom}.` : 'Pas encore de message dans ce salon. Dites bonjour !'}</p>
        ) : (
          <ol className="msg-fil" aria-label={`Messages avec ${conv.nom}`}>
            {groupes.map((g) => (
              <li key={g.jour} className="msg-jour-bloc">
                <span className="msg-jour">{g.jour}</span>
                <ol className="msg-fil">
                  {g.m.map((m, k) => {
                    const moi = m.auteur_id === p.id;
                    const suite = k > 0 && g.m[k - 1].auteur_id === m.auteur_id;
                    return (
                      <li key={m.id} className={`msg-bulle${moi ? ' moi' : ' recu'}${suite ? ' suite' : ''}${m.retire_le ? ' retire' : ''}${m.etat ? ` ${m.etat}` : ''}`} {...gestes(m)}>
                        {!moi && !suite && conv.section !== 'prive' && <b className="msg-auteur">{m.auteur_nom}</b>}
                        <p>{m.contenu}</p>
                        <span className="msg-pied">
                          {m.etat === 'envoi' ? <span>Envoi…</span>
                            : m.etat === 'erreur' ? <><span className="msg-err">Non envoyé</span><button type="button" className="lien" onClick={() => envoyer(m.contenu, m.id)}>Réessayer</button>
                              <button type="button" className="lien" onClick={() => setMsgs((l) => (l ?? []).filter((x) => x.id !== m.id))}>Effacer</button></>
                            : <time dateTime={m.created_at}>{fmtHeure(m.created_at)}</time>}
                          {moi && !m.etat && !m.retire_le && <span className="msg-accuse"><Picto n="coche" /><span className="sr">envoyé</span></span>}
                          {!m.etat && !m.retire_le && <button type="button" className="msg-opt" onClick={() => setAction(m)} aria-label={`Options du message${moi ? '' : ` de ${m.auteur_nom}`}`}><Picto n="points" /></button>}
                        </span>
                      </li>);
                  })}
                </ol>
              </li>))}
          </ol>
        )}
      </div>

      <div className="msg-pied-fil">
        {conv.bloque ? <p className="msg-info">Vous avez bloqué ce membre. Débloquez-le dans Moi, Sécurité, pour lui écrire.</p>
          : !conv.lecture_seule && !valide && conv.section === 'salon' ? (
            <div className="msg-info"><p>Pour écrire dans ce salon, votre carte doit être active.</p><button className="btn sm" onClick={() => aller('paiements')}>Activer ma carte</button></div>
          ) : ecrire ? (
            <form onSubmit={soumettre} className="msg-composer">
              <label className="sr" htmlFor="msg-texte">Votre message à {conv.nom}</label>
              <textarea id="msg-texte" ref={champ} className="input" value={texte} maxLength={4000} rows={1} onChange={(e) => setTexte(e.target.value)} placeholder="Écrire un message"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 900) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
              <button className="msg-envoyer" disabled={!texte.trim()} aria-label="Envoyer"><Picto n="envoyer" /></button>
            </form>
          ) : <p className="msg-info">Salon en lecture seule : le gouvernement y publie les informations officielles.</p>}
      </div>

      {action && (
        <FeuilleActions titre={action === 'canal' ? conv.nom : 'Ce message'} fermer={() => setAction(null)}>
          {action !== 'canal' && action.auteur_id === p.id && <button type="button" onClick={() => retirer(action)}>Retirer mon message</button>}
          {action !== 'canal' && <button type="button" onClick={() => copier(action)}>Copier le texte</button>}
          {action !== 'canal' && action.auteur_id !== p.id && <button type="button" onClick={() => { setSignaler(action); setAction(null); }}>Signaler ce message</button>}
          {action !== 'canal' && action.auteur_id !== p.id && action.auteur_id && <button type="button" className="danger" onClick={() => bloquer(action.auteur_id, action.auteur_nom || 'ce membre')}>Bloquer {action.auteur_nom || 'ce membre'}</button>}
          {action === 'canal' && <button type="button" className="danger" onClick={() => bloquer(conv.autre_id, conv.nom)}>Bloquer {conv.nom}</button>}
        </FeuilleActions>
      )}
      {signaler && <FeuilleSignaler m={signaler} fermer={() => setSignaler(null)} bloquer={() => bloquer(signaler.auteur_id, signaler.auteur_nom || 'ce membre')} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Feuilles du bas (gestes d'un message, signalement) */
function FeuilleActions({ titre, fermer, children }: { titre: string; fermer: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    return () => { removeEventListener('keydown', esc); avant?.focus?.(); };
  }, [fermer]);
  // Portail : la rubrique animée (transform) ne doit pas servir de cadre à la feuille
  return createPortal(
    <>
      <div className="msg-voile" onClick={fermer} />
      <div className="msg-feuille" role="dialog" aria-modal="true" aria-label={titre} ref={ref}>
        <p className="msg-feuille-t">{titre}</p>
        <div className="msg-feuille-actions">{children}<button type="button" className="o" onClick={fermer}>Fermer</button></div>
      </div>
    </>, document.body);
}

function FeuilleSignaler({ m, fermer, bloquer }: { m: Msg; fermer: () => void; bloquer: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [motif, setMotif] = useState('');
  const [precision, setPrecision] = useState('');
  const [aussiBloquer, setAussiBloquer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc);
  }, [fermer]);
  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); if (!motif) return; setEnvoi(true);
    const { error } = await sb.rpc('signaler_contenu', { p_type: 'message', p_id: m.id, p_motif: motif, p_precision: precision.trim() || null });
    setEnvoi(false);
    if (error && !fonctionAbsente(error)) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(error ? 'Le signalement en ligne arrive bientôt. En attendant, écrivez à contactdiemekunda@gmail.com : le bureau regarde.' : 'Merci. Le bureau regarde ce message, et seulement lui. Votre nom n’est pas donné à l’auteur.', error ? { type: 'err', duree: 8000 } : {});
    fermer(); if (aussiBloquer) bloquer();
  };
  return createPortal(
    <>
      <div className="msg-voile" onClick={fermer} />
      <div className="msg-feuille" role="dialog" aria-modal="true" aria-labelledby="sig-t" ref={ref}>
        <form onSubmit={envoyer} className="msg-signaler">
          <p className="msg-feuille-t" id="sig-t">Signaler ce message</p>
          <fieldset><legend className="sr">Pourquoi ?</legend>
            {MOTIFS.map(([k, l]) => <label key={k} className="msg-choix"><input type="radio" name="motif" value={k} checked={motif === k} onChange={() => setMotif(k)} /><span>{l}</span></label>)}
          </fieldset>
          <label className="msg-champ">Un mot pour le bureau (facultatif)
            <textarea className="input" maxLength={300} value={precision} onChange={(e) => setPrecision(e.target.value)} /></label>
          {m.auteur_id && <label className="msg-choix"><input type="checkbox" checked={aussiBloquer} onChange={(e) => setAussiBloquer(e.target.checked)} /><span>Bloquer aussi {m.auteur_nom || 'ce membre'}</span></label>}
          <div className="msg-feuille-actions ligne"><button type="button" className="o" onClick={fermer}>Annuler</button><button disabled={!motif || envoi}>{envoi ? 'Envoi…' : 'Signaler'}</button></div>
        </form>
      </div>
    </>, document.body);
}
