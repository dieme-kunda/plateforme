'use client';
// POINT D'ACCROCHE (développeur B, passe suivante) : « Ma journée » (maquettes 04a, 04b).
// Contrat d'appel : <MaJournee repli={…} /> ; repli = l'accueil actuel « À traiter ».
import type { ReactNode } from 'react';

export const ACCROCHE = true;

export default function MaJournee({ repli }: { repli: ReactNode }) {
  return <>{repli}</>;
}
