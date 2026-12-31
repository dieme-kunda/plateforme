'use client';
// Répondre en cochant (C5) : seulement les réponses prêtes de CETTE aide, écrites par la maison et relues par le pôle. Cocher compose
// le message tout seul ; l'aperçu montre le texte tel que la famille le lira. Ordre fixe : bonjour, réponses cochées, prochaine
// étape (obligatoire), signature. Une réponse en attente de relecture de l'avocate est grisée et ne se coche pas.
// On peut retoucher le texte ; un lien tapé à la main qui ne vient pas des actions de la fiche affiche un avertissement (m4).
import { useMemo, useState } from 'react';
import { envoyerMessageCompose, phraseErreur, type Preuve } from '@/lib/moteur/api';
import { blocsPrets } from '@/lib/moteur/affichage';
import { champsDe, composerMessage, liensHorsFiche, remplir } from '@/lib/moteur/composer';
import type { Aide, BlocFiche, FicheEquipe, Prochaine } from '@/lib/moteur/types';
import TexteSur from '../TexteSur';
import { nomAffiche } from '@/lib/moteur/pieces';
import { ChampsProchaine, MentionRelecture, prochaineFinale, prochainePrete } from './commun';
import type { CtxMoteur } from './FicheMoteur';

const LIBELLES: Record<string, string> = { jour: 'Le jour', heure: 'L’heure', lieu: 'Le lieu', date: 'La date', liste: 'La liste' };
/** Nom d'une réponse prête sans titre : le mot de sa famille (vocabulaire de l'écran, pas un texte d'aide). */
const FAMILLES: Record<string, string> = { il_vous_manque: 'Il vous manque', voici_le_lien: 'Voici le lien', rendez_vous: 'Rendez-vous', c_est_fait: 'C’est fait',
  rappel: 'Rappel', info: 'Information', alerte: 'Attention', relais: 'Relais', trouve: 'Nous avons trouvé', premier_contact: 'Premier contact' };
const nomBloc = (b: BlocFiche) => b.titre || b.nom_md || FAMILLES[b.famille] || b.famille;
const libelle = (c: string) => LIBELLES[c] ?? c.replace(/^\?/, '').replace(/[._]/g, ' ');

