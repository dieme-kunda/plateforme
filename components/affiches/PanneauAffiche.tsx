'use client';
// Fiche d'une activité (back-office) : son affiche. Propositions (5 modèles, vraies photos du lieu), choix, validation par le bureau,
// téléchargement en image pour WhatsApp et l'impression.
import { useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import Affiche, { MODELES, type AfficheData, type EvAffiche } from './Affiche';
import { chercherPhotos, propositions, termeDe, type Photo } from './proposer';

type Ev = EvAffiche & { id: string; slug?: string; photo_url?: string | null; accroche?: string | null; affiche?: AfficheData | null; affiche_statut?: string | null };

export async function telechargerAffiche(noeud: HTMLElement, nom: string) {
  const { toPng } = await import('html-to-image');
  const url = await toPng(noeud, { pixelRatio: Math.max(2, 1080 / noeud.offsetWidth), cacheBust: true });
  const a = document.createElement('a'); a.href = url; a.download = `${nom}.png`; a.click();
}

export default function PanneauAffiche({ e, gouv, gere, recharger }: { e: Ev; gouv: boolean; gere: boolean; recharger: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [props, setProps] = useState<AfficheData[] | null>(null);
  const [terme, setTerme] = useState(termeDe(e));
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [accroche, setAccroche] = useState(e.affiche?.accroche ?? e.accroche ?? '');
  const [charge, setCharge] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const chercher = async (t = terme) => {
    setCharge(true); setErr('');
    const ph = await chercherPhotos(t, 8);
    setPhotos(ph);
    if (!ph.length && !e.photo_url) setErr('Aucune photo trouvée pour ces mots : essayez le nom du lieu ou de la ville (ex. « Tour Eiffel », « Jardin d’acclimatation »).');
    setProps(propositions(`${e.id}-${t}`, ph, e.photo_url, accroche || null));
    setCharge(false);
  };
  const choisir = async (a: AfficheData) => {
    setEnvoi(true); setErr(''); setOk('');
    const { data, error } = await sb.rpc('proposer_affiche', { p_evt: e.id, p_affiche: { ...a, accroche: accroche || null }, p_valider: gouv });
    setEnvoi(false);
    if (error) return setErr(error.message);
    setOk(data === 'validee' ? 'Affiche validée : elle remplace la photo dans l’agenda et les actualités.' : 'Affiche proposée : le bureau la valide avant qu’elle apparaisse.');
    setProps(null); recharger();
  };
  const decider = async (valider: boolean) => {
    setEnvoi(true);
    const { error } = await sb.rpc('decider_affiche', { p_evt: e.id, p_valider: valider });
    setEnvoi(false);
    if (error) return setErr(error.message);
    setOk(valider ? 'Affiche validée.' : 'Affiche refusée : proposez-en une autre.'); recharger();
  };

  const actuelle = e.affiche;
  return (
    <section className="panneau ad-pile">
      <h2 className="ad-h2">Affiche</h2>
      {actuelle ? (
        <div className="paf-actuelle">
          <div className="paf-apercu"><Affiche a={actuelle} e={e} id={`affiche-${e.id}`} /></div>
          <div className="ad-pile">
            <span className={`pastille ${e.affiche_statut === 'validee' ? 'ok' : e.affiche_statut === 'refusee' ? 'err' : 'att'}`}>
              {e.affiche_statut === 'validee' ? 'Validée' : e.affiche_statut === 'refusee' ? 'Refusée' : 'À valider par le bureau'}</span>
            {gouv && e.affiche_statut === 'a_valider' && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn" disabled={envoi} onClick={() => decider(true)}>Valider l’affiche</button>
              <button className="btn o" disabled={envoi} onClick={() => decider(false)}>Refuser</button></div>}
            <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => { const n = document.getElementById(`affiche-${e.id}`); if (n) telechargerAffiche(n, `affiche-${e.slug || e.id}`).catch(() => setErr('Le téléchargement n’a pas abouti : réessayez.')); }}>Télécharger l’image (WhatsApp, impression)</button>
            {gere && <button className="lien" style={{ justifySelf: 'start' }} onClick={() => chercher()}>Proposer une autre affiche</button>}
          </div>
        </div>
      ) : <p className="muted" style={{ margin: 0 }}>Pas encore d’affiche. Une proposition est faite d’office à la création ; vous pouvez en demander d’autres.</p>}

      {gere && !actuelle && <button className="btn" disabled={charge} onClick={() => chercher()}>{charge ? 'Recherche des photos…' : 'Proposer des affiches'}</button>}
      {props && (
        <div className="ad-pile">
          <div className="grille2">
            <label className="champ"><span>Photo du lieu : chercher</span>
              <span style={{ display: 'flex', gap: 8 }}><input className="input" value={terme} onChange={(x) => setTerme(x.target.value)} onKeyDown={(x) => x.key === 'Enter' && chercher()} />
                <button className="btn o" disabled={charge} onClick={() => chercher()}>{charge ? '…' : 'Chercher'}</button></span></label>
            <label className="champ"><span>Phrase d’accroche (facultatif)</span><input className="input" maxLength={60} value={accroche} onChange={(x) => { setAccroche(x.target.value); setProps((p) => p && p.map((a) => ({ ...a, accroche: x.target.value || null }))); }} placeholder="Ex. Toute la famille monte au 2e étage" /></label>
          </div>
          <p className="small" style={{ margin: 0 }}>Photos libres de droits (Wikimedia Commons), l’auteur est crédité sur l’affiche. Touchez l’affiche qui vous plaît{gouv ? ' : elle est validée tout de suite.' : ' : le bureau la valide.'}</p>
          <div className="paf-grille">
            {props.map((a, k) => (
              <button key={k} type="button" className="paf-choix" disabled={envoi} onClick={() => choisir(a)} aria-label={`Choisir le modèle ${MODELES.find(([m]) => m === a.modele)?.[1]}`}>
                <Affiche a={a} e={e} /><span>{MODELES.find(([m]) => m === (a.photo ? a.modele : 'typo'))?.[1]}</span>
              </button>))}
          </div>
          {photos.length > 1 && <details><summary className="lien">Changer de photo ({photos.length} trouvées)</summary>
            <div className="paf-photos">{photos.map((p, k) => (
              <button key={k} type="button" onClick={() => setProps((x) => x && x.map((a) => (a.modele === 'typo' ? a : { ...a, photo: p.url, credit: p.credit })))}>
                <img src={p.url} alt="" loading="lazy" /></button>))}</div></details>}
        </div>)}
      {err && <p className="erreur" role="alert">{err}</p>}
      {ok && <p className="succes" role="status">{ok}</p>}
    </section>
  );
}
