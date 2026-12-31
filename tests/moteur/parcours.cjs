// Parcours d'écran du moteur des demandes (§ 6.2 M2 et M3), joués en 390 et 1440 px dans le bac à sable du lot.
//   BAC_URL=http://127.0.0.1:3471 node tests/moteur/parcours.cjs [nom du parcours…]
// Données : le faux moteur (tests/moteur/faux-moteur.cjs), isolé ici, avec les vraies fiches YAML du catalogue. Une fois la base
// du développeur SQL livrée, ces mêmes parcours se rejouent sans le faux moteur (MF_VRAIE_BASE=1 : aucune interception).
process.env.BAC_URL = process.env.BAC_URL || 'http://127.0.0.1:3471';
const fs = require('fs');
const zlib = require('zlib');
const P = require('/home/claude/acteurs/CAMPAGNE-PARCOURS/bac/outils/persona.js');
const F = require('./faux-moteur.cjs');
const URL = process.env.BAC_URL;
const CAP = '/home/claude/acteurs/CAMPAGNE-PARCOURS/captures/moteur-front';
fs.mkdirSync(CAP, { recursive: true });
const LARGEURS = (process.env.MF_LARGEURS || '390,1440').split(',').map(Number);
const resultats = [];
const ok = (nom, cond, detail = '') => { resultats.push(`${cond ? 'OK ' : 'ÉCHEC'} ${nom}${detail ? ` : ${detail}` : ''}`); if (!cond) console.error('ÉCHEC', nom, detail); };

// Une petite image PNG valide (une « photo » de papier), fabriquée ici
function png() {
  const w = 60, h = 80, ligne = Buffer.alloc(1 + w * 3, 0xee); ligne[0] = 0;
  const brut = Buffer.concat(Array.from({ length: h }, () => ligne));
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const o of b) x = t[(x ^ o) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const bloc = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', ihdr), bloc('IDAT', zlib.deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]);
}
const PHOTO = { name: 'photo-attestation.png', mimeType: 'image/png', buffer: png() };

async function cap(page, nom, largeur) { await page.waitForTimeout(250); await page.screenshot({ path: `${CAP}/${nom}-${largeur}.png`, fullPage: true }); }
const vu = async (page, sel, t = 8000) => { try { await page.waitForSelector(sel, { state: 'visible', timeout: t }); return true; } catch (e) { return false; } };
// L'étape « téléphone » (ajouter à l'écran d'accueil, notifications) est mise en pause, comme après « Plus tard »
const sansEtapeTel = (nav) => nav.ctx.addInitScript(() => { try { const j = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date()); localStorage.setItem('dk-etape-tel-plus-tard', j); localStorage.setItem('dk-etape-tel-plus-tard-n', '2'); } catch (e) {} });
// Navigateurs ouverts par le parcours en cours : fermés à la fin de chaque parcours, même s'il échoue (sinon les places partagées
// de navigateur restent prises et le parcours suivant attend)
const OUVERTS = [];
async function famille(code, m, largeur) {
  const nav = await P.navigateur(code, { largeur }); OUVERTS.push(nav);
  await sansEtapeTel(nav);
  if (!process.env.MF_VRAIE_BASE) await F.installer(nav.ctx, m, { cote: 'famille' });
  return nav;
}
async function equipe(code, m, largeur) {
  const nav = await P.navigateur(code, { largeur }); OUVERTS.push(nav);
  await sansEtapeTel(nav);
  if (!process.env.MF_VRAIE_BASE) await F.installer(nav.ctx, m, { cote: 'equipe', equipe: { id: (await P.connecter(code)).id, prenom: 'Fatoumata' } });
  return nav;
}
/** Répond aux questions une par une : le choix donné pour l'id, sinon le premier ; « {date} » → une date. */
async function repondre(page, choix = {}) {
  for (let i = 0; i < 6; i++) {
    if (!(await vu(page, '[data-ecran=question]', 2500))) return;
    const id = await page.getAttribute('[data-ecran=question]', 'data-question');
    const bouton = choix[id] ? page.locator('.mt-choix button', { hasText: choix[id] }).first() : page.locator('.mt-choix button').first();
    if (await page.locator('.mt-choix button').count()) {
      await bouton.click();
      if (await vu(page, '#mt-date', 800)) { await page.fill('#mt-date', '2027-01-20'); await page.click('text=Continuer'); }
      else { await page.waitForTimeout(300); if ((await page.getAttribute('[data-ecran=question]', 'data-question').catch(() => null)) === id && await page.locator('[data-ecran=question] .mt-pied .btn:not([disabled])').count()) await page.click('[data-ecran=question] .mt-pied .btn'); } // plusieurs réponses
    } else { await page.fill('[data-ecran=question] textarea', 'Réponse de test'); await page.click('[data-ecran=question] .mt-pied .btn'); }
    await page.waitForTimeout(200);
  }
}
/** Coche la première réponse prête et remplit ses champs à compléter. */
async function cocherPremierBloc(q) {
  await q.locator('[data-bloc]').first().locator('input[type=checkbox]').first().check({ timeout: 8000 });
  const lignes = q.locator('[data-composer] [data-lignes-manque] input[type=checkbox]');
  if (await lignes.count()) await lignes.first().check();
  for (const inp of await q.locator('[data-composer] [data-bloc] label.champ input:not([type=checkbox])').all()) await inp.fill('lundi 11 janvier');
  for (const inp of await q.locator('[data-composer] [data-champ-prochaine] input').all()) await inp.fill('10 h');
}
async function finirDepot(page, { photo = false, mots = '' } = {}) {
  if (await vu(page, '[data-ecran=piece]', 2500)) {
    if (photo) await page.setInputFiles('[data-ecran=piece] input[type=file]', PHOTO);
    await page.click('[data-ecran=piece] .mt-pied .btn');
  }
  await vu(page, '[data-ecran=mots]');
  if (mots) await page.fill('[data-ecran=mots] textarea', mots);
  await page.click('[data-ecran=mots] .mt-pied .btn');
  if (await vu(page, '[data-ecran=contact]', 2500)) {
    if (!(await page.locator('[data-ecran=contact] .mt-carte p b').count())) await page.fill('[data-ecran=contact] input', '06 12 34 56 78');
    await page.click('[data-ecran=contact] .mt-pied .btn');
  }
  await vu(page, '[data-ecran=verifier]');
}

