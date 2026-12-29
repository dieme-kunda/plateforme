// Tests purs des référentiels : node --test lib/referentiels/referentiels.test.ts (Node 22, types effacés à la lecture).
// Les services publics ne sont pas joignables depuis l'atelier : leurs réponses sont des réponses enregistrées
// (lib/referentiels/essais/*.json, forme documentée, valeurs fictives).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore — l'extension .ts est demandée par Node (types effacés) ; le compilateur du projet n'en a pas besoin
import { creerChercheurMetiers, MAX_METIER } from './metiers.ts';
// @ts-ignore
import { formes, valeurCourte, motsRecherche } from './texte.ts';
// @ts-ignore
import { chercherFormationsLocales, niveauDeClasse } from './formations.ts';
// @ts-ignore
import { chercherLieuxAfrique, REGIONS_SENEGAL } from './senegal.ts';
// @ts-ignore
import { lireAdresses, lireCommunes, lireEcoles, lireEntreprises, lireFormations, lireSuperieur, prefixeCP, sessionsParcoursup, urlAdresses, urlCommunes, urlEcoles, urlEntreprises, urlFormations, urlSuperieur } from './distants.ts';
// @ts-ignore
import { composerClasse, classeDe, specialiteDe, cycleDe, CYCLES, TOUTES_CLASSES, chercherClassesListe } from '../classes.ts';

const lire = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const ref = lire('./donnees/metiers.json');
const metiers = creerChercheurMetiers(ref);
const ou = (u: string | null) => new URL(u!).searchParams.get('where') ?? '';
const titres = (q: string) => metiers(q).map((s: any) => s.titre);

test('ROME : plus de 14 000 appellations, sous licence ouverte', () => {
  assert.ok(ref.appellations.length > 14000);
  assert.match(ref.licence, /Licence Ouverte/);
});

test('métiers qui manquaient : pompier, avocat, caissière, agent de sécurité, footballeur, aide à domicile', () => {
  assert.equal(titres('pompier')[0], 'Pompier / Pompière');
  assert.ok(titres('pompier').includes('Sapeur-pompier / Sapeuse-pompière'));
  assert.equal(titres('avocat')[0], 'Avocat / Avocate');
  assert.equal(titres('caissière')[0], 'Caissier / Caissière');
  assert.equal(titres('agent de sécurité')[0], 'Agent / Agente de sécurité');
  assert.ok(titres('footballeur')[0].includes('football'));
  assert.ok(titres('aide a domicile').includes('Aide à domicile'));
  assert.equal(titres('nounou')[0], 'Assistant maternel / Assistante maternelle');
  assert.equal(titres("agent d'entretien")[0], 'Agent / Agente de propreté de locaux', 'apostrophe droite comme courbe');
});

test('les domaines larges passent avant les métiers précis (« commerce »)', () => {
  const r = metiers('commerce');
  assert.equal(r[0].detail, 'Domaine');
  const iE = r.findIndex((s: any) => /e-commerce/i.test(s.titre));
  const iDom = r.findIndex((s: any) => s.detail === 'Domaine');
  assert.ok(iE === -1 || iE > iDom, 'e-commerce ne passe pas devant le domaine');
  assert.ok(!r.slice(0, 3).some((s: any) => /e-commerce/i.test(s.titre)));
});

test('un métier dont le nom est exactement le mot tapé passe devant le domaine (« boulanger »)', () => {
  const r = metiers('boulanger');
  assert.equal(r[0].titre, 'Boulanger / Boulangère');
  assert.equal(r[1].detail, 'Domaine');
});

test('la valeur gardée tient toujours dans profils.metier (80 caractères)', () => {
  for (const [l] of ref.appellations) assert.ok(valeurCourte(l, MAX_METIER).length <= MAX_METIER, l);
  assert.deepEqual(formes('Agent / Agente de sécurité'), { masculin: 'Agent de sécurité', feminin: 'Agente de sécurité' });
  assert.deepEqual(formes('Policier municipal / Policière municipale'), { masculin: 'Policier municipal', feminin: 'Policière municipale' });
});

