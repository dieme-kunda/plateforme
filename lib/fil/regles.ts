// Les règles du fil (PROPOSITION.md § 5.2), en fonctions pures : aucune lecture, aucun navigateur. Testées par regles.test.ts.
// 1. Clé de groupe ; 2. fusion des éléments de même clé ; 3. répartition d'Aujourd'hui (un contenu une seule fois par page) ;
// 4. choix de la chose mise en avant ; 5. durées ; 6. « À la une » (3 au plus, jamais de remplissage) ; 7. 2 étiquettes au plus ;
// 8. tri de Nouvelles (à la une, puis le plus récent).
import type { ActionPerso, ActuEntree, Aujourdhui, ElementFil, Filtre, R, Sources, TypeFil } from './types';

const H = 3600e3;
const J = 24 * H;

/** Durées d'affichage. Un élément expiré sort de la page concernée, jamais de la base. */
export const DUREES = {
  deuilEnGrand: 72 * H,          // l'avis en grand en haut d'Aujourd'hui, pour tous les membres
  deuilFamille: 7 * J,           // puis « Dans la famille » jusqu'au 7e jour
  deuilNouvelles: 75 * J,        // puis Nouvelles, filtre Famille
  bonneNouvelleFamille: 14 * J,  // « Dans la famille » jusqu'à la fête, au plus 14 jours
  bonneNouvelleNouvelles: 45 * J,
  arriveesAujourdhui: 7 * J,
  arriveesNouvelles: 14 * J,
  annonceNouvelles: 30 * J,
  datesProches: 30 * J,          // « Vos prochaines dates » : dans les 30 jours, ou inscrit
  pourVousVu: 7 * J,             // un bon plan envoyé reste dans « Aussi pour vous » 7 jours après avoir été vu
  activitePassee: 6 * H,         // une activité commencée reste 6 h
  uneMax: 3,
} as const;

/* ------------------------------------------------------------------------------------------------ 1. Clé de groupe */
const ms = (d?: string | number | null) => (d == null || d === '' ? 0 : typeof d === 'number' ? d : +new Date(d) || 0);
/** Semaine ISO « 2026-W52 » (arrivées groupées). */
export function semaineIso(t: number): string {
  const d = new Date(t);
  const u = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const jour = u.getUTCDay() || 7;
  u.setUTCDate(u.getUTCDate() + 4 - jour);
  const debut = new Date(Date.UTC(u.getUTCFullYear(), 0, 1));
  const n = Math.ceil(((+u - +debut) / J + 1) / 7);
  return `${u.getUTCFullYear()}-W${String(n).padStart(2, '0')}`;
}

/** La clé d'un contenu du fil d'actualités. La base la donne (src.groupe, accueil_fil.sql) ; sans elle (base d'avant), mêmes règles
 *  avec ce que l'écran sait : lien « /espace#deuil/<id> » ou titre « Avis de décès : … » d'un deuil connu, bonne nouvelle connue. */
export function cleDe(x: ActuEntree, s: Pick<Sources, 'deuils' | 'bonnesNouvelles'>): string {
  if (typeof x.src?.groupe === 'string' && x.src.groupe) return x.src.groupe;
  if (x.genre === 'annonce') {
    const url = String(x.src?.action_url ?? x.lien ?? '');
    const m = /#deuil\/([0-9a-f-]{36})/i.exec(url);
    if (m) return `deuil:${m[1]}`;
    const d = s.deuils.find((d) => d.titre && d.titre === x.titre);
    if (d) return `deuil:${d.id}`;
    const bn = s.bonnesNouvelles.find((b) => b.publication_id === x.id);
    if (bn) return `bn:${bn.id}`;
    if (x.src?.evenement_id) return `evt:${x.src.evenement_id}`;
    return `pub:${x.id}`;
  }
  if (x.genre === 'evenement') {
    const bn = s.bonnesNouvelles.find((b) => b.evenement?.id === x.id);
    return bn ? `bn:${bn.id}` : `evt:${x.id}`;
  }
  return x.genre === 'ressource' ? `res:${x.id}` : `off:${x.id}`;
}

