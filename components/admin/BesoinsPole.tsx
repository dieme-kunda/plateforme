'use client';
/** Besoins déclarés par les familles, pour un pôle (lot L2b).
 *  Équipe du pôle : le nombre par besoin. Direction du pôle : les noms. Jamais le gouvernement en tant que tel.
 *  Directions de pôle et bureau : les « Autre » proposés à ranger (libellé seulement, jamais le nom). */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { POLES } from '@/lib/donnees';
import { Ico, messageErreur, type R } from './outils';

export default function BesoinsPole({ pole }: { pole: string }) {
  const sb = createClient();
  const [v, setV] = useState<R | null>(null);
  const [ferme, setFerme] = useState(false);
  const [rang, setRang] = useState<Record<string, { poles: string[]; libelle: string; vers: string }>>({});
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('besoins_du_pole', { p_pole: pole });
    if (error) { setFerme(true); return; }
    setV(data as R);
  }, [sb, pole]);
  useEffect(() => { charger(); }, [charger]);
  if (ferme || !v) return null;
  const compte = (v.compte as R[]) ?? [];
  const liste = (v.liste as R[]) ?? [];
  const aRanger = (v.a_ranger as R[]) ?? [];
  if (!v.equipe && !aRanger.length) return null;
  const etat = (c: string) => rang[c] ?? { poles: [pole], libelle: '', vers: '' };
  const majRang = (c: string, x: Partial<{ poles: string[]; libelle: string; vers: string }>) => setRang((r) => ({ ...r, [c]: { ...etat(c), ...x } }));
  const agir = async (c: string, quoi: 'valider' | 'ecarter' | 'fusionner') => {
    const e = etat(c);
    const { error } = quoi === 'valider' ? await sb.rpc('valider_besoin', { p_code: c, p_libelle: e.libelle || null, p_poles: e.poles })
      : quoi === 'ecarter' ? await sb.rpc('ecarter_besoin', { p_code: c }) : await sb.rpc('fusionner_besoin', { p_code: c, p_vers: e.vers });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(quoi === 'valider' ? 'Ajouté à la liste des besoins.' : quoi === 'ecarter' ? 'Écarté.' : 'Rangé.'); charger();
  };
  return (
    <section className="ad-pile" aria-labelledby={`t-besoins-${pole}`}>
      <h2 id={`t-besoins-${pole}`} className="ad-h2">Ce que les familles ont demandé</h2>
      {v.equipe && (<>
        <p className="small" style={{ margin: 0 }}><Ico n="cadenas" taille={20} /> Besoins cochés par les familles dans leur profil. Ils servent à leur envoyer les bonnes ressources (« Envoyer aux personnes concernées »). Jamais visibles du gouvernement ni du répertoire.</p>
        {!compte.length ? <p className="muted">Aucun besoin concerne ce pôle pour le moment.</p> : (
          <div className="ad-chiffres">{compte.map((x) => <div key={x.code} className="ad-chiffre"><b>{x.n}</b><span>{x.libelle}</span></div>)}</div>)}
        {v.noms && liste.length > 0 && (
          <details className="panneau"><summary><b>Les familles ({liste.length})</b> <span className="small muted">visible par la direction du pôle</span></summary>
            <ul className="ad-liste" style={{ marginTop: 10 }}>{liste.map((l) => (
              <li key={l.profil_id} className="ad-item"><div className="ad-item-txt"><b>{[l.prenom, l.nom].filter(Boolean).join(' ')}</b>
                <span>{(l.besoins as string[]).join(', ')}{l.ville ? ` · ${l.ville}` : ''}</span></div></li>))}</ul>
          </details>)}
      </>)}
      {aRanger.length > 0 && (
        <div className="panneau ad-pile">
          <h3 className="ad-h2" style={{ margin: 0 }}>« Autre » proposés par les familles ({aRanger.length})</h3>
          <p className="small" style={{ margin: 0 }}>Le texte seulement, jamais le nom. Ajoutez-le à la liste (en choisissant les pôles concernés), rangez-le dans un besoin existant, ou écartez-le.</p>
          <ul className="ad-liste">{aRanger.map((x) => {
            const e = etat(x.code);
            return (
              <li key={x.code} className="ad-item" style={{ display: 'grid', gap: 8 }}>
                <b>« {x.libelle} »{x.nb > 1 ? ` · ${x.nb} fois` : ''}</b>
                <label className="champ"><span>Libellé (facultatif)</span><input className="input" value={e.libelle} maxLength={80} placeholder={x.libelle} onChange={(ev) => majRang(x.code, { libelle: ev.target.value })} /></label>
                <div className="puces" role="group" aria-label="Pôles concernés">{POLES.map((p) => (
                  <button key={p.id} type="button" className="puce-choix" aria-pressed={e.poles.includes(p.id)}
                    onClick={() => majRang(x.code, { poles: e.poles.includes(p.id) ? e.poles.filter((y) => y !== p.id) : [...e.poles, p.id] })}>{p.nom.split(' ')[0]}</button>))}</div>
                <div className="ad-item-actions" style={{ flexWrap: 'wrap' }}>
                  <button className="btn sm" disabled={!e.poles.length} onClick={() => agir(x.code, 'valider')}>Ajouter à la liste</button>
                  <select className="input" style={{ maxWidth: 240 }} value={e.vers} onChange={(ev) => majRang(x.code, { vers: ev.target.value })} aria-label="Ranger dans">
                    <option value="">Ranger dans…</option>{((v.choix as R[]) ?? []).map((c) => <option key={c.code} value={c.code}>{c.libelle}</option>)}</select>
                  <button className="btn o sm" disabled={!e.vers} onClick={() => agir(x.code, 'fusionner')}>Ranger</button>
                  <button className="btn o sm" onClick={() => agir(x.code, 'ecarter')}>Écarter</button>
                </div>
              </li>);
          })}</ul>
        </div>)}
    </section>
  );
}
