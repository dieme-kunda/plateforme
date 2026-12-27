'use client';
/** Lot L5 « Deuil » : petits outils partagés (back-office et espace membre). */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { messageErreur } from '@/components/admin/outils';
import { MENTION_ANCIENS, type Section } from '@/lib/deuil';

export type R = Record<string, any>;

/** La base n'a pas encore le lot (fonction absente) : l'écran le dit au lieu de casser. */
export const absente = (e: any) => !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01');
/** Message lisible : les refus de la base sont déjà en français (raise exception). */
export const msg = (e: any) => (e?.code === 'P0001' && e.message ? e.message : messageErreur(e));

/** Appel d'une fonction de lecture, rechargeable. */
export function useLecture<T = R>(fn: string, args: R | null, actif = true) {
  const sb = createClient();
  const [data, setData] = useState<T | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [indispo, setIndispo] = useState(false);
  const cle = JSON.stringify(args);
  const charger = useCallback(async () => {
    if (!actif || args === null) return;
    const { data: d, error } = await sb.rpc(fn, args);
    if (absente(error)) { setIndispo(true); setData(null); return; }
    if (error) { setErr(msg(error)); setData(null); return; }
    setErr(''); setData((d as T) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, fn, cle, actif]);
  useEffect(() => { charger(); }, [charger]);
  return { data, err, indispo, charger };
}

/** Le récit ou le guide, présenté avec soin, avec la mention « à relire avec les anciens ». */
export function TexteRecit({ sections, titre, chapo, niveau = 2 }: { sections: Section[]; titre?: string; chapo?: string; niveau?: 2 | 3 }) {
  const H = (niveau === 2 ? 'h2' : 'h3') as 'h2' | 'h3';
  return (
    <article className="dl-recit">
      {titre && <h2 className="dl-recit-titre">{titre}</h2>}
      {chapo && <p className="dl-recit-chapo">{chapo}</p>}
      <p className="dl-anciens"><b>À relire avec les anciens.</b> {MENTION_ANCIENS.replace(/^.*?\. À relire avec les anciens : /, '')}</p>
      {sections.map((s) => (
        <section key={s.k} className="dl-recit-section" aria-labelledby={`dl-r-${s.k}`}>
          <H id={`dl-r-${s.k}`}>{s.titre}</H>
          {s.blocs.map((b, i) => b.p ? <p key={i}>{b.p}</p> : b.liste ? (
            b.numerote
              ? <ol key={i}>{b.liste.map(([t, x]) => <li key={t}><b>{t}</b>{x ? <> : {x}</> : null}</li>)}</ol>
              : <ul key={i}>{b.liste.map(([t, x]) => <li key={t}><b>{t}</b>{x ? (/^[a-zà-ÿ]/.test(x) ? <> {x}</> : <>. {x}</>) : null}</li>)}</ul>
          ) : null)}
        </section>
      ))}
      <p className="dl-recit-pied">{MENTION_ANCIENS}</p>
    </article>
  );
}

/** Interrupteur accessible (case à cocher stylée). */
export function Bascule({ coche, changer, children, aide, desactive }: { coche: boolean; changer: (v: boolean) => void; children: React.ReactNode; aide?: string; desactive?: boolean }) {
  return (
    <label className={`dl-bascule${desactive ? ' inactif' : ''}`}>
      <input type="checkbox" checked={coche} onChange={(e) => changer(e.target.checked)} disabled={desactive} />
      <span className="dl-bascule-txt"><span>{children}</span>{aide && <small>{aide}</small>}</span>
    </label>
  );
}

/** Texte de l'avis, paragraphe par paragraphe. */
export function TexteAvis({ texte, titre }: { texte?: string | null; titre?: string }) {
  if (!texte) return null;
  return (
    <div className="dl-avis-texte">
      {titre && <p className="dl-avis-titre">{titre}</p>}
      {String(texte).split(/\n{2,}/).map((p, i) => <p key={i} className={/^Le deuil se respecte|^Quand vous venez/.test(p) ? 'dl-rappel' : /^Mise à jour/.test(p) ? 'dl-majp' : undefined}>{p}</p>)}
    </div>
  );
}
