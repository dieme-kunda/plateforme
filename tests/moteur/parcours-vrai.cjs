// Parcours d'écran sur la VRAIE base du moteur (aucune interception) : base mf_moteur = production (chaîne du 30/12 + étape 4
// + 6c + paquet 5) + moteur_m1a + moteur_m0 + moteur_m1_donnees_test + moteur_m1 (fichiers figés du développeur SQL).
//   BAC_URL=http://127.0.0.1:3471 MF_LARGEUR=390 node tests/moteur/parcours-vrai.cjs
// L'heure est l'heure réelle (le moteur ne prend dk.horloge que pour la session postgres) : joué la nuit, il vérifie MD49 ;
// la réponse de 8 h est appliquée par moteur_tache() en session postgres, horloge à 8 h 05.
process.env.BAC_URL = process.env.BAC_URL || 'http://127.0.0.1:3471';
const fs = require('fs');
const { execFileSync } = require('child_process');
const P = require('/home/claude/acteurs/CAMPAGNE-PARCOURS/bac/outils/persona.js');
const URL = process.env.BAC_URL;
const L = Number(process.env.MF_LARGEUR || 390);
const CAP = '/home/claude/acteurs/CAMPAGNE-PARCOURS/captures/moteur-front/vraie-base';
fs.mkdirSync(CAP, { recursive: true });
const res = [];
const ok = (n, c, d = '') => { res.push(`${c ? 'OK ' : 'ÉCHEC'} ${n}${d ? ` : ${d}` : ''}`); if (!c) console.error('ÉCHEC', n, d); };
const sql = (q) => execFileSync('su', ['postgres', '-s', '/bin/bash', '-c', `psql -h /var/tmp/bac/sock -p 5970 -d ${process.env.MF_DB || 'mf_moteur'} -Atc "${q.replace(/"/g, '\\"')}"`]).toString().trim();
const vu = async (p, s, t = 8000) => { try { await p.waitForSelector(s, { state: 'visible', timeout: t }); return true; } catch (e) { return false; } };
const cap = async (p, n) => { await p.waitForTimeout(300); await p.screenshot({ path: `${CAP}/${n}-${L}.png`, fullPage: true }); };
const zlib = require('zlib');
function png() { const w = 40, h = 50, l = Buffer.alloc(1 + w * 3, 0xdd); l[0] = 0; const b = Buffer.concat(Array.from({ length: h }, () => l));
  const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  const crc = (x) => { let c = 0xffffffff; for (const o of x) c = t[(c ^ o) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const bl = (ty, d) => { const n = Buffer.alloc(4); n.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([n, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bl('IHDR', ih), bl('IDAT', zlib.deflateSync(b)), bl('IEND', Buffer.alloc(0))]); }
const PHOTO = { name: 'passeport_senegal_attestation.png', mimeType: 'image/png', buffer: png() };
const pause = (nav) => nav.ctx.addInitScript(() => { try { const j = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date()); localStorage.setItem('dk-etape-tel-plus-tard', j); localStorage.setItem('dk-etape-tel-plus-tard-n', '2'); } catch (e) {} });
async function nav(code) { const n = await P.navigateur(code, { largeur: L }); await pause(n); return n; }
async function repondre(p) {
  for (let i = 0; i < 6; i++) {
    if (!(await vu(p, '[data-ecran=question]', 2500))) return;
    const id = await p.getAttribute('[data-ecran=question]', 'data-question');
    if (await p.locator('.mt-choix button').count()) {
      await p.locator('.mt-choix button').first().click();
      if (await vu(p, '#mt-date', 800)) { await p.fill('#mt-date', '2027-01-20'); await p.click('text=Continuer'); }
      else { await p.waitForTimeout(300); if ((await p.getAttribute('[data-ecran=question]', 'data-question').catch(() => null)) === id && await p.locator('[data-ecran=question] .mt-pied .btn:not([disabled])').count()) await p.click('[data-ecran=question] .mt-pied .btn'); }
    } else { await p.fill('[data-ecran=question] textarea', 'Réponse'); await p.click('[data-ecran=question] .mt-pied .btn'); }
    await p.waitForTimeout(300);
  }
}
async function finir(p, photo) {
  if (await vu(p, '[data-ecran=piece]', 2500)) { if (photo) await p.setInputFiles('[data-ecran=piece] input[type=file]', PHOTO); await p.click('[data-ecran=piece] .mt-pied .btn'); }
  await vu(p, '[data-ecran=mots]'); await p.click('[data-ecran=mots] .mt-pied .btn');
  if (await vu(p, '[data-ecran=contact]', 2500)) await p.click('[data-ecran=contact] .mt-pied .btn');
  await vu(p, '[data-ecran=verifier]');
}

(async () => {
  const K = await P.connecter('P43');
  // Remise à blanc des demandes du moteur de ces personnes dans MA base (pour rejouer)
  sql(`delete from demandes where moteur = 2 and auteur_id in ('${K.id}', 'ba5e0000-0000-4000-8000-000000000062')`);
  const nuit = sql(`select (extract(hour from now() at time zone 'Europe/Paris') >= 21 or extract(hour from now() at time zone 'Europe/Paris') < 8)::text`) === 'true';
  ok(`heure de la base : ${nuit ? 'nuit' : 'jour'}`, true);
  const A = await nav('P43'); const p = A.page;
  try {
    // 1. Dépôt L1 avec photo
    await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
    await p.click('text=Faire une demande');
    ok('catalogue réel : pôles', await vu(p, '[data-ecran=poles]'));
    await cap(p, 'V01-poles');
    await p.click('[data-pole=solidarite]'); await p.click('[data-tuile=logement-trouver]'); await p.click('[data-choix="0"]');
    await repondre(p);
    ok('pièce du dépôt proposée', await vu(p, '[data-ecran=piece]'));
    await finir(p, true);
    await cap(p, 'V02-verifier');
    await p.click('[data-envoyer]');
    ok('L1 déposée par deposer_aide', await vu(p, '[data-ecran=envoyee]', 15000), await p.textContent('.mt-erreur').catch(() => ''));
    await cap(p, 'V03-envoyee');
    const d = sql(`select id||'|'||numero from demandes where moteur = 2 and auteur_id = '${K.id}' order by created_at desc limit 1`).split('|');
    ok('demande moteur = 2 en base', !!d[0], d[1]);
    const piece = sql(`select coalesce(ligne_id,'∅')||'|'||nom_fichier||'|'||chemin from demande_pieces where demande_id = '${d[0]}'`);
    ok('photo au nom de passeport : acceptée, rangée sur sa ligne, chemin opaque, nom de la ligne', /^attestation\|/.test(piece) && /^demandes\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.png$/.test(piece.split('|')[2]) && !/passeport|senegal/i.test(piece), piece);
    // 2. J1 dans le même fil (rouge, jamais différée)
    await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
    await p.click('text=Faire une demande'); await p.click('[data-pole=juridique]'); await p.click('[data-tuile=commissaire]');
    await repondre(p); await finir(p, false); await p.click('[data-envoyer]');
    ok('J1 déposée', await vu(p, '[data-ecran=envoyee]', 15000), await p.textContent('.mt-erreur').catch(() => ''));
    ok('J1 rejoint le fil', (await p.locator('[data-rejoint]').count()) === 1);
    ok('J1 rouge', (await p.getAttribute('[data-ecran=envoyee]', 'data-niveau')) === 'rouge');
    await cap(p, 'V04-j1-envoyee');
    await p.click('text=Voir ma demande');
    ok('suivi : deux cartes', await vu(p, '[data-aide=L1]') && (await p.locator('article[data-aide]').count()) === 2);
    await cap(p, 'V05-suivi');
    // 3. Équipe (P05, direction Solidarité) : J1 premier retour (rouge : part tout de suite), L1 composé (la nuit : programmé)
    const B = await nav('P05'); const q = B.page;
    await q.goto(`${URL}/admin#journee`, { waitUntil: 'networkidle' });
    ok('Ma journée : lignes du moteur', await vu(q, '[data-journee-moteur]'));
    await cap(q, 'V06-ma-journee');
    await q.goto(`${URL}/admin#demande/${d[1]}`, { waitUntil: 'networkidle' });
    ok('fiche équipe : onglets L1 et J1', await vu(q, '[data-onglet=L1]') && (await q.locator('[data-onglet=J1]').count()) === 1);
    await q.click('[data-onglet=J1]'); await q.click('[data-sous=repondre]');
    ok('J1 : réponses en relecture grisées', await vu(q, '[data-bloc-gris]'));
    await cap(q, 'V07-j1-grisees');
    await q.click('[data-sous=premier]'); await vu(q, '[data-premier-retour]');
    const demain = sql(`select to_char((now() at time zone 'Europe/Paris')::date + 1, 'YYYY-MM-DD')`);
    await q.fill('[data-jour-appel]', demain); await q.fill('input[placeholder="18 h"]', '10 h');
    if (await q.locator('[data-premier-message]').count()) await q.fill('[data-premier-message]', 'J’ai bien reçu votre courrier. Je vous appelle demain à 10 h pour le lire ensemble.');
    await cap(q, 'V08-j1-premier-retour');
    await q.click('[data-premier-retour] .btn:not(.o)'); await q.waitForTimeout(1500);
    const etatJ1 = sql(`select etat from demande_aides where demande_id = '${d[0]}' and fiche_cle = 'J1'`);
    ok('J1 rouge : le premier retour part tout de suite (« En cours »)', etatJ1 === 'en_cours', `${etatJ1} ${await q.textContent('[role=alert]').catch(() => '')}`);
    await q.click('[data-onglet=L1]'); await q.click('[data-sous=repondre]'); await vu(q, '[data-composer]');
    await q.locator('[data-bloc]').nth(1).locator('input[type=checkbox]').first().check();
    for (const i of await q.locator('[data-composer] [data-bloc] label.champ input:not([type=checkbox])').all()) await i.fill('lundi 11 janvier');
    await q.fill('[data-composer] [data-prochaine] input[aria-label="Ce qu’il faut faire"]', 'vous appeler');
    await q.click('[data-composer] [data-prochaine] button:has-text("Nous")');
    await q.fill('[data-composer] [data-prochaine] input[type=date]', demain);
    await q.click('[data-composer] .btn:not(.o):has-text("Envoyer")'); await q.waitForTimeout(1500);
    const err = await q.locator('[data-composer] [role=alert]').textContent().catch(() => '');
    if (nuit) {
      ok('MD49 : la nuit, la réponse L1 est programmée pour 8 h', await vu(q, '[data-differe]', 5000), err);
      ok('MD49 : rien n\'est encore dans le fil', sql(`select count(*) from demande_messages where demande_id = '${d[0]}' and genre = 'message' and aide_id = (select id from demande_aides where demande_id = '${d[0]}' and fiche_cle = 'L1')`) === '0');
      await cap(q, 'V09-l1-programmee');
      await q.goto(`${URL}/admin#journee`, { waitUntil: 'networkidle' });
      ok('Ma journée : « programmée »', await vu(q, '[data-ligne-journee=programmee]'));
      await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide=L1]');
      ok('famille avant 8 h : L1 toujours « Reçue »', (await p.textContent('[data-aide=L1] .mt-frise li.la')).includes('Reçue'));
      await cap(p, 'V10-famille-avant-8h');
      const h8 = sql(`select to_char((now() at time zone 'Europe/Paris')::date + case when extract(hour from now() at time zone 'Europe/Paris') >= 21 then 1 else 0 end, 'YYYY-MM-DD')`);
      try { execFileSync('su', ['postgres', '-s', '/bin/bash', '-c', `psql -h /var/tmp/bac/sock -p 5970 -d ${process.env.MF_DB || 'mf_moteur'} -v ON_ERROR_STOP=1 -c "set dk.horloge = '${h8} 08:05+01'; select public.moteur_tache();"`]); ok('moteur_tache à 8 h 05', true); }
      catch (e) { ok('moteur_tache à 8 h 05', false, String(e.stderr || e).slice(0, 200)); }
      await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide=L1]');
      ok('à 8 h : message et effets ensemble (L1 « En cours »)', (await p.textContent('[data-aide=L1] .mt-frise li.la')).includes('En cours'));
      await cap(p, 'V11-famille-a-8h');
    } else ok('de jour : réponse L1 envoyée', !err, err);
    // 3 bis. Relais (v3) : J1 est une aide du pôle Juridique dans un fil Solidarité ; l'équipe Juridique (P06) ne voit que J1
    const pole = sql(`select coalesce(pole_id,'') from demande_aides where demande_id = '${d[0]}' and fiche_cle = 'J1'`);
    const tache = sql(`select count(*) from accompagnement where aide_id = (select id from demande_aides where demande_id = '${d[0]}' and fiche_cle = 'J1') and type = 'relais'`);
    ok('relais : tâche ouverte pour le pôle de J1', tache !== '0', `pôle ${pole}, tâches ${tache}`);
    await q.goto(`${URL}/admin#demande/${d[1]}`, { waitUntil: 'networkidle' }); await vu(q, '[data-onglet=J1]');
    await q.click('[data-onglet=J1]');
    ok('fil : J1 marquée relais', await vu(q, '[data-relais-aide]', 4000));
    ok('C5 le pôle de l’aide sous son seul nom (« Juridique & droits »)', ((await q.textContent('[data-relais-aide]').catch(() => '')) || '').includes('Juridique & droits'));
    const R = await nav('P06'); const rr = R.page;
    await rr.goto(`${URL}/admin#journee`, { waitUntil: 'networkidle' });
    // Ma journée du pôle relais : une ligne seulement si l'aide attend ce pôle (rappeler, message de la famille, programmée)
    ok('relais : Ma journée du pôle Juridique s’ouvre', await vu(rr, '.bo-journee', 8000));
    await cap(rr, 'V08b-relais-ma-journee');
    await rr.goto(`${URL}/admin#demande/${d[1]}`, { waitUntil: 'networkidle' });
    ok('relais : vue « relais »', await vu(rr, '[data-vue-relais]', 8000));
    ok('relais : J1 seule, pas L1', (await rr.locator('[data-onglet=J1]').count()) === 1 && (await rr.locator('[data-onglet=L1]').count()) === 0);
    ok('relais : ni Terminer, ni Ajouter une aide', (await rr.locator('[data-sous=terminer]').count()) === 0 && (await rr.locator('[data-ajouter-aide]').count()) === 0);
    ok('C2 relais : téléphone et prénom de la personne', await vu(rr, '[data-appeler]', 5000) && (await rr.textContent('h1.mt-titre')).includes('Khady'));
    ok('C5 un seul nom de pôle dans la fiche', !(await rr.textContent('[data-fiche-moteur]')).includes('Protection des familles'));
    ok('relais : aucun message d’une autre aide', !((await rr.textContent('[data-aide-onglet=J1]').catch(() => '')) || '').includes('renouvellement'));
    await cap(rr, 'V08c-relais-fiche');
    await R.fermer();
    // 4. Famille : une seule carte, la réponse
    await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide]');
    ok('une seule carte à boutons visible', (await p.locator('[data-carte]').count()) <= 1);
    // 5. J1 → J2 sans chute visible
    const avant = Number(sql(`select pct from demande_aides where demande_id = '${d[0]}' and fiche_cle = 'J1'`));
    await q.goto(`${URL}/admin#demande/${d[1]}`, { waitUntil: 'networkidle' }); await vu(q, '[data-onglet=J1]');
    await q.click('[data-onglet=J1]'); await q.click('[data-ajouter-aide] summary');
    const passe = q.locator('[data-ajouter-aide] [data-passage=J2]').first();
    if (await passe.count()) {
      await passe.click(); await q.waitForTimeout(1500);
      const apres = sql(`select fiche_cle||':'||etat||':'||coalesce(issue,'')||':'||coalesce(pct::text,'') from demande_aides where demande_id = '${d[0]}' and fiche_cle in ('J1','J2') order by fiche_cle`);
      ok('J1 → J2 : J1 terminée en « suite », J2 ouverte', /J1:terminee:suite/.test(apres) && /J2:en_cours/.test(apres), apres + ' ' + (await q.locator('[data-ajouter-aide] [role=alert]').textContent().catch(() => '')));
      const pj2 = Number((apres.match(/J2:[a-z_]+::(\d+)/) || [])[1]);
      ok('J1 → J2 : pas de chute de barre', pj2 >= avant, `${avant} → ${pj2}`);
      // v4 : la famille a déjà donné son accord au pôle de J1 (elle l'a déposée) : le relais de J2 s'ouvre sans proposition
      ok('J1 → J2 : pas de proposition (accord déjà donné pour ce pôle)', sql(`select count(*) from demande_cartes where demande_id = '${d[0]}' and genre = 'relais'`) === '0');
      await cap(q, 'V12-j2');
      await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide]');
      ok('famille : J2 visible, J1 hors des cartes actives', (await p.locator('[data-aide=J2]').count()) === 1 && (await p.locator('article[data-aide=J1]:not([data-etat=terminee])').count()) === 0);
      await cap(p, 'V13-famille-j2');
    } else ok('passage J1 → J2 proposé', false, 'bouton absent');
    // C1 : « Terminer » montre exactement ce qui part (apercu_cloture), sans accolade
    await q.goto(`${URL}/admin#demande/${d[1]}`, { waitUntil: 'networkidle' }); await vu(q, '[data-onglet=L1]');
    await q.click('[data-onglet=L1]'); await q.click('[data-sous=terminer]'); await vu(q, '[data-terminer]');
    await q.click('[data-terminer] .mt-pilules button:has-text("Réglée")');
    await q.fill('[data-phrase-fin]', 'votre demande de logement social est enregistrée et à jour');
    await q.waitForTimeout(1500);
    const apercu = ((await q.textContent('[data-apercu-fin]').catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    ok('C1 aperçu sans accolade, rempli', apercu.length > 20 && !/[{}]/.test(apercu), apercu.slice(0, 80));
    await cap(q, 'V17-terminer-apercu');
    await q.click('[data-terminer] > .btn'); await q.waitForTimeout(1500);
    const envoye = sql(`select contenu from demande_messages where demande_id = '${d[0]}' and genre = 'fin' order by created_at desc limit 1`).replace(/\s+/g, ' ').trim();
    ok('C1 aperçu = message envoyé', !!envoye && envoye === apercu, `${envoye.slice(0, 60)} | ${apercu.slice(0, 60)}`);
    ok('C5 famille : un seul nom de pôle', await (async () => { await p.reload({ waitUntil: 'networkidle' }); return !(await p.textContent('body')).includes('Protection des familles'); })());
    ok('aucune erreur de page (famille)', !A.erreurs.filter((e) => !/favicon|Failed to load resource/.test(e)).length, A.erreurs.slice(0, 2).join(' | '));
    ok('aucune erreur de page (équipe)', !B.erreurs.filter((e) => !/favicon|Failed to load resource/.test(e)).length, B.erreurs.slice(0, 2).join(' | '));
    await B.fermer();
  } catch (e) { ok('déroulé', false, String(e.message || e).split('\n')[0]); await cap(p, 'V99-erreur').catch(() => {}); }
  await A.fermer();
  // 5 bis. C3 (v4) : L4 (Solidarité) → J2 (Juridique) : la famille n'a rien accordé à ce pôle ; proposition « D'accord / Pas maintenant »
  const M = await P.connecter('P44');
  sql(`delete from demandes where moteur = 2 and auteur_id = '${M.id}'`);
  const F2 = await nav('P44'); const f = F2.page; const B2 = await nav('P05'); const e2 = B2.page; const R2 = await nav('P06'); const g = R2.page;
  try {
    await f.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
    await f.click('text=Faire une demande'); await f.click('[data-pole=solidarite]'); await f.click('[data-tuile=logement-probleme]'); await f.click('[data-choix="0"]');
    await repondre(f); await finir(f, false); await f.click('[data-envoyer]');
    ok('C3 : L4 déposée', await vu(f, '[data-ecran=envoyee]', 15000), await f.textContent('.mt-erreur').catch(() => ''));
    const d2 = sql(`select id||'|'||numero from demandes where moteur = 2 and auteur_id = '${M.id}' order by created_at desc limit 1`).split('|');
    await e2.goto(`${URL}/admin#demande/${d2[1]}`, { waitUntil: 'networkidle' }); await vu(e2, '[data-onglet=L4]');
    await e2.click('[data-ajouter-aide] summary');
    await e2.locator('[data-ajouter-aide] [data-passage=J2]').first().click(); await e2.waitForTimeout(1500);
    await e2.reload({ waitUntil: 'networkidle' }); await vu(e2, '[data-onglet=J2]'); await e2.click('[data-onglet=J2]');
    ok('C3 équipe : « en attente de l’accord de la famille »', ((await e2.textContent('[data-relais-aide]').catch(() => '')) || '').includes('accord de la famille'));
    await cap(e2, 'V18-c3-equipe-attente-accord');
    await g.goto(`${URL}/admin#demande/${d2[1]}`, { waitUntil: 'networkidle' });
    ok('C3 : avant l’accord, le pôle Juridique n’a pas la vue relais', !(await vu(g, '[data-vue-relais]', 4000)));
    ok('jamais l’ancien écran pour une demande du moteur', (await g.locator('.fd-fiche').count()) === 0);
    await f.goto(`${URL}/espace#demandes/${d2[0]}`, { waitUntil: 'networkidle' }); await vu(f, '[data-aide]');
    ok('C3 famille : proposition en un geste (D’accord / Pas maintenant)', await vu(f, '[data-carte][data-genre=relais] button:has-text("accord")', 6000) && (await f.locator('[data-carte] button:has-text("Pas maintenant")').count()) === 1);
    await cap(f, 'V19-c3-famille-proposition');
    await f.click('[data-carte][data-genre=relais] button:has-text("accord")'); await f.waitForTimeout(1500);
    await g.goto(`${URL}/admin#demande/${d2[1]}`, { waitUntil: 'networkidle' }); await g.reload({ waitUntil: 'networkidle' });
    ok('C3 « D’accord » : le pôle Juridique ouvre J2 en relais', await vu(g, '[data-vue-relais]', 8000) && (await g.locator('[data-onglet=J2]').count()) === 1);
    ok('C2 relais : téléphone de la personne après l’accord', await vu(g, '[data-appeler]', 5000));
    await cap(g, 'V20-c3-relais-ouvert');
  } catch (e) { ok('C3', false, String(e.message || e).split('\n')[0]); }
  await F2.fermer(); await B2.fermer(); await R2.fermer();
  // 6. Sans carte : L5 ouverte, logement fermé ; décès : le formulaire du deuil
  const C = await nav('P62'); const r = C.page;
  try {
    await r.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
    await r.click('text=Une urgence : faire une demande'); await r.click('[data-pole=solidarite]');
    ok('sans carte : logement fermé, L5 ouverte', (await r.getAttribute('[data-tuile=logement-trouver]', 'aria-disabled')) === 'true' && (await r.getAttribute('[data-tuile=pas-de-toit]', 'aria-disabled')) === null);
    await cap(r, 'V14-sans-carte');
    await r.click('[data-tuile=pas-de-toit]'); await repondre(r); await finir(r, false); await r.click('[data-envoyer]');
    ok('L5 déposée sans carte (vraie base)', await vu(r, '[data-ecran=envoyee]', 15000), await r.textContent('.mt-erreur').catch(() => ''));
    await cap(r, 'V15-l5-envoyee');
    await r.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
    await r.click('.es-deces');
    ok('décès sans carte : le formulaire du deuil existant', await vu(r, 'text=Une personne de la maison vous rappelle', 6000));
    await cap(r, 'V16-deces');
  } catch (e) { ok('sans carte', false, String(e.message || e).split('\n')[0]); }
  await C.fermer();
  const t = res.join('\n'); fs.writeFileSync(`${CAP}/RESULTATS-VRAIE-BASE-${L}.txt`, `${new Date().toISOString()}\n${t}\n`); console.log(t);
  console.log(`${res.filter((x) => x.startsWith('OK')).length} OK, ${res.filter((x) => !x.startsWith('OK')).length} échec(s)`);
  process.exit(res.some((x) => !x.startsWith('OK')) ? 1 : 0);
})();
