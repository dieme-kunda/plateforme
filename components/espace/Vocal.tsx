'use client';
/**
 * Messages vocaux (lot L14), « comme WhatsApp » :
 * - bouton micro à droite de la saisie : maintenir appuyé (relâcher = aperçu, glisser à gauche = annuler) ou toucher
 *   pour commencer puis toucher pour arrêter ; corbeille ; 3 minutes au plus ; réécoute avant d'envoyer ;
 * - MediaRecorder : MP4/AAC quand le navigateur sait (iPhone, Mac, Chrome récent), sinon WebM/Opus (Chrome, Firefox)
 *   converti en MP3 dans le téléphone avant l'envoi (30/12 : l'iPhone ne lit pas le WebM) ; voir lib/vocal.ts ;
 *   si le navigateur ne sait pas enregistrer, le micro n'apparaît pas ; la permission n'est demandée qu'au premier appui ;
 * - bulle de lecture : lecture/pause, barre de progression (déplaçable au doigt ou au clavier), durée ;
 *   la lecture reprend où on s'était arrêté, un seul vocal joue à la fois.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { duree, dureeLue, lienSigne } from './messagerie';
import { ALERTE_ENREGISTREMENT, MESSAGE_INCOMPLET, VITESSES, lectureIncomplete, choisirFormat, doitConvertir, formatReel, messageLecture, vitesseLue, vitesseSuivante, type FormatAudio } from '@/lib/vocal';
import { ErreurVocal, analyser, arreterConversion, lectureDirecte, lienPret, lienVocal, octetsVocal, oublierOctets, urlSilence, versMp3, webkitIci, wavDe } from './vocalNavigateur';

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
export type { FormatAudio };
export function formatEnregistrement(): FormatAudio | null {
  if (typeof window === 'undefined' || typeof (window as any).MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null;
  const MR = (window as any).MediaRecorder;
  return choisirFormat((m) => !!MR.isTypeSupported?.(m), webkitIci());
}

/* ---------------------------------------------------------------- Enregistreur */
export type EtatEnreg = 'repos' | 'demande' | 'enreg' | 'apercu';
/** Ce qui part vraiment : MP3 si l'enregistrement a été converti, sinon l'original ; `secours` = l'original, envoyé si la
 *  base refuse encore le MP3 (SQL 20261230_vocaux_mp3 pas passé). */
export type VocalPret = { blob: Blob; type: string; ext: string; ms: number; secours?: { blob: Blob; type: string; ext: string };
  /** contrôle après décodage : micro muet ou enregistrement incomplet → avertir avant l'envoi */
  controle?: 'ok' | 'muet' | 'tronque' };
