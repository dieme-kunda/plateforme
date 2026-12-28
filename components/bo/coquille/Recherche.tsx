'use client';
// La recherche unique : « Chercher une personne, un DOS-, un partenaire ». Elle reprend la recherche actuelle
// (components/admin/RecherchePersonne : nom, téléphone, DK-…, DOS-…, raccourci « / ») et ajoute l'adresse unique
// d'une demande : un numéro complet DOS-AAAA-NNNN + Entrée ouvre #demande/DOS-AAAA-NNNN (la fiche, ou l'écran actuel en repli).
import { useState, type KeyboardEvent } from 'react';
import RecherchePersonne from '@/components/admin/RecherchePersonne';
import Icone from '@/components/bo/commun/Icone';

/** « dos 2026 5 », « DOS-2026-0005 » → « DOS-2026-0005 » ; null si ce n'est pas un numéro complet. */
export function numeroDossier(t: string): string | null {
  const m = t.trim().match(/^dos\W*(\d{4})\W*(\d{1,4})$/i);
  return m ? `DOS-${m[1]}-${m[2].padStart(4, '0')}` : null;
}

export default function Recherche({ ouvrirDemande }: { ouvrirDemande: (numero: string) => void }) {
  const [dos, setDos] = useState<string | null>(null);
  const lire = (e: { target: EventTarget }) => { const t = e.target as HTMLInputElement; if (t?.tagName === 'INPUT') setDos(numeroDossier(t.value)); };
  const touche = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLInputElement;
    if (e.key !== 'Enter' || t?.tagName !== 'INPUT') return;
    const n = numeroDossier(t.value);
    if (!n) return;
    e.preventDefault(); e.stopPropagation();
    ouvrirDemande(n);
  };
  return (
    <div className="bo-recherche" onInputCapture={lire} onKeyDownCapture={touche}>
      <RecherchePersonne />
      {dos && (
        <button type="button" className="bo-recherche-dos" onClick={() => ouvrirDemande(dos)}>
          <Icone n="demandes" />Ouvrir la demande {dos}<span className="bo-meta"> (Entrée)</span>
        </button>
      )}
    </div>
  );
}
