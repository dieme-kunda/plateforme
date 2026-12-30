// Équivalence avant/après : mêmes réponses dans perf_old (définitions d'origine) et perf_charge (perf.sql), mêmes données.
const { Client } = require('/var/tmp/perf/npm/node_modules/pg');
(async () => {
  const A = new Client({ host: '/var/tmp/bac/sock', port: 5970, user: 'postgres', database: 'perf_old' });
  const B = new Client({ host: '/var/tmp/bac/sock', port: 5970, user: 'postgres', database: 'perf_charge' });
  await A.connect(); await B.connect();
  const users = (await A.query(`(select id from profils where role <> 'membre')
     union (select id from profils where date_naissance > current_date - interval '18 years' order by md5(id::text) limit 5)
     union (select id from profils where charte_signee_le is null limit 3)
     union (select user_id from bac.comptes where persona in ('P05','P06','P07','P10','P14','P19','P28','P30','P35','P37','P43','P49','P65'))
     union (select id from profils where email like 'k3.%' order by md5(id::text) limit 8)
     union (select auteur_id from demandes where statut <> 'close' and auteur_id is not null order by md5(id::text) limit 6)
     union (select profil_id from suivi_referents limit 4)`)).rows.map((r) => r.id);
  const tables = (await A.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and has_table_privilege('authenticated', c.oid, 'select') order by 1`)).rows.map((r) => r.relname);
  const reqs = [
    ['mes_conversations', `select md5(coalesce(jsonb_agg(to_jsonb(x) order by x.id)::text,'')) v from mes_conversations() x`],
    ['messages_non_lus', `select messages_non_lus()::text v`],
    ['arrivees_recentes', `select md5(arrivees_recentes()::text) v`],
    ['mes_demandes_qui_agit', `select md5(mes_demandes_qui_agit()::text) v`],
    ['ma_journee', `select md5(ma_journee()::text) v`, true],
    ...['a_moi', 'mon_pole', 'a_prendre', 'toutes', 'terminees', 'en_attente'].map((v) => [`liste_demandes ${v}`, `select md5(liste_demandes('${v}','{}')::text) v`, true]),
    ['RLS (comptes par table)', `select md5(string_agg(t || ':' || n, ',')) v from (values ${tables.map((t) => `('${t}', (select count(*) from public.${t}))`).join(',')}) z(t, n)`],
  ];
  const ecarts = {}; const vus = {};
  const lire = async (c, uid, sql, tol) => {
    await c.query('begin');
    await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' }), uid]);
    await c.query('set local role authenticated');
    let v; try { v = (await c.query(sql)).rows[0].v; } catch (e) { v = 'ERREUR ' + e.message.replace(/\s+/g, ' ').slice(0, 60); }
    await c.query('rollback'); return v;
  };
  const rlsUsers = new Set(users.filter((_, i) => i % 9 === 0));
  for (const uid of users) for (const [nom, sql] of reqs) {
    if (nom.startsWith('RLS') && !rlsUsers.has(uid)) continue;
    const [a, b] = [await lire(A, uid, sql), await lire(B, uid, sql)];
    vus[nom] = (vus[nom] || 0) + 1;
    if (a !== b) { (ecarts[nom] = ecarts[nom] || []).push(`${uid} ${a} ≠ ${b}`); }
  }
  console.log(`${users.length} personnes (RLS : ${rlsUsers.size}), ${tables.length} tables RLS`);
  for (const [nom] of reqs) console.log(`${ecarts[nom] ? 'ÉCART' : 'identique'}  ${nom} (${vus[nom]} comparaisons)${ecarts[nom] ? '\n   ' + ecarts[nom].slice(0, 4).join('\n   ') : ''}`);
  await A.end(); await B.end();
})().catch((e) => { console.error(e); process.exit(1); });
