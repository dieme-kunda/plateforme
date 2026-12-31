// Parcours d'écran, VRAIE base : la présidence répond à une demande d'un pôle dont elle n'est pas (décision du président du 31/12,
// lot presidence_partout). Aucune interception : passerelle du bac + PostgREST + base de production + presidence_partout.sql.
//   BAC_URL=http://127.0.0.1:3491 PP_DB=pp_front PP_LARGEUR=390 node tests/presidence-partout/parcours.cjs   (puis 1440)
// Personas : Khady P43 (famille), Ansoumana P01 (président, membre d'aucun pôle), Seynabou P20 (gouvernement hors présidence).
// Le script efface d'abord, DANS SA BASE SEULEMENT, les demandes du moteur de Khady.
process.env.BAC_URL = process.env.BAC_URL || 'http://127.0.0.1:3491';
const fs = require('fs');
const { execFileSync } = require('child_process');
const P = require('/home/claude/acteurs/CAMPAGNE-PARCOURS/bac/outils/persona.js');
const { chromium } = require('/home/claude/.npm-global/lib/node_modules/playwright');
const URL = process.env.BAC_URL;
const DB = process.env.PP_DB || 'pp_front';
const L = Number(process.env.PP_LARGEUR || 390);
const CAP = process.env.PP_CAPTURES || '/home/claude/acteurs/CAMPAGNE-PARCOURS/captures/presidence-partout';
fs.mkdirSync(CAP, { recursive: true });
const res = [];
const ok = (n, c, d = '') => { res.push(`${c ? 'OK   ' : 'ÉCHEC'} ${n}${d ? ` : ${String(d).slice(0, 220)}` : ''}`); if (!c) console.error('ÉCHEC', n, d); };
const sql = (q) => execFileSync('psql', ['-h', '/var/tmp/bac/sock', '-p', '5970', '-U', 'postgres', '-d', DB, '-XAtc', q]).toString().trim();
const vu = async (p, s, t = 8000) => { try { await p.waitForSelector(s, { state: 'visible', timeout: t }); return true; } catch (e) { return false; } };
const cap = async (p, n) => { await p.waitForTimeout(400); await p.screenshot({ path: `${CAP}/${n}-${L}.png`, fullPage: true }); };
const APP = L === 1440 ? { viewport: { width: 1440, height: 900 } }
  : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
let NAV;
async function nav(code) {
  const ctx = await NAV.newContext({ ...APP, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  await ctx.route((u) => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob'), (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(() => { try { localStorage.setItem('dk-install-masque', '1'); const j = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
    localStorage.setItem('dk-etape-tel-plus-tard', j); localStorage.setItem('dk-etape-tel-plus-tard-n', '2'); } catch (e) {} });
  const s = await P.session(code);
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), domain: '127.0.0.1', path: '/', sameSite: 'Lax' }]);
  const page = await ctx.newPage(); const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e).slice(0, 200)));
  return { page, ctx, erreurs };
}

