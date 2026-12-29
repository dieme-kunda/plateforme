// Guides d'accompagnement : types, lecture tolérante des données (jsonb) et outils partagés
// entre l'espace membre (questions posées à la famille) et le back-office (fiche d'aide, éditeur).
// Sans guide pour un motif, rien ne change : les fonctions renvoient des listes vides.

export type TypeQuestion = 'choix' | 'multi' | 'oui_non' | 'texte' | 'nombre';
/** `prerempli` : clé d'une valeur déjà connue (profil, fiche du proche, foyer) ; `si` : question posée seulement si la réponse à `si.id` contient un des textes. */
/** `source` (questions texte) : liste de suggestions pendant la saisie (ville, village, metier, bailleur, classe, date_future…), voir saisie/Recherche.tsx. */
export type Question = { id: string; label: string; type: TypeQuestion; options: string[]; aide?: string; prerempli?: string; source?: string; si?: { id: string; contient: string[] } };
/** Choix de l'éditeur de guides pour l'attribut `source` (saisie_listes_v2.sql §5). */
export const SOURCES_QUESTION: [string, string][] = [
  ['', 'Aucune (texte libre)'], ['ville', 'Villes (France, Sénégal…)'], ['adresse', 'Adresses de France (comme un GPS)'], ['village', 'Villages'], ['pays_ou_village', 'Villages, pays (Sénégal…)'],
  ['metier', 'Métiers et domaines'], ['ecole', 'Écoles, collèges, lycées, supérieur'], ['formation', 'Études, filières, diplômes'], ['classe', 'Classes et niveaux'], ['bailleur', 'Bailleurs sociaux'],
  ['structure', 'Entreprises et organismes'], ['hopital', 'Hôpitaux'], ['membre_famille', 'Mes proches déjà membres'],
  ['variante_joola', 'Parlers joola'], ['date_future', 'Date à venir'], ['date_passee', 'Date passée'],
];
/** Mode des pièces jointes côté famille (guides.pieces, BACKOFFICE_CONTRAT §6.3). */
export type ModePieces = 'aucune' | 'sur_demande' | 'proposee' | 'au_depot';
/** `pieces`, `pieces_types`, `accord` : colonnes ajoutées par backoffice_fiches.sql. Absentes avant la migration (undefined) : repli `piecesDuMotif`. */
export type Guide = { cle: string; service_id: string; motif: string; intro: string; questions: Question[]; ordre: number; actif: boolean;
  pieces?: ModePieces; pieces_types?: string[]; accord?: string | null; urgence?: boolean };
export type Orientation = { nom: string; quand: string; url: string; tel: string };
export type ReponseType = { titre: string; texte: string };
export type Source = { titre: string; url: string; consulte_le: string };
export type FicheEquipe = {
  cle: string; a_savoir: string; questions_a_poser: string[]; documents: string[]; orientations: Orientation[];
  reponses_types: ReponseType[]; vigilance: string; sources: Source[]; mis_a_jour_le: string | null; mis_a_jour_par?: string | null; verifie_par: string;
};
/** Réponses en cours de saisie : texte, ou liste pour les choix (multi). */
export type Valeurs = Record<string, string | string[]>;

export const TYPES_QUESTION: [TypeQuestion, string][] = [
  ['choix', 'Un seul choix'], ['multi', 'Plusieurs choix'], ['oui_non', 'Oui / Non'], ['texte', 'Texte court'], ['nombre', 'Nombre'],
];
export const JE_NE_SAIS_PAS = 'Je ne sais pas';
// « * » : prend aussi pieces, pieces_types et accord dès que la base les a (backoffice_fiches.sql), sans casser avant.
export const COLONNES_GUIDE = '*';

const txt = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** Identifiant lisible : « Quel bailleur ? » → quel_bailleur */
export const slug = (s: string, sep = '_') => sansAccent(s).replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '').slice(0, 40) || 'q';
export const memeMotif = (a?: string | null, b?: string | null) => !!a && !!b && sansAccent(a) === sansAccent(b);

