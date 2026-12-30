// Outils partagés par les écrans du développeur C (Mon engagement, Finances bénévolat, Bilan) : dates en français,
// export CSV, documents imprimables (attestation, convention, lettre de mission, relevé, rapport). Aucun calcul de droit
// ni de chiffre : les nombres viennent tous de la base (bo1_socle.sql), l'écran ne fait que les mettre en page.
import type { Jour } from '@/lib/bo/types';
import { celluleSure } from '@/lib/csvSur';

const FUSEAU = 'Europe/Paris';

/** « 2026-12-28 » → Date à midi UTC (aucun décalage de jour, quel que soit le fuseau). */
export const dateDe = (j: string) => new Date(`${j.slice(0, 10)}T12:00:00Z`);
/** Aujourd'hui à Paris, au format AAAA-MM-JJ. */
export const aujourdhui = (): Jour => new Date().toLocaleDateString('sv-SE', { timeZone: FUSEAU });
/** 1er jour du mois d'une date AAAA-MM-JJ. */
export const debutMois = (j: Jour): Jour => `${j.slice(0, 7)}-01`;
/** Dernier jour du mois. */
export const finMois = (j: Jour): Jour => {
  const [a, m] = j.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(a, m, 0, 12)).toISOString().slice(0, 10);
};
/** Décale un mois (AAAA-MM-01). */
export const autreMois = (j: Jour, n: number): Jour => {
  const [a, m] = j.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1, 12)).toISOString().slice(0, 10);
};

/** « lundi 11 janvier » (l'année seulement si elle n'est pas l'année en cours). */
export const jourLong = (j: string, annee?: boolean) => {
  const d = dateDe(j);
  const memeAnnee = j.slice(0, 4) === aujourdhui().slice(0, 4);
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...((annee ?? !memeAnnee) ? { year: 'numeric' } : {}), timeZone: 'UTC' });
};
/** « 11 janvier 2027 ». */
export const dateCourte = (j: string) => dateDe(j).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** « 28/12/2026 ». */
export const dateChiffres = (j: string) => dateDe(j).toLocaleDateString('fr-FR', { timeZone: 'UTC' });
/** « janvier » ou « janvier 2027 ». */
export const nomMois = (j: string, annee = false) =>
  dateDe(debutMois(j)).toLocaleDateString('fr-FR', { month: 'long', ...(annee ? { year: 'numeric' } : {}), timeZone: 'UTC' });
/** « octobre 2026 ». */
export const moisAnnee = (j: string) => nomMois(j, true);
/** « de janvier », « d'octobre ». */
export const deMois = (j: string) => { const m = nomMois(j); return /^[aeiouéèêâîôûh]/i.test(m) ? `d’${m}` : `de ${m}`; };

/** Euros arrondis à l'euro, sans décimale : « 67 € ». La base donne la valeur exacte, arrondie au total. */
export const eurosRonds = (v: number | null | undefined) =>
  v == null ? '' : `${Math.round(v).toLocaleString('fr-FR')} €`;
