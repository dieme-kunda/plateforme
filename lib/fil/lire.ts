'use client';
// Une seule lecture du fil pour les trois onglets (Aujourd'hui, Nouvelles, Agenda de l'accueil) : un seul Promise.all, un cache court
// partagé (relu au retour dans l'appli après 5 minutes, ou après un geste qui change le fil : inscription, félicitations, coucou).
// Les écrans ne lisent plus directement actualites, deuils_espace, bonnes_nouvelles… : ils lisent lireFil().
// Une source absente (base sans la fonction) vaut une liste vide : l'écran reste utilisable.
import { createClient } from '@/lib/supabase/client';
import { lireActualites, lireEvenementsDemo, type Actu } from '@/components/actualites/actualites';
import type { R, Sources } from './types';

type Sb = ReturnType<typeof createClient>;
const VIE = 5 * 60e3;
// Vérification du 28/12 : le cache est attaché au compte (un téléphone partagé ne montre jamais le fil du compte précédent).
let cache: { t: number; uid: string; p: Promise<Sources> } | null = null;
const ecouteurs = new Set<() => void>();

const liste = async (p: PromiseLike<{ data: unknown; error: unknown }>): Promise<R[]> => {
  try { const { data, error } = await p; return error || !Array.isArray(data) ? [] : (data as R[]); } catch { return []; }
};

async function lire(sb: Sb, moi: string): Promise<Sources> {
  const [actualites, deuils, bonnesNouvelles, arrivees, pourMoi, sollicitations, evenementsDemo, inscriptions] = await Promise.all([
    lireActualites(false).catch(() => [] as Actu[]),
    liste(sb.rpc('deuils_espace')),
    liste(sb.rpc('bonnes_nouvelles', { p_limite: 8 })),
    liste(sb.rpc('arrivees_recentes')),
    liste(sb.rpc('pour_moi', { p_limite: 20 })),
    liste(sb.rpc('mes_sollicitations')),
    lireEvenementsDemo(sb).catch(() => [] as R[]),
    moi ? liste(sb.from('inscriptions').select('evenement_id').eq('profil_id', moi).is('annulee_le', null)) : Promise.resolve([] as R[]),
  ]);
  return {
    maintenant: Date.now(), actualites, deuils, bonnesNouvelles, arrivees, pourMoi, sollicitations, evenementsDemo,
    inscriptions: inscriptions.map((i) => i.evenement_id as string),
  };
}

/** Le fil, lu une fois et partagé (5 minutes) ; `force` relit. */
export async function lireFil(force = false): Promise<Sources> {
  const sb = createClient();
  const { data: s } = await sb.auth.getSession();
  const uid = s.session?.user.id ?? '';
  if (!force && cache && cache.uid === uid && Date.now() - cache.t < VIE) return cache.p;
  const p = lire(sb, uid);
  cache = { t: Date.now(), uid, p };
  p.catch(() => { if (cache?.p === p) cache = null; });
  return p;
}

/** Après un geste qui change le fil : on oublie la lecture, les écrans ouverts relisent. */
export function oublierFil() { cache = null; ecouteurs.forEach((f) => f()); }
export function surChangementFil(f: () => void) { ecouteurs.add(f); return () => { ecouteurs.delete(f); }; }
