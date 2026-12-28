'use client';
// Menu de la personne (bas de la barre latérale ; dans « Plus » sur téléphone) : prénom, rôle, puis « Mon engagement »,
// « Réglages de la maison » (les écrans d'organisation et de réglage, et tous les écrans actuels), « Mon espace », « Se déconnecter ».
// Bouton de divulgation (aria-expanded) : la liste s'ouvre au-dessus, Échap la ferme et rend le focus.
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import Avatar from '@/components/bo/commun/Avatar';
import Icone from '@/components/bo/commun/Icone';

export type EntreeMenu = { mot: string; icone: string; onClick?: () => void; href?: string; actif?: boolean; compte?: number };

export default function MenuPersonne({ id, prenom, nom, role, entrees }: { id: string; prenom?: string | null; nom?: string | null; role: string; entrees: EntreeMenu[] }) {
  const [ouvert, setOuvert] = useState(false);
  const idListe = useId();
  const boite = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOuvert(false); bouton.current?.focus(); } };
    const dehors = (e: MouseEvent) => { if (!boite.current?.contains(e.target as Node)) setOuvert(false); };
    document.addEventListener('keydown', k); document.addEventListener('mousedown', dehors);
    return () => { document.removeEventListener('keydown', k); document.removeEventListener('mousedown', dehors); };
  }, [ouvert]);
  return (
    <div className="bo-menu-moi" ref={boite}>
      {ouvert && (
        <ul id={idListe} className="bo-menu-moi-liste">
          {entrees.map((e) => (
            <li key={e.mot}>
              {e.href
                ? <Link href={e.href} className="bo-menu-moi-entree" onClick={() => setOuvert(false)}><Icone n={e.icone} />{e.mot}</Link>
                : <button type="button" className="bo-menu-moi-entree" aria-current={e.actif ? 'page' : undefined} onClick={() => { setOuvert(false); e.onClick?.(); }}>
                    <Icone n={e.icone} />{e.mot}{!!e.compte && <span className="ad-compte">{e.compte}<span className="sr"> en attente</span></span>}</button>}
            </li>
          ))}
        </ul>
      )}
      <button ref={bouton} type="button" className="bo-menu-moi-bouton" aria-expanded={ouvert} aria-controls={idListe} onClick={() => setOuvert((o) => !o)}>
        <Avatar cle={id} prenom={prenom} taille="m" />
        <span className="txt"><b>{prenom} {nom}</b><small>{role}</small></span>
        <Icone n="bas" className="chev" />
        <span className="sr">Menu : Mon engagement, Réglages de la maison, Mon espace, Se déconnecter</span>
      </button>
    </div>
  );
}
