'use client';
// Repli de l'adresse unique #demande/DOS-… tant que la nouvelle fiche (A) n'est pas livrée, ou si la base n'a pas le socle :
// on retrouve la demande par son numéro et on ouvre l'écran actuel équivalent (file du bureau #demandes/<id>, ou
// « Mon pôle » #pole/<pôle>/<id>). La base décide de ce qu'on peut voir : une demande introuvable affiche un message.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { demandeParNumero, fonctionManquante } from '@/lib/bo/api';
import Bientot from '@/components/bo/commun/Bientot';

export default function RepliDemande({ numero, versAncien }: { numero: string; versAncien: (d: { id: string; pole_id: string | null }) => void }) {
  const [etat, setEtat] = useState<'cherche' | 'introuvable'>('cherche');
  useEffect(() => {
    let fini = false;
    (async () => {
      const sb = createClient();
      let id: string | null = null;
      const r = await demandeParNumero(sb, numero);
      if (!r.error) id = r.data ?? null;
      const q = sb.from('demandes').select('id, pole_id');
      const { data } = await (id && !fonctionManquante(r.error) ? q.eq('id', id) : q.eq('numero', numero)).maybeSingle();
      if (fini) return;
      if (data) versAncien(data as { id: string; pole_id: string | null }); else setEtat('introuvable');
    })();
    return () => { fini = true; };
  }, [numero, versAncien]);
  if (etat === 'cherche') return <p className="ad-charge" role="status">Ouverture de la demande {numero}…</p>;
  return <Bientot titre={`Demande ${numero}`} texte="Cette demande est introuvable, ou elle n’est pas suivie par votre pôle." />;
}
