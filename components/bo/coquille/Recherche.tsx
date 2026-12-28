'use client';
// La recherche unique : « Chercher une personne, un DOS-, un partenaire ». Elle reprend la recherche actuelle
// (components/admin/RecherchePersonne : nom, téléphone, DK-…, DOS-…, raccourci « / ») et ajoute l'adresse unique
// d'une demande : un numéro complet DOS-AAAA-NNNN + Entrée ouvre #demande/DOS-AAAA-NNNN (la fiche, ou l'écran actuel en repli).
// Passe 2 : le numéro est d'abord demandé à la base (demande_par_numero, socle) ; si elle répond « aucune » (numéro inconnu ou demande
// hors de vos droits), on le dit sur place au lieu d'ouvrir une page vide. Sans le socle en base, on ouvre comme avant.
import { useState, type KeyboardEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import { demandeParNumero } from '@/lib/bo/api';
import RecherchePersonne from '@/components/admin/RecherchePersonne';
import Icone from '@/components/bo/commun/Icone';

/** « dos 2026 5 », « DOS-2026-0005 » → « DOS-2026-0005 » ; null si ce n'est pas un numéro complet. */
export function numeroDossier(t: string): string | null {
  const m = t.trim().match(/^dos\W*(\d{4})\W*(\d{1,4})$/i);
  return m ? `DOS-${m[1]}-${m[2].padStart(4, '0')}` : null;
}

export default function Recherche({ ouvrirDemande }: { ouvrirDemande: (numero: string) => void }) {
  const [dos, setDos] = useState<string | null>(null);
  const [aucune, setAucune] = useState('');
  // Lu après la frappe (keyup, input différé) : un changement d'état pendant l'événement « input » du champ contrôlé de
  // RecherchePersonne lui faisait perdre des caractères tapés vite.
  const lire = (e: { target: EventTarget; key?: string }) => {
    const t = e.target as HTMLInputElement;
    if (t?.tagName !== 'INPUT' || e.key === 'Enter') return;
    setTimeout(() => { setDos(numeroDossier(t.value)); setAucune(''); }, 0);
  };
  const ouvrir = async (n: string) => {
    const { data, error } = await demandeParNumero(createClient(), n);
    if (!error && !data) { setAucune(`Aucune demande ${n} que vous puissiez ouvrir.`); return; }
    setAucune(''); ouvrirDemande(n);
  };
  const touche = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLInputElement;
    if (e.key !== 'Enter' || t?.tagName !== 'INPUT') return;
    const n = numeroDossier(t.value);
    if (!n) return;
    e.preventDefault(); e.stopPropagation();
    ouvrir(n);
  };
  return (
    <div className="bo-recherche" onKeyUpCapture={lire} onPasteCapture={lire} onKeyDownCapture={touche}>
      <RecherchePersonne />
      {dos && !aucune && (
        <button type="button" className="bo-recherche-dos" onClick={() => ouvrir(dos)}>
          <Icone n="demandes" />Ouvrir la demande {dos}<span className="bo-meta"> (Entrée)</span>
        </button>
      )}
      <p className="bo-recherche-aucune" role="status" hidden={!aucune}>{aucune}</p>
    </div>
  );
}
