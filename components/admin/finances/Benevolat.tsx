'use client';
// POINT D'ACCROCHE (développeur C) : l'onglet « Bénévolat et frais » de la rubrique Finances (maquette 14), ouvert par
// #benevolat (voit_finances() seulement). C remplace entièrement ce fichier.
// Contrat d'appel : <Benevolat param={…} />.
import Bientot from '@/components/bo/commun/Bientot';

export const ACCROCHE = true;

export default function Benevolat(_: { param?: string }) {
  return <div className="ad-page"><h1 className="sr">Bénévolat et frais</h1><Bientot titre="Bénévolat et frais" texte="Le pointage, les frais avancés et la valorisation arrivent bientôt ici." /></div>;
}