const typeDeCle = (cle: string, genre: ActuEntree['genre']): TypeFil =>
  cle.startsWith('deuil:') ? 'deuil' : cle.startsWith('bn:') ? 'bonne_nouvelle' : genre === 'evenement' ? 'activite'
    : genre === 'ressource' ? 'ressource' : genre === 'offre' ? 'offre' : 'annonce';

/* ------------------------------------------------------------------------------------------------ 2. Normalisation et fusion */
const vide = (cle: string, type: TypeFil, titre: string, source: string): ElementFil => ({
  cle, type, titre, publieLe: 0, une: false, ordreUne: null, pourMoi: false, aMoi: false, demo: false, inscrit: false, nouveau: false, sources: [source], ref: {},
});

/** Toutes les sources → des éléments (encore non fusionnés). */
export function normaliser(s: Sources): ElementFil[] {
  const l: ElementFil[] = [];
  for (const x of s.actualites) {
    const cle = cleDe(x, s);
    const e = vide(cle, typeDeCle(cle, x.genre), x.titre, `actualites:${x.genre}`);
    e.texte = x.texte ?? null; e.image = x.image ?? null; e.pole = x.pole ?? null; e.rubrique = x.rubrique; e.slug = x.slug ?? null;
    e.lien = x.lien ?? null; e.lienLibelle = x.lienLibelle ?? null; e.lieu = x.lieu ?? null;
    e.une = !!x.une; e.ordreUne = x.une ? x.ordre ?? null : null; e.demo = !!x.demo;
    if (x.genre === 'evenement') { e.date = x.date || ms(x.src?.debut); e.publieLe = ms(x.src?.publie_le ?? x.src?.created_at); e.ref = { evenement: x.id, src: x.src }; }
    else if (x.genre === 'annonce') { e.publieLe = ms(x.src?.publie_le) || x.date; e.ref = { publication: x.id, src: x.src }; if (x.src?.deuil) e.ref.deuil = x.src.deuil; }
    else { e.publieLe = ms(x.src?.publie_le) || x.date; e.ref = { [x.genre]: x.id, src: x.src }; }
    l.push(e);
  }
  for (const d of s.deuils) {
    const famille = d.role && d.role !== 'membre';
    if (!famille && !d.diffuse_le) continue;
    const e = vide(`deuil:${d.id}`, 'deuil', d.titre || `Avis de décès : ${d.defunt_nom ?? ''}`, 'deuils_espace');
    e.texte = d.resume ?? null; e.publieLe = ms(d.diffuse_le); e.aMoi = !!famille || !!d.a_relire;
    e.ref = { deuil: d.id, role: d.role, a_relire: !!d.a_relire, defunt_nom: d.defunt_nom, defunt_village: d.defunt_village, avis_statut: d.avis_statut, diffuse: !!d.diffuse_le };
    l.push(e);
  }
  for (const b of s.bonnesNouvelles) {
    const e = vide(`bn:${b.id}`, 'bonne_nouvelle', b.titre || 'Une bonne nouvelle', 'bonnes_nouvelles');
    e.texte = b.texte ?? null; e.publieLe = ms(b.publie_le); e.date = b.evenement ? ms(b.evenement.debut) : null; e.lieu = b.evenement?.lieu ?? null;
    e.inscrit = !!b.inscrit; e.aMoi = false;
    e.ref = { annonce: b.id, publication: b.publication_id, evenement: b.evenement?.id, evt: b.evenement ?? null, felicite: !!b.felicite,
      peut_feliciter: !!b.peut_feliciter, de_ma_famille: !!b.de_ma_famille, felicitations: b.felicitations ?? 0 };
    l.push(e);
  }
  const semaines = new Map<string, R[]>();
  for (const a of s.arrivees) { const k = semaineIso(ms(a.arrive_le)); semaines.set(k, [...(semaines.get(k) ?? []), a]); }
  for (const [k, liste] of semaines) {
    const tri = [...liste].sort((a, b) => ms(b.arrive_le) - ms(a.arrive_le));
    const e = vide(`arr:${k}`, 'arrivees', titreArrivees(tri), 'arrivees_recentes');
    e.publieLe = ms(tri[0].arrive_le); e.ref = { arrivees: tri };
    l.push(e);
  }
  for (const r of s.pourMoi) {
    const e = vide(`res:${r.id}`, 'ressource', r.titre, 'pour_moi');
    e.texte = r.texte ?? null; e.lien = r.lien ?? null; e.pole = r.pole_id ?? null; e.publieLe = ms(r.le); e.pourMoi = true; e.nouveau = !r.vu;
    e.ref = { ressource: r.id, vu: !!r.vu, recu_le: r.le, organisme: r.organisme, envoi: r };
    l.push(e);
  }
  for (const so of s.sollicitations) {
    const e = vide(`evt:${so.evenement_id}`, 'activite', so.titre, 'mes_sollicitations');
    e.date = ms(so.debut); e.slug = so.slug ?? null; e.lieu = so.lieu ?? null; e.pourMoi = true; e.nouveau = !!so.nouvelle;
    e.ref = { evenement: so.evenement_id, sollicitation: so };
    l.push(e);
  }
  for (const d of s.evenementsDemo) {
    const e = vide(`evt:${d.id}`, 'activite', d.titre, 'evenements_demo');
    e.date = ms(d.debut); e.slug = d.slug ?? null; e.lieu = d.lieu ?? null; e.demo = true; e.publieLe = ms(d.created_at); e.texte = d.accroche ?? null;
    e.pole = d.pole_id ?? null; e.rubrique = ['cours', 'atelier'].includes(d.type) ? 'cours' : 'evenement'; e.ref = { evenement: d.id, src: d };
    l.push(e);
  }
  const ins = new Set(s.inscriptions);
  for (const e of l) {
    const evt = e.ref.evenement as string | undefined;
    if (evt && ins.has(evt)) e.inscrit = true;
  }
  return l;
}

