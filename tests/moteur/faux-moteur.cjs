// FAUX MOTEUR (formes du contrat MOTEUR-API.md v1), pour les parcours d'écran SEULEMENT (jamais dans le code livré). Il répond aux appels réseau du moteur
// (lib/moteur/api.ts) en imitant les règles de la conception v2 (§ 2.1 fil, § 2.3 transitions, § 2.7 urgence, § 2.8 nuit,
// § 2.9 passage J1 → J2), à partir des VRAIES fiches YAML du catalogue (DK_CATALOGUE). À remplacer par la base bac du
// développeur SQL dès qu'elle est livrée (rapports/LOT-MOTEUR-SQL.md) : les parcours restent les mêmes.
const fs = require('fs');
const path = require('path');
const yaml = require('/opt/npm-tools/node_modules/js-yaml');
const CAT = process.env.DK_CATALOGUE || '/home/claude/acteurs/CONSEIL-EXPERTS/06-parcours/catalogue';
const lire = (cle) => yaml.load(fs.readFileSync(path.join(CAT, `${cle}.yaml`), 'utf8'));
const uid = () => require('crypto').randomUUID();

// --- Les fiches : vraies fiches du catalogue ; J2 et MIN_SANTE inventées pour le test (absentes du dossier à ce jour) ---
function fiches() {
  const f = {};
  for (const c of ['L1', 'L2', 'L4', 'L5', 'J1', 'J2', 'K1', 'C1', 'MIN', 'MIN_SANTE']) { try { f[c] = lire(c); } catch (e) { /* fiche absente : la tuile ne sert pas */ } }
  if (f.MIN_SANTE) { f.MIN_SANTE = { ...f.MIN_SANTE, depot: { ...f.MIN_SANTE.depot, accord: f.MIN_SANTE.accord_sante } }; }
  else f.MIN_SANTE = { ...f.MIN, cle: 'MIN_SANTE', sante: true, sans_carte: false, depot: { ...f.MIN.depot, accord: { texte: '[TEST] Texte de la carte d’accord santé, lu depuis le catalogue.', bouton: '[TEST] Je suis d’accord' } } };
  if (!f.J2) f.J2 = { cle: 'J2', titre: '[TEST] Suite de la procédure', pole: 'juridique', barre: true, sans_carte: true, depot: { questions: [] },
    variantes: [{ id: 'standard', etapes: [
      { id: 'recue', nom: 'Reçue', palier: 10, preuve: ['depot'] }, { id: 'echange', nom: 'Premier échange', palier: 20, preuve: ['message'] },
      { id: 'plan', nom: 'Plan d’action', palier: 50, preuve: ['compte_rendu'] }, { id: 'demarche', nom: 'Démarche faite', palier: 80, preuve: ['piece'] },
      { id: 'terminee', nom: 'Terminée', palier: 100, preuve: ['cloture'] }] }],
    blocs: [{ id: 'x1', famille: 'info', titre: '[TEST] Point', texte: '[TEST] Nous suivons maintenant la suite.' }, { id: 'x9', famille: 'prochaine', titre: 'Prochaine étape', texte: 'Prochaine étape : {prochaine.action}. C’est à {prochaine.qui}. Avant le {prochaine.le}.' }],
    dossier: [], actions: [], cloture: { message: '[TEST] Fin.' } };
  // Passage J1 → J2 avec une étape d'entrée (§ 2.9) : ajouté si la fiche J1 ne le porte pas encore
  if (f.J1 && !(f.J1.passage_main || []).some((p) => p.vers && p.vers.fiche === 'J2' && p.vers.entree)) {
    f.J1.passage_main = [...(f.J1.passage_main || []).filter((p) => !(p.vers && p.vers.fiche === 'J2')), { situation: '[TEST] Expulsion locative : on passe à la suite de la procédure', vers: { fiche: 'J2', entree: 'plan' } }];
    // Un bloc en attente de relecture (comme dans la fiche réelle), pour vérifier le grisage
  }
  return f;
}

