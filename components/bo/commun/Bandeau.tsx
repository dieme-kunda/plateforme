'use client';
// Bandeau « Fait · Annuler » (04-REDACTION § 1.6) : confirme une action d'une ligne, avec « Annuler » pendant quelques
// secondes. Annoncé aux lecteurs d'écran (role=status). Le bandeau reste tant que le pointeur ou le focus est dessus.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import Icone from './Icone';

type Bandeau = { id: number; texte: string; annuler?: () => void | Promise<void> };
type Api = { montrer: (texte: string, annuler?: () => void | Promise<void>, duree?: number) => void; fermer: () => void };
const BandeauCtx = createContext<Api | null>(null);

/** Le bandeau seul (affichage contrôlé). `duree` en ms (7 s par défaut ; 0 = reste affiché). */
export function BandeauFait({ texte, annuler, fermer, duree = 7000 }: { texte: string; annuler?: () => void | Promise<void>; fermer: () => void; duree?: number }) {
  const [garde, setGarde] = useState(false);
  const fermerRef = useRef(fermer); fermerRef.current = fermer;
  useEffect(() => {
    if (!duree || garde) return;
    const t = setTimeout(() => fermerRef.current(), duree);
    return () => clearTimeout(t);
  }, [duree, garde, texte]);
  return (
    <div className="bo-bandeau" onMouseEnter={() => setGarde(true)} onMouseLeave={() => setGarde(false)} onFocus={() => setGarde(true)} onBlur={() => setGarde(false)}>
      <Icone n="coche" />
      <span className="txt">{texte}</span>
      {annuler && <button type="button" className="bo-annuler" onClick={async () => { await annuler(); fermerRef.current(); }}>Annuler</button>}
    </div>
  );
}

/** À poser une fois (la coquille le fait) ; ensuite `const { montrer } = useBandeau(); montrer('Fait.', annuler)`. */
export function FournisseurBandeau({ children }: { children: ReactNode }) {
  const [b, setB] = useState<Bandeau & { duree?: number } | null>(null);
  const n = useRef(0);
  const montrer = useCallback((texte: string, annuler?: () => void | Promise<void>, duree?: number) => setB({ id: ++n.current, texte, annuler, duree }), []);
  const fermer = useCallback(() => setB(null), []);
  const api = useRef<Api>({ montrer, fermer }).current;
  return (
    <BandeauCtx.Provider value={api}>
      {children}
      <div className="bo-bandeau-zone" role="status" aria-live="polite">
        {b && <BandeauFait key={b.id} texte={b.texte} annuler={b.annuler} duree={b.duree} fermer={fermer} />}
      </div>
    </BandeauCtx.Provider>
  );
}

/** Hors fournisseur (page de test, écran isolé), `montrer` ne fait rien plutôt que de planter. */
export function useBandeau(): Api {
  return useContext(BandeauCtx) ?? { montrer: () => {}, fermer: () => {} };
}
