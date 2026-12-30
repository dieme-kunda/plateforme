// A/B au même moment : nouvelle définition (base) vs ancienne (recréée dans une transaction annulée), alternées.
const { Client } = require('/var/tmp/perf/npm/node_modules/pg'); const fs = require('fs');
const retour = fs.readFileSync('/home/claude/plateforme-migrations/perf.retour_arriere.sql', 'utf8');
const anc = (nom) => { const i = retour.indexOf(`-- ${nom} :`); const j = retour.indexOf('end $g$;', i); return retour.slice(retour.indexOf('do $g$', i), j + 8); };
(async () => {
  const c = new Client({ host: '/var/tmp/bac/sock', port: 5970, user: 'postgres', database: 'perf_charge' }); await c.connect();
  const ids = Object.fromEntries((await c.query(`select persona, user_id from bac.comptes where persona in ('P01','P05','P43')`)).rows.map((r) => [r.persona, r.user_id]));
  await c.query(`update profils set fuseau = 'Europe/Paris' where id = $1`, [ids.P43]);
  const cas = [['liste_demandes toutes (P01)', 'P01', "select liste_demandes('toutes','{}')", ['liste_demandes']],
    ['ma_journee (P05)', 'P05', 'select ma_journee()', ['ma_journee', 'arrivees_recentes', 'liste_demandes']],
    ['arrivees_recentes (P43)', 'P43', 'select arrivees_recentes()', ['arrivees_recentes']],
    ['poser_fuseau inchangé (P43)', 'P43', "select poser_fuseau('Europe/Paris')", ['poser_fuseau']]];
  for (const [nom, qui, sql, fns] of cas) {
    const r = { nouveau: [], ancien: [] };
    for (let i = 0; i < 12; i++) for (const v of ['nouveau', 'ancien']) {
      await c.query('begin');
      if (v === 'ancien') for (const f of fns) await c.query(anc(f));
      await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [JSON.stringify({ sub: ids[qui], role: 'authenticated' }), ids[qui]]);
      await c.query('set local role authenticated');
      const t0 = process.hrtime.bigint(); await c.query(sql); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      await c.query('rollback'); if (i >= 2) r[v].push(ms);
    }
    const med = (t) => { t.sort((a, b) => a - b); return Math.round(t[Math.floor(t.length / 2)] * 10) / 10; };
    console.log(`${nom} : avant ${med(r.ancien)} ms → après ${med(r.nouveau)} ms`);
  }
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
