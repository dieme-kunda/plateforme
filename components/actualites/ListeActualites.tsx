'use client';
// Toutes les actualités de la maison (/actualites) : annonces, activités à venir, bons plans et offres mis en avant
// par les pôles (lot L6 : même fil que l'accueil, jamais un contenu « Essai »). ?rubrique=… choisit la rubrique.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import PageActualite from './PageActualite';
import { RUBRIQUES_FIL, type RubriqueFil } from './actualites';

export default function ListeActualites() {
  const [connecte, setConnecte] = useState<boolean | null>(null);
  const [rub, setRub] = useState<RubriqueFil | 'tout'>('tout');
  useEffect(() => {
    const r = new URLSearchParams(location.search).get('rubrique');
    if (r && RUBRIQUES_FIL.some(([k]) => k === r)) setRub(r as RubriqueFil);
    createClient().auth.getSession().then(({ data }) => setConnecte(!!data.session));
  }, []);
  if (connecte === null) return <div className="la"><p className="muted">Chargement…</p></div>;
  return (
    <div className="la">
      <PageActualite key={rub} publicSeul={!connecte} niveau={1} titre="Les actualités de la maison" rubriqueInitiale={rub}
        sousTitre={`Les rendez-vous, les cours, les nouvelles, les bons plans et le carnet des familles.${connecte ? '' : ' Certaines actualités sont réservées aux membres.'}`}
        surRubrique={(r) => history.replaceState(history.state, '', r === 'tout' ? '/actualites' : `/actualites?rubrique=${r}`)} />
    </div>
  );
}