test('mots vides ignorés, accents et apostrophes sans effet', () => {
  assert.deepEqual(motsRecherche('Collège de Lens'), ['college', 'lens']);
  assert.deepEqual(motsRecherche("aide-soignante d'hôpital"), ['aide', 'soignante', 'hopital']);
});

test('écoles : « collège Lens » cherche aussi dans la ville et le type, le département ne filtre plus tout', () => {
  const u = ou(urlEcoles('collège Lens'));
  assert.match(u, /search\(nom_etablissement, type_etablissement, nom_commune, "college"\)/);
  assert.match(u, /search\(nom_etablissement, type_etablissement, nom_commune, "lens"\)/);
  assert.doesNotMatch(u, /startswith/);
  assert.match(ou(urlEcoles('collège Lens', '93')), /startswith\(code_postal, "93"\)/);
  assert.equal(prefixeCP('2A'), '20');
  assert.equal(prefixeCP('971'), '971');
  assert.equal(prefixeCP('99'), '');
  const r = lireEcoles(lire('./essais/ecoles-college-lens.json'), 'collège Lens');
  assert.equal(r.length, 3);
  assert.equal(r[0].donnees!.ville, 'Lens');
  assert.equal(r[2].donnees!.ville, 'Lens-Lestang', 'la commune exacte passe devant');
  assert.equal(r[0].valeur, 'Collège Exemple, Lens');
  assert.equal(r.find((s: any) => s.titre === 'Collège de Lens Exemple')?.valeur, 'Collège de Lens Exemple', 'pas de ville en double');
  assert.equal(urlEcoles('"'), null);
});

test('supérieur et formations (Parcoursup) : doublons retirés, sessions récentes', () => {
  assert.deepEqual(sessionsParcoursup(new Date('2026-12-29')), ['2026', '2025']);
  assert.deepEqual(sessionsParcoursup(new Date('2027-01-10')), ['2026', '2025']);
  assert.deepEqual(sessionsParcoursup(new Date('2027-03-01')), ['2027', '2026']);
  assert.match(ou(urlSuperieur('IUT Saint-Denis', new Date('2026-12-29'))), /\(annee="2026" or annee="2025"\)/);
  const s = lireSuperieur(lire('./essais/parcoursup-etab.json'));
  assert.equal(s.length, 2);
  assert.equal(s[0].valeur, 'IUT Exemple, Saint-Denis');
  assert.match(ou(urlFormations('bts mco')), /search\(nm, fl, tf, "bts"\)/);
  const f = lireFormations(lire('./essais/parcoursup-formations.json'), 'management');
  assert.equal(f.length, 2);
  assert.equal(f[0].titre, 'Management commercial opérationnel');
});

test('formations locales : le niveau de la classe passe d’abord', () => {
  assert.equal(niveauDeClasse('BTS'), 'BTS');
  assert.equal(niveauDeClasse('Licence 2'), 'Licence');
  assert.equal(niveauDeClasse('Terminale professionnelle'), 'Bac pro');
  assert.equal(niveauDeClasse('6e'), null);
  const r = chercherFormationsLocales('management', 'BTS');
  assert.match(r[0].titre, /^BTS · Management/);
  assert.ok(chercherFormationsLocales('droit').some((s: any) => s.titre === 'Licence · Droit'));
  assert.ok(chercherFormationsLocales('cap cuisine').some((s: any) => s.titre === 'CAP · Cuisine'));
  assert.deepEqual(chercherFormationsLocales('xyzzy', 'BTS'), [], 'le niveau ne fait pas ressortir ce qui ne correspond pas');
  assert.ok(chercherFormationsLocales('mco', 'BTS').every((s: any) => /MCO/.test(s.titre)));
});

test('classe et spécialité : 60 caractères au plus, sigle si besoin', () => {
  assert.equal(composerClasse('BTS', 'Management commercial opérationnel (MCO)'), 'BTS · Management commercial opérationnel (MCO)');
  assert.equal(composerClasse('Licence 2', 'Langues, littératures et civilisations étrangères et régionales (LLCER)'), 'Licence 2 · LLCER');
  assert.ok(composerClasse('Master', 'x'.repeat(90)).length <= 60);
  assert.equal(composerClasse('CP', ''), 'CP');
  assert.equal(classeDe('BTS · MCO'), 'BTS');
  assert.equal(specialiteDe('BTS · MCO'), 'MCO');
  assert.equal(cycleDe('BTS · MCO'), 'sup');
});

