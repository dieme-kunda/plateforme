'use client';
// Remise des cotisants et des seniors à jour (décision du président, 16/12/2026) :
// les prix des activités ne sont pas fixés à l'avance ; on communique en pourcentage
// (« jusqu'à −70 % »). Réglages en base : reglages('remise_cotisant_pct') et reglages('age_senior'), lisible par tous (policy r_reglages).
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export const CLE_REMISE = 'remise_cotisant_pct';
export const REMISE_DEFAUT = 70;
export const REMISE_MAX = 90;

/** Lit un pourcentage, borné 0–90 ; défaut 70. */
export function lirePct(v: unknown): number {
  const n = Number(String(v ?? '').replace(',', '.').replace('%', '').trim());
  if (!Number.isFinite(n) || String(v ?? '').trim() === '') return REMISE_DEFAUT;
  return Math.min(REMISE_MAX, Math.max(0, Math.round(n)));
}

/** Arrondi à 0,50 € près. */
export const arrondi50 = (n: number) => Math.round(n * 2) / 2;

/** Prix cotisant / senior conseillé : prix × (1 − remise), arrondi à 0,50 € près. */
export const prixCotisantDe = (prix: number, pct: number) => Math.max(0, arrondi50(prix * (1 - pct / 100)));

/** Pourcentage réel d'économie entre deux prix (arrondi à l'unité). */
export const pctEconomie = (plein: number, reduit: number) => (plein > 0 && reduit < plein ? Math.round(((plein - reduit) / plein) * 100) : 0);

export const CLE_AGE_SENIOR = 'age_senior';
export const AGE_SENIOR_DEFAUT = 63;
/** Lit un âge, borné 50–80 ; défaut 63. */
export function lireAge(v: unknown): number {
  const n = Number(String(v ?? '').trim());
  if (!Number.isFinite(n) || String(v ?? '').trim() === '') return AGE_SENIOR_DEFAUT;
  return Math.min(80, Math.max(50, Math.round(n)));
}
/** Âge révolu à partir d'une date de naissance (AAAA-MM-JJ) ; null si inconnue. */
export function ageDe(naissance?: string | null): number | null {
  if (!naissance) return null;
  const d = new Date(String(naissance).slice(0, 10) + 'T12:00:00');
  if (Number.isNaN(+d)) return null;
  const a = new Date();
  let n = a.getFullYear() - d.getFullYear();
  if (a.getMonth() < d.getMonth() || (a.getMonth() === d.getMonth() && a.getDate() < d.getDate())) n--;
  return n;
}
/** Peut prendre la formule senior : date de naissance connue et âge ≥ âge senior. */
export const peutEtreSenior = (naissance: string | null | undefined, ageSenior: number) => { const a = ageDe(naissance); return a != null && a >= ageSenior; };

type Reglages = { pct: number; ageSenior: number };
let cache: Reglages | null = null;
let charge = false;
const abonnes = new Set<(r: Reglages) => void>();
const DEFAUT: Reglages = { pct: REMISE_DEFAUT, ageSenior: AGE_SENIOR_DEFAUT };

/** Remise en vigueur et âge senior. Une seule lecture par page ; 70 % et 63 ans tant que la base n'a pas répondu. */
export function useReglagesTarifs(): Reglages {
  const [r, setR] = useState<Reglages>(cache ?? DEFAUT);
  useEffect(() => {
    abonnes.add(setR);
    if (!charge) {
      charge = true;
      cache = cache ?? DEFAUT;
      createClient().from('reglages').select('cle,valeur').in('cle', [CLE_REMISE, CLE_AGE_SENIOR])
        .then(({ data }) => {
          if (!data) return;
          const m = Object.fromEntries((data as { cle: string; valeur: string }[]).map((x) => [x.cle, x.valeur]));
          annoncerReglages({ pct: CLE_REMISE in m ? lirePct(m[CLE_REMISE]) : REMISE_DEFAUT, ageSenior: CLE_AGE_SENIOR in m ? lireAge(m[CLE_AGE_SENIOR]) : AGE_SENIOR_DEFAUT });
        }, () => {});
    } else if (cache) setR(cache);
    return () => { abonnes.delete(setR); };
  }, []);
  return r;
}
/** Remise en vigueur (pourcentage). */
export const useRemise = () => useReglagesTarifs().pct;
/** Âge à partir duquel la formule senior est proposée. */
export const useAgeSenior = () => useReglagesTarifs().ageSenior;

/** Après un enregistrement par le bureau : met à jour tous les écrans ouverts. */
export function annoncerReglages(r: Partial<Reglages>) {
  cache = { ...(cache ?? DEFAUT), ...r };
  abonnes.forEach((f) => f(cache!));
}
