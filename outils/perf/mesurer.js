// Banc de mesure SQL des RPC sur la COPIE perf_charge (jamais bac).
// node mesurer.js [etiquette] [N]   → /var/tmp/perf/mesures-<etiquette>.json
const { Client } = require('/var/tmp/perf/npm/node_modules/pg');
const fs = require('fs');
const ETIQ = process.argv[2] || 'avant'; const N = Number(process.argv[3] || 15);
const DB = process.env.PERF_DB || 'perf_charge';
if (DB === 'bac' || DB.startsWith('bac_')) { console.error('refus : base bac'); process.exit(1); }

(async () => {
  const c = new Client({ host: '/var/tmp/bac/sock', port: 5970, user: 'postgres', database: DB });
  await c.connect();
  const q = async (s, p) => (await c.query(s, p)).rows;
  const ids = Object.fromEntries((await q(`select persona, user_id from bac.comptes where persona in ('P01','P05','P07','P20','P35','P43','P28')`)).map((r) => [r.persona, r.user_id]));
  const lambda = (await q(`select p.id from profils p where p.role='membre' and p.charte_signee_le is not null and p.email like 'k2.%' order by p.id limit 1`))[0].id;
  ids.M = lambda;
  const dem = (await q(`select d.id, d.auteur_id from demandes d where d.statut <> 'close' and d.auteur_id = $1 limit 1`, [ids.P43]))[0]
           || (await q(`select id, auteur_id from demandes where statut <> 'close' order by created_at desc limit 1`))[0];
  const demP05 = (await q(`select d.id from demandes d where d.statut <> 'close' and d.pole_id = 'solidarite' and d.numero like 'DOS-C%' order by created_at desc limit 1`))[0]
              || (await q(`select d.id from demandes d where d.referent_id = $1 limit 1`, [ids.P05]))[0];
  const ev = (await q(`select id from evenements where titre ilike '%forum%' order by debut desc limit 1`))[0];
  const billet = (await q(`select code from inscriptions where evenement_id = $1 and annulee_le is null limit 1 offset 200`, [ev.id]))[0];
  const canal = (await q(`select m.canal_id from canal_membres m join canaux k on k.id=m.canal_id where m.profil_id=$1 and k.type='groupe' limit 1`, [ids.P43]))[0];
  const cas = [
    // [nom, persona, sql, args]
    ['mes_acces', 'P43', 'select mes_acces()'],
    ['ma_lignee', 'P43', 'select * from ma_lignee()'],
    ['messages_non_lus (membre P43)', 'P43', 'select messages_non_lus()'],
    ['messages_non_lus (président P01)', 'P01', 'select messages_non_lus()'],
    ['mes_conversations (P43)', 'P43', 'select * from mes_conversations()'],
    ['mes_conversations (P01)', 'P01', 'select * from mes_conversations()'],
    ['notifications_non_lues', 'P43', 'select notifications_non_lues()'],
    ['mes_notifications', 'P43', 'select * from mes_notifications(50)'],
    ['messages d’un fil (200)', 'P43', `select * from messages where canal_id = '${canal.canal_id}' order by created_at desc limit 200`],
    ['mes_demandes_qui_agit', 'P43', 'select * from mes_demandes_qui_agit()'],
    ['mes_proches_suivis', 'P43', 'select * from mes_proches_suivis()'],
    ['mon_rappel_carte', 'P43', 'select mon_rappel_carte()'],
    ['mon_profil_accompagnateur', 'P43', 'select * from mon_profil_accompagnateur()'],
    ['sorties_a_accompagner', 'P43', 'select * from sorties_a_accompagner()'],
    ['actualites', 'P43', 'select * from actualites(40)'],
    ['pour_moi', 'P43', 'select * from pour_moi(20)'],
    ['ma_journee (P05 Solidarité)', 'P05', 'select ma_journee()'],
    ['ma_journee (P01 président)', 'P01', 'select ma_journee()'],
    ['liste_demandes a_moi (P05)', 'P05', "select liste_demandes('a_moi','{}')"],
    ['liste_demandes toutes (P01)', 'P01', "select liste_demandes('toutes','{}')"],
    ['espace_demande (P05)', 'P05', `select espace_demande('${demP05 && demP05.id}')`],
    ['suivi_demande (famille)', 'AUT', `select suivi_demande('${dem.id}')`],
    ['repertoire', 'P43', 'select * from repertoire()'],
    ['repertoire « Diémé »', 'P43', "select * from repertoire('Diémé')"],
    ['arbre (fromager)', 'P43', 'select arbre()'],
    ['ma_fiche_famille', 'P43', 'select ma_fiche_famille()'],
    ['finances_tableau (P20)', 'P20', "select finances_tableau('2026-01-01','2026-12-31')"],
    ['rapport_ag (P20)', 'P20', "select rapport_ag('2026-10-04','2026-12-31')"],
    ['arrivees_recentes (P01)', 'P01', 'select * from arrivees_recentes()'],
    ['fiche_scan (forum)', 'P01', `select fiche_scan('${billet.code}')`],
    ['taches_communication (P30)', 'P01', 'select taches_communication()'],
    ['mot du jour (mots_joola sous RLS)', 'P43', 'select count(*) from mots_joola where publie'],
    ['presence_contacts', 'P43', 'select * from presence_contacts()'],
    ['je_suis_la (écriture)', 'P43', 'select je_suis_la()'],
    ['poser_fuseau (écriture)', 'P43', "select poser_fuseau('Africa/Dakar')"],
    ['marquer_canal_lu (écriture)', 'P43', `select marquer_canal_lu('${canal.canal_id}')`],
    ['envoyer un message (insert)', 'P43', `insert into messages (canal_id, contenu) values ('${canal.canal_id}', 'Bonjour, test de charge')`],
    ['scanner un billet (forum)', 'P01', `select scanner_evenement('${ev.id}', '${billet.code}')`],
    ['mes_a_traiter (P05)', 'P05', 'select mes_a_traiter()'],
    ['liste_membres_bo (P05)', 'P05', 'select liste_membres_bo()'],
  ];
  const out = [];
  for (const [nom, qui, sql] of cas) {
    const uid = qui === 'AUT' ? dem.auteur_id : ids[qui];
    const t = []; let err = null; let fn = [];
    for (let i = 0; i < N + 2; i++) {
      await c.query('begin');
      if (i === N + 1) await c.query(`create temp table if not exists _f0 as select funcname, calls, self_time from pg_stat_xact_user_functions limit 0; truncate _f0; insert into _f0 select funcname, calls, self_time from pg_stat_xact_user_functions`);
      await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' }), uid]);
      await c.query('set local role authenticated');
      const t0 = process.hrtime.bigint();
      try { await c.query(sql); } catch (e) { err = e.message.slice(0, 160); }
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      if (i === N + 1) { await c.query('reset role'); fn = (await c.query(`select f.funcname, f.calls - coalesce(z.calls,0) calls, round((f.self_time - coalesce(z.self_time,0))::numeric,1) self from pg_stat_xact_user_functions f left join _f0 z on z.funcname = f.funcname where f.calls - coalesce(z.calls,0) > 0 order by 3 desc limit 6`)).rows; }
      await c.query('rollback');
      if (err) break;
      if (i >= 2) t.push(ms);
    }
    t.sort((a, b) => a - b);
    const p = (x) => t.length ? Math.round(t[Math.min(t.length - 1, Math.floor(x * t.length))] * 10) / 10 : null;
    const r = { nom, qui, p50: p(0.5), p95: p(0.95), err, fonctions: fn.map((f) => `${f.funcname}×${f.calls} (${f.self} ms)`).join(', ') };
    out.push(r); console.log(`${(r.p50 ?? '-').toString().padStart(8)} ${(r.p95 ?? '-').toString().padStart(8)}  ${nom}${err ? '  ERREUR ' + err : ''}`);
    if (process.env.FN) console.log('           ', r.fonctions);
  }
  fs.writeFileSync(`/var/tmp/perf/mesures-${ETIQ}.json`, JSON.stringify(out, null, 1));
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
