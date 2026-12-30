'use client';
/**
 * Messagerie, lot L14 : outils communs (liens signés, accusés, présence, « écrit… », réglages).
 * Base : v9_L14_vocaux_lu.sql (accuses_canal, je_suis_la, presence_contacts, mes_reglages_messagerie, regler_messagerie ;
 * rangements privés « vocaux » et « pieces_messages » ; canaux privés du temps réel « en-ligne:<profil> » et « ecrit:<canal> »).
 * Si une fonction manque (SQL pas encore appliqué), chaque outil se tait : la messagerie d'avant continue.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { heureCourte } from '@/lib/donnees';

export const absente = (e: any) => /does not exist|PGRST202|Could not find the function/i.test(String(e?.message ?? ''));

/* ---------------------------------------------------------------- Liens signés (courts : 5 minutes, gardés 4) */
const liens = new Map<string, { url: string; fin: number }>();
export async function lienSigne(bucket: string, chemin: string, telecharger?: string): Promise<string | null> {
  const cle = `${bucket}/${chemin}${telecharger ? `#${telecharger}` : ''}`;
  const c = liens.get(cle);
  if (c && c.fin > Date.now()) return c.url;
  const sb = createClient();
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(chemin, 300, telecharger ? { download: telecharger } : undefined);
  if (error || !data?.signedUrl) return null;
  liens.set(cle, { url: data.signedUrl, fin: Date.now() + 240_000 });
  return data.signedUrl;
}
export const bucketDe = (genre?: string | null) => (genre === 'vocal' ? 'vocaux' : 'pieces_messages');

export const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

