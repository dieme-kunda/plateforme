/**
 * Messages vocaux lisibles sur TOUS les appareils (30/12/2026) — outils purs, testés par `node --test lib/vocal.test.ts`.
 *
 * Le défaut d'origine : Chrome (Android, ordinateur) et Firefox enregistrent en WebM/Opus. L'iPhone (Safari iOS, et
 * tous les navigateurs de l'iPhone, qui sont des Safari) ne lit pas le WebM dans un lecteur audio : le vocal reste muet,
 * ou « ce téléphone ne sait pas lire ». Le WebM de Chrome n'a pas non plus de durée écrite (durée « Infinity »).
 *
 * La règle désormais :
 *  - à l'enregistrement : MP4/AAC quand le navigateur sait le faire (iPhone, Mac, Chrome récent) : lisible partout ;
 *    sinon WebM/Opus, converti en MP3 dans le téléphone avant l'envoi (MP3 : lisible partout) ;
 *  - à la lecture : le fichier est téléchargé une fois (plus de lien qui expire pendant l'écoute), son vrai format
 *    est reconnu à ses premiers octets ; si l'appareil ne sait pas le lire (vocaux WebM déjà envoyés, sur iPhone), il
 *    est décodé et rejoué en WAV, que tout le monde lit ; en dernier recours : message clair + « Télécharger ».
 */

export type FormatAudio = { mime: string; type: string; ext: string };

