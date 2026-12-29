#!/usr/bin/env node
// Import reproductible du référentiel des métiers (ROME 4.0, France Travail, Licence Ouverte Etalab 2.0)
// → lib/referentiels/donnees/metiers.json (lu par la route /api/referentiels, jamais envoyé en entier au navigateur).
//
// Deux entrées possibles (la première est la source officielle, à préférer) :
//   node outils/referentiels/importer-rome.mjs --csv  unix_referentiel_appellation_vXXX_utf8.csv
//        fichier « Référentiel des appellations » téléchargé sur data.gouv.fr (jeu « Répertoire Opérationnel des
//        Métiers et des Emplois (ROME) », France Travail) ou sur francetravail.io ; séparateur ; ou , ; en-tête obligatoire
//        avec une colonne « libelle_appellation_long » et une colonne « code_rome ».
//   node outils/referentiels/importer-rome.mjs --pgdump jobs_appellation.sql
//        copie publique du même référentiel tenue par le GIP de l'inclusion (dépôt gip-inclusion/les-emplois,
//        itou/fixtures/postgres/jobs_appellation.sql), utilisée le 29/12/2026 faute d'accès à data.gouv.fr depuis l'atelier.
//
// Ajoute les domaines (liste existante + 14 grands domaines du ROME) et quelques mots de tous les jours
// (« pompier », « nounou »…) qui renvoient vers une appellation officielle. Aucune donnée personnelle.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const racine = resolve(ici, '..', '..');
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const csv = opt('--csv'), dump = opt('--pgdump');
const sortie = opt('--sortie') ?? resolve(racine, 'lib/referentiels/donnees/metiers.json');
if (!csv && !dump) { console.error('Usage : --csv <fichier officiel> | --pgdump <jobs_appellation.sql> [--sortie chemin]'); process.exit(1); }

