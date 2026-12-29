// Tests purs des numéros avec indicatif : node --test lib/telephone.test.ts (Node 22, types effacés à la lecture).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — l'extension .ts est demandée par Node (types effacés) ; le compilateur du projet n'en a pas besoin
import { analyser, normaliser, lireStocke, telLisible, telNational, telHref, telWhatsapp, telErreur, telAvertissement, telCorrespond, telCsv, telSuggestion, isoDuPays, paysProbable, PAYS_TEL, EN_TETE_TEL, paysTel } from './telephone.ts';
// @ts-ignore
import { reperer, dotMontant } from './coffre.ts';

test('France par défaut : 0 national retiré, espaces, points, tirets', () => {
  for (const x of ['06 12 34 56 78', '0612345678', '06.12.34.56.78', '06-12-34-56-78', ' 06 12 34 56 78 ', '6 12 34 56 78'])
    assert.equal(normaliser(x), '+33612345678', x);
  assert.equal(normaliser('01 48 12 34 56'), '+33148123456');
  assert.equal(normaliser('0 800 840 800'), '+33800840800');
});

test('indicatif collé : +XX et 00XX l’emportent sur le pays choisi', () => {
  assert.equal(normaliser('+33 6 12 34 56 78'), '+33612345678');
  assert.equal(normaliser('0033 6 12 34 56 78'), '+33612345678');
  assert.equal(normaliser('+33 (0)6 12 34 56 78'), '+33612345678');
  assert.equal(normaliser('(+33) 06 12 34 56 78'), '+33612345678');
  assert.equal(normaliser('+221 77 123 45 67', 'FR'), '+221771234567');
  assert.equal(normaliser('00221-77-123-45-67', 'BE'), '+221771234567');
  const a = analyser('+221 77 123 45 67', 'FR');
  assert.equal(a.pays.iso, 'SN'); assert.equal(a.etat, 'ok'); assert.equal(a.international, true);
  assert.equal(analyser('0032 470 12 34 56').pays.iso, 'BE');
});

test('Belgique : mobile 9 chiffres, fixe 8, 0 retiré', () => {
  assert.equal(normaliser('0470 12 34 56', 'BE'), '+32470123456');
  assert.equal(normaliser('02 123 45 67', 'BE'), '+3221234567');
  assert.equal(normaliser('+32 470/12.34.56'), '+32470123456');
  assert.equal(analyser('0470123456', 'BE').etat, 'ok');
});

test('Sénégal, Mali, Gambie, Guinée-Bissau : pas de 0 national', () => {
  assert.equal(normaliser('77 123 45 67', 'SN'), '+221771234567');
  assert.equal(normaliser('33 821 23 45', 'SN'), '+221338212345');
  assert.equal(normaliser('221 77 123 45 67', 'SN'), '+221771234567');   // indicatif tapé sans +
  assert.equal(normaliser('70 12 34 56', 'ML'), '+22370123456');
  assert.equal(normaliser('+223 70-12-34-56'), '+22370123456');
  assert.equal(normaliser('701 2345', 'GM'), '+2207012345');
  assert.equal(normaliser('00220 701 2345'), '+2207012345');
  assert.equal(normaliser('955 123 456', 'GW'), '+245955123456');
  assert.equal(normaliser('+245 955 12 34 56'), '+245955123456');
  assert.equal(analyser('95 12 34', 'GW').etat, 'court');
});

test('Côte d’Ivoire : le 0 fait partie du numéro (10 chiffres)', () => {
  assert.equal(normaliser('07 01 23 45 67', 'CI'), '+2250701234567');
  assert.equal(normaliser('+225 07 01 23 45 67'), '+2250701234567');
  assert.equal(normaliser('2250701234567', 'CI'), '+2250701234567');
  assert.equal(analyser('+2250701234567').etat, 'ok');
  assert.equal(telLisible('+2250701234567'), '+225 07 01 23 45 67');
});

