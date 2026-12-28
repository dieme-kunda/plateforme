'use client';
// POINT D'ACCROCHE (développeur D) : les bonnes nouvelles à relire et à publier, côté équipe (maquette 12), ouvert par
// #annonces dans « Activités et annonces ». D remplace entièrement ce fichier.
// Contrat d'appel : <AnnoncesBo param={…} repli={…} /> ; repli = l'écran actuel « Annonces et événements ».
import type { ReactNode } from 'react';

export const ACCROCHE = true;

export default function AnnoncesBo({ repli }: { param?: string; repli: ReactNode }) {
  return <>{repli}</>;
}