const ROME = /^[A-N]\d{4}$/;
/** @type {[string, string][]} libellé, code ROME */
let appellations = [];
let source = '';
if (csv) {
  const lignes = readFileSync(csv, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const sep = lignes[0].includes(';') ? ';' : ',';
  const decoupe = (l) => { // CSV simple avec guillemets
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out;
  };
  const tete = decoupe(lignes[0]).map((h) => h.trim().toLowerCase());
  const iLib = tete.findIndex((h) => h === 'libelle_appellation_long');
  const iRome = tete.findIndex((h) => h === 'code_rome');
  if (iLib < 0 || iRome < 0) { console.error('Colonnes libelle_appellation_long et code_rome introuvables.'); process.exit(1); }
  for (const l of lignes.slice(1)) { const c = decoupe(l); appellations.push([c[iLib]?.trim(), c[iRome]?.trim()]); }
  source = `France Travail, ROME 4.0, fichier ${csv.split('/').pop()}`;
} else {
  let dedans = false;
  for (const l of readFileSync(dump, 'utf8').split('\n')) {
    if (l.startsWith('COPY public.jobs_appellation')) { dedans = true; continue; }
    if (!dedans) continue;
    if (l.startsWith('\\.')) break;
    const c = l.split('\t'); // code, name, full_text, rome_id, updated_at
    appellations.push([c[1]?.trim(), c[3]?.trim()]);
  }
  source = 'France Travail, ROME 4.0 (copie gip-inclusion/les-emplois, jobs_appellation)';
}
appellations = appellations.filter(([l, r]) => l && l.length >= 2 && ROME.test(r ?? ''));
const vus = new Set();
appellations = appellations.filter(([l]) => { const k = l.toLowerCase(); if (vus.has(k)) return false; vus.add(k); return true; })
  .sort((a, b) => a[0].localeCompare(b[0], 'fr'));
if (appellations.length < 5000) { console.error(`Seulement ${appellations.length} appellations : fichier incomplet ?`); process.exit(1); }

// Domaines : liste déjà en service (libellés métiers-et-diplômes, codes ROME) + les 14 grands domaines du ROME.
const ancien = JSON.parse(readFileSync(resolve(ici, 'domaines.json'), 'utf8'));
const GRANDS = [
  ['A', 'Agriculture, pêche, espaces verts, soins aux animaux'], ['B', 'Arts et façonnage d’ouvrages d’art'],
  ['C', 'Banque, assurance, immobilier'], ['D', 'Commerce, vente et grande distribution'], ['E', 'Communication, média et multimédia'],
  ['F', 'Construction, bâtiment et travaux publics'], ['G', 'Hôtellerie-restauration, tourisme, loisirs et animation'], ['H', 'Industrie'],
  ['I', 'Installation et maintenance'], ['J', 'Santé'], ['K', 'Services à la personne et à la collectivité'], ['L', 'Spectacle'],
  ['M', 'Support à l’entreprise (administratif, RH, informatique…)'], ['N', 'Transport et logistique'],
];
const codesDe = (lettre) => [...new Set(appellations.map(([, r]) => r).filter((r) => r.startsWith(lettre)))].sort();
const domaines = [...ancien.map(([d, c]) => [d, c]), ...GRANDS.map(([l, d]) => [d, codesDe(l)]),
  ['Informatique, numérique', codesDe('M18')]];

// Mots de tous les jours → appellation officielle (vérifiée ci-dessous). Le libellé affiché reste celui du ROME.
const ALIAS = [
  ['pompier', 'Sapeur-pompier / Sapeuse-pompière'], ['nounou', 'Assistant maternel / Assistante maternelle'],
  ['femme de ménage', 'Agent / Agente de propreté de locaux'], ['agent de nettoyage', 'Agent / Agente de propreté de locaux'],
  ['agent d’entretien', 'Agent / Agente de propreté de locaux'], ['footballeur', 'Joueur professionnel / Joueuse professionnelle de football'],
  ['chauffeur de bus', 'Conducteur / Conductrice de bus'], ['livreur', 'Chauffeur-livreur / Chauffeuse-livreuse'],
  ['instituteur', 'Professeur / Professeure des écoles'], ['maîtresse d’école', 'Professeur / Professeure des écoles'],
  ['banquier', 'Conseiller / Conseillère de clientèle bancaire'],
  ['vigile', 'Agent / Agente de sécurité'], ['infirmière', 'Infirmier / Infirmière en soins généraux (IDE)'], ['infirmier', 'Infirmier / Infirmière en soins généraux (IDE)'], ['ATSEM', 'Agent territorial spécialisé / Agente territoriale spécialisée des écoles maternelles (ATSEM)'],
  ['routier', 'Conducteur routier / Conductrice routière'], ['manutentionnaire', 'Agent / Agente de conditionnement et de manutention'],
  ['aide à la personne', 'Aide à domicile'], ['auxiliaire de vie sociale', 'Auxiliaire de vie'],
  // demandés par le pôle Éducation (vague 3, P28-11) : sigles et mots courants
  ['CPE', 'Conseiller principal / Conseillère principale d\'éducation'], ['AED', 'Assistant / Assistante d\'éducation'],
  ['surveillant d’école', 'Assistant / Assistante d\'éducation'], ['tresseuse', 'Coiffeur / Coiffeuse'], ['coiffeuse afro', 'Coiffeur / Coiffeuse'],
  ['coiffure afro', 'Coiffeur / Coiffeuse'], ['chauffeur PL', 'Chauffeur / Chauffeuse de poids lourd'], ['poids lourd', 'Chauffeur / Chauffeuse de poids lourd'],
  ['travailleur social', 'Assistant social / Assistante sociale'], ['travailleur social', 'Educateur spécialisé / Educatrice spécialisée'],
  ['commerçant', 'Gérant / Gérante de commerce de détail'], ['commerçant', 'Responsable de magasin'],
  ['hôtesse de l’air', 'Steward / Hôtesse de l\'air'], ['animateur périscolaire', 'Animateur / Animatrice d\'activités périscolaires'],
  ['conducteur RATP', 'Conducteur / Conductrice de métro'], ['agent RATP', 'Agent / Agente de contrôle des transports de voyageurs'],
];
const index = new Map(appellations.map(([l], i) => [l, i]));
const alias = [];
for (const [mot, cible] of ALIAS) {
  if (!index.has(cible)) { console.warn(`Alias ignoré (appellation absente) : ${mot} → ${cible}`); continue; }
  alias.push([mot, index.get(cible)]);
}

const sortieJson = { source, licence: 'Licence Ouverte / Open Licence 2.0 (Etalab)', importe_le: new Date().toISOString().slice(0, 10),
  appellations, domaines, alias };
writeFileSync(sortie, JSON.stringify(sortieJson));
// Petit fichier lu par la page « Mentions légales » (source, licence, date) : le gros fichier reste côté serveur.
writeFileSync(sortie.replace(/\.json$/, '-version.json'), JSON.stringify({ source, licence: sortieJson.licence, importe_le: sortieJson.importe_le, appellations: appellations.length }, null, 1) + '\n');
console.log(`${appellations.length} appellations, ${domaines.length} domaines, ${alias.length} alias → ${sortie}`);
