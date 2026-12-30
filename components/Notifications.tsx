'use client';
// Cloche « Mes notifications » : pastille des non lues (temps réel), panneau avec la liste,
// « Tout marquer comme lu », et un appui qui ouvre l'adresse de la notification et la marque comme lue.
// Base (lot 0) : table notifications, RPC mes_notifications, notifications_non_lues, marquer_notifications_lues.
// V8 (L3) : catégories, fils regroupés (« (3) »), étiquette « Urgent », lien « Réglages », rechargement sur UPDATE
// (un fil regroupé est une mise à jour), temps réel seulement quand l'application est visible, fuseau du téléphone.
// Plusieurs cloches peuvent être affichées en même temps (barre latérale + téléphone) : elles partagent un seul abonnement.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { etatMessagerie } from '@/components/espace/messagerie';
import { poserFuseau } from '@/lib/push';
import '@/app/espace.css';
import './notifications.css';

export type Notif = {
  id: number; type: string; titre: string; corps: string | null; url: string | null; priorite: number | null; creee_le: string; lue_le: string | null;
  /** V8 (L3) : absents tant que le SQL du lot n'est pas appliqué */
  categorie?: string | null; urgente?: boolean | null; nombre?: number | null;
};

/** Adresse de l'écran des réglages (Moi › Notifications et e-mails). */
export const LIEN_REGLAGES_NOTIF = '/espace#moi/notifications';

/** Libellés courts des catégories (la base les calcule : _categorie_notif). */
export const CATEGORIES_NOTIF: Record<string, string> = {
  demandes: 'Mes demandes', famille: 'Famille', messages: 'Messages', activites: 'Activités', engagement: 'Engagement',
  annonces: 'Annonces', equipe: 'Pôle et bureau', ressources: 'Pour vous', resume: 'Résumé',
};

/** Événement envoyé quand une nouvelle notification arrive (le bloc « À traiter » se recharge). */
export const EVT_NOTIF = 'dk:notifications';

/* ---------------------------------------------------------------- Compteur partagé (une seule souscription) */
let nonLues = 0;
let abonnes = 0;
let arret: (() => void) | null = null;
const ecouteurs = new Set<() => void>();
const publier = () => ecouteurs.forEach((f) => f());

export async function recompterNotifications() {
  // Vague 6 : le même appel que la pastille Messages (etat_messagerie, partagé) ; repli sur notifications_non_lues
  const e = await etatMessagerie();
  let n: number;
  if (e) n = Math.max(0, Number(e.notifications_non_lues) || 0);
  else {
    const { data, error } = await createClient().rpc('notifications_non_lues');
    if (error) return;
    n = Math.max(0, Number(data ?? 0) || 0);
  }
  if (n !== nonLues) { nonLues = n; publier(); }
}

