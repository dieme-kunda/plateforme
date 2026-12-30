// Exports tableur : une cellule qui commence par = + - @, une tabulation ou un retour chariot serait lue comme une formule par
// Excel, LibreOffice ou Google Sheets (« injection de formule »). On la préfixe d'une apostrophe, sauf un vrai nombre (-12,50).
export function celluleSure(v: unknown): string {
  const s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+([.,]\d+)?$/.test(s.trim())) return `'${s}`;
  return s;
}
