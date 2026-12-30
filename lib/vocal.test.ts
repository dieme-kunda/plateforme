// Tests purs des vocaux : node --test lib/vocal.test.ts (Node 22, types effacés à la lecture).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
// @ts-ignore — l'extension .ts est demandée par Node (types effacés) ; le compilateur du projet n'en a pas besoin
import { conteneurDuChemin, planLecture, raisonLien, raisonTelechargement, lectureIncomplete, MESSAGE_INCOMPLET, ALERTE_ENREGISTREMENT, controleEnregistrement, VITESSES, vitesseSuivante, vitesseLue, choisirFormat, doitConvertir, estWebKit, formatReel, reconnaitre, lectureNative, typeDuChemin, mono, reechantillonner, en16bits, wav, encoderMp3, MP3, dureeMs, messageLecture, ESSAIS_ENREGISTREMENT } from './vocal.ts';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-A156B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  pcChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
};

test('moteur Safari : iPhone (Safari, Chrome iOS), iPad « ordinateur », Safari du Mac ; pas Chrome, Edge, Firefox, Samsung', () => {
  assert.equal(estWebKit(UA.iphone), true);
  assert.equal(estWebKit(UA.iphoneChrome), true);
  assert.equal(estWebKit(UA.macSafari), true);
  assert.equal(estWebKit(UA.macSafari.replace('Macintosh', 'Macintosh'), 'MacIntel', 5), true);
  for (const k of ['android', 'pcChrome', 'edge', 'firefox', 'samsung'] as const) assert.equal(estWebKit(UA[k]), false, k);
});

