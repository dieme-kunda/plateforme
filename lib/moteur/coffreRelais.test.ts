// Tests purs : le pôle relais et les pièces de SON aide (décision du président du 31/12, lot coffre_relais). Écrits AVANT le code.
//   node --test lib/moteur/coffreRelais.test.ts
// Données inventées, isolées ici.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — extension .ts demandée par Node (types effacés)
import { lignesAvecPiece, accesPiecesAide, piecesDeLAide, PHRASE_ENGAGEMENT_RELAIS, PHRASE_ENGAGEMENT_SUIVI } from './coffreRelais.ts';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const lignes: any[] = [
  { aide_id: A, ligne_id: 'acte', etat: 'recue' },
  { aide_id: A, ligne_id: 'contrat', etat: 'attendue' },
  { aide_id: B, ligne_id: 'attestation', etat: 'recue' },
];
const pieces: any[] = [
  { id: 'p-ancienne', aide_id: A, ligne_id: 'acte', remplacee: true, created_at: '2027-01-12T09:00:00Z' },
  { id: 'p-acte', aide_id: A, ligne_id: 'acte', remplacee: false, created_at: '2027-01-12T10:00:00Z' },
  { id: 'p-libre', aide_id: A, ligne_id: null, remplacee: false, created_at: '2027-01-12T10:05:00Z' },
];

test('chaque ligne reçue reçoit la pièce non remplacée de SA ligne (la base ne donne pas piece_id)', () => {
  const r: any[] = lignesAvecPiece(lignes, pieces);
  assert.equal(r[0].piece_id, 'p-acte');
  assert.equal(r[1].piece_id ?? null, null);              // ligne attendue : rien
  assert.equal(r[2].piece_id ?? null, null);              // pièce d'une autre aide absente de la liste : rien
});
test('un piece_id déjà donné par la base est gardé', () => {
  const r: any[] = lignesAvecPiece([{ aide_id: A, ligne_id: 'acte', etat: 'recue', piece_id: 'p-base' }] as any[], pieces);
  assert.equal(r[0].piece_id, 'p-base');
});
test('jamais une pièce d\'une autre aide pour la même ligne', () => {
  const r: any[] = lignesAvecPiece([{ aide_id: B, ligne_id: 'acte', etat: 'recue' }] as any[], pieces);
  assert.equal(r[0].piece_id ?? null, null);
});

test('vue relais : signé → ouvrir ; pas signé → signer ; sans information → aucun', () => {
  assert.equal(accesPiecesAide({ niveau: 'relais', coffre: 'relais' }), 'ouvrir');
  assert.equal(accesPiecesAide({ niveau: 'relais', coffre: 'engagement' }), 'signer');
  assert.equal(accesPiecesAide({ niveau: 'relais', coffre: null }), 'aucun');
});
test('les autres niveaux ne changent pas : suivi ouvre (la base contrôle), équipe et supervision rien', () => {
  assert.equal(accesPiecesAide({ niveau: 'suivi', coffre: null }), 'ouvrir');
  assert.equal(accesPiecesAide({ niveau: 'equipe', coffre: null }), 'aucun');
  assert.equal(accesPiecesAide({ niveau: 'supervision', coffre: null }), 'aucun');
  assert.equal(accesPiecesAide({ niveau: 'equipe', coffre: 'relais' }), 'aucun');
});
test('pièces montrées : celles de l\'aide seulement', () => {
  const r = piecesDeLAide([...pieces, { id: 'p-b', aide_id: B, ligne_id: 'attestation', remplacee: false }], A);
  assert.deepEqual(r.map((x: any) => x.id).sort(), ['p-acte', 'p-ancienne', 'p-libre']);
});
test('la phrase pour signer dit ce qui se passe, sans jargon', () => {
  assert.match(PHRASE_ENGAGEMENT_RELAIS, /engagement de confidentialité/);
  assert.match(PHRASE_ENGAGEMENT_RELAIS, /famille voit/);
  assert.doesNotMatch(PHRASE_ENGAGEMENT_RELAIS, /RLS|coffre_ouvrir|relais_statut/);
});

test('essai 31/12 (B1) : l\'accompagnante qui n\'a pas signé → signer ; signée ou lecture inconnue → ouvrir', () => {
  assert.equal(accesPiecesAide({ niveau: 'suivi', coffre: null }, 'engagement'), 'signer');
  assert.equal(accesPiecesAide({ niveau: 'suivi', coffre: null }, 'equipe'), 'ouvrir');
  assert.equal(accesPiecesAide({ niveau: 'suivi', coffre: null }, null), 'ouvrir');
  assert.equal(accesPiecesAide({ niveau: 'presidence_sante', coffre: null }, 'engagement'), 'signer');
  // la lecture du coffre ne donne rien à qui ne suit pas, et ne change pas la vue relais
  assert.equal(accesPiecesAide({ niveau: 'equipe', coffre: null }, 'engagement'), 'aucun');
  assert.equal(accesPiecesAide({ niveau: 'relais', coffre: 'relais' }, 'engagement'), 'ouvrir');
});
test('la phrase pour l\'accompagnante dit quoi faire pour voir les papiers', () => {
  assert.match(PHRASE_ENGAGEMENT_SUIVI, /engagement de confidentialité/);
  assert.match(PHRASE_ENGAGEMENT_SUIVI, /« Voir »/);
  assert.match(PHRASE_ENGAGEMENT_SUIVI, /famille voit/);
});
