'use client';
// POINT D'ACCROCHE (développeur A) : fichier minimal posé par B pour le routage #demande/DOS-…. A le remplace entièrement.
// Contrat d'appel (app/admin/page.tsx) : <FicheDemande numero="DOS-2026-0001" sous={…} repli={…} />
//  - numero : le numéro lu dans l'adresse (déjà normalisé « DOS-AAAA-NNNN ») ;
//  - sous   : la suite de l'adresse, libre pour A (#demande/DOS-2026-0001/point → « point ») ;
//  - repli  : l'écran actuel équivalent (à rendre si la base n'a pas le socle : fonctionManquante(error)).
// Tant que ce fichier est l'accroche, il rend simplement le repli.
import type { ReactNode } from 'react';

export const ACCROCHE = true; // A : supprimer cette ligne en livrant la fiche.

export default function FicheDemande({ repli }: { numero: string; sous?: string; repli: ReactNode }) {
  return <>{repli}</>;
}
