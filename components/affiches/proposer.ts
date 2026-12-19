// Propositions d'affiches : vraies photos du lieu (Wikimedia Commons, libres de droits, auteur crédité)
// et cinq modèles. Le pôle choisit ; le bureau valide.
import { MODELES, COULEURS, type AfficheData, type EvAffiche } from './Affiche';

export type Photo = { url: string; credit: string; page?: string };
const texte = (html?: string) => (html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** Photos libres de droits correspondant au lieu ou au sujet (paysages, monuments, ateliers…). */
export async function chercherPhotos(q: string, n = 8): Promise<Photo[]> {
  const terme = q.trim();
  if (!terme) return [];
  const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=24'
    + `&gsrsearch=${encodeURIComponent(`${terme} filetype:bitmap`)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1400`;
  try {
    const r = await fetch(u);
    if (!r.ok) return [];
    const j = await r.json();
    const pages = Object.values(j?.query?.pages ?? {}) as any[];
    return pages
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((p) => ({ p, ii: p.imageinfo?.[0] }))
      .filter(({ p, ii }) => ii && /jpe?g/.test(ii.mime ?? '') && ii.width >= 1000 && ii.height >= 700 && !/(map|carte|plan|logo|blason|coat of arms|diagram|scan)/i.test(p.title ?? ''))
      .slice(0, n)
      .map(({ ii }) => {
        const m = ii.extmetadata ?? {};
        const auteur = texte(m.Artist?.value).slice(0, 60) || 'Wikimedia Commons';
        const licence = texte(m.LicenseShortName?.value);
        return { url: ii.thumburl ?? ii.url, credit: `${auteur}${licence ? `, ${licence}` : ''}`, page: ii.descriptionurl };
      });
  } catch { return []; }
}

const graine = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Mots pour chercher la photo : le lieu d'abord, sinon le titre sans les mots vides. */
export function termeDe(e: EvAffiche & { lieu?: string | null }) {
  const lieu = (e.lieu ?? '').split(',')[0].trim();
  if (lieu && !/^(en ligne|visio|à définir)/i.test(lieu)) return lieu;
  return e.titre.replace(/\b(sortie|atelier|cours|réunion|au|à la|aux|du|de la|des|le|la|les|un|une)\b/gi, ' ').replace(/\s+/g, ' ').trim();
}

/** Cinq propositions variées : un modèle chacune, une couleur et une photo différentes. */
export function propositions(cle: string, photos: Photo[], photoMaison?: string | null, accroche?: string | null): AfficheData[] {
  const g = graine(cle);
  const ph: Photo[] = [...(photoMaison ? [{ url: photoMaison, credit: '' }] : []), ...photos];
  return MODELES.map(([m], k) => {
    const p = m === 'typo' ? null : ph.length ? ph[k % ph.length] : null;
    return { modele: m, couleur: (g + k * 2) % COULEURS.length, photo: p?.url ?? null, credit: p?.credit || null, accroche: accroche ?? null };
  });
}

/** Une affiche proposée d'office à la création d'une activité (le bureau la valide ou en choisit une autre). */
export async function afficheParDefaut(e: EvAffiche & { id: string; photo_url?: string | null; accroche?: string | null }): Promise<AfficheData> {
  const photos = e.photo_url ? [] : await chercherPhotos(termeDe(e), 3);
  const l = propositions(e.id, photos, e.photo_url, e.accroche);
  const g = graine(e.id);
  const avecPhoto = l.filter((x) => x.photo);
  return avecPhoto.length ? avecPhoto[g % avecPhoto.length] : l[l.length - 1];
}
