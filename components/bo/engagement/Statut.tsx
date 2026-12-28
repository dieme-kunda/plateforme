// Pastille d'état d'une heure ou d'un frais : toujours une couleur, une icône et un mot (jamais la couleur seule).
import Icone from '@/components/bo/commun/Icone';
import type { StatutFrais, StatutTemps } from '@/lib/bo/types';
import { STATUTS_FRAIS, STATUTS_TEMPS } from '@/lib/bo/lexique';

type Ton = 'riz' | 'mil' | 'lat' | 'neutre';
const TEMPS: Record<StatutTemps, [Ton, string]> = { compte: ['riz', 'coche'], valide: ['riz', 'coche2'], a_valider: ['mil', 'horloge'], refuse: ['neutre', 'croix'] };
const FRAIS: Record<StatutFrais, [Ton, string]> = {
  en_attente: ['mil', 'horloge'], ticket_demande: ['lat', 'photo'], valide: ['riz', 'coche'], rembourse: ['riz', 'coche2'], refuse: ['neutre', 'croix'],
};

export function Pastille({ ton, icone, mot }: { ton: Ton; icone: string; mot: string }) {
  return <span className={`cg-etat ${ton}`}><Icone n={icone} taille={17} />{mot}</span>;
}
export const StatutHeure = ({ s }: { s: StatutTemps }) => <Pastille ton={TEMPS[s][0]} icone={TEMPS[s][1]} mot={STATUTS_TEMPS[s]} />;
export const StatutFraisP = ({ s, mot }: { s: StatutFrais; mot?: string }) => <Pastille ton={FRAIS[s][0]} icone={FRAIS[s][1]} mot={mot ?? STATUTS_FRAIS[s]} />;
