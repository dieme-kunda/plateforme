// Parcours d'écran, VRAIE base : le pôle relais ouvre les pièces de SON aide après avoir signé l'engagement de confidentialité
// (décision du président du 31/12, lot coffre_relais). Aucune interception : passerelle du bac + PostgREST + base cr_front
// (production + moteur + moteur_coffre_relais.sql). Écrit AVANT le code de l'écran.
//   BAC_URL=http://127.0.0.1:3481 CR_DB=cr_front CR_LARGEUR=390 node tests/coffre-relais/parcours.cjs   (puis 1440)
// Personas : Khady P43 (famille), Fatoumata P05 (direction Solidarité : le fil), Nafi P35 (chargée Juridique : le pôle relais).
// Le script efface d'abord, DANS SA BASE SEULEMENT, les demandes du moteur de Khady et l'engagement de Nafi.
process.env.BAC_URL = process.env.BAC_URL || 'http://127.0.0.1:3481';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const P = require('/home/claude/acteurs/CAMPAGNE-PARCOURS/bac/outils/persona.js');
const URL = process.env.BAC_URL;
const DB = process.env.CR_DB || 'cr_front';
const L = Number(process.env.CR_LARGEUR || 390);
const CAP = process.env.CR_CAPTURES || '/home/claude/acteurs/CAMPAGNE-PARCOURS/captures/coffre-relais';
fs.mkdirSync(CAP, { recursive: true });
const res = [];
const ok = (n, c, d = '') => { res.push(`${c ? 'OK   ' : 'ÉCHEC'} ${n}${d ? ` : ${String(d).slice(0, 220)}` : ''}`); if (!c) console.error('ÉCHEC', n, d); };
const constat = (n, d) => res.push(`CONSTAT ${n} : ${d}`);
const sql = (q) => execFileSync('psql', ['-h', '/var/tmp/bac/sock', '-p', '5970', '-U', 'postgres', '-d', DB, '-XAtc', q]).toString().trim();
const vu = async (p, s, t = 8000) => { try { await p.waitForSelector(s, { state: 'visible', timeout: t }); return true; } catch (e) { return false; } };
const cap = async (p, n) => { await p.waitForTimeout(300); await p.screenshot({ path: `${CAP}/${n}-${L}.png`, fullPage: true }); };
const CLES = Object.fromEntries(fs.readFileSync('/home/claude/acteurs/CAMPAGNE-PARCOURS/bac/cles.env', 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
// petite image PNG (8 × 8, grise)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGO4c+cOVsQwlCQAvGmOcR2t1TcAAAAASUVORK5CYII=', 'base64');
const uuid = () => require('crypto').randomUUID();
async function deposerPiece(moi, dem, aide, ligne, nom) {
  const chemin = `demandes/${dem}/${uuid()}.png`;
  const r = await fetch(`${URL}/storage/v1/object/pieces/${chemin}`, { method: 'POST', headers: { apikey: CLES.BAC_ANON_KEY, Authorization: 'Bearer ' + moi.jeton, 'Content-Type': 'image/png' }, body: PNG });
  if (!r.ok) throw new Error('téléversement : ' + r.status + ' ' + (await r.text()));
  const l = await moi.post('demande_pieces', { demande_id: dem, aide_id: aide, ligne_id: ligne, chemin, nom_fichier: nom, nature: 'courrier', type_mime: 'image/png', taille: PNG.length }, 'id');
  return l[0].id;
}
// appel de la route serveur depuis la page (avec la session de la personne, comme l'écran)
const route = (p, piece, telecharger = false) => p.evaluate(async ([piece, telecharger]) => {
  const r = await fetch('/api/coffre/fichier', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ piece, telecharger }) });
  return { statut: r.status, corps: await r.json().catch(() => ({})) };
}, [piece, telecharger]);
// comme parcours-vrai : l'étape « téléphone » de l'accueil est remise à plus tard (sinon elle couvre l'écran)
const pause = (nav) => nav.ctx.addInitScript(() => { try { const j = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date()); localStorage.setItem('dk-etape-tel-plus-tard', j); localStorage.setItem('dk-etape-tel-plus-tard-n', '2'); } catch (e) {} });
async function nav(code) { const n = await P.navigateur(code, { largeur: L }); await pause(n); return n; }
async function fiche(p, numero) {
  await p.goto(`${URL}/admin#journee`, { waitUntil: 'networkidle' }); await vu(p, '.bo-journee', 8000);
  await p.goto(`${URL}/admin#demande/${numero}`, { waitUntil: 'networkidle' });
}
const lire = (p, url) => p.evaluate(async (u) => { const r = await fetch(u); return { statut: r.status, taille: (await r.arrayBuffer()).byteLength }; }, url);

