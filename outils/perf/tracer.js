// Ouvre des écrans dans Chromium (390 px) sur MON front (3190) et compte les requêtes / octets / appels REST.
// BAC_URL=http://127.0.0.1:3190 node tracer.js [etiquette]
process.env.BAC_URL = process.env.BAC_URL || 'http://127.0.0.1:3190';
const P = require('/home/claude/acteurs/CAMPAGNE-PARCOURS/bac/outils/persona.js');
const fs = require('fs');
const ETIQ = process.argv[2] || 'avant';
const ecrans = [['P43', '/espace'], ['P43', '/espace#messages'], ['P05', '/admin'], ['P01', '/espace#messages']];
(async () => {
  const res = [];
  for (const [qui, chemin] of ecrans) {
    const nav = await P.navigateur(qui, { largeur: 390 });
    const page = nav.page; const reqs = [];
    const debut = Date.now();
    page.on('requestfinished', async (r) => {
      const t = r.timing(); let taille = 0;
      try { const s = await r.sizes(); taille = s.responseBodySize + s.responseHeadersSize; } catch (e) {}
      reqs.push({ u: r.url().replace(P.URL, ''), type: r.resourceType(), ms: Math.round(t.responseEnd), taille, a: Date.now() - debut });
    });
    await page.goto(P.URL + chemin, { waitUntil: 'networkidle', timeout: 90000 }).catch((e) => console.log('goto', e.message));
    await page.waitForTimeout(3000);
    const lcp = await page.evaluate(() => new Promise((ok) => { let v = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) v = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); setTimeout(() => ok(Math.round(v)), 500); }));
    const rest = reqs.filter((r) => r.u.startsWith('/rest/') || r.u.startsWith('/auth/') || r.u.startsWith('/storage/'));
    const js = reqs.filter((r) => r.type === 'script');
    const o = { qui, chemin, requetes: reqs.length, octets: reqs.reduce((s, r) => s + r.taille, 0), js: js.length, octets_js: js.reduce((s, r) => s + r.taille, 0),
      api: rest.length, lcp_ms: lcp, appels: rest.map((r) => `${r.ms}ms ${r.u.replace(/\?.*/, '')}`), polices: reqs.filter((r) => r.type === 'font').map((r) => r.u + ' ' + r.taille), images: reqs.filter((r) => r.type === 'image').map((r) => r.u.slice(0, 80) + ' ' + r.taille) };
    res.push(o);
    console.log(`\n== ${qui} ${chemin} : ${o.requetes} requêtes, ${Math.round(o.octets / 1024)} Ko (JS ${o.js} fichiers, ${Math.round(o.octets_js / 1024)} Ko), ${o.api} appels API, LCP ${lcp} ms`);
    for (const a of o.appels) console.log('   ', a);
    console.log('   polices:', o.polices.join(' | ')); console.log('   images:', o.images.join(' | '));
    await nav.fermer();
  }
  fs.writeFileSync(`/var/tmp/perf/trace-${ETIQ}.json`, JSON.stringify(res, null, 1));
  await P.finir();
})().catch((e) => { console.error(e); process.exit(1); });
