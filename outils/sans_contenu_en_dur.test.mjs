// Le contrôle « aucun contenu de fiche dans le code » attrape bien ce qu'il doit : node --test outils/sans_contenu_en_dur.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marqueursDe, chaines, controler } from './sans_contenu_en_dur.mjs';

test('un texte d’aide en dur est repéré', () => {
  assert.equal(marqueursDe(`const t = 'Votre demande de logement social est arrivée';`).length, 1);
  assert.equal(marqueursDe('const t = <p>Le tribunal vous a écrit</p>;'.replace('const t = ', 'return ')).length, 1);
  assert.equal(marqueursDe("x = `Appelez le 115`").length, 1);
  assert.equal(marqueursDe("x = 'Les étapes du mariage'").length, 1);
  assert.equal(marqueursDe("x = 'Votre mot de passe'").length, 1);
});
test('une clé technique n’est pas du contenu', () => {
  assert.equal(marqueursDe("if (t.circuit === 'deuil') ouvrir();").length, 0);
  assert.equal(marqueursDe("const x = q.saisie === 'texte';").length, 0);
  assert.equal(marqueursDe('// un commentaire sur le tribunal\nconst a = 1;').length, 0);
});
test('un chemin de module (import, import(), export … from) n’est pas du contenu', () => {
  assert.equal(marqueursDe("import { ChampSuggestions } from '@/components/saisie/Suggestions';").length, 0);
  assert.equal(marqueursDe("const X = dynamic(() => import('@/components/saisie/Suggestions'));").length, 0);
  assert.equal(marqueursDe("export { a } from './saisie';\nimport './saisie.css';").length, 0);
  assert.equal(marqueursDe("import { a } from './x';\nconst t = 'Une saisie sur salaire';").length, 1);
});
test('les chaînes JSX sont lues', () => {
  assert.ok(chaines('return <div>Bonjour la famille</div>;').includes('Bonjour la famille'));
});
test('le code actuel passe le contrôle', () => {
  const r = controler();
  assert.deepEqual(r.ecarts, []);
});
