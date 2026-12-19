// Guides d'accompagnement : types, lecture tolérante des données (jsonb) et outils partagés
// entre l'espace membre (questions posées à la famille) et le back-office (fiche d'aide, éditeur).
// Sans guide pour un motif, rien ne change : les fonctions renvoient des listes vides.

export type TypeQuestion = 'choix' | 'multi' | 'oui_non' | 'texte' | 'nombre';
export type Question = { id: string; label: string; type: TypeQuestion; options: string[]; aide?: string };
export type Guide = { cle: string; service_id: string; motif: string; intro: string; questions: Question[]; ordre: number; actif: boolean };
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
export const COLONNES_GUIDE = 'cle,service_id,motif,intro,questions,ordre,actif';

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
    return [{ id, label, type: t, options, aide: txt(q.aide).trim() || undefined }];
  });
}

export function lireGuide(r: any): Guide {
  return {
    cle: txt(r?.cle), service_id: txt(r?.service_id), motif: txt(r?.motif), intro: txt(r?.intro),
    questions: lireQuestions(r?.questions), ordre: Number(r?.ordre ?? 0) || 0, actif: r?.actif !== false,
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

/** Réponses enregistrées avec la demande : clé = id de la question, valeur = réponse lisible. Les questions sans réponse sont omises. */
export function reponsesLisibles(guide: Guide | undefined, v: Valeurs): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of guide?.questions ?? []) {
    const x = v[q.id];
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
      if (k.mots.some((m) => rq.includes(m))) return 1;
      return 0;
    });
    const max = Math.max(0, ...notes);
    if (!max) return;
    res.set(i, c.filter((_, j) => notes[j] === max).map((k) => `${k.label.replace(/\s*\?$/, '')} : ${k.valeur}`).join(' · '));
  });
  return res;
}
