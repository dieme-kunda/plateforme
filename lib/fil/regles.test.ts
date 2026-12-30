// Tests purs des règles du fil : node --test lib/fil/regles.test.ts (Node 22, types effacés à la lecture).
// Jeu du diagnostic (PROPOSITION.md § 1 et § 2.2) : avis membres + site, bonne nouvelle annonce + événement, bon plan à la une + envoyé,
// activité à la une + agenda + sollicitation, démos, arrivées. Règle d'or : aucune clé deux fois sur Aujourd'hui ni sur Nouvelles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — l'extension .ts est demandée par Node (types effacés) ; le compilateur du projet n'en a pas besoin
import { DUREES, clesAujourdhui, construireFil, etiquettes, filtrer, repartirAujourdhui, trierNouvelles, choisirUneChose } from './regles.ts';
import type { ActionPerso, ActuEntree, Sources } from './types';

const NOW = Date.parse('2026-12-28T09:00:00+01:00');
const H = 3600e3, J = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const DEUIL = '40000000-0000-0000-0000-000000000001', BN = '60000000-0000-0000-0000-000000000001';
const FORUM = '10000000-0000-0000-0000-000000000001', BRANLY = '10000000-0000-0000-0000-000000000002', JOOLA = '10000000-0000-0000-0000-000000000003';
const MARIAGE = '10000000-0000-0000-0000-000000000010', CAF = '50000000-0000-0000-0000-000000000001';

const actu = (o: Partial<ActuEntree> & Pick<ActuEntree, 'genre' | 'id' | 'titre'>): ActuEntree =>
  ({ cle: o.genre[0] + o.id, rubrique: 'information', une: false, ordre: null, membres: true, date: 0, src: {}, ...o });

