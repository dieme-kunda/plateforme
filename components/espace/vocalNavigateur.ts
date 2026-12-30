'use client';
/**
 * Vocaux lisibles partout (30/12/2026), partie navigateur : conversion en MP3 avant l'envoi, source de lecture sûre.
 * Les calculs purs (formats, reconnaissance, WAV, MP3) sont dans lib/vocal.ts, testés.
 */
import {
  MP3, WAV_LECTURE_HZ, controleEnregistrement, TYPE_CONTENEUR, dureeMs, en16bits, estWebKit, lectureNative, mono, reconnaitre, reechantillonner, wav,
  type Conteneur,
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

/* ---------------------------------------------------------------- Conversion en MP3 (fil à part, /vocal/mp3.js) */
let mp3Refuse = false;   // la base n'accepte pas encore « .mp3 » (SQL 20261230_vocaux_mp3 pas passé) : on n'insiste plus
export const marquerMp3Refuse = () => { mp3Refuse = true; };
export type Conversion = { blob: Blob | null; ms: number; controle: 'ok' | 'muet' | 'tronque' };
/** Décode l'enregistrement (contrôle : muet ? incomplet ?), puis le convertit en MP3 (blob null si la conversion n'a pas lieu). */
export async function versMp3(blob: Blob, msChrono: number, delaiMs = 20_000): Promise<Conversion> {
  const { pcm, frequence } = await decoder(await blob.arrayBuffer());
  const controle = controleEnregistrement(pcm, frequence, msChrono);
  const ms = dureeMs(pcm.length, frequence);
  if (mp3Refuse || typeof Worker === 'undefined' || !pcm.length) return { blob: null, ms, controle };
  const voix = en16bits(reechantillonner(pcm, frequence, MP3.frequence));
  const w = new Worker('/vocal/mp3.js');
  try {
    const mp3: ArrayBuffer = await new Promise((ok, ko) => {
      const t = window.setTimeout(() => ko(new Error('conversion trop longue')), delaiMs);
      w.onmessage = (e) => { clearTimeout(t); e.data?.ok ? ok(e.data.mp3) : ko(new Error(e.data?.erreur || 'conversion')); };
      w.onerror = (e) => { clearTimeout(t); ko(new Error(e.message || 'conversion')); };
      w.postMessage({ pcm: voix, frequence: MP3.frequence, kbps: MP3.kbps }, [voix.buffer]);
    });
    return { blob: mp3.byteLength ? new Blob([mp3], { type: 'audio/mpeg' }) : null, ms, controle };
  } catch { return { blob: null, ms, controle }; } finally { w.terminate(); }
}

/* ---------------------------------------------------------------- Source de lecture
   Le fichier est téléchargé une fois (le lien signé de 5 minutes ne coupe plus une écoute reprise plus tard), son vrai
   format est lu dans ses premiers octets, et s'il n'est pas lisible ici (WebM sur iPhone), il est décodé et rejoué en WAV. */
export type SourceVocal = { url: string; type: string; conteneur: Conteneur; converti: boolean; ext: string };
const sources = new Map<string, Promise<SourceVocal>>();
const ordre: string[] = [];
const EXT: Record<Conteneur, string> = { webm: 'webm', ogg: 'ogg', mp4: 'm4a', mp3: 'mp3', aac: 'aac', wav: 'wav', inconnu: 'webm' };
export class ErreurVocal extends Error { constructor(public raison: 'reseau' | 'absent' | 'format') { super(raison); } }

async function versWav(buf: ArrayBuffer): Promise<string> {
  let d: { pcm: Float32Array; frequence: number };
  try { d = await decoder(buf); } catch { throw new ErreurVocal('format'); }
  const pcm = en16bits(reechantillonner(d.pcm, d.frequence, WAV_LECTURE_HZ));
  return URL.createObjectURL(new Blob([wav(pcm, WAV_LECTURE_HZ) as BlobPart], { type: 'audio/wav' }));
}

export function sourceVocal(cle: string, lien: () => Promise<string | null>, forcerWav = false): Promise<SourceVocal> {
  const k = `${cle}${forcerWav ? '#wav' : ''}`;
  const deja = sources.get(k); if (deja) return deja;
  const p = (async (): Promise<SourceVocal> => {
    const u = await lien();
    if (!u) throw new ErreurVocal('absent');
    let buf: ArrayBuffer;
    try {
      const r = await fetch(u);
      if (r.status === 400 || r.status === 404) throw new ErreurVocal('absent');
      if (!r.ok) throw new ErreurVocal('reseau');
      buf = await r.arrayBuffer();
    } catch (e) { throw e instanceof ErreurVocal ? e : new ErreurVocal('reseau'); }
    const c = reconnaitre(new Uint8Array(buf, 0, Math.min(buf.byteLength, 16)));
    const a = document.createElement('audio');
    if (!forcerWav && lectureNative(c, (t) => a.canPlayType(t), webkitIci())) {
      const type = TYPE_CONTENEUR[c];
      return { url: URL.createObjectURL(new Blob([buf], { type })), type, conteneur: c, converti: false, ext: EXT[c] };
    }
    return { url: await versWav(buf), type: 'audio/wav', conteneur: c, converti: true, ext: EXT[c] };
  })();
  sources.set(k, p);
  p.catch(() => { if (sources.get(k) === p) sources.delete(k); });   // un échec se retente au prochain appui
  ordre.push(k);
  while (ordre.length > 16) {                                         // 16 vocaux gardés en mémoire au plus
    const vieux = ordre.shift()!; const s = sources.get(vieux); sources.delete(vieux);
    s?.then((x) => URL.revokeObjectURL(x.url), () => {});
  }
  return p;
}

/** « Réessayer » : la prochaine demande retélécharge le fichier (et redemande un lien). */
export function oublierSource(cle: string) {
  for (const k of [cle, `${cle}#wav`]) { const s = sources.get(k); sources.delete(k); s?.then((x) => URL.revokeObjectURL(x.url), () => {}); }
}

/** Une seconde de silence (WAV) : jouée dans le geste de l'utilisateur pour « débloquer » le lecteur sur iPhone. */
let silence: string | null = null;
export function urlSilence(): string {
  if (!silence) silence = URL.createObjectURL(new Blob([wav(new Int16Array(800), 8000) as BlobPart], { type: 'audio/wav' }));
  return silence;
}
