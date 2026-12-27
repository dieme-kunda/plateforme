// Stages, emploi et orientation : vocabulaire commun à l'espace des familles et au back-office.
import { createClient } from '@/lib/supabase/client';

type R = Record<string, any>;

export const TYPES_RECHERCHE: [string, string, string][] = [
  ['stage_observation', 'Stage de 4e, 3e ou 2nde', 'Stage d’observation au collège ou au lycée'],
  ['stage', 'Stage d’études', 'Lycée pro, BTS, BUT, licence, master…'],
  ['alternance', 'Alternance', 'Apprentissage ou contrat pro'],
  ['job', 'Job d’été ou étudiant', 'Quelques semaines, quelques heures par semaine'],
  ['emploi', 'Emploi', 'CDI, CDD, intérim'],
];
export const libType = (t?: string | null) => TYPES_RECHERCHE.find(([k]) => k === t)?.[1] ?? '';

/** Le type le plus probable d'après l'âge (on peut toujours en choisir un autre). */
export function typeSelonAge(age?: number | null): string {
  if (age == null) return 'emploi';
  if (age < 16) return 'stage_observation';
  if (age < 18) return 'job';
  if (age < 26) return 'alternance';
  return 'emploi';
}

/** Motifs qui ouvrent le bloc « recherche » (stage, emploi, alternance) : seulement le service Emploi & stage.
 *  L'orientation (Jeunesse) n'est pas une recherche de stage : elle garde son guide et son suivi simple. */
export const estRechercheEmploi = (service?: string, motif?: string) =>
  service === 'emploi' && /stage|emploi|alternance|job/i.test(motif ?? '');

export const STATUTS_CANDIDATURE: [string, string][] = [
  ['a_envoyer', 'À envoyer'], ['envoyee', 'Envoyée'], ['relancee', 'Relancée'], ['entretien', 'Entretien'], ['obtenue', 'Obtenu'], ['refusee', 'Pas retenu'],
];

export const NATURES_PIECE: [string, string][] = [['cv', 'CV'], ['lettre', 'Lettre de motivation'], ['autre', 'Autre pièce']];

/** Où chercher en direct, selon le type. Sites publics et gratuits. */
export const SITES: { types: string[]; nom: string; texte: string; url: string }[] = [
  { types: ['stage_observation'], nom: '1 élève, 1 stage', texte: 'Les offres de stage de 4e, 3e et 2nde, avec ÉduConnect.', url: 'https://1eleve1stage.education.gouv.fr' },
  { types: ['alternance'], nom: 'La bonne alternance', texte: 'Offres et entreprises qui recrutent des alternants.', url: 'https://labonnealternance.apprentissage.beta.gouv.fr' },
  { types: ['stage', 'job', 'alternance', 'emploi'], nom: '1 jeune, 1 solution', texte: 'Stages, jobs, alternance et aides pour les 15-30 ans.', url: 'https://www.1jeune1solution.gouv.fr' },
  { types: ['emploi', 'job', 'stage', 'alternance'], nom: 'France Travail', texte: 'Toutes les offres d’emploi, et le dépôt de CV.', url: 'https://candidat.francetravail.fr/offres/recherche' },
  { types: ['stage_observation', 'stage', 'alternance'], nom: 'Onisep', texte: 'Fiches métiers, formations, salons et journées portes ouvertes.', url: 'https://www.onisep.fr' },
];

export const tailleFichier = (n?: number | null) => (!n ? '' : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`);
const propre = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9.]+/g, '-').slice(-80);

export const ACCEPTE_PIECES = '.pdf,.doc,.docx,.odt,.jpg,.jpeg,.png';

/** Dépose une pièce (CV, lettre…) dans le dossier privé de la demande. */
export async function deposerPiece(demande: string, nature: string, f: File): Promise<string | null> {
  if (f.size > 10 * 1048576) return `« ${f.name} » dépasse 10 Mo.`;
  const sb = createClient();
  const chemin = `demandes/${demande}/${Date.now()}-${nature}-${propre(f.name)}`;
  const up = await sb.storage.from('pieces').upload(chemin, f, { contentType: f.type || undefined, upsert: false });
  if (up.error) return `« ${f.name} » n’a pas pu être déposé.`;
  const { error } = await sb.from('demande_pieces').insert({ demande_id: demande, nature, chemin, nom_fichier: f.name, type_mime: f.type || null, taille: f.size });
  if (error) { await sb.storage.from('pieces').remove([chemin]); return `« ${f.name} » n’a pas pu être enregistré.`; }
  return null;
}

export async function ouvrirPiece(p: R, telecharger = false) {
  const sb = createClient();
  const { data } = await sb.storage.from('pieces').createSignedUrl(p.chemin, 600, telecharger ? { download: p.nom_fichier || true } : undefined);
  if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
}

/** Coordonnées d'une ville (centre de la commune), pour chercher les offres autour. */
export async function centreVille(insee: string): Promise<{ lat: number; lon: number } | null> {
  try {
    const r = await fetch(`https://geo.api.gouv.fr/communes/${encodeURIComponent(insee)}?fields=centre`);
    const j = await r.json();
    const [lon, lat] = j?.centre?.coordinates ?? [];
    return lat ? { lat, lon } : null;
  } catch { return null; }
}
