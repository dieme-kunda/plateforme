// Outils de la fiche d'une demande (développeur A) : dates en mots (heure de Paris), navigation dans l'adresse unique
// #demande/DOS-…/<sous>, et petites phrases d'affichage. Aucun calcul de droit, d'état ni de « prochaine chose » :
// la base décide (prochaine_chose, fiche_demande) ; ces outils ne font que mettre en mots ce qu'elle renvoie.
import { useContext } from 'react';
import { AdminCtx } from '@/components/admin/outils';
import { messageBase } from '@/lib/bo/api';
import type { Demarche, FicheDemande, TypeChose, TypeAccompagnement } from '@/lib/bo/types';

export const TZ = 'Europe/Paris';
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** Les morceaux d'une date à Paris (année, mois 0-11, jour, jour de semaine, heure, minute). */
export function parts(d: Date | string) {
  const x = typeof d === 'string' ? new Date(d) : d;
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(x)) o[p.type] = p.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday);
  return { a: Number(o.year), m: Number(o.month) - 1, j: Number(o.day), js: wd, h: Number(o.hour) % 24, mi: Number(o.minute) };
}
const cle = (p: { a: number; m: number; j: number }) => p.a * 10000 + p.m * 100 + p.j;
/** Écart en jours (calendrier de Paris) entre aujourd'hui et la date : 0 aujourd'hui, 1 demain, -1 hier. */
export function ecartJours(d: Date | string, maintenant = new Date()) {
  const a = parts(d), b = parts(maintenant);
  return Math.round((Date.UTC(a.a, a.m, a.j) - Date.UTC(b.a, b.m, b.j)) / 86400000);
}
/** « 18 h », « 18 h 30 ». */
export const heureMots = (d: Date | string) => { const p = parts(d); return `${p.h} h${p.mi ? ` ${String(p.mi).padStart(2, '0')}` : ''}`; };
/** « mardi 9 novembre » (+ l'année si elle n'est pas l'année en cours). */
export function jourMots(d: Date | string, { annee = 'auto' as 'auto' | boolean } = {}) {
  const p = parts(d), n = parts(new Date());
  const an = annee === true || (annee === 'auto' && p.a !== n.a);
  return `${JOURS[p.js]} ${p.j === 1 ? '1er' : p.j} ${MOIS[p.m]}${an ? ` ${p.a}` : ''}`;
}
/** « Samedi 9 janv. » (chronologie, compact). */
export function jourCourt(d: Date | string, avecHeure = false) {
  const p = parts(d), n = parts(new Date());
  const s = `${JOURS[p.js][0].toUpperCase()}${JOURS[p.js].slice(1)} ${p.j} ${MOIS_COURTS[p.m]}${p.a !== n.a ? ` ${p.a}` : ''}`;
  return avecHeure ? `${s}, ${heureMots(d)}` : s;
}
/** « aujourd'hui », « demain », « hier », sinon « le mardi 12 janvier ». */
export function quandMots(d: Date | string, { le = true } = {}) {
  const e = ecartJours(d);
  if (e === 0) return 'aujourd’hui';
  if (e === 1) return 'demain';
  if (e === -1) return 'hier';
  return `${le ? 'le ' : ''}${jourMots(d)}`;
}
/** « le mardi 12 janvier, vers 18 heures » : pour une phrase envoyée à la famille (dates et heures en mots). */
export function rendezVousMots(d: Date | string, creneau?: string | null) {
  const p = parts(d);
  const e = ecartJours(d);
  const jour = e === 0 ? `aujourd’hui` : e === 1 ? `demain, ${JOURS[p.js]}` : `le ${jourMots(d)}`;
  const h = creneau ? creneau : p.mi ? `vers ${p.h} heures ${p.mi}` : `vers ${p.h} heures`;
  return `${jour}, ${h}`;
}

/** Une date de Paris (AAAA-MM-JJ, heure) en ISO avec le bon décalage (heure d'hiver ou d'été). */
export function isoParis(jour: string, heure = 18, minute = 0) {
  const [a, m, j] = jour.split('-').map(Number);
  // on cherche le décalage de Paris à cette date-là
  const essai = new Date(Date.UTC(a, m - 1, j, heure, minute));
  const p = parts(essai);
  const decal = (Date.UTC(p.a, p.m, p.j, p.h, p.mi) - essai.getTime()) / 60000; // minutes
  return new Date(Date.UTC(a, m - 1, j, heure, minute) - decal * 60000).toISOString();
}
/** AAAA-MM-JJ du jour de Paris, décalé de n jours. */
export function jourParis(n = 0, depuis = new Date()) {
  const p = parts(depuis);
  const d = new Date(Date.UTC(p.a, p.m, p.j + n));
  return d.toISOString().slice(0, 10);
}
/** Le prochain jour ouvré (pas le dimanche) à partir de n jours. */
export function jourOuvre(n: number) {
  let k = n;
  for (let i = 0; i < 7; i++) { const j = jourParis(k); if (new Date(`${j}T12:00:00Z`).getUTCDay() !== 0) return j; k++; }
  return jourParis(n);
}
/** Vrai entre 21 h et 8 h (heure de Paris) : aucune notification ni point de suivi, sauf deuil et urgence. */
export const estNuit = (iso: string) => { const h = parts(iso).h; return h >= 21 || h < 8; };

