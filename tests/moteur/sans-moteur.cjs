// Ordre de mise en ligne (VERIF-MOTEUR-2) : le nouveau front sur une base SANS moteur, puis avec M0 seul (sans M1).
// Dans les deux cas : l'ancien formulaire de demande, jamais l'écran du moteur (ni à moitié).
//   BAC_URL=http://127.0.0.1:3471 MF_CAS=sans|m0 MF_LARGEUR=390 node tests/moteur/sans-moteur.cjs
process.env.BAC_URL = process.env.BAC_URL || 'http://127.0.0.1:3471';
const fs = require('fs');
const P = require('/home/claude/acteurs/CAMPAGNE-PARCOURS/bac/outils/persona.js');
const URL = process.env.BAC_URL; const L = Number(process.env.MF_LARGEUR || 390); const CAS = process.env.MF_CAS || 'sans';
const CAP = '/home/claude/acteurs/CAMPAGNE-PARCOURS/captures/moteur-front/ordre-mise-en-ligne'; fs.mkdirSync(CAP, { recursive: true });
const res = []; const ok = (n, c, d = '') => { res.push(`${c ? 'OK ' : 'ÉCHEC'} ${CAS} ${L} · ${n}${d ? ` : ${d}` : ''}`); };
const vu = async (p, s, t = 6000) => { try { await p.waitForSelector(s, { state: 'visible', timeout: t }); return true; } catch (e) { return false; } };
(async () => {
  const n = await P.navigateur('P43', { largeur: L });
  await n.ctx.addInitScript(() => { try { const j = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date()); localStorage.setItem('dk-etape-tel-plus-tard', j); localStorage.setItem('dk-etape-tel-plus-tard-n', '2'); } catch (e) {} });
  const p = n.page; const appels = [];
  p.on('request', (r) => { const m = r.url().match(/\/rpc\/([a-z_]+)/); if (m) appels.push(m[1]); });
  try {
    await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
    ok('la liste des demandes s’affiche', await vu(p, 'text=Faire une demande'));
    await p.click('text=Faire une demande');
    await p.waitForTimeout(1500);
    ok('jamais l’écran du moteur', (await p.locator('[data-ecran], .mt-depot').count()) === 0);
    ok('l’ancien formulaire s’ouvre', await vu(p, '.es-assistant, .es-pile h2'));
    ok('deposer_aide n’est jamais appelé', !appels.includes('deposer_aide'));
    await p.screenshot({ path: `${CAP}/${CAS}-formulaire-${L}.png`, fullPage: true });
    ok('aucune erreur de page', !n.erreurs.filter((e) => !/Failed to load resource/.test(e)).length, n.erreurs.slice(0, 2).join(' | '));
  } catch (e) { ok('déroulé', false, String(e.message || e).split('\n')[0]); }
  await n.fermer();
  const t = res.join('\n'); fs.writeFileSync(`${CAP}/RESULTATS-${CAS}-${L}.txt`, `${new Date().toISOString()}\n${t}\n`); console.log(t);
  process.exit(res.some((x) => !x.startsWith('OK')) ? 1 : 0);
})();
