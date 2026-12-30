'use client';
/** Messagerie vide (conseil produit + vérification du 30/12, S6) : écrire tout de suite à un proche déjà membre
 *  (mes_proches_membres : foyer, parents, enfants, frères et sœurs…), ou retrouver un cousin dans le répertoire.
 *  Chaque bouton ouvre une vraie conversation (ouvrir_conversation), comme « Écrire » dans le répertoire. */
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import { type Aller, Picto } from './base';

type Proche = { profil_id: string; prenom: string | null; nom: string | null; lien: string; mineur: boolean };
const LIEN: Record<string, string> = { parent: 'parent', conjoint: 'conjoint', enfant: 'enfant', frere_soeur: 'frère ou sœur', grand_parent: 'grand-parent', oncle_tante: 'oncle ou tante', foyer: 'mon foyer' };

export default function EcrireAProche({ aller }: { aller: Aller }) {
  const [proches, setProches] = useState<Proche[] | null>(null);
  const [envoi, setEnvoi] = useState<string | null>(null);
  useEffect(() => {
    createClient().rpc('mes_proches_membres').then(({ data, error }) =>
      setProches(error ? [] : ((data as Proche[]) ?? []).filter((x) => !x.mineur).slice(0, 4)), () => setProches([]));
  }, []);
  const ecrire = async (x: Proche) => {
    setEnvoi(x.profil_id);
    const { data, error } = await createClient().rpc('ouvrir_conversation', { autre: x.profil_id });
    setEnvoi(null);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: data, avec: `${x.prenom ?? ''} ${x.nom ?? ''}`.trim() } }));
  };
  return (
    <div className="msg-inviter" role="note">
      <span className="rond" aria-hidden="true"><Picto n="bulle" /></span>
      <div><b>Écrivez à un proche</b><p>{proches?.length ? 'Un mot à quelqu’un de votre famille déjà membre, ou à un cousin retrouvé dans le répertoire : c’est ici que la famille se parle.'
        : 'Retrouvez un cousin, une tante, un ami de la famille dans le répertoire et touchez « Écrire » : c’est ici que la famille se parle.'}</p></div>
      <div className="msg-inviter-actions">
        {(proches ?? []).map((x) => (
          <button key={x.profil_id} type="button" className="btn sm" disabled={envoi === x.profil_id} onClick={() => ecrire(x)}>
            Écrire à {x.prenom || 'ce proche'}<span className="sr"> ({LIEN[x.lien] ?? x.lien})</span></button>))}
        <button type="button" className={proches?.length ? 'btn o sm' : 'btn sm'} onClick={() => aller('repertoire')}>Retrouver un cousin</button>
      </div>
    </div>
  );
}