/** Les données du diagnostic. `avecGroupe` : la base donne src.groupe (accueil_fil.sql) ; sinon, la base d'avant. */
function jeu(avecGroupe = true, decalage = 0): Sources {
  const g = (x: string) => (avecGroupe ? { groupe: x } : {});
  const t0 = NOW + decalage;
  return {
    maintenant: t0,
    actualites: [
      actu({ genre: 'evenement', id: FORUM, titre: 'Forum familial Diémé Kunda 2027', rubrique: 'evenement', une: true, ordre: 1, date: Date.parse('2027-01-17T10:00:00+01:00'),
        src: { debut: '2027-01-17T10:00:00+01:00', publie_le: '2026-12-01T10:00:00Z', ...g(`evt:${FORUM}`) }, slug: 'forum-2027' }),
      actu({ genre: 'evenement', id: BRANLY, titre: 'Sortie au musée du quai Branly', rubrique: 'evenement', demo: true, une: false, date: Date.parse('2027-02-07T14:00:00+01:00'),
        src: { demo: true, debut: '2027-02-07T14:00:00+01:00', publie_le: iso(NOW - 2 * J), ...g(`evt:${BRANLY}`) } }),
      actu({ genre: 'evenement', id: JOOLA, titre: 'Cours de joola du samedi', rubrique: 'cours', demo: true, date: Date.parse('2027-01-09T10:00:00+01:00'),
        src: { demo: true, debut: '2027-01-09T10:00:00+01:00', publie_le: iso(NOW - 4 * J), ...g(`evt:${JOOLA}`) } }),
      // l'avis de décès : version membres ET version site (la base d'avant la donnait aux deux)
      actu({ genre: 'annonce', id: 'p-avis-m', titre: 'Avis de décès : Mamadou Badji', rubrique: 'carnet', src: { publie_le: iso(NOW - 20 * H), action_url: `/espace#deuil/${DEUIL}`, ...g(`deuil:${DEUIL}`) } }),
      actu({ genre: 'annonce', id: 'p-avis-s', titre: 'Avis de décès : Mamadou Badji', rubrique: 'carnet', membres: false, src: { publie_le: iso(NOW - 20 * H), action_url: '/connexion?creer=1', ...g(`deuil:${DEUIL}`) } }),
      // la bonne nouvelle : sa publication (carnet) et son événement d'agenda
      actu({ genre: 'annonce', id: 'p-mariage', titre: 'Mariage de Fatou et Ibrahima', rubrique: 'carnet', src: { publie_le: iso(NOW - J), ...g(`bn:${BN}`) } }),
      actu({ genre: 'evenement', id: MARIAGE, titre: 'Mariage de Fatou et Ibrahima', rubrique: 'evenement', date: Date.parse('2027-01-23T15:00:00+01:00'),
        src: { debut: '2027-01-23T15:00:00+01:00', publie_le: iso(NOW - J), ...g(`bn:${BN}`) } }),
      // le bon plan mis à la une ET envoyé
      actu({ genre: 'ressource', id: CAF, titre: 'Simulateur de la prime d’activité', rubrique: 'ressource', une: true, ordre: 2, src: { publie_le: iso(NOW - J), ...g(`res:${CAF}`) } }),
      actu({ genre: 'annonce', id: 'p-forum', titre: 'Les inscriptions au forum sont ouvertes', src: { publie_le: iso(NOW - 2 * J), ...g('pub:p-forum') } }),
      actu({ genre: 'annonce', id: 'p-cours', titre: 'Les cours du soir commencent', rubrique: 'cours', demo: true, une: true, ordre: 3, src: { publie_le: iso(NOW - 3 * J), ...g('pub:p-cours') } }),
      actu({ genre: 'annonce', id: 'p-appel', titre: 'Appel aux dons : le puits de Batinding', rubrique: 'appel', demo: true, src: { publie_le: iso(NOW - 5 * J), ...g('pub:p-appel') } }),
    ],
    deuils: [{ id: DEUIL, titre: 'Avis de décès : Mamadou Badji', defunt_nom: 'Mamadou Badji', role: 'membre', diffuse_le: iso(NOW - 20 * H), avis_statut: 'diffuse' }],
    bonnesNouvelles: [{ id: BN, titre: 'Mariage de Fatou et Ibrahima', publication_id: 'p-mariage', publie_le: iso(NOW - J), peut_feliciter: true,
      evenement: { id: MARIAGE, debut: '2027-01-23T15:00:00+01:00', titre: 'Mariage de Fatou et Ibrahima' } }],
    arrivees: [
      { profil_id: 'a7', prenom: 'Anna', arrive_le: iso(NOW - J) }, { profil_id: 'a8', prenom: 'Djibril', arrive_le: iso(NOW - 3 * J) },
      { profil_id: 'a9', prenom: 'Moustapha', arrive_le: iso(NOW - 5 * J) },
    ],
    pourMoi: [{ id: CAF, titre: 'Simulateur de la prime d’activité', vu: false, le: iso(NOW - 10 * H) }],
    sollicitations: [{ evenement_id: BRANLY, titre: 'Sortie au musée du quai Branly', debut: '2027-02-07T14:00:00+01:00', raison: 'pour_ma_famille', nouvelle: true }],
    evenementsDemo: [{ id: JOOLA, titre: 'Cours de joola du samedi', debut: '2027-01-09T10:00:00+01:00', type: 'cours', demo: true }],
    inscriptions: [FORUM],
  };
}
const ACTIONS: ActionPerso[] = [
  { cle: 'famille', titre: 'Présenter ma famille', bouton: 'Commencer', priorite: 6 },
  { cle: 'notifications', titre: 'Être prévenu sur ce téléphone', bouton: 'Activer', priorite: 6 },
];
const doublons = (l: (string | undefined)[]) => l.filter((x, i) => l.indexOf(x) !== i);

test('une clé, une fois : Aujourd’hui', () => {
  for (const avecGroupe of [true, false]) {
    const s = jeu(avecGroupe);
    const a = repartirAujourdhui(construireFil(s), ACTIONS, s.maintenant);
    assert.deepEqual(doublons(clesAujourdhui(a)), [], `doublon (groupe ${avecGroupe})`);
    // aucun titre deux fois non plus (le contrôle visible du président)
    const titres = [a.uneChose?.genre === 'element' ? a.uneChose.el.titre : a.uneChose?.a.titre, ...a.aussiPourVous.map((v) => (v.genre === 'element' ? v.el.titre : v.a.titre)),
      ...a.dansLaFamille.map((x) => x.titre), ...a.prochainesDates.map((x) => x.titre), ...a.nouvelles.map((x) => x.titre)];
    assert.deepEqual(doublons(titres), [], `titre en double (groupe ${avecGroupe}) : ${titres.join(' | ')}`);
  }
});

