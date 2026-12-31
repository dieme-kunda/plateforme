// Tests purs du moteur côté écran (écrits AVANT le code, § 6.2 M2/M3) : node --test lib/moteur/moteur.test.ts
// Données inventées, isolées ici : aucun texte de fiche réel, aucune donnée simulée dans le code livré.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — extension .ts demandée par Node (types effacés) ; le compilateur du projet n'en a pas besoin
import { morceaux, hrefSur } from './texteSur.ts';
// @ts-ignore
import { remplir, champsDe, composerMessage, liensHorsFiche, jourOuvre, datePassee, liensDe } from './composer.ts';
// @ts-ignore
// @ts-ignore
import { etatMoteur } from './presence.ts';
// @ts-ignore
import { cheminPiece, nomPiece, nomAffiche, extension, NOM_IDENTITE } from './pieces.ts';
// @ts-ignore
import { aidesActives, aidesHistorique, carteVisible, etatsFrise, ligneTour, groupesDossier, lignesPourPiece, questionVisible, barreSansChute, aideAffichee, blocsPrets, cartesPremierRetour } from './affichage.ts';

/* ---------------------------------------------------------------- Affichage sûr (MD14) */
test('le HTML est affiché tel quel, jamais interprété', () => {
  const m = morceaux('Bonjour <b>Awa</b> <img src=x onerror=alert(1)> <script>alert(2)</script>');
  const tout = m.map((x: any) => x.v ?? '').join('');
  assert.ok(tout.includes('<b>Awa</b>'));
  assert.ok(tout.includes('<img src=x onerror=alert(1)>'));
  assert.ok(m.every((x: any) => x.t === 'texte' || x.t === 'br' || x.t === 'para'));
});
test('gras et liens du catalogue, sans HTML', () => {
  const m = morceaux('Voir **le site** : [Fiche officielle](https://exemple.gouv.fr/a) ou https://exemple.gouv.fr/b.');
  assert.deepEqual(m.filter((x: any) => x.t === 'gras').map((x: any) => x.v), ['le site']);
  const liens: any[] = m.filter((x: any) => x.t === 'lien');
  assert.equal(liens.length, 2);
  assert.equal(liens[0].v, 'Fiche officielle'); assert.equal(liens[0].href, 'https://exemple.gouv.fr/a');
  assert.equal(liens[1].href, 'https://exemple.gouv.fr/b'); // le point final ne fait pas partie du lien
});
test('un lien javascript: ou data: reste du texte', () => {
  assert.equal(hrefSur('javascript:alert(1)'), null);
  assert.equal(hrefSur('data:text/html,<b>x</b>'), null);
  assert.equal(hrefSur('tel:+33612345678'), 'tel:+33612345678');
  const m = morceaux('[clic](javascript:alert(1))');
  assert.ok(m.every((x: any) => x.t !== 'lien'));
});
test('paragraphes et retours à la ligne', () => {
  const m = morceaux('Ligne 1\nLigne 2\n\nParagraphe 2');
  assert.deepEqual(m.map((x: any) => x.t), ['texte', 'br', 'texte', 'para', 'texte']);
});

