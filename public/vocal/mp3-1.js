/* Conversion d'un vocal en MP3, hors du fil principal (l'écran ne fige pas). Reçoit { pcm: Int16Array, frequence, kbps },
 * renvoie { ok: true, mp3: ArrayBuffer } ou { ok: false, erreur }. Encodeur : lamejs (LGPL, /vocal/lame-1.2.7.min.js, liée à part).
 * Même boucle que encoderMp3() de lib/vocal.ts (testée). */
self.onmessage = function (e) {
  try {
    if (!self.lamejs) importScripts('/vocal/lame-1.2.7.min.js');
    var d = e.data, pcm = d.pcm, bloc = 1152 * 8;
    var enc = new self.lamejs.Mp3Encoder(1, d.frequence, d.kbps);
    var morceaux = [], total = 0;
    var garder = function (m) { if (m && m.length) { var u = new Uint8Array(m.buffer, m.byteOffset, m.length).slice(); morceaux.push(u); total += u.length; } };
    for (var i = 0; i < pcm.length; i += bloc) garder(enc.encodeBuffer(pcm.subarray(i, i + bloc)));
    garder(enc.flush());
    var out = new Uint8Array(total), p = 0;
    for (var k = 0; k < morceaux.length; k++) { out.set(morceaux[k], p); p += morceaux[k].length; }
    self.postMessage({ ok: true, mp3: out.buffer }, [out.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, erreur: String(err && err.message || err) });
  }
};
