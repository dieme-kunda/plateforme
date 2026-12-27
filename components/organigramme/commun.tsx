'use client';
/** Organigramme (lot L12) : types, icônes V9 à trait, avatar teinté, photos signées, petites aides partagées. */
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export type Personne = {
  cle: string; profil_id: string | null; fiche_id: string | null; nom: string; prenom: string; initiales: string;
  mineur: boolean; feminin: boolean; photo: string | null; fonction: string; mission: string | null; texte: string | null;
  qualites: string[]; mot: string | null; ecrire: boolean; avocate: boolean; sans_compte: boolean; moi: boolean;
  places?: { type: string; libelle: string; pole?: string; pole_id?: string; instance?: string }[];
};
export type Poste = { poste: string; libelle: string; personnes: Personne[]; a_pourvoir: boolean };
export type Pole = { id: string; nom: string; mission: string | null; responsables: Personne[]; adjoints: Personne[]; equipe: Personne[]; a_pourvoir: string[] };
export type Instance = { code: string; nom: string; mission: string; composition: string | null; membres: Personne[] };
export type Groupe = { groupe: string; libelle: string; personnes: Personne[] };
export type Organigramme = {
  bureau: Poste[]; poles: Pole[]; instances: Instance[]; permanence: Personne[]; benevoles: Groupe[];
  moi: { profil_id: string; relecteur: boolean; bo: boolean }; lu_le: string;
};
export type Aide = { pole?: string | null; poleNom?: string | null; poste?: string | null; titre: string };

/* ---------------------------------------------------------------- Icônes (sprite V9, trait 1,75) */
const I: Record<string, string> = {
  groupe: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.7-3 3-4.6 6-4.6s5.3 1.6 6 4.6"/><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.5 14.9c1.8.5 3 1.9 3.5 4.1"/>',
  bulle: '<path d="M20.5 11.5c0 4.1-3.8 7.5-8.5 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6c-1.1-1.4-1.8-3.1-1.8-4.9C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.5z"/>',
  retour: '<path d="M15 5l-7 7 7 7"/>', chevron: '<path d="m9 5 7 7-7 7"/>', bas: '<path d="m6 9 6 6 6-6"/>', haut: '<path d="m6 15 6-6 6 6"/>',
  croix: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  crayon: '<path d="M4 20h4L19.2 8.8a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16z"/><path d="m13.5 6.5 4 4"/>',
  coche: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  photo: '<path d="M4 8.5a1.5 1.5 0 0 1 1.5-1.5h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><circle cx="12" cy="13" r="3.2"/>',
  balance: '<path d="M12 4v16M7.5 20h9M5 7.5h14"/><path d="M5 7.5 2.8 13a2.3 2.3 0 0 0 4.4 0zM19 7.5 16.8 13a2.3 2.3 0 0 0 4.4 0z"/>',
  case: '<path d="M2.5 11.5C6 9.3 9 6.8 12 3.5c3 3.3 6 5.8 9.5 8"/><path d="M5.5 10.5v9.5h13v-9.5"/><path d="M10.5 20v-4.5h3V20"/>',
  loupe: '<circle cx="10.75" cy="10.75" r="6.5"/><path d="m15.6 15.6 4.9 4.9"/>',
  feuille: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19 13 11"/>',
  coeur: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  main: '<path d="M7 11V6.5a1.5 1.5 0 0 1 3 0V11M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L4 14.5a1.5 1.5 0 0 1 2.5-1.7L7 13.5"/>',
  sage: '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3.5A4.5 4.5 0 0 1 10.5 13h3a4.5 4.5 0 0 1 4.5 4.5V21"/><path d="M18.5 21V10.5"/>',
  liste: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  etages: '<rect x="8.5" y="3" width="7" height="5" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/><rect x="14" y="16" width="7" height="5" rx="1.5"/><path d="M12 8v4M6.5 16v-4h11v4"/>',
  horloge: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  etoile: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/>',
  fleche_haut: '<path d="M12 19V5M6 11l6-6 6 6"/>', fleche_bas: '<path d="M12 5v14M6 13l6 6 6-6"/>',
};
export const Ico = ({ n, label }: { n: string; label?: string }) => (
  <svg className="ico" viewBox="0 0 24 24" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    dangerouslySetInnerHTML={{ __html: I[n] ?? I.groupe }} />
);

/** Pictogramme d'un pôle (repris de l'espace), à trait. */
export const ICONE_POLE: Record<string, string> = {
  juridique: 'balance', finances: 'etoile', solidarite: 'coeur', culture: 'feuille', education: 'groupe', communication: 'bulle', entrepreneuriat: 'main', village: 'case',
};

