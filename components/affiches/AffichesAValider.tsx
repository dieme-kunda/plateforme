'use client';
// Tableau de bord du bureau : les affiches proposées par les pôles (ou d'office à la création), à valider d'un toucher.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import Affiche from './Affiche';

export default function AffichesAValider({ ouvrir }: { ouvrir: (id: string) => void }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<any[]>([]);
  const charger = useCallback(() => sb.rpc('affiches_a_valider').then(({ data }) => setL((data ?? []) as any[])), [sb]);
  useEffect(() => { charger(); }, [charger]);
  if (!l.length) return null;
  const decider = async (id: string, v: boolean) => { await sb.rpc('decider_affiche', { p_evt: id, p_valider: v }); charger(); };
  return (
    <section aria-labelledby="t-affiches" className="ad-pile">
      <h2 className="ad-h2" id="t-affiches">Affiches à valider ({l.length})</h2>
      <div className="paf-grille">
        {l.map((e) => (
          <div key={e.id} className="ad-pile" style={{ gap: 8 }}>
            <Affiche a={e.affiche} e={e} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => decider(e.id, true)}>Valider</button>
              <button className="btn o sm" onClick={() => ouvrir(e.id)}>Changer</button>
            </div>
          </div>))}
      </div>
    </section>
  );
}