// --- Les tuiles : le vrai aides.yaml du catalogue s'il existe ; sinon une liste réduite (§ 1.3) ---
const TUILES_REDUITES = [
  { id: 'solidarite', affiche: 'Solidarité', tuiles: [
    { id: 'logement-trouver', titre: 'Trouver un logement (social ou privé)', tri: { question: 'C’est pour :', choix: [
      { texte: 'Demander un logement social (HLM), ou renouveler ma demande', fiche: 'L1' }, { texte: 'Chercher un logement chez un propriétaire privé', fiche: 'L2' }, { texte: 'Je ne sais pas', fiche: 'L1', a_preciser: true }] } },
    { id: 'pas-de-toit', titre: 'Pas de toit ce soir, ou bientôt', fiche: 'L5', sans_carte: true },
    { id: 'solidarite:etre-rappele', titre: 'Être rappelé', fiche: 'MIN', titre_min: 'Être rappelé' } ] },
  { id: 'solidarite-confidentiel', affiche: 'Solidarité', tuiles: [
    { id: 'deces', titre: 'Un décès dans la famille', circuit: 'deuil', sans_carte: true },
    { id: 'hopital', titre: 'Un proche à l’hôpital', fiche: 'MIN_SANTE', titre_min: 'Un proche à l’hôpital', sante: true, sans_carte: true } ] },
  { id: 'juridique', affiche: 'Juridique & droits', tuiles: [
    { id: 'commissaire', titre: 'Un courrier d’un commissaire de justice ou du tribunal (expulsion, saisie)', fiche: 'J1', sans_carte: true },
    { id: 'courrier', titre: 'Un courrier à comprendre', fiche: 'K1' },
    { id: 'caf', titre: 'CAF', tri: { question: 'C’est pour :', choix: [{ texte: 'Les allocations pour les enfants', fiche: 'C1' }, { texte: 'Le RSA', fiche: 'MIN', titre_min: 'RSA (CAF)' }] } },
    { id: 'retraite', titre: 'Retraite', fiche: 'MIN', titre_min: 'Retraite' },
    { id: 'impots', titre: 'Impôts', fiche: 'MIN', titre_min: 'Impôts' },
    { id: 'papiers', titre: 'Carte d’identité, passeport : où s’adresser', orientation: 'PA0' } ] },
];
const TUILES = (() => { try { return yaml.load(fs.readFileSync(path.join(CAT, 'aides.yaml'), 'utf8')).poles; } catch (e) { return TUILES_REDUITES; } })();
const POLE_DE = { L1: 'Solidarité', L2: 'Solidarité', L5: 'Solidarité', L4: 'Solidarité', J1: 'Juridique & droits', J2: 'Juridique & droits', K1: 'Juridique & droits', C1: 'Juridique & droits', MIN: null, MIN_SANTE: 'Solidarité' };

function monde({ carte = true, heure = 14, auteur, prenom = 'Khady' } = {}) {
  return { carte, heure, auteur, prenom, fiches: fiches(), demandes: [], aides: [], dossier: [], cartes: [], messages: [], pieces: [], differes: [], appels: [], n: 100 };
}

// ---------------------------------------------------------------- Règles imitées
const nuit = (m) => m.heure >= 21 || m.heure < 8;
const tuileDe = (id) => { for (const p of TUILES) for (const t of p.tuiles) if (t.id === id) return { pole: p, t }; return null; };
function variante(fiche, rep, choix) {
  const vs = fiche.variantes || [];
  if (choix && choix.variante) return vs.find((v) => v.id === choix.variante) || vs[0];
  return vs.find((v) => v.si && v.si.valeurs.includes(rep[v.si.question])) || vs.find((v) => !v.si) || vs[0];
}
function segments(m, a) {
  const f = m.fiches[a.fiche_cle];
  if (!f || f.barre === false) return null;
  const v = (f.variantes || []).find((x) => x.id === a.variante) || f.variantes[0];
  return v.etapes.filter((e) => e.palier != null).map((e) => ({ id: e.id, nom: e.nom, palier: e.palier, fait: a._faites.has(e.id) ? 1 : 0 }));
}
function recalc(m, a) {
  a.segments = segments(m, a);
  if (!a.segments) { a.pct = null; return; }
  let avant = 0, pct = 0;
  for (const s of a.segments) { pct += (s.palier - avant) * s.fait; avant = s.palier; }
  a.pct = Math.max(a._plancher || 0, Math.round(pct));
  const derniere = [...a.segments].reverse().find((s) => s.fait);
  a.pct_phrase = derniere ? derniere.nom.toLowerCase() : null;
}
function objectif(m, niveau, pole) {
  const qui = `Une personne du pôle ${pole}`;
  if (niveau === 'rouge') return nuit(m) ? `C’est prioritaire. ${qui} vous appelle demain matin dès 8 h.` : `C’est prioritaire. ${qui} vous appelle dans les 4 heures.`;
  return `${qui} vous répond d’ici lundi 4 janvier à 18 h.`;
}
const maintenant = () => new Date().toISOString();
function message(m, d, o) { const x = { id: uid(), demande_id: d.id, created_at: maintenant(), auteur_id: null, auteur_nom: null, aide_id: null, genre: 'message', blocs: [], ...o }; m.messages.push(x); return x; }

