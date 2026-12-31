// Tests purs : « Ajouter une aide » ne propose que les aides du catalogue servi par la base (essai du 31/12, G2).
//   node --test lib/moteur/ajoutAide.test.ts
// Données inventées, isolées ici.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — extension .ts demandée par Node (types effacés)
import { voiesVers, disponible } from './ajoutAide.ts';

const cat: any = {
  version: 1, carte_valable: true,
  poles: [
    { id: 'p1', affiche: 'Pôle un', tuiles: [
      { id: 't-tri', titre: 'Tuile à tri', tri: { question: 'C’est pour :', choix: [
        { texte: 'Moi', fiche: 'A1', index: 0 }, { texte: 'Un proche', fiche: 'A1', index: 1 }, { texte: 'Autre', fiche: 'A2', index: 2 }] } },
      { id: 't-seule', titre: 'Tuile seule', fiche: 'A3' },
      { id: 't-fiche-tri', titre: 'Tuile fiche et tri', fiche: 'A4', tri: { question: 'Pour qui ?', choix: [{ texte: 'Moi', fiche: 'A4' }, { texte: 'Lui', fiche: 'A4' }] } },
    ] },
    { id: 'p2', affiche: 'Pôle deux', tuiles: [{ id: 't-b', titre: 'Autre pôle', fiche: 'B1' }] },
  ],
};

test('une fiche absente du catalogue (non publiée) n\'est pas proposée', () => {
  assert.equal(voiesVers(cat, 'A9').voies.length, 0);
  assert.equal(disponible(cat, 'A9'), false);
  assert.equal(disponible(null, 'A3'), false);
});
test('une suite passe par l\'aide de départ : toujours proposée', () => {
  assert.equal(disponible(cat, 'A9', true), true);
});
test('tuile seule ou choix unique du tri : ajout direct, sans question', () => {
  assert.deepEqual(voiesVers(cat, 'A3'), { cle: 'A3', voies: [{ tuile: 't-seule', choix: null, texte: null }], question: null });
  assert.deepEqual(voiesVers(cat, 'A2'), { cle: 'A2', voies: [{ tuile: 't-tri', choix: 2, texte: 'Autre' }], question: null });
  assert.equal(voiesVers(cat, 'B1').voies[0].tuile, 't-b');
});
test('plusieurs réponses au tri mènent à la fiche : la question du tri est posée avec ces réponses', () => {
  const a = voiesVers(cat, 'A1');
  assert.equal(a.question, 'C’est pour :');
  assert.deepEqual(a.voies.map((v: any) => [v.choix, v.texte]), [[0, 'Moi'], [1, 'Un proche']]);
});
test('la tuile mène à la fiche mais demande un tri : ses réponses sont proposées (index par position)', () => {
  const a = voiesVers(cat, 'A4');
  assert.equal(a.question, 'Pour qui ?');
  assert.deepEqual(a.voies.map((v: any) => [v.tuile, v.choix]), [['t-fiche-tri', 0], ['t-fiche-tri', 1]]);
});
