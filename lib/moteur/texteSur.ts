// Affichage sûr des textes du catalogue et des messages (MD14) : on découpe le texte en morceaux, l'écran les rend en éléments
// React. Aucun HTML n'est jamais interprété : « <b>x</b> » s'affiche tel quel. Le format léger du catalogue est compris :
// **gras**, [texte](https://…), adresses https://… et numéros tel:. Seuls https, http, mailto et tel deviennent des liens.

export type Morceau =
  | { t: 'texte'; v: string }
  | { t: 'gras'; v: string }
  | { t: 'lien'; v: string; href: string }
  | { t: 'br' }
  | { t: 'para' };

/** Adresse de lien acceptée, sinon null (javascript:, data:, vbscript:, chemin relatif… restent du texte). */
export function hrefSur(u: string): string | null {
  const s = String(u ?? '').trim();
  if (/^https?:\/\/[^\s<>"']+$/i.test(s)) return s;
  if (/^mailto:[^\s<>"']+@[^\s<>"']+$/i.test(s)) return s;
  if (/^tel:\+?[0-9 .-]{3,20}$/i.test(s)) return s.replace(/[ .-]/g, '');
  return null;
}

// [texte](lien) | **gras** | https://… (sans la ponctuation finale)
const MOTIF = /\[([^\]\n]{1,200})\]\(([^)\s]{1,500})\)|\*\*([^*\n]{1,300})\*\*|(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?…»])/g;

function ligne(s: string, out: Morceau[]) {
  let i = 0;
  let m: RegExpExecArray | null;
  MOTIF.lastIndex = 0;
  const texte = (v: string) => { if (!v) return; const d = out[out.length - 1]; if (d && d.t === 'texte') d.v += v; else out.push({ t: 'texte', v }); };
  while ((m = MOTIF.exec(s))) {
    texte(s.slice(i, m.index));
    if (m[1] !== undefined) {
      const h = hrefSur(m[2]);
      if (h) out.push({ t: 'lien', v: m[1], href: h }); else texte(m[0]);
    } else if (m[3] !== undefined) out.push({ t: 'gras', v: m[3] });
    else if (m[4] !== undefined) { const h = hrefSur(m[4]); if (h) out.push({ t: 'lien', v: m[4], href: h }); else texte(m[4]); }
    i = m.index + m[0].length;
  }
  texte(s.slice(i));
}

/** Morceaux d'un texte : paragraphes (ligne vide), retours à la ligne, gras, liens. */
export function morceaux(texte: string | null | undefined): Morceau[] {
  const out: Morceau[] = [];
  const paras = String(texte ?? '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  paras.forEach((p, ip) => {
    if (ip) out.push({ t: 'para' });
    p.split('\n').forEach((l, il) => { if (il) out.push({ t: 'br' }); ligne(l, out); });
  });
  return out;
}

/** Texte brut, sans marques (pour un aperçu court ou un libellé d'accessibilité). */
export function texteBrut(texte: string | null | undefined): string {
  return morceaux(texte).map((m) => (m.t === 'br' ? ' ' : m.t === 'para' ? ' ' : m.v)).join('').replace(/\s+/g, ' ').trim();
}