test('Sénégal : 14 régions, 46 départements, Ziguinchor et les communes de Casamance', () => {
  assert.equal(REGIONS_SENEGAL.length, 14);
  assert.equal(REGIONS_SENEGAL.flatMap(([, d]) => d).length, 46);
  const z = chercherLieuxAfrique('Ziguinchor');
  assert.equal(z[0].titre, 'Ziguinchor');
  assert.equal(z[0].donnees!.pays, 'Sénégal');
  assert.equal(chercherLieuxAfrique('thionck')[0].titre, 'Thionck-Essyl');
  assert.deepEqual(chercherLieuxAfrique('62300'), []);
  assert.deepEqual(chercherLieuxAfrique('montreuil'), []);
});

test('communes et adresses : code postal et ville remplis, jamais de nom de personne envoyé', () => {
  assert.equal(urlCommunes('62300'), 'https://geo.api.gouv.fr/communes?codePostal=62300&fields=nom%2Ccode%2CcodesPostaux%2CcodeDepartement%2Cdepartement%2Cpopulation&limit=10');
  const c = lireCommunes(lire('./essais/communes-lens.json'), 'Lens');
  assert.equal(c[0].donnees!.code_postal, '62300');
  assert.equal(c[0].donnees!.departement, '62');
  assert.match(urlAdresses('12 rue exemple lens'), /^https:\/\/data\.geopf\.fr\/geocodage\/search\?q=12\+rue\+exemple\+lens&autocomplete=1&limit=6&index=address$/);
  const a = lireAdresses(lire('./essais/adresses.json'));
  assert.equal(a[0].valeur, '12 Rue Exemple 62300 Lens');
  assert.equal(a[0].donnees!.code_postal, '62300');
  assert.equal(a[0].donnees!.ville, 'Lens');
  assert.equal(a[0].donnees!.departement, '62');
  assert.equal(a[1].titre, 'Lens', 'une commune seule garde son libellé');
});

test('situations en tête quand on tape ces mots (étudiant, retraité, sans emploi, au foyer, auto-entrepreneur, fonctionnaire)', () => {
  const premier = (q: string) => metiers(q)[0];
  assert.equal(premier('étudiante').titre, 'Étudiant(e)');
  assert.equal(premier('retraité').titre, 'Retraité(e)');
  assert.equal(premier('chômage').titre, 'Sans emploi, en recherche d’emploi');
  assert.equal(premier('mère au foyer').titre, 'Au foyer');
  assert.equal(premier('auto-entrepreneur').titre, 'Auto-entrepreneur, à son compte');
  assert.equal(premier('fonctionnaire').titre, 'Fonctionnaire');
  assert.equal(premier('fonctionnaire').detail, 'Situation');
  assert.ok(!metiers('boulanger').some((s: any) => s.detail === 'Situation'));
  assert.ok(!metiers('commerce').some((s: any) => s.detail === 'Situation'));
});

