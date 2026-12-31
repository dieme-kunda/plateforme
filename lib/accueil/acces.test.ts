// Tests purs des « Accès rapides » de l'accueil : node --test lib/accueil/acces.test.ts (Node 22, types effacés à la lecture).
// Décision du coordinateur (31/12, retour du président) : la tuile « Demander de l'aide » faisait doublon avec l'onglet « Demandes »
// de la barre du bas ; elle est remplacée par « Les talents de la famille ». Règle : aucune tuile ne répète un onglet de la barre du bas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore — l'extension .ts est demandée par Node (types effacés) ; le compilateur du projet n'en a pas besoin
import { TUILES_ACCES } from './acces.ts';
// @ts-ignore — idem
import { TALENTS } from '../talents.ts';

const base = readFileSync(new URL('../../components/espace/base.tsx', import.meta.url), 'utf8');
const BAS = JSON.parse((base.match(/export const BAS = (\[[^\]]*\])/)?.[1] ?? '[]').replace(/'/g, '"')) as string[];
const RUB = [...base.matchAll(/\{ k: '([a-z_]+)', l:/g)].map((m) => m[1]);

test('la barre du bas est lue (Accueil · Famille · Ma carte · Demandes · Moi)', () => {
  assert.deepEqual(BAS, ['accueil', 'famille', 'carte', 'demandes', 'moi']);
});

test('aucune tuile ne répète un onglet de la barre du bas', () => {
  for (const t of TUILES_ACCES) assert.ok(!BAS.includes(t.vers), `la tuile « ${t.titre} » ouvre « ${t.vers} », déjà dans la barre du bas`);
});

test('plus de tuile « Demander de l’aide »', () => {
  assert.ok(!TUILES_ACCES.some((t: { vers: string; titre: string }) => t.vers === 'demandes' || /demander de l/i.test(t.titre)));
});

test('la tuile « Allô Cousin » ouvre la rubrique Allô Cousin (technique : talents), en premier', () => {
  const t = TUILES_ACCES[0];
  assert.equal(t.vers, 'talents');
  assert.equal(t.titre, TALENTS.titre);
  assert.equal(t.titre, 'Allô Cousin');
  assert.equal(t.phrase, 'Trouver un cousin qui sait faire, proposer mon savoir-faire');
  assert.ok(RUB.includes('talents'), 'la rubrique « talents » existe dans le menu');
});

test('quatre tuiles, chacune vers une rubrique qui existe, sans doublon entre elles', () => {
  assert.equal(TUILES_ACCES.length, 4);
  const vers = TUILES_ACCES.map((t: { vers: string }) => t.vers);
  assert.equal(new Set(vers).size, vers.length);
  for (const v of vers) assert.ok(RUB.includes(v), `rubrique inconnue : ${v}`);
});