export type Enregistrement = { blob: Blob; ms: number; format: FormatAudio; url: string; final: Promise<VocalPret> };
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
    if (r && r.state !== 'inactive') { annule.current = false; r.stop(); }   // stop() rend le dernier morceau (pas de requestData : Safari en perd)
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
      const reel = String(r.mimeType || format.mime);
      const fr = formatReel(reel, format);
      const blob = new Blob(morceaux.current, { type: fr.type });
      const ms = Math.min(duree, VOCAL_MAX_MS);
      const original = { blob, type: fr.type, ext: fr.ext, ms };
      // Conversion pendant la réécoute : d'ordinaire finie avant que l'on touche « Envoyer »
      const final: Promise<VocalPret> = doitConvertir(reel)
        ? versMp3(blob, ms).then((c) => {
          const msJuste = c.ms > 300 ? Math.min(c.ms, VOCAL_MAX_MS) : ms;
          return c.blob ? { blob: c.blob, type: 'audio/mpeg', ext: 'mp3', ms: msJuste, secours: original, controle: c.controle }
            : { ...original, ms: msJuste, controle: c.controle };
        }, () => original)
        : Promise.resolve(original);
      setResultat({ blob, ms, format, url: URL.createObjectURL(blob), final });
      setEtat('apercu');
    };
    rec.current = r; debut.current = Date.now(); setMs(0);
    if (webkitIci()) r.start(); else r.start(1000);   // Safari : un seul morceau (ses morceaux MP4 se recollent mal)
    setEtat('enreg');
    minuterie.current = window.setInterval(() => {
      const t = Date.now() - debut.current; setMs(t);
      if (t >= VOCAL_MAX_MS) arreter();
    }, 200);
  }, [format, arreter]);
  const annuler = useCallback(() => {
    annule.current = true; arreterConversion();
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
let vitesseCourante: number = VITESSES[0];        // la vitesse choisie vaut pour les vocaux suivants (le temps de la visite)
function barres(cle: string, n = 30) {
  let h = 2166136261; const out: number[] = [];
  for (let i = 0; i < n; i++) { h ^= cle.charCodeAt(i % Math.max(cle.length, 1)) + i; h = Math.imul(h, 16777619) >>> 0; out.push(28 + (h % 72)); }
  return out;
}
export function LecteurVocal({ id, chemin, urlLocale, ms, auteur, moi, compact }: {
  id: string; chemin?: string | null; urlLocale?: string | null; ms?: number | null; auteur?: string; moi?: boolean; compact?: boolean;
}) {
  // Voir vocalNavigateur.ts. Au toucher : si le lien est prêt (préparé à l'affichage), la source est posée et play() part
  // dans le geste ; sinon un court silence est joué dans le geste (l'iPhone autorise ensuite l'élément), puis le lien
  // arrive et la lecture part. WebM/Ogg sur iPhone : téléchargé puis rejoué en WAV. Échec : un nouveau lien et les octets
  // du fichier, puis le WAV, puis un message utile avec « Réessayer » et « Télécharger le vocal ».
  const audio = useRef<HTMLAudioElement>(null);
  const posee = useRef<string | null>(null);        // source posée sur l'élément (hors silence)
  const silence = useRef(false);
  const jeton = useRef(0);                          // chaque toucher / « Réessayer » a son numéro : les réponses en retard sont ignorées
  const etape = useRef<'direct' | 'blob' | 'wav'>('direct');
  const enSecours = useRef(0);                      // numéro du toucher dont le secours est en cours (jamais deux à la fois)
  const mesUrls = useRef<string[]>([]);             // adresses « blob: » créées par cette bulle, libérées à son départ
  const visible = useRef(false);
  const [joue, setJoue] = useState(false);
  const [pos, setPos] = useState(positions.get(id) ?? 0);       // secondes
  const [dur, setDur] = useState((ms ?? 0) / 1000);
  const [err, setErr] = useState('');
  const [telecharger, setTelecharger] = useState(false);
  const [reessayer, setReessayer] = useState(false);
  const [charge, setCharge] = useState(false);
  const [vitesse, setVitesse] = useState<number>(vitesseCourante);
  const boite = useRef<HTMLDivElement>(null);
  const hauteurs = useMemo(() => barres(id), [id]);

  // Lien préparé quand la bulle est (presque) à l'écran, et renouvelé avant d'expirer tant qu'elle y reste.
  useEffect(() => {
    if (urlLocale || !chemin || !boite.current) return;
    const preparer = () => { if (visible.current && !lienPret(chemin)) lienVocal(chemin, false, true).catch(() => { /* au toucher */ }); };
    let o: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      o = new IntersectionObserver((e) => { visible.current = e.some((x) => x.isIntersecting); preparer(); }, { rootMargin: '200px 0px' });
      o.observe(boite.current);
    } else { visible.current = true; preparer(); }
    const t = window.setInterval(preparer, 60_000);
    return () => { o?.disconnect(); clearInterval(t); };
  }, [chemin, urlLocale]);
  useEffect(() => {   // un seul vocal à la fois
    const autre = (e: Event) => { if ((e as CustomEvent).detail !== id) audio.current?.pause(); };
    addEventListener('dk:vocal-lecture', autre);
    return () => removeEventListener('dk:vocal-lecture', autre);
  }, [id]);
  useEffect(() => () => {
    const a = audio.current; if (a && !urlLocale && posee.current) positions.set(id, a.currentTime);
    mesUrls.current.forEach((u) => URL.revokeObjectURL(u)); mesUrls.current = [];
  }, [id, urlLocale]);

  const echec = (raison: 'geste' | 'format' | 'reseau' | 'absent') => {
    setCharge(false); setJoue(false); setErr(messageLecture(raison));
    setTelecharger((raison === 'format' || raison === 'geste') && !!chemin);
    setReessayer(raison === 'format' || raison === 'reseau');
  };
  const poser = (a: HTMLAudioElement, u: string) => {
    silence.current = false;
    if (posee.current !== u) { posee.current = u; a.src = u; a.load(); }
    a.playbackRate = vitesseCourante; a.defaultPlaybackRate = vitesseCourante;
  };
  const jouer = (a: HTMLAudioElement, t: number) => {
    dispatchEvent(new CustomEvent('dk:vocal-lecture', { detail: id }));
    let p: Promise<void> | undefined;
    try { p = a.play(); } catch (e) { p = Promise.reject(e); }
    p?.catch((e: any) => {
      if (t !== jeton.current) return;
      const n = String(e?.name || '');
      if (n === 'AbortError') return;                                   // remplacé par une autre source
      if (n === 'NotAllowedError') { echec('geste'); return; }           // le lien est prêt : un nouveau toucher suffit
      secours(t);
    });
  };
  // Lecture directe refusée (lien expiré, format mal annoncé) : les octets (nouveau lien si besoin), lus tels quels s'ils
  // sont lisibles ici, sinon rejoués en WAV. Une seule fois par toucher (l'erreur de play() et l'événement error arrivent tous deux).
  const secours = async (t: number) => {
    const a = audio.current;
    if (!a || !chemin || enSecours.current === t || t !== jeton.current) return;
    enSecours.current = t; setCharge(true);
    try {
      const buf = await octetsVocal(chemin);
      if (t !== jeton.current) return;
      const f = analyser(buf);
      let u: string;
      if (etape.current === 'direct' && f.natif) { etape.current = 'blob'; u = URL.createObjectURL(new Blob([buf], { type: f.type })); }
      else if (etape.current !== 'wav') { etape.current = 'wav'; u = await wavDe(buf); }
      else { echec('format'); return; }
      mesUrls.current.push(u);
      if (t !== jeton.current) return;
      poser(a, u); jouer(a, t);
    } catch (e) { if (t === jeton.current) echec(e instanceof ErreurVocal ? e.raison : 'format'); }
    finally { if (enSecours.current === t) enSecours.current = 0; }
  };
  const debloquer = (a: HTMLAudioElement) => {
    silence.current = true; posee.current = null;
    try { a.src = urlSilence(); const p = a.play(); if (p) p.catch(() => {}); } catch { /* rien */ }
  };
  const arreterSilence = (a: HTMLAudioElement) => {
    if (!silence.current) return;
    try { a.pause(); a.removeAttribute('src'); a.load(); } catch { /* rien */ }
    silence.current = false;
  };

  const basculer = () => {
    const a = audio.current; if (!a) return;
    if (charge) { jeton.current++; a.pause(); arreterSilence(a); setCharge(false); return; }   // toucher pendant le chargement = annuler
    if (joue) { a.pause(); return; }
    setErr(''); setTelecharger(false); setReessayer(false);
    const t = ++jeton.current;
    if (urlLocale) { poser(a, urlLocale); jouer(a, t); return; }
    if (!chemin) return;
    // Déjà une source qui a marché (reprise après pause) : on continue
    if (posee.current && (etape.current !== 'direct' || posee.current === lienPret(chemin))) { setCharge(a.readyState < 3); jouer(a, t); return; }
    if (etape.current === 'direct' && lectureDirecte(chemin)) {
      const l = lienPret(chemin);
      if (l) { setCharge(true); poser(a, l); jouer(a, t); return; }          // dans le geste
      debloquer(a); setCharge(true);
      lienVocal(chemin).then((u) => { if (t !== jeton.current) return; poser(a, u); jouer(a, t); },
        (e) => { if (t !== jeton.current) return; arreterSilence(a); echec(e instanceof ErreurVocal ? e.raison : 'reseau'); });
      return;
    }
    // WebM/Ogg sur iPhone (ou format inconnu) : télécharger puis WAV
    debloquer(a); setCharge(true);
    if (etape.current === 'direct') etape.current = 'blob';    // la lecture directe ne marchera pas ici
    secours(t).then(() => { if (t === jeton.current && !posee.current) arreterSilence(a); });
  };
  const encore = () => {   // « Réessayer » : tout reprend de zéro (nouveau lien, nouveau téléchargement)
    if (chemin) oublierOctets(chemin);
    etape.current = 'direct'; posee.current = null; enSecours.current = 0;
    basculer();
  };
  const recuperer = async () => {   // « Télécharger le vocal » : le fichier tel qu'envoyé
    if (!chemin) return;
    const u = await lienSigne('vocaux', chemin, `message-vocal.${chemin.split('.').pop()}`);
    if (u) location.assign(u); else echec('reseau');
  };
  const changerVitesse = () => {
    const v = vitesseSuivante(vitesse); vitesseCourante = v; setVitesse(v);
    const a = audio.current; if (a) { a.playbackRate = v; a.defaultPlaybackRate = v; }
  };

  const total = dur || (ms ?? 0) / 1000 || 1;
  const part = Math.min(1, pos / total);
  const deplacer = (v: number) => { setPos(v); positions.set(id, v); if (audio.current && posee.current && !silence.current) audio.current.currentTime = v; };
  const lib = `${moi ? 'Votre message vocal' : `Message vocal${auteur ? ` de ${auteur}` : ''}`}, ${dureeLue(ms ?? total * 1000)}`;
  return (
    <div ref={boite} className={`voc-lecteur${compact ? ' compact' : ''}${joue ? ' joue' : ''}${charge ? ' charge' : ''}`}>
      <button type="button" className="voc-lire" onClick={basculer} aria-busy={charge || undefined}
        aria-label={charge ? 'Chargement du message vocal… (toucher pour annuler)' : joue ? 'Mettre en pause' : `Écouter : ${lib}`}>
        <Ic n={joue && !charge ? 'pause' : 'lire'} />
      </button>
      <span className="voc-onde">
        <span className="voc-barres" aria-hidden="true">
          {hauteurs.map((h, i) => <i key={i} style={{ height: `${h}%` }} className={i / hauteurs.length < part ? 'lu' : undefined} />)}
        </span>
        <input type="range" className="voc-pos" min={0} max={Math.max(total, 0.1)} step={0.1} value={Math.min(pos, total)}
          onChange={(e) => deplacer(Number(e.target.value))} aria-label={`Position dans ${moi ? 'votre message vocal' : 'le message vocal'}`}
          aria-valuetext={`${duree(pos * 1000)} sur ${duree(total * 1000)}`} />
      </span>
      <span className="voc-duree" aria-hidden="true">{charge ? 'Chargement…' : duree((joue || pos > 0 ? (pos > 0 ? pos : 0) : total) * 1000)}</span>
      {!compact && (joue || pos > 0 || vitesse !== 1) && <button type="button" className="voc-vitesse" onClick={changerVitesse}
        aria-label={`Vitesse de lecture : ${vitesseLue(vitesse)}. Toucher pour passer à ${vitesseLue(vitesseSuivante(vitesse))}`}>{vitesseLue(vitesse)}</button>}
      <audio ref={audio} preload="none"
        onLoadedMetadata={(e) => { if (silence.current) return; const a = e.currentTarget; if (Number.isFinite(a.duration) && a.duration > 0) setDur(a.duration); const p = positions.get(id); if (p && p < (Number.isFinite(a.duration) ? a.duration : total) - 0.3) a.currentTime = p; }}
        onTimeUpdate={(e) => { if (silence.current) return; const t = e.currentTarget.currentTime; setPos(t); if (!urlLocale) positions.set(id, t); }}
        onWaiting={() => { if (!silence.current && posee.current) setCharge(true); }}
        onPlaying={() => { if (!silence.current) { setCharge(false); setJoue(true); } }}
        onPlay={() => { if (!silence.current && posee.current) setJoue(true); }} onPause={() => { if (!silence.current) setJoue(false); }}
        onEnded={(e) => {
          if (silence.current || !posee.current) return;
          const a = e.currentTarget; const joueS = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : a.currentTime;
          setJoue(false); setPos(0); positions.delete(id);
          if (!urlLocale && lectureIncomplete(joueS, ms)) setErr(MESSAGE_INCOMPLET);
        }}
        onError={() => { if (silence.current || !posee.current) return; setJoue(false); if (urlLocale) echec('format'); else secours(jeton.current); }} />
      {charge && <span className="sr" role="status">Chargement du message vocal</span>}
      {err && <span className="voc-err" role="alert">{err}
        {reessayer && <> <button type="button" className="lien voc-reessayer" onClick={encore}>Réessayer</button></>}
        {telecharger && <> <button type="button" className="lien voc-telecharger" onClick={recuperer}>Télécharger le vocal</button></>}</span>}
    </div>
  );
}

/* ---------------------------------------------------------------- Aperçu avant envoi */
export function ApercuVocal({ enr, annuler, envoyer }: { enr: Enregistrement; annuler: () => void; envoyer: (v: VocalPret) => void }) {
  const [attente, setAttente] = useState(false);
  const [alerte, setAlerte] = useState<string>('');
  useEffect(() => { let vivant = true; enr.final.then((v) => { if (vivant && v.controle && v.controle !== 'ok') setAlerte(ALERTE_ENREGISTREMENT[v.controle]); }, () => {}); return () => { vivant = false; }; }, [enr.final]);
  const trop = enr.blob.size > VOCAL_MAX_OCTETS;
  const partir = async () => { if (attente) return; setAttente(true); envoyer(await enr.final); };
  return (
    <div className="voc-apercu" role="group" aria-label="Réécouter avant d’envoyer">
      <button type="button" className="voc-corbeille" onClick={annuler} aria-label="Supprimer ce message vocal"><Ic n="corbeille" /></button>
      <LecteurVocal id={`apercu-${enr.url}`} urlLocale={enr.url} ms={enr.ms} moi compact />
      {attente && <span className="voc-prep" role="status">Préparation du vocal…</span>}
      {alerte && !trop && <span className="voc-err voc-alerte" role="status">{alerte}</span>}
      {trop ? <span className="voc-err" role="alert">Trop long pour être envoyé (5 Mo au plus) : enregistrez un message plus court.</span>
        : <button type="button" className="msg-envoyer" onClick={partir} aria-busy={attente || undefined}
            aria-label={attente ? 'Préparation du message vocal…' : `Envoyer le message vocal de ${dureeLue(enr.ms)}`}><Ic n="envoyer" /></button>}
    </div>
  );
}
