'use client';
/**
 * Données du fil d'actualité (accueil public, espace membre, page /actualites).
 * Source : rpc('actualites') (lot L6) : annonces et activités publiées, ressources et offres MISES EN AVANT par un pôle
 * (contrat du lot L2 : colonnes mise_en_avant*), ordre arbitré par la Communication, jamais un titre « Essai ».
 * Repli si la fonction n'est pas encore en base : lecture directe des annonces et des activités (comme avant L6).
 */
import { createClient } from '@/lib/supabase/client';
import { aVenir, dateLongue, datesDe, prochaineDate, type R } from '@/components/activites/commun';
import { rubriqueActivite } from '@/lib/rubriques';

export type Genre = 'evenement' | 'annonce' | 'ressource' | 'offre';
/** Rubriques du fil : celles des annonces (lib/rubriques) + « ressource » (bons plans) et « offre ». */
export type RubriqueFil = 'evenement' | 'cours' | 'information' | 'carnet' | 'appel' | 'ressource' | 'offre';
export type Actu = {
  cle: string; genre: Genre; id: string; titre: string; texte?: string | null; quand?: string; lieu?: string | null;
  image?: string | null; pole?: string | null; rubrique: RubriqueFil; slug?: string | null; lien?: string | null; lienLibelle?: string | null;
  une: boolean; ordre: number | null; uneJusquau?: string | null; membres: boolean; date: number; src: R;
  /** Démonstration de la période d'essai (titre « Essai · », marqué par la base) : membres connectés seulement, étiquette « Démo ». */
  demo?: boolean;
};

export const RUBRIQUES_FIL: [RubriqueFil, string][] = [
  ['evenement', 'Événements'], ['cours', 'Cours'], ['information', 'Informations'], ['ressource', 'Bons plans'],
  ['offre', 'Offres'], ['carnet', 'Carnet'], ['appel', 'Appels aux dons'],
];
export const nomRubriqueFil = (r?: string | null) => RUBRIQUES_FIL.find(([k]) => k === r)?.[1] ?? 'Informations';

/** « Essai · … », « essai : … » : contenu de démonstration. Jamais sur le site public ; dans l'espace membre seulement si la
 *  base le renvoie marqué `demo` (réglage demo_visible_membres, v9_demo_membres.sql), avec l'étiquette « Démo ». */
export const titreEssai = (t?: string | null) => /^\s*essai([^\p{L}]|$)/iu.test(t ?? '');
/** Titre sans le préfixe « Essai · » (l'étiquette « Démo » le remplace). */
export const sansEssai = (t?: string | null) => String(t ?? '').replace(/^\s*essai\s*[·:\-–—]?\s*/iu, '');

const COLS_EV = 'id,slug,titre,accroche,lieu,debut,fin,seances,type,pole_id,photo_url,statut,public,affiche,affiche_statut,age_min,age_max,tarif,prix_carte';
const COLS_PUB = 'id,titre,resume,publie_le,action,action_libelle,action_url,pole_id,evenement_id,public';

const quandAnnonce = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }) : undefined);

