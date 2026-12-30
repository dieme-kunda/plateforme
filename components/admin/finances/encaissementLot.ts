// tresorerie (P20-4) : encaisser la carte, plusieurs mois et un don en UN geste (encaisser_lot : tout ou rien).
// « Déjà encaissé ? » ne se déclenche plus entre les mois d'un même geste ; un « Non » n'enregistre rien (jamais 30 € pour 60 €).
// Un paiement en ligne commencé pour ce membre est signalé avant d'encaisser (s'il aboutit plus tard : remboursement à traiter).
// Base sans encaisser_lot : { absente: true }, l'appelant garde l'encaissement ligne par ligne.
import { confirmer } from '@/components/Confirmer';

type Sb = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; hint?: string; code?: string } | null }> };
export type LigneLot = { objet: string; montant: number };
export type ResultatLot =
  | { fait: true; numeros: string[]; aJour: string | null; carteJusquau: string | null }
  | { fait: false; absente?: boolean; annule?: boolean; erreur?: unknown };

export async function encaisserEnUnGeste(sb: Sb, a: {
  profil: string | null; lignes: LigneLot[]; moyen: string; note: string | null; reference: string | null; payePar?: string | null;
  /** E4 : clé du geste, créée une fois par geste par l'écran ; rejouée (deux appareils, coupure réseau), elle ne crée aucun reçu de plus */
  cle?: string;
}): Promise<ResultatLot> {
  const args: Record<string, unknown> = {
    p_profil: a.profil, p_lignes: a.lignes.map((l) => ({ objet: l.objet, montant: l.montant })), p_moyen: a.moyen,
    p_note: a.note, p_reference: a.reference, p_paye_par: a.payePar ?? null, p_doublon_ok: false, p_en_ligne_ok: false,
    p_cle: a.cle ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : null),
  };
  for (let essai = 0; essai < 3; essai++) {
    const { data, error } = await sb.rpc('encaisser_lot', args);
    if (!error) {
      const r = data as { recus: { numero: string }[]; cotisation_a_jour_jusquau: string | null; carte_valide_jusquau: string | null };
      return { fait: true, numeros: r.recus.map((x) => x.numero), aJour: r.cotisation_a_jour_jusquau, carteJusquau: r.carte_valide_jusquau };
    }
    if (error.code === 'PGRST202' || error.code === '42883') return { fait: false, absente: true };
    if (error.hint === 'dk_doublon') {
      if (!(await confirmer({ question: 'Déjà encaissé ?', detail: error.message ?? '', oui: 'Oui, il paie une 2e fois', non: 'Non, ne rien encaisser' }))) return { fait: false, annule: true };
      args.p_doublon_ok = true; continue;
    }
    if (error.hint === 'dk_en_ligne') {
      if (!(await confirmer({ question: 'Paiement en ligne en cours', detail: error.message ?? '', oui: 'Encaisser quand même', non: 'Ne rien encaisser' }))) return { fait: false, annule: true };
      args.p_en_ligne_ok = true; continue;
    }
    return { fait: false, erreur: error };
  }
  return { fait: false, erreur: { message: 'Encaissement non abouti : réessayez.' } };
}