export function titreArrivees(liste: R[]): string {
  const n = liste.length;
  return n > 1 ? `${n} nouveaux membres` : `${liste[0]?.prenom ?? 'Un membre'} a rejoint la maison`;
}

/** Le plus riche gagne : le dossier de deuil plutôt que la publication, l'annonce plutôt que l'événement… */
const RANG: Record<TypeFil, number> = { deuil: 0, bonne_nouvelle: 1, activite: 2, ressource: 3, offre: 4, annonce: 5, arrivees: 6 };
const RANG_SOURCE = (src: string) => (src === 'deuils_espace' || src === 'bonnes_nouvelles' ? 0 : src.startsWith('actualites') ? 1 : 2);

/** Fusion : les éléments de même clé n'en font qu'un (on garde le plus riche, on réunit les drapeaux et les références). */
export function fusionner(l: ElementFil[]): ElementFil[] {
  const parCle = new Map<string, ElementFil[]>();
  for (const e of l) parCle.set(e.cle, [...(parCle.get(e.cle) ?? []), e]);
  const out: ElementFil[] = [];
  for (const [cle, g] of parCle) {
    const tri = [...g].sort((a, b) => RANG[a.type] - RANG[b.type] || RANG_SOURCE(a.sources[0]) - RANG_SOURCE(b.sources[0]));
    const m = tri[0];
    const premier = <K extends keyof ElementFil>(k: K) => tri.map((x) => x[k]).find((v) => v != null && v !== '') as ElementFil[K];
    const ordres = tri.map((x) => x.ordreUne).filter((x): x is number => x != null);
    out.push({
      ...m, cle,
      titre: premier('titre'), texte: premier('texte') ?? null, image: premier('image') ?? null, lieu: premier('lieu') ?? null,
      pole: premier('pole') ?? null, rubrique: m.rubrique ?? premier('rubrique'), slug: premier('slug') ?? null, lien: premier('lien') ?? null,
      lienLibelle: premier('lienLibelle') ?? null,
      date: tri.map((x) => x.date).find((d) => !!d) ?? null,
      publieLe: Math.max(...tri.map((x) => x.publieLe || 0)),
      une: tri.some((x) => x.une), ordreUne: ordres.length ? Math.min(...ordres) : null,
      pourMoi: tri.some((x) => x.pourMoi), aMoi: tri.some((x) => x.aMoi), demo: tri.some((x) => x.demo),
      inscrit: tri.some((x) => x.inscrit), nouveau: tri.some((x) => x.nouveau),
      sources: tri.flatMap((x) => x.sources),
      ref: Object.assign({}, ...[...tri].reverse().map((x) => x.ref)),
    });
  }
  return out;
}

