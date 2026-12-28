'use client';
// POINT D'ACCROCHE (développeur C) : « Mon engagement » (maquette 13), ouvert par #engagement (menu de la personne,
// carte « Vous avez donné » de Ma journée). C remplace entièrement ce fichier.
// Contrat d'appel : <MonEngagement param={…} /> (param : ce qui suit #engagement/, libre pour C).
import Bientot from '@/components/bo/commun/Bientot';

export const ACCROCHE = true;

export default function MonEngagement(_: { param?: string }) {
  return <div className="ad-page"><h1 className="sr">Mon engagement</h1><Bientot titre="Mon engagement" texte="Votre temps donné, vos frais et votre attestation arrivent bientôt ici." /></div>;
}
