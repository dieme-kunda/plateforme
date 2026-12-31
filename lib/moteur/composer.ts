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
/** Un samedi ou un dimanche passe au lundi (la base fait de même et garde le dernier mot, jours fériés compris). */
export function jourOuvre(j: string): string {
  const d = dUTC(j);
  const w = d.getUTCDay();
  if (w === 6) d.setUTCDate(d.getUTCDate() + 2);
  else if (w === 0) d.setUTCDate(d.getUTCDate() + 1);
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
const normLien = (u: string) => u.trim().replace(/^http:/i, 'https:').replace(/\/+$/, '').replace(/^(https:\/\/[^/]+)/i, (h) => h.toLowerCase());
/** Les liens du texte qui ne viennent pas des actions de la fiche : l'écran affiche un avertissement (on peut envoyer quand même). */
export function liensHorsFiche(texte: string | null | undefined, liensFiche: string[]): string[] {
  const connus = new Set(liensFiche.map(normLien));
  return liensDe(texte).filter((u) => !connus.has(normLien(u)));
}
