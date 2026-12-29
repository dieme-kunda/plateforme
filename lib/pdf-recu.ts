// Reçu PDF simple, à la charte (nuit #1B283B, bronze #947352, kapok #FAF7F2), sans bibliothèque : une page A5, polices
// standard (Helvetica, encodage WinAnsi : accents, guillemets, apostrophe typographique et € passent).

const WIN: Record<string, number> = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  'Œ': 0x8c, 'œ': 0x9c, 'Ÿ': 0x9f, '\u00a0': 0xa0, '\u202f': 0xa0, '\u2009': 0x20, '→': 0x3e,
};
/** Texte → octets WinAnsi, échappés pour une chaîne PDF. */
function chaine(t: string): string {
  let o = '';
  for (const ch of t.normalize('NFC')) {
    const c = ch.codePointAt(0)!;
    let b = WIN[ch] ?? (c < 256 ? c : 0x3f);
    if (ch === '→') { o += '->'; continue; }
    if (b === 0x28 || b === 0x29 || b === 0x5c) o += '\\';
    if (b < 32) b = 0x20;
    o += String.fromCharCode(b);
  }
  return o;
}

// Largeurs Helvetica (1/1000 em) pour couper les lignes longues sans déborder
const L_HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const largeur = (t: string, taille: number, gras = false) => {
  let w = 0;
  for (const ch of chaine(t)) { const c = ch.charCodeAt(0); w += (c >= 32 && c < 127 ? L_HELV[c - 32] : 556) * (gras ? 1.05 : 1); }
  return (w * taille) / 1000;
};
function couper(t: string, taille: number, max: number, gras = false): string[] {
  const mots = t.split(/\s+/); const lignes: string[] = []; let l = '';
  for (const m of mots) { const essai = l ? `${l} ${m}` : m; if (largeur(essai, taille, gras) > max && l) { lignes.push(l); l = m; } else l = essai; }
  if (l) lignes.push(l);
  return lignes;
}

type Ligne = [string, string];
export type DonneesRecu = {
  numero: string; titre: string; montant: string; le: string; lignes: Ligne[]; pied: string[];
};

/** Construit le PDF (A5 portrait, 420 × 595 points). */
export function pdfRecu(d: DonneesRecu): Uint8Array {
  const W = 420, H = 595, M = 32;
  const nuit = '0.106 0.157 0.231', bronze = '0.580 0.451 0.322', kapok = '0.980 0.969 0.949', encre = '0.118 0.149 0.200', doux = '0.40 0.42 0.46';
  const c: string[] = [];
  const texte = (x: number, y: number, t: string, taille: number, gras = false, couleur = encre) =>
    c.push(`BT ${couleur} rg /${gras ? 'F2' : 'F1'} ${taille} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${chaine(t)}) Tj ET`);
  const aDroite = (xd: number, y: number, t: string, taille: number, gras = false, couleur = encre) => texte(xd - largeur(t, taille, gras), y, t, taille, gras, couleur);
  // fond kapok, bandeau nuit, liseré bronze
  c.push(`${kapok} rg 0 0 ${W} ${H} re f`);
  c.push(`${nuit} rg 0 ${H - 96} ${W} 96 re f`);
  c.push(`${bronze} rg 0 ${H - 100} ${W} 4 re f`);
  texte(M, H - 46, 'Diémé Kunda', 22, true, kapok);
  texte(M, H - 70, 'Reçu de paiement', 11, false, '0.761 0.620 0.471');
  aDroite(W - M, H - 46, d.numero, 13, true, kapok);
  // titre et montant
  let y = H - 140;
  for (const l of couper(d.titre, 15, W - 2 * M, true)) { texte(M, y, l, 15, true, nuit); y -= 20; }
  texte(M, y - 8, d.montant, 30, true, nuit); y -= 30;
  texte(M, y - 14, d.le, 10, false, doux); y -= 40;
  // lignes
  c.push(`${bronze} RG 0.6 w ${M} ${y + 12} m ${W - M} ${y + 12} l S`);
  for (const [k, v] of d.lignes) {
    texte(M, y - 4, k, 9, false, doux);
    const vs = couper(v, 11, W - 2 * M - 120, true);
    vs.forEach((x, i) => texte(M + 120, y - 4 - i * 14, x, 11, true, encre));
    y -= 10 + 14 * vs.length;
    c.push(`0.85 0.82 0.78 RG 0.4 w ${M} ${y + 4} m ${W - M} ${y + 4} l S`);
    y -= 6;
  }
  // pied
  let yp = 70;
  for (const p of d.pied) { for (const l of couper(p, 8, W - 2 * M)) { texte(M, yp, l, 8, false, doux); yp -= 11; } }
  c.push(`${bronze} rg 0 0 ${W} 6 re f`);

  const flux = c.join('\n');
  const objets = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`,
    `<< /Title (${chaine(`Reçu ${d.numero}`)}) /Producer (Diémé Kunda) >>`.replace('Diémé', chaine('Diémé')),
  ];
  let sortie = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const positions: number[] = [];
  objets.forEach((o, i) => { positions.push(sortie.length); sortie += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = sortie.length;
  sortie += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  sortie += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R /Info ${objets.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // chaque caractère vaut un octet (latin1)
  const octets = new Uint8Array(sortie.length);
  for (let i = 0; i < sortie.length; i++) octets[i] = sortie.charCodeAt(i) & 0xff;
  return octets;
}