test('une clé, une fois : Nouvelles (et à chaque filtre)', () => {
  for (const avecGroupe of [true, false]) {
    const s = jeu(avecGroupe);
    const { une, reste } = trierNouvelles(construireFil(s), s.maintenant);
    const cles = [...une, ...reste].map((x) => x.cle);
    assert.deepEqual(doublons(cles), []);
    assert.equal(cles.filter((c) => c === `deuil:${DEUIL}`).length, 1, 'l’avis une seule fois (jamais la version site en plus)');
    assert.equal(cles.filter((c) => c === `bn:${BN}`).length, 1, 'la bonne nouvelle : une ligne pour l’annonce et l’événement');
    for (const f of ['tout', 'pour_vous', 'famille', 'rendez_vous', 'bons_plans'] as const) {
      assert.deepEqual(doublons([...filtrer(une, f), ...filtrer(reste, f)].map((x) => x.cle)), [], f);
    }
  }
});

test('l’avis de décès : en grand 72 h, puis « Dans la famille » jusqu’au 7e jour, puis Nouvelles seulement', () => {
  let s = jeu();
  let a = repartirAujourdhui(construireFil(s), ACTIONS, s.maintenant);
  assert.equal(a.uneChose?.genre === 'element' && a.uneChose.el.cle, `deuil:${DEUIL}`);
  assert.ok(!a.dansLaFamille.some((x) => x.cle === `deuil:${DEUIL}`), 'pas répété dans la famille');
  s = jeu(true, 4 * J);
  a = repartirAujourdhui(construireFil(s), ACTIONS, s.maintenant);
  assert.ok(!(a.uneChose?.genre === 'element' && a.uneChose.el.type === 'deuil'), 'plus en grand après 72 h');
  assert.ok(a.dansLaFamille.some((x) => x.cle === `deuil:${DEUIL}`), 'dans la famille au 4e jour');
  s = jeu(true, 8 * J);
  a = repartirAujourdhui(construireFil(s), ACTIONS, s.maintenant);
  assert.ok(!clesAujourdhui(a).includes(`deuil:${DEUIL}`), 'sort d’Aujourd’hui après 7 jours');
  const n = trierNouvelles(construireFil(s), s.maintenant);
  assert.ok(filtrer(n.reste, 'famille').some((x) => x.cle === `deuil:${DEUIL}`), 'dans Nouvelles, filtre Famille');
  s = jeu(true, 80 * J);
  assert.ok(!trierNouvelles(construireFil(s), s.maintenant).reste.some((x) => x.cle === `deuil:${DEUIL}`), 'plus dans Nouvelles après 75 jours');
});

test('priorité de la chose mise en avant', () => {
  const s = jeu();
  const fil = construireFil(s);
  const carte: ActionPerso = { cle: 'carte', titre: 'Activer ma carte', bouton: 'Voir comment', priorite: 3 };
  // décision du président (28/12) : l'avis de moins de 72 h reste en grand pour tous, même avec une carte à activer (vérification du 28/12) ;
  // la carte passe alors en tête d'« Aussi pour vous », et l'avis n'est pas répété dans « Dans la famille »
  const a = repartirAujourdhui(fil, [carte, ...ACTIONS], s.maintenant);
  assert.equal(a.uneChose?.genre === 'element' && a.uneChose.el.cle, `deuil:${DEUIL}`);
  assert.equal(a.aussiPourVous[0]?.genre === 'action' && a.aussiPourVous[0].a.cle, 'carte');
  assert.ok(!a.dansLaFamille.some((x) => x.cle === `deuil:${DEUIL}`));
  // après 72 h, la carte passe en grand et l'avis descend dans « Dans la famille »
  const t4 = s.maintenant + 80 * 3600e3;
  const a4 = repartirAujourdhui(fil, [carte, ...ACTIONS], t4);
  assert.equal(a4.uneChose?.genre === 'action' && a4.uneChose.a.cle, 'carte');
  assert.ok(a4.dansLaFamille.some((x) => x.cle === `deuil:${DEUIL}`));
  // …mais jamais avant le deuil de ma famille
  const s2 = jeu(); s2.deuils[0].role = 'famille';
  assert.equal(choisirUneChose(construireFil(s2), [carte], s2.maintenant)?.genre, 'element');
  // sans avis : le premier contenu à la une où je ne suis pas inscrit (le forum, inscrit, est sauté)
  const s3 = jeu(); s3.deuils = []; s3.actualites = s3.actualites.filter((x) => !x.titre.startsWith('Avis'));
  const c = choisirUneChose(construireFil(s3), ACTIONS, s3.maintenant);
  assert.equal(c?.genre, 'action', 'le forum est à la une mais j’y suis inscrit : la première chose à faire');
  // conseil produit (30/12) : « Créer mon mot de passe » n'est jamais la chose du jour ; à sa place, la prochaine date (le forum)
  const mdp: ActionPerso = { cle: 'mdp', titre: 'Créer mon mot de passe', bouton: 'Créer', priorite: 5 };
  const c2 = choisirUneChose(construireFil(s3), [mdp, ...ACTIONS], s3.maintenant);
  assert.equal(c2?.genre, 'element', 'le mot de passe cède la place à la prochaine date');
  const a5 = repartirAujourdhui(construireFil(s3), [mdp, ...ACTIONS], s3.maintenant);
  assert.ok(!(a5.uneChose?.genre === 'action' && a5.uneChose.a.cle === 'mdp'), 'le mot de passe n’est pas la chose du jour');
  assert.ok(a5.aussiPourVous.some((v) => v.genre === 'action' && v.a.cle === 'notifications'), 'la ligne du téléphone reste dans « Aussi pour vous »');
});