test('sigles et mots courants du pôle Éducation (P28-11)', () => {
  const t = (q: string) => titres(q)[0] ?? '';
  assert.match(t('CPE'), /^Conseiller principal/);
  assert.match(t('AESH'), /AESH/);
  assert.match(t('AED'), /^Assistant \/ Assistante d'éducation$/);
  assert.match(t("assistant d'éducation"), /^Assistant \/ Assistante d'éducation/);
  assert.match(t('ATSEM'), /ATSEM/);
  assert.equal(t('sapeur-pompier'), 'Sapeur-pompier / Sapeuse-pompière');
  assert.equal(t('tresseuse'), 'Coiffeur / Coiffeuse');
  assert.equal(t('coiffeuse afro'), 'Coiffeur / Coiffeuse');
  assert.equal(t('chauffeur poids lourd'), 'Chauffeur / Chauffeuse de poids lourd');
  assert.equal(t('chauffeur PL'), 'Chauffeur / Chauffeuse de poids lourd');
  assert.equal(t('agent immobilier'), 'Agent / Agente immobilier');
  assert.ok(titres('commerçant').includes('Gérant / Gérante de commerce de détail'));
  assert.equal(t('agriculteur'), 'Agriculteur / Agricultrice');
  assert.ok(titres('travailleur social').includes('Assistant social / Assistante sociale'));
});

test('classes : nouvelles classes, anciennes valeurs toujours reconnues, 60 caractères', () => {
  for (const c of TOUTES_CLASSES) assert.ok(c.length <= 60, c);
  assert.equal(new Set(TOUTES_CLASSES).size, TOUTES_CLASSES.length, 'pas de doublon');
  for (const ancienne of ['2nde', 'CAP', 'BTS', 'BUT', 'Master', 'CP', 'Licence 2', 'Formation professionnelle']) assert.notEqual(cycleDe(ancienne), '', ancienne);
  assert.equal(cycleDe('BTS · MCO'), 'sup');
  assert.equal(cycleDe('ULIS collège'), 'adapte');
  assert.equal(cycleDe('CM2 (Sénégal)'), 'senegal');
  assert.equal(cycleDe('CM2'), 'primaire');
  assert.equal(cycleDe('3e secondaire (Belgique)'), 'belgique');
  assert.equal(cycleDe('Non scolarisé(e)'), 'situation');
  assert.ok(CYCLES.some((c) => c.cle === 'senegal' && c.classes.includes('CI (Sénégal)')));
  assert.deepEqual(chercherClassesListe('but'), ['BUT 1', 'BUT 2', 'BUT 3']);
  assert.equal(niveauDeClasse('CAP 1re année'), 'CAP');
  assert.equal(niveauDeClasse('BUT 2'), 'BUT');
  assert.equal(niveauDeClasse('Prépa (CPGE)'), 'Prépa');
  assert.equal(niveauDeClasse('PASS (santé)'), 'Santé');
  assert.equal(niveauDeClasse('Formation professionnelle'), 'Titre pro');
  assert.equal(niveauDeClasse('2nde professionnelle'), 'Bac pro');
  assert.equal(niveauDeClasse('Terminale (Sénégal, année du bac)'), null);
});

test('entreprises (réponse enregistrée, forme réelle de l\'API) : nom et commune seulement, jamais les dirigeants', () => {
  const u = new URL(urlEntreprises('  carrefour   montreuil ')!);
  assert.equal(u.host, 'recherche-entreprises.api.gouv.fr');
  assert.equal(u.searchParams.get('q'), 'carrefour montreuil');
  assert.equal(u.searchParams.get('minimal'), 'true');
  assert.ok(!/dirigeant/.test(u.searchParams.get('include') ?? ''), 'les dirigeants ne sont jamais demandés');
  assert.equal(u.searchParams.get('etat_administratif'), 'A');
  assert.equal(urlEntreprises('ca'), null, '3 lettres au moins');
  const r = lireEntreprises(lire('./essais/entreprises.json'));
  assert.deepEqual(r.map((s: any) => s.titre), ['CARREFOUR HYPERMARCHES', 'CARREFOUR FRANCE', 'MAIRIE ESSAI']);
  assert.equal(r[0].detail, 'Montreuil · Entreprise ou organisme', 'établissement ouvert qui correspond : sa commune');
  assert.equal(r[1].detail, 'Mondeville · Entreprise ou organisme', 'établissement fermé : commune du siège');
  assert.equal(r[2].donnees?.ville, 'Villeneuve-la-Garenne');
  const tout = JSON.stringify(r);
  assert.ok(!/JEAN ESSAI|DIRIGEANT|ANCIENNE|NON-DIFFUSIBLE|RUE DE L ESSAI|451321335 01021/.test(tout), 'ni entrepreneur individuel, ni dirigeant, ni fermée, ni adresse');
  for (const s of r) assert.deepEqual(Object.keys(s.donnees ?? {}).sort(), ['source', 'ville']);
  assert.deepEqual(lireEntreprises(null), []);
  assert.deepEqual(lireEntreprises({ results: 'x' }), []);
});
