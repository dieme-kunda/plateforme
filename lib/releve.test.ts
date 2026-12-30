// Tests purs du relevé bancaire et des exports : node --test lib/releve.test.ts (Node 22, types effacés à la lecture).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — l'extension .ts est demandée par Node (types effacés) ; le compilateur du projet n'en a pas besoin
import { decoderReleve, lireReleve, lireMontantReleve, lireDateReleve } from './releve.ts';
// @ts-ignore
import { celluleSure } from './csvSur.ts';

const latin1 = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0))).buffer;
const utf8 = (s: string) => new TextEncoder().encode(s).buffer;

test('relevé en latin-1 (Windows-1252) : colonnes et libellés accentués lus', () => {
  const r = lireReleve(decoderReleve(latin1('Compte n° 1;;\nDate;Libellé;Débit euros;Crédit euros\n29/12/2026;VIR REÇU DON ÉTÉ;;50,00\n29/12/2026;CB BOULANGERIE;12,00;\n')));
  assert.equal(r.erreur, undefined);
  assert.deepEqual(r.lignes.map((l: { libelle: string; montant: number }) => [l.libelle, l.montant]), [['VIR REÇU DON ÉTÉ', 50], ['CB BOULANGERIE', -12]]);
});
test('relevé UTF-8 avec BOM (Qonto) : colonne IBAN ignorée', () => {
  const r = lireReleve(decoderReleve(utf8('\uFEFFDate de l\'opération (UTC);Nom de la contrepartie;IBAN de la contrepartie;Montant total (TTC);Référence\n29-12-2026 10:12:00;ANSOU DIEME;FR7630006000011234567890189;30,00;VIR PERM 12/2026\n')));
  assert.equal(r.lignes.length, 1);
  assert.equal(r.lignes[0].libelle, 'ANSOU DIEME');
  assert.equal(r.lignes[0].reference, 'VIR PERM 12/2026');
  assert.ok(!JSON.stringify(r.lignes).includes('FR76'));
});
test('montants et dates des banques', () => {
  assert.equal(lireMontantReleve('1 234,56 €'), 1234.56);
  assert.equal(lireMontantReleve('(45,00)'), -45);
  assert.equal(lireDateReleve('29/12/26'), '2026-12-29');
  assert.equal(lireDateReleve('31/13/2026'), '');
});
test('exports tableur : formules neutralisées, nombres gardés', () => {
  assert.equal(celluleSure('=HYPERLINK("http://x";"Clic")'), '\'=HYPERLINK("http://x";"Clic")');
  assert.equal(celluleSure('+cmd|x'), '\'+cmd|x');
  assert.equal(celluleSure('@SUM(A1)'), '\'@SUM(A1)');
  assert.equal(celluleSure('\tx'), '\'\tx');
  assert.equal(celluleSure('-12,50'), '-12,50');
  assert.equal(celluleSure('Don'), 'Don');
});