/** Le fil complet : normalisé et fusionné. */
export const construireFil = (s: Sources): ElementFil[] => fusionner(normaliser(s));

/* ------------------------------------------------------------------------------------------------ 5. Durées */
const deuilDiffuse = (x: ElementFil) => x.type === 'deuil' && (x.ref.diffuse !== false) && x.publieLe > 0;

/** L'élément a-t-il sa place dans Nouvelles aujourd'hui ? */
export function dansNouvelles(x: ElementFil, now: number): boolean {
  const age = now - x.publieLe;
  switch (x.type) {
    case 'deuil': return deuilDiffuse(x) && age <= DUREES.deuilNouvelles;
    case 'bonne_nouvelle': return age <= DUREES.bonneNouvelleNouvelles || (!!x.date && x.date >= now);
    case 'arrivees': return age <= DUREES.arriveesNouvelles;
    case 'activite': return x.date ? x.date >= now - DUREES.activitePassee : age <= DUREES.annonceNouvelles;
    case 'annonce': return x.une || age <= DUREES.annonceNouvelles;
    case 'ressource': return x.sources.some((s) => s.startsWith('actualites')) || (x.pourMoi && (x.nouveau || age <= DUREES.annonceNouvelles));
    case 'offre': return true;
  }
}

/* ------------------------------------------------------------------------------------------------ 6 et 8. À la une, tri de Nouvelles */
const triUne = (a: ElementFil, b: ElementFil) => (a.ordreUne ?? 1e9) - (b.ordreUne ?? 1e9) || b.publieLe - a.publieLe;

/** Nouvelles : « À la une » (3 au plus, ordre de la Communication), puis tout le reste par date de publication, du plus récent au plus ancien.
 *  Jamais de remplissage : sans contenu à la une, la liste commence par « Plus récent ». */
export function trierNouvelles(fil: ElementFil[], now: number): { une: ElementFil[]; reste: ElementFil[] } {
  const l = fil.filter((x) => dansNouvelles(x, now));
  const une = l.filter((x) => x.une).sort(triUne).slice(0, DUREES.uneMax);
  const cles = new Set(une.map((x) => x.cle));
  const reste = l.filter((x) => !cles.has(x.cle)).sort((a, b) => b.publieLe - a.publieLe || (a.date ?? 0) - (b.date ?? 0));
  return { une, reste };
}

