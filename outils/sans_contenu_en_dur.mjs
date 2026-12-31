#!/usr/bin/env node
// Contrôle « aucun contenu de fiche dans le code » (MOTEUR-DEMANDES-CONCEPTION § 1.5, V12 appliquée au front ; § 6.2 M2).
// Les textes des aides viennent UNIQUEMENT du catalogue en base (fiches_route, catalogue_aides). Ce script échoue si :
//   1. ZONE STRICTE (lib/moteur/**, components/moteur/**) :
//      - une chaîne du code (guillemets, gabarit, texte JSX) contient un mot marqueur d'un domaine d'aide (logement, juridique,
//        mariage, deuil, CAF, retraite, santé, impôts, énergie) ou un mot interdit (V11) ;
//      - une phrase du catalogue (fichiers YAML des fiches, 24 caractères ou plus) y est recopiée ;
//      - le code interprète du HTML (dangerouslySetInnerHTML, innerHTML, outerHTML, insertAdjacentHTML, document.write).
//   2. RESTE DU CODE (components/**, lib/**) : un mot marqueur apparaît dans un fichier qui n'en avait pas, ou plus souvent
//      qu'avant (base figée : outils/sans_contenu_en_dur.base.json). L'ancien moteur garde ses textes ; on n'en ajoute pas.
//      Domaine « mariage » : aucune tolérance hors des fichiers de la base (« jamais les étapes du mariage ailleurs »).
// Usage : node outils/sans_contenu_en_dur.mjs            (contrôle ; code de sortie 1 au moindre écart)
//         node outils/sans_contenu_en_dur.mjs --figer    (réécrit la base : seulement sur décision, jamais pour faire passer)
//         DK_CATALOGUE=<dossier des YAML> pour contrôler aussi les phrases du catalogue (par défaut : le dossier du conseil).
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const RACINE = new URL('..', import.meta.url).pathname;
const BASE = join(RACINE, 'outils', 'sans_contenu_en_dur.base.json');
const CATALOGUE = process.env.DK_CATALOGUE ?? '/home/claude/acteurs/CONSEIL-EXPERTS/06-parcours/catalogue';

// Même liste que le validateur du catalogue (catalogue/outils/lot_b/marqueurs.py), recopiée ici : le front ne lit pas Python.
export const MARQUEURS = {
  logement: ['HLM', 'logement social', 'FSL', 'bailleur', 'quittance', 'DALO', 'Action Logement', '115'],
  juridique: ['commissaire de justice', 'huissier', 'commandement de payer', 'assignation', 'audience', 'tribunal', 'expulsion', 'saisie'],
  mariage: ['mariage', 'acte de mariage', 'dot', 'salle des fêtes', 'mariage coutumier', 'publication des bans', 'fiançailles', 'mariés'],
  deuil: ['capitaine', 'pompe funèbre', 'pompes funèbres', 'rapatriement', '40 jours', 'obsèques', 'défunt', 'acte de décès', 'enterrement', 'condoléances', 'deuil', 'décès'],
  caf: ['CAF', 'Caf', 'RSA', "prime d'activité", 'prime d’activité', 'allocataire', 'trop-perçu'],
  retraite: ['retraite', 'réversion', 'ASPA', 'certificat de vie', 'Carsat'],
  sante: ['carte Vitale', 'ameli', 'C2S', 'complémentaire santé', 'MDPH', 'APA', 'médecin traitant', 'hospitalisation'],
  impots: ['impots.gouv'],
  energie: ['chèque énergie'],
};
export const INTERDITS = ['nationalité', 'titre de séjour', 'pays de naissance', 'religion', 'guide religieux', 'mot de passe', 'code secret',
  'code pin', 'première déclaration en France', 'récépissé de titre'];