/** Formats essayés à l'enregistrement, du plus universel au moins universel. */
export const ESSAIS_ENREGISTREMENT: FormatAudio[] = [
  { mime: 'audio/mp4;codecs=mp4a.40.2', type: 'audio/mp4', ext: 'm4a' },   // AAC explicite : lisible partout
  { mime: 'audio/mp4', type: 'audio/mp4', ext: 'm4a' },                    // seulement Safari (AAC) : voir choisirFormat
  { mime: 'audio/webm;codecs=opus', type: 'audio/webm', ext: 'webm' },     // Chrome, Firefox : converti en MP3 ensuite
  { mime: 'audio/webm', type: 'audio/webm', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', type: 'audio/ogg', ext: 'ogg' },
  { mime: 'audio/aac', type: 'audio/aac', ext: 'aac' },
];

/** Moteur Safari (WebKit) : iPhone/iPad (tous les navigateurs), Safari du Mac. Son MediaRecorder « audio/mp4 » = AAC. */
export function estWebKit(ua: string, plateforme = '', points = 0): boolean {
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (plateforme === 'MacIntel' && points > 1) return true;                 // iPad « version ordinateur »
  return /AppleWebKit/i.test(ua) && /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS|Android/i.test(ua);
}

/**
 * Le format d'enregistrement. « audio/mp4 » sans codec n'est pris que sur Safari : Chrome y met de l'Opus, que les
 * anciens iPhone ne lisent pas (Chromium annonce audio/mp4 = oui, audio/mp4;codecs=mp4a.40.2 = non sur Linux).
 */
export function choisirFormat(sait: (mime: string) => boolean, webkit: boolean): FormatAudio | null {
  for (const f of ESSAIS_ENREGISTREMENT) {
    if (f.mime === 'audio/mp4' && !webkit) continue;
    try { if (sait(f.mime)) return f; } catch { /* suivant */ }
  }
  return null;
}

/**
 * Faut-il convertir cet enregistrement avant l'envoi ? Oui, sauf s'il est déjà en MP3 : le fichier envoyé est ainsi
 * toujours le même partout (MP3, durée exacte, non fragmenté), qu'il vienne d'un iPhone (MP4 fragmenté de Safari, ou
 * WebM depuis iOS 18.4), d'un Samsung, d'un ordinateur. Si la conversion échoue, l'original part (AAC, puis WebM).
 */
export function doitConvertir(mimeReel: string): boolean {
  return !/mpeg|mp3/i.test(String(mimeReel || ''));
}

/**
 * Contrôle de l'enregistrement (après décodage) : micro muet, ou fichier bien plus court que le temps d'enregistrement
 * (morceaux perdus). Constat en production : un vocal d'iPhone de 11,7 s ne pesait que 717 octets/s, 8 fois moins que
 * les autres vocaux du même iPhone (≈ 6 000 octets/s) : presque rien d'enregistré.
 */
export function controleEnregistrement(pcm: Float32Array, frequence: number, msChrono: number): 'ok' | 'muet' | 'tronque' {
  const msFichier = dureeMs(pcm.length, frequence);
  if (msChrono > 2500 && msFichier < msChrono * 0.6) return 'tronque';
  let crete = 0, somme = 0;
  for (let i = 0; i < pcm.length; i++) { const v = Math.abs(pcm[i]); if (v > crete) crete = v; somme += v * v; }
  const rms = pcm.length ? Math.sqrt(somme / pcm.length) : 0;
  if (crete < 0.01 || rms < 0.0015) return 'muet';
  return 'ok';
}
export const ALERTE_ENREGISTREMENT = {
  muet: 'On n’entend presque rien dans ce vocal : le micro est peut-être couvert ou coupé. Réécoutez-le avant de l’envoyer.',
  tronque: 'Ce vocal semble incomplet (le téléphone a perdu une partie de l’enregistrement). Réécoutez-le, et réenregistrez-le au besoin.',
} as const;

/** Le conteneur réellement produit (MediaRecorder peut ignorer le type demandé) : type et extension à déposer. */
export function formatReel(mimeReel: string, demande: FormatAudio): { type: string; ext: string } {
  const m = String(mimeReel || '').toLowerCase();
  if (m.startsWith('audio/aac')) return { type: 'audio/aac', ext: 'aac' };
  if (/mp4|m4a/.test(m)) return { type: 'audio/mp4', ext: 'm4a' };
  if (/webm/.test(m)) return { type: 'audio/webm', ext: 'webm' };
  if (/ogg/.test(m)) return { type: 'audio/ogg', ext: 'ogg' };
  return { type: demande.type, ext: demande.ext };
}

/* ---------------------------------------------------------------- Reconnaître un fichier à ses premiers octets */
export type Conteneur = 'webm' | 'ogg' | 'mp4' | 'mp3' | 'aac' | 'wav' | 'inconnu';
export function reconnaitre(o: Uint8Array): Conteneur {
  const a = (i: number) => o[i] ?? -1;
  const txt = (i: number, n: number) => String.fromCharCode(...Array.from(o.subarray(i, i + n)));
  if (a(0) === 0x1a && a(1) === 0x45 && a(2) === 0xdf && a(3) === 0xa3) return 'webm';
  if (txt(0, 4) === 'OggS') return 'ogg';
  if (txt(4, 4) === 'ftyp') return 'mp4';
  if (txt(0, 4) === 'RIFF' && txt(8, 4) === 'WAVE') return 'wav';
  if (txt(0, 3) === 'ID3') return 'mp3';
  if (a(0) === 0xff && (a(1) & 0xf6) === 0xf0) return 'aac';                // ADTS (couche 00)
  if (a(0) === 0xff && (a(1) & 0xe0) === 0xe0) return 'mp3';                // trame MPEG audio
  return 'inconnu';
}
export const TYPE_CONTENEUR: Record<Conteneur, string> = {
  webm: 'audio/webm', ogg: 'audio/ogg', mp4: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', wav: 'audio/wav', inconnu: '',
};
const EXT_TYPE: Record<string, string> = { webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav' };
export const typeDuChemin = (chemin?: string | null) => EXT_TYPE[String(chemin ?? '').split('?')[0].split('.').pop()?.toLowerCase() ?? ''] ?? '';

/**
 * L'appareil sait-il lire ce conteneur dans un lecteur audio ? `peut` = HTMLMediaElement.canPlayType.
 * WebM/Ogg chez Safari : jamais de confiance (canPlayType dit parfois « maybe » et la lecture échoue quand même).
 */
export function lectureNative(c: Conteneur, peut: (t: string) => string, webkit: boolean): boolean {
  if (c === 'inconnu') return false;
  if (webkit && (c === 'webm' || c === 'ogg')) return false;
  const essais: Record<Conteneur, string[]> = {
    webm: ['audio/webm;codecs=opus', 'audio/webm'], ogg: ['audio/ogg;codecs=opus', 'audio/ogg'],
    mp4: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'], mp3: ['audio/mpeg'], aac: ['audio/aac', 'audio/mp4;codecs=mp4a.40.2'],
    wav: ['audio/wav'], inconnu: [],
  };
  return essais[c].some((t) => { try { return !!peut(t); } catch { return false; } });
}

/** Conteneur annoncé par l'extension du fichier déposé (le dépôt garde l'extension du format réel). */
const EXT_CONTENEUR: Record<string, Conteneur> = { webm: 'webm', ogg: 'ogg', m4a: 'mp4', mp4: 'mp4', aac: 'aac', mp3: 'mp3', wav: 'wav' };
export const conteneurDuChemin = (chemin?: string | null): Conteneur =>
  EXT_CONTENEUR[String(chemin ?? '').split('?')[0].split('.').pop()?.toLowerCase() ?? ''] ?? 'inconnu';

/**
 * Comment lire un vocal reçu : « direct » = l'élément audio lit le lien signé en continu (le son part dès les premiers
 * octets, même sur réseau lent) ; « convertir » = télécharger puis rejouer en WAV (WebM/Ogg sur iPhone, format inconnu).
 */
export function planLecture(chemin: string | null | undefined, peut: (t: string) => string, webkit: boolean): 'direct' | 'convertir' {
  return lectureNative(conteneurDuChemin(chemin), peut, webkit) ? 'direct' : 'convertir';
}

/** Erreur du stockage à la demande d'un lien : le fichier n'existe plus (« absent »), ou la connexion a coupé (« reseau »). */
export function raisonLien(e: { message?: string; statusCode?: string | number; status?: number; name?: string } | null | undefined): 'absent' | 'reseau' {
  if (!e) return 'reseau';
  const m = String(e.message ?? ''); const code = String(e.statusCode ?? e.status ?? '');
  if (/not.?found|introuvable|does not exist/i.test(m) || code === '404') return 'absent';
  return 'reseau';
}
/** Réponse HTTP au téléchargement d'un lien signé : lien expiré (en redemander un), fichier absent, ou coupure. */
export function raisonTelechargement(statut: number): 'ok' | 'expire' | 'absent' | 'reseau' {
  if (statut >= 200 && statut < 300) return 'ok';
  if (statut === 404) return 'absent';
  if (statut === 400 || statut === 401 || statut === 403) return 'expire';
  return 'reseau';
}

/* ---------------------------------------------------------------- Calcul du son (mono, rééchantillonnage, 16 bits) */
export const dureeMs = (echantillons: number, frequence: number) => Math.round((echantillons / frequence) * 1000);
/** Moyenne des canaux. */
export function mono(canaux: Float32Array[]): Float32Array {
  if (canaux.length === 1) return canaux[0];
  const n = Math.min(...canaux.map((c) => c.length)); const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (const c of canaux) s += c[i]; out[i] = s / canaux.length; }
  return out;
}
/** Rééchantillonnage (moyenne par fenêtre en descente, interpolation linéaire en montée) : assez pour la voix. */
export function reechantillonner(x: Float32Array, de: number, vers: number): Float32Array {
  if (de === vers || !x.length) return x;
  const r = de / vers; const n = Math.max(1, Math.floor(x.length / r)); const out = new Float32Array(n);
  if (r > 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * r), b = Math.min(x.length, Math.max(a + 1, Math.floor((i + 1) * r)));
      let s = 0; for (let k = a; k < b; k++) s += x[k]; out[i] = s / (b - a);
    }
  } else {
    for (let i = 0; i < n; i++) {
      const p = i * r, a = Math.floor(p), f = p - a;
      out[i] = (x[a] ?? 0) * (1 - f) + (x[Math.min(a + 1, x.length - 1)] ?? 0) * f;
    }
  }
  return out;
}
export function en16bits(x: Float32Array): Int16Array {
  const out = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) { const v = Math.max(-1, Math.min(1, x[i])); out[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff); }
  return out;
}
/** Fichier WAV (PCM 16 bits mono) : lu par tous les navigateurs, y compris Safari iOS, sans limite de durée affichée. */
export function wav(pcm: Int16Array, frequence: number): Uint8Array {
  const out = new Uint8Array(44 + pcm.length * 2); const v = new DataView(out.buffer);
  const ecrire = (i: number, s: string) => { for (let k = 0; k < s.length; k++) out[i + k] = s.charCodeAt(k); };
  ecrire(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); ecrire(8, 'WAVE');
  ecrire(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, frequence, true); v.setUint32(28, frequence * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  ecrire(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true);
  return out;
}

/** Vitesses de lecture proposées (toucher le bouton passe à la suivante). */
export const VITESSES = [1, 1.5, 2] as const;
export const vitesseSuivante = (v: number) => VITESSES[(VITESSES.indexOf(v as 1) + 1) % VITESSES.length];
export const vitesseLue = (v: number) => `${String(v).replace('.', ',')}×`;

/** Réglages de la conversion MP3 (voix, comme un vocal WhatsApp) : mono, 16 kHz, 32 kbit/s → 3 minutes ≈ 720 Ko (5 Mo au plus). */
export const MP3 = { frequence: 16000, kbps: 32 } as const;
export const WAV_LECTURE_HZ = 16000;

/** Encodeur MP3 (lamejs, servi à part dans /vocal/lame-1.2.7.min.js, LGPL) : interface minimale pour les tests. */
export type EncodeurMp3 = { encodeBuffer(g: Int16Array): Uint8Array | Int8Array; flush(): Uint8Array | Int8Array };
export function encoderMp3(pcm: Int16Array, fabrique: () => EncodeurMp3, bloc = 1152 * 8): Uint8Array {
  const enc = fabrique(); const morceaux: Uint8Array[] = []; let total = 0;
  const garder = (m: Uint8Array | Int8Array) => { if (m.length) { const u = new Uint8Array(m.buffer, m.byteOffset, m.length).slice(); morceaux.push(u); total += u.length; } };
  for (let i = 0; i < pcm.length; i += bloc) garder(enc.encodeBuffer(pcm.subarray(i, i + bloc)));
  garder(enc.flush());
  const out = new Uint8Array(total); let p = 0; for (const m of morceaux) { out.set(m, p); p += m.length; }
  return out;
}

/** Le fichier joué s'arrête bien avant la durée annoncée (enregistrement incomplet chez l'expéditeur) ? */
export const lectureIncomplete = (secondesJouees: number, msAnnonce?: number | null) =>
  !!msAnnonce && msAnnonce > 2500 && secondesJouees * 1000 < msAnnonce * 0.6;
export const MESSAGE_INCOMPLET = 'Ce vocal s’arrête avant la fin : une partie n’a pas été enregistrée sur le téléphone de l’expéditeur. Demandez-lui de le renvoyer.';

/** Message d'erreur de lecture à montrer (jamais le silence, et jamais « votre téléphone est en cause »). */
export function messageLecture(raison: 'geste' | 'format' | 'reseau' | 'absent'): string {
  switch (raison) {
    case 'geste': return 'Touchez encore une fois ▶ pour écouter.';
    case 'reseau': return 'Le vocal n’a pas pu se charger : vérifiez la connexion, puis touchez ▶.';
    case 'absent': return 'Ce message vocal n’est plus disponible.';
    default: return 'Ce vocal n’a pas pu être lu ici. Réessayez, ou téléchargez-le pour l’écouter.';
  }
}