test('Espagne, Italie, Royaume-Uni, Canada / États-Unis, Maroc, outre-mer', () => {
  assert.equal(normaliser('612 34 56 78', 'ES'), '+34612345678');
  assert.equal(normaliser('+34 612-345-678'), '+34612345678');
  assert.equal(normaliser('06 1234 5678', 'IT'), '+390612345678');   // fixe italien : le 0 reste
  assert.equal(normaliser('07700 900123', 'GB'), '+447700900123');
  assert.equal(normaliser('+44 (0)7700 900123'), '+447700900123');
  assert.equal(normaliser('(212) 555-1234', 'US'), '+12125551234');
  assert.equal(normaliser('1 212 555 1234', 'US'), '+12125551234');
  assert.equal(normaliser('06 12 34 56 78', 'MA'), '+212612345678');
  assert.equal(normaliser('0690 12 34 56'), '+590690123456');   // Guadeloupe
  assert.equal(normaliser('0692 12 34 56'), '+262692123456');   // La Réunion
  assert.equal(analyser('0639 12 34 56').pays.iso, 'YT');      // Mayotte
  assert.equal(normaliser('06 39 98 01 13'), '+33639980113');   // plage de fiction ARCEP (données d'essai) : reste +33
  assert.equal(analyser('+262 639 12 34 56').pays.iso, 'YT');
});

test('outre-mer : le territoire se recalcule à chaque numéro complet', () => {
  assert.equal(analyser('06 12 34 56 78', 'GP').pays.iso, 'FR');
  assert.equal(normaliser('06 12 34 56 78', 'GP'), '+33612345678');
  assert.equal(analyser('0692 12 34 56', 'GP').pays.iso, 'RE');
  assert.equal(analyser('0690 12 34 56', 'RE').pays.iso, 'GP');
});

test('export tableur : texte lisible, jamais un nombre', () => {
  assert.equal(telCsv('+221771234567'), '\t+221 77 123 45 67');
  assert.equal(telCsv('06 12 34 56 78'), '\t+33 6 12 34 56 78');
  assert.equal(telCsv(''), '');
});

test('saisie progressive : l’indicatif bascule dès qu’il est complet', () => {
  assert.equal(analyser('+2').e164, null);
  assert.equal(analyser('+22').e164, null);
  assert.equal(analyser('+221').pays.iso, 'SN');
  assert.equal(analyser('+221').etat, 'vide');
  assert.equal(normaliser('+'), '');
  assert.equal(normaliser(''), '');
  assert.equal(normaliser('   '), '');
});

test('indicatif partagé : le pays choisi est gardé (+1, +7, +262)', () => {
  assert.equal(analyser('+1 876 555 1234', 'JM').pays.iso, 'JM');
  assert.equal(analyser('+1 212 555 1234', 'FR').pays.iso, 'US');
  assert.equal(analyser('+7 701 123 45 67', 'KZ').pays.iso, 'KZ');
  assert.equal(analyser('+262 692 12 34 56', 'YT').pays.iso, 'YT');
});

test('numéros courts des services (3949, 115) gardés si permis', () => {
  assert.equal(normaliser('3949', 'FR', { court: true }), '3949');
  assert.equal(normaliser('115', 'FR', { court: true }), '115');
  assert.equal(telErreur('3949', { court: true }), null);
  assert.notEqual(telErreur('3949'), null);
});