export function lireQuestions(v: unknown): Question[] {
  const vus = new Set<string>();
  return liste(v).flatMap((q: any, i) => {
    if (!q || typeof q !== 'object') return [];
    const label = txt(q.label).trim();
    if (!label) return [];
    let id = txt(q.id).trim() || slug(label);
    while (vus.has(id)) id = `${id}_${i}`;
    vus.add(id);
    const type: TypeQuestion = (['choix', 'multi', 'oui_non', 'texte', 'nombre'] as const).includes(q.type) ? q.type : 'texte';
    const options = liste(q.options).map((o) => txt(o).trim()).filter(Boolean);
    // Un « choix » sans options devient un champ texte plutôt qu'une question vide
    const t: TypeQuestion = (type === 'choix' || type === 'multi') && !options.length ? 'texte' : type;
    const prerempli = txt(q.prerempli).trim() || undefined;
    const source = t === 'texte' ? txt(q.source).trim() || undefined : undefined;
    const si = q.si && typeof q.si === 'object' && txt(q.si.id).trim()
      ? { id: txt(q.si.id).trim(), contient: (Array.isArray(q.si.contient) ? q.si.contient : [q.si.contient]).map((x: unknown) => txt(x).trim()).filter(Boolean) }
      : undefined;
    return [{ id, label, type: t, options, aide: txt(q.aide).trim() || undefined, ...(prerempli ? { prerempli } : {}), ...(source ? { source } : {}), ...(si && si.contient.length ? { si } : {}) }];
  });
}

/** Condition « si » : vraie quand la réponse à la question citée contient l'un des textes (sans tenir compte des majuscules). */
export function questionVisible(q: Question, v: Valeurs): boolean {
  if (!q.si) return true;
  const x = v[q.si.id];
  const rep = sansAccent(Array.isArray(x) ? x.join(' | ') : x ?? '');
  return !!rep && q.si.contient.some((c) => rep.includes(sansAccent(c)));
}

const MODES_PIECES: ModePieces[] = ['aucune', 'sur_demande', 'proposee', 'au_depot'];
const TYPES_LIBRES = ['cv', 'lettre', 'justificatif', 'photo', 'courrier', 'autre'];
/**
 * Pièces jointes d'un motif : la valeur de la base (guides.pieces) quand elle existe, sinon le même tableau que la migration
 * (BACKOFFICE_CONTRAT §6.3). Jamais `identite` ni `etat_civil` en libre-service.
 */
export function piecesDuMotif(guide: Guide | undefined, service?: string | null, motif?: string | null): { mode: ModePieces; types: string[] } {
  if (guide?.pieces && MODES_PIECES.includes(guide.pieces)) {
    return { mode: guide.pieces, types: (guide.pieces_types ?? []).filter((t) => TYPES_LIBRES.includes(t)) };
  }
  const m = sansAccent(motif ?? '');
  switch (service) {
    case 'sante': return { mode: /presence|visite/.test(m) ? 'aucune' : 'sur_demande', types: [] };
    case 'demarches': return /courrier a comprendre/.test(m) ? { mode: 'au_depot', types: ['courrier'] } : { mode: 'proposee', types: ['courrier', 'justificatif', 'autre'] };
    case 'emploi':
      if (/entretien/.test(m)) return { mode: 'au_depot', types: ['cv', 'autre'] };
      if (/stage|emploi|cv/.test(m)) return { mode: 'au_depot', types: ['cv', 'lettre'] };
      return { mode: 'proposee', types: ['cv', 'lettre', 'autre'] };
    case 'projet': return { mode: 'proposee', types: ['autre', 'justificatif'] };
    case 'village': return /projet/.test(m) ? { mode: 'proposee', types: ['autre', 'justificatif'] } : { mode: 'sur_demande', types: [] };
    case 'jeunesse': return m === 'orientation' ? { mode: 'proposee', types: ['justificatif', 'autre'] } : { mode: 'sur_demande', types: [] };
    case 'famille': return /mariage/.test(m) ? { mode: 'proposee', types: ['autre', 'photo'] } : { mode: 'sur_demande', types: [] };
    case 'culture':
      if (/histoire/.test(m)) return { mode: 'proposee', types: ['autre', 'photo'] };
      return { mode: /joola/.test(m) ? 'aucune' : 'sur_demande', types: [] };
    case 'adhesion': return { mode: /une question/.test(m) ? 'aucune' : 'sur_demande', types: [] };
    default: return { mode: 'sur_demande', types: [] };
  }
}

