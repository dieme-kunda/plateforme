'use client';
// « Ressources et contenus à trier » (#trier, rubrique Activités et annonces ; 03-ARCHITECTURE § 2.1 et § 2.3) : l'écran de tri
// refait par v9-correctifs (components/admin/TriContenus : À trier, À vérifier, Prêtes à publier, Publiées), sorti de l'ancien
// « À traiter » quand Ma journée le remplace. Ma journée y mène par une ligne repliée, avec son compteur. Une seule place : pas de doublon.
// Les propositions (mots joola, villages, contenus à revoir) viennent de mes_a_traiter, comme avant.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import TriContenus from '@/components/admin/TriContenus';
import type { LigneATraiter } from '@/components/admin/ATraiter';
import EnTetePage from '@/components/bo/commun/EnTetePage';

const PROPOSITIONS = new Set(['mot_joola', 'village', 'a_revoir', 'ressource']);

export default function RessourcesATrier() {
  const [prop, setProp] = useState<LigneATraiter[]>([]);
  useEffect(() => {
    createClient().rpc('mes_a_traiter').then(({ data, error }) => {
      if (!error) setProp(((data ?? []) as LigneATraiter[]).filter((l) => PROPOSITIONS.has(l.type)));
    }, () => {});
  }, []);
  return (
    <div className="ad-page">
      <EnTetePage titre="Ressources et contenus à trier"
        texte="Garder, écarter ou remettre à plus tard ce que les membres et les pôles proposent ; vérifier les fiches et les liens. Valider n’est pas diffuser." />
      <TriContenus propositions={prop} />
    </div>
  );
}
