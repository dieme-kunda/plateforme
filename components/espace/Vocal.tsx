'use client';
/**
 * Messages vocaux (lot L14), « comme WhatsApp » :
 * - bouton micro à droite de la saisie : maintenir appuyé (relâcher = aperçu, glisser à gauche = annuler) ou toucher
 *   pour commencer puis toucher pour arrêter ; corbeille ; 3 minutes au plus ; réécoute avant d'envoyer ;
 * - MediaRecorder : webm/opus (Chrome, Android, Firefox, ordinateur), mp4/aac (iPhone et Mac Safari) ; si le navigateur
 *   ne sait pas enregistrer, le micro n'apparaît pas ; la permission n'est demandée qu'au premier appui ;
 * - bulle de lecture : lecture/pause, barre de progression (déplaçable au doigt ou au clavier), durée ;
 *   la lecture reprend où on s'était arrêté, un seul vocal joue à la fois.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { duree, dureeLue, lienSigne } from './messagerie';

export const VOCAL_MAX_MS = 180_000;
export const VOCAL_MAX_OCTETS = 5 * 1024 * 1024;

const ICI: Record<string, string> = {
  micro: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3"/>',
  lire: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="7" y="5.5" width="3.6" height="13" rx="1" fill="currentColor" stroke="none"/><rect x="13.4" y="5.5" width="3.6" height="13" rx="1" fill="currentColor" stroke="none"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>',
  corbeille: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 10.5v6M14 10.5v6"/>',
  envoyer: '<path d="M20.5 3.5 10.5 13.5"/><path d="M20.5 3.5 14 20.5l-3.5-7-7-3.5z"/>',
  retour: '<path d="M15 5l-7 7 7 7"/>',
};
export const Ic = ({ n, className }: { n: string; className?: string }) =>
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className ? `ic ${className}` : 'ic'} dangerouslySetInnerHTML={{ __html: ICI[n] ?? '' }} />;

/* ---------------------------------------------------------------- Format d'enregistrement de ce navigateur */
export type FormatAudio = { mime: string; type: string; ext: string };
export function formatEnregistrement(): FormatAudio | null {
  if (typeof window === 'undefined' || typeof (window as any).MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null;
  const MR = (window as any).MediaRecorder;
  const essais: [string, string, string][] = [
    ['audio/webm;codecs=opus', 'audio/webm', 'webm'], ['audio/webm', 'audio/webm', 'webm'],
    ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'm4a'], ['audio/mp4', 'audio/mp4', 'm4a'], ['audio/aac', 'audio/aac', 'aac'],
    ['audio/ogg;codecs=opus', 'audio/ogg', 'ogg'],
  ];
  for (const [mime, type, ext] of essais) { try { if (MR.isTypeSupported?.(mime)) return { mime, type, ext }; } catch { /* suivant */ } }
  return null;
}

