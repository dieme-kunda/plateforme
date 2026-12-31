'use client';
// Répondre en cochant (C5) : seulement les réponses prêtes de CETTE aide, écrites par la maison et relues par le pôle. Cocher compose
// le message tout seul ; l'aperçu montre le texte tel que la famille le lira. Ordre fixe : bonjour, réponses cochées, prochaine
// étape (obligatoire), signature. Une réponse en attente de relecture de l'avocate est grisée et ne se coche pas.
// On peut retoucher le texte ; un lien tapé à la main qui ne vient pas des actions de la fiche affiche un avertissement (m4).
import { useMemo, useState } from 'react';
import { envoyerMessageCompose, phraseErreur } from '@/lib/moteur/api';
import { blocsPrets } from '@/lib/moteur/affichage';
import { champsDe, composerMessage, liensHorsFiche, remplir } from '@/lib/moteur/composer';
import type { Aide, BlocFiche, FicheEquipe, Prochaine } from '@/lib/moteur/types';
import TexteSur from '../TexteSur';
import { ChampsProchaine, MentionRelecture, prochaineFinale, prochainePrete } from './commun';
import type { CtxMoteur } from './FicheMoteur';

const LIBELLES: Record<string, string> = { jour: 'Le jour', heure: 'L’heure', lieu: 'Le lieu', date: 'La date', liste: 'La liste' };
const libelle = (c: string) => LIBELLES[c] ?? c.replace(/^\?/, '').replace(/[._]/g, ' ');

export default function ComposerBlocs({ ctx, aide, fiche, depart }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe; depart?: string | null }) {
  const { cochables, grises, prochaine: blocProchaine } = blocsPrets(fiche);
  const [coches, setCoches] = useState<string[]>([]);
  const [champs, setChamps] = useState<Record<string, Record<string, string>>>({});
  const [prochaine, setProchaine] = useState<Partial<Prochaine>>({ qui: aide.prochaine_qui ?? 'nous', action: '', le: '' });
  const [retouche, setRetouche] = useState<string | null>(depart ?? null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const auto = ctx.valeurs(aide);
  const remplis = (b: BlocFiche) => remplir(b.texte, { ...auto, ...(champs[b.id] ?? {}) });
  const choisis = cochables.filter((b) => coches.includes(b.id));
  const composition = useMemo(() => composerMessage({
    prenom: ctx.prenom, signature: ctx.signature, blocs: choisis.map((b) => ({ texte: remplis(b).texte })),
    prochaine: prochainePrete(prochaine) ? { gabarit: blocProchaine?.texte ?? '{prochaine.action}, {prochaine.le}.', ...prochaineFinale(prochaine) } : null,
  }), [JSON.stringify(coches), JSON.stringify(champs), JSON.stringify(prochaine)]); // eslint-disable-line react-hooks/exhaustive-deps
  const texte = retouche ?? composition.texte;
  const liensFiche = (fiche.actions ?? []).flatMap((a) => [...(a.liens ?? []), ...(a.lien ? [a.lien] : [])]);
  const horsFiche = liensHorsFiche(texte, liensFiche);
  const envoyer = async () => {
    setErr('');
    if (!choisis.length && retouche == null) { setErr('Cochez au moins une réponse, ou retouchez le texte.'); return; }
    if (!prochainePrete(prochaine)) { setErr('La prochaine étape est obligatoire : ce qu’il faut faire, qui le fait, et pour quand.'); return; }
    if (composition.raison && retouche == null) { setErr(composition.raison); return; }
    setEnvoi(true);
    const r = await envoyerMessageCompose(ctx.sb, aide.id, choisis.map((b) => ({ id: b.id, champs: champs[b.id] ?? {} })), prochaineFinale(prochaine), texte);
    setEnvoi(false);
    if (r.error) { setErr(phraseErreur(r.error)); return; }
    setCoches([]); setChamps({}); setRetouche(null);
    ctx.fait(r.data?.differe ? 'Votre réponse partira à 8 h, avec tout ce qu’elle fait avancer.' : `Envoyé à ${ctx.prenom}.`);
  };
  return (
    <div className="mt-grille deux" data-composer>
      <div className="mt">
        <p className="mt-sous" style={{ margin: 0 }}>Seulement les réponses de cette aide. Écrites par la maison, relues par le pôle.</p>
        <div>
          {cochables.map((b) => {
            const on = coches.includes(b.id);
            const aRemplir = champsDe(b.texte).filter((c) => !(c in auto) || !auto[c]);
            return (
              <div key={b.id} className="mt-coche" data-bloc={b.id}>
                <input type="checkbox" id={`bl-${b.id}`} checked={on} onChange={(e) => { setRetouche(null); setCoches((x) => (e.target.checked ? [...x, b.id] : x.filter((y) => y !== b.id))); }} />
                <div>
                  <label htmlFor={`bl-${b.id}`}><b>{b.titre || b.nom_md || b.famille}</b></label>
                  <TexteSur texte={remplis(b).texte} className="txt" />
                  {on && aRemplir.map((c) => (
                    <label key={c} className="champ">{libelle(c)}<input className="mt-champ" value={champs[b.id]?.[c] ?? ''} onChange={(e) => { setRetouche(null); setChamps((x) => ({ ...x, [b.id]: { ...(x[b.id] ?? {}), [c]: e.target.value } })); }} /></label>))}
                </div>
              </div>);
          })}
          {grises.map((b) => (
            <div key={b.id} className="mt-coche gris" data-bloc-gris={b.id}>
              <input type="checkbox" disabled aria-label={`${b.titre ?? b.famille} : en attente de relecture`} />
              <div><b>{b.titre || b.nom_md || b.famille}</b><MentionRelecture /></div>
            </div>))}
        </div>
        <ChampsProchaine valeur={prochaine} changer={(p) => { setRetouche(null); setProchaine(p); }} prenom={ctx.prenom} />
      </div>
      <div className="mt">
        <p className="mt-lab">Tel que {ctx.prenom} le lira</p>
        {retouche == null ? <div className="mt-lecture" data-apercu-message><TexteSur texte={texte} /></div>
          : <textarea className="mt-champ" rows={12} value={retouche} onChange={(e) => setRetouche(e.target.value)} aria-label="Retoucher le message" />}
        <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setRetouche(retouche == null ? composition.texte : null)}>{retouche == null ? 'Retoucher le texte' : 'Revenir au texte composé'}</button>
        {horsFiche.length > 0 && <p className="mt-alerte" data-lien-hors-fiche>Ce lien ne vient pas de la fiche : {horsFiche.join(', ')}. Vérifiez qu’il est officiel avant d’envoyer.</p>}
        {composition.manquants.length > 0 && retouche == null && <p className="mt-note">À compléter : {composition.manquants.map(libelle).join(', ')}.</p>}
        <button type="button" className="btn" disabled={envoi} onClick={envoyer}>Envoyer à {ctx.prenom}</button>
        {err && <p className="mt-erreur" role="alert">{err}</p>}
      </div>
    </div>
  );
}