/** Le message d'une erreur de la base (P0001 : phrase française prête à afficher). */
export const erreur = (e: { message: string; code?: string } | null | undefined, defaut?: string) => messageBase(e, defaut);

/** Mot de type pour « Prochaine chose : un point de suivi ». */
export const ARTICLE_TYPE: Record<TypeChose, string> = {
  urgence: 'une urgence', point_suivi: 'un point de suivi', rdv: 'un rendez-vous', orienter: 'une orientation', relais: 'un relais',
  mobiliser: 'une mobilisation', lire: 'à lire', expliquer: 'une explication',
};
/** Icône du gros bouton selon le type de la prochaine chose. */
export const ICONE_BOUTON: Record<TypeChose, string> = {
  urgence: 'tel', point_suivi: 'tel', rdv: 'horloge', orienter: 'lien-ext', relais: 'pole', mobiliser: 'annonce', lire: 'coche2', expliquer: 'doc',
};
export const ICONE_TACHE: Record<TypeAccompagnement, string> = {
  expliquer: 'doc', orienter: 'lien-ext', point_suivi: 'tel', mobiliser: 'annonce', relais: 'pole', rdv: 'horloge', appel: 'tel', deplacement: 'lieu',
};

/** Contexte du back-office s'il est là (sinon, une page isolée de test). */
export function useCtx() {
  const c = useContext(AdminCtx);
  return { moiId: (c?.moi?.id as string | undefined) ?? null, poles: c?.poles ?? [], aller: c?.aller, membres: c?.membres ?? [], direction: !!c?.direction };
}

/** L'adresse de base d'une demande et la navigation dans ses sous-écrans (feuilles, réponse). */
export function adresse(numero: string, sous?: string) { return `#demande/${numero}${sous ? `/${sous}` : ''}`; }

/** « Trouver un narrateur (bloqué), finir les présents et contacter des salles. » : ses démarches du moment, en mots. */
export function phraseElleDoit(f: FicheDemande): { morceaux: { texte: string; bloque?: boolean }[] } | null {
  const toutes = f.besoins.flatMap((b) => b.demarches ?? []);
  if (!toutes.length) return null;
  const bloq = toutes.filter((d) => d.etat === 'bloque');
  const enc = toutes.filter((d) => d.etat === 'en_cours');
  const afaire: Demarche[] = [];
  for (const b of f.besoins) { const d = (b.demarches ?? []).find((x) => x.etat === 'a_faire'); if (d) afaire.push(d); }
  const liste = [...bloq.map((d) => ({ texte: d.libelle, bloque: true })), ...enc.map((d) => ({ texte: d.libelle })), ...afaire.map((d) => ({ texte: d.libelle }))];
  const vus = new Set<string>();
  const uniques = liste.filter((x) => (vus.has(x.texte) ? false : (vus.add(x.texte), true))).slice(0, 3);
  return uniques.length ? { morceaux: uniques } : null;
}

/** Première phrase d'un texte (pour une ligne de détail), sans couper un mot. */
export function premierePhrase(t?: string | null, max = 110) {
  if (!t) return '';
  const p = t.split(/(?<=[.!?])\s/)[0];
  return p.length <= max ? p : `${p.slice(0, p.lastIndexOf(' ', max))}…`;
}

/** « d’Awa », « de Kady » : l'élision devant une voyelle. */
export const deP = (prenom: string) => (/^[aeiouyàâéèêëîïôöûüœh]/i.test(prenom) ? `d’${prenom}` : `de ${prenom}`);
/** La phrase {dit} (écrite pour la famille, « Vous nous avez écrit… ») remise à la troisième personne pour l'équipe. */
/** demandes_defauts : avec le prénom (« John nous a écrit pour… »), jamais « Elle » : la famille est souvent un homme. */
export const ditEquipe = (dit: string, prenom = 'La famille') => dit.replace(/^Vous nous avez écrit pour /, `${prenom} nous a écrit pour `).replace(/ Vous avez besoin de /, ` ${prenom === 'La famille' ? 'Elle' : prenom} a besoin de `)
  .replace(/\bvotre\b/g, 'son').replace(/\bvos\b/g, 'ses').replace(/ que j'ai bien notées/, '');

/** Le prénom de la famille, ou « la famille ». */
export const prenomDe = (f: FicheDemande) => f.personne.prenom || 'la famille';