test('anciens numéros sans indicatif : pays du membre, sinon +33 (affichage seulement, rien réécrit)', () => {
  assert.equal(telLisible('06 12 34 56 78'), '+33 6 12 34 56 78');
  assert.equal(telHref('06 12 34 56 78'), 'tel:+33612345678');
  assert.equal(telWhatsapp('06 12 34 56 78'), 'https://wa.me/33612345678');
  // P55-6 : numéro sénégalais enregistré sans +221 → lien WhatsApp et Appeler corrects si le pays du membre est connu
  assert.equal(telWhatsapp('77 123 45 67', 'SN'), 'https://wa.me/221771234567');
  assert.equal(telWhatsapp('77 123 45 67', 'Sénégal'), 'https://wa.me/221771234567');
  assert.equal(telHref('77 123 45 67', paysProbable({ ville: 'Dakar', departement: '99' })), 'tel:+221771234567');
  assert.equal(telLisible('77 123 45 67', 'SN'), '+221 77 123 45 67');
  assert.equal(telWhatsapp('701 2345', 'GM'), 'https://wa.me/2207012345');
  assert.equal(telHref('70 12 34 56', 'Mali'), 'tel:+22370123456');
  assert.equal(telHref('07 01 23 45 67', 'CI'), 'tel:+2250701234567');
  assert.equal(telHref('0470 12 34 56', 'BE'), 'tel:+32470123456');
  // pays inconnu et pas de 0 : jamais lu en France (vérification indépendante, point 2) ; montré tel quel, pas de wa.me
  assert.equal(telLisible('77 123 45 67'), '77 123 45 67');
  assert.equal(telWhatsapp('77 123 45 67'), '');
  assert.equal(lireStocke('612345678'), null);
  // « 0 + 9 chiffres » d'un membre hors de France : +33, sauf plan national exact du pays de la fiche (point 1)
  for (const iso of ['BE', 'GB', 'DE', 'IT', 'US', 'SN', 'ES', 'ML', 'GM', 'GW', 'GN', 'MR', 'CH', 'MA'])
    assert.equal(telHref('06 12 34 56 78', iso), 'tel:+33612345678', iso);
  assert.equal(telHref('01 99 00 54 78', 'BE'), 'tel:+33199005478');
  assert.equal(telHref('0470 12 34 56', 'BE'), 'tel:+32470123456');   // vrai portable belge
  assert.equal(telHref('07 12 34 56 78', 'CI'), 'tel:+2250712345678'); // plan ivoirien exact
  assert.equal(telHref('06 12 34 56 78', 'MA'), 'tel:+33612345678');   // 06/07 : portables français, bien plus fréquents
  assert.equal(telHref('05 22 12 34 56', 'MA'), 'tel:+212522123456');  // fixe marocain
  assert.equal(telHref('078 123 45 67', 'CH'), 'tel:+41781234567');    // plan suisse exact
  assert.equal(telHref('06 12 34 56 78', 'CI'), 'tel:+33612345678');   // 06 n'est pas ivoirien
  // membre de Dakar avec un numéro français « 01 … » : illisible au Sénégal, donc lu en France
  assert.equal(telHref('01 99 00 55 85', 'SN'), 'tel:+33199005585');
  // illisible partout : montré tel quel, jamais de wa.me sans indicatif (lien cassé)
  assert.equal(telWhatsapp('7012345'), '');
  assert.equal(telLisible('7012345'), '7012345');
  assert.equal(telHref('7012345'), 'tel:7012345');
  assert.equal(lireStocke('7012345'), null);
  assert.equal(telErreur('701 2345', { pays: 'GM' }), null);
  assert.equal(telLisible('+221771234567'), '+221 77 123 45 67');
  assert.equal(telLisible('+221 77 123 45 67'), '+221 77 123 45 67');
  assert.equal(telLisible('+33612345678'), '+33 6 12 34 56 78');
  assert.equal(telLisible('+32470123456'), '+32 470 12 34 56');
  assert.equal(telLisible('+2207012345'), '+220 701 2345');
  assert.equal(telLisible('+22370123456'), '+223 70 12 34 56');
  assert.equal(telLisible('+245955123456'), '+245 955 123 456');
  assert.equal(telLisible('+34612345678'), '+34 612 345 678');
  assert.equal(telHref('+221771234567'), 'tel:+221771234567');
  assert.equal(telHref(''), '');
  assert.equal(telHref(null), '');
  assert.equal(telNational(analyser('+33612345678')), '06 12 34 56 78');
  assert.equal(telNational(analyser('+32470123456')), '0470 12 34 56');
  assert.equal(telNational(analyser('+221771234567')), '77 123 45 67');
  assert.equal(telNational(analyser('+447700900123')), '07700 900123');
});

