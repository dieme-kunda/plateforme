'use client';
/**
 * Vocaux lisibles partout (30/12/2026), partie navigateur : conversion en MP3 avant l'envoi ; liens, téléchargement et
 * conversion en WAV pour la lecture.
 * Les calculs purs (formats, reconnaissance, WAV, MP3) sont dans lib/vocal.ts, testés.
 */
import { createClient } from '@/lib/supabase/client';
import {
  MP3, WAV_LECTURE_HZ, controleEnregistrement, TYPE_CONTENEUR, dureeMs, en16bits, estWebKit, lectureNative, mono, planLecture,
  raisonLien, raisonTelechargement, reconnaitre, reechantillonner, wav, type Conteneur,
} from '@/lib/vocal';

export const webkitIci = () => typeof navigator !== 'undefined'
  && estWebKit(navigator.userAgent, (navigator as any).platform || '', navigator.maxTouchPoints || 0);

/* ---------------------------------------------------------------- Décodage (WebAudio hors ligne : rien ne sort au haut-parleur) */
export async function decoder(buf: ArrayBuffer): Promise<{ pcm: Float32Array; frequence: number }> {
  const AC: any = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (!AC) throw new Error('décodage indisponible');
  const ctx = new AC(1, 1, 44100);
  const ab: AudioBuffer = await new Promise((ok, ko) => {
    try {
      const p = ctx.decodeAudioData(buf, ok, ko);          // Safari ancien : seulement les rappels
      if (p && typeof p.then === 'function') p.then(ok, ko);
    } catch (e) { ko(e); }
  });
  const canaux: Float32Array[] = [];
  for (let i = 0; i < ab.numberOfChannels; i++) canaux.push(ab.getChannelData(i));
  return { pcm: mono(canaux), frequence: ab.sampleRate };
}

/* ---------------------------------------------------------------- Conversion en MP3 (fil à part, /vocal/mp3-1.js) */
let mp3Refuse = false;   // la base n'accepte pas encore « .mp3 » (SQL 20261230_vocaux_mp3 pas passé) : on n'insiste plus
export const marquerMp3Refuse = () => { mp3Refuse = true; };
export type Conversion = { blob: Blob | null; ms: number; controle: 'ok' | 'muet' | 'tronque' };
let enCours: { w: Worker; ko: (e: Error) => void } | null = null;
/** Arrête la conversion en cours (enregistrement supprimé pendant la préparation). */
export function arreterConversion() { const c = enCours; enCours = null; if (c) { c.w.terminate(); c.ko(new Error('annulée')); } }
/** Décode l'enregistrement (contrôle : muet ? incomplet ?), puis le convertit en MP3 (blob null si la conversion n'a pas lieu). */
export async function versMp3(blob: Blob, msChrono: number, delaiMs = 20_000): Promise<Conversion> {
  const { pcm, frequence } = await decoder(await blob.arrayBuffer());
  const controle = controleEnregistrement(pcm, frequence, msChrono);
  const ms = dureeMs(pcm.length, frequence);
  if (mp3Refuse || typeof Worker === 'undefined' || !pcm.length) return { blob: null, ms, controle };
  const voix = en16bits(reechantillonner(pcm, frequence, MP3.frequence));
  arreterConversion();
  const w = new Worker('/vocal/mp3-1.js');
  try {
    const mp3: ArrayBuffer = await new Promise((ok, ko) => {
      const t = window.setTimeout(() => ko(new Error('conversion trop longue')), delaiMs);
      enCours = { w, ko: (e) => { clearTimeout(t); ko(e); } };
      w.onmessage = (e) => { clearTimeout(t); e.data?.ok ? ok(e.data.mp3) : ko(new Error(e.data?.erreur || 'conversion')); };
      w.onerror = (e) => { clearTimeout(t); ko(new Error(e.message || 'conversion')); };
      w.postMessage({ pcm: voix, frequence: MP3.frequence, kbps: MP3.kbps }, [voix.buffer]);
    });
    return { blob: mp3.byteLength ? new Blob([mp3], { type: 'audio/mpeg' }) : null, ms, controle };
  } catch { return { blob: null, ms, controle }; } finally { if (enCours?.w === w) enCours = null; w.terminate(); }
}

/* ---------------------------------------------------------------- Lecture
   1) Liens signés seulement, préparés quand la bulle s'affiche (requête légère, aucun fichier téléchargé d'avance) et
      renouvelés avant qu'ils expirent : au toucher, la lecture part DANS le geste, en continu depuis le lien (le son
      arrive dès les premiers octets, même sur réseau lent).
   2) Téléchargement complet seulement quand il le faut : WebM/Ogg sur iPhone (converti en WAV), ou échec de la lecture
      directe (lien expiré, format mal annoncé). Les octets sont gardés : jamais deux téléchargements du même vocal.
   3) Les adresses « blob: » appartiennent à la bulle qui les crée et sont libérées par elle (rien de partagé à révoquer). */
