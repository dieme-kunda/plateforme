'use client';
// hotfix-pieces : les pièces de la demande dans la fiche en service (avant : seulement dans l'ancien écran, où menait la notification
// « Pièce reçue »). On reprend tels quels les deux composants existants, comme dans l'ancien écran (admin/Demandes.tsx) :
//  - « Pièces » : voir, télécharger, accepter, à refaire, demander une pièce ;
//  - le coffre : engagement de confidentialité, journal des ouvertures, masquer un passage.
// La règle d'ouverture du coffre ne change pas (la personne qui suit la demande ou le responsable du pôle, engagement signé).
// La notification « Pièce reçue » mène à la fiche (#demande/DOS-…, hotfix_en_cours.sql).
import { useState } from 'react';
import Pieces, { NATURES } from '@/components/demandes/Pieces';
import Coffre from '@/components/demandes/Coffre';
import { fmtDate } from '@/lib/donnees';
import { useFiche } from './contexte';
import { useDocumentsDuMotif } from './documentsMotif';

export default function PiecesFiche() {
  const { sb, id, fiche, moiId, dirige, complet, ouverte, messages, notes, recharger } = useFiche();
  const [acces, setAcces] = useState<string | undefined>(undefined);
  const [nb, setNb] = useState(0);
  const [maj, setMaj] = useState(0);
  const sante = !!fiche.demande.sante;
  const docs = useDocumentsDuMotif(sb, fiche.demande.service_id, fiche.demande.motif, sante);
  if (!complet) return null;
  const voit = fiche.prochaine.suivie_par?.id === moiId || dirige;   // comme l'ancien écran : la personne qui suit, la direction du pôle
  const msgs = [...(messages ?? []), ...(notes ?? [])].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
  return (
    <div className="fd-bloc fd-pieces" id="fd-pieces" tabIndex={-1}>
      <h3 className="fd-bloc-titre">Pièces et papiers</h3>
      <Pieces demande={id} equipe modifiable={voit && ouverte} natures={NATURES.map(([k]) => k)} sante={sante} recharge={maj} coffre={acces} nbCoffre={nb}
        suggestions={docs}
        vide={voit ? 'Aucune pièce. Si un papier manque, touchez « Demander une pièce » : la famille est prévenue.' : 'Aucune pièce ordinaire (CV, lettre, photo).'} />
      <Coffre demande={id} cote="equipe" surAcces={(a, n) => { setAcces(a); setNb(n); }}
        apresChangement={() => { setMaj((n) => n + 1); void recharger(); }}
        messages={msgs.map((m) => ({ id: m.id, libelle: `${m.interne ? 'Note' : 'Message'} de ${m.auteur_nom || 'la famille'}, ${fmtDate(m.created_at, { day: 'numeric', month: 'short' })} : ${String(m.contenu ?? '').slice(0, 50)}…` }))} />
    </div>
  );
}
