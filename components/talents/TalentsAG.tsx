'use client';
// coups_de_main (30/12) : « Talents » dans le rapport d'AG. Chiffres sans nom (talents_compteur), sur la période du rapport.
// Les dons Talents vont aux ressources générales de la maison (754 Dons, sans affectation) : jamais au Fonds d'avenir.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Tuile } from '@/components/admin/finances/commun';
import { eur, type R } from '@/components/admin/outils';
import { TALENTS } from '@/lib/talents';

export default function TalentsAG({ debut, fin }: { debut: string; fin: string }) {
  const [c, setC] = useState<R | null>(null);
  useEffect(() => {
    let vivant = true;
    createClient().rpc('talents_compteur', { p_du: debut, p_au: fin }).then(({ data, error }) => { if (vivant) setC(error ? null : (data as R)); });
    return () => { vivant = false; };
  }, [debut, fin]);
  if (!c) return null;   // base pas encore à jour ou hors du bureau : rien plutôt qu'une erreur dans le rapport
  return (
    <Tuile libelle={TALENTS.menu} valeur={`${c.mises_en_relation ?? 0} mise${Number(c.mises_en_relation) > 1 ? 's' : ''} en relation`}
      detail={`${c.membres_qui_proposent ?? 0} membres proposent un talent · dons reçus ${eur(c.montant_recu ?? 0)} (754 Dons, hors Fonds d’avenir)${Number(c.a_remettre_tresorerie) ? ` · ${eur(c.a_remettre_tresorerie)} encore à remettre` : ''}`} />
  );
}
