'use client';
// POINT D'ACCROCHE (développeur C) : la rubrique « Bilan » (maquette 09), ouverte par #bilan. C remplace entièrement ce fichier.
// Contrat d'appel : <RubriqueBilan param={…} repli={…} /> ; repli = le tableau de bord actuel (gouvernement) ou null.
import type { ReactNode } from 'react';
import Bientot from '@/components/bo/commun/Bientot';

export const ACCROCHE = true;

export default function RubriqueBilan({ repli }: { param?: string; repli?: ReactNode }) {
  return repli ? <>{repli}</> : <div className="ad-page"><h1 className="sr">Bilan</h1><Bientot titre="Bilan" texte="Le bilan de votre pôle arrive bientôt ici." /></div>;
}