test('vérification : bloque le sûrement faux, accepte en cas de doute', () => {
  assert.equal(telErreur('+33612345678'), null);
  assert.equal(telErreur('06 12 34 56 78'), null);
  assert.match(telErreur('+3361234567') ?? '', /manque/);
  assert.match(telErreur('+336123456789') ?? '', /trop/);
  assert.match(telErreur('+22177123456') ?? '', /manque/);
  assert.equal(telErreur('+999123456'), null);              // indicatif hors liste : averti, pas refusé
  assert.match(telAvertissement('+999123456') ?? '', /peu courant/);
  for (const x of ['+853 6123 4567', '+350 200 12345', '+599 9 123 4567', '+297 560 1234']) assert.equal(telErreur(normaliser(x)), null, x);
  assert.equal(telLisible('+85361234567'), '+853 61 23 45 67');
  assert.match(telAvertissement('+33690123456') ?? '', /Guadeloupe/);  // « +33 6 90… » : proposer +590
  assert.match(telErreur('+33612345678901234') ?? '', /trop/);
  assert.equal(telErreur('', { requis: false }), null);
  assert.match(telErreur('', { requis: true }) ?? '', /Indiquez/);
  assert.equal(telErreur('+22501234567'), null);           // Côte d'Ivoire, ancien format à 8 chiffres : accepté
  assert.equal(telErreur('+2457012345'), null);           // Guinée-Bissau, ancien format à 7 chiffres : accepté
  assert.equal(telErreur('+491701234'), null);            // Allemagne : longueurs variables
  assert.equal(telErreur('+8612345'), null);              // longueur non sûre : pas bloquant…
  assert.notEqual(telAvertissement('+8612345'), null);    // …mais un avertissement doux
  assert.equal(telErreur('77 123 45 67'), null);          // ancien numéro sans indicatif : accepté
  assert.equal(telErreur('77 123 45 67', { pays: 'SN' }), null);
});

test('recherche par téléphone : les deux formats se retrouvent', () => {
  assert.ok(telCorrespond('06 12 34', '+33612345678'));
  assert.ok(telCorrespond('0612345678', '+33612345678'));
  assert.ok(telCorrespond('+33 6 12 34 56 78', '06 12 34 56 78'));
  assert.ok(telCorrespond('0033612345678', '06 12 34 56 78'));
  assert.ok(telCorrespond('77 123 45', '+221771234567'));
  assert.ok(telCorrespond('+221 77 123 45 67', '+221771234567'));
  assert.ok(telCorrespond('5678', '06 12 34 56 78'));
  assert.ok(!telCorrespond('Dieme', '+33612345678'));
  assert.ok(!telCorrespond('123', '+33612345678'));
  assert.ok(!telCorrespond('07 99', '+33612345678'));
});

test('pays probable du membre (fiche) pour ses anciens numéros', () => {
  assert.equal(paysProbable({ pays: 'Sénégal' }), 'SN');
  assert.equal(paysProbable({ pays: 'Gambie', ville: 'Paris' }), 'GM');
  assert.equal(paysProbable({ departement: '93', ville: 'Dakar' }), 'FR');
  assert.equal(paysProbable({ departement: '99', ville: 'Dakar' }), 'SN');
  assert.equal(paysProbable({ ville: 'Ziguinchor' }), 'SN');
  assert.equal(paysProbable({ ville: 'Serrekunda' }), 'GM');
  assert.equal(paysProbable({ ville: 'Bruxelles' }), 'BE');
  assert.equal(paysProbable({ ville: 'Saint-Louis' }), null);            // existe aussi en France
  assert.equal(paysProbable({ ville: 'Saint-Louis', departement: '99' }), 'SN');
  assert.equal(paysProbable({ ville: 'Montreuil' }), null);
  assert.equal(paysProbable(null), null);
});