export const FILTRES: [Filtre, string][] = [['tout', 'Tout'], ['pour_vous', 'Pour vous'], ['famille', 'Famille'], ['rendez_vous', 'Rendez-vous'], ['bons_plans', 'Bons plans']];
export function filtrer(l: ElementFil[], f: Filtre): ElementFil[] {
  switch (f) {
    case 'tout': return l;
    case 'pour_vous': return l.filter((x) => x.pourMoi);
    case 'famille': return l.filter((x) => x.type === 'deuil' || x.type === 'bonne_nouvelle' || x.type === 'arrivees' || (x.type === 'annonce' && x.rubrique === 'carnet'));
    case 'rendez_vous': return l.filter((x) => x.type === 'activite');
    case 'bons_plans': return l.filter((x) => x.type === 'ressource' || x.type === 'offre');
  }
}

/* ------------------------------------------------------------------------------------------------ 7. Étiquettes (2 au plus) */
const RUB: Record<string, string> = { information: 'Information', cours: 'Cours', appel: 'Appel aux dons', carnet: 'Famille', evenement: 'Rendez-vous' };
export function libelleType(x: ElementFil): string {
  switch (x.type) {
    case 'deuil': case 'bonne_nouvelle': case 'arrivees': return 'Famille';
    case 'activite': return x.rubrique === 'cours' ? 'Cours' : 'Rendez-vous';
    case 'ressource': return 'Bon plan';
    case 'offre': return 'Offre';
    default: return RUB[x.rubrique ?? ''] ?? 'Information';
  }
}
const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...o }).format(new Date(t));
const jourParis = (t: number) => fmt(t, { year: 'numeric', month: '2-digit', day: '2-digit' });
/** « hier », « aujourd'hui », « 26 décembre » ; pour une date d'événement : « dimanche 7 février ». */
export function quandMots(t: number, now: number, evenement = false): string {
  if (!t) return '';
  if (evenement) {
    if (jourParis(t) === jourParis(now)) return 'aujourd’hui';
    if (jourParis(t) === jourParis(now + J)) return 'demain';
    return fmt(t, { weekday: 'long', day: 'numeric', month: 'long' });
  }
  if (jourParis(t) === jourParis(now)) return 'aujourd’hui';
  if (jourParis(t) === jourParis(now - J)) return 'hier';
  if (now - t < 7 * J && now >= t) return 'cette semaine';
  return fmt(t, { day: 'numeric', month: 'long' });
}
/** 2 étiquettes au plus : le type (ou « Démo ») et la date. « Membres » et « À la une » n'existent plus (la place le dit). */
export function etiquettes(x: ElementFil, now: number): string[] {
  const premiere = x.demo ? 'Démo' : libelleType(x);
  const seconde = x.type === 'activite' && x.date ? quandMots(x.date, now, true) : quandMots(x.publieLe, now);
  return [premiere, seconde].filter(Boolean).slice(0, 2);
}

/* ------------------------------------------------------------------------------------------------ 4. La chose mise en avant */
export type Choix = Aujourdhui['uneChose'];
/** La première qui existe gagne : 1. un deuil de ma famille ou un avis à relire ; 2. une demande où c'est à moi ; 3. la carte ;
 *  (vérification du 28/12 : l'avis de moins de 72 h passe avant 2 et 3, décision du président) ; 5. le premier contenu à la une dans moins de 30 jours où je ne suis pas inscrit ;
 *  6. sinon, la première chose à faire (fiche, famille). */
