'use client';
// Petits champs des feuilles de la fiche : pilules de choix (un toucher), interrupteur, zone de texte avec dictée vocale,
// titre de champ, récapitulatif « En enregistrant : … ». Cibles de 44 px au moins, focus visible, une icône + un mot.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Icone from '@/components/bo/commun/Icone';

export function Zone({ titre, aide, children, id, className }: { titre?: ReactNode; aide?: ReactNode; children: ReactNode; id?: string; className?: string }) {
  return (
    <div className={`fd-zone${className ? ` ${className}` : ''}`} role={titre ? 'group' : undefined} aria-labelledby={titre && id ? id : undefined}>
      {titre && <div className="fd-champ-titre" id={id}>{titre}{aide && <span className="bo-meta">{aide}</span>}</div>}
      {children}
    </div>
  );
}

export type Choix<T extends string> = { v: T; mot: ReactNode; icone?: string; desactive?: boolean };

/** Un groupe de pilules : un seul choix (aria-pressed). `trois` : trois grandes pilules sur une ligne (L'appel). */
export function Pilules<T extends string>({ choix, valeur, changer, etiquette, trois, variante, multiple }: {
  choix: Choix<T>[]; valeur: T | T[] | null | undefined; changer: (v: T) => void; etiquette: string; trois?: boolean;
  variante?: (v: T) => string | undefined; multiple?: boolean;
}) {
  const on = (v: T) => (Array.isArray(valeur) ? valeur.includes(v) : valeur === v);
  return (
    <div className={`fd-pilules${trois ? ' trois' : ''}`} role="group" aria-label={etiquette}>
      {choix.map((c) => (
        <button key={c.v} type="button" className={`fd-pil${variante?.(c.v) ? ` ${variante(c.v)}` : ''}`} aria-pressed={on(c.v)} disabled={c.desactive}
          onClick={() => changer(c.v)} data-multiple={multiple ? '' : undefined}>
          {on(c.v) ? <Icone n="coche" /> : c.icone ? <Icone n={c.icone} /> : null}{c.mot}
        </button>
      ))}
    </div>
  );
}

export function Interrupteur({ on, changer, etiquette, children }: { on: boolean; changer: (v: boolean) => void; etiquette: string; children?: ReactNode }) {
  return (
    <label className="fd-inter">
      <span className="txt">{children ?? etiquette}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={children ? undefined : etiquette} className="fd-inter-b" onClick={() => changer(!on)}>
        <span aria-hidden="true" />
      </button>
    </label>
  );
}

type Reco = { start: () => void; stop: () => void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; lang: string; interimResults: boolean; continuous: boolean };

/** Zone de texte avec un bouton micro (dictée du navigateur, si elle existe ; sinon, le micro du clavier du téléphone). */
export function TexteDictee({ valeur, changer, etiquette, lignes = 3, max, placeholder, id: idX, aide }: {
  valeur: string; changer: (v: string) => void; etiquette: string; lignes?: number; max?: number; placeholder?: string; id?: string; aide?: ReactNode;
}) {
  const auto = useId(); const id = idX ?? auto;
  const [ecoute, setEcoute] = useState(false);
  const [dispo, setDispo] = useState(false);
  const reco = useRef<Reco | null>(null);
  const val = useRef(valeur); val.current = valeur;
  useEffect(() => { setDispo(typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)); }, []);
  useEffect(() => () => reco.current?.stop(), []);
  const dicter = () => {
    if (ecoute) { reco.current?.stop(); return; }
    const C = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!C) return;
    const r: Reco = new C(); r.lang = 'fr-FR'; r.interimResults = false; r.continuous = false;
    r.onresult = (e: any) => { const t = Array.from(e.results as ArrayLike<any>).map((x: any) => x[0].transcript).join(' ').trim();
      if (t) changer(`${val.current ? `${val.current.trim()} ` : ''}${t.charAt(0).toUpperCase()}${t.slice(1)}`.slice(0, max ?? 2000)); };
    r.onend = () => setEcoute(false); r.onerror = () => setEcoute(false);
    reco.current = r; setEcoute(true); r.start();
  };
  return (
    <div className="fd-dictee">
      {dispo && (
        <button type="button" className={`fd-micro${ecoute ? ' on' : ''}`} onClick={dicter} aria-pressed={ecoute} aria-label={ecoute ? 'Arrêter la dictée' : 'Dicter'}>
          <Icone n="micro" />
        </button>
      )}
      <div className="fd-dictee-champ">
        <label htmlFor={id} className="bo-sr">{etiquette}</label>
        <textarea id={id} className="fd-texte" rows={lignes} value={valeur} maxLength={max} placeholder={placeholder} onChange={(e) => changer(e.target.value)} />
        {aide && <p className="bo-meta">{aide}</p>}
      </div>
    </div>
  );
}

export function Recap({ children, ton = 'riz' }: { children: ReactNode; ton?: 'riz' | 'mil' | 'lat' }) {
  return <p className={`fd-recap ${ton}`}><Icone n={ton === 'riz' ? 'coche' : 'alerte'} /><span>{children}</span></p>;
}

export function Erreur({ texte }: { texte: string }) {
  if (!texte) return null;
  return <p className="fd-erreur" role="alert"><Icone n="alerte" />{texte}</p>;
}

/** Choisir un jour et une heure (« Autre ») : jamais entre 21 h et 8 h. */
export function JourHeure({ jour, heure, changer, min, etiquette }: { jour: string; heure: string; changer: (j: string, h: string) => void; min?: string; etiquette: string }) {
  const id = useId();
  const heures = ['08:30', '09:00', '10:00', '11:00', '12:00', '12:30', '14:00', '15:00', '16:00', '17:00', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30'];
  return (
    <div className="fd-jourheure" role="group" aria-label={etiquette}>
      <label htmlFor={`${id}-j`}><span className="bo-meta">Jour</span>
        <input id={`${id}-j`} type="date" className="fd-input" value={jour} min={min} onChange={(e) => changer(e.target.value, heure)} /></label>
      <label htmlFor={`${id}-h`}><span className="bo-meta">Heure</span>
        <select id={`${id}-h`} className="fd-input" value={heure} onChange={(e) => changer(jour, e.target.value)}>
          {heures.map((h) => <option key={h} value={h}>{h.replace(':', ' h ').replace(' h 00', ' h')}</option>)}
        </select></label>
    </div>
  );
}
