'use client';
// L'appel : le script de la fiche (ce qu'on dit, ce qu'on vérifie, ce qu'on note, ce qu'on ne demande jamais) et la feuille
// d'appel juste dessous (ScriptAppel et FeuilleAppel ensemble, § 4). « Joint » : trois lignes de compte rendu, les papiers à
// demander, la prochaine étape. « Pas de réponse » : la famille lit qu'on a essayé ; la promesse n'est pas tenue.
import { useState } from 'react';
import { noterAppel, phraseErreur } from '@/lib/moteur/api';
import { remplir } from '@/lib/moteur/composer';
import type { Aide, FicheEquipe, Prochaine } from '@/lib/moteur/types';
import TexteSur from '../TexteSur';
import { ChampsProchaine, MentionRelecture, prochaineFinale, prochainePrete } from './commun';
import type { CtxMoteur } from './FicheMoteur';

export default function ScriptAppel({ ctx, aide, fiche }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe }) {
  const a = fiche.appel ?? {};
  const v = ctx.valeurs(aide);
  const [joint, setJoint] = useState<boolean | null>(null);
  const [cr, setCr] = useState({ dit: '', vous_faites: '', nous_faisons: '' });
  const [lignes, setLignes] = useState<string[]>([]);
  const [prochaine, setProchaine] = useState<Partial<Prochaine>>({ qui: 'nous' });
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const dossier = (fiche.dossier ?? []).filter((l) => l.va !== 'aucun');
  const envoyer = async () => {
    setErr('');
    if (joint && (!cr.dit.trim() || !cr.vous_faites.trim() || !cr.nous_faisons.trim())) { setErr('Remplissez les trois lignes du compte rendu.'); return; }
    if (joint && !prochainePrete(prochaine)) { setErr('La prochaine étape est obligatoire : quoi, qui, et pour quand.'); return; }
    setEnvoi(true);
    const r = await noterAppel(ctx.sb, aide.id, !!joint, joint ? { dit: cr.dit.trim(), vous_faites: cr.vous_faites.trim(), nous_faisons: cr.nous_faisons.trim() } : null, joint ? lignes : [], joint && prochainePrete(prochaine) ? prochaineFinale(prochaine) : null);
    setEnvoi(false);
    if (r.error) { setErr(phraseErreur(r.error)); return; }
    ctx.fait(r.data?.differe ? 'Votre compte rendu partira à 8 h.' : joint ? `Le compte rendu est envoyé à ${ctx.prenom}.` : `${ctx.prenom} lit que vous avez essayé d’appeler.`);
  };
  return (
    <div className="mt" data-appel>
      {!!a.dit?.length && <div className="mt-lecture" data-script><p className="mt-lab">Ce que vous dites</p>{a.dit.map((t, i) => <TexteSur key={i} texte={remplir(t, v).texte} />)}</div>}
      {!!a.verifie?.length && <div><p className="mt-lab">Ce que vous vérifiez</p><ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 4 }}>{a.verifie.map((t, i) => <li key={i}><TexteSur texte={t} comme="span" /></li>)}</ul></div>}
      {!!a.note?.length && <div><p className="mt-lab">Ce que vous notez</p>{a.note.map((t, i) => <TexteSur key={i} texte={t} />)}</div>}
      {!!a.jamais?.length && <details className="mt-action"><summary>Ce qu’on ne demande jamais</summary><div><ul style={{ margin: 0, paddingLeft: 20 }}>{a.jamais.map((t, i) => <li key={i}><TexteSur texte={t} comme="span" /></li>)}</ul></div></details>}
      <h4 className="mt-titre" style={{ fontSize: 21 }}>Vous avez eu {ctx.prenom} ?</h4>
      <div className="mt-pilules"><button type="button" aria-pressed={joint === true} onClick={() => setJoint(true)}>Oui</button><button type="button" aria-pressed={joint === false} onClick={() => setJoint(false)}>Pas de réponse</button></div>
      {joint && <>
        <label className="mt-lab" htmlFor="cr-dit">Ce qu’on s’est dit</label><textarea id="cr-dit" className="mt-champ" rows={3} maxLength={600} value={cr.dit} onChange={(e) => setCr({ ...cr, dit: e.target.value })} />
        <label className="mt-lab" htmlFor="cr-vf">Ce que vous faites (pour {ctx.prenom})</label><textarea id="cr-vf" className="mt-champ" rows={2} maxLength={600} value={cr.vous_faites} onChange={(e) => setCr({ ...cr, vous_faites: e.target.value })} />
        <label className="mt-lab" htmlFor="cr-nf">Ce que nous faisons</label><textarea id="cr-nf" className="mt-champ" rows={2} maxLength={600} value={cr.nous_faisons} onChange={(e) => setCr({ ...cr, nous_faisons: e.target.value })} />
        {dossier.length > 0 && <div><p className="mt-lab">Les papiers à préparer (la liste part avec le compte rendu)</p>
          {dossier.map((l) => (
            <label key={l.id} className={`mt-coche${l.attente_relecture ? ' gris' : ''}`}>
              <input type="checkbox" disabled={!!l.attente_relecture} checked={lignes.includes(l.id)} onChange={(e) => setLignes((x) => (e.target.checked ? [...x, l.id] : x.filter((y) => y !== l.id)))} />
              <span><b>{l.nom}</b><span className="txt">{l.va === 'S' ? 'Donné directement au service' : 'Envoyé au coffre'}{l.obligatoire ? ' · obligatoire' : ''}</span>{l.attente_relecture && <MentionRelecture />}</span>
            </label>))}</div>}
        <ChampsProchaine valeur={prochaine} changer={setProchaine} prenom={ctx.prenom} />
      </>}
      {joint !== null && <button type="button" className="btn" disabled={envoi} onClick={envoyer}>{joint ? `Envoyer le compte rendu à ${ctx.prenom}` : 'Noter « Pas de réponse »'}</button>}
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
