// Tests du vérificateur indépendant (contrôle de ce6bc90), repris tels quels : node --test lib/telephone.verif.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore
import { analyser, normaliser, lireStocke, telLisible, telHref, telWhatsapp, telErreur, telAvertissement, telCorrespond, paysProbable, telNational } from './telephone.ts';

const ok = (brut: string, iso: string, attendu: string, court = false) => {
  const n = normaliser(brut, iso, { court });
  assert.equal(n, attendu, `${brut} [${iso}] → ${n}`);
  assert.equal(telErreur(n, { court }), null, `faux refus ${brut} [${iso}] (${n}) : ${telErreur(n, { court })}`);
  assert.ok(n.length <= 16, 'E.164 ≤ 16');
  assert.match(n, /^[0-9 +().-]{3,30}$/);
};

test('vrais numéros par pays (pays choisi)', () => {
  // FR
  ok('06 12 34 56 78', 'FR', '+33612345678'); ok('07 81 23 45 67', 'FR', '+33781234567'); ok('01 42 68 53 00', 'FR', '+33142685300');
  ok('09 72 10 10 10', 'FR', '+33972101010'); ok('+33 (0)1 42 68 53 00', 'FR', '+33142685300'); ok('0033 (0)6 12 34 56 78', 'FR', '+33612345678');
  // BE
  ok('0470 12 34 56', 'BE', '+32470123456'); ok('02 511 11 11', 'BE', '+3225111111'); ok('04 222 22 22', 'BE', '+3242222222'); ok('+32 (0)470 12 34 56', 'FR', '+32470123456');
  // SN
  ok('77 123 45 67', 'SN', '+221771234567'); ok('78 123 45 67', 'SN', '+221781234567'); ok('76 123 45 67', 'SN', '+221761234567'); ok('70 123 45 67', 'SN', '+221701234567');
  ok('75 123 45 67', 'SN', '+221751234567'); ok('33 991 12 34', 'SN', '+221339911234'); ok('+221 33 991 12 34', 'FR', '+221339911234'); ok('00 221 77 123 45 67', 'FR', '+221771234567');
  ok('+221.77.123.45.67', 'FR', '+221771234567');
  // CI
  ok('01 02 03 04 05', 'CI', '+2250102030405'); ok('05 05 05 05 05', 'CI', '+2250505050505'); ok('27 22 44 44 44', 'CI', '+2252722444444'); ok('+225 0707070707', 'FR', '+2250707070707');
  // ML
  ok('76 12 34 56', 'ML', '+22376123456'); ok('20 22 33 44', 'ML', '+22320223344'); ok('+223 66 12 34 56', 'FR', '+22366123456');
  // GM
  ok('770 1234', 'GM', '+2207701234'); ok('+220 3012345', 'FR', '+2203012345'); ok('4412345', 'GM', '+2204412345');
  // GW
  ok('966 123 456', 'GW', '+245966123456'); ok('+245 95 512 34 56', 'FR', '+245955123456');
  // GN
  ok('621 12 34 56', 'GN', '+224621123456'); ok('+224 664 12 34 56', 'FR', '+224664123456'); ok('30 41 12 34', 'GN', '+22430411234');
  // MR
  ok('22 12 34 56', 'MR', '+22222123456'); ok('+222 46 12 34 56', 'FR', '+22246123456');
  // ES
  ok('612 345 678', 'ES', '+34612345678'); ok('91 123 45 67', 'ES', '+34911234567'); ok('+34 93 123 45 67', 'FR', '+34931234567');
  // IT
  ok('312 345 6789', 'IT', '+393123456789'); ok('02 1234 5678', 'IT', '+390212345678'); ok('+39 333 123 4567', 'FR', '+393331234567'); ok('+39 06 6982', 'FR', '+39066982');
  // GB
  ok('07700 900123', 'GB', '+447700900123'); ok('020 7946 0958', 'GB', '+442079460958'); ok('+44 20 7946 0958', 'FR', '+442079460958');
  // US/CA
  ok('(212) 555-1234', 'US', '+12125551234'); ok('+1 514 555 1234', 'FR', '+15145551234'); ok('514-555-1234', 'US', '+15145551234');
  // MA
  ok('06 61 12 34 56', 'MA', '+212661123456'); ok('05 22 12 34 56', 'MA', '+212522123456'); ok('+212 6 61 12 34 56', 'FR', '+212661123456');
  // CH, DE, PT
  ok('079 123 45 67', 'CH', '+41791234567'); ok('0151 23456789', 'DE', '+4915123456789'); ok('030 123456', 'DE', '+4930123456'); ok('912 345 678', 'PT', '+351912345678');
  // outre-mer (FR choisi)
  ok('0690 12 34 56', 'FR', '+590690123456'); ok('0691 12 34 56', 'FR', '+590691123456'); ok('0590 12 34 56', 'FR', '+590590123456');
  ok('0694 12 34 56', 'FR', '+594694123456'); ok('0594 12 34 56', 'FR', '+594594123456');
  ok('0696 12 34 56', 'FR', '+596696123456'); ok('0697 12 34 56', 'FR', '+596697123456'); ok('0596 12 34 56', 'FR', '+596596123456');
  ok('0692 12 34 56', 'FR', '+262692123456'); ok('0693 12 34 56', 'FR', '+262693123456'); ok('0262 12 34 56', 'FR', '+262262123456');
  ok('0639 12 34 56', 'FR', '+262639123456'); ok('0269 61 12 34', 'FR', '+262269611234'); ok('06 39 98 00 01', 'FR', '+33639980001');
  // outre-mer pays choisi
  ok('0690 12 34 56', 'GP', '+590690123456'); ok('0692 12 34 56', 'RE', '+262692123456'); ok('0639 12 34 56', 'YT', '+262639123456');
  // numéros courts (services)
  for (const c of ['3949', '115', '17', '112', '3919', '116 000', '36 46', '30 39']) assert.equal(normaliser(c, 'FR', { court: true }), c.replace(/\D/g, ''), c);
  ok('0 800 840 800', 'FR', '+33800840800', true); ok('01 40 05 48 48', 'FR', '+33140054848', true);
});