(async () => {
  NAV = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const K = await P.connecter('P43'); const A = await P.connecter('P01');
  sql(`delete from demandes where moteur = 2 and auteur_id = '${K.id}'`);
  ok('le président n\'est membre d\'aucun pôle', sql(`select count(*) from pole_membres where profil_id = '${A.id}'`) === '0');
  const j1 = await K.rpc('deposer_aide', { p_tuile: 'commissaire', p_reponses: { q1: 'Cette semaine', q2: ['Payer une somme'], q3: 'Non' } });
  const numero = j1.numero; const dem = j1.demande_id;
  // la demande attend depuis trop longtemps : objectif dépassé (le pôle n'a pas répondu)
  sql(`update demande_aides set objectif_reponse_le = now() - interval '5 hours' where id = '${j1.aide_id}'`);
  ok('mise en place : J1 (pôle Juridique), objectif dépassé', !!numero && sql(`select pole_id from demandes where id = '${dem}'`) === 'juridique', numero);

  // 1. Ma journée du président : la demande du pôle Juridique, en tête, « en retard »
  const { page: a, erreurs } = await nav('P01');
  await a.goto(`${URL}/admin#journee`, { waitUntil: 'networkidle' });
  const ligne = await vu(a, '[data-journee-moteur] [data-ligne-journee]', 10000);
  const t1 = ligne ? await a.locator('[data-journee-moteur] [data-ligne-journee]').first().innerText() : '';
  ok('Ma journée (président) : la demande d\'un autre pôle en tête, avec son pôle et « en retard »', ligne && /Khady/.test(t1) && /pôle Juridique/.test(t1) && /en retard/.test(t1), t1);
  await cap(a, 'P1-ma-journee-president');

  // 2. La fiche : pas de lecture seule, le premier retour est là
  await a.locator('[data-journee-moteur] [data-ligne-journee]').first().click();
  ok('la fiche s\'ouvre en suivi (pas « Lecture seule »)', await vu(a, '[data-fiche-moteur]') && (await a.locator('[data-lecture-seule]').count()) === 0);
  ok('le téléphone de Khady est proposé au président', await vu(a, '[data-appeler]', 5000));
  await vu(a, '[data-premier-retour]', 8000);
  ok('le premier retour est proposé au président', (await a.locator('[data-premier-retour]').count()) === 1);
  const demain = sql(`select to_char((now() at time zone 'Europe/Paris')::date + 1, 'YYYY-MM-DD')`);
  await a.fill('[data-jour-appel]', demain); await a.fill('input[placeholder="18 h"]', '10 h');
  if (await a.locator('[data-premier-message]').count()) await a.fill('[data-premier-message]', 'J’ai bien reçu votre courrier. Je vous appelle demain à 10 h pour le lire ensemble.');
  const apercu = await a.locator('[data-apercu-message]').innerText().catch(() => '');
  ok('le message est signé au titre de la présidence', /présidence de Diémé Kunda/.test(apercu), apercu.slice(-120));
  await cap(a, 'P2-fiche-premier-retour-president');
  await a.click('[data-premier-retour] .btn:not(.o)'); await a.waitForTimeout(2000);
  const etat = sql(`select etat from demande_aides where id = '${j1.aide_id}'`);
  ok('le président répond : l\'aide passe « En cours »', etat === 'en_cours', `${etat} ${await a.locator('[role=alert]').first().textContent().catch(() => '')}`);
  await cap(a, 'P3-fiche-apres-envoi-president');
  ok('aucune erreur de page côté président', erreurs.length === 0, erreurs.join(' | '));

  // 3. La famille reçoit
  const e = await K.rpc('espace_moteur', { p_demande: dem });
  ok('la famille reçoit le message du président', JSON.stringify(e.messages || []).includes('présidence de Diémé Kunda'));
  const { page: f } = await nav('P43');
  await f.goto(`${URL}/espace#demandes/${dem}`, { waitUntil: 'networkidle' }); await vu(f, '[data-aide]', 10000);
  await f.waitForTimeout(800);
  ok('l\'espace de la famille montre le message', /présidence de Diémé Kunda/.test(await f.locator('body').innerText()));
  await cap(f, 'P4-famille-recoit');

  // 4. Le gouvernement hors présidence : toujours en lecture seule
  const { page: g } = await nav('P20');
  await g.goto(`${URL}/admin#demande/${numero}`, { waitUntil: 'networkidle' });
  ok('gouvernement hors présidence : toujours « Lecture seule »', await vu(g, '[data-lecture-seule]', 10000));
  await cap(g, 'P5-gouvernement-lecture-seule');

  await NAV.close();
  fs.writeFileSync(`${CAP}/resultats-${L}.txt`, res.join('\n') + '\n');
  console.log(res.join('\n'));
  process.exit(res.some((r) => r.startsWith('ÉCHEC')) ? 1 : 0);
})().catch(async (e) => { console.error(e); try { await NAV?.close(); } catch (x) {} console.log(res.join('\n')); process.exit(2); });