/* ---------------------------------------------------------------- Composer (C5 : le navigateur prépare, la base contrôle) */
test('champs d’un gabarit, obligatoires et à compléter', () => {
  assert.deepEqual(champsDe('Le {jour} à {heure}, {?lieu exact}. {prochaine.action}'), ['jour', 'heure', '?lieu exact', 'prochaine.action']);
});
test('remplir : les champs connus sont remplacés, les manquants sont signalés', () => {
  const r = remplir('Bonjour {prenom}, rendez-vous le {jour} à {heure}.', { prenom: 'Awa', jour: 'jeudi 14 janvier' });
  assert.equal(r.texte, 'Bonjour Awa, rendez-vous le jeudi 14 janvier à {heure}.');
  assert.deepEqual(r.manquants, ['heure']);
});
test('remplir ne fabrique jamais de HTML et garde le texte saisi tel quel', () => {
  const r = remplir('Le {lieu}.', { lieu: '<b>mairie</b>' });
  assert.equal(r.texte, 'Le <b>mairie</b>.');
});
test('composer : ordre fixe (bonjour, réponses cochées, prochaine étape, signature)', () => {
  const t = composerMessage({
    prenom: 'Awa', signature: 'Kady, pôle Exemple, Diémé Kunda',
    blocs: [{ texte: 'Premier bloc.' }, { texte: 'Second bloc.' }],
    prochaine: { gabarit: 'Prochaine étape : {prochaine.action}. C’est à {prochaine.qui}. Avant le {prochaine.le}.', action: 'envoyer le papier', qui: 'vous', le: '2027-01-14' },
  });
  assert.equal(t.texte, 'Bonjour Awa,\n\nPremier bloc.\n\nSecond bloc.\n\nProchaine étape : envoyer le papier. C’est à vous. Avant le jeudi 14 janvier.\n\nKady, pôle Exemple, Diémé Kunda');
  assert.deepEqual(t.manquants, []);
});
test('composer : sans prochaine étape, le message n’est pas prêt', () => {
  const t = composerMessage({ prenom: 'Awa', signature: 'K', blocs: [{ texte: 'Un.' }], prochaine: null });
  assert.equal(t.pret, false);
  assert.match(t.raison ?? '', /prochaine étape/i);
});
test('lien tapé à la main hors des actions de la fiche : avertissement (m4)', () => {
  const fiche = ['https://officiel.gouv.fr/a', 'https://officiel.gouv.fr/b'];
  assert.deepEqual(liensHorsFiche('Voir https://officiel.gouv.fr/a et https://inconnu.example/x.', fiche), ['https://inconnu.example/x']);
  assert.deepEqual(liensHorsFiche('Rien ici', fiche), []);
  assert.deepEqual(liensDe('a https://x.fr/y, b'), ['https://x.fr/y']);
  // liens de fiche en objets {url, verifie_le} (format des fiches) : pas de plantage
  assert.deepEqual(liensHorsFiche('Voir https://officiel.gouv.fr/a', [{ url: 'https://officiel.gouv.fr/a', verifie_le: '2026-12-30' }, 42, null]), []);
});
test('dates : un dimanche passe au lundi ; une date passée est refusée (MD14)', () => {
  assert.equal(jourOuvre('2027-01-10'), '2027-01-11'); // dimanche → lundi
  assert.equal(jourOuvre('2027-01-09'), '2027-01-11'); // samedi → lundi
  assert.equal(jourOuvre('2027-01-12'), '2027-01-12');
  assert.equal(jourOuvre('2027-01-01'), '2027-01-04'); // 1er janvier (vendredi) → lundi
  assert.equal(jourOuvre('2027-03-29'), '2027-03-30'); // lundi de Pâques 2027
  assert.equal(jourOuvre('2027-05-06'), '2027-05-07'); // Ascension 2027
  assert.equal(datePassee('2027-01-02', new Date('2027-01-03T10:00:00+01:00')), true);
  assert.equal(datePassee('2027-01-03', new Date('2027-01-03T10:00:00+01:00')), false);
});