export default function ComposerBlocs({ ctx, aide, fiche, depart }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe; depart?: string | null }) {
  const { cochables, grises, prochaine: blocProchaine } = blocsPrets(fiche);
  const [coches, setCoches] = useState<string[]>([]);
  const [champs, setChamps] = useState<Record<string, Record<string, string>>>({});
  const [prochaine, setProchaine] = useState<Partial<Prochaine>>({ qui: aide.prochaine_qui ?? 'nous', action: '', le: '' });
  const [retouche, setRetouche] = useState<string | null>(depart ?? null);
  // « Il vous manque » : les lignes du dossier à demander (p_lignes) ; « C'est fait » : la preuve de l'étape (p_preuve)
  const [lignes, setLignes] = useState<string[]>([]);
  const [preuve, setPreuve] = useState<string>('');
  const dossierFiche = (fiche.dossier ?? []).filter((l) => l.va !== 'aucun' && !l.attente_relecture);
  const recues = ctx.e.dossier.filter((l) => l.aide_id === aide.id && (l.etat === 'recue' || l.etat === 'faite_famille'));
  const piecesAide = (ctx.e.pieces ?? []).filter((x) => x.aide_id === aide.id && !x.remplacee);
  const preuves: [string, string, Preuve][] = [
    ...recues.map((l) => [`ligne:${l.ligne_id}`, `Papier reçu : ${l.nom}`, { type: 'ligne', ligne: l.ligne_id }] as [string, string, Preuve]),
    ...piecesAide.map((x) => [`piece:${x.id}`, `Pièce jointe : ${nomAffiche(x)}`, { type: 'piece', ref: x.id }] as [string, string, Preuve]),
  ];
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const auto = { ...ctx.valeurs(aide), ...(lignes.length ? { lignes_manquantes: dossierFiche.filter((l) => lignes.includes(l.id)).map((l) => l.nom.charAt(0).toLowerCase() + l.nom.slice(1)).join(', ') } : {}) };
  const texteBloc = (b: BlocFiche) => (ctx.e.nuit && b.texte_nuit) || b.texte;
  const remplis = (b: BlocFiche) => remplir(texteBloc(b), { ...auto, ...(champs[b.id] ?? {}) });
  const choisis = cochables.filter((b) => coches.includes(b.id));
  // Les champs du bloc « Prochaine étape » autres que prochaine.* (par exemple l'heure) se remplissent ici
  const gabaritProchaine = blocProchaine ? texteBloc(blocProchaine) : null;
  const champsProchaine = champsDe(gabaritProchaine).filter((c) => !c.startsWith('prochaine.') && !auto[c]);
  const prochaineGabarit = gabaritProchaine ? remplir(gabaritProchaine, { ...auto, ...(champs.__prochaine ?? {}) }).texte : null;
  const composition = useMemo(() => composerMessage({
    prenom: ctx.prenom, signature: ctx.signature, blocs: choisis.map((b) => ({ texte: remplis(b).texte })),
    prochaine: prochainePrete(prochaine) ? { gabarit: prochaineGabarit ?? '{prochaine.action}, {prochaine.le}.', ...prochaineFinale(prochaine) } : null,
  }), [JSON.stringify(coches), JSON.stringify(champs), JSON.stringify(prochaine)]); // eslint-disable-line react-hooks/exhaustive-deps
  const texte = retouche ?? composition.texte;
  const liensFiche = (fiche.actions ?? []).flatMap((a) => [...(a.liens ?? []), ...(a.lien ? [a.lien] : [])]);
  const horsFiche = liensHorsFiche(texte, liensFiche);
  const manque = choisis.some((b) => b.famille === 'il_vous_manque');
  const preuveDemandee = choisis.some((b) => b.famille === 'c_est_fait' && b.etape);
  const envoyer = async () => {
    setErr('');
    if (manque && !lignes.length) { setErr('« Il vous manque » : cochez les papiers à demander.'); return; }
    if (preuveDemandee && !preuve) { setErr('« C’est fait » : choisissez la preuve (un papier reçu ou une pièce jointe).'); return; }
    if (!choisis.length && retouche == null) { setErr('Cochez au moins une réponse, ou retouchez le texte.'); return; }
    if (!prochainePrete(prochaine)) { setErr('La prochaine étape est obligatoire : ce qu’il faut faire, qui le fait, et pour quand.'); return; }
    if (composition.raison && retouche == null) { setErr(composition.raison); return; }
    setEnvoi(true);
    const r = await envoyerMessageCompose(ctx.sb, aide.id, choisis.map((b) => b.id), texte, prochaineFinale(prochaine), preuveDemandee ? preuves.find(([k]) => k === preuve)?.[2] ?? null : null, manque ? lignes : null);
    setEnvoi(false);
    if (r.error) { setErr(phraseErreur(r.error)); return; }
    setCoches([]); setChamps({}); setRetouche(null); setLignes([]); setPreuve('');
    ctx.fait(r.data?.differe ? 'Votre réponse partira à 8 h, avec tout ce qu’elle fait avancer.' : `Envoyé à ${ctx.prenom}.`);
  };
  return (
    <div className="mt-grille deux" data-composer>
      <div className="mt">
        <p className="mt-sous" style={{ margin: 0 }}>Seulement les réponses de cette aide. Écrites par la maison, relues par le pôle.</p>
        <div>
          {cochables.map((b) => {
            const on = coches.includes(b.id);
            const aRemplir = champsDe(texteBloc(b)).filter((c) => !(c in auto) || !auto[c]);
            return (
              <div key={b.id} className="mt-coche" data-bloc={b.id}>
                <input type="checkbox" id={`bl-${b.id}`} checked={on} onChange={(e) => { setRetouche(null); setCoches((x) => (e.target.checked ? [...x, b.id] : x.filter((y) => y !== b.id))); }} />
                <div>
                  <label htmlFor={`bl-${b.id}`}><b>{nomBloc(b)}</b></label>
                  <TexteSur texte={remplis(b).texte} className="txt" />
                  {on && b.famille === 'il_vous_manque' && <div data-lignes-manque>{dossierFiche.map((l) => (
                    <label key={l.id} className="champ" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={lignes.includes(l.id)} onChange={(e) => { setRetouche(null); setLignes((x) => (e.target.checked ? [...x, l.id] : x.filter((y) => y !== l.id))); }} />{l.nom}</label>))}</div>}
                  {on && b.famille === 'c_est_fait' && b.etape && (preuves.length
                    ? <label className="champ">La preuve<select className="mt-champ" value={preuve} onChange={(e) => setPreuve(e.target.value)}><option value="">Choisir…</option>{preuves.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                    : <p className="mt-note">Pas encore de preuve : un papier reçu ou une pièce jointe par l’équipe. Sans elle, l’étape n’avance pas.</p>)}
                  {on && aRemplir.filter((c) => !(b.famille === 'il_vous_manque' && c === 'lignes_manquantes')).map((c) => (
                    <label key={c} className="champ">{libelle(c)}<input className="mt-champ" value={champs[b.id]?.[c] ?? ''} onChange={(e) => { setRetouche(null); setChamps((x) => ({ ...x, [b.id]: { ...(x[b.id] ?? {}), [c]: e.target.value } })); }} /></label>))}
                </div>
              </div>);
          })}
          {grises.map((b) => (
            <div key={b.id} className="mt-coche gris" data-bloc-gris={b.id}>
              <input type="checkbox" disabled aria-label={`${nomBloc(b)} : en attente de relecture`} />
              <div><b>{nomBloc(b)}</b><MentionRelecture /></div>
            </div>))}
        </div>
        <ChampsProchaine valeur={prochaine} changer={(p) => { setRetouche(null); setProchaine(p); }} prenom={ctx.prenom} />
        {champsProchaine.map((c) => (
          <label key={c} className="champ mt-lab" style={{ display: 'grid', gap: 4 }} data-champ-prochaine={c}>{libelle(c)}<input className="mt-champ" value={champs.__prochaine?.[c] ?? ''} onChange={(e) => { setRetouche(null); setChamps((x) => ({ ...x, __prochaine: { ...(x.__prochaine ?? {}), [c]: e.target.value } })); }} /></label>))}
      </div>
      <div className="mt">
        <p className="mt-lab">Tel que {ctx.prenom} le lira</p>
        {retouche == null ? <div className="mt-lecture" data-apercu-message><TexteSur texte={texte} /></div>
          : <textarea className="mt-champ" rows={12} value={retouche} onChange={(e) => setRetouche(e.target.value)} aria-label="Retoucher le message" />}
        <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setRetouche(retouche == null ? composition.texte : null)}>{retouche == null ? 'Retoucher le texte' : 'Revenir au texte composé'}</button>
        {horsFiche.length > 0 && <p className="mt-alerte" data-lien-hors-fiche>Ce lien ne vient pas de la fiche : {horsFiche.join(', ')}. Vérifiez qu’il est officiel avant d’envoyer.</p>}
        {texte.includes('…') && <p className="mt-alerte" data-points-suspension>Le texte contient « … » : vérifiez qu’il ne reste rien à compléter.</p>}
        {composition.manquants.length > 0 && retouche == null && <p className="mt-note">À compléter : {composition.manquants.map(libelle).join(', ')}.</p>}
        <button type="button" className="btn" disabled={envoi} onClick={envoyer}>Envoyer à {ctx.prenom}</button>
        {err && <p className="mt-erreur" role="alert">{err}</p>}
      </div>
    </div>
  );
}
