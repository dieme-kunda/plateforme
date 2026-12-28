'use client';
// Fiches de famille « à vérifier » : deux proches ne s'accordent pas sur une information (famille_proches, 28/12).
// Rien n'a été remplacé en silence ; le pôle Culture & Patrimoine, le secrétariat ou le gouvernement tranche.
// RPC : desaccords_a_trancher, repondre_desaccord. Sans le SQL en base (ou sans le droit), l'écran se tait.
// Montré dans « Ma journée » (le pôle Culture n'ouvre pas « Registre et fiches ») et dans « Registre et fiches ».
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { LigneDesaccord, type Desaccord } from '@/components/famille/Proches';

export default function DesaccordsFiches({ masquerSiVide }: { masquerSiVide?: boolean } = {}) {
  const sb = createClient();
  const [liste, setListe] = useState<Desaccord[] | null>(null);
  const [msg, setMsg] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('desaccords_a_trancher');
    setListe(error ? null : ((data as Desaccord[]) ?? []));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  if (!liste || (masquerSiVide && !liste.length && !msg)) return null;
  const aTrancher = liste.filter((d) => d.statut === 'a_trancher');
  return (
    <section className="panneau" style={{ display: 'grid', gap: 12 }} aria-labelledby="dk-desacc-t">
      <h3 id="dk-desacc-t" style={{ margin: 0 }}>Fiches de famille à vérifier{liste.length ? ` (${liste.length})` : ''}</h3>
      <p className="muted" style={{ margin: 0 }}>Deux proches ont noté deux versions d’une même information (naissance, village, nom…). Rien n’a été remplacé.
        Quand celui qui l’avait notée garde sa version, c’est à la maison de trancher, au besoin avec les anciens.</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!liste.length && <p style={{ margin: 0 }}>Aucune fiche à vérifier.</p>}
      {aTrancher.length > 0 && <p className="pastille att" style={{ justifySelf: 'start' }}>{aTrancher.length} à trancher par la maison</p>}
      {liste.map((d) => (
        <div key={d.id} style={{ display: 'grid', gap: 4 }}>
          <LigneDesaccord d={d} avecNom trancher onFait={(t) => { setMsg(t); charger(); }} />
          {d.statut === 'ouvert' && <p className="small" style={{ margin: 0 }}>En attente de la réponse de {d.actuel_par}, qui l’avait notée.</p>}
          {d.motif && <p className="small" style={{ margin: 0 }}>Motif : {d.motif}</p>}
        </div>))}
    </section>
  );
}