export class ErreurVocal extends Error { constructor(public raison: 'reseau' | 'absent' | 'format') { super(raison); } }
const DUREE_LIEN = 600;                     // secondes
type Lien = { url: string; fin: number };
const liens = new Map<string, Lien>();
const enVol = new Map<string, Promise<string>>();
/** Lien encore valable au moins 60 s, sans attendre (utilisable dans le geste). */
export function lienPret(chemin: string): string | null {
  const l = liens.get(chemin); return l && l.fin - 60_000 > Date.now() ? l.url : null;
}
const garder = (chemin: string, url: string) => {
  liens.delete(chemin); liens.set(chemin, { url, fin: Date.now() + DUREE_LIEN * 1000 });
  if (liens.size > 300) liens.delete(liens.keys().next().value as string);
};
/* Liens demandés à l'affichage : regroupés (une requête pour les bulles qui apparaissent ensemble, au lieu d'une par bulle) */
type Attente = { chemin: string; ok: (u: string) => void; ko: (e: ErreurVocal) => void };
let lot: Attente[] = [];
let lotMinuterie: number | null = null;
async function envoyerLot() {
  const l = lot; lot = []; lotMinuterie = null;
  const chemins = [...new Set(l.map((x) => x.chemin))];
  let r: any;
  try { r = await createClient().storage.from('vocaux').createSignedUrls(chemins, DUREE_LIEN); }
  catch { l.forEach((x) => x.ko(new ErreurVocal('reseau'))); return; }
  // Refus de toute la requête (coupure, session) : jamais « absent » pour autant
  if (r.error || !Array.isArray(r.data)) { l.forEach((x) => x.ko(new ErreurVocal('reseau'))); return; }
  const par = new Map<string, any>((r.data as any[]).filter((d) => d?.path).map((d) => [d.path, d]));
  for (const x of l) {
    const d = par.get(x.chemin);
    if (d?.signedUrl && !d.error) { garder(x.chemin, d.signedUrl); x.ok(d.signedUrl); }
    else x.ko(new ErreurVocal(d?.error ? raisonLien({ message: String(d.error) }) : 'reseau'));
  }
}
/**
 * Lien signé d'un vocal (10 min). `forcer` : en redemander un (lien refusé). `groupe` : demande d'affichage, envoyée avec
 * celles des autres bulles visibles ; au toucher, la demande part seule et tout de suite.
 */
export function lienVocal(chemin: string, forcer = false, groupe = false): Promise<string> {
  if (!forcer) { const l = lienPret(chemin); if (l) return Promise.resolve(l); const v = enVol.get(chemin); if (v) return v; }
  const p = groupe
    ? new Promise<string>((ok, ko) => { lot.push({ chemin, ok, ko }); if (lotMinuterie === null) lotMinuterie = window.setTimeout(envoyerLot, 60); })
    : (async () => {
      let r: any;
      try { r = await createClient().storage.from('vocaux').createSignedUrl(chemin, DUREE_LIEN); }
      catch { throw new ErreurVocal('reseau'); }
      if (r.error || !r.data?.signedUrl) throw new ErreurVocal(r.error ? raisonLien(r.error) : 'reseau');
      garder(chemin, r.data.signedUrl);
      return r.data.signedUrl as string;
    })();
  enVol.set(chemin, p);
  p.then(() => { if (enVol.get(chemin) === p) enVol.delete(chemin); }, () => { if (enVol.get(chemin) === p) enVol.delete(chemin); });
  return p;
}

export const lectureDirecte = (chemin: string) =>
  planLecture(chemin, (t) => document.createElement('audio').canPlayType(t), webkitIci()) === 'direct';

/* Octets d'un vocal (8 au plus en mémoire, sans adresse « blob: » : rien à révoquer) */
const octets = new Map<string, Promise<ArrayBuffer>>();
export function octetsVocal(chemin: string): Promise<ArrayBuffer> {
  const deja = octets.get(chemin); if (deja) return deja;
  const p = (async () => {
    for (let essai = 0; essai < 2; essai++) {
      const u = await lienVocal(chemin, essai > 0);
      let r: Response;
      try { r = await fetch(u); } catch { throw new ErreurVocal('reseau'); }
      const raison = raisonTelechargement(r.status);
      if (raison === 'ok') { try { return await r.arrayBuffer(); } catch { throw new ErreurVocal('reseau'); } }
      if (raison === 'absent') throw new ErreurVocal('absent');
      if (raison === 'reseau') throw new ErreurVocal('reseau');
      // 'expire' : un nouveau lien, une fois (s'il n'existe plus, lienVocal le dira)
    }
    throw new ErreurVocal('reseau');
  })();
  octets.set(chemin, p);
  p.catch(() => { if (octets.get(chemin) === p) octets.delete(chemin); });
  while (octets.size > 8) octets.delete(octets.keys().next().value as string);
  return p;
}
export const oublierOctets = (chemin: string) => { octets.delete(chemin); liens.delete(chemin); };

/** Le format réel des octets, et s'il se lit ici tel quel. */
export function analyser(buf: ArrayBuffer): { conteneur: Conteneur; type: string; natif: boolean } {
  const c = reconnaitre(new Uint8Array(buf, 0, Math.min(buf.byteLength, 16)));
  const a = document.createElement('audio');
  return { conteneur: c, type: TYPE_CONTENEUR[c], natif: lectureNative(c, (t) => a.canPlayType(t), webkitIci()) };
}
/** Décode et rejoue en WAV (16 kHz mono) : lisible partout. L'appelant libère l'adresse rendue. */
export async function wavDe(buf: ArrayBuffer): Promise<string> {
  let d: { pcm: Float32Array; frequence: number };
  try { d = await decoder(buf.slice(0)); } catch { throw new ErreurVocal('format'); }   // copie : decodeAudioData détache
  const pcm = en16bits(reechantillonner(d.pcm, d.frequence, WAV_LECTURE_HZ));
  return URL.createObjectURL(new Blob([wav(pcm, WAV_LECTURE_HZ) as BlobPart], { type: 'audio/wav' }));
}

/** Un court silence (0,1 s, WAV), joué DANS le geste quand le lien n'est pas encore prêt : sur iPhone, un élément audio
 *  dont la lecture a été lancée par un geste peut ensuite jouer sans nouveau geste (le vocal, une fois le lien reçu). */
let silence: string | null = null;
export function urlSilence(): string {
  if (!silence) silence = URL.createObjectURL(new Blob([wav(new Int16Array(800), 8000) as BlobPart], { type: 'audio/wav' }));
  return silence;
}