export const duree = (ms?: number | null) => { const s = Math.max(0, Math.round((ms ?? 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const dureeLue = (ms?: number | null) => { const s = Math.max(0, Math.round((ms ?? 0) / 1000)); const m = Math.floor(s / 60), r = s % 60;
  return m ? `${m} minute${m > 1 ? 's' : ''}${r ? ` ${r} seconde${r > 1 ? 's' : ''}` : ''}` : `${r} seconde${r > 1 ? 's' : ''}`; };
export const taille = (o?: number | null) => (!o ? '' : o < 1024 * 1024 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);

/* ---------------------------------------------------------------- État de la messagerie en UN appel (vague 6, lenteur)
   À l'ouverture de l'espace, la pastille Messages, la cloche et les réglages demandaient chacun la base (3 appels) :
   etat_messagerie() les rend ensemble. Les appels lancés pendant qu'un autre est en route partagent sa réponse. */
export type EtatMessagerie = { messages_non_lus: number; notifications_non_lues: number; reglages: ReglagesMsg | null };
let etatEnVol: Promise<EtatMessagerie | null> | null = null;
let etatAbsent = false;
export function etatMessagerie(): Promise<EtatMessagerie | null> {
  if (etatAbsent) return Promise.resolve(null);
  if (etatEnVol) return etatEnVol;          // un appel déjà parti : on partage sa réponse (jamais une réponse ancienne)
  etatEnVol = Promise.resolve(createClient().rpc('etat_messagerie')).finally(() => { etatEnVol = null; }).then(({ data, error }) => {
    if (error) { if (absente(error)) etatAbsent = true; return null; }
    const e = data as EtatMessagerie | null;
    if (e?.reglages) cacheReglages = e.reglages;
    if (e) dispatchEvent(new CustomEvent('dk:etat-messagerie', { detail: e }));
    return e;
  }, () => null);
  return etatEnVol;
}

/* ---------------------------------------------------------------- Réglages « Montrer quand j'ai lu », « … en ligne » */
export type ReglagesMsg = { montrer_lu: boolean; montrer_en_ligne: boolean };
let cacheReglages: ReglagesMsg | null = null;
export function useReglagesMessagerie() {
  const sb = useMemo(() => createClient(), []);
  const [r, setR] = useState<ReglagesMsg | null>(cacheReglages);
  const [dispo, setDispo] = useState(true);
  useEffect(() => {
    let vivant = true;
    const lire = () => sb.rpc('mes_reglages_messagerie').then(({ data, error }) => {
      if (!vivant) return;
      if (error) { if (absente(error)) setDispo(false); return; }
      if (data) { cacheReglages = data as ReglagesMsg; setR(cacheReglages); }
    });
    // Vague 6 : la première lecture passe par etat_messagerie (appel partagé) ; repli sur l'ancienne fonction
    if (!cacheReglages) etatMessagerie().then((e) => { if (!vivant) return; if (e?.reglages) setR(e.reglages); else if (!e) lire(); });
    addEventListener('dk:reglages-messagerie', lire);
    return () => { vivant = false; removeEventListener('dk:reglages-messagerie', lire); };
  }, [sb]);
  const regler = useCallback(async (x: Partial<ReglagesMsg>) => {
    const { data, error } = await sb.rpc('regler_messagerie', { p_montrer_lu: x.montrer_lu ?? null, p_montrer_en_ligne: x.montrer_en_ligne ?? null });
    if (error) return error;
    cacheReglages = data as ReglagesMsg; setR(cacheReglages);
    dispatchEvent(new Event('dk:reglages-messagerie'));
    return null;
  }, [sb]);
  return { reglages: r, dispo, regler };
}

/* ---------------------------------------------------------------- Ma présence (coquille de l'espace)
   « En ligne » : présence sur mon canal privé « en-ligne:<moi> », seulement si je la montre et que l'appli est visible.
   « Vu à » et « reçu » : je_suis_la() à l'ouverture, au retour dans l'appli et toutes les minutes. */
export function usePresenceMoi(uid?: string | null) {
  const sb = useMemo(() => createClient(), []);
  const { reglages } = useReglagesMessagerie();
  const montrer = reglages?.montrer_en_ligne ?? true;
  useEffect(() => {
    if (!uid) return;
    let absenteFn = false;
    const passer = async () => {
      if (absenteFn || document.visibilityState !== 'visible') return;
      const { error } = await sb.rpc('je_suis_la');
      if (error && absente(error)) absenteFn = true;
    };
    // Vague 6 : le premier passage attend 4 s (l'ouverture de l'espace lance déjà beaucoup d'appels)
    const t0 = window.setTimeout(passer, 4000);
    // Toutes les minutes (et non 4) : un destinataire qui a l'appli ouverte ailleurs que dans le fil doit faire passer
    // les messages à « reçu » (une coche) vite, sinon l'expéditeur voit « En ligne » sans aucune coche pendant des minutes.
    // « Vu à » reste écrit au plus toutes les 2 minutes par la base.
    const t = window.setInterval(passer, 60_000);
    const vis = () => { if (document.visibilityState === 'visible') passer(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearTimeout(t0); clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [sb, uid]);
  useEffect(() => {
    if (!uid || !montrer) return;
    const ch = sb.channel(`en-ligne:${uid}`, { config: { private: true, presence: { key: uid } } });
    let pret = false;
    const suivre = () => { if (!pret) return; if (document.visibilityState === 'visible') ch.track({ en_ligne: true }).catch(() => {}); else ch.untrack().catch(() => {}); };
    ch.subscribe((etat: string) => { if (etat === 'SUBSCRIBED') { pret = true; suivre(); } });
    document.addEventListener('visibilitychange', suivre);
    return () => { document.removeEventListener('visibilitychange', suivre); sb.removeChannel(ch); };
  }, [sb, uid, montrer]);
}

/* ---------------------------------------------------------------- La présence des autres (liste et en-tête des conversations)
   Seulement mes contacts privés que la base me laisse voir (presence_contacts) ; 25 au plus en direct. */
export type Presence = { enLigne: boolean; vu: string | null };
export function usePresences(ids: string[]) {
  const sb = useMemo(() => createClient(), []);
  const [vus, setVus] = useState<Record<string, string | null> | null>(null);
  const [enLigne, setEnLigne] = useState<Record<string, boolean>>({});
  const cle = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    if (!cle) return;
    let vivant = true;
    const lire = () => sb.rpc('presence_contacts').then(({ data, error }) => {
      if (!vivant || error || !Array.isArray(data)) return;
      const m: Record<string, string | null> = {};
      (data as { profil_id: string; vu_le: string | null }[]).forEach((x) => { m[x.profil_id] = x.vu_le; });
      setVus(m);
    });
    lire();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') lire(); }, 120_000);
    addEventListener('dk:reglages-messagerie', lire);
    return () => { vivant = false; clearInterval(t); removeEventListener('dk:reglages-messagerie', lire); };
  }, [sb, cle]);
  const permis = vus ? cle.split(',').filter((id) => id && id in vus).slice(0, 25).join(',') : '';
  useEffect(() => {
    if (!permis) { setEnLigne({}); return; }
    const chs = permis.split(',').map((id) => {
      const ch = sb.channel(`en-ligne:${id}`, { config: { private: true } });
      ch.on('presence', { event: 'sync' }, () => setEnLigne((m) => ({ ...m, [id]: Object.keys(ch.presenceState()).length > 0 }))).subscribe();
      return ch;
    });
    return () => { chs.forEach((c) => sb.removeChannel(c)); };
  }, [sb, permis]);
  return useCallback((id?: string | null): Presence | null => {
    if (!id || !vus || !(id in vus)) return null;
    return { enLigne: !!enLigne[id], vu: vus[id] };
  }, [vus, enLigne]);
}

/** « En ligne », « Vu aujourd'hui à 14 h 05 », « Vu hier à 21 h 10 », « Vu le 3 janvier » ; rien au-delà de 30 jours. */
export function presenceLisible(p: Presence | null, court = false): string {
  if (!p) return '';
  if (p.enLigne) return 'En ligne';
  if (!p.vu) return '';
  const jour = (x: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(x);
  const ecart = Math.round((+new Date(jour(new Date())) - +new Date(jour(new Date(p.vu)))) / 864e5);
  if (ecart > 30) return '';
  const h = heureCourte(p.vu);
  if (ecart <= 0) return court ? `Vu à ${h}` : `Vu aujourd’hui à ${h}`;
  if (ecart === 1) return court ? 'Vu hier' : `Vu hier à ${h}`;
  return `Vu le ${new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: court ? 'short' : 'long' }).format(new Date(p.vu))}`;
}

/* ---------------------------------------------------------------- Accusés (coches) d'un salon
   Aucune coche : parti, pas encore arrivé · une coche : reçu · deux coches rizière : lu. Groupe : quand TOUS. */
export type Accuse = { profil_id: string; nom: string; recu_jusquau: string | null; lu_jusquau: string | null; lu_masque: boolean;
  /** Mineur protégé (v9_integ2_correctifs.sql) : destinataire mineur, moi adulte hors de sa famille. La base ne renvoie ni
   *  « reçu » ni « lu » ni heure : l'écran montre « Envoyé ». Absent (base d'avant) : comme faux. */
  protege?: boolean };
/** envoye : parti, et la maison ne dit pas plus (mineur protégé : ni reçu, ni lu, ni heure). */
export type EtatCoche = 'envoi' | 'parti' | 'recu' | 'lu' | 'envoye' | 'aucun';
export function useAccuses(canal: string, actif: boolean) {
  const sb = useMemo(() => createClient(), []);
  const [liste, setListe] = useState<Accuse[] | null>(null);
  const relire = useCallback(async () => {
    const { data, error } = await sb.rpc('accuses_canal', { p_canal: canal });
    if (error || !Array.isArray(data)) { setListe([]); return; }
    setListe(data as Accuse[]);
  }, [sb, canal]);
  useEffect(() => {
    if (!actif) return;
    relire();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') relire(); }, 20_000);
    const vis = () => { if (document.visibilityState === 'visible') relire(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [actif, relire]);
  const etat = useCallback((creeLe: string): EtatCoche => {
    if (!liste || !liste.length) return 'aucun';
    // Les mineurs protégés ne comptent pas : rien n'est dit d'eux. S'il n'y a qu'eux, « Envoyé ».
    const vus = liste.filter((a) => !a.protege);
    if (!vus.length) return 'envoye';
    const t = +new Date(creeLe);
    const lu = vus.every((a) => a.lu_jusquau && +new Date(a.lu_jusquau) >= t);
    if (lu) return 'lu';
    const recu = vus.every((a) => a.recu_jusquau && +new Date(a.recu_jusquau) >= t);
    return recu ? 'recu' : 'parti';
  }, [liste]);
  const detail = useCallback((creeLe: string) => {
    const t = +new Date(creeLe);
    const tous = liste ?? [];
    const l = tous.filter((a) => !a.protege);
    return {
      protege: tous.filter((a) => a.protege),
      lu: l.filter((a) => a.lu_jusquau && +new Date(a.lu_jusquau) >= t),
      recu: l.filter((a) => !(a.lu_jusquau && +new Date(a.lu_jusquau) >= t) && a.recu_jusquau && +new Date(a.recu_jusquau) >= t),
      attente: l.filter((a) => !(a.recu_jusquau && +new Date(a.recu_jusquau) >= t)),
      masque: l.some((a) => a.lu_masque),
    };
  }, [liste]);
  return { liste, etat, detail, relire };
}

/* ---------------------------------------------------------------- « écrit… » (Realtime broadcast, rien en base) */
export function useEcrit(canal: string, moi: { id: string; prenom?: string | null }, actif: boolean) {
  const sb = useMemo(() => createClient(), []);
  const [qui, setQui] = useState<Record<string, { nom: string; fin: number }>>({});
  const ch = useRef<any>(null);
  const dernier = useRef(0);
  useEffect(() => {
    if (!actif) return;
    const c = sb.channel(`ecrit:${canal}`, { config: { private: true, broadcast: { self: false } } });
    c.on('broadcast', { event: 'ecrit' }, (m: any) => {
      const p = m?.payload ?? {};
      if (!p.qui || p.qui === moi.id) return;
      setQui((q) => ({ ...q, [p.qui]: { nom: String(p.nom || 'Quelqu’un').slice(0, 40), fin: Date.now() + 6000 } }));
    }).subscribe((etat: string) => { ch.current = etat === 'SUBSCRIBED' ? c : null; });
    const t = window.setInterval(() => setQui((q) => { const n = Date.now(); const r = Object.fromEntries(Object.entries(q).filter(([, v]) => v.fin > n)); return Object.keys(r).length === Object.keys(q).length ? q : r; }), 1500);
    return () => { clearInterval(t); ch.current = null; sb.removeChannel(c); };
  }, [sb, canal, moi.id, actif]);
  const signaler = useCallback(() => {
    const n = Date.now();
    if (!ch.current || n - dernier.current < 2500) return;
    dernier.current = n;
    ch.current.send({ type: 'broadcast', event: 'ecrit', payload: { qui: moi.id, nom: (moi.prenom || '').split(' ')[0] } }).catch(() => {});
  }, [moi.id, moi.prenom]);
  const noms = Object.values(qui).map((v) => v.nom);
  return { noms, signaler };
}