export function choisirUneChose(fil: ElementFil[], actions: ActionPerso[], now: number): Choix {
  const act = [...actions].sort((a, b) => a.priorite - b.priorite);
  const deuilMoi = fil.find((x) => x.type === 'deuil' && x.aMoi);
  if (deuilMoi) return { genre: 'element', el: deuilMoi };
  // Décision du président (28/12) : un avis de décès s'affiche 72 h en grand pour tous les membres. Il passe donc avant la carte
  // (en décembre, « Renouveler ma carte » concerne presque tout le monde) et avant une demande : elles restent en tête d'« Aussi pour vous ».
  const deuil = fil.filter((x) => deuilDiffuse(x) && now - x.publieLe <= DUREES.deuilEnGrand).sort((a, b) => b.publieLe - a.publieLe)[0];
  if (deuil) return { genre: 'element', el: deuil };
  const p2 = act.find((a) => a.priorite <= 2); if (p2) return { genre: 'action', a: p2 };
  const p3 = act.find((a) => a.priorite === 3); if (p3) return { genre: 'action', a: p3 };
  const une = fil.filter((x) => x.une && x.type === 'activite' && x.date && x.date >= now && x.date - now <= DUREES.datesProches && !x.inscrit).sort(triUne)[0];
  if (une) return { genre: 'element', el: une };
  // Conseil produit (30/12) : « Créer mon mot de passe » n'est jamais « la chose du jour » (il reste dans « Aussi pour vous ») ;
  // à défaut d'une vraie chose à faire, on met en avant mon prochain rendez-vous (où je suis inscrit), sinon ce que la maison met à la une
  // (le forum…), sinon la prochaine activité ; puis les petites étapes (fiche, famille).
  if (act[0] && !SECONDAIRES_UNE.has(act[0].cle)) return { genre: 'action', a: act[0] };
  const reste = act.filter((a) => !SECONDAIRES_UNE.has(a.cle));
  if (reste[0] && reste[0].priorite <= 5) return { genre: 'action', a: reste[0] };
  const prochaine = fil.filter((x) => x.type === 'activite' && x.date && x.date >= now && x.date - now <= DUREES.datesProches)
    .sort((a, b) => Number(!a.inscrit) - Number(!b.inscrit) || Number(!a.une) - Number(!b.une) || (a.date ?? 0) - (b.date ?? 0))[0];
  if (prochaine) return { genre: 'element', el: prochaine };
  return reste[0] ? { genre: 'action', a: reste[0] } : null;
}
/** Actions qui ne prennent jamais la place de « la chose du jour » (elles restent dans « Aussi pour vous »). */
const SECONDAIRES_UNE = new Set(['mdp']);

/* ------------------------------------------------------------------------------------------------ 3. Répartition d'Aujourd'hui */
export const cleAction = (a: ActionPerso) => `act:${a.cle}`;

