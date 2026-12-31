// Le message composé (C5) : le navigateur prépare le texte à partir des réponses prêtes cochées ; la base contrôle les blocs et
// applique les effets à partir des champs structurés, jamais du texte libre. Ordre fixe : bonjour, réponses cochées, prochaine
// étape, signature. Fonctions pures, sans texte d'aide : les gabarits viennent de la fiche en base.

export type Valeurs = Record<string, string | null | undefined>;
const CHAMP = /\{(\??[^{}\n]{1,80})\}/g;

/** Les champs d'un gabarit, dans l'ordre : « jour », « prochaine.action », « ?lieu exact » (à compléter par l'accompagnante). */
export function champsDe(gabarit: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of String(gabarit ?? '').matchAll(CHAMP)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** Remplace les champs connus ; les autres restent visibles entre accolades et sont rendus dans « manquants ». Jamais de HTML. */
export function remplir(gabarit: string | null | undefined, valeurs: Valeurs): { texte: string; manquants: string[] } {
  const manquants: string[] = [];
  const texte = String(gabarit ?? '').replace(CHAMP, (tout, nom: string) => {
    const v = valeurs[nom];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (!manquants.includes(nom)) manquants.push(nom);
    return tout;
  });
  return { texte, manquants };
}

/* ---------------------------------------------------------------- Dates (heure de Paris) */
const dUTC = (iso: string) => { const [a, m, j] = iso.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(a, (m || 1) - 1, j || 1, 12)); };
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const aujourdhuiParis = (maintenant = new Date()) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(maintenant);

/** « jeudi 14 janvier » (l'année seulement si la date est à plus de 10 mois d'aujourd'hui). */
export function dateMots(j: string | null | undefined, maintenant = new Date()): string {
  if (!j) return '';
  const d = dUTC(j);
  if (Number.isNaN(+d)) return '';
  const memeAnnee = Math.abs(+d - +dUTC(aujourdhuiParis(maintenant))) < 300 * 86400e3;
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(memeAnnee ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(d);
}
/** Heure de Paris d'un instant : « 18 h », « 18 h 30 ». */
export function heureMots(instant: string | null | undefined): string {
  if (!instant) return '';
  const d = new Date(instant);
  if (Number.isNaN(+d)) return '';
  const [h, m] = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Paris' }).format(d).split(':');
  return `${Number(h)} h${m !== '00' ? ` ${m}` : ''}`;
}
/** « jeudi 14 janvier à 18 h » pour un instant. */
export function instantMots(instant: string | null | undefined, maintenant = new Date()): string {
  if (!instant) return '';
  const j = aujourdhuiParis(new Date(instant));
  return `${dateMots(j, maintenant)} à ${heureMots(instant)}`;
}
/** Jours fériés en France (fixes, et Pâques calculé) : la base garde le dernier mot (table jours_feries). */
function paques(a: number): Date { const f = Math.floor, g = a % 19, c = f(a / 100), h = (c - f(c / 4) - f((8 * c + 13) / 25) + 19 * g + 15) % 30,
  i = h - f(h / 28) * (1 - f(29 / (h + 1)) * f((21 - g) / 11)), j = (a + f(a / 4) + i + 2 - c + f(c / 4)) % 7, l = i - j, m = 3 + f((l + 40) / 44), d = l + 28 - 31 * f(m / 4);
  return new Date(Date.UTC(a, m - 1, d, 12)); }
export function estFerie(j: string): boolean {
  const md = j.slice(5, 10);
  if (['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].includes(md)) return true;
  const p = paques(Number(j.slice(0, 4)));
  return [1, 39, 50].some((n) => { const x = new Date(p); x.setUTCDate(x.getUTCDate() + n); return iso(x) === j.slice(0, 10); });
}
/** Un samedi, un dimanche ou un jour férié passe au jour ouvré suivant (la base fait de même et garde le dernier mot). */
export function jourOuvre(j: string): string {
  const d = dUTC(j);
  for (let n = 0; n < 10 && (d.getUTCDay() === 0 || d.getUTCDay() === 6 || estFerie(iso(d))); n++) d.setUTCDate(d.getUTCDate() + 1);
  return iso(d);
}
export function datePassee(j: string, maintenant = new Date()): boolean { return j.slice(0, 10) < aujourdhuiParis(maintenant); }

/* ---------------------------------------------------------------- Composer */
export type ProchaineComposee = { gabarit?: string | null; action: string; qui: 'vous' | 'nous'; le: string };
export type Composition = { texte: string; manquants: string[]; pret: boolean; raison?: string };

export function composerMessage({ prenom, signature, blocs, prochaine, maintenant }: {
  prenom: string; signature: string; blocs: { texte: string }[]; prochaine: ProchaineComposee | null; maintenant?: Date;
}): Composition {
  const parties: string[] = [`Bonjour ${prenom || ''},`.replace(' ,', ',')];
  const manquants: string[] = [];
  for (const b of blocs) {
    const t = String(b.texte ?? '').trim();
    if (!t) continue;
    parties.push(t);
    for (const c of champsDe(t)) if (!manquants.includes(c)) manquants.push(c);
  }
  let raison: string | undefined;
  if (prochaine && prochaine.action.trim() && prochaine.le) {
    const g = prochaine.gabarit ?? '';
    const r = remplir(g, { 'prochaine.action': prochaine.action.trim(), 'prochaine.qui': prochaine.qui, 'prochaine.le': dateMots(prochaine.le, maintenant) });
    if (r.texte.trim()) parties.push(r.texte.trim());
    for (const c of r.manquants) if (!manquants.includes(c)) manquants.push(c);
    if (datePassee(prochaine.le, maintenant)) raison = 'La date de la prochaine étape est passée.';
  } else raison = 'La prochaine étape est obligatoire : ce qu’il faut faire, qui le fait, et pour quand.';
  if (signature.trim()) parties.push(signature.trim());
  if (!raison && manquants.length) raison = 'Il reste des champs à compléter.';
  return { texte: parties.join('\n\n'), manquants, pret: !raison, raison };
}

/* ---------------------------------------------------------------- Liens (m4) */
const URL_TEXTE = /https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?…»]/g;
export function liensDe(texte: string | null | undefined): string[] {
  return [...String(texte ?? '').matchAll(URL_TEXTE)].map((m) => m[0]);
}
/** Un lien de fiche : une adresse, ou un objet {url | lien | href, verifie_le} (format des fiches, V15). */
export function adresseLien(x: unknown): string | null {
  if (typeof x === 'string') return x;
  if (x && typeof x === 'object') { const o = x as Record<string, unknown>; const u = o.url ?? o.lien ?? o.href; return typeof u === 'string' ? u : null; }
  return null;
}
const normLien = (u: string) => u.trim().replace(/^http:/i, 'https:').replace(/\/+$/, '').replace(/^(https:\/\/[^/]+)/i, (h) => h.toLowerCase());
/** Les liens du texte qui ne viennent pas des actions de la fiche : l'écran affiche un avertissement (on peut envoyer quand même). */
export function liensHorsFiche(texte: string | null | undefined, liensFiche: unknown[]): string[] {
  const connus = new Set(liensFiche.map(adresseLien).filter((u): u is string => !!u).map(normLien));
  return liensDe(texte).filter((u) => !connus.has(normLien(u)));
}