/* ---------------------------------------------------------------- Enregistreur */
export type EtatEnreg = 'repos' | 'demande' | 'enreg' | 'apercu';
export type Enregistrement = { blob: Blob; ms: number; format: FormatAudio; url: string };
export function useEnregistreur() {
  const [etat, setEtat] = useState<EtatEnreg>('repos');
  const [ms, setMs] = useState(0);
  const [erreur, setErreur] = useState('');
  const [resultat, setResultat] = useState<Enregistrement | null>(null);
  const rec = useRef<any>(null);
  const flux = useRef<MediaStream | null>(null);
  const morceaux = useRef<Blob[]>([]);
  const debut = useRef(0);
  const minuterie = useRef<number | null>(null);
  const annule = useRef(false);
  const format = useMemo(() => formatEnregistrement(), []);

  const couper = () => {
    if (minuterie.current) { clearInterval(minuterie.current); minuterie.current = null; }
    flux.current?.getTracks().forEach((t) => t.stop()); flux.current = null;
  };
  const arreter = useCallback(() => {
    const r = rec.current;
    if (r && r.state !== 'inactive') { annule.current = false; try { r.requestData?.(); } catch { /* rien */ } r.stop(); }
  }, []);
  const demarrer = useCallback(async () => {
    if (!format || rec.current) return;
    setErreur(''); setEtat('demande'); annule.current = false;
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } as MediaTrackConstraints });
    } catch (e: any) {
      setEtat('repos');
      const n = String(e?.name || '');
      setErreur(n === 'NotAllowedError' || n === 'SecurityError'
        ? 'Le micro est refusé. Pour enregistrer un message vocal, autorisez le micro pour ce site dans les réglages du navigateur (sur iPhone : Réglages › Safari › Micro), puis touchez de nouveau le micro.'
        : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'Aucun micro trouvé sur cet appareil.'
          : 'Le micro n’a pas pu s’ouvrir. Fermez les autres applications qui l’utilisent, puis réessayez.');
      return;
    }
    if (annule.current) { s.getTracks().forEach((t) => t.stop()); setEtat('repos'); return; }
    flux.current = s; morceaux.current = [];
    const MR = (window as any).MediaRecorder;
    let r: any;
    try { r = new MR(s, { mimeType: format.mime, audioBitsPerSecond: 32000 }); } catch { r = new MR(s); }
    r.ondataavailable = (ev: BlobEvent) => { if (ev.data?.size) morceaux.current.push(ev.data); };
    r.onstop = () => {
      const duree = Date.now() - debut.current;
      couper(); rec.current = null;
      if (annule.current || !morceaux.current.length) { setEtat('repos'); setMs(0); return; }
      const blob = new Blob(morceaux.current, { type: format.type });
      setResultat({ blob, ms: Math.min(duree, VOCAL_MAX_MS), format, url: URL.createObjectURL(blob) });
      setEtat('apercu');
    };
    rec.current = r; debut.current = Date.now(); setMs(0);
    r.start(1000);
    setEtat('enreg');
    minuterie.current = window.setInterval(() => {
      const t = Date.now() - debut.current; setMs(t);
      if (t >= VOCAL_MAX_MS) arreter();
    }, 200);
  }, [format, arreter]);
  const annuler = useCallback(() => {
    annule.current = true;
    const r = rec.current;
    if (r && r.state !== 'inactive') r.stop(); else { couper(); setEtat('repos'); }
    setResultat((x) => { if (x) URL.revokeObjectURL(x.url); return null; });
    setMs(0);
    if (!r) setEtat('repos');
  }, []);
  const vider = useCallback(() => { setResultat(null); setEtat('repos'); setMs(0); }, []);
  useEffect(() => () => { annule.current = true; try { rec.current?.stop(); } catch { /* rien */ } couper(); }, []);
  return { possible: !!format, etat, ms, erreur, setErreur, resultat, demarrer, arreter, annuler, vider };
}