test('ce qui est plus haut n’est pas répété plus bas', () => {
  const s = jeu();
  const a = repartirAujourdhui(construireFil(s), ACTIONS, s.maintenant);
  const caf = `res:${CAF}`;
  assert.ok(a.aussiPourVous.some((v) => v.genre === 'element' && v.el.cle === caf), 'le bon plan envoyé : Aussi pour vous');
  assert.ok(!a.nouvelles.some((x) => x.cle === caf), 'pas répété dans les nouvelles');
  assert.ok(a.dansLaFamille.some((x) => x.cle === `bn:${BN}`), 'le mariage : une ligne dans la famille');
  assert.ok(!a.prochainesDates.some((x) => x.cle === `bn:${BN}`), 'son événement n’est pas répété dans les dates');
  const forum = a.prochainesDates.find((x) => x.cle === `evt:${FORUM}`);
  assert.ok(forum?.inscrit, 'le forum dans les dates, inscrit');
  assert.ok(!a.nouvelles.some((x) => x.cle === `evt:${FORUM}`));
  const arr = a.dansLaFamille.find((x) => x.type === 'arrivees');
  assert.equal(arr?.titre, '3 nouveaux membres', 'les arrivées en une ligne groupée');
  assert.ok(a.aussiPourVous.length <= 3 && a.dansLaFamille.length <= 3 && a.prochainesDates.length <= 3 && a.nouvelles.length <= 3);
});

test('À la une : 3 au plus, jamais de remplissage', () => {
  const s = jeu();
  for (let i = 0; i < 4; i++) s.actualites.push(actu({ genre: 'annonce', id: `u${i}`, titre: `Une ${i}`, une: true, ordre: 10 + i, src: { publie_le: iso(NOW - i * H), groupe: `pub:u${i}` } }));
  const { une } = trierNouvelles(construireFil(s), s.maintenant);
  assert.equal(une.length, DUREES.uneMax);
  const s2 = jeu(); s2.actualites.forEach((x) => { x.une = false; x.ordre = null; });
  assert.equal(trierNouvelles(construireFil(s2), s2.maintenant).une.length, 0, 'sans contenu à la une : rien n’y est ajouté');
});

test('Nouvelles : à la une dans l’ordre de la Communication, puis le plus récent en haut', () => {
  const s = jeu();
  const { une, reste } = trierNouvelles(construireFil(s), s.maintenant);
  assert.deepEqual(une.map((x) => x.cle), [`evt:${FORUM}`, `res:${CAF}`, 'pub:p-cours']);
  for (let i = 1; i < reste.length; i++) assert.ok(reste[i - 1].publieLe >= reste[i].publieLe, 'du plus récent au plus ancien');
});

test('2 étiquettes au plus, « Démo » à la place du type', () => {
  const s = jeu();
  for (const x of construireFil(s)) {
    const e = etiquettes(x, s.maintenant);
    assert.ok(e.length <= 2, `${x.titre} : ${e.join(', ')}`);
    assert.ok(!e.includes('Membres') && !e.includes('À la une'));
    if (x.demo) assert.equal(e[0], 'Démo');
  }
});