/* =============================================================== L1 : les étapes du prototype, famille et équipe */
async function parcoursL1(largeur) {
  const fam = await P.connecter('P43');
  const m = F.monde({ carte: true, heure: 14, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P43', m, largeur);
  const p = A.page;
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Faire une demande');
  ok(`L1 ${largeur} · pôles visibles`, await vu(p, '[data-ecran=poles]'));
  ok(`L1 ${largeur} · numéros d'urgence visibles avant les pôles`, await vu(p, '[data-ecran=poles] .mt-numeros a, [data-ecran=poles] .es-urgence a'));
  await cap(p, 'L1-01-poles', largeur);
  await p.click('[data-pole=solidarite]');
  await vu(p, '[data-ecran=tuiles]');
  ok(`L1 ${largeur} · le logement est au pôle Solidarité`, await p.locator('[data-tuile=logement-trouver]').count() === 1);
  ok(`L1 ${largeur} · le décès est une tuile du pôle Solidarité`, await p.locator('[data-tuile=deces]').count() === 1);
  await cap(p, 'L1-02-aides', largeur);
  await p.click('[data-tuile=logement-trouver]');
  await vu(p, '[data-ecran=tri]'); await cap(p, 'L1-03-tri', largeur);
  await p.click('[data-choix="0"]');
  await vu(p, '[data-ecran=question]');
  await cap(p, 'L1-04-question-1', largeur);
  ok(`L1 ${largeur} · questions une par une`, (await p.textContent('.mt-pas')).includes('question 1 sur'));
  await repondre(p, { q1: 'Oui, mais je crois', q2: 'Chez un propriétaire privé', q3: 'Je ne sais pas' });
  ok(`L1 ${largeur} · écran de la photo`, await vu(p, '[data-ecran=piece]'));
  await p.setInputFiles('[data-ecran=piece] input[type=file]', PHOTO);
  ok(`L1 ${largeur} · aperçu de la photo avant l'envoi`, await vu(p, '[data-apercu] img'));
  ok(`L1 ${largeur} · rien n'est parti avant « Envoyer »`, !m.appels.some((x) => x.fn === 'deposer_aide' || x.fn === 'piece'));
  await cap(p, 'L1-05-apercu-photo', largeur);
  await p.click('[data-ecran=piece] .mt-pied .btn');
  await vu(p, '[data-ecran=mots]');
  await p.fill('[data-ecran=mots] textarea', 'Je crois que mon ancienne demande a expiré. Le logement est trop petit pour nous trois.');
  await p.click('[data-ecran=mots] .mt-pied .btn');
  if (await vu(p, '[data-ecran=contact]', 2500)) { if (!(await p.locator('[data-ecran=contact] .mt-carte p b').count())) await p.fill('[data-ecran=contact] input', '06 12 34 56 78'); await p.click('[data-ecran=contact] .mt-pied .btn'); }
  ok(`L1 ${largeur} · « Vérifier »`, await vu(p, '[data-ecran=verifier]'));
  ok(`L1 ${largeur} · Vérifier montre le pôle Solidarité`, (await p.textContent('.mt-verif')).includes('Solidarité'));
  await cap(p, 'L1-06-verifier', largeur);
  await p.click('[data-envoyer]');
  ok(`L1 ${largeur} · envoyée`, await vu(p, '[data-ecran=envoyee]'));
  ok(`L1 ${largeur} · la photo coche sa ligne`, m.dossier.some((l) => l.ligne_id === 'attestation' && l.etat === 'recue'));
  ok(`L1 ${largeur} · le message d'arrivée vient de la base`, (await p.textContent('[data-promesse]')).includes('vous répond'));
  await cap(p, 'L1-07-envoyee', largeur);
  await p.click('text=Voir ma demande');
  ok(`L1 ${largeur} · suivi : une carte pour l'aide`, await vu(p, '[data-aide=L1]'));
  const pct0 = Number(await p.getAttribute('[data-aide=L1] [data-pct]', 'data-pct'));
  ok(`L1 ${largeur} · barre de départ`, pct0 >= 10, String(pct0));
  ok(`L1 ${largeur} · frise « Reçue »`, (await p.textContent('[data-aide=L1] .mt-frise li.la')).includes('Reçue'));
  await cap(p, 'L1-08-suivi-recue', largeur);

  // --- côté équipe : premier retour (3 questions au plus) ---
  const B = await equipe('P05', m, largeur);
  const q = B.page;
  await q.goto(`${URL}/admin#journee`, { waitUntil: 'networkidle' });
  ok(`L1 ${largeur} · Ma journée : ligne du moteur`, await vu(q, '[data-ligne-journee]'));
  await cap(q, 'L1-09-equipe-ma-journee', largeur);
  await q.goto(`${URL}/admin#demande/${m.demandes[0].numero}`, { waitUntil: 'networkidle' });
  ok(`L1 ${largeur} · fiche équipe, un onglet par aide`, await vu(q, '[data-onglet=L1]'));
  ok(`L1 ${largeur} · premier retour : 3 questions au plus`, (await q.locator('[data-carte-pr] input:checked').count()) <= 3);
  await cap(q, 'L1-10-equipe-premier-retour', largeur);
  await q.fill('[data-jour-appel]', '2027-01-07'); await q.fill('input[placeholder="18 h"]', '18 h');
  await q.click('[data-premier-retour] .btn:not(.o)');
  await q.waitForTimeout(600);
  ok(`L1 ${largeur} · premier retour : « En cours » sans rien cocher`, m.aides[0].etat === 'en_cours');
  await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide=L1]');
  ok(`L1 ${largeur} · famille : « En cours »`, (await p.textContent('[data-aide=L1] .mt-frise li.la')).includes('En cours'));
  ok(`L1 ${largeur} · une seule carte à boutons visible`, (await p.locator('[data-carte]').count()) === 1);
  await cap(p, 'L1-11-famille-premiere-question', largeur);
  const carte1 = await p.getAttribute('[data-carte]', 'data-carte');
  await p.fill('[data-carte] textarea', 'Montreuil, Bagnolet, Paris'); await p.click('[data-carte] form .btn');
  await p.waitForTimeout(500);
  const carte2 = (await p.locator('[data-carte]').count()) ? await p.getAttribute('[data-carte]', 'data-carte') : null;
  ok(`L1 ${largeur} · la carte suivante remplace la première`, carte2 && carte2 !== carte1 && (await p.locator('[data-carte]').count()) === 1);

  // --- appel joint : trois lignes, la liste du dossier ---
  await q.click('[data-sous=appel]'); await vu(q, '[data-appel]');
  ok(`L1 ${largeur} · script d'appel de la fiche`, await vu(q, '[data-script]'));
  await q.click('[data-appel] .mt-pilules button:has-text("Oui")');
  await q.fill('#cr-dit', 'Votre ancienne demande a expiré : on en refait une.'); await q.fill('#cr-vf', 'Préparer les papiers que le site demande.'); await q.fill('#cr-nf', 'Remplir la demande ensemble mardi.');
  for (const t of ['identité demandés', 'numéro unique'])  await q.locator('[data-appel] label.mt-coche', { hasText: t }).locator('input').check();
  await q.fill('[data-prochaine] input[aria-label="Ce qu’il faut faire"]', 'remplir la demande ensemble');
  await q.click('[data-prochaine] button:has-text("Nous")');
  await q.fill('[data-prochaine] input[type=date]', '2027-01-12');
  await cap(q, 'L1-12-equipe-compte-rendu', largeur);
  await q.click('[data-appel] > .btn');
  await q.waitForTimeout(600);
  ok(`L1 ${largeur} · compte rendu envoyé`, m.messages.some((x) => x.genre === 'compte_rendu'));
  // --- famille : « C'est fait » coche une ligne S ---
  await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide=L1]');
  await p.click('[data-aide=L1] button:has-text("Mon dossier")');
  ok(`L1 ${largeur} · dossier : À faire chez vous`, await vu(p, '[data-ligne=identite_service]'));
  await cap(p, 'L1-13-famille-dossier', largeur);
  await p.click('[data-ligne=identite_service] button:has-text("C’est fait")');
  await p.waitForTimeout(600);
  ok(`L1 ${largeur} · « C'est fait » coche la ligne`, m.dossier.some((l) => l.ligne_id === 'identite_service' && l.etat === 'faite_famille'));
  await p.click('[data-aide=L1] button:has-text("Mon dossier")').catch(() => {});
  await cap(p, 'L1-14-famille-c-est-fait', largeur);

  // --- répondre en cochant, avec aperçu ; affichage sûr d'un message (MD14) ---
  await q.reload({ waitUntil: 'networkidle' }); await vu(q, '[data-onglet=L1]');
  await q.click('[data-sous=repondre]'); await vu(q, '[data-composer]');
  await cocherPremierBloc(q);
  await q.fill('[data-composer] [data-prochaine] input[aria-label="Ce qu’il faut faire"]', 'envoyer la photo de l’attestation');
  await q.click('[data-composer] [data-prochaine] button:has-text("Khady")');
  await q.fill('[data-composer] [data-prochaine] input[type=date]', '2027-01-15');
  ok(`L1 ${largeur} · l'aperçu se compose tout seul`, (await q.textContent('[data-composer] [data-apercu-message]')).includes('Bonjour'));
  await cap(q, 'L1-15-equipe-reponses-pretes', largeur);
  await q.click('[data-composer] .btn:not(.o):has-text("Envoyer")');
  await q.waitForTimeout(600);
  await p.fill('#mt-ecrire', '<img src=x onerror=alert(1)> <b>merci</b>');
  await p.click('.mt-ecrire .btn:has-text("Envoyer")');
  await p.waitForTimeout(600);
  await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide=L1]');
  const bulle = p.locator('.mt-bulle.moi').last();
  ok(`L1 ${largeur} · MD14 : HTML affiché tel quel`, (await bulle.textContent()).includes('<img src=x onerror=alert(1)>') && (await bulle.locator('img, b:has-text("merci")').count()) === 0);
  ok(`L1 ${largeur} · message reçu de l'équipe`, (await p.locator('.mt-bulle.maison').count()) >= 2);
  await cap(p, 'L1-16-famille-messages', largeur);
  // --- terminer ---
  await q.click('[data-sous=terminer]'); await vu(q, '[data-terminer]');
  await q.click('[data-terminer] .mt-pilules button:has-text("Réglée")');
  await q.fill('[data-phrase-fin]', 'votre demande est enregistrée et nous vous rappellerons pour la renouveler'); await vu(q, '[data-apercu-fin]', 5000);
  await cap(q, 'L1-16b-equipe-terminer', largeur);
  await q.click('[data-terminer] > .btn');
  await q.waitForTimeout(600);
  ok(`L1 ${largeur} · aide terminée`, m.aides[0].etat === 'terminee' && m.aides[0].pct === 100);
  await p.reload({ waitUntil: 'networkidle' });
  // Une seule carte à boutons visible : « Ça vous a aidé ? » vient comme carte si rien d'autre n'attend, sinon sur la carte de l'aide
  const avisCarte = (await p.locator('[data-carte]').count()) && (await p.textContent('[data-carte]')).includes('Ça vous a aidé');
  ok(`L1 ${largeur} · famille : « Ça vous a aidé ? » une seule fois`, (avisCarte ? 1 : 0) + (await p.locator('[aria-label="Ça vous a aidé ?"]').count()) === 1);
  ok(`L1 ${largeur} · toujours une seule carte à boutons`, (await p.locator('[data-carte]').count()) <= 1);
  await cap(p, 'L1-17-famille-fin', largeur);
  await p.locator(avisCarte ? '[data-carte] button:has-text("Oui")' : '[aria-label="Ça vous a aidé ?"] button:has-text("Oui")').click(); await p.waitForTimeout(400);
  ok(`L1 ${largeur} · C4 : on peut encore écrire quand toutes les aides sont terminées`, await vu(p, '#mt-ecrire'));
  ok(`L1 ${largeur} · avis donné une fois`, m.aides[0].avis === 'oui');
  ok(`L1 ${largeur} · aucune erreur de page (famille)`, !A.erreurs.filter((e) => !/favicon|404|Failed to load resource/.test(e)).length, A.erreurs.slice(0, 3).join(' | '));
  ok(`L1 ${largeur} · aucune erreur de page (équipe)`, !B.erreurs.filter((e) => !/favicon|404|Failed to load resource/.test(e)).length, B.erreurs.slice(0, 3).join(' | '));
  await A.fermer(); await B.fermer();
}