/* ---------------------------------------------------------------- Affichage côté famille */
const A = (o: any) => ({ demande_id: 'd', fiche_version: 1, tuile_id: 't', niveau_urgence: 'vert', ajoutee_le: '2027-01-04T10:00:00Z', pct: 10, etat: 'recue', titre: 'Aide', ...o });
test('frise : Reçue, En cours, Terminée', () => {
  assert.deepEqual(etatsFrise('recue').map((x: any) => x.etat), ['la', 'avenir', 'avenir']);
  assert.deepEqual(etatsFrise('en_cours').map((x: any) => x.etat), ['ok', 'la', 'avenir']);
  assert.deepEqual(etatsFrise('terminee').map((x: any) => x.etat), ['ok', 'ok', 'ok']);
  assert.deepEqual(etatsFrise('recue').map((x: any) => x.nom), ['Reçue', 'En cours', 'Terminée']);
});
test('une seule carte à boutons visible à la fois', () => {
  const c = (id: string, o: any = {}) => ({ id, genre: 'question', texte: id, choix: ['Oui'], visible: false, creee_le: '2027-01-04', ...o });
  assert.equal(carteVisible([c('a'), c('b', { visible: true }), c('c', { visible: true })])?.id, 'b');
  assert.equal(carteVisible([c('a', { visible: true, repondue_le: '2027-01-05' })]), null);
  assert.equal(carteVisible([]), null);
});
test('ligne « à qui » datée', () => {
  assert.deepEqual(ligneTour(A({ prochaine_qui: 'vous', prochaine_action: 'envoyer la photo', prochaine_le: '2027-01-14' })), { genre: 'vous', texte: 'C’est à vous : envoyer la photo, avant le jeudi 14 janvier' });
  assert.deepEqual(ligneTour(A({ prochaine_qui: 'nous', prochaine_action: 'vous appeler', prochaine_le: null })), { genre: 'nous', texte: 'C’est à nous : vous appeler' });
  assert.equal(ligneTour(A({ etat: 'terminee' })).genre, 'fini');
  assert.deepEqual(ligneTour(A({ tour: 'nous', tour_texte: 'C’est à nous · avant le lundi 4 janvier' })), { genre: 'nous', texte: 'C’est à nous · avant le lundi 4 janvier' });
  assert.deepEqual(ligneTour(A({ tour: 'organisme', tour_texte: 'On attend la réponse du service', prochaine_action: null })), { genre: 'organisme', texte: 'On attend la réponse du service' });
});
test('J1 → J2 : J1 sort des aides actives, J2 prend sa place, la barre ne chute pas', () => {
  const avant = [A({ id: 'l1', fiche_cle: 'X1', pct: 50, ajoutee_le: '2027-01-02T10:00:00Z', etat: 'en_cours' }), A({ id: 'j1', fiche_cle: 'Y1', pct: 45, ajoutee_le: '2027-01-04T10:00:00Z', etat: 'en_cours' })];
  const apres = [avant[0], A({ id: 'j1', fiche_cle: 'Y1', pct: 45, etat: 'terminee', issue: 'suite', ajoutee_le: '2027-01-04T10:00:00Z' }),
    A({ id: 'j2', fiche_cle: 'Y2', pct: 50, etat: 'en_cours', suite_de: 'j1', ajoutee_le: '2027-01-06T10:00:00Z' })];
  assert.deepEqual(aidesActives(avant).map((x: any) => x.id), ['l1', 'j1']);
  assert.deepEqual(aidesActives(apres).map((x: any) => x.id), ['l1', 'j2']);
  assert.deepEqual(aidesHistorique(apres).map((x: any) => x.id), ['j1']);
  assert.deepEqual(barreSansChute(avant, apres), []);
  const chute = [avant[0], { ...apres[1] }, { ...apres[2], pct: 30 }];
  assert.equal(barreSansChute(avant, chute).length, 1);
});
test('aide minimale : pas de barre', () => {
  assert.equal(aideAffichee(A({ pct: null, fiche_cle: 'MIN' })).barre, false);
  assert.equal(aideAffichee(A({ pct: 20, segments: [{ id: 'recue', nom: 'Reçue', palier: 10, fait: 1 }] })).barre, true);
});
test('dossier : À envoyer, À faire chez vous, Reçu, À refaire', () => {
  const L = (ligne_id: string, o: any) => ({ aide_id: 'a', ligne_id, nom: ligne_id, va: 'M', demandee: true, etat: 'attendue', ...o });
  const g = groupesDossier([L('m1', {}), L('s1', { va: 'S' }), L('r1', { etat: 'recue' }), L('f1', { va: 'S', etat: 'faite_famille' }), L('x1', { etat: 'a_refaire', raison: 'illisible' }),
    L('nd', { demandee: false }), L('so', { etat: 'sans_objet' })]);
  assert.deepEqual(g.aEnvoyer.map((x: any) => x.ligne_id), ['m1']);
  assert.deepEqual(g.chezVous.map((x: any) => x.ligne_id), ['s1']);
  assert.deepEqual(g.recu.map((x: any) => x.ligne_id), ['r1', 'f1']);
  assert.deepEqual(g.aRefaire.map((x: any) => x.ligne_id), ['x1']);
});
test('« C’est pour : » seulement les lignes demandées, non reçues, en M, des aides ouvertes', () => {
  const esp: any = {
    aides: [A({ id: 'a1', etat: 'en_cours', titre: 'Aide 1' }), A({ id: 'a2', etat: 'terminee', titre: 'Aide 2' })],
    dossier: [
      { aide_id: 'a1', ligne_id: 'ok', nom: 'Papier A', va: 'M', demandee: true, etat: 'attendue' },
      { aide_id: 'a1', ligne_id: 'refaire', nom: 'Papier B', va: 'M', demandee: true, etat: 'a_refaire' },
      { aide_id: 'a1', ligne_id: 's', nom: 'Papier S', va: 'S', demandee: true, etat: 'attendue' },
      { aide_id: 'a1', ligne_id: 'nd', nom: 'Non demandé', va: 'M', demandee: false, etat: 'attendue' },
      { aide_id: 'a1', ligne_id: 'recu', nom: 'Reçu', va: 'M', demandee: true, etat: 'recue' },
      { aide_id: 'a2', ligne_id: 'ferme', nom: 'Aide finie', va: 'M', demandee: true, etat: 'attendue' },
    ],
  };
  assert.deepEqual(lignesPourPiece(esp).map((x: any) => x.ligne_id), ['ok', 'refaire']);
});
test('questions du dépôt : condition sur une réponse précédente', () => {
  const q = { id: 'q3', texte: 'Q3', choix: ['Oui', 'Non'], si: { question: 'q1', valeurs: ['Oui'] } };
  assert.equal(questionVisible(q, { q1: 'Oui' }), true);
  assert.equal(questionVisible(q, { q1: 'Non' }), false);
  assert.equal(questionVisible({ id: 'q1', texte: 'Q1' }, {}), true);
});