/** Texte de l'accord santé quand la base n'a pas encore guides.accord (même texte que backoffice_fiches.sql §4). */
export const ACCORD_SANTE = 'J’accepte que les personnes du pôle Solidarité qui suivent ma demande lisent mes réponses. Je ne donne aucun détail médical (maladie, traitement, diagnostic).';

/**
 * Questions retirées en base par backoffice_fiches.sql (§6.2), masquées ici aussi tant que la migration n'est pas passée :
 * « Pour qui ? » (le formulaire le demande déjà), l'urgence (idem), le mode de réponse (étape « Comment vous joindre »),
 * la photo du courrier (bouton de dépôt), « Avez-vous rempli votre arbre ? » (connu), lieu et contrat du deuil (à l'appel).
 */
export function questionEnDouble(g: Guide, q: Question): boolean {
  if (q.prerempli) return false;
  const l = sansAccent(q.label);
  if (/^(pour qui|qui)\s*\??$|qui fait la demande/.test(l)) return true;
  // L'urgence est posée par le formulaire (seulement pour les motifs qui peuvent l'être : demandeUrgence).
  // Une question d'id « urgence » qui demande autre chose (Logement : « courrier d'un commissaire de justice ? ») est gardée.
  if (/^est.ce urgent|^(urgence|urgent)\s*\??$/.test(l) || (/^(urgence|urgent)$/.test(q.id) && /urgen/.test(l))) return true;
  if (g.service_id === 'adhesion' && q.id === 'reponse') return true;
  if (/courrier/.test(sansAccent(g.motif)) && q.id === 'photo') return true;
  if (q.id === 'arbre' || /rempli votre (arbre|fromager)/.test(l)) return true;
  if (g.service_id === 'sante' && /deuil/.test(sansAccent(g.motif)) && (q.id === 'lieu' || q.id === 'contrat')) return true;
  return false;
}

/**
 * « Est-ce urgent ? » (décision du président, 27/12) : seulement pour la santé et le handicap, le deuil, le logement ou
 * l'hébergement, la présence ou l'hôpital, et toute situation de mise en danger ou d'expulsion. Retirée pour les autres motifs.
 * Sans motif (« Autre chose », texte libre) : posée, la situation peut être une mise en danger.
 * Source : guides.urgence (backoffice_fiches.sql, section 12) ; sans la colonne (base pas encore à jour) : la même règle ici.
 */
export function demandeUrgence(g: Guide | undefined, service: string, motif: string): boolean {
  if (service === 'sante') return true;
  if (g && typeof g.urgence === 'boolean') return g.urgence;
  const m = sansAccent(motif ?? '');
  if (!m || /autre chose/.test(m)) return true;
  return /logement|heberg|expuls|danger|deuil|hospital|presence/.test(m);
}

/** Emploi : le bloc « recherche » pose déjà le type, le métier, les dates, le CV et la lettre ; le guide ne les redemande pas. */
const IDS_RECHERCHE = ['niveau', 'duree', 'domaine', 'cv', 'lettre', 'age', 'recherche', 'aide', 'situation'];
export const questionDuBlocRecherche = (q: Question) => IDS_RECHERCHE.includes(q.id) || /domaine|m[ée]tier|\bcv\b|lettre|dur[ée]e du stage|tranche d.[âa]ge/i.test(q.label);