/* =============================================================== J1 rouge déposée de nuit */
async function parcoursJ1Nuit(largeur) {
  const fam = await P.connecter('P43');
  const m = F.monde({ carte: true, heure: 23, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P43', m, largeur); const p = A.page;
  await p.goto(`${URL}/espace#demandes/nouvelle`, { waitUntil: 'networkidle' });
  if (!(await vu(p, '[data-ecran=poles]', 3000))) await p.click('text=Faire une demande');
  await p.click('[data-pole=juridique]'); await p.click('[data-tuile=commissaire]');
  await repondre(p, { q1: 'Cette semaine', q2: 'Quitter mon logement', q3: 'Oui, le' });
  await finirDepot(p, { photo: true });
  await cap(p, 'J1-01-verifier', largeur);
  await p.click('[data-envoyer]');
  ok(`J1 ${largeur} · envoyée, niveau rouge`, (await vu(p, '[data-ecran=envoyee][data-niveau=rouge]')));
  const promesse = await p.textContent('[data-promesse]');
  ok(`J1 ${largeur} · de nuit : « demain matin dès 8 h »`, promesse.includes('demain matin dès 8 h'), promesse);
  ok(`J1 ${largeur} · numéros d'urgence tout de suite`, await vu(p, '[data-ecran=envoyee] .mt-numeros a, [data-ecran=envoyee] .es-urgence a'));
  ok(`J1 ${largeur} · choix daté envoyé en {choix, date}`, Object.values(m.appels.find((x) => x.fn === 'deposer_aide').a.p_reponses).some((v) => v && v.choix === 'Oui, le {date}' && v.date === '2027-01-20'));
  await cap(p, 'J1-02-envoyee-rouge-nuit', largeur);
  await p.click('text=Voir ma demande');
  ok(`J1 ${largeur} · suivi : bandeau rouge`, await vu(p, '[data-aide=J1] [data-urgence=rouge]'));
  await cap(p, 'J1-03-suivi', largeur);
  await A.fermer();
}

/* =============================================================== L5 sans carte */
async function parcoursL5SansCarte(largeur) {
  const fam = await P.connecter('P62');
  const m = F.monde({ carte: false, heure: 15, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P62', m, largeur); const p = A.page;
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  ok(`L5 ${largeur} · sans carte : entrée « urgence »`, await vu(p, 'text=Une urgence : faire une demande'));
  await cap(p, 'L5-01-sans-carte', largeur);
  await p.click('text=Une urgence : faire une demande');
  await p.click('[data-pole=solidarite]');
  ok(`L5 ${largeur} · tuile sans carte ouverte`, (await p.getAttribute('[data-tuile=pas-de-toit]', 'aria-disabled')) === null);
  ok(`L5 ${largeur} · tuile avec carte fermée`, (await p.getAttribute('[data-tuile=logement-trouver]', 'aria-disabled')) === 'true');
  await cap(p, 'L5-02-tuiles', largeur);
  await p.click('[data-tuile=logement-trouver]', { force: true }); await p.waitForTimeout(300);
  ok(`L5 ${largeur} · la tuile fermée ne s'ouvre pas`, await vu(p, '[data-ecran=tuiles]', 1000));
  await p.click('[data-tuile=pas-de-toit]');
  await repondre(p, {});
  await finirDepot(p);
  await p.click('[data-envoyer]');
  ok(`L5 ${largeur} · envoyée sans carte`, await vu(p, '[data-ecran=envoyee]'));
  ok(`L5 ${largeur} · rouge`, (await p.getAttribute('[data-ecran=envoyee]', 'data-niveau')) === 'rouge');
  await cap(p, 'L5-03-envoyee', largeur);
  await p.click('text=Voir ma demande');
  ok(`L5 ${largeur} · suivi sans carte`, await vu(p, '[data-aide=L5]'));
  await cap(p, 'L5-04-suivi', largeur);
  await A.fermer();
}

/* =============================================================== Deux aides minimales dans le même fil */
async function parcoursDeuxMin(largeur) {
  const fam = await P.connecter('P43');
  const m = F.monde({ carte: true, heure: 11, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P43', m, largeur); const p = A.page;
  for (const [i, t] of ['retraite', 'impots'].entries()) {
    await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
    await p.click('text=Faire une demande'); await p.click('[data-pole=juridique]'); await p.click(`[data-tuile=${t}]`);
    await finirDepot(p, { mots: i ? 'Une question sur ma déclaration.' : 'Je voudrais savoir où en est mon dossier.' });
    await p.click('[data-envoyer]'); await vu(p, '[data-ecran=envoyee]');
    if (i === 1) {
      ok(`2 MIN ${largeur} · la seconde rejoint le fil`, await vu(p, '[data-rejoint]', 2000));
      await cap(p, 'MIN-01-rejoint', largeur);
    }
  }
  ok(`2 MIN ${largeur} · un seul fil`, m.demandes.length === 1 && m.aides.length === 2);
  await p.click('text=Voir ma demande');
  await vu(p, '[data-aide=MIN]');
  ok(`2 MIN ${largeur} · deux cartes`, (await p.locator('[data-aide=MIN]').count()) === 2);
  ok(`2 MIN ${largeur} · pas de barre pour une aide minimale`, (await p.locator('[data-aide=MIN] [data-pct]').count()) === 0);
  await cap(p, 'MIN-02-suivi-deux-aides', largeur);
  await A.fermer();
}

/* =============================================================== Santé avec un fil ouvert */
async function parcoursSante(largeur) {
  const fam = await P.connecter('P43');
  const m = F.monde({ carte: true, heure: 10, auteur: fam.id, prenom: fam.prenom });
  require('./faux-moteur.cjs'); // fil logement déjà ouvert
  const A = await famille('P43', m, largeur); const p = A.page;
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Faire une demande'); await p.click('[data-pole=solidarite]'); await p.click('[data-tuile=logement-trouver]'); await p.click('[data-choix="1"]');
  await repondre(p, {}); await finirDepot(p); await p.click('[data-envoyer]'); await vu(p, '[data-ecran=envoyee]');
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Faire une demande'); await p.click('[data-pole=solidarite]'); await p.click('[data-tuile=hopital]');
  ok(`Santé ${largeur} · carte d'accord d'abord`, await vu(p, '[data-ecran=accord] [data-accord-sante]'));
  ok(`Santé ${largeur} · sans accord, on ne continue pas`, await p.isDisabled('[data-ecran=accord] .mt-pied .btn'));
  await cap(p, 'SANTE-01-accord', largeur);
  await p.check('[data-accord-sante] input[type=checkbox]');
  await p.click('[data-ecran=accord] .mt-pied .btn');
  await finirDepot(p, { mots: 'Ma mère est hospitalisée depuis hier.' });
  await p.click('[data-envoyer]'); await vu(p, '[data-ecran=envoyee]');
  ok(`Santé ${largeur} · demande neuve, pas « rejoint »`, (await p.locator('[data-rejoint]').count()) === 0);
  ok(`Santé ${largeur} · deux fils séparés`, m.demandes.length === 2 && m.demandes.filter((d) => d.sante).length === 1);
  ok(`Santé ${largeur} · accord transmis`, m.appels.some((x) => x.fn === 'deposer_aide' && x.a.p_accord_sante === true));
  await p.click('text=Voir ma demande');
  ok(`Santé ${largeur} · confidentielle, à part`, await vu(p, '[data-confidentiel]'));
  ok(`Santé ${largeur} · une seule aide dans le fil santé`, (await p.locator('[data-aide]').count()) === 1);
  await cap(p, 'SANTE-02-suivi', largeur);
  await A.fermer();
}

/* =============================================================== Décès sans carte : le formulaire du deuil existant */
async function parcoursDeces(largeur) {
  const fam = await P.connecter('P62');
  const m = F.monde({ carte: false, heure: 22, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P62', m, largeur); const p = A.page;
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Une urgence : faire une demande');
  await p.click('[data-pole=solidarite]');
  ok(`Décès ${largeur} · tuile ouverte sans carte`, (await p.getAttribute('[data-tuile=deces]', 'aria-disabled')) === null);
  await p.click('[data-tuile=deces]');
  ok(`Décès ${largeur} · le formulaire du deuil existant s'ouvre`, await vu(p, 'text=Une personne de la maison vous rappelle', 5000));
  ok(`Décès ${largeur} · le moteur n'est pas appelé`, !m.appels.some((x) => x.fn === 'deposer_aide'));
  await cap(p, 'DECES-01-formulaire-deuil', largeur);
  await A.fermer();
}

/* =============================================================== Équipe : réponse de nuit (MD49) */
async function parcoursNuitMD49(largeur) {
  const fam = await P.connecter('P43');
  const m = F.monde({ carte: true, heure: 14, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P43', m, largeur); const p = A.page;
  // Le fil : L1 puis C1 (la seconde rejoint le même fil), déposées de jour
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Faire une demande'); await p.click('[data-pole=solidarite]'); await p.click('[data-tuile=logement-trouver]'); await p.click('[data-choix="0"]');
  await repondre(p, {}); await finirDepot(p); await p.click('[data-envoyer]'); await vu(p, '[data-ecran=envoyee]');
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Faire une demande'); await p.click('[data-pole=juridique]'); await p.click('[data-tuile=caf]'); await p.click('[data-choix="0"]');
  await repondre(p, {}); await finirDepot(p); await p.click('[data-envoyer]'); await vu(p, '[data-ecran=envoyee]');
  ok(`Nuit ${largeur} · L1 et C1 dans le même fil`, m.demandes.length === 1 && m.aides.length === 2);
  m.heure = 23;
  const B = await equipe('P05', m, largeur); const q = B.page;
  await q.goto(`${URL}/admin#demande/${m.demandes[0].numero}`, { waitUntil: 'networkidle' });
  await vu(q, '[data-onglet=L1]');
  await q.click('[data-sous=repondre]'); await vu(q, '[data-composer]');
  await cocherPremierBloc(q);
  await q.fill('[data-composer] [data-prochaine] input[aria-label="Ce qu’il faut faire"]', 'vous appeler');
  await q.click('[data-composer] [data-prochaine] button:has-text("Nous")');
  await q.fill('[data-composer] [data-prochaine] input[type=date]', '2027-01-12');
  await q.click('[data-composer] .btn:not(.o):has-text("Envoyer")');
  ok(`Nuit ${largeur} · « Réponse programmée pour 8 h par Fatoumata »`, await vu(q, '[data-differe]'));
  const t = await q.textContent('[data-differe]');
  ok(`Nuit ${largeur} · Modifier et Annuler`, t.includes('Modifier') && t.includes('Annuler') && t.includes('8 h') && t.includes('Fatoumata'), t.slice(0, 80));
  await cap(q, 'NUIT-01-equipe-programmee', largeur);
  // Seconde réponse, le même soir, pour l'autre aide du même fil
  await q.click('[data-onglet=C1]'); await vu(q, '[data-aide-onglet=C1]');
  await q.click('[data-sous=repondre]'); await vu(q, '[data-composer]');
  await cocherPremierBloc(q);
  await q.fill('[data-composer] [data-prochaine] input[aria-label="Ce qu’il faut faire"]', 'envoyer le papier');
  await q.click('[data-composer] [data-prochaine] button:has-text("Khady")');
  await q.fill('[data-composer] [data-prochaine] input[type=date]', '2027-01-13');
  await q.click('[data-composer] .btn:not(.o):has-text("Envoyer")');
  ok(`Nuit ${largeur} · seconde réponse programmée, autre aide du même fil`, await vu(q, '[data-differe]') && m.differes.length === 2, String(m.differes.length));
  await cap(q, 'NUIT-01b-equipe-seconde-programmee', largeur);
  await q.goto(`${URL}/admin#journee`, { waitUntil: 'networkidle' });
  ok(`Nuit ${largeur} · Ma journée : « programmée », plus « à répondre »`, await vu(q, '[data-ligne-journee=programmee]') && (await q.locator('[data-ligne-journee=repondre]').count()) === 0);
  await cap(q, 'NUIT-02-ma-journee', largeur);
  const avant = m.messages.length;
  await p.goto(`${URL}/espace#demandes/${m.demandes[0].id}`, { waitUntil: 'networkidle' }); await vu(p, '[data-aide]');
  ok(`Nuit ${largeur} · famille avant 8 h : rien de nouveau`, (await p.locator('.mt-bulle.maison').count()) === 0 && m.messages.length === avant);
  ok(`Nuit ${largeur} · famille avant 8 h : toujours « Reçue »`, (await p.textContent('[data-aide=L1] .mt-frise li.la')).includes('Reçue'));
  await cap(p, 'NUIT-03-famille-avant-8h', largeur);
  F.huitHeures(m);
  await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide]');
  ok(`Nuit ${largeur} · à 8 h : message et effets ensemble`, (await p.locator('.mt-bulle.maison').count()) >= 1 && (await p.textContent('[data-aide=L1] .mt-frise li.la')).includes('En cours'));
  await cap(p, 'NUIT-04-famille-a-8h', largeur);
  await A.fermer(); await B.fermer();
}

/* =============================================================== Équipe : J1 → J2 sans chute visible de la barre */
async function parcoursJ1J2(largeur) {
  const fam = await P.connecter('P43');
  const m = F.monde({ carte: true, heure: 10, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P43', m, largeur); const p = A.page;
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Faire une demande'); await p.click('[data-pole=juridique]'); await p.click('[data-tuile=commissaire]');
  await repondre(p, { q3: 'Non' }); await finirDepot(p, { photo: true }); await p.click('[data-envoyer]'); await vu(p, '[data-ecran=envoyee]');
  const B = await equipe('P05', m, largeur); const q = B.page;
  await q.goto(`${URL}/admin#demande/${m.demandes[0].numero}`, { waitUntil: 'networkidle' });
  await vu(q, '[data-onglet=J1]');
  await q.click('[data-sous=repondre]'); await vu(q, '[data-composer]');
  ok(`J1→J2 ${largeur} · réponses en relecture grisées`, (await q.locator('[data-bloc-gris]').count()) > 0 && (await q.textContent('[data-bloc-gris]')).includes('En attente de relecture de l’avocate'));
  ok(`J1→J2 ${largeur} · une réponse grisée ne se coche pas`, await q.locator('[data-bloc-gris] input').first().isDisabled());
  await cap(q, 'J1J2-01-equipe-relecture-grisee', largeur);
  await q.click('[data-sous=premier]'); await vu(q, '[data-premier-retour]');
  await q.fill('[data-jour-appel]', '2027-01-04'); await q.fill('input[placeholder="18 h"]', '10 h');
  if (await q.locator('[data-premier-message]').count()) await q.fill('[data-premier-message]', 'J’ai bien reçu votre courrier. Je vous appelle lundi à 10 h.');
  await q.click('[data-premier-retour] .btn:not(.o)'); await q.waitForTimeout(600);
  await p.goto(`${URL}/espace#demandes/${m.demandes[0].id}`, { waitUntil: 'networkidle' }); await vu(p, '[data-aide=J1]');
  const avantPct = Number(await p.getAttribute('[data-aide=J1] [data-pct]', 'data-pct'));
  await cap(p, 'J1J2-02-famille-avant', largeur);
  await q.reload({ waitUntil: 'networkidle' }); await vu(q, '[data-onglet=J1]');
  await q.click('[data-ajouter-aide] summary');
  await q.click('[data-ajouter-aide] [data-passage=J2]');
  await q.waitForTimeout(800);
  ok(`J1→J2 ${largeur} · J1 sort des onglets actifs`, await vu(q, '[data-onglet=J2]') && (await q.locator('[data-onglet=J1]').count()) === 0);
  await cap(q, 'J1J2-03-equipe-apres', largeur);
  await p.reload({ waitUntil: 'networkidle' }); await vu(p, '[data-aide]');
  const cartes = await p.locator('article[data-aide]:not([data-etat=terminee])').evaluateAll((els) => els.map((e) => e.getAttribute('data-aide')));
  const apresPct = Number(await p.getAttribute('[data-aide=J2] [data-pct]', 'data-pct'));
  ok(`J1→J2 ${largeur} · famille : J2 à la place de J1`, cartes[0] === 'J2' && !cartes.includes('J1'), cartes.join(','));
  ok(`J1→J2 ${largeur} · pas de chute visible de la barre`, apresPct >= avantPct, `${avantPct} → ${apresPct}`);
  ok(`J1→J2 ${largeur} · J1 n'est pas affichée comme une fin`, (await p.locator('[data-aide=J1]').count()) === 0);
  await cap(p, 'J1J2-04-famille-apres', largeur);
  await A.fermer(); await B.fermer();
}

/* =============================================================== Carte d'orientation PA0 (« Papiers français » retiré) */
async function parcoursPA0(largeur) {
  const fam = await P.connecter('P43');
  const m = F.monde({ carte: true, heure: 10, auteur: fam.id, prenom: fam.prenom });
  const A = await famille('P43', m, largeur); const p = A.page;
  await p.goto(`${URL}/espace#demandes`, { waitUntil: 'networkidle' });
  await p.click('text=Faire une demande'); await p.click('[data-pole=juridique]'); await p.click('[data-tuile=papiers-francais]');
  ok(`PA0 ${largeur} · carte d'orientation, sans envoi`, await vu(p, '[data-orientation=PA0]') && (await p.locator('[data-envoyer]').count()) === 0);
  ok(`PA0 ${largeur} · aucune demande ouverte`, !m.appels.some((x) => x.fn === 'deposer_aide'));
  await cap(p, 'PA0-01-orientation', largeur);
  await A.fermer();
}

const TOUS = { L1: parcoursL1, J1nuit: parcoursJ1Nuit, L5: parcoursL5SansCarte, deuxMIN: parcoursDeuxMin, sante: parcoursSante, deces: parcoursDeces, nuitMD49: parcoursNuitMD49, J1J2: parcoursJ1J2, PA0: parcoursPA0 };
(async () => {
  const choisis = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TOUS);
  for (const n of choisis) for (const l of LARGEURS) {
    try { await TOUS[n](l); } catch (e) { ok(`${n} ${l} · déroulé complet`, false, String(e.message || e).split('\n')[0]); }
    while (OUVERTS.length) { const x = OUVERTS.pop(); await x.fermer().catch(() => {}); }
  }
  const txt = resultats.join('\n');
  fs.writeFileSync(`${CAP}/RESULTATS-PARCOURS.txt`, `${new Date().toISOString()}\n${txt}\n`);
  console.log(txt);
  console.log(`${resultats.filter((r) => r.startsWith('OK')).length} OK, ${resultats.filter((r) => !r.startsWith('OK')).length} échec(s)`);
  await P.finir?.();
  process.exit(resultats.some((r) => !r.startsWith('OK')) ? 1 : 0);
})();
