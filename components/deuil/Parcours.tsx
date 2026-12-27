'use client';
/**
 * Parcours « Deuil » par étapes (back-office) : chaque question se coche et reçoit sa réponse ; « Noter » l'enregistre
 * et remplit d'office le dossier, le calendrier et le brouillon de l'avis (deuil_repondre). Aucune IA : des modèles.
 */
import { useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { Ico } from '@/components/admin/outils';
import { ETAPES } from '@/lib/deuil';
import { msg, type R } from './commun';

/**
 * Réponses tapées mais pas encore notées : gardées en mémoire de l'onglet, pour qu'un changement d'étape ou d'onglet pendant
 * l'appel ne les efface pas (vérif. L5). Rien n'est écrit dans le navigateur ; elles disparaissent une fois notées.
 */
const brouillons = new Map<string, { coche: boolean; val: string }>();

/** Valeur déjà connue pour une question : sa réponse, sinon le champ qu'elle remplit (ex. la salle des 40 jours proposée). */
function valeurConnue(q: R, d: R, dates: R[]): string {
  if (q.reponse != null && q.reponse !== '') return String(q.reponse);
  const c = String(q.cible ?? '');
  if (c.startsWith('dossier.')) {
    const v = d[c.slice(8)];
    if (typeof v === 'boolean') return v ? 'oui' : 'non';
    return v == null ? '' : String(v);
  }
  if (c.startsWith('date.')) {
    const [, nat, champ] = c.split('.');
    const x = dates.find((y) => y.nature === nat);
    const v = x?.[champ];
    return v == null ? '' : String(v);
  }
  return '';
}

export default function Parcours({ dossier, recharger, ouvrir, blocs }: { dossier: R; recharger: () => void; ouvrir: (onglet: string) => void; blocs?: Record<string, React.ReactNode> }) {
  const d = dossier.dossier as R;
  const inh = d.inhumation as string | null;
  const questions = useMemo(() => ((dossier.questions as R[]) ?? []).filter((q) => !q.condition || !inh || inh === 'a_decider' || q.condition === inh), [dossier.questions, inh]);
  const [ouverte, setOuverte] = useState<string>(() => ETAPES.find((e) => questions.some((q) => q.etape === e.k && !q.coche))?.k ?? 'joindre');
  return (
    <div className="dl-parcours">
      <p className="small dl-note">Pendant l’appel, cochez chaque question posée et notez la réponse. Les réponses remplissent le dossier, le calendrier et le brouillon de l’avis. Rien n’est envoyé à la famille ni aux membres sans votre geste.</p>
      <ol className="dl-etapes">
        {ETAPES.map((e, i) => {
          const qs = questions.filter((q) => q.etape === e.k);
          const faites = qs.filter((q) => q.coche).length;
          const ouv = ouverte === e.k;
          return (
            <li key={e.k} className={`dl-etape${ouv ? ' ouverte' : ''}${qs.length && faites === qs.length ? ' finie' : ''}`}>
              <h3 className="dl-etape-h">
                <button type="button" className="dl-etape-tete" aria-expanded={ouv} aria-controls={`dl-et-${e.k}`} onClick={() => setOuverte(ouv ? '' : e.k)}>
                  <span className="dl-etape-num" aria-hidden="true">{qs.length && faites === qs.length ? <Ico n="ok" taille={18} /> : i + 1}</span>
                  <span className="dl-etape-txt"><b>{e.titre}</b><small>{qs.length ? `${faites} sur ${qs.length} posée${faites > 1 ? 's' : ''}` : 'Rien à poser ici'} · {e.aide}</small></span>
                  <Ico n="bas" taille={20} className="dl-etape-fleche" />
                </button>
              </h3>
              {ouv && (
                <div id={`dl-et-${e.k}`} className="dl-etape-corps">
                  {blocs?.[e.k]}
                  {qs.map((q) => <Question key={q.cle} q={q} dossierId={dossier.id} initiale={valeurConnue(q, d, dossier.dates ?? [])} fait={recharger} />)}
                  {e.k === 'argent' && <button type="button" className="lien" onClick={() => ouvrir('argent')}>Ouvrir les caisses et les listes par nom de famille</button>}
                  {e.k === 'diffusion' && <button type="button" className="lien" onClick={() => ouvrir('avis')}>Préparer l’avis et le faire valider</button>}
                  {e.k === 'joindre' && <button type="button" className="lien" onClick={() => ouvrir('appels')}>Ouvrir la liste des personnes à appeler</button>}
                  {e.k === 'apres' && <button type="button" className="lien" onClick={() => ouvrir('trace')}>Papiers, trace et bilan du deuil</button>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Question({ q, dossierId, initiale, fait }: { q: R; dossierId: string; initiale: string; fait: () => void }) {
  const sb = createClient();
  const cleB = `${dossierId}:${q.cle}`;
  const [coche, setCocheEtat] = useState<boolean>(() => brouillons.get(cleB)?.coche ?? !!q.coche);
  const [val, setValEtat] = useState(() => brouillons.get(cleB)?.val ?? initiale);
  const garder = (c: boolean, v: string) => { if (c === !!q.coche && v === initiale) brouillons.delete(cleB); else brouillons.set(cleB, { coche: c, val: v }); };
  const setCoche = (c: boolean) => { setCocheEtat(c); garder(c, val); };
  const setVal = (v: string) => { setValEtat(v); garder(coche, v); };
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const change = coche !== !!q.coche || val !== initiale;
  const id = `dlq-${q.cle.replace(/\W/g, '-')}`;
  const noter = async (c = coche, v = val) => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('deuil_repondre', { p_dossier: dossierId, p_cle: q.cle, p_coche: c, p_reponse: v || null });
    setEnvoi(false);
    if (error) { setErr(msg(error)); return; }
    brouillons.delete(cleB);
    toast('Réponse notée.'); fait();
  };
  const choix = (q.type === 'oui_non' ? [['oui', 'Oui'], ['non', 'Non']] : (q.choix as [string, string][])) ?? [];
  return (
    <div className={`dl-q${q.coche ? ' posee' : ''}`}>
      <label className="dl-q-coche">
        <input type="checkbox" checked={coche} onChange={(e) => setCoche(e.target.checked)} aria-describedby={q.aide ? `${id}-aide` : undefined} />
        <span><b id={`${id}-l`}>{q.libelle}</b>{q.condition && <span className="etq">{q.condition === 'pays' ? 'Si au pays' : 'Si ici'}</span>}
          {q.aide && <small id={`${id}-aide`}>{q.aide}</small>}</span>
      </label>
      <div className="dl-q-rep">
        {q.type === 'texte' && <textarea id={id} className="input" rows={val.length > 70 ? 3 : 1} value={val} maxLength={1000} aria-labelledby={`${id}-l`} placeholder="Réponse de la famille" onChange={(e) => setVal(e.target.value)} />}
        {q.type === 'date' && <input id={id} type="date" className="input" value={val} aria-labelledby={`${id}-l`} onChange={(e) => setVal(e.target.value)} />}
        {q.type === 'heure' && <input id={id} type="time" className="input" value={val.slice(0, 5)} aria-labelledby={`${id}-l`} onChange={(e) => setVal(e.target.value)} />}
        {(q.type === 'oui_non' || q.type === 'choix') && (
          <div className="puces" role="group" aria-labelledby={`${id}-l`}>
            {choix.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={val === k} onClick={() => { setValEtat(k); setCocheEtat(true); garder(true, k); }}>{l}</button>)}
          </div>
        )}
        <span className="dl-q-actions">
          <button type="button" className="btn sm" disabled={envoi || !change} onClick={() => noter()}>{envoi ? 'Enregistrement…' : 'Noter'}</button>
          {change ? <small className="muted">Pas encore noté</small> : q.le && <small className="muted">Noté{q.par ? ` par ${q.par}` : ''}</small>}
        </span>
        {err && <p className="erreur" role="alert">{err}</p>}
      </div>
    </div>
  );
}
