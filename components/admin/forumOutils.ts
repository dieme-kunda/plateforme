'use client';
// Outils communs du forum (lot L1) : jour de l'activité en heure de Paris, appels avec délai maximal,
// tarifs et menu lus dans les réglages (gardés sur l'appareil pour le hors-ligne), carnet de caisse hors ligne.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { R } from './outils';

export const lireLS = <T,>(cle: string, defaut: T): T => { try { const v = localStorage.getItem(cle); return v ? JSON.parse(v) as T : defaut; } catch { return defaut; } };
export const ecrireLS = (cle: string, v: any) => { try { localStorage.setItem(cle, JSON.stringify(v)); } catch { /* stockage plein ou privé */ } };

const jourParis = (d: string | number | Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(d));
/** Vrai si l'activité a lieu aujourd'hui (début ou une séance), heure de Paris : sinon le scanner est en « mode essai ». */
export function estJourJ(e?: R | null, maintenant = Date.now()): boolean {
  if (!e?.debut) return false;
  const auj = jourParis(maintenant);
  const dates = [e.debut, ...(Array.isArray(e.seances) ? e.seances : [])].filter(Boolean);
  return dates.some((d: string) => jourParis(d) === auj);
}

/** Appel à la base avec un délai maximal : au-delà, on rend la main (le scan sera gardé et renvoyé). */
export class DelaiDepasse extends Error { constructor() { super('Délai dépassé'); this.name = 'DelaiDepasse'; } }
type Reponse = { data: any; error: any };
export function avecDelai(p: PromiseLike<Reponse>, ms = 5000): Promise<Reponse> {
  let t: any;
  return Promise.race([
    Promise.resolve(p).finally(() => clearTimeout(t)),
    new Promise<Reponse>((_, rej) => { t = setTimeout(() => rej(new DelaiDepasse()), ms); }),
  ]);
}

/** Fonction pas encore en base (lot SQL non appliqué) : on se replie sur l'ancien comportement. */
export const fonctionAbsente = (e: any) => e?.code === 'PGRST202' || e?.code === '42883' || /could not find the function|does not exist/i.test(String(e?.message ?? ''));

// ---------- Tarifs et menu du forum (réglages) ----------
export type Tarifs = { carte: number; cotisation: number; senior: number };
export type Article = { libelle: string; prix: number };
const TARIFS_DEFAUT: Tarifs = { carte: 30, cotisation: 30, senior: 10 };
const MENU_DEFAUT: Article[] = [{ libelle: 'Boisson', prix: 1.5 }, { libelle: 'Dessert', prix: 2 }]; // Les plats sont offerts (décision du président, 27/12) : rien à encaisser.
const CLE_REGLAGES = 'dk-admin-reglages-caisse';

export function lireMenu(v?: string | null): Article[] {
  try {
    const l = JSON.parse(v ?? '');
    if (!Array.isArray(l)) return MENU_DEFAUT;
    const ok = l.map((a: any) => ({ libelle: String(a?.libelle ?? '').trim().slice(0, 40), prix: Math.round(Number(a?.prix) * 100) / 100 }))
      .filter((a) => a.libelle && a.prix > 0 && a.prix <= 200).slice(0, 12);
    return ok.length ? ok : MENU_DEFAUT;
  } catch { return MENU_DEFAUT; }
}

/** Tarifs de la carte et des cotisations, menu du forum : lus dans `reglages` (la base contrôle ces montants). */
export function useReglagesCaisse() {
  const [r, setR] = useState<{ tarifs: Tarifs; menu: Article[] }>(() => ({ tarifs: TARIFS_DEFAUT, menu: MENU_DEFAUT }));
  useEffect(() => {
    const c = lireLS<{ tarifs: Tarifs; menu: Article[] } | null>(CLE_REGLAGES, null);
    if (c) setR(c);
    createClient().from('reglages').select('cle,valeur').in('cle', ['tarif_carte_eur', 'tarif_cotisation_eur', 'tarif_senior_eur', 'forum_menu'])
      .then(({ data }) => {
        if (!data) return;
        const v = Object.fromEntries((data as R[]).map((x) => [x.cle, x.valeur]));
        const n = (k: string, d: number) => { const x = Number(String(v[k] ?? '').replace(',', '.')); return x > 0 ? x : d; };
        const res = { tarifs: { carte: n('tarif_carte_eur', 30), cotisation: n('tarif_cotisation_eur', 30), senior: n('tarif_senior_eur', 10) }, menu: lireMenu(v.forum_menu) };
        setR(res); ecrireLS(CLE_REGLAGES, res);
      });
  }, []);
  return r;
}

// ---------- Carnet de caisse hors ligne ----------
// Pas de réseau à la caisse : la ligne est gardée sur l'appareil avec la référence du carnet papier,
// puis enregistrée (avec son vrai reçu) dès le retour du réseau.
export const CLE_CARNET = 'dk-caisse-attente';
export const CLE_REFUS = 'dk-caisse-refus';
export type LigneCarnet = { id: string; fn: 'encaisser' | 'encaisser_vente'; args: R; libelle: string; montant: number; carnet: string; le: string };
export const lireCarnet = () => lireLS<LigneCarnet[]>(CLE_CARNET, []);
export function noterAuCarnet(l: Omit<LigneCarnet, 'id' | 'le'>[]) {
  const n = [...lireCarnet(), ...l.map((x) => ({ ...x, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, le: new Date().toISOString() }))];
  ecrireLS(CLE_CARNET, n);
  try { window.dispatchEvent(new Event('dk-carnet')); } catch { /* serveur */ }
  return n;
}
/** Nombre de lignes en attente, mis à jour à chaque changement du carnet. */
export function useCarnet() {
  const [l, setL] = useState<LigneCarnet[]>([]);
  useEffect(() => {
    const maj = () => setL(lireCarnet());
    maj(); window.addEventListener('dk-carnet', maj); window.addEventListener('storage', maj);
    return () => { window.removeEventListener('dk-carnet', maj); window.removeEventListener('storage', maj); };
  }, []);
  return l;
}
/** Envoie le carnet. Renvoie les reçus obtenus et les lignes refusées (à revoir avec le trésorier). */
export async function envoyerCarnet(): Promise<{ faits: string[]; refus: string[] }> {
  const sb = createClient();
  const l = lireCarnet(); const reste: LigneCarnet[] = []; const faits: string[] = []; const refus: string[] = [];
  let coupe = false;
  for (const x of l) {
    if (coupe) { reste.push(x); continue; }
    const ref = [x.args.p_reference, `carnet ${x.carnet}`].filter(Boolean).join(' · ').slice(0, 60);
    const { data, error } = await sb.rpc(x.fn, { ...x.args, p_reference: ref });
    if (error) {
      if (/failed to fetch|network|load failed/i.test(error.message ?? '') || !navigator.onLine) { coupe = true; reste.push(x); continue; }
      refus.push(`${x.libelle} (${x.carnet}) : ${error.message}`);
      continue;
    }
    faits.push(`${x.libelle} · reçu ${data}`);
  }
  ecrireLS(CLE_CARNET, reste);
  // Une ligne refusée correspond à de l'argent reçu : elle reste notée sur l'appareil jusqu'à ce que le trésorier la règle.
  if (refus.length) ecrireLS(CLE_REFUS, [...lireLS<string[]>(CLE_REFUS, []), ...refus.map((t) => `${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })} · ${t}`)].slice(-50));
  try { window.dispatchEvent(new Event('dk-carnet')); } catch { /* serveur */ }
  return { faits, refus };
}