function deposer(m, a) {
  const tt = tuileDe(a.p_tuile);
  if (!tt) return { erreur: 'Cette aide n’existe pas.' };
  const { pole, t } = tt;
  if (t.circuit === 'deuil') return { erreur: 'Le décès se déclare par son propre formulaire.' };
  if ('p_vocal' in a) return { erreur: 'Paramètre inconnu (le contrat v1 n’a pas p_vocal).' };
  const choix = t.tri ? t.tri.choix[a.p_choix_tri] : null;
  if (t.tri && !choix) return { erreur: 'Choisissez une réponse au tri.' };
  const cle = choix ? choix.fiche : t.fiche;
  const fiche = m.fiches[cle];
  if (!m.carte && !t.sans_carte && !(fiche && fiche.sans_carte)) return { erreur: 'Cette aide demande une carte valable. Les urgences restent ouvertes à tous.' };
  if (t.sante && !a.p_accord_sante) return { erreur: 'Il faut votre accord pour envoyer vos réponses.' };
  const brut = a.p_reponses || {};
  const rep = Object.fromEntries(Object.entries(brut).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) ? v.choix : v]));
  for (const [k, v] of Object.entries(brut)) { if (v && typeof v === 'object' && !Array.isArray(v) && !(String(v.choix).includes('{date}') && /^\d{4}-\d{2}-\d{2}$/.test(v.date))) return { erreur: 'Date invalide.' }; }
  const sante = !!t.sante;
  let d = !sante && m.demandes.find((x) => !x.sante && x.statut !== 'resolue' && x.auteur_id === m.auteur);
  const rejoint = !!d;
  if (!d) {
    d = { id: uid(), numero: `DOS-2027-0${++m.n}`, auteur_id: m.auteur, sante, statut: 'nouvelle', moteur: 2, pole_affiche: pole.affiche, created_at: maintenant(), accompagnante: null, personne_prenom: m.prenom };
    m.demandes.push(d);
  }
  const v = variante(fiche, rep, choix);
  const rouge = ['J1', 'J2', 'L5'].includes(cle) || t.id === 'hopital';
  const titre = fiche.titre || (choix && choix.titre_min) || t.titre_min || t.titre;
  const pa = POLE_DE[cle] || pole.affiche;
  const aide = { id: uid(), demande_id: d.id, fiche_cle: cle, fiche_version: 1, variante: v ? v.id : null, tuile_id: t.id, titre, pole_affiche: pa, etat: 'recue', niveau_urgence: rouge ? 'rouge' : 'vert',
    objectif_mots: objectif(m, rouge ? 'rouge' : 'vert', pa), objectif_reponse_le: maintenant(), premiere_reponse_le: null, ajoutee_le: maintenant(), _faites: new Set(['recue']),
    prochaine_qui: 'nous', prochaine_action: 'vous répondre', prochaine_le: null, sante };
  recalc(m, aide);
  m.aides.push(aide);
  for (const l of fiche.dossier || []) m.dossier.push({ aide_id: aide.id, ligne_id: l.id, nom: l.nom, pourquoi: l.pourquoi, va: l.va, compte: l.compte, obligatoire: l.obligatoire, demandee: false, dans_liste: false, etat: 'attendue', consigne: l.consigne || null });
  const etape = v && v.etapes.find((e) => e.id === 'recue');
  const texte = String((etape && etape.message) || 'Votre demande « {aide} » est arrivée.').replace('{objectif}', 'lundi 4 janvier, 18 h').replace('{aide}', titre).replace('{pole}', pa).replace('{jour}', 'lundi 4 janvier').replace('{heure}', '18 h');
  message(m, d, { aide_id: aide.id, genre: 'auto', contenu: texte, auteur_nom: 'Diémé Kunda' });
  if (a.p_mots) message(m, d, { aide_id: aide.id, genre: 'famille', contenu: a.p_mots, auteur_id: m.auteur, auteur_nom: m.prenom });
  return { data: { demande_id: d.id, numero: d.numero, aide_id: aide.id, rejoint, fiche: cle, variante: aide.variante, niveau_urgence: aide.niveau_urgence, objectif_le: aide.objectif_reponse_le,
    objectif_mots: rouge ? (nuit(m) ? 'demain matin dès 8 h' : 'dans les 4 heures') : 'lundi 4 janvier à 18 h', depot_ligne: fiche.depot && fiche.depot.piece ? fiche.depot.piece.ligne || null : null,
    message: rouge ? `${texte} ${aide.objectif_mots}` : texte } };
}
function statut(m, d) {
  const as = m.aides.filter((a) => a.demande_id === d.id);
  d.statut = as.every((a) => a.etat === 'terminee') ? 'resolue' : as.some((a) => a.etat !== 'recue') ? 'en_cours' : 'nouvelle';
}
function premierContact(m, aide, equipe) {
  const d = m.demandes.find((x) => x.id === aide.demande_id);
  if (aide.etat === 'recue') { aide.etat = 'en_cours'; aide.premiere_reponse_le = maintenant(); aide._faites.add('echange'); }
  if (!d.accompagnante) d.accompagnante = { id: equipe.id, prenom: equipe.prenom };
  recalc(m, aide); statut(m, d);
  return d;
}
const partLe = () => { const x = new Date(); x.setDate(x.getDate() + 1); x.setHours(8, 0, 0, 0); return x.toISOString(); };
function differer(m, aide, acte, texte, equipe, appliquer) {
  m.differes = m.differes.filter((x) => x.aide_id !== aide.id);
  m.differes.push({ aide_id: aide.id, auteur_id: equipe.id, auteur_prenom: equipe.prenom, acte, part_le: partLe(), apercu: texte, _appliquer: appliquer });
  return { data: { differe: true, part_le: partLe() } };
}
/** « À 8 h » : la tâche du moteur applique chaque réponse programmée (message et effets ensemble). */
function huitHeures(m) { m.heure = 8; const ds = m.differes; m.differes = []; for (const x of ds) x._appliquer(); }

