'use client';
// hotfix-pieces : les documents que la fiche d'aide du motif demande (guides_equipe.documents), comme dans l'ancien écran.
// Servent d'exemple dans « Demander un document » (au lieu d'un exemple de mariage pour toutes les demandes) et de suggestions
// dans « Demander une pièce ». Rien si le motif n'a pas de guide : l'écran garde alors un texte neutre.
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { COLONNES_GUIDE, lireFiche, lireGuide, memeMotif, piecesDuMotif } from '@/components/guides/guides';
import { pieceInterdite } from '@/lib/piecesInterdites';

type R = Record<string, any>;

export function useDocumentsDuMotif(sb: SupabaseClient<any, any, any>, serviceId?: string, motif?: string, sante = false): string[] {
  const [docs, setDocs] = useState<string[]>([]);
  useEffect(() => {
    setDocs([]);
    if (!serviceId || !motif) return;
    let fini = false;
    (async () => {
      const { data } = await sb.from('guides').select(COLONNES_GUIDE).eq('service_id', serviceId);
      const g = ((data as R[] | null) ?? []).map(lireGuide).find((x) => memeMotif(x.motif, motif));
      if (fini || !g || piecesDuMotif(g, serviceId, motif).mode === 'aucune') return;
      const { data: fe } = await sb.from('guides_equipe').select('*').eq('cle', g.cle).maybeSingle();
      if (fini) return;
      setDocs(lireFiche(fe ?? {}, g.cle).documents
        .filter((x) => !/garder pour soi|pas [àa] nous|ne jamais nous/i.test(x) && !pieceInterdite(x, { sante })).slice(0, 8));
    })();
    return () => { fini = true; };
  }, [sb, serviceId, motif, sante]);
  return docs;
}

/** « par exemple : … » tiré du premier document de la fiche d'aide, sinon un exemple neutre, valable pour toute demande. */
export const exempleDocument = (docs: string[]) => {
  const d = docs[0]?.trim();
  return `par exemple : ${d ? d.charAt(0).toLowerCase() + d.slice(1) : 'le courrier que vous avez reçu'}`;
};
