// Présence du moteur en base (ordre de mise en ligne, VERIF-MOTEUR-2). Règle pure, testée.
// L'écran du moteur ne s'affiche que si le moteur est COMPLET : le catalogue (M0) répond ET une fonction de M1 existe (sonde :
// espace_moteur sur un identifiant nul, qui répond par un refus quand elle existe). Sinon l'ancien formulaire reste, sans bruit.
export type Erreur = { message?: string; code?: string; hint?: string } | null | undefined;
const manquante = (e: Erreur) => !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01' || e.code === 'PGRST205'
  || /could not find the function|does not exist|schema cache/i.test(String(e.message ?? '')));
export function etatMoteur({ catalogue, erreurCatalogue, erreurSonde }: { catalogue: { poles?: unknown[] } | null; erreurCatalogue: Erreur; erreurSonde: Erreur }): 'absent' | 'partiel' | 'complet' {
  if (!catalogue || erreurCatalogue) return 'absent';
  if (manquante(erreurSonde)) return 'partiel';
  if (!Array.isArray(catalogue.poles) || !catalogue.poles.length) return 'partiel';
  return 'complet';
}
