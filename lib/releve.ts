// tresorerie (P20-6) : lecture d'un relevé bancaire exporté en CSV (Qonto, banques françaises, tableur).
// Rien n'est connecté à la banque : la trésorière télécharge le fichier dans l'espace de la banque et le dépose ici.
// On ne garde que date, libellé, montant et référence ; toute colonne de numéro de compte (IBAN, BIC, RIB) est ignorée,
// et la base masque encore les numéros restés dans les libellés.

export type LigneReleve = { date: string; libelle: string; montant: number; reference?: string };
export type Lecture = { lignes: LigneReleve[]; ignorees: number; colonnes: string[]; erreur?: string };

/** E2 : décode le fichier de la banque. BOM UTF-8 ou UTF-16 respecté ; UTF-8 s'il est valide, sinon Windows-1252 (latin-1),
 *  l'encodage courant des banques françaises. */
export function decoderReleve(buf: ArrayBuffer): string {
  const o = new Uint8Array(buf);
  if (o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf) return new TextDecoder('utf-8').decode(o.subarray(3));
  if (o[0] === 0xff && o[1] === 0xfe) return new TextDecoder('utf-16le').decode(o.subarray(2));
  if (o[0] === 0xfe && o[1] === 0xff) return new TextDecoder('utf-16be').decode(o.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(o); } catch { return new TextDecoder('windows-1252').decode(o); }
}

const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Découpe une ligne CSV (guillemets doublés acceptés). */
export function decouper(ligne: string, sep: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < ligne.length; i++) {
    const c = ligne[i];
    if (q) {
      if (c === '"' && ligne[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/** « 1 234,56 », « -12.30 », « 1.234,56 € », « (45,00) » → nombre ; NaN si illisible. */
export function lireMontantReleve(t: string): number {
  let s = (t ?? '').replace(/[\s\u00a0\u202f€]|EUR/gi, '');
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  const n = Math.round(Number(s) * 100) / 100;
  return neg ? -n : n;
}

/** « 29/12/2026 », « 29-12-26 », « 2026-12-29 », « 2026-12-29T10:00:00Z » → « 2026-12-29 » ; '' si illisible. */
export function lireDateReleve(t: string): string {
  const s = (t ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const a = m[3].length === 2 ? `20${m[3]}` : m[3];
    const mo = Number(m[2]), j = Number(m[1]);
    if (mo < 1 || mo > 12 || j < 1 || j > 31) return '';
    return `${a}-${String(mo).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
  }
  return '';
}

const INTERDITES = /iban|bic|swift|rib|numero de compte|n° de compte|compte beneficiaire|account/;

/** Lit le texte d'un fichier CSV de relevé. */
export function lireReleve(texte: string): Lecture {
  const brut = texte.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!brut.length) return { lignes: [], ignorees: 0, colonnes: [], erreur: 'Le fichier est vide.' };
  const sep = [';', ',', '\t'].map((s) => [s, brut.slice(0, 15).reduce((n, l) => n + decouper(l, s).length, 0)] as const).sort((a, b) => b[1] - a[1])[0][0];
  // ligne d'en-tête : la première qui nomme une date et un montant (ou débit / crédit)
  let h = -1; let cols: string[] = [];
  for (let i = 0; i < Math.min(brut.length, 30); i++) {
    const c = decouper(brut[i], sep).map(sansAccent);
    if (c.some((x) => x.includes('date')) && c.some((x) => /montant|debit|credit|amount/.test(x))) { h = i; cols = c; break; }
  }
  if (h < 0) return { lignes: [], ignorees: 0, colonnes: [], erreur: 'Colonnes introuvables : il faut au moins « Date » et « Montant » (ou « Débit » et « Crédit »).' };
  const idx = (f: (x: string) => boolean) => cols.findIndex((x) => !INTERDITES.test(x) && f(x));
  const iDate = (() => { const o = idx((x) => /date (de l.)?operation|date operation/.test(x)); return o >= 0 ? o : idx((x) => x.startsWith('date')); })();
  const iMontant = idx((x) => /^montant|amount/.test(x) && !/devise|origine/.test(x));
  const iDebit = idx((x) => x.startsWith('debit'));
  const iCredit = idx((x) => x.startsWith('credit'));
  const iLib = [idx((x) => /^libelle|^label|^description|^intitule|^nature/.test(x)), idx((x) => /contrepartie|tiers|beneficiaire|emetteur|counterparty/.test(x) && !INTERDITES.test(x))].filter((i) => i >= 0);
  const iRef = idx((x) => /^reference|^ref\b|^communication|^note/.test(x));
  if (iDate < 0 || (iMontant < 0 && iDebit < 0 && iCredit < 0)) return { lignes: [], ignorees: 0, colonnes: cols, erreur: 'Colonnes de date ou de montant introuvables.' };
  const lignes: LigneReleve[] = []; let ignorees = 0;
  for (const l of brut.slice(h + 1)) {
    const c = decouper(l, sep);
    const date = lireDateReleve(c[iDate] ?? '');
    let montant = NaN;
    if (iMontant >= 0) montant = lireMontantReleve(c[iMontant] ?? '');
    else {
      const d = lireMontantReleve(c[iDebit] ?? ''), cr = lireMontantReleve(c[iCredit] ?? '');
      montant = (Number.isFinite(cr) ? Math.abs(cr) : 0) - (Number.isFinite(d) ? Math.abs(d) : 0);
      if (!Number.isFinite(d) && !Number.isFinite(cr)) montant = NaN;
    }
    if (!date || !Number.isFinite(montant) || montant === 0) { ignorees++; continue; }
    const libelle = iLib.map((i) => c[i] ?? '').filter(Boolean).join(' – ').slice(0, 300) || 'Opération';
    const reference = iRef >= 0 ? (c[iRef] ?? '').slice(0, 80) : '';
    lignes.push({ date, libelle, montant, ...(reference ? { reference } : {}) });
  }
  return { lignes, ignorees, colonnes: cols };
}