export function lireGuide(r: any): Guide {
  return {
    cle: txt(r?.cle), service_id: txt(r?.service_id), motif: txt(r?.motif), intro: txt(r?.intro),
    questions: lireQuestions(r?.questions), ordre: Number(r?.ordre ?? 0) || 0, actif: r?.actif !== false,
    ...(r && 'pieces' in r ? { pieces: txt(r.pieces) as ModePieces, pieces_types: liste(r.pieces_types).map(txt) } : {}),
    ...(r && 'accord' in r ? { accord: r.accord ? txt(r.accord) : null } : {}),
    ...(r && 'urgence' in r ? { urgence: r.urgence === true } : {}),
  };
}

export function lireFiche(r: any, cle = ''): FicheEquipe {
  return {
    cle: txt(r?.cle) || cle,
    a_savoir: txt(r?.a_savoir),
    questions_a_poser: liste(r?.questions_a_poser).map((x: any) => (typeof x === 'string' ? x : txt(x?.texte ?? x?.question ?? x?.label))).map((x) => x.trim()).filter(Boolean),
    documents: liste(r?.documents).map((x: any) => (typeof x === 'string' ? x : txt(x?.nom ?? x?.titre ?? x?.label))).map((x) => x.trim()).filter(Boolean),
    orientations: liste(r?.orientations).map((o: any) => ({ nom: txt(o?.nom), quand: txt(o?.quand), url: txt(o?.url), tel: txt(o?.tel) })).filter((o) => o.nom || o.url || o.tel),
    reponses_types: liste(r?.reponses_types).map((o: any) => ({ titre: txt(o?.titre), texte: txt(o?.texte) })).filter((o) => o.texte),
    vigilance: txt(r?.vigilance),
    sources: liste(r?.sources).map((o: any) => ({ titre: txt(o?.titre), url: txt(o?.url), consulte_le: txt(o?.consulte_le) })).filter((o) => o.titre || o.url),
    mis_a_jour_le: r?.mis_a_jour_le ? txt(r.mis_a_jour_le) : null,
    mis_a_jour_par: r?.mis_a_jour_par ?? null,
    verifie_par: txt(r?.verifie_par),
  };
}

export const ficheVide = (cle: string): FicheEquipe => lireFiche({}, cle);
export const ficheEstVide = (f: FicheEquipe) => !f.a_savoir.trim() && !f.questions_a_poser.length && !f.documents.length && !f.orientations.length
  && !f.reponses_types.length && !f.vigilance.trim() && !f.sources.length;

/** Le guide actif d'un service pour un motif (motif choisi, sinon l'objet tapé s'il correspond exactement). */
export function guidePour(guides: Guide[], service?: string | null, motif?: string | null): Guide | undefined {
  if (!service || !motif) return undefined;
  return guides.find((g) => g.actif && g.service_id === service && memeMotif(g.motif, motif));
}

/** Motifs proposés pour un service : ceux des guides d'abord, puis la liste habituelle, « Autre chose » à la fin. */
export function motifsDuService(guides: Guide[], service: string, habituels: string[]): string[] {
  const deGuides = guides.filter((g) => g.actif && g.service_id === service).sort((a, b) => a.ordre - b.ordre).map((g) => g.motif);
  const autres = habituels.filter((m) => m !== 'Autre chose' && !deGuides.some((g) => memeMotif(g, m)));
  return [...deGuides, ...autres, 'Autre chose'];
}

/**
 * Réponses enregistrées avec la demande : clé = id de la question, valeur = réponse lisible. Les questions sans réponse sont omises.
 * demandes_defauts (29/12) : une question « Plusieurs choix » (multi) est enregistrée en LISTE (["Informer la famille", "Organisation, salle"]) :
 * la base ne relit que des listes pour créer les besoins suivis (generer_besoins, _bo_dit). Jointe en texte, « Organisation, salle »
 * se perdait. Un seul choix, oui/non, texte, nombre : un texte, comme avant.
 */