(async () => {
  const K = await P.connecter('P43'); const F = await P.connecter('P05'); const N = await P.connecter('P35');
  sql(`delete from demandes where moteur = 2 and auteur_id = '${K.id}'`);
  sql(`delete from engagements_confidentialite where profil_id = '${N.id}'`);
  sql(`insert into engagements_confidentialite (profil_id, version, empreinte) values ('${F.id}', public._coffre_version(), 'test') on conflict do nothing`);
  // Mise en place par l'API : Khady dépose L1 puis J1 (même fil, relais Juridique ouvert par son dépôt), une pièce sur chaque aide
  const l1 = await K.rpc('deposer_aide', { p_tuile: 'logement-trouver', p_choix_tri: 0, p_reponses: { q1: 'Non, jamais', q2: 'Hébergé chez quelqu\'un' } });
  const j1 = await K.rpc('deposer_aide', { p_tuile: 'commissaire', p_reponses: { q1: 'Cette semaine', q2: ['Payer une somme'], q3: 'Non' } });
  const dem = l1.demande_id; const numero = l1.numero;
  const pJ1 = await deposerPiece(K, dem, j1.aide_id, j1.depot_ligne, 'Courrier du commissaire');
  const pL1 = await deposerPiece(K, dem, l1.aide_id, l1.depot_ligne, 'Attestation');
  ok('mise en place : J1 rejoint le fil, relais Juridique ouvert, deux pièces', j1.rejoint === true && !!pJ1 && !!pL1
    && sql(`select count(*) from accompagnement where aide_id = '${j1.aide_id}' and type = 'relais' and etat = 'a_faire'`) === '1', numero);
  const journal = () => Number(sql(`select count(*) from coffre_journal where piece_id = '${pJ1}' and acteur_id = '${N.id}'`));

  const A = await nav('P35'); const p = A.page;
  const erreurs = []; p.on('pageerror', (e) => erreurs.push(String(e)));
  let url = null;
  try {
    // 1. Vue relais, pas encore d'engagement : une phrase claire et l'engagement à signer, aucun bouton « Voir »
    await fiche(p, numero);
    ok('Nafi ouvre la fiche en vue relais', await vu(p, '[data-vue-relais]', 15000));
    await p.click('[data-sous=dossier]');
    ok('Dossier : la ligne reçue de J1 est là', await vu(p, '[data-ligne-equipe=acte][data-etat=recue]'));
    ok('pas signé : une phrase claire et l\'engagement à signer', await vu(p, '[data-engagement-relais]', 5000),
      (await p.textContent('[data-dossier-equipe]').catch(() => '')).slice(0, 200));
    ok('pas signé : aucun bouton « Voir » ni « Télécharger »', (await p.locator('[data-dossier-equipe] button:has-text("Voir"), [data-dossier-equipe] button:has-text("Télécharger")').count()) === 0);
    await cap(p, 'R01-relais-engagement');
    const r0 = await route(p, pJ1);
    ok('/api/coffre/fichier sans engagement : refus (403, il faut signer)', r0.statut === 403 && /engagement/i.test(r0.corps.erreur || ''), JSON.stringify(r0));
    ok('sans engagement : rien au journal', journal() === 0);
    // 2. Nafi signe l'engagement (le même panneau que le coffre) : les boutons apparaissent
    if (await vu(p, '[data-engagement-relais]', 1000)) {
      await p.check('[data-engagement-relais] input[type=checkbox]');
      await p.click('[data-engagement-relais] button:has-text("Je signe")');
    }
    ok('signé : « Voir » et « Télécharger » sur la pièce de J1', await vu(p, '[data-ligne-equipe=acte] button:has-text("Voir")', 10000));
    ok('engagement enregistré en base', sql(`select count(*) from engagements_confidentialite where profil_id = '${N.id}'`) === '1');
    await cap(p, 'R02-relais-signe');
    const [fen] = await Promise.all([p.waitForEvent('popup', { timeout: 10000 }).catch(() => null), p.click('[data-ligne-equipe=acte] button:has-text("Voir")')]);
    // la fenêtre s'ouvre tout de suite (vide, pour ne pas être bloquée), puis reçoit le lien signé quand la route a répondu
    if (fen) await fen.waitForURL(/\/storage\/v1\/object\/sign\//, { timeout: 15000 }).catch(() => {});
    ok('« Voir » ouvre la pièce par un lien signé (route serveur)', !!fen && /\/storage\/v1\/object\/sign\/pieces\/demandes\//.test(fen.url()), fen ? fen.url().slice(0, 120) : 'pas de fenêtre');
    if (fen) await fen.close();
    ok('l\'ouverture est notée au journal du coffre (Nafi, cette pièce)', journal() >= 1, String(journal()));
    const r1 = await route(p, pJ1);
    url = r1.corps.url || null;
    ok('/api/coffre/fichier signé : lien rendu', r1.statut === 200 && !!url, JSON.stringify(r1).slice(0, 160));
    if (url) { const f = await lire(p, url); ok('le lien rend le fichier', f.statut === 200 && f.taille === PNG.length, JSON.stringify(f)); }
    const r2 = await route(p, pL1);
    ok('/api/coffre/fichier : la pièce de L1 (autre aide du fil) reste refusée', r2.statut === 403, JSON.stringify(r2));
    ok('noms opaques : chemin demandes/<id>/<uuid>.png, aucun nom d\'origine dans le chemin',
      /^demandes\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.png$/.test(sql(`select chemin from demande_pieces where id = '${pJ1}'`)));
    const fam = await K.rpc('coffre_contenu', { p_demande: dem });
    ok('la famille voit que Nafi a ouvert sa pièce', (fam.journal || []).some((j) => j.qui === 'Nafi' && j.action === 'ouverture'), JSON.stringify(fam.journal || []).slice(0, 160));
    ok('aucune erreur de page (vue relais)', erreurs.length === 0, erreurs.join(' | '));
  } catch (e) { ok('parcours relais sans exception', false, e.stack); }

  // 3. L'accompagnement du fil (direction Solidarité) : « Voir » sur la pièce de L1 (la base ne donne pas piece_id : défaut trouvé)
  const B = await nav('P05'); const q = B.page;
  try {
    await fiche(q, numero);
    await vu(q, '[data-onglet=L1]', 15000); await q.click('[data-onglet=L1]'); await q.click('[data-sous=dossier]');
    ok('fil (direction) : « Voir » sur la pièce reçue de L1', await vu(q, '[data-ligne-equipe=attestation] button:has-text("Voir")', 8000));
    await cap(q, 'R03-fil-dossier');
  } catch (e) { ok('parcours fil sans exception', false, e.stack); }
  await B.fermer();

  // 4. Fin du relais : l'accompagnement du fil termine J1 ; plus rien pour le pôle relais
  try {
    const fin = await F.rpc('cloturer_aide', { p_aide: j1.aide_id, p_issue: 'confiee', p_phrase: 'Le dossier est confié à Maître Afula' });
    ok('J1 terminée par le fil : tâche de relais fermée', !!fin && sql(`select count(*) from accompagnement where aide_id = '${j1.aide_id}' and type = 'relais' and etat = 'a_faire'`) === '0');
    const r3 = await route(p, pJ1);
    ok('après la fin du relais : /api/coffre/fichier refuse (403)', r3.statut === 403, JSON.stringify(r3));
    await fiche(p, numero); await p.waitForTimeout(1500);
    ok('après la fin du relais : plus de vue relais', (await p.locator('[data-vue-relais]').count()) === 0);
    await cap(p, 'R04-relais-ferme');
    // Réutilisation d'un lien signé obtenu AVANT la fin : le stockage ne révoque pas un lien signé ; la route le demande pour 60 s.
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'api', 'coffre', 'fichier', 'route.ts'), 'utf8');
    ok('la route signe pour 60 secondes seulement (borne de réutilisation d\'un lien déjà donné)', /createSignedUrl\(chemin, 60[,)]/.test(src));
    if (url) { const f = await lire(p, url); constat('lien signé avant la fin, relu après', `statut ${f.statut} (la passerelle du bac signe pour 3 600 s et ignore la durée demandée ; Supabase applique les 60 s demandées par la route)`); }
  } catch (e) { ok('fin du relais sans exception', false, e.stack); }
  await A.fermer();
  const out = `Parcours coffre-relais, largeur ${L}, base ${DB}, ${new Date().toISOString()}\n${res.join('\n')}\n`;
  fs.writeFileSync(`${CAP}/RESULTATS-${L}.txt`, out); console.log(out);
  const ko = res.filter((x) => x.startsWith('ÉCHEC')).length;
  console.log(`${res.filter((x) => x.startsWith('OK')).length} OK, ${ko} ÉCHEC`);
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