/** Message de fin (v4) : cloture.messages.<issue> de la fiche, sinon celui de MIN pour la même issue ; {phrase}, {prenom}, {aide}. */
function composerFin(m, x, issue, phrase) {
  const d = m.demandes.find((y) => y.id === x.demande_id);
  const c = m.fiches[x.fiche_cle].cloture || {}; const cm = (m.fiches.MIN.cloture || {});
  const g = (c.messages && c.messages[issue]) || (cm.messages && cm.messages[issue]) || '[TEST] {prenom}, votre demande « {aide} » est terminée : {phrase}.';
  return g.replace(/\{phrase\}/g, phrase).replace(/\{prenom\}/g, d.personne_prenom).replace(/\{aide\}/g, x.titre);
}
function espace(m, id, cote) {
  const d = m.demandes.find((x) => x.id === id);
  if (!d) return null;
  const visibles = m.cartes.filter((c) => c.demande_id === id && c.visible && !c.repondue_le);
  return {
    niveau: cote === 'equipe' ? 'suivi' : 'famille',
    demande: { id: d.id, numero: d.numero, statut: d.statut, sante: d.sante, pole: d.pole_affiche, accompagnante: d.accompagnante ? d.accompagnante.prenom : null,
      created_at: d.created_at, ouverte_par_presidence_le: null },
    aides: m.aides.filter((a) => a.demande_id === id).map((a) => {
      const df = cote === 'equipe' ? m.differes.find((x) => x.aide_id === a.id) : null;
      let de = 0;
      return { id: a.id, fiche: a.fiche_cle, titre: a.titre, tuile: a.tuile_id, variante: a.variante, etat: a.etat, issue: a.issue || null, barre: a.pct != null, pct: a.pct, pct_phrase: a.pct_phrase || null,
        segments: a.segments ? a.segments.map((x) => { const r = { id: x.id, nom: x.nom, de, a: x.palier, fait: x.fait }; de = x.palier; return r; }) : null,
        tour: a.prochaine_qui || 'nous', tour_texte: null, prochaine: a.prochaine_action ? { action: a.prochaine_action, qui: a.prochaine_qui, le: a.prochaine_le || null } : null,
        niveau_urgence: a.niveau_urgence, objectif_le: a.objectif_reponse_le, objectif_mots: a.objectif_mots, premiere_reponse_le: a.premiere_reponse_le,
        dossier: m.dossier.filter((l) => l.aide_id === a.id).map((l) => ({ ligne: l.ligne_id, nom: l.nom, pourquoi: l.pourquoi, va: l.va, m_ou_s: false, compte: l.compte, demandee: l.demandee, etat: l.etat, raison: l.raison || null, piece_id: l.piece_id || null })),
        differe: df ? { part_le: df.part_le, par: df.auteur_prenom, acte: df.acte, apercu: df.apercu } : null, avis: a.avis || null, terminee_le: a.terminee_le || null, suite_de: a.suite_de || null, phrase_fin: a.phrase_fin || null };
    }),
    carte: visibles.length ? (({ id: cid, aide_id, genre, texte, choix, saisie }) => ({ id: cid, aide_id, genre, texte, choix, saisie }))(visibles[0]) : null,
    coffre: { nombre: m.pieces.filter((x) => x.demande_id === id).length },
  };
}
function catalogue(m) {
  const pa0 = (() => { try { const f = (() => { try { return lire('orientation/PA0'); } catch (e) { return lire('PA0'); } })(); return { titre: f.titre, carte: f.carte, boutons: f.boutons }; } catch (e) { return null; } })();
  return { version: 1, carte_valide: m.carte,
    poles: TUILES.map((p) => ({ id: p.id, affiche: p.affiche, tuiles: p.tuiles.map((t) => ({ id: t.id, titre: t.titre, service: null, sante: !!t.sante, sans_carte: !!t.sans_carte, ouverte: m.carte || !!t.sans_carte,
      circuit: t.circuit || null, orientation: t.orientation || null, orientation_carte: t.orientation ? pa0 : null, fiche: t.fiche || null, titre_min: t.titre_min || null, question_urgente: !!t.question_urgente,
      tri: t.tri ? { question: t.tri.question, choix: t.tri.choix.map((c, i) => ({ index: i, texte: c.texte, fiche: c.fiche, ouverte: m.carte || !!(m.fiches[c.fiche] && m.fiches[c.fiche].sans_carte) })) } : null })) })) };
}
function ficheFamille(m, cle) {
  if (cle === 'PA0') { const f = (() => { try { return lire('orientation/PA0'); } catch (e) { return lire('PA0'); } })(); return { cle: 'PA0', version: 1, type: 'orientation', titre: f.titre, depot: { questions: [] }, carte: f.carte, boutons: f.boutons }; }
  const f = m.fiches[cle];
  if (!f) return null;
  const { accord, ...depot } = f.depot || {};
  return { cle, titre: f.titre || null, phrase: f.phrase || null, sante: !!f.sante, barre: f.barre !== false, depot, accord_sante: accord ? accord.texte : null,
    etapes: Object.fromEntries((f.variantes || []).map((v) => [v.id, v.etapes.map((e) => ({ id: e.id, nom: e.nom }))])) };
}