test('pays : liste complète, tête de liste, noms de la fiche', () => {
  assert.ok(PAYS_TEL.length > 180);
  for (const iso of EN_TETE_TEL) assert.equal(paysTel(iso).iso, iso);
  assert.equal(new Set(PAYS_TEL.map((p: any) => p.iso)).size, PAYS_TEL.length);
  assert.equal(isoDuPays('Sénégal'), 'SN');
  assert.equal(isoDuPays('senegal'), 'SN');
  assert.equal(isoDuPays('Côte d’Ivoire'), 'CI');
  assert.equal(isoDuPays("Cote d'Ivoire"), 'CI');
  assert.equal(isoDuPays('Guinée-Bissau'), 'GW');
  assert.equal(isoDuPays('États-Unis'), 'US');
  assert.equal(isoDuPays('Atlantide'), null);
});

test('coffre : un numéro avec indicatif n’est jamais pris pour un IBAN, un NIR ou une carte', () => {
  const exemples = ['+33612345678', '+3221234567', '+32470123456', '+221771234567', '+2250701234567', '+2252721234567', '+22370123456',
    '+2207012345', '+245955123456', '+224621234567', '+22222123456', '+34612345678', '+390612345678', '+447700900123', '+491701234567',
    '+41781234567', '+12125551234', '+212612345678', '+590690123456', '+262692123456'];
  for (const e of exemples) {
    for (const forme of [e, telLisible(e), `Rappelez-moi au ${telLisible(e)}, merci`, `Par téléphone : ${e}.`, `${e} ou ${telLisible(e)}`, `00${e.slice(1)}`]) {
      assert.deepEqual(reperer(forme), [], forme);
      // (+1 à un seul chiffre : la règle de la dot, front et base, ne lit que +XX / +XXX ; signalé, hors de ce lot)
      if (!e.startsWith('+1')) assert.equal(dotMontant(`La dot ? ${forme}`), false, forme);
    }
  }
  // et le coffre repère toujours les vrais numéros sensibles
  assert.equal(reperer('Mon IBAN FR76 3000 6000 0112 3456 7890 189')[0]?.genre, 'iban');
  assert.equal(reperer('sécu 1 85 05 78 006 084 91')[0]?.genre, 'nir');
});

test('contre-vérification 2 : + suivi de 0, +1 suivi de 0 ou 1, Belgique et portable français, affichage hors liste', () => {
  // « +0033… » se lit comme « 0033… »
  assert.equal(normaliser('+0033 6 12 34 56 78'), '+33612345678');
  assert.equal(normaliser('+00221 77 123 45 67'), '+221771234567');
  // « +06… » : aucun indicatif ne commence par 0 → refus clair, jamais de wa.me
  assert.equal(analyser('+06 12 34 56 78').e164, null);
  assert.match(telErreur('+06 12 34 56 78') ?? '', /Aucun indicatif ne commence par 0/);
  assert.match(telErreur(normaliser('+06 12 34 56 78')) ?? '', /retirez le \+/);
  assert.equal(telWhatsapp('+0612345678'), '');
  // « +1 06… » : indicatif régional nord-américain impossible
  assert.equal(analyser('+1 0612345678').e164, null);
  assert.match(telErreur('+1 0612345678') ?? '', /indicatif régional/);
  assert.match(telErreur('+1 1612345678') ?? '', /indicatif régional/);
  assert.equal(telErreur('+1 212 555 1234'), null);
  // Belgique choisie + « 0612345678 » : avertissement « portable français » et proposition +33
  const be = normaliser('0612345678', 'BE');
  assert.equal(be, '+32612345678');
  assert.equal(telSuggestion(be)?.iso, 'FR');
  assert.match(telAvertissement(be) ?? '', /portable français/);
  assert.equal(telSuggestion('+32470123456'), null);
  assert.equal(normaliser('0612345678', 'FR'), '+33612345678');
  // hors liste : l'indicatif entier (3 chiffres), puis les chiffres groupés
  assert.equal(telLisible('+67771234567'), '+677 71 23 45 67');
  assert.equal(telLisible('+6727123456'), '+672 712 34 56');
  assert.equal(telErreur('+67771234567'), null);
  assert.match(telAvertissement('+67771234567') ?? '', /peu courant/);
});
