// qui_fait_quoi : repérer une date promise dans un message (« je vous appelle jeudi 31 décembre après 18 h », « demain matin »)
// pour proposer d'en faire un vrai rendez-vous. Aucune IA : des règles simples, en français, à l'heure de Paris.
// Rend le jour (AAAA-MM-JJ), l'heure (HH:MM) si elle est dite, et le passage repéré ; ou null si rien de sûr.
import { jourParis } from './outils';

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const sansAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, "'");
const deux = (n: number) => String(n).padStart(2, '0');

/** Le jour de la semaine à Paris (0 = dimanche) pour une date AAAA-MM-JJ. */
const jourSemaine = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

export type DateTrouvee = { jour: string; heure: string | null; extrait: string };

export function trouverDate(texte: string, maintenant = new Date()): DateTrouvee | null {
  if (!texte?.trim()) return null;
  const t = sansAccents(texte);
  const aujourdhui = jourParis(0, maintenant);
  let jour: string | null = null; let debut = -1; let fin = -1;
  const prendre = (j: string, m: RegExpExecArray) => { if (jour) return; jour = j; debut = m.index; fin = m.index + m[0].length; };

  // 1. une date écrite : « 31 décembre », « le 2 janvier », « 31/12 »
  const reMois = new RegExp(`\\b(?:le\\s+)?(\\d{1,2})(?:er)?\\s+(${MOIS.join('|')})\\b`);
  const m1 = reMois.exec(t);
  if (m1) {
    const j = Number(m1[1]); const mo = MOIS.indexOf(m1[2]) + 1;
    let an = Number(aujourdhui.slice(0, 4));
    if (`${an}-${deux(mo)}-${deux(j)}` < aujourdhui) an += 1;
    if (j >= 1 && j <= 31) prendre(`${an}-${deux(mo)}-${deux(j)}`, m1);
  }
  const m2 = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(t);
  if (!jour && m2) {
    const j = Number(m2[1]); const mo = Number(m2[2]);
    let an = m2[3] ? Number(m2[3].length === 2 ? `20${m2[3]}` : m2[3]) : Number(aujourdhui.slice(0, 4));
    if (!m2[3] && `${an}-${deux(mo)}-${deux(j)}` < aujourdhui) an += 1;
    if (j >= 1 && j <= 31 && mo >= 1 && mo <= 12) prendre(`${an}-${deux(mo)}-${deux(j)}`, m2);
  }
  // 2. « après-demain », « demain », « aujourd'hui », « ce soir »
  const m3 = /\bapres[- ]demain\b/.exec(t);
  if (m3) prendre(jourParis(2, maintenant), m3);
  const m4 = /\bdemain\b/.exec(t);
  if (m4) prendre(jourParis(1, maintenant), m4);
  const m5 = /\b(aujourd'hui|ce soir|cet apres-midi|ce matin)\b/.exec(t);
  if (m5) prendre(aujourdhui, m5);
  // 3. un jour de la semaine : « jeudi », « lundi prochain » (le prochain à venir ; aujourd'hui même → la semaine suivante)
  const m6 = new RegExp(`\\b(${JOURS.join('|')})(\\s+prochain)?\\b`).exec(t);
  if (m6) {
    const cible = JOURS.indexOf(m6[1]); const auj = jourSemaine(aujourdhui);
    let n = (cible - auj + 7) % 7; if (n === 0) n = 7;
    if (jour) { if (debut > m6.index) { debut = m6.index; } }   // « jeudi 31 décembre » : la date écrite l'emporte, l'extrait commence au jour
    else prendre(jourParis(n, maintenant), m6);
  }
  if (!jour) return null;

  // 4. l'heure, près de la date : « à 18 h », « 18h30 », « vers 11 h », « après 18 h », « midi » ; sinon le moment de la journée
  const zone = t.slice(Math.max(0, debut - 30), Math.min(t.length, fin + 40));
  let heure: string | null = null;
  const h1 = /\b(?:a|vers|apres|avant|des|pour)?\s*(\d{1,2})\s*(?:h|heures?)\s*(\d{2})?\b/.exec(zone);
  if (h1) { const h = Number(h1[1]); const mi = h1[2] ? Number(h1[2]) : 0; if (h >= 0 && h <= 23 && mi < 60) heure = `${deux(h)}:${deux(mi)}`; }
  else if (/\bapres-midi\b/.test(zone)) heure = '15:00';
  else if (/(^|[^-])\bmidi\b/.test(zone)) heure = '12:00';
  else if (/\bmatin(ee)?\b/.test(zone)) heure = '10:00';
  else if (/\bsoir(ee)?\b/.test(zone)) heure = '18:00';
  return { jour, heure, extrait: texte.slice(debut, fin).trim() };
}
