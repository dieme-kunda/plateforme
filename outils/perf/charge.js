// Utilisateurs simulés contre PostgREST (copie perf_*) : node charge.js <port> <utilisateurs> <secondes> <etiquette>
// Parcours d'un membre : ouvrir l'accueil (appels de l'écran, 6 en parallèle comme un navigateur), lire ses messages,
// envoyer un message ; 1 utilisateur sur 25 est à l'accueil du forum et scanne des billets. Pause de 3 à 8 s entre deux gestes.
const http = require('http'); const fs = require('fs');
const { Client } = require('/var/tmp/perf/npm/node_modules/pg');
const { signer } = require('/var/tmp/perf/outils/jwt.js');
const [PORT, NU, DUREE, ETIQ] = [Number(process.argv[2]), Number(process.argv[3]), Number(process.argv[4]), process.argv[5] || 'x'];
const DB = PORT === 54397 ? 'perf_old' : 'perf_charge';
const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });
const stats = {}; let enCours = 0;
function req(nom, jeton, methode, chemin, corps) {
  return new Promise((ok) => {
    const t0 = process.hrtime.bigint(); const data = corps ? JSON.stringify(corps) : null;
    const r = http.request({ host: '127.0.0.1', port: PORT, method: methode, path: chemin, agent, timeout: 30000,
      headers: { Authorization: 'Bearer ' + jeton, 'Content-Type': 'application/json', Accept: 'application/json', Prefer: 'return=minimal', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
      res.resume(); res.on('end', () => { const ms = Number(process.hrtime.bigint() - t0) / 1e6; const s = (stats[nom] = stats[nom] || { t: [], err: 0 }); s.t.push(ms); if (res.statusCode >= 400) s.err++; ok(); });
    });
    r.on('error', () => { (stats[nom] = stats[nom] || { t: [], err: 0 }).err++; ok(); });
    r.on('timeout', () => { r.destroy(); });
    if (data) r.write(data); r.end();
  });
}
const rpc = (nom, j, args = {}) => req(nom, j, 'POST', '/rpc/' + nom, args);
async function parallele(taches, n = 6) { const q = [...taches]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await q.shift()(); })); }
const pause = (a, b) => new Promise((r) => setTimeout(r, a + Math.random() * (b - a)));
(async () => {
  const c = new Client({ host: '/var/tmp/bac/sock', port: 5970, user: 'postgres', database: DB }); await c.connect();
  const membres = (await c.query(`select p.id, (select m.canal_id from canal_membres m where m.profil_id = p.id order by m.canal_id limit 1) canal
      from profils p where p.charte_signee_le is not null and p.sortie_le is null order by md5(p.id::text) limit $1`, [NU])).rows;
  const ev = (await c.query(`select id from evenements where titre ilike '%forum%' order by debut desc limit 1`)).rows[0].id;
  const billets = (await c.query(`select code from inscriptions where evenement_id = $1 and annulee_le is null`, [ev])).rows.map((r) => r.code);
  const accueil = (await c.query(`select user_id from bac.comptes where persona in ('P01','P13','P20','P25','P05')`)).rows.map((r) => r.user_id);
  await c.end();
  const fin = Date.now() + DUREE * 1000; let gestes = 0, ib = 0;
  const vu = async (m, i) => {
    const j = signer({ sub: m.id, role: 'authenticated', aud: 'authenticated' });
    await pause(0, 5000);  // arrivées étalées
    if (i % 25 === 0) {   // équipe d'accueil du forum : scanne un billet toutes les 3 à 6 s
      const jj = signer({ sub: accueil[i % accueil.length], role: 'authenticated', aud: 'authenticated' });
      while (Date.now() < fin) { const b = billets[ib++ % billets.length]; await rpc('fiche_scan', jj, { p_valeur: b }); await rpc('scanner_evenement', jj, { p_ev: ev, p_valeur: b }); gestes++; await pause(3000, 6000); }
      return;
    }
    while (Date.now() < fin) {
      enCours++;
      await parallele([
        () => req('profils', j, 'GET', `/profils?select=*&id=eq.${m.id}`), () => rpc('mes_acces', j), () => rpc('ma_lignee', j),
        () => rpc('mes_reglages_messagerie', j), () => rpc('notifications_non_lues', j), () => rpc('mes_proches_suivis', j),
        () => rpc('mon_rappel_carte', j), () => rpc('actualites', j, { p_limite: 40 }), () => rpc('pour_moi', j, { p_limite: 20 }),
        () => rpc('mes_demandes_qui_agit', j), () => rpc('arrivees_recentes', j), () => rpc('messages_non_lus', j), () => rpc('je_suis_la', j),
        () => req('mots_joola (mot du jour)', j, 'HEAD', '/mots_joola?select=id&publie=eq.true'),
      ]);
      gestes++; await pause(3000, 8000); if (Date.now() > fin) break;
      await rpc('mes_conversations', j);
      if (m.canal) { await req('messages d’un fil', j, 'GET', `/messages?select=*&canal_id=eq.${m.canal}&order=created_at.desc&limit=200`);
        await rpc('marquer_canal_lu', j, { p_canal: m.canal }); }
      gestes++; await pause(3000, 8000); if (Date.now() > fin) break;
      if (m.canal) { await req('envoyer un message', j, 'POST', '/messages', { canal_id: m.canal, contenu: 'Test de charge, on se voit au forum' }); gestes++; }
      enCours--; await pause(3000, 8000);
    }
  };
  const t0 = Date.now();
  await Promise.all(membres.map(vu));
  const duree = (Date.now() - t0) / 1000; const out = { etiquette: ETIQ, base: DB, utilisateurs: NU, duree_s: Math.round(duree), gestes, lignes: [] };
  let tot = 0, err = 0;
  for (const [nom, s] of Object.entries(stats)) {
    s.t.sort((a, b) => a - b); const p = (x) => Math.round(s.t[Math.min(s.t.length - 1, Math.floor(x * s.t.length))]);
    out.lignes.push({ nom, n: s.t.length, err: s.err, p50: p(0.5), p95: p(0.95), max: Math.round(s.t[s.t.length - 1]) }); tot += s.t.length; err += s.err;
  }
  out.requetes = tot; out.erreurs = err; out.req_s = Math.round(tot / duree);
  out.lignes.sort((a, b) => b.p95 - a.p95);
  console.log(`${ETIQ} ${DB} ${NU} utilisateurs ${out.duree_s}s : ${tot} requêtes (${out.req_s}/s), ${err} erreurs, ${gestes} gestes`);
  for (const l of out.lignes) console.log(`  ${String(l.p50).padStart(6)} ${String(l.p95).padStart(6)} ${String(l.max).padStart(6)}  n=${l.n} err=${l.err}  ${l.nom}`);
  fs.writeFileSync(`/var/tmp/perf/charge-${ETIQ}-${NU}.json`, JSON.stringify(out, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
