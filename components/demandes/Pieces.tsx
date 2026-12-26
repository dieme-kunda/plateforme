'use client';
// Pièces d'une demande, côté famille (espace) et côté équipe (back-office).
// - La famille dépose un fichier (photo ou PDF), voit les pièces « demandées » par la maison et renvoie celles « à refaire ».
// - L'équipe demande une pièce (demander_piece) et statue (statuer_piece : acceptée ou à refaire, avec un motif).
// - Chacun ne retire que ses propres dépôts : la ligne d'abord, le fichier ensuite.
// Une pièce demandée ou à refaire est considérée comme « envoyée » dès qu'un fichier de même nature est déposé après elle.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { deposerPiece, ouvrirPiece, tailleFichier } from '@/components/emploi/commun';
import '@/components/emploi/emploi.css';
import './demandes.css';

type R = Record<string, any>;

export const NATURES: [string, string][] = [
  ['cv', 'CV'], ['lettre', 'Lettre de motivation'], ['identite', 'Pièce d’identité'], ['etat_civil', 'Acte d’état civil'],
  ['justificatif', 'Justificatif'], ['photo', 'Photo'], ['courrier', 'Courrier'], ['autre', 'Autre pièce'],
];
export const NATURES_EMPLOI = ['cv', 'lettre', 'autre'];
export const NATURES_FAMILLE = ['courrier', 'justificatif', 'identite', 'etat_civil', 'photo', 'autre'];
const libNature = (k?: string | null) => NATURES.find(([c]) => c === k)?.[1] ?? 'Pièce';
const ACCEPTE = 'image/*,application/pdf';
const ACCEPTE_EMPLOI = 'image/*,application/pdf,.doc,.docx,.odt'; // un CV est souvent un fichier Word
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' }) : '');
const ETATS: Record<string, [string, string]> = { recue: ['Reçue', ''], acceptee: ['Acceptée', 'ok'], a_refaire: ['À refaire', 'err'] };

/** Pour chaque pièce demandée ou à refaire : le fichier de même nature déposé après elle, s'il existe. */
function reponsesAuxAttentes(pieces: R[]) {
  const asc = [...pieces].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
  const pris = new Set<string>();
  const rep = new Map<string, R>();
  for (const a of asc.filter((x) => x.etat === 'demandee' || x.etat === 'a_refaire')) {
    const f = asc.find((x) => x.id !== a.id && x.chemin && !pris.has(x.id) && x.etat !== 'a_refaire' && x.nature === a.nature && +new Date(x.created_at) > +new Date(a.created_at));
    if (f) { pris.add(f.id); rep.set(a.id, f); }
  }
  return rep;
}

const Appareil = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>;

/** Boutons de dépôt : « Prendre une photo » (téléphone) et « Choisir un fichier » (image ou PDF). */
function Depot({ deposer, occupe, accept, libelle = 'Choisir un fichier' }: { deposer: (f: File) => void; occupe: boolean; accept: string; libelle?: string }) {
  const [tactile, setTactile] = useState(false);
  useEffect(() => { setTactile(matchMedia('(pointer: coarse)').matches); }, []);
  const choisir = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) deposer(f); };
  if (occupe) return <p className="muted" role="status" style={{ margin: 0 }}>Envoi en cours…</p>;
  return (
    <span className="pc-depot">
      {tactile && <label className="btn sm"><Appareil />Prendre une photo
        <input type="file" className="sr" accept="image/*" capture="environment" onChange={choisir} /></label>}
      <label className={`btn sm${tactile ? ' o' : ''}`}>{libelle}
        <input type="file" className="sr" accept={accept} onChange={choisir} /></label>
    </span>
  );
}

