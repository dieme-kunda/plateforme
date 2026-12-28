'use client';
// Le geste d'une ligne de demande (liste ou Ma journée). Un seul chemin pour les deux écrans.
import { useCallback, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { prendreDemande, messageBase } from '@/lib/bo/api';
import type { LigneDemande } from '@/lib/bo/types';
import { useAdmin } from '@/components/admin/outils';
import { useBandeau } from '@/components/bo/commun/Bandeau';
import { toast } from '@/components/Toast';
import { adresseFiche, gesteDe } from './actions';

/** `apres` : relire la liste (la ligne prise change de groupe) sans remonter en haut de l'écran. */
export function useActionLigne(apres: () => void) {
  const { aller } = useAdmin();
  const { montrer } = useBandeau();
  const [enCours, setEnCours] = useState<string | null>(null);
  const agir = useCallback(async (l: Pick<LigneDemande, 'demande_id' | 'numero' | 'prenom' | 'prochaine'>) => {
    const g = gesteDe(l.prochaine.regle);
    if (g === 'prendre') {
      setEnCours(l.demande_id);
      const { error } = await prendreDemande(createClient(), l.demande_id);
      setEnCours(null);
      if (error) { toast(messageBase(error, 'La demande n’a pas pu être prise.'), { type: 'err' }); apres(); return; }
      montrer(`Vous suivez la demande ${l.numero}${l.prenom ? ` de ${l.prenom}` : ''}. Elle est dans « À moi ».`);
      apres();
      return;
    }
    (aller as (v: string, p?: string) => void)('demande', adresseFiche(l.numero, g, l.prochaine.cible_id).replace(/^#demande\//, ''));
  }, [aller, montrer, apres]);
  return { agir, enCours };
}