test('numéros courts refusés hors services', () => {
  for (const c of ['3949', '115', '17']) assert.notEqual(telErreur(normaliser(c, 'FR')), null, c);
});

test('lecture des anciens numéros (pays de la fiche)', () => {
  assert.equal(telHref('06 12 34 56 78', 'Belgique'), 'tel:+33612345678', 'membre en Belgique avec un portable français');
});
test('ancien numéro français d’un membre à l’étranger', () => {
  const r: string[] = [];
  for (const [num, pays] of [['06 12 34 56 78', 'BE'], ['01 99 00 54 78', 'BE'], ['06 12 34 56 78', 'CH'], ['06 12 34 56 78', 'GB'], ['06 12 34 56 78', 'CI'], ['07 12 34 56 78', 'CI'], ['06 12 34 56 78', 'IT'], ['06 12 34 56 78', 'DE'], ['06 12 34 56 78', 'MA'], ['06 12 34 56 78', 'SN'], ['06 12 34 56 78', 'ES'], ['06 12 34 56 78', 'ML'], ['06 12 34 56 78', 'GM'], ['06 12 34 56 78', 'GW'], ['06 12 34 56 78', 'GN'], ['06 12 34 56 78', 'MR'], ['06 12 34 56 78', 'US']])
    r.push(`${num} [${pays}] → ${telHref(num, pays)}`);
  console.log(r.join('\n'));
});
test('anciens numéros sans 0 et sans pays', () => {
  console.log(['77 123 45 67', '612 345 678', '612345678', '70 12 34 56', '0701234567'].map((x) => `${x} → ${telLisible(x)} / ${telWhatsapp(x)}`).join('\n'));
});
test('divers', () => {
  console.log('long national FR 30 chiffres', normaliser('1'.repeat(30)), normaliser('1'.repeat(30)).length);
  console.log('+33 690…', normaliser('+33 6 90 12 34 56'));
  console.log('+853 Macao', normaliser('+853 6123 4567'), telErreur('+85361234567'));
  console.log('+350 Gibraltar', telErreur(normaliser('+350 200 12345')));
  console.log('+599 Curaçao', telErreur(normaliser('+599 9 123 4567')));
  console.log('+297 Aruba', telErreur(normaliser('+297 560 1234')));
  console.log('typing 1', normaliser('1', 'FR', { court: true }));
  console.log('UK 0800 1111', telErreur(normaliser('0800 1111', 'GB')));
  console.log('IT +39 3xx 9 chiffres', telErreur(normaliser('+39 333 123456')));
  console.log('BE 9 chiffres non 4', telErreur(normaliser('0612345678', 'BE')), normaliser('0612345678', 'BE'));
  console.log('SN 9 chiffres collés 221', normaliser('221771234567', 'FR'), telErreur(normaliser('221771234567', 'FR')));
  console.log('ext / texte', normaliser('06 12 34 56 78 poste 12'), normaliser('tel: 06 12 34 56 78'));
  console.log('deux numéros', normaliser('06 12 34 56 78 / 07 11 22 33 44'));
  console.log('+33 6 12 34 56 78 9', telErreur(normaliser('+33 6 12 34 56 78 9')));
  console.log('telCorrespond 4 chiffres année', telCorrespond('2026', '+33620261234'));
  console.log('aver CI 9', telAvertissement('+225012345678'));
});