function depuisLigne(x: R, publicSeul = false): Actu | null {
  const demo = titreEssai(x.titre);
  if (demo && (publicSeul || x.src?.demo !== true)) return null;
  const base = { demo, cle: x.cle as string, id: x.id as string, titre: demo ? sansEssai(x.titre) : x.titre as string, texte: x.texte, lieu: x.lieu, image: x.image, pole: x.pole_id,
    slug: x.slug, lien: x.lien, lienLibelle: x.lien_libelle, une: !!x.une, ordre: x.ordre ?? null, uneJusquau: x.une_jusquau, membres: !!x.membres };
  if (x.genre === 'evenement') {
    const e = (x.src ?? {}) as R;
    if (!aVenir(e) || e.slug === 'forum-2027-cache') return null;
    const d = datesDe(e);
    return { ...base, genre: 'evenement', rubrique: rubriqueActivite(e.type), src: e, date: +new Date(prochaineDate(e)),
      quand: d.length > 1 ? `${d.length} séances, dès le ${dateLongue(d[0])}` : dateLongue(prochaineDate(e)) };
  }
  if (x.genre === 'annonce') {
    return { ...base, genre: 'annonce', rubrique: (x.rubrique ?? 'information') as RubriqueFil, src: { ...(x.src ?? {}), image_url: x.image },
      date: +new Date(x.quand ?? 0), quand: quandAnnonce(x.quand) };
  }
  if (x.genre === 'ressource' || x.genre === 'offre') {
    const s = (x.src ?? {}) as R;
    const limite = s.date_limite ? `Jusqu’au ${new Date(s.date_limite).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : undefined;
    return { ...base, genre: x.genre, rubrique: x.genre, src: s, date: +new Date(x.quand ?? 0),
      quand: x.genre === 'ressource' ? (limite ?? (s.organisme || undefined)) : [s.structure, s.type === 'stage' ? 'Stage' : s.type].filter(Boolean).join(' · ') || undefined };
  }
  return null;
}

/** Repli avant L6 : lecture directe (droits de l'API inchangés). */
async function lireAncien(sb: ReturnType<typeof createClient>, publicSeul: boolean): Promise<Actu[]> {
  const lireEv = (extra: string) => {
    let q = sb.from('evenements').select(COLS_EV + extra).eq('statut', 'publie').gte('debut', new Date(Date.now() - 200 * 864e5).toISOString()).order('debut').limit(40);
    if (publicSeul) q = q.eq('public', true);
    return q;
  };
  const lirePub = (extra: string) => {
    let q = sb.from('publications').select(COLS_PUB + extra).eq('publie', true).order('publie_le', { ascending: false }).limit(30);
    if (publicSeul) q = q.eq('public', true);
    return q;
  };
  let [ev, pub] = await Promise.all([lireEv(',a_la_une'), lirePub(',image_url,a_la_une,slug,rubrique')]);
  if (pub.error) pub = await lirePub(',image_url,a_la_une');
  if (ev.error) ev = await lireEv('');
  if (pub.error) pub = await lirePub('');
  const lignes: R[] = [
    ...((ev.data ?? []) as R[]).map((e) => ({ cle: `e${e.id}`, genre: 'evenement', id: e.id, titre: e.titre, texte: e.accroche, lieu: e.lieu, image: e.photo_url,
      pole_id: e.pole_id, slug: e.slug, une: !!e.a_la_une, membres: !e.public, src: e })),
    ...((pub.data ?? []) as R[]).map((a) => ({ cle: `a${a.id}`, genre: 'annonce', id: a.id, titre: a.titre, texte: a.resume, quand: a.publie_le, image: a.image_url,
      pole_id: a.pole_id, rubrique: a.rubrique, slug: a.slug, lien: a.action_url && /^(https:\/\/|\/[^/])/i.test(a.action_url) ? a.action_url : null,
      lien_libelle: a.action_libelle, une: !!a.a_la_une, membres: a.public === false, src: a })),
  ];
  return lignes.map((x) => depuisLigne(x, true)).filter((x): x is Actu => !!x);
}

/** Tout le fil visible par la personne (visiteur ou membre). */
export async function lireActualites(publicSeul: boolean): Promise<Actu[]> {
  const sb = createClient();
  let liste: Actu[];
  const { data, error } = publicSeul && (await sb.auth.getSession()).data.session
    ? { data: null, error: { message: 'public seul' } } // site vu connecté mais en mode « public » : on ne mélange pas
    : await sb.rpc('actualites', { p_limite: 60 });
  if (error || !Array.isArray(data)) liste = await lireAncien(sb, publicSeul);
  else liste = (data as R[]).map((x) => depuisLigne(x, publicSeul)).filter((x): x is Actu => !!x);
  // Une annonce liée à une activité déjà présente fait doublon
  const evs = new Set(liste.filter((x) => x.genre === 'evenement').map((x) => x.id));
  // accueil_fil.sql : la base donne la clé de groupe (src.groupe) et ne renvoie plus la version site d'un avis à un membre ;
  // la comparaison des titres ne reste que pour une base d'avant (sans clé de groupe).
  const avecGroupe = liste.some((x) => typeof x.src?.groupe === 'string');
  const avisMembres = new Set(liste.filter((x) => x.genre === 'annonce' && x.rubrique === 'carnet' && x.membres).map((x) => x.titre));
  return liste.filter((x) => !(x.genre === 'annonce' && x.src.evenement_id && evs.has(x.src.evenement_id))
    && (avecGroupe || !(x.genre === 'annonce' && x.rubrique === 'carnet' && !x.membres && avisMembres.has(x.titre))));
}

/** « À la une » d'abord (ordre de la Communication, puis le plus récent), puis le reste : activités proches, nouvelles récentes. */
export function trierUne(l: Actu[]): Actu[] {
  const une = l.filter((x) => x.une).sort((a, b) => (a.ordre ?? 1e9) - (b.ordre ?? 1e9) || (a.genre === 'evenement' && b.genre === 'evenement' ? a.date - b.date : b.date - a.date));
  return une;
}
/** Le fil complet : à la une, puis le reste mêlé, le plus utile d'abord (activités à venir par date, nouvelles par fraîcheur). */
export function trierFil(l: Actu[]): Actu[] {
  const une = trierUne(l);
  const reste = l.filter((x) => !x.une);
  const evs = reste.filter((x) => x.genre === 'evenement').sort((a, b) => a.date - b.date);
  const autres = reste.filter((x) => x.genre !== 'evenement').sort((a, b) => b.date - a.date);
  // alterner : une activité, une nouvelle… pour qu'aucune sorte n'écrase l'autre
  const mele: Actu[] = [];
  for (let i = 0; i < Math.max(evs.length, autres.length); i++) { if (evs[i]) mele.push(evs[i]); if (autres[i]) mele.push(autres[i]); }
  return [...une, ...mele];
}

/** Adresse d'un contenu du fil (null : l'appelant décide, ex. ouvrir l'activité dans l'espace). */
export function lienActu(x: Actu): { href: string; externe?: boolean; libelle: string } | null {
  if (x.genre === 'evenement') return { href: x.slug === 'forum-2027' ? '/#forum' : `/activites/${encodeURIComponent(x.slug ?? '')}`, libelle: 'Voir et s’inscrire' };
  if (x.genre === 'annonce') {
    if (x.demo) return null; // démonstration : pas de page à ouvrir (brouillon possible)
    if (x.slug) return { href: `/actualites/${x.slug}`, libelle: x.rubrique === 'appel' ? 'Voir et participer' : 'Lire la suite' };
    if (x.lien) return { href: x.lien, externe: /^https:/i.test(x.lien), libelle: x.lienLibelle || 'En savoir plus' };
    return null;
  }
  if (x.genre === 'ressource') {
    if (!x.lien) return null;
    // Lien interne (ex. carte de l'avocate → /espace#demandes/juridique, lot L2b) : même onglet, libellé « Voir »
    const externe = /^https:/i.test(x.lien);
    return { href: x.lien, externe, libelle: externe ? 'Voir le site' : 'Voir' };
  }
  return null; // offre : dans l'espace (Demandes > Coin emploi)
}

/** Activités de démonstration (période d'essai) pour l'agenda et les fiches de l'espace membre : evenements_demo()
 *  (v9_demo_membres.sql : membres connectés, réglage demo_visible_membres). Vide si la base n'a pas la fonction.
 *  L'inscription y est un essai (v9_demo_inscriptions_essai.sql) : les écrans testent `demo` avant `inscriptions_ouvertes`. */
export async function lireEvenementsDemo(sb: ReturnType<typeof createClient>): Promise<R[]> {
  const { data, error } = await sb.rpc('evenements_demo');
  if (error || !Array.isArray(data)) return [];
  return (data as R[]).filter((e) => titreEssai(e.titre)).map((e) => ({ ...e, demo: true, titre: sansEssai(e.titre), inscriptions_ouvertes: false }));
}