/* ---------------------------------------------------------------- Côté équipe */
test('réponses prêtes : en attente de relecture = grisées, non cochables', () => {
  const fiche: any = { blocs: [
    { id: 'b1', famille: 'info', titre: 'Un', texte: 'Texte un' },
    { id: 'b2', famille: 'info', titre: 'Deux', texte: 'Texte deux', attente_relecture: 'maitre_afula' },
    { id: 'b3', famille: 'prochaine', titre: 'Prochaine', texte: 'Prochaine étape : {prochaine.action}.' },
  ] };
  const b = blocsPrets(fiche);
  assert.deepEqual(b.cochables.map((x: any) => x.id), ['b1']);
  assert.deepEqual(b.grises.map((x: any) => x.id), ['b2']);
  assert.equal(b.prochaine?.id, 'b3');
});
test('premier retour : 3 questions au plus, celles en relecture grisées', () => {
  const fiche: any = { premier_retour: { cartes: [{ id: 'c1', texte: '1' }, { id: 'c2', texte: '2', attente_relecture: 'maitre_afula' }, { id: 'c3', texte: '3' }, { id: 'c4', texte: '4' }] } };
  const r = cartesPremierRetour(fiche);
  assert.deepEqual(r.cartes.map((x: any) => x.id), ['c1', 'c3', 'c4']);
  assert.equal(r.max, 3);
  assert.deepEqual(r.grises.map((x: any) => x.id), ['c2']);
});

/* ---------------------------------------------------------------- Pièces : chemin opaque, nom jamais tiré du fichier d'origine */
test('le chemin de stockage est opaque, jamais dérivé du nom d’origine', () => {
  const d = '11111111-2222-4333-8444-555555555555', u = '99999999-8888-4777-8666-555555555555';
  const ext = extension('titre_de_sejour_passeport_senegal.JPEG', 'image/jpeg');
  const c = cheminPiece(d, u, ext);
  assert.equal(c, `demandes/${d}/${u}.jpg`);
  assert.ok(!/titre|sejour|passeport|senegal/i.test(c));
  assert.throws(() => cheminPiece('../x', u, 'jpg'));
});
test('le nom envoyé est celui de la ligne ; une pièce d’identité s’appelle toujours « Pièce d’identité »', () => {
  assert.equal(nomPiece({ ligne: 'attestation', nomLigne: 'Attestation d’enregistrement', ext: 'png' }), 'Attestation d’enregistrement.png');
  assert.equal(nomPiece({ ligne: 'piece_identite', nomLigne: 'Passeport sénégalais', ext: 'jpg' }), `${NOM_IDENTITE}.jpg`);
  assert.equal(nomPiece({ ligne: 'x', nature: 'identite', nomLigne: 'Titre de séjour', ext: 'pdf' }), `${NOM_IDENTITE}.pdf`);
  assert.equal(nomPiece({ ligne: null, ext: 'mp3', defaut: 'Message vocal' }), 'Message vocal.mp3');
  assert.equal(nomAffiche({ nom_fichier: 'passeport_senegal.jpg', ligne_id: 'piece_identite' }), NOM_IDENTITE);
  assert.equal(nomAffiche({ nom_fichier: 'x.jpg', libelle: 'Pièce d’identité' }), NOM_IDENTITE);
});

/* ---------------------------------------------------------------- Présence du moteur (ordre de mise en ligne) */
test('sans le moteur, ou avec M0 seul, l’écran garde l’ancien formulaire', () => {
  const absente = { code: 'PGRST202', message: 'Could not find the function public.catalogue_depot' };
  const refus = { code: 'P0001', message: 'Cette demande n’existe pas.', hint: 'dk_refus' };
  const cat = { version: 1, carte_valable: true, poles: [{ id: 'x', affiche: 'X', tuiles: [] }] };
  assert.equal(etatMoteur({ catalogue: null, erreurCatalogue: absente, erreurSonde: absente }), 'absent');      // production sans moteur
  assert.equal(etatMoteur({ catalogue: cat, erreurCatalogue: null, erreurSonde: { ...absente, message: 'Could not find the function public.espace_moteur' } }), 'partiel'); // M0 sans M1
  assert.equal(etatMoteur({ catalogue: cat, erreurCatalogue: null, erreurSonde: refus }), 'complet');           // la sonde répond « refus » : la fonction existe
  assert.equal(etatMoteur({ catalogue: { ...cat, poles: [] }, erreurCatalogue: null, erreurSonde: refus }), 'partiel'); // catalogue vide : rien à montrer
  assert.equal(etatMoteur({ catalogue: null, erreurCatalogue: { message: 'Pas de connexion. Réessayez.' }, erreurSonde: null }), 'absent');
});