test('format d’enregistrement : AAC d’abord ; « audio/mp4 » sans codec seulement chez Safari ; sinon WebM', () => {
  const sait = (liste: string[]) => (m: string) => liste.includes(m);
  // Chromium Linux (mesuré) : audio/mp4 = oui (Opus dedans), mp4a = non → WebM, puis MP3
  assert.equal(choisirFormat(sait(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']), false)?.mime, 'audio/webm;codecs=opus');
  // Chrome récent (Android, Windows, Mac) : AAC
  assert.equal(choisirFormat(sait(['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus']), false)?.ext, 'm4a');
  // Safari iOS < 18.4 : audio/mp4 seulement
  assert.deepEqual(choisirFormat(sait(['audio/mp4']), true), { mime: 'audio/mp4', type: 'audio/mp4', ext: 'm4a' });
  // Safari iOS ≥ 18.4 : sait aussi le WebM, mais l'AAC passe d'abord (les iPhone moins récents lisent l'AAC, pas le WebM)
  assert.equal(choisirFormat(sait(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']), true)?.type, 'audio/mp4');
  // Firefox : ogg/opus seulement
  assert.equal(choisirFormat(sait(['audio/ogg;codecs=opus']), false)?.ext, 'ogg');
  assert.equal(choisirFormat(() => false, false), null);
  assert.equal(choisirFormat(() => { throw new Error('x'); }, false), null);
  assert.ok(ESSAIS_ENREGISTREMENT.every((f) => ['webm', 'ogg', 'm4a', 'aac'].includes(f.ext)), 'extensions acceptées par la base');
});

test('conversion avant envoi : tout sauf le MP3 (fichier final identique partout)', () => {
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=opus', 'audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/aac', ''])
    assert.equal(doitConvertir(m), true, m);
  assert.equal(doitConvertir('audio/mpeg'), false);
});

test('contrôle de l’enregistrement : muet, incomplet, normal', () => {
  const voix = new Float32Array(16000 * 5).map((_, i) => Math.sin(i / 6) * 0.3);
  assert.equal(controleEnregistrement(voix, 16000, 5000), 'ok');
  assert.equal(controleEnregistrement(new Float32Array(16000 * 5), 16000, 5000), 'muet');
  assert.equal(controleEnregistrement(voix.subarray(0, 16000 * 1.4), 16000, 11700), 'tronque');   // le cas de production
  assert.equal(controleEnregistrement(voix.subarray(0, 16000), 16000, 1200), 'ok');               // court mais complet
  assert.match(ALERTE_ENREGISTREMENT.muet, /presque rien/); assert.match(ALERTE_ENREGISTREMENT.tronque, /incomplet/);
});

test('format réellement produit → type et extension déposés', () => {
  const d = { mime: 'audio/webm;codecs=opus', type: 'audio/webm', ext: 'webm' };
  assert.deepEqual(formatReel('audio/mp4;codecs=avc1,mp4a.40.2', d), { type: 'audio/mp4', ext: 'm4a' });
  assert.deepEqual(formatReel('audio/webm;codecs=opus', d), { type: 'audio/webm', ext: 'webm' });
  assert.deepEqual(formatReel('audio/ogg', d), { type: 'audio/ogg', ext: 'ogg' });
  assert.deepEqual(formatReel('audio/aac', d), { type: 'audio/aac', ext: 'aac' });
  assert.deepEqual(formatReel('', d), { type: 'audio/webm', ext: 'webm' });
});

test('reconnaître le conteneur à ses premiers octets', () => {
  const o = (...x: (number | string)[]) => Uint8Array.from(x.flatMap((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : [v])));
  assert.equal(reconnaitre(o(0x1a, 0x45, 0xdf, 0xa3, 0x9f)), 'webm');
  assert.equal(reconnaitre(o('OggS', 0)), 'ogg');
  assert.equal(reconnaitre(o(0, 0, 0, 0x1c, 'ftypM4A ')), 'mp4');
  assert.equal(reconnaitre(o('ID3', 4, 0)), 'mp3');
  assert.equal(reconnaitre(o(0xff, 0xf3, 0x64)), 'mp3');
  assert.equal(reconnaitre(o(0xff, 0xf1, 0x50)), 'aac');
  assert.equal(reconnaitre(o('RIFF', 0, 0, 0, 0, 'WAVE')), 'wav');
  assert.equal(reconnaitre(o(1, 2, 3)), 'inconnu');
  assert.equal(reconnaitre(new Uint8Array(0)), 'inconnu');
  assert.equal(typeDuChemin('a/b/c.mp3'), 'audio/mpeg');
  assert.equal(typeDuChemin('a/b/c.m4a?token=x'), 'audio/mp4');
  assert.equal(typeDuChemin(null), '');
});

test('lecture native : WebM jamais sur Safari, même si canPlayType dit « maybe »', () => {
  const tout = () => 'maybe';
  assert.equal(lectureNative('webm', tout, true), false);
  assert.equal(lectureNative('ogg', tout, true), false);
  assert.equal(lectureNative('webm', tout, false), true);
  assert.equal(lectureNative('mp3', (t) => (t === 'audio/mpeg' ? 'probably' : ''), true), true);
  assert.equal(lectureNative('mp4', () => '', false), false);
  assert.equal(lectureNative('inconnu', tout, false), false);
  assert.equal(lectureNative('mp3', () => { throw new Error('x'); }, false), false);
});

test('calcul du son : mono, rééchantillonnage, 16 bits, durée', () => {
  assert.deepEqual(Array.from(mono([Float32Array.from([1, 0]), Float32Array.from([0, 0])])), [0.5, 0]);
  const x = new Float32Array(48000).fill(0.5);
  const y = reechantillonner(x, 48000, 24000); assert.equal(y.length, 24000); assert.ok(Math.abs(y[100] - 0.5) < 1e-6);
  const z = reechantillonner(Float32Array.from([0, 1]), 8000, 16000); assert.equal(z.length, 4);
  assert.deepEqual(Array.from(en16bits(Float32Array.from([0, 1, -1, 2, -2]))), [0, 32767, -32768, 32767, -32768]);
  assert.equal(dureeMs(24000 * 4.5, 24000), 4500);
});

test('WAV : en-tête exact, lisible par ffprobe', () => {
  const pcm = new Int16Array(16000); for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(Math.sin(i / 5) * 8000);
  const f = wav(pcm, 16000);
  assert.equal(f.length, 44 + 32000);
  assert.equal(String.fromCharCode(...f.subarray(0, 4)), 'RIFF');
  assert.equal(reconnaitre(f), 'wav');
  const d = mkdtempSync(join(tmpdir(), 'vocal-')); writeFileSync(join(d, 'a.wav'), f);
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,sample_rate,channels', '-of', 'json', join(d, 'a.wav')]).toString();
    const j = JSON.parse(out); assert.equal(j.streams[0].codec_name, 'pcm_s16le'); assert.equal(j.streams[0].channels, 1); assert.equal(Number(j.format.duration), 1);
  } catch (e: any) { if (e.code !== 'ENOENT') throw e; }
});

test('MP3 avec le vrai lamejs servi au navigateur (public/vocal/lame-1.2.7.min.js) : fichier valide, durée juste', () => {
  const ctx: any = {}; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../public/vocal/lame-1.2.7.min.js', import.meta.url), 'utf8'), ctx);
  assert.equal(typeof ctx.lamejs.Mp3Encoder, 'function');
  const n = MP3.frequence * 3; const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) pcm[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / MP3.frequence) * 12000);
  const mp3 = encoderMp3(pcm, () => new ctx.lamejs.Mp3Encoder(1, MP3.frequence, MP3.kbps));
  assert.ok(mp3.length > 10000 && mp3.length < 15000, `taille ${mp3.length}`);   // 3 s × 32 kbit/s ≈ 12 Ko
  assert.equal(reconnaitre(mp3), 'mp3');
  const d = mkdtempSync(join(tmpdir(), 'vocal-')); writeFileSync(join(d, 'a.mp3'), mp3);
  try {
    const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,sample_rate,channels', '-of', 'json', join(d, 'a.mp3')]).toString());
    assert.equal(j.streams[0].codec_name, 'mp3'); assert.equal(Number(j.streams[0].sample_rate), MP3.frequence); assert.equal(j.streams[0].channels, 1);
    assert.ok(Math.abs(Number(j.format.duration) - 3) < 0.15, `durée ${j.format.duration}`);
  } catch (e: any) { if (e.code !== 'ENOENT') throw e; }
  // 3 minutes tiennent largement sous 5 Mo
  assert.ok((180 * MP3.kbps * 1000) / 8 < 5 * 1024 * 1024);
});

test('le fil de conversion (public/vocal/mp3-1.js) répond comme encoderMp3', async () => {
  const ctx: any = { importScripts: (u: string) => { assert.equal(u, '/vocal/lame-1.2.7.min.js'); vm.runInContext(readFileSync(new URL('../public/vocal/lame-1.2.7.min.js', import.meta.url), 'utf8'), ctx); }, Uint8Array, recu: null as any };
  ctx.self = ctx; ctx.postMessage = (m: any) => { ctx.recu = m; };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../public/vocal/mp3-1.js', import.meta.url), 'utf8'), ctx);
  const pcm = new Int16Array(24000).map((_, i) => Math.round(Math.sin(i / 7) * 9000));
  ctx.onmessage({ data: { pcm, frequence: 24000, kbps: 48 } });
  assert.equal(ctx.recu.ok, true);
  const a = new Uint8Array(ctx.recu.mp3);
  vm.runInContext('void 0', ctx);
  const b = encoderMp3(pcm, () => new ctx.lamejs.Mp3Encoder(1, 24000, 48));
  assert.equal(a.length, b.length); assert.equal(reconnaitre(a), 'mp3');
  ctx.onmessage({ data: { pcm: null, frequence: 24000, kbps: 48 } });
  assert.equal(ctx.recu.ok, false);
});

test('messages : jamais le silence', () => {
  assert.equal(messageLecture('format'), 'Ce vocal n’a pas pu être lu ici. Réessayez, ou téléchargez-le pour l’écouter.');
  for (const r of ['format', 'geste', 'reseau', 'absent'] as const) assert.doesNotMatch(messageLecture(r), /téléphone ne sait|mettez à jour/i);
  assert.equal(messageLecture('geste'), 'Touchez encore une fois ▶ pour écouter.');
  assert.match(messageLecture('reseau'), /connexion/);
  assert.match(messageLecture('absent'), /plus disponible/);
});

test('vitesse de lecture : 1× → 1,5× → 2× → 1×', () => {
  assert.deepEqual([...VITESSES], [1, 1.5, 2]);
  assert.equal(vitesseSuivante(1), 1.5); assert.equal(vitesseSuivante(1.5), 2); assert.equal(vitesseSuivante(2), 1); assert.equal(vitesseSuivante(3), 1);
  assert.equal(vitesseLue(1.5), '1,5×'); assert.equal(vitesseLue(2), '2×');
});

test('lecture incomplète : fichier bien plus court que la durée annoncée', () => {
  assert.equal(lectureIncomplete(1.4, 11700), true);
  assert.equal(lectureIncomplete(11.5, 11700), false);
  assert.equal(lectureIncomplete(1, 2000), false);
  assert.equal(lectureIncomplete(1, null), false);
  assert.match(MESSAGE_INCOMPLET, /renvoyer/);
});

test('plan de lecture : direct par le lien pour tout ce qui se lit nativement, conversion du WebM/Ogg sur iPhone seulement', () => {
  const chrome = (t: string) => (/webm|ogg|mp4|mpeg|aac|wav/.test(t) ? 'maybe' : '');
  const safari = (t: string) => (/mp4|mpeg|aac|wav/.test(t) ? 'maybe' : '');
  const c = 'canal/auteur/x';
  assert.equal(planLecture(`${c}.mp3`, safari, true), 'direct');
  assert.equal(planLecture(`${c}.m4a`, safari, true), 'direct');
  assert.equal(planLecture(`${c}.aac`, safari, true), 'direct');
  assert.equal(planLecture(`${c}.webm`, safari, true), 'convertir');
  assert.equal(planLecture(`${c}.webm`, chrome, true), 'convertir');      // Safari dit parfois « maybe » : on ne le croit pas
  assert.equal(planLecture(`${c}.ogg`, safari, true), 'convertir');
  assert.equal(planLecture(`${c}.webm`, chrome, false), 'direct');        // Samsung, Chrome, ordinateur
  assert.equal(planLecture(`${c}.mp3`, chrome, false), 'direct');
  assert.equal(planLecture(`${c}.bin`, chrome, false), 'convertir');
  assert.equal(planLecture(null, chrome, false), 'convertir');
  assert.equal(conteneurDuChemin('a.M4A'), 'mp4');
});

test('erreurs de lien et de téléchargement : jamais « plus disponible » pour une coupure ou un lien expiré', () => {
  assert.equal(raisonLien({ message: 'Object not found', statusCode: '404' }), 'absent');
  assert.equal(raisonLien({ message: 'Object not found', status: 400 }), 'absent');
  assert.equal(raisonLien({ message: 'Failed to fetch', name: 'StorageUnknownError' }), 'reseau');
  assert.equal(raisonLien({ message: 'jwt expired', status: 400 }), 'reseau');
  assert.equal(raisonLien(null), 'reseau');
  assert.equal(raisonTelechargement(200), 'ok'); assert.equal(raisonTelechargement(206), 'ok');
  assert.equal(raisonTelechargement(400), 'expire'); assert.equal(raisonTelechargement(403), 'expire');
  assert.equal(raisonTelechargement(404), 'absent'); assert.equal(raisonTelechargement(502), 'reseau');
});