/* ---------------------------------------------------------------- Barre pendant l'enregistrement */
export function BarreEnregistrement({ ms, maintien, annuler }: { ms: number; maintien: boolean; annuler: () => void }) {
  const reste = VOCAL_MAX_MS - ms;
  return (
    <div className="voc-barre" role="group" aria-label="Enregistrement d’un message vocal">
      <button type="button" className="voc-corbeille" onClick={annuler} aria-label="Annuler l’enregistrement"><Ic n="corbeille" /></button>
      <span className="voc-point" aria-hidden="true" />
      <span className="voc-temps"><b>{duree(ms)}</b>{!maintien && <span className="voc-max"> / 3:00</span>}</span>
      <span className="sr" role="status">{ms < 1500 ? 'Enregistrement en cours' : reste < 15000 ? `Plus que ${Math.ceil(reste / 1000)} secondes` : ''}</span>
      <span className="voc-glisser" aria-hidden="true">{maintien ? <><Ic n="retour" />Glisser pour annuler</> : reste < 15000 ? `Plus que ${Math.ceil(reste / 1000)} s` : ''}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- Bulle de lecture (et aperçu avant envoi) */
const positions = new Map<string, number>();   // la lecture reprend où on s'est arrêté (le temps de la visite)
function barres(cle: string, n = 30) {
  let h = 2166136261; const out: number[] = [];
  for (let i = 0; i < n; i++) { h ^= cle.charCodeAt(i % Math.max(cle.length, 1)) + i; h = Math.imul(h, 16777619) >>> 0; out.push(28 + (h % 72)); }
  return out;
}
export function LecteurVocal({ id, chemin, urlLocale, ms, auteur, moi, compact }: {
  id: string; chemin?: string | null; urlLocale?: string | null; ms?: number | null; auteur?: string; moi?: boolean; compact?: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | null>(urlLocale ?? null);
  const [joue, setJoue] = useState(false);
  const [pos, setPos] = useState(positions.get(id) ?? 0);       // secondes
  const [dur, setDur] = useState((ms ?? 0) / 1000);
  const [err, setErr] = useState('');
  const [charge, setCharge] = useState(false);
  const voulu = useRef(false);
  const hauteurs = useMemo(() => barres(id), [id]);

  useEffect(() => {   // un seul vocal à la fois
    const autre = (e: Event) => { if ((e as CustomEvent).detail !== id) audio.current?.pause(); };
    addEventListener('dk:vocal-lecture', autre);
    return () => removeEventListener('dk:vocal-lecture', autre);
  }, [id]);
  useEffect(() => () => { const a = audio.current; if (a && !urlLocale) positions.set(id, a.currentTime); }, [id, urlLocale]);

  const basculer = async () => {
    const a = audio.current;
    if (joue && a) { a.pause(); return; }
    setErr('');
    if (!url) {
      if (!chemin) return;
      setCharge(true);
      const u = await lienSigne('vocaux', chemin);
      setCharge(false);
      if (!u) { setErr('Ce message vocal n’est plus disponible.'); return; }
      voulu.current = true; setUrl(u); return;      // la lecture part quand l'élément audio a la source
    }
    dispatchEvent(new CustomEvent('dk:vocal-lecture', { detail: id }));
    a?.play().catch(() => setErr('Ce téléphone ne sait pas lire ce message vocal. Mettez à jour le navigateur, ou écoutez-le sur un autre appareil.'));
  };
  useEffect(() => {
    if (!url || !voulu.current) return;
    voulu.current = false;
    const a = audio.current; if (!a) return;
    dispatchEvent(new CustomEvent('dk:vocal-lecture', { detail: id }));
    a.play().catch(() => setErr('Ce téléphone ne sait pas lire ce message vocal. Mettez à jour le navigateur, ou écoutez-le sur un autre appareil.'));
  }, [url, id]);

  const total = dur || (ms ?? 0) / 1000 || 1;
  const part = Math.min(1, pos / total);
  const deplacer = (v: number) => { setPos(v); positions.set(id, v); if (audio.current && url) audio.current.currentTime = v; };
  const lib = `${moi ? 'Votre message vocal' : `Message vocal${auteur ? ` de ${auteur}` : ''}`}, ${dureeLue(ms ?? total * 1000)}`;
  return (
    <div className={`voc-lecteur${compact ? ' compact' : ''}${joue ? ' joue' : ''}`}>
      <button type="button" className="voc-lire" onClick={basculer} aria-label={joue ? 'Mettre en pause' : `Écouter : ${lib}`} aria-busy={charge || undefined}>
        <Ic n={joue ? 'pause' : 'lire'} />
      </button>
      <span className="voc-onde">
        <span className="voc-barres" aria-hidden="true">
          {hauteurs.map((h, i) => <i key={i} style={{ height: `${h}%` }} className={i / hauteurs.length < part ? 'lu' : undefined} />)}
        </span>
        <input type="range" className="voc-pos" min={0} max={Math.max(total, 0.1)} step={0.1} value={Math.min(pos, total)}
          onChange={(e) => deplacer(Number(e.target.value))} aria-label={`Position dans ${moi ? 'votre message vocal' : 'le message vocal'}`}
          aria-valuetext={`${duree(pos * 1000)} sur ${duree(total * 1000)}`} />
      </span>
      <span className="voc-duree" aria-hidden="true">{duree((joue || pos > 0 ? (pos > 0 ? pos : 0) : total) * 1000)}</span>
      {url && <audio ref={audio} src={url} preload="metadata"
        onLoadedMetadata={(e) => { const a = e.currentTarget; if (Number.isFinite(a.duration) && a.duration > 0) setDur(a.duration); const p = positions.get(id); if (p && p < (a.duration || Infinity) - 0.3) a.currentTime = p; }}
        onTimeUpdate={(e) => { const t = e.currentTarget.currentTime; setPos(t); if (!urlLocale) positions.set(id, t); }}
        onPlay={() => setJoue(true)} onPause={() => setJoue(false)}
        onEnded={() => { setJoue(false); setPos(0); positions.delete(id); }}
        onError={() => { if (url) setErr('Ce téléphone ne sait pas lire ce message vocal. Mettez à jour le navigateur, ou écoutez-le sur un autre appareil.'); }} />}
      {err && <span className="voc-err" role="alert">{err}</span>}
    </div>
  );
}

/* ---------------------------------------------------------------- Aperçu avant envoi */
export function ApercuVocal({ enr, annuler, envoyer }: { enr: Enregistrement; annuler: () => void; envoyer: () => void }) {
  const trop = enr.blob.size > VOCAL_MAX_OCTETS;
  return (
    <div className="voc-apercu" role="group" aria-label="Réécouter avant d’envoyer">
      <button type="button" className="voc-corbeille" onClick={annuler} aria-label="Supprimer ce message vocal"><Ic n="corbeille" /></button>
      <LecteurVocal id={`apercu-${enr.url}`} urlLocale={enr.url} ms={enr.ms} moi compact />
      {trop ? <span className="voc-err" role="alert">Trop long pour être envoyé (5 Mo au plus) : enregistrez un message plus court.</span>
        : <button type="button" className="msg-envoyer" onClick={envoyer} aria-label={`Envoyer le message vocal de ${dureeLue(enr.ms)}`}><Ic n="envoyer" /></button>}
    </div>
  );
}