/* ---------------------------------------------------------------- Avatar teinté (empreinte de la clé), photo réelle seulement */
export const teinte = (cle: string) => { let h = 0; for (let i = 0; i < cle.length; i++) h = (h * 31 + cle.charCodeAt(i)) >>> 0; return h % 6; };

const cache = new Map<string, { url: string; fin: number }>();
const enCours = new Map<string, Promise<void>>();
/** URL signées (1 h) des photos du rangement privé « organigramme ». Repli silencieux : initiales. */
export function usePhotosOrg(chemins: (string | null | undefined)[]) {
  const sb = useMemo(() => createClient(), []);
  const [, maj] = useState(0);
  const liste = [...new Set(chemins.filter((c): c is string => !!c))];
  const cle = liste.join('|');
  useEffect(() => {
    const manquants = liste.filter((c) => { const x = cache.get(c); return !x || x.fin < Date.now() + 60_000; }).filter((c) => !enCours.has(c));
    if (!manquants.length) { if (liste.some((c) => enCours.has(c))) Promise.all(liste.map((c) => enCours.get(c))).then(() => maj((n) => n + 1)); return; }
    let vivant = true;
    const p = (async () => {
      const { data } = await sb.storage.from('organigramme').createSignedUrls(manquants, 3600);
      (data ?? []).forEach((d: any) => { if (d?.signedUrl && d.path) cache.set(d.path, { url: d.signedUrl, fin: Date.now() + 3500_000 }); });
    })().catch(() => undefined).finally(() => manquants.forEach((c) => enCours.delete(c)));
    manquants.forEach((c) => enCours.set(c, p));
    p.then(() => { if (vivant) maj((n) => n + 1); });
    return () => { vivant = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, cle]);
  return (c?: string | null) => (c ? cache.get(c)?.url ?? null : null);
}
export function oublierPhoto(c?: string | null) { if (c) cache.delete(c); }

export function Avatar({ p, taille = '', url }: { p: Pick<Personne, 'cle' | 'initiales' | 'photo' | 'nom'>; taille?: '' | 's' | 'l' | 'xl'; url?: string | null }) {
  const lire = usePhotosOrg(url === undefined ? [p.photo] : []);
  const src = url === undefined ? lire(p.photo) : url;
  const [casse, setCasse] = useState(false);
  return (
    <span className={`org-av ${taille}`} data-t={teinte(p.cle)} aria-hidden="true">
      {src && !casse ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setCasse(true)} /> : (p.initiales || '·')}
    </span>
  );
}

/* ---------------------------------------------------------------- Photo du téléphone réduite (800 px, JPEG) */
export async function reduirePhoto(f: File): Promise<Blob> {
  if (f.size > 15 * 1024 * 1024) throw new Error('Cette photo est trop lourde. Choisissez-en une autre.');
  const img = await createImageBitmap(f).catch(() => null);
  if (!img) throw new Error('Cette image ne peut pas être lue. Essayez une photo au format JPEG ou PNG.');
  const cote = 800, k = Math.min(1, cote / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('Image impossible à préparer.'))), 'image/jpeg', 0.86));
}

/** Message d'erreur de la base, lisible (les fonctions du lot écrivent déjà en français simple). */
export function erreurOrg(e: any): string {
  const m = String(e?.message ?? e ?? '');
  if (!m) return 'Une erreur est survenue. Réessayez dans un instant.';
  if (/Failed to fetch|NetworkError|fetch failed/i.test(m)) return 'La connexion a coupé. Réessayez dans un instant.';
  if (/does not exist|PGRST202|Could not find the function/i.test(m)) return 'L’organigramme arrive bientôt dans votre espace.';
  if (/permission denied/i.test(m)) return 'Cette action ne vous est pas ouverte.';
  return m.replace(/^ERROR:\s*/, '');
}

/** Toutes les personnes d'un organigramme (pour la liste et la recherche), sans doublon de clé, avec leurs places. */
export function aplatir(o: Organigramme): (Personne & { ou: string[] })[] {
  const m = new Map<string, Personne & { ou: string[] }>();
  const ajouter = (p: Personne, ou: string) => { const x = m.get(p.cle); if (x) { if (!x.ou.includes(ou)) x.ou.push(ou); } else m.set(p.cle, { ...p, ou: [ou] }); };
  o.bureau.forEach((b) => b.personnes.forEach((p) => ajouter(p, p.fonction)));
  o.poles.forEach((x) => [...x.responsables, ...x.adjoints, ...x.equipe].forEach((p) => ajouter(p, `${p.fonction}, ${x.nom}`)));
  o.instances.forEach((i) => i.membres.forEach((p) => ajouter(p, `${i.nom}`)));
  o.benevoles.forEach((g) => g.personnes.forEach((p) => ajouter(p, p.fonction)));
  return [...m.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}
export const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
