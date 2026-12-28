'use client';
// POINT D'ACCROCHE (développeur B, passe suivante) : la liste des demandes (maquette 05).
// Contrat d'appel : <ListeDemandes param={…} repli={…} /> ; repli = la file actuelle (bureau) ou « Mon pôle ».
import type { ReactNode } from 'react';

export const ACCROCHE = true;

export default function ListeDemandes({ repli }: { param?: string; repli: ReactNode }) {
  return <>{repli}</>;
}