export default function Pieces({ demande, modifiable = true, equipe = false, natures = NATURES_FAMILLE, vide }: {
  demande: string; modifiable?: boolean; equipe?: boolean; natures?: string[]; vide?: string;
}) {
  const sb = createClient();
  const [pieces, setPieces] = useState<R[] | null>(null);
  const [moi, setMoi] = useState<string | null>(null);
  const [nature, setNature] = useState(natures[0] ?? 'autre');
  const [occupe, setOccupe] = useState<string | null>(null); // clé du dépôt en cours
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [retrait, setRetrait] = useState<string | null>(null);
  const [refaire, setRefaire] = useState<{ id: string; motif: string } | null>(null);
  const [dem, setDem] = useState<{ nature: string; libelle: string } | null>(null);
  const accept = natures.some((k) => k === 'cv' || k === 'lettre') ? ACCEPTE_EMPLOI : ACCEPTE;

  useEffect(() => { sb.auth.getUser().then(({ data }) => setMoi(data.user?.id ?? null)); }, [sb]);
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('demande_pieces').select('*').eq('demande_id', demande).order('created_at', { ascending: false });
    if (error) { setErr('Les pièces ne se chargent pas. Vérifiez la connexion, puis réessayez.'); setPieces((p) => p ?? []); return; }
    setPieces(data ?? []);
  }, [sb, demande]);
  useEffect(() => { charger(); }, [charger]);

  const rep = useMemo(() => reponsesAuxAttentes(pieces ?? []), [pieces]);
  const demandees = (pieces ?? []).filter((x) => x.etat === 'demandee');
  const fichiers = (pieces ?? []).filter((x) => x.chemin && x.etat !== 'demandee');

  const deposer = async (nat: string, f: File, cle: string) => {
    setErr(''); setOk(''); setOccupe(cle);
    const e = await deposerPiece(demande, nat, f);
    setOccupe(null);
    if (e) setErr(e); else setOk(`« ${f.name} » est bien envoyé.`);
    charger();
  };
  const retirer = async (x: R) => {
    setErr(''); setOk(''); setRetrait(null);
    // 1. La ligne d'abord : la règle d'accès peut n'en supprimer aucune sans erreur, on le vérifie.
    const { data, error } = await sb.from('demande_pieces').delete().eq('id', x.id).select('id');
    if (error) { setErr('La pièce n’a pas pu être retirée. Réessayez.'); return; }
    if (!data?.length) { charger(); setErr('Cette pièce n’a pas été retirée : seule la personne qui l’a déposée peut la retirer.'); return; }
    // 2. Le fichier ensuite (une pièce demandée n'a pas de fichier).
    if (x.chemin) {
      const rm = await sb.storage.from('pieces').remove([x.chemin]);
      if (rm.error) setErr('La pièce est retirée de la liste, mais le fichier n’a pas pu être effacé. Prévenez l’équipe.');
    }
    setOk('La pièce est retirée.');
    charger();
  };
  const statuer = async (x: R, etat: 'acceptee' | 'a_refaire', motif?: string) => {
    setErr(''); setOk('');
    const { error } = await sb.rpc('statuer_piece', { p_piece: x.id, p_etat: etat, p_motif: motif?.trim() || null });
    if (error) { setErr('Le changement n’a pas été enregistré. Réessayez, ou vérifiez que vous traitez bien cette demande.'); return; }
    setRefaire(null);
    setOk(etat === 'acceptee' ? 'Pièce acceptée.' : 'La famille est prévenue : elle peut renvoyer la pièce.');
    charger();
  };
  const demander = async () => {
    if (!dem) return;
    setErr(''); setOk('');
    const libelle = dem.libelle.trim() || libNature(dem.nature);
    const { error } = await sb.rpc('demander_piece', { p_demande: demande, p_nature: dem.nature, p_libelle: libelle });
    if (error) { setErr('La demande de pièce n’est pas partie. Réessayez, ou vérifiez que vous traitez bien cette demande.'); return; }
    setDem(null); setOk(`Demande envoyée : la famille est prévenue qu’il faut fournir « ${libelle} ».`);
    charger();
  };

  const confirmeRetrait = (x: R) => retrait === x.id && (
    <div className="pc-confirme" role="group" aria-label="Confirmer le retrait">
      <p>Retirer {x.chemin ? `« ${x.nom_fichier} » ? Le fichier sera effacé.` : 'cette demande de pièce ?'}</p>
      <span className="em-actions"><button type="button" className="btn sm danger" onClick={() => retirer(x)}>Oui, retirer</button>
        <button type="button" className="btn sm o" onClick={() => setRetrait(null)}>Non, garder</button></span>
    </div>
  );
  const boutonRetrait = (x: R) => modifiable && moi !== null && x.ajoute_par === moi && retrait !== x.id
    && <button type="button" className="lien" onClick={() => setRetrait(x.id)}>Retirer</button>;

  return (
    <div className="pc">
      {pieces === null ? <p className="muted" role="status">Chargement…</p> : (<>
        {demandees.length > 0 && (<>
          <p className="pc-sous">{equipe ? 'Demandées à la famille' : 'La maison vous demande'}</p>
          <ul className="em-liste">{demandees.map((x) => {
            const r = rep.get(x.id);
            const libelle = x.libelle || x.nom_fichier || libNature(x.nature);
            return (
              <li key={x.id} className={`em-piece${r ? '' : ' pc-attente'}`}>
                <span className="em-badge or">{libNature(x.nature)}</span>
                <span className="em-piece-nom"><b>{libelle}</b>
                  <small>{r ? `Envoyée le ${fmt(r.created_at)}` : equipe ? `En attente de la famille depuis le ${fmt(x.created_at)}` : `Demandée le ${fmt(x.created_at)}`}</small></span>
                <span className="em-actions">
                  {r ? <span className="pastille ok pc-etat">Envoyée</span>
                    : !equipe && modifiable && <Depot accept={accept} occupe={occupe === x.id} deposer={(f) => deposer(x.nature, f, x.id)} />}
                  {boutonRetrait(x)}
                </span>
                {confirmeRetrait(x)}
              </li>);
          })}</ul>
        </>)}

        {(fichiers.length > 0 || demandees.length > 0) && <p className="pc-sous">{equipe ? 'Pièces reçues' : 'Vos documents'}</p>}
        {fichiers.length ? (
          <ul className="em-liste">{fichiers.map((x) => {
            const [lib, ton] = ETATS[x.etat ?? 'recue'] ?? ETATS.recue;
            const remplacee = x.etat === 'a_refaire' ? rep.get(x.id) : undefined;
            const aRefaire = x.etat === 'a_refaire' && !remplacee;
            return (
              <li key={x.id} className={`em-piece${aRefaire ? ' pc-refaire' : ''}`}>
                <span className="em-badge">{libNature(x.nature)}</span>
                <span className="em-piece-nom"><b>{x.nom_fichier || x.libelle || 'Fichier'}</b>
                  <small>{[tailleFichier(x.taille), fmt(x.created_at)].filter(Boolean).join(' · ')}</small></span>
                {x.etat === 'a_refaire' && x.motif && <p className="pc-motif" style={{ gridColumn: '1 / -1' }}>À refaire : {x.motif}</p>}
                {remplacee && <p className="muted" style={{ margin: 0, gridColumn: '1 / -1' }}>Remplacée par « {remplacee.nom_fichier} », envoyée le {fmt(remplacee.created_at)}.</p>}
                <span className="em-actions">
                  <span className={`pastille ${ton} pc-etat`}>{remplacee ? 'Remplacée' : equipe && (x.etat ?? 'recue') === 'recue' ? 'À vérifier' : lib}</span>
                  <button type="button" className="btn o sm" onClick={() => ouvrirPiece(x)}>Ouvrir</button>
                  <button type="button" className="lien" onClick={() => ouvrirPiece(x, true)}>Télécharger</button>
                  {equipe && !remplacee && x.etat !== 'acceptee' && <button type="button" className="btn sm" onClick={() => statuer(x, 'acceptee')}>Accepter</button>}
                  {equipe && !remplacee && x.etat !== 'a_refaire' && refaire?.id !== x.id && <button type="button" className="btn sm o" onClick={() => setRefaire({ id: x.id, motif: '' })}>À refaire</button>}
                  {boutonRetrait(x)}
                </span>
                {aRefaire && !equipe && modifiable && (
                  <span className="em-actions" style={{ gridColumn: '1 / -1' }}>
                    <Depot accept={accept} occupe={occupe === x.id} deposer={(f) => deposer(x.nature, f, x.id)} libelle="Envoyer un nouveau fichier" /></span>)}
                {refaire && refaire.id === x.id && (
                  <form className="pc-confirme" onSubmit={(e) => { e.preventDefault(); if (refaire.motif.trim()) statuer(x, 'a_refaire', refaire.motif); }}>
                    <label className="champ"><span>Ce qu’il faut refaire (la famille le lit)</span>
                      <textarea className="input" value={refaire.motif} maxLength={500} required onChange={(e) => setRefaire({ id: x.id, motif: e.target.value })}
                        placeholder="Exemple : la photo est floue, on ne lit pas la date. Reprenez-la à la lumière du jour." /></label>
                    <span className="em-actions"><button className="btn sm" disabled={!refaire.motif.trim()}>Demander de refaire</button>
                      <button type="button" className="btn sm o" onClick={() => setRefaire(null)}>Annuler</button></span>
                  </form>)}
                {confirmeRetrait(x)}
              </li>);
          })}</ul>
        ) : !demandees.length && <p className="muted" style={{ margin: 0 }}>{vide ?? (equipe ? 'Aucune pièce pour le moment.' : 'Aucun document pour le moment.')}</p>}
      </>)}

      {modifiable && (
        <div className="pc-ajout">
          <p className="pc-sous" style={{ margin: 0 }}>{equipe ? 'Ajouter une pièce' : 'Envoyer un document'}</p>
          {natures.length > 1 && (
            <div className="puces" role="radiogroup" aria-label="Type de document">{natures.map((k) => (
              <button key={k} type="button" role="radio" className="puce-choix" aria-checked={nature === k} aria-pressed={nature === k} onClick={() => setNature(k)}>{libNature(k)}</button>))}</div>)}
          <Depot accept={nature === 'photo' ? 'image/*' : accept} occupe={occupe === 'libre'} deposer={(f) => deposer(nature, f, 'libre')} />
          <small className="muted">Photo ou PDF, 10 Mo au plus.</small>
        </div>)}

      {equipe && modifiable && (dem ? (
        <form className="pc-form" onSubmit={(e) => { e.preventDefault(); demander(); }}>
          <label className="champ"><span>Quelle pièce ?</span>
            <select className="input" value={dem.nature} onChange={(e) => setDem({ ...dem, nature: e.target.value })}>
              {NATURES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="champ"><span>Précisez (la famille le lit)</span>
            <input className="input" value={dem.libelle} maxLength={160} onChange={(e) => setDem({ ...dem, libelle: e.target.value })} placeholder="Exemple : le dernier avis d’imposition" /></label>
          <span className="em-actions"><button className="btn sm">Demander à la famille</button>
            <button type="button" className="btn sm o" onClick={() => setDem(null)}>Annuler</button></span>
        </form>
      ) : <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setDem({ nature: 'justificatif', libelle: '' })}>Demander une pièce</button>)}

      {ok && <p className="succes" role="status">{ok}</p>}
      <p className="erreur" role="alert">{err}</p>
    </div>
  );
}