export function reponsesLisibles(guide: Guide | undefined, v: Valeurs): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const q of guide?.questions ?? []) {
    const x = v[q.id];
    if (q.type === 'multi') {
      const l = (Array.isArray(x) ? x : x ? [x] : []).map((y) => String(y).trim().slice(0, 200)).filter(Boolean).slice(0, 20);
      if (l.length) out[q.id] = l;
      continue;
    }
    const s = Array.isArray(x) ? x.join(', ') : (x ?? '').trim();
    if (s) out[q.id] = s.slice(0, 500);
  }
  return out;
}

/** Paires (question, réponse) à afficher. Une question retirée du guide garde sa réponse, avec un libellé tiré de son id. */
export function pairesReponses(reponses: unknown, guide?: Guide): [string, string][] {
  if (!reponses || typeof reponses !== 'object' || Array.isArray(reponses)) return [];
  const r = reponses as Record<string, unknown>;
  const libelle = (id: string) => guide?.questions.find((q) => q.id === id)?.label ?? (id.charAt(0).toUpperCase() + id.slice(1)).replace(/_/g, ' ');
  const ordre = guide ? guide.questions.map((q) => q.id) : [];
  const ids = Object.keys(r).sort((a, b) => (ordre.indexOf(a) + 1 || 999) - (ordre.indexOf(b) + 1 || 999));
  return ids.map((id) => [libelle(id), Array.isArray(r[id]) ? (r[id] as unknown[]).map(txt).join(', ') : txt(r[id])] as [string, string]).filter(([, v]) => v.trim());
}

/** « 2026-12-16 » → « 16 décembre 2026 » (date seule, sans décalage horaire). */
export function dateLongue(d?: string | null) {
  if (!d) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (!m) return d;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/* ---------- Questions déjà répondues ---------- */
const VIDES = new Set(['quel', 'quelle', 'quels', 'quelles', 'avez', 'vous', 'elle', 'elles', 'il', 'ils', 'est', 'sont', 'une', 'des', 'les', 'pour', 'dans',
  'avec', 'votre', 'vos', 'leur', 'deja', 'cela', 'quoi', 'comment', 'combien', 'quand', 'faut', 'etre', 'fait', 'faire', 'personne', 'encore', 'cette', 'quoi', 'ont', 'aussi']);
/** Racines des mots utiles d'une phrase (« Avez-vous déjà un papier sénégalais ? » → papie, seneg). */
export function racines(s: string): string[] {
  return [...new Set(sansAccent(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !VIDES.has(w)).map((w) => w.slice(0, 5)))];
}
export type Connu = { label: string; valeur: string; mots?: string[] };
/**
 * Pour chaque question à poser à l'appel, la réponse déjà donnée par la famille (formulaire de la demande ou fiche),
 * quand la question porte clairement sur la même chose. Retourne index → réponse.
 */
export function dejaRepondues(questions: string[], connus: Connu[]): Map<number, string> {
  const res = new Map<number, string>();
  const plat = (x: string) => sansAccent(x).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const c = connus.filter((k) => k.valeur.trim()).map((k) => ({ ...k, propres: racines(k.label), mots: (k.mots ?? []).map((m) => sansAccent(m).slice(0, 5)), plat: plat(k.label) }));
  questions.forEach((q, i) => {
    const rq = racines(q), pq = ` ${plat(q)} `;
    // Score : mots utiles en commun. Il en faut au moins 2 (ou le seul mot utile de la question du formulaire),
    // ou bien la question du formulaire mot pour mot (« Pour qui »), ou un synonyme connu (ville ↔ habite).
    const notes = c.map((k) => {
      const communs = k.propres.filter((x) => rq.includes(x)).length;
      if (k.propres.length && communs >= Math.min(2, k.propres.length)) return communs;
      if (k.plat.length >= 6 && pq.includes(` ${k.plat} `)) return 1;
      if (k.mots.some((m) => rq.includes(m) || pq.includes(` ${m} `))) return 1;
      return 0;
    });
    const max = Math.max(0, ...notes);
    if (!max) return;
    res.set(i, c.filter((_, j) => notes[j] === max).map((k) => `${k.label.replace(/\s*\?$/, '')} : ${k.valeur}`).join(' · '));
  });
  return res;
}