function demarrer() {
  const sb = createClient();
  let fini = false;
  let uid: string | null = null;
  let canal: ReturnType<typeof sb.channel> | null = null;
  // Temps réel seulement quand l'application est visible (fiabilité § 4.3) : moins de connexions ouvertes,
  // et la batterie du téléphone est épargnée. Au retour, on recompte et on se réabonne.
  const brancher = () => {
    if (fini || !uid || canal || document.visibilityState !== 'visible') return;
    // Même méthode que les messages des demandes : postgres_changes filtré sur la personne connectée
    canal = sb.channel(`notif-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `profil_id=eq.${uid}` }, (pl: any) => {
        recompterNotifications();
        // UPDATE : un fil regroupé (« (3) ») remonte ; le panneau ouvert se recharge aussi
        if (pl?.eventType === 'INSERT' || pl?.eventType === 'UPDATE') window.dispatchEvent(new Event(EVT_NOTIF));
        // famille_proches : un lien confirmé, une fiche reliée, un désaccord… les écrans de la famille se mettent à jour seuls
        if (pl?.eventType === 'INSERT' && /^(famille|fiche)\./.test(String(pl?.new?.type ?? ''))) window.dispatchEvent(new Event('dk-famille-change'));
      })
      .subscribe();
  };
  const debrancher = () => { if (canal) { sb.removeChannel(canal); canal = null; } };
  recompterNotifications();
  sb.auth.getUser().then(({ data }) => {
    uid = data.user?.id ?? null;
    if (fini || !uid) return;
    brancher();
    poserFuseau(sb); // heures calmes dans le fuseau du téléphone (une fois par session)
  });
  const visibilite = () => {
    if (document.visibilityState === 'visible') { recompterNotifications(); brancher(); window.dispatchEvent(new Event(EVT_NOTIF)); window.dispatchEvent(new Event('dk-famille-change')); }
    else debrancher();
  };
  document.addEventListener('visibilitychange', visibilite);
  const t = setInterval(() => { if (document.visibilityState === 'visible') recompterNotifications(); }, 120000);
  return () => { fini = true; debrancher(); document.removeEventListener('visibilitychange', visibilite); clearInterval(t); };
}
function sAbonner(f: () => void) {
  ecouteurs.add(f);
  if (abonnes++ === 0) arret = demarrer();
  return () => { ecouteurs.delete(f); if (--abonnes === 0) { arret?.(); arret = null; } };
}
/** Nombre de notifications non lues, tenu à jour en temps réel. */
export function useNonLues() {
  return useSyncExternalStore(sAbonner, () => nonLues, () => 0);
}

/* ---------------------------------------------------------------- Ouvrir une adresse de notification */
/**
 * Ouvre l'adresse d'une notification ou d'une ligne « À traiter ».
 * Même page (/espace#demandes, /admin#pole/…) : on change seulement l'ancre, la page suit déjà les changements d'ancre.
 * Autre page du site : navigation normale. Lien externe : nouvel onglet.
 */
export function ouvrirLien(url?: string | null) {
  if (!url || typeof window === 'undefined') return;
  let u: URL;
  try { u = new URL(url, location.origin); } catch { return; }
  if (u.origin !== location.origin) {
    if (/(^|\.)diemekunda\.com$/i.test(u.hostname)) u = new URL(u.pathname + u.search + u.hash, location.origin);
    else { window.open(u.href, '_blank', 'noopener'); return; }
  }
  if (u.pathname === location.pathname && u.search === location.search) {
    if (u.hash && u.hash !== location.hash) location.hash = u.hash;
    else if (u.hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
    window.scrollTo({ top: 0 });
    return;
  }
  location.assign(u.pathname + u.search + u.hash);
}

/* ---------------------------------------------------------------- Dates lisibles */
const jour = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const heure = (d: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit' }).format(d).replace(':', ' h ');
export function quand(iso: string) {
  const d = new Date(iso); const ms = Date.now() - +d;
  if (ms < 60e3) return 'à l’instant';
  if (ms < 3600e3) return `il y a ${Math.floor(ms / 60e3)} min`;
  const auj = new Date();
  if (jour(d) === jour(auj)) return `aujourd’hui à ${heure(d)}`;
  if (jour(d) === jour(new Date(+auj - 864e5))) return `hier à ${heure(d)}`;
  return `le ${new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(d)} à ${heure(d)}`;
}

/* ---------------------------------------------------------------- Panneau */
function Panneau({ fermer }: { fermer: () => void }) {
  const sb = createClient();
  const ref = useRef<HTMLDivElement>(null);
  const [liste, setListe] = useState<Notif[] | null>(null);
  const [err, setErr] = useState('');
  const fermerRef = useRef(fermer); fermerRef.current = fermer;

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_notifications', { p_limite: 50 });
    if (error) { setErr('Vos notifications ne se chargent pas. Vérifiez la connexion, puis réessayez.'); return; }
    setErr(''); setListe((data ?? []) as Notif[]);
  }, [sb]);
  useEffect(() => {
    charger();
    const f = () => charger();
    window.addEventListener(EVT_NOTIF, f);
    return () => window.removeEventListener(EVT_NOTIF, f);
  }, [charger]);

  // Feuille accessible : focus sur « Fermer », Échap ferme, la page derrière ne défile plus, le focus revient au bouton
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('.es-fermer')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermerRef.current(); };
    addEventListener('keydown', esc);
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = ov; avant?.focus?.({ preventScroll: true }); };
  }, []);

  const marquer = async (ids: number[] | null) => {
    const maintenant = new Date().toISOString();
    setListe((l) => l?.map((n) => (!n.lue_le && (ids === null || ids.includes(n.id)) ? { ...n, lue_le: maintenant } : n)) ?? l);
    const { error } = await sb.rpc('marquer_notifications_lues', { p_ids: ids });
    if (error) setErr('Le changement n’a pas été enregistré. Réessayez dans un instant.');
    recompterNotifications();
  };
  const ouvrir = async (n: Notif) => {
    if (!n.lue_le) await marquer([n.id]);
    fermer();
    ouvrirLien(n.url || '/espace');
  };
  const aLire = (liste ?? []).some((n) => !n.lue_le);

  return createPortal(
    <>
      <div className="es-voile" onClick={fermer} />
      <div className="es-feuille nt-panneau" role="dialog" aria-modal="true" aria-labelledby="nt-titre" ref={ref}>
        <div className="poignee" />
        <div className="es-feuille-tete"><h2 id="nt-titre">Mes notifications</h2><button type="button" className="es-fermer" onClick={fermer} aria-label="Fermer">×</button></div>
        <div className="nt-actions">
          {aLire && <button type="button" className="lien nt-tout" onClick={() => marquer(null)}>Tout marquer comme lu</button>}
          <a className="lien nt-reglages" href={LIEN_REGLAGES_NOTIF} onClick={(e) => { e.preventDefault(); fermer(); ouvrirLien(LIEN_REGLAGES_NOTIF); }}>Réglages</a>
        </div>
        {err && <p className="erreur" role="alert">{err}</p>}
        {liste === null ? (!err && <p className="muted" role="status">Chargement…</p>) : !liste.length ? (
          <p className="muted nt-vide">Rien pour le moment. Quand la maison vous répond, qu’une demande avance ou qu’une activité vous concerne, vous le voyez ici. Rien ne sonne la nuit (21 h – 8 h), sauf un deuil ou une urgence.</p>
        ) : (
          <ul>
            {liste.map((n) => {
              const urgente = n.urgente ?? n.priorite === 2;
              const resume = n.categorie === 'resume' || n.type?.startsWith('resume.');
              const cat = n.categorie && !resume ? CATEGORIES_NOTIF[n.categorie] : null;
              return (
                <li key={n.id}>
                  <button type="button" className={`nt-item${n.lue_le ? '' : ' nonlue'}${urgente ? ' urgente' : ''}${resume ? ' resume' : ''}`} onClick={() => ouvrir(n)}>
                    {resume ? <span className="nt-resume" aria-hidden="true">☰</span> : <span className="nt-point" aria-hidden="true" />}
                    <span className="nt-txt">
                      {urgente && !n.lue_le && <em className="nt-urgent">Urgent</em>}
                      <b>{n.titre}</b>
                      {n.corps && <span>{n.corps}</span>}
                      <small>{quand(n.creee_le)}{cat ? ` · ${cat}` : ''}{resume ? ' · résumé' : ''}{n.lue_le ? '' : ' · non lue'}</small>
                    </span>
                    <i aria-hidden="true">›</i>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>,
    document.body,
  );
}

/* ---------------------------------------------------------------- Cloche */
const Cloche = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
);

/**
 * Cloche avec pastille. `variante` : « espace » (en-tête marine, bouton rond), « admin » (barre latérale du back-office),
 * « admin-tel » (téléphone, en haut des pages du back-office).
 */
export default function Notifications({ variante = 'espace' }: { variante?: 'espace' | 'admin' | 'admin-tel' }) {
  const n = useNonLues();
  const [ouvert, setOuvert] = useState(false);
  const libelle = n ? `Mes notifications : ${n} non lue${n > 1 ? 's' : ''}` : 'Mes notifications';
  return (
    <>
      <button type="button" className={`nt-cloche nt-${variante}`} onClick={() => setOuvert(true)} aria-haspopup="dialog" aria-label={libelle} title={libelle}>
        <Cloche />
        {variante !== 'espace' && <span>Notifications</span>}
        {n > 0 && <span className="nt-pastille" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
      </button>
      {ouvert && <Panneau fermer={() => setOuvert(false)} />}
    </>
  );
}