// ---------------------------------------------------------------- Branchement réseau (Playwright)
async function installer(ctx, m, { cote = 'famille', equipe = { id: '00000000-0000-0000-0000-0000000000e1', prenom: 'Fatoumata' }, avant } = {}) {
  const json = (route, corps, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(corps) });
  const refus = (route, message) => json(route, { code: 'P0001', message, hint: 'dk_refus', details: null }, 400);
  // Une ligne : objet si le client demande un objet (single), sinon tableau (maybeSingle lit un tableau)
  const une = (route, row) => { const objet = /vnd\.pgrst\.object/.test(route.request().headers()['accept'] || '');
    if (objet) return row ? json(route, row) : json(route, { code: 'PGRST116', message: 'no rows' }, 406); return json(route, row ? [row] : []); };
  const corps = (route) => { try { return JSON.parse(route.request().postData() || '{}'); } catch (e) { return {}; } };
  const aide = (id) => m.aides.find((a) => a.id === id);
  const rpc = {
    catalogue_depot: () => catalogue(m),
    fiche_famille: (a) => ficheFamille(m, a.p_cle),
    deposer_aide: (a) => deposer(m, a),
    espace_moteur: (a) => espace(m, a.p_demande, cote),
    repondre_carte: (a) => { const c = m.cartes.find((x) => x.id === a.p_carte); if (!c || !c.visible) return { erreur: 'Cette question n’attend plus de réponse.' };
      c.reponse = a.p_reponse; c.repondue_le = maintenant(); c.visible = false;
      if (c.genre === 'avis') { aide(c.aide_id).avis = { Oui: 'oui', 'Un peu': 'un_peu', 'Pas vraiment': 'pas_vraiment' }[a.p_reponse]; }
      const d = m.demandes.find((x) => x.id === c.demande_id);
      message(m, d, { aide_id: c.aide_id, genre: 'famille', contenu: a.p_reponse, auteur_id: m.auteur, auteur_nom: m.prenom });
      const suite = m.cartes.filter((x) => x.demande_id === c.demande_id && !x.repondue_le).sort((x, y) => x.ordre - y.ordre)[0]; if (suite) suite.visible = true; return { ok: true }; },
    famille_c_est_fait: (a) => { const l = m.dossier.find((x) => x.aide_id === a.p_aide && x.ligne_id === a.p_ligne); if (!l || l.va !== 'S' || !l.demandee) return { erreur: 'Cette ligne ne se coche pas ainsi.' };
      l.etat = 'faite_famille'; const x = aide(a.p_aide); const comptes = m.dossier.filter((y) => y.aide_id === x.id && y.compte && y.dans_liste);
      if (comptes.every((y) => y.etat === 'recue' || y.etat === 'faite_famille')) x._faites.add('pieces'); recalc(m, x); return { ok: true }; },
    donner_avis: (a) => { aide(a.p_aide).avis = a.p_avis; return { ok: true }; },
    fiche_equipe: (a) => { const f = m.fiches[a.p_cle]; return f ? { ...f, cle: a.p_cle } : { erreur: 'Fiche introuvable.' }; },
    ma_journee_moteur: () => m.aides.filter((a) => a.etat !== 'terminee').map((a) => { const d = m.demandes.find((x) => x.id === a.demande_id);
      const prog = m.differes.some((x) => x.aide_id === a.id);
      return { demande_id: d.id, numero: d.numero, aide_id: a.id, titre: a.titre, prenom: d.personne_prenom, urgence: a.niveau_urgence, depuis: a.ajoutee_le, objectif_le: a.objectif_reponse_le, en_retard: false,
        url: `/admin#demande/${d.numero}`, quoi: prog ? 'programme' : a.etat === 'recue' ? 'rappeler' : 'repondre' }; }),
    envoyer_premier_retour: (a) => { const x = aide(a.p_aide); const d = m.demandes.find((y) => y.id === x.demande_id);
      const appliquer = () => { premierContact(m, x, equipe); message(m, d, { aide_id: x.id, contenu: a.p_texte, auteur_id: equipe.id, auteur_nom: equipe.prenom });
        const f = m.fiches[x.fiche_cle]; (a.p_cartes || []).forEach((id, i) => { const c = f.premier_retour.cartes.find((y) => y.id === id); if (c) m.cartes.push({ id: uid(), demande_id: d.id, aide_id: x.id, genre: 'question', ref: id, texte: c.texte, choix: c.choix || [], saisie: c.saisie === 'texte' || c.saisie === 'piece' ? c.saisie : null, ordre: i + 1, visible: false, creee_le: maintenant() }); });
        const v = m.cartes.filter((c) => c.demande_id === d.id && !c.repondue_le); if (v.length && !v.some((c) => c.visible)) v.sort((p, q) => p.ordre - q.ordre)[0].visible = true;
        x.prochaine_qui = 'vous'; x.prochaine_action = 'répondre aux questions'; };
      if (!a.p_prochaine || !a.p_prochaine.le) return { erreur: 'La prochaine étape est obligatoire.' };
      if (nuit(m) && x.niveau_urgence !== 'rouge') return differer(m, x, 'premier_retour', a.p_texte, equipe, appliquer);
      appliquer(); return { message_id: uid(), pct: x.pct, prochaine_le: a.p_prochaine.le }; },
    envoyer_message_compose: (a) => { const x = aide(a.p_aide); const d = m.demandes.find((y) => y.id === x.demande_id);
      if (!a.p_prochaine || !a.p_prochaine.action) return { erreur: 'La prochaine étape est obligatoire.' };
      if ((a.p_blocs || []).some((b) => typeof b !== 'string')) return { erreur: 'p_blocs : des ids (texte).' };
      const f = m.fiches[x.fiche_cle]; if ((a.p_blocs || []).some((id) => { const b = (f.blocs || []).find((y) => y.id === id); return !b || b.attente_relecture; })) return { erreur: 'Cette réponse attend la relecture de l’avocate.' };
      if (/\{[^}]+\}/.test(a.p_texte)) return { erreur: 'Il reste un champ à remplir.' };
      if ((a.p_blocs || []).some((id) => ((f.blocs || []).find((y) => y.id === id) || {}).famille === 'il_vous_manque') && !(a.p_lignes || []).length) return { erreur: 'Dites quels papiers demander.' };
      const appliquer = () => { premierContact(m, x, equipe); message(m, d, { aide_id: x.id, contenu: a.p_texte, auteur_id: equipe.id, auteur_nom: equipe.prenom, blocs: a.p_blocs || [] });
        for (const l of m.dossier.filter((y) => y.aide_id === x.id && (a.p_lignes || []).includes(y.ligne_id))) l.demandee = true;
        x.prochaine_action = a.p_prochaine.action; x.prochaine_qui = a.p_prochaine.qui; x.prochaine_le = a.p_prochaine.le; };
      if (nuit(m) && x.niveau_urgence !== 'rouge') return differer(m, x, 'compose', a.p_texte, equipe, appliquer);
      appliquer(); return { message_id: uid(), pct: x.pct, prochaine_le: a.p_prochaine.le }; },
    noter_appel: (a) => { const x = aide(a.p_aide); const d = m.demandes.find((y) => y.id === x.demande_id);
      if (!a.p_joint) { message(m, d, { aide_id: x.id, contenu: `${equipe.prenom} a essayé de vous appeler.`, auteur_id: equipe.id, auteur_nom: equipe.prenom }); return { differe: false }; }
      premierContact(m, x, equipe); x._faites.add('appel');
      for (const l of m.dossier.filter((y) => y.aide_id === x.id)) { if ((a.p_lignes || []).includes(l.ligne_id)) { l.demandee = true; l.dans_liste = true; } else if (l.compte) l.etat = 'sans_objet'; }
      recalc(m, x);
      message(m, d, { aide_id: x.id, genre: 'compte_rendu', contenu: `Ce qu’on s’est dit : ${a.p_compte_rendu.dit}\nCe que vous faites : ${a.p_compte_rendu.famille}\nCe que nous faisons : ${a.p_compte_rendu.nous}`, auteur_id: equipe.id, auteur_nom: equipe.prenom });
      if (a.p_prochaine) { x.prochaine_action = a.p_prochaine.action; x.prochaine_qui = a.p_prochaine.qui; x.prochaine_le = a.p_prochaine.le; }
      return { differe: false }; },
    accuser_reception: (a) => { const dd = m.demandes.find((y) => y.id === a.p_demande); if (!dd) return undefined; message(m, dd, { aide_id: null, genre: 'accuse', contenu: 'Bien reçu.', auteur_id: equipe.id, auteur_nom: equipe.prenom }); return { ok: true }; },
    annuler_differe: (a) => { m.differes = m.differes.filter((x) => x.aide_id !== a.p_aide); return { ok: true }; },
    ajouter_aide: (a) => { if ('p_fiche' in a) return { erreur: 'Paramètre inconnu (p_fiche).' };
      const d = m.demandes.find((y) => y.id === a.p_demande); const de = a.p_depuis_aide ? aide(a.p_depuis_aide) : null;
      const pass = de && (m.fiches[de.fiche_cle].passage_main || []).find((p) => p.vers && p.vers.entree);
      const tt = tuileDe(a.p_tuile); const cle = pass ? pass.vers.fiche : tt && (tt.t.tri ? tt.t.tri.choix[a.p_choix_tri].fiche : tt.t.fiche);
      const f = m.fiches[cle];
      const n = { id: uid(), demande_id: d.id, fiche_cle: cle, fiche_version: 1, variante: f.variantes[0].id, tuile_id: a.p_tuile, titre: f.titre, pole_affiche: POLE_DE[cle], etat: 'en_cours', niveau_urgence: 'rouge',
        objectif_mots: null, premiere_reponse_le: maintenant(), ajoutee_le: maintenant(), _faites: new Set(['recue', 'echange']), suite_de: de ? de.id : null, prochaine_qui: 'nous', prochaine_action: 'préparer la suite' };
      if (pass && pass.vers.entree) { for (const e of f.variantes[0].etapes) { n._faites.add(e.id); if (e.id === pass.vers.entree) break; } n._plancher = de.pct; }
      recalc(m, n); m.aides.push(n);
      if (de && pass) { de.etat = 'terminee'; de.issue = 'suite'; de.terminee_le = maintenant(); message(m, d, { aide_id: n.id, genre: 'auto', contenu: '[TEST] Votre demande continue avec le même accompagnant.', auteur_nom: 'Diémé Kunda' }); }
      statut(m, d); return { aide_id: n.id }; },
    // v4 (C1) : même composition que cloturer_aide, sans rien écrire ; refus s'il reste une accolade
    apercu_cloture: (a) => { const x = aide(a.p_aide); const t = composerFin(m, x, a.p_issue, a.p_phrase); return /[{}]/.test(t) ? { erreur: 'Le message de fin de cette aide n’est pas prêt.' } : { texte: t, source: 'fiche' }; },
    cloturer_aide: (a) => { const x = aide(a.p_aide); x.etat = 'terminee'; x.issue = a.p_issue; x.phrase_fin = a.p_phrase; x.terminee_le = maintenant(); if (['reglee', 'confiee'].includes(a.p_issue)) { x._faites = new Set(x.segments ? x.segments.map((s) => s.id) : []); } recalc(m, x);
      const dd = m.demandes.find((y) => y.id === x.demande_id);
      const fin = composerFin(m, x, a.p_issue, a.p_phrase); if (/[{}]/.test(fin)) return { erreur: 'Le message de fin de cette aide n’est pas prêt.' };
      message(m, dd, { aide_id: x.id, genre: 'fin', contenu: fin, auteur_id: equipe.id, auteur_nom: equipe.prenom });
      m.cartes.push({ id: uid(), demande_id: dd.id, aide_id: x.id, genre: 'avis', texte: 'Ça vous a aidé ?', choix: ['Oui', 'Un peu', 'Pas vraiment'], ordre: 99, visible: !m.cartes.some((c) => c.demande_id === dd.id && c.visible && !c.repondue_le), creee_le: maintenant() });
      statut(m, dd); return { pct: x.pct, demande_statut: dd.statut }; },
    regler_urgence: (a) => { const x = aide(a.p_aide); x.niveau_urgence = a.p_niveau; return { ok: true }; },
    franchir_etape: () => ({ ok: true }), piece_a_refaire: (a) => { const l = m.dossier.find((y) => y.aide_id === a.p_aide && y.ligne_id === a.p_ligne); l.etat = 'a_refaire'; l.raison = a.p_raison; return { ok: true }; },
    ranger_piece: () => ({ ok: true }), changer_variante: () => ({ ok: true }),
    demande_par_numero: (a) => { const d = m.demandes.find((x) => x.numero === a.p_numero); return d ? d.id : undefined; },
    fiche_demande: (a) => { const d = m.demandes.find((x) => x.id === a.p_demande); return d ? { personne: { prenom: d.personne_prenom } } : undefined; },
    contact_demande: (a) => { const d = m.demandes.find((x) => x.id === a.p_demande); return d ? { nom: `${d.personne_prenom} Diémé`, telephone: '06 12 34 56 78' } : undefined; },
    marquer_demande_lue: (a) => (m.demandes.some((x) => x.id === a.p_demande) ? null : undefined),
  };
  await ctx.route(/\/rest\/v1\/rpc\/([a-z_]+)/, async (route) => {
    const fn = route.request().url().match(/\/rpc\/([a-z_]+)/)[1];
    if (!rpc[fn]) return route.continue();
    const a = corps(route);
    if (avant) avant(fn, a);
    const r = rpc[fn](a);
    if (r === undefined) return route.continue();     // pas une donnée du faux moteur : la vraie base répond
    m.appels.push({ fn, a });
    if (r && r.erreur) return refus(route, r.erreur);
    return json(route, r && r.data !== undefined ? r.data : r);
  });
  // Lectures et écritures REST sur les demandes du faux moteur
  await ctx.route(/\/rest\/v1\/(demandes|fiches_route|demande_messages|demande_pieces)(\?|$)/, async (route) => {
    const req = route.request(); const u = new URL(req.url()); const table = u.pathname.split('/').pop();
    if (table === 'fiches_route' && req.method() === 'GET') { const cle = (u.searchParams.get('cle') || '').replace('eq.', ''); const f = m.fiches[cle]; return une(route, f ? { cle, version: 1, contenu: { ...f, cle } } : null); }
    if (table === 'demandes' && req.method() === 'GET') {
      const sel = u.searchParams.get('select') || ''; const id = (u.searchParams.get('id') || '').replace('eq.', '');
      if (sel === 'moteur' && id) { const d = m.demandes.find((x) => x.id === id); if (d) return une(route, { moteur: 2 }); return route.continue(); }
      if (sel.includes('auteur_id') && !id && cote === 'famille') {
        const r = await route.fetch(); let liste = []; try { liste = await r.json(); } catch (e) { liste = []; }
        const miennes = m.demandes.filter((d) => d.auteur_id === m.auteur).map((d) => ({ id: d.id, numero: d.numero, service_id: d.sante ? 'sante' : 'demarches', pole_id: null, objet: (m.aides.find((a) => a.demande_id === d.id) || {}).titre, statut: d.statut, sante: d.sante, created_at: d.created_at, auteur_id: d.auteur_id, moteur: 2 }));
        return json(route, [...miennes.reverse(), ...(Array.isArray(liste) ? liste : [])]);
      }
      return route.continue();
    }
    if ((table === 'demande_messages' || table === 'demande_pieces') && req.method() === 'GET') {
      const id = (u.searchParams.get('demande_id') || '').replace('eq.', ''); if (!m.demandes.some((d) => d.id === id)) return route.continue();
      const l = (table === 'demande_messages' ? m.messages : m.pieces).filter((x) => x.demande_id === id);
      return json(route, l);
    }
    if (table === 'demande_messages' && req.method() === 'POST') {
      const b = corps(route); const d = m.demandes.find((x) => x.id === b.demande_id); if (!d) return route.continue();
      const x = message(m, d, { id: b.id || uid(), genre: 'famille', contenu: b.contenu, auteur_id: m.auteur, auteur_nom: m.prenom });
      return une(route, { id: x.id });
    }
    if (table === 'demande_pieces' && req.method() === 'POST') {
      const b = corps(route); const d = m.demandes.find((x) => x.id === b.demande_id); if (!d) return route.continue();
      const l = b.ligne_id ? m.dossier.find((y) => y.aide_id === b.aide_id && y.ligne_id === b.ligne_id) : null;
      const p = { id: uid(), demande_id: d.id, aide_id: b.aide_id, ligne_id: l ? l.ligne_id : null, nom_fichier: b.nom_fichier, chemin: b.chemin, confidentiel: true, created_at: maintenant() };
      m.pieces.push(p); m.appels.push({ fn: 'piece', a: b });
      if (l) { l.etat = 'recue'; l.piece_id = p.id; const x = aide(b.aide_id); const e = (m.fiches[x.fiche_cle].dossier || []).find((y) => y.id === l.ligne_id); if (e && e.preuve_de) x._faites.add(e.preuve_de); recalc(m, x); }
      return json(route, null, 201);
    }
    return route.continue();
  });
  await ctx.route(/\/storage\/v1\/object\/pieces\/demandes\//, (route) => {
    const id = route.request().url().split('/demandes/')[1].split('/')[0];
    if (!m.demandes.some((d) => d.id === id)) return route.continue();
    return json(route, { Key: 'pieces/demandes/' + id, Id: uid() });
  });
  await ctx.route(/\/api\/coffre\/fichier$/, (route) => json(route, { url: 'http://127.0.0.1/__piece_test' }));
}

module.exports = { monde, installer, huitHeures, espace, TUILES };