/** « 4,60 € ». */
export const eurosCentimes = (v: number | null | undefined) =>
  v == null ? '' : `${Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
/** « 12,51 € ». */
export const taux = (v: number | null | undefined) => eurosCentimes(v);

/** Montant saisi au clavier (« 4,60 », « 4.6 », « 12 € ») → nombre, ou null. */
export const lireMontant = (s: string): number | null => {
  const t = s.replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
};

// ---------------------------------------------------------------- CSV (tableur français : « ; », BOM, virgule décimale)
const champCsv = (v: unknown) => {
  // tresorerie (E8) : formules neutralisées (=, +, -, @, tabulation, retour chariot en tête de cellule)
  const s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : celluleSure(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (lignes: unknown[][]) => '\uFEFF' + lignes.map((l) => l.map(champCsv).join(';')).join('\r\n');
export function telecharger(nom: string, contenu: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = nom; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------------------------------------------------------------- Documents imprimables
/** Échappe une valeur avant de la mettre dans le document. */
export const h = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export const MAISON = {
  nom: 'Diémé Kunda',
  qui: 'association régie par la loi du 1er juillet 1901 (organisation familiale), déclarée sous le numéro RNA W952016533',
  siege: 'Deuil-la-Barre (Val-d’Oise)',
  ville: 'Deuil-la-Barre',
  contact: 'contactdiemekunda@gmail.com',
};

const STYLE = `
@font-face { font-family: "Fraunces"; src: url("/polices/fraunces-latin-variable.woff2") format("woff2"); font-weight: 300 900; }
@font-face { font-family: "Atkinson Next"; src: url("/polices/atkinson-next-latin-400.woff2") format("woff2"); font-weight: 400; }
@font-face { font-family: "Atkinson Next"; src: url("/polices/atkinson-next-latin-700.woff2") format("woff2"); font-weight: 700; }
@page { size: A4; margin: 18mm 18mm 20mm; }
* { box-sizing: border-box; }
html { background: #EDE4D8; }
body { margin: 0; font: 15px/1.55 "Atkinson Next", system-ui, sans-serif; color: #1E2633; }
.outils { position: sticky; top: 0; display: flex; gap: 10px; align-items: center; justify-content: center; flex-wrap: wrap; padding: 12px; background: #1B283B; color: #F3EADF; }
.outils button { min-height: 48px; padding: 0 22px; border-radius: 999px; border: 0; background: #F3EADF; color: #1B283B; font: 700 17px/1 "Atkinson Next", system-ui, sans-serif; cursor: pointer; }
.outils button:focus-visible { outline: 3px solid #D8C3A5; outline-offset: 2px; }
.outils span { font-size: 15px; }
.page { width: 210mm; max-width: 100%; min-height: 297mm; margin: 16px auto; padding: 18mm; background: #fff; box-shadow: 0 10px 30px -12px rgba(27,40,59,.35); }
.page + .page { break-before: page; }
header.doc { display: flex; align-items: center; gap: 14px; padding-bottom: 14px; border-bottom: 2px solid #947352; margin-bottom: 26px; }
header.doc img { width: 48px; height: 48px; border-radius: 12px; }
header.doc b { display: block; font: 700 21px/1.1 "Fraunces", Georgia, serif; color: #1B283B; }
header.doc span { font-size: 13px; color: #5A606B; }
h1 { font: 700 28px/1.15 "Fraunces", Georgia, serif; color: #1B283B; margin: 0 0 6px; }
h2 { font: 700 18px/1.25 "Fraunces", Georgia, serif; color: #1B283B; margin: 22px 0 6px; }
p { margin: 0 0 10px; }
.sous { color: #5A606B; margin-bottom: 22px; }
ul { margin: 0 0 10px; padding-left: 20px; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; }
th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #E2D9CC; vertical-align: top; }
th { font-size: 13px; color: #5A606B; font-weight: 700; }
td.n, th.n { text-align: right; white-space: nowrap; }
tr.total td { font-weight: 700; border-bottom: 0; border-top: 2px solid #CDBFAC; }
.chiffres { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin: 10px 0 16px; }
.chiffres div { border: 1.5px solid #E2D9CC; border-radius: 12px; padding: 10px 14px; }
.chiffres b { display: block; font: 700 26px/1.1 "Fraunces", Georgia, serif; color: #1B283B; }
.encadre { background: #FAF7F2; border-left: 4px solid #947352; padding: 10px 14px; margin: 12px 0; }
.mention { font-size: 13px; color: #5A606B; }
.signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 34px; }
.signatures div { border-top: 1px solid #CDBFAC; padding-top: 8px; min-height: 90px; font-size: 14px; }
.signatures.une { grid-template-columns: 1fr; max-width: 320px; margin-left: auto; }
footer.doc { margin-top: 30px; padding-top: 10px; border-top: 1px solid #E2D9CC; font-size: 12px; color: #5A606B; }
@media print { html { background: #fff; } .outils { display: none; } .page { margin: 0; padding: 0; width: auto; min-height: 0; box-shadow: none; } }
@media (max-width: 600px) { .page { padding: 20px 16px; margin: 0; min-height: 0; } .chiffres, .signatures { grid-template-columns: 1fr; } }
`;

export const enteteDoc = () =>
  `<header class="doc"><img src="/img/monogramme-96.webp" alt=""><div><b>${h(MAISON.nom)}</b><span>Organisation familiale · ${h(MAISON.siege)}</span></div></header>`;
export const piedDoc = () =>
  `<footer class="doc">${h(MAISON.nom)}, ${h(MAISON.qui)}. Siège à ${h(MAISON.siege)}. ${h(MAISON.contact)}</footer>`;

/** Une page A4 : en-tête de la maison, contenu, pied. */
export const pageDoc = (contenu: string) => `<section class="page">${enteteDoc()}${contenu}${piedDoc()}</section>`;

export type FenetreDoc = { w: Window | null };

/** À appeler DANS le geste (clic) : ouvre l'onglet tout de suite (sinon le navigateur le bloque après un appel à la base). */
export function ouvrirDocument(): FenetreDoc {
  const w = window.open('', '_blank');
  if (w) {
    try {
      w.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Préparation…</title><body style="font:17px system-ui;padding:24px">Préparation du document…</body></html>');
      w.document.close();
    } catch { /* onglet fermé */ }
  }
  return { w };
}

/** Remplit l'onglet ouvert (ou, s'il a été bloqué, imprime par un cadre caché). `pages` : le HTML d'une ou plusieurs pageDoc(). */
/** Le document complet (en-tête HTML, style de la maison, barre « Imprimer »), sans l'ouvrir. `style` : règles en plus. */
export function htmlDocument(titre: string, pages: string, style = '') {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${h(titre)}</title><style>${STYLE}${style}</style></head><body>
<div class="outils" role="toolbar" aria-label="Document"><span>${h(titre)}</span><button type="button" onclick="window.print()">Imprimer ou enregistrer en PDF</button></div>
${pages}</body></html>`;
}

export function ecrireDocument(f: FenetreDoc, titre: string, pages: string, style = '') {
  const html = htmlDocument(titre, pages, style);
  if (f.w && !f.w.closed) {
    f.w.document.open(); f.w.document.write(html); f.w.document.close();
    f.w.focus();
    return;
  }
  // Repli : onglet bloqué. Cadre caché, puis la fenêtre d'impression (le navigateur propose « Enregistrer en PDF »).
  const cadre = document.createElement('iframe');
  cadre.setAttribute('aria-hidden', 'true'); cadre.tabIndex = -1;
  Object.assign(cadre.style, { position: 'fixed', width: '0', height: '0', border: '0', right: '0', bottom: '0' });
  document.body.appendChild(cadre);
  const d = cadre.contentWindow?.document;
  if (!d) return;
  d.open(); d.write(html); d.close();
  setTimeout(() => { cadre.contentWindow?.focus(); cadre.contentWindow?.print(); setTimeout(() => cadre.remove(), 60000); }, 400);
}

/** Ferme l'onglet préparé si la base a refusé (on affiche alors l'erreur dans l'écran). */
export const fermerDocument = (f: FenetreDoc) => { try { f.w?.close(); } catch { /* rien */ } };