const echapper = (m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const estSigle = (m) => (/[A-Z]/.test(m) && m.toUpperCase() === m) || m === 'Caf' || m === 'C2S';
const motif = (m) => new RegExp(`(?<![\\p{L}\\p{N}_])${echapper(m).replace(/['’]/g, "['’]")}(?![\\p{L}\\p{N}_])`, estSigle(m) ? 'u' : 'iu');
const MOTIFS = Object.entries(MARQUEURS).flatMap(([d, ms]) => ms.map((m) => ({ d, m, rx: motif(m) })))
  .concat(INTERDITS.map((m) => ({ d: 'interdit', m, rx: motif(m) })));

/** Chaînes d'un fichier source : littéraux '…', "…", `…` et textes JSX (entre > et <). Les commentaires et les noms ne comptent pas. */
export function chaines(src) {
  const sans = src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  // (31/12, lot Talents) un chemin de module n'est pas du contenu : import … from '…', export … from '…', import '…', import('…'), require('…')
  const sansModules = sans.replace(/(\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])[^'"\n]*\2/g, '$1$2$2');
  const out = [];
  const rx = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
  let m;
  while ((m = rx.exec(sansModules))) out.push(m[0].slice(1, -1));
  // texte JSX : >texte< sans accolade ni balise
  const jsx = /(?<=[>}])([^<>{}`'"]*[\p{L}][^<>{}`'"]*)(?=[<{])/gu;
  while ((m = jsx.exec(sansModules))) { const t = m[1].trim(); if (t && !/^[\s;,).:=&|?!]+$/.test(t) && !/[=;]\s*$/.test(t) && /\s/.test(t)) out.push(t); }
  return out;
}
/** Un littéral qui est une simple clé (snake_case, sans espace ni majuscule) n'est pas du contenu : 'recue', 'en_cours'. */
const cle = (s) => /^[a-z][a-z0-9_]*$/.test(s);

export function marqueursDe(src) {
  const hits = [];
  for (const s of chaines(src)) {
    if (cle(s)) continue;
    for (const { d, m, rx } of MOTIFS) if (rx.test(s)) hits.push({ d, m, s: s.slice(0, 80) });
  }
  return hits;
}

function fichiers(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const st = statSync(p);
    if (st.isDirectory()) { if (n !== 'node_modules' && !n.startsWith('.')) fichiers(p, out); }
    else if (/\.(tsx?|mjs|js)$/.test(n) && !/\.test\.(tsx?|mjs)$/.test(n)) out.push(p);
  }
  return out;
}

/** Phrases du catalogue (YAML), normalisées, de 24 caractères ou plus. Lecture simple ligne à ligne, sans dépendance. */
export function phrasesCatalogue(dir) {
  const out = new Set();
  if (!existsSync(dir)) return out;
  const lire = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== 'outils') lire(p); } else if (n.endsWith('.yaml')) {
    for (const l of readFileSync(p, 'utf8').split('\n')) {
      const m = l.match(/^\s*(?:-\s*)?(?:[a-z_]+:\s*)?['"]?(.+?)['"]?\s*$/);
      if (!m) continue;
      const t = norm(m[1]);
      if (t.length >= 24 && /\s/.test(t) && !/^(https?:|[a-z_]+:$)/.test(t)) out.add(t);
    }
  } } };
  lire(dir);
  return out;
}
export const norm = (s) => String(s).replace(/''/g, "'").replace(/[’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

const HTML_INTERPRETE = /dangerouslySetInnerHTML|\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write\(/;

export function controler({ figer = false } = {}) {
  const ecarts = [];
  const strict = [...fichiers(join(RACINE, 'lib', 'moteur')), ...fichiers(join(RACINE, 'components', 'moteur'))];
  const phrases = phrasesCatalogue(CATALOGUE);
  for (const f of strict) {
    const src = readFileSync(f, 'utf8');
    const r = relative(RACINE, f);
    for (const h of marqueursDe(src)) ecarts.push(`${r} : mot « ${h.m} » (${h.d}) dans « ${h.s} »`);
    if (HTML_INTERPRETE.test(src)) ecarts.push(`${r} : le code interprète du HTML`);
    if (phrases.size) for (const s of chaines(src)) { const t = norm(s); if (t.length >= 24 && phrases.has(t)) ecarts.push(`${r} : phrase du catalogue recopiée « ${s.slice(0, 60)} »`); }
  }
  const tous = [...fichiers(join(RACINE, 'components')), ...fichiers(join(RACINE, 'lib'))]
    .filter((f) => !strict.includes(f));
  const compte = {};
  for (const f of tous) {
    const hits = marqueursDe(readFileSync(f, 'utf8'));
    if (hits.length) compte[relative(RACINE, f)] = { total: hits.length, mariage: hits.filter((h) => h.d === 'mariage').length };
  }
  if (figer) { writeFileSync(BASE, JSON.stringify(compte, null, 1) + '\n'); return { ecarts, strict: strict.length, fige: Object.keys(compte).length }; }
  const base = existsSync(BASE) ? JSON.parse(readFileSync(BASE, 'utf8')) : {};
  for (const [r, c] of Object.entries(compte)) {
    const b = base[r];
    if (!b) ecarts.push(`${r} : ${c.total} mot(s) marqueur(s) dans un fichier qui n'en avait pas`);
    else {
      if (c.total > b.total) ecarts.push(`${r} : ${c.total} mots marqueurs (base : ${b.total})`);
      if (c.mariage > b.mariage) ecarts.push(`${r} : étapes ou mots du mariage ajoutés (${c.mariage}, base : ${b.mariage})`);
    }
  }
  return { ecarts, strict: strict.length, phrases: phrases.size };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const figer = process.argv.includes('--figer');
  const r = controler({ figer });
  if (figer) { console.log(`Base figée : ${r.fige} fichiers de l'ancien code.`); }
  if (r.ecarts.length) { console.error(`ÉCHEC : ${r.ecarts.length} écart(s)\n- ${r.ecarts.join('\n- ')}`); process.exit(1); }
  console.log(`OK : aucun contenu de fiche dans le code (${r.strict} fichiers du moteur contrôlés${r.phrases ? `, ${r.phrases} phrases du catalogue comparées` : ''}).`);
}