/** Les 5 blocs, dans l'ordre ; chacun prend ses contenus dans le fil en sautant ce qu'un bloc précédent a déjà pris. */
export function repartirAujourdhui(fil: ElementFil[], actions: ActionPerso[], now: number): Aujourdhui {
  const pris = new Set<string>();
  const prendre = <T extends ElementFil>(l: T[], n: number) => l.filter((x) => !pris.has(x.cle)).slice(0, n).map((x) => (pris.add(x.cle), x));

  const uneChose = choisirUneChose(fil, actions, now);
  if (uneChose) pris.add(uneChose.genre === 'element' ? uneChose.el.cle : cleAction(uneChose.a));

  // Aussi pour vous : ce qui m'est adressé (bon plan envoyé, activité pensée pour moi) et ce qui me reste à faire — 3 lignes
  const rangAction = (a: ActionPerso) => (a.priorite <= 3 ? 0 : a.priorite <= 5 ? 2 : 4);
  const candidats: { r: number; t: number; v: Aujourdhui['aussiPourVous'][number]; cle: string }[] = [];
  for (const x of fil) {
    if (!x.pourMoi) continue;
    const recu = x.ref.recu_le ? +new Date(x.ref.recu_le) : x.publieLe;
    const garde = x.type === 'ressource' ? x.nouveau || now - recu <= DUREES.pourVousVu : x.nouveau && (!x.date || x.date >= now);
    if (garde) candidats.push({ r: x.nouveau ? 1 : 3, t: -recu, v: { genre: 'element', el: x }, cle: x.cle });
  }
  for (const a of actions) candidats.push({ r: rangAction(a), t: a.priorite, v: { genre: 'action', a }, cle: cleAction(a) });
  const tries = candidats.sort((a, b) => a.r - b.r || a.t - b.t).filter((c) => !pris.has(c.cle));
  const trois = tries.slice(0, 3);
  // Décision du président (30/12) : la ligne « Être prévenu sur ce téléphone » (ou « Ajouter l'application ») reste dans « Aussi pour vous »
  // tant que ce n'est pas fait : elle prend la dernière des trois places si elle n'y est pas déjà.
  const tel = tries.find((c) => c.cle === 'act:notifications') ?? tries.find((c) => c.cle === 'act:installer');
  if (tel && !trois.includes(tel)) trois.splice(Math.min(trois.length, 2), trois.length >= 3 ? 1 : 0, tel);
  const aussiPourVous = trois.map((c) => (pris.add(c.cle), c.v));

  // Dans la famille : avis de décès de la semaine, bonnes nouvelles (jusqu'à la fête, 14 jours au plus), arrivées des 7 jours en une ligne
  const deuils = fil.filter((x) => deuilDiffuse(x) && now - x.publieLe <= DUREES.deuilFamille).sort((a, b) => b.publieLe - a.publieLe);
  const bns = fil.filter((x) => x.type === 'bonne_nouvelle' && now - x.publieLe <= DUREES.bonneNouvelleFamille && (!x.date || x.date >= now - DUREES.activitePassee))
    .sort((a, b) => b.publieLe - a.publieLe);
  const arr = fil.filter((x) => x.type === 'arrivees').flatMap((x) => (x.ref.arrivees as R[]) ?? [])
    .filter((a) => now - ms(a.arrive_le) <= DUREES.arriveesAujourdhui).sort((a, b) => ms(b.arrive_le) - ms(a.arrive_le));
  const famille: ElementFil[] = [...deuils, ...bns];
  if (arr.length) {
    const e = vide('arr:7j', 'arrivees', titreArrivees(arr), 'arrivees_recentes');
    e.publieLe = ms(arr[0].arrive_le); e.ref = { arrivees: arr };
    famille.push(e);
  }
  const dansLaFamille = prendre(famille, 3);
  // les arrivées montrées en une ligne couvrent leurs semaines : aucune autre ligne d'arrivées sur la page
  if (dansLaFamille.some((x) => x.cle === 'arr:7j')) fil.filter((x) => x.type === 'arrivees').forEach((x) => pris.add(x.cle));

  // Vos prochaines dates : activités (et démos) dans les 30 jours ou là où je suis inscrit ; une fête de famille qui n'est pas plus haut
  const dates = fil.filter((x) => (x.type === 'activite' || x.type === 'bonne_nouvelle') && x.date && x.date >= now - DUREES.activitePassee
    && (x.date - now <= DUREES.datesProches || x.inscrit)).sort((a, b) => (a.date ?? 0) - (b.date ?? 0));
  const prochainesDates = prendre(dates, 3);

  // Les nouvelles de la maison : 3, seulement celles qui ne sont pas déjà plus haut (la famille a son bloc)
  const { une, reste } = trierNouvelles(fil, now);
  const nouvelles = prendre([...une, ...reste].filter((x) => x.type !== 'deuil' && x.type !== 'bonne_nouvelle' && x.type !== 'arrivees'), 3);

  return { uneChose, aussiPourVous, dansLaFamille, prochainesDates, nouvelles };
}

/** Toutes les clés montrées sur Aujourd'hui (contrôle « une clé, une fois »). */
export function clesAujourdhui(a: Aujourdhui): string[] {
  const c = (v: { genre: 'element'; el: ElementFil } | { genre: 'action'; a: ActionPerso }) => (v.genre === 'element' ? v.el.cle : cleAction(v.a));
  return [...(a.uneChose ? [c(a.uneChose)] : []), ...a.aussiPourVous.map(c), ...a.dansLaFamille.map((x) => x.cle),
    ...a.prochainesDates.map((x) => x.cle), ...a.nouvelles.map((x) => x.cle)];
}
