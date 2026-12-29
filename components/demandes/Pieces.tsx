'use client';
// Pièces d'une demande, côté famille (espace) et côté équipe (back-office).
// Côté famille, la zone de dépôt n'est JAMAIS affichée par défaut (décision du président). Le mode vient de guides.pieces
// (BACKOFFICE_CONTRAT §6.3) :
//   - aucune / sur_demande : rien, tant que le pôle n'a pas fait « Demander une pièce » ;
//   - proposee / au_depot  : un lien discret « Joindre un document », replié, avec les seuls types du motif ;
//   - dans tous les modes  : une pièce demandée par le pôle (ou à refaire) affiche « La maison vous demande : … » avec
//     le libellé exact et la consigne (coffre) ; la zone libre disparaît alors.
// Jamais de pièce d'identité ni d'acte d'état civil en libre-service : seulement en réponse à une demande du pôle.
// - L'équipe demande une pièce d'abord (demander_piece, avec les documents de la fiche d'aide en suggestions), puis statue
//   (statuer_piece : acceptée ou à refaire, avec un motif). « Ajouter une pièce » est replié derrière un lien.
// - Chacun ne retire que ses propres dépôts : la ligne d'abord, le fichier ensuite.
// Une pièce demandée ou à refaire est considérée comme « envoyée » dès qu'un fichier de même nature est déposé après elle.
// coffre_pieces (29/12) : toute pièce autre que CV, lettre ou photo va au COFFRE (marquée « Coffre ») : la famille, la personne
// qui suit la demande et le responsable du pôle (ou à défaut son adjoint) seulement ; côté équipe, ouvrir passe par coffre_ouvrir (noté au journal, que
// la famille voit) ; la famille retire sa pièce, l'équipe l'efface une fois la démarche faite (coffre_retirer).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { deposerPiece, ouvrirPiece, tailleFichier } from '@/components/emploi/commun';
import '@/components/emploi/emploi.css';
import './demandes.css';

import { MESSAGE_PIECE_INTERDITE, clarifierRefusPiece, pieceInterdite } from '@/lib/piecesInterdites';
import { FILIGRANE_URL } from '@/lib/coffre';
import { AvisTexte } from '@/components/demandes/AvisTexte';
type R = Record<string, any>;

export const NATURES: [string, string][] = [
  ['cv', 'CV'], ['lettre', 'Lettre de motivation'], ['identite', 'Pièce d’identité'], ['etat_civil', 'Acte d’état civil'],
  ['justificatif', 'Justificatif'], ['photo', 'Photo'], ['courrier', 'Courrier'], ['rib', 'RIB'], ['secu', 'Attestation de sécurité sociale'],
  ['autre', 'Autre pièce'],
];
export const NATURES_EMPLOI = ['cv', 'lettre', 'autre'];
/** Types possibles en dépôt libre (jamais identite ni etat_civil : ils ne servent qu'en réponse à une demande du pôle). */
export const NATURES_LIBRES = ['cv', 'lettre', 'justificatif', 'photo', 'courrier', 'autre'];
/** La maison ne demande jamais ces documents (même contrôle en base dans demander_piece -> _piece_interdite).
 *  V5 (I6) : libellé normalisé (lib/piecesInterdites.ts) ; garde la forme { test } des usages existants. */
export const PIECE_INTERDITE = { test: (libelle: string) => pieceInterdite(libelle) };
export const MESSAGE_INTERDITE = MESSAGE_PIECE_INTERDITE;
export type ModePiecesFamille = 'aucune' | 'sur_demande' | 'proposee' | 'au_depot';
const libNature = (k?: string | null) => NATURES.find(([c]) => c === k)?.[1] ?? 'Pièce';
const ACCEPTE = 'image/*,application/pdf';
const ACCEPTE_EMPLOI = 'image/*,application/pdf,.doc,.docx'; // un CV est souvent un fichier Word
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

/**
 * `mode`, `types` : côté famille, pilotés par le guide du motif (piecesDuMotif). `cadre` + `titre` : la pièce s'affiche dans
 * un panneau titré, et rien du tout quand il n'y a ni pièce, ni demande du pôle, ni lien à proposer.
 * `suggestions` : côté équipe, documents de la fiche d'aide proposés en puces dans « Demander une pièce ».
 */
export default function Pieces({ demande, modifiable = true, equipe = false, mode = 'sur_demande', types, natures, vide, cadre, titre, suggestions = [], sante = false, recharge = 0, coffre }: {
  demande: string; modifiable?: boolean; equipe?: boolean; mode?: ModePiecesFamille; types?: string[]; natures?: string[];
  vide?: string; cadre?: boolean; titre?: string; suggestions?: string[]; sante?: boolean; recharge?: number;
  /** Côté équipe : accès au coffre (coffre_contenu.acces) : 'equipe' | 'engagement' | 'aucun'. */
  coffre?: string;
}) {
  const sb = createClient();
  const libres = (types ?? natures ?? []).filter((k) => (equipe ? true : NATURES_LIBRES.includes(k)));
  const [pieces, setPieces] = useState<R[] | null>(null);
  const [moi, setMoi] = useState<string | null>(null);
  const [nature, setNature] = useState(libres[0] ?? 'autre');
  const [ouvert, setOuvert] = useState(false); // zone libre (famille) ou « Ajouter une pièce » (équipe), repliée par défaut
  const [occupe, setOccupe] = useState<string | null>(null); // clé du dépôt en cours
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [retrait, setRetrait] = useState<string | null>(null);
  const [refaire, setRefaire] = useState<{ id: string; motif: string } | null>(null);
  const [dem, setDem] = useState<{ nature: string; libelle: string } | null>(null);
  const emploi = libres.some((k) => k === 'cv' || k === 'lettre');
  const accept = emploi ? ACCEPTE_EMPLOI : ACCEPTE;

  useEffect(() => { sb.auth.getUser().then(({ data }) => setMoi(data.user?.id ?? null)); }, [sb]);
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('demande_pieces').select('*').eq('demande_id', demande).order('created_at', { ascending: false });
    if (error) { setErr('Les pièces ne se chargent pas. Vérifiez la connexion, puis réessayez.'); setPieces((p) => p ?? []); return; }
    setPieces(data ?? []);
  }, [sb, demande]);
  useEffect(() => { charger(); }, [charger, recharge]);

  const rep = useMemo(() => reponsesAuxAttentes(pieces ?? []), [pieces]);
  const demandees = (pieces ?? []).filter((x) => x.etat === 'demandee');
  // Côté équipe sans accès au coffre : une pièce demandée puis envoyée (ligne « reçue » sans fichier visible) = « au coffre »
  const auCoffre = equipe && coffre !== 'equipe' ? (pieces ?? []).filter((x) => !x.chemin && x.etat === 'recue') : [];
  const fichiers = (pieces ?? []).filter((x) => x.chemin && x.etat !== 'demandee');
  // Pièce attendue par le pôle et pas encore envoyée (demandée, ou à refaire sans remplacement) : la zone libre disparaît
  const enAttente = (pieces ?? []).some((x) => (x.etat === 'demandee' || (x.etat === 'a_refaire' && x.chemin)) && !rep.get(x.id));
  const lienLibre = !equipe && modifiable && !enAttente && (mode === 'proposee' || mode === 'au_depot') && libres.length > 0;

  const deposer = async (nat: string, f: File, cle: string) => {
    setErr(''); setOk(''); setOccupe(cle);
    const e = await deposerPiece(demande, nat, f);
    setOccupe(null);
    if (e) setErr(e); else { setOk(`« ${f.name} » est bien envoyé.`); if (cle === 'libre') setOuvert(false); }
    charger();
  };
  // Pièce du coffre côté équipe : le SERVEUR contrôle (coffre_ouvrir, noté au journal) et signe un lien de 60 secondes
  const ouvrir = async (x: R, telecharger = false) => {
    if (!equipe || !x.confidentiel) { ouvrirPiece(x, telecharger); return; }
    setErr('');
    const fenetre = window.open('about:blank', '_blank');            // ouverte tout de suite (sinon le navigateur la bloque)
    const r = await fetch('/api/coffre/fichier', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ piece: x.id, telecharger }) })
      .then((x) => x.json()).catch(() => ({ erreur: 'La pièce ne s’ouvre pas. Vérifiez la connexion, puis réessayez.' }));
    if (r?.url && fenetre) { fenetre.opener = null; fenetre.location.href = r.url; return; }
    fenetre?.close();
    setErr(r?.erreur || 'La pièce ne s’ouvre pas. Réessayez.');
  };
  const retirerCoffre = async (x: R) => {
    setErr(''); setOk(''); setRetrait(null);
    const { error } = await sb.rpc('coffre_retirer', { p_piece: x.id, p_numero: null });
    if (error) { setErr(error.message || 'La pièce n’a pas été retirée. Réessayez.'); return; }
    setOk(equipe ? 'La pièce est effacée du coffre : plus personne ne peut l’ouvrir.' : 'Votre pièce est retirée : plus personne ne peut l’ouvrir.');
    charger();
  };
  const retirer = async (x: R) => {
    if (x.confidentiel && x.chemin) { await retirerCoffre(x); return; }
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
    if (pieceInterdite(libelle, { sante })) { setErr(MESSAGE_INTERDITE); return; }
    const { error } = await sb.rpc('demander_piece', { p_demande: demande, p_nature: dem.nature, p_libelle: libelle });
    if (error) { setErr(error.code === 'P0001' && error.message ? clarifierRefusPiece(error.message) : 'La demande de pièce n’est pas partie. Réessayez, ou vérifiez que vous traitez bien cette demande.'); return; }
    setDem(null); setOk(`Demande envoyée : la famille est prévenue qu’il faut fournir « ${libelle} ».`);
    charger();
  };

  const confirmeRetrait = (x: R) => retrait === x.id && (
    <div className="pc-confirme" role="group" aria-label="Confirmer le retrait">
      <p>{x.confidentiel && x.chemin && equipe ? `Effacer « ${x.nom_fichier} » du coffre ? Faites-le une fois la démarche faite : la famille le voit au journal.`
        : `Retirer ${x.chemin ? `« ${x.nom_fichier} » ? Le fichier sera effacé.` : 'cette demande de pièce ?'}`}</p>
      <span className="em-actions"><button type="button" className="btn sm danger" onClick={() => retirer(x)}>{x.confidentiel && x.chemin && equipe ? 'Oui, effacer' : 'Oui, retirer'}</button>
        <button type="button" className="btn sm o" onClick={() => setRetrait(null)}>Non, garder</button></span>
    </div>
  );
  // Pièce du coffre : la famille la retire à tout moment (même demande close), l'équipe du coffre l'efface après la démarche
  const boutonRetrait = (x: R) => retrait !== x.id && moi !== null && (
    x.confidentiel && x.chemin && (equipe || x.ajoute_par === moi)
      ? <button type="button" className="lien" onClick={() => setRetrait(x.id)}>{equipe ? 'Effacer (démarche faite)' : 'Retirer'}</button>
      : modifiable && x.ajoute_par === moi && <button type="button" className="lien" onClick={() => setRetrait(x.id)}>Retirer</button>);
  const consigne = (x?: R) => (
    <small className="muted" style={{ gridColumn: '1 / -1' }}>
      {x && (x.confidentiel || !['cv', 'lettre', 'photo'].includes(x.nature))
        ? <>Ce document ira dans le coffre : seuls la personne qui suit votre demande et le responsable du pôle, ou à défaut son adjoint, pourront l’ouvrir, et vous verrez chaque ouverture. Ne masquez qu’un numéro de carte bancaire, s’il y en a un.
          {x.nature === 'identite' && <> Vous pouvez ajouter un filigrane (« Copie pour Diémé Kunda, démarche du … ») avec le service gratuit de l’État <a href={FILIGRANE_URL} target="_blank" rel="noopener noreferrer">filigrane.beta.gouv.fr</a>.</>}</>
        : 'Photo, PDF ou Word, 10 Mo au plus.'}
    </small>);

  // Famille : rien du tout tant qu'il n'y a ni pièce, ni demande du pôle, ni lien à proposer
  if (!equipe && (pieces === null || (!pieces.length && !lienLibre && !err))) return null;

  const demanderBloc = equipe && modifiable && (dem ? (
    <form className="pc-form" onSubmit={(e) => { e.preventDefault(); demander(); }}>
      {suggestions.length > 0 && (
        <div className="champ"><span>Documents de la fiche d’aide</span>
          <div className="puces">{suggestions.map((t) => (
            <button key={t} type="button" className="puce-choix" aria-pressed={dem.libelle === t} onClick={() => setDem({ ...dem, libelle: t })}>{t}</button>))}</div></div>)}
      <label className="champ"><span>Quelle pièce ?</span>
        <select className="input" value={dem.nature} onChange={(e) => setDem({ ...dem, nature: e.target.value })}>
          {NATURES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="champ"><span>Précisez (la famille le lit)</span>
        <input className="input" value={dem.libelle} maxLength={160} onChange={(e) => setDem({ ...dem, libelle: e.target.value })} placeholder="Exemple : le dernier avis d’imposition"
          aria-invalid={pieceInterdite(dem.libelle, { sante })} />
        <AvisTexte texte={dem.libelle} equipe libre /></label>
      {pieceInterdite(dem.libelle, { sante }) && <p className="erreur" style={{ margin: 0 }}>{MESSAGE_INTERDITE}</p>}
      {!['cv', 'lettre', 'photo'].includes(dem.nature) && <small className="muted">Cette pièce ira au coffre : vous et le responsable du pôle, ou à défaut son adjoint, seulement, chaque ouverture notée.</small>}
      <span className="em-actions"><button className="btn sm" disabled={pieceInterdite(dem.libelle, { sante })}>Demander à la famille</button>
        <button type="button" className="btn sm o" onClick={() => setDem(null)}>Annuler</button></span>
    </form>
  ) : <button type="button" className="btn sm" style={{ justifySelf: 'start' }} onClick={() => setDem({ nature: 'justificatif', libelle: '' })}>Demander une pièce</button>);

  const contenu = (
    <div className="pieces-bloc">
      {demanderBloc}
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
                {!equipe && !r && modifiable && consigne(x)}
                <span className="em-actions">
                  {r ? <span className="pastille ok pc-etat">Envoyée</span>
                    : !equipe && modifiable && <Depot accept={x.nature === 'cv' || x.nature === 'lettre' ? ACCEPTE_EMPLOI : ACCEPTE} occupe={occupe === x.id} deposer={(f) => deposer(x.nature, f, x.id)} />}
                  {boutonRetrait(x)}
                </span>
                {confirmeRetrait(x)}
              </li>);
          })}</ul>
        </>)}

        {auCoffre.length > 0 && (
          <ul className="em-liste">{auCoffre.map((x) => (
            <li key={x.id} className="em-piece">
              <span className="em-badge">{libNature(x.nature)}</span>
              <span className="em-piece-nom"><b>{x.libelle || libNature(x.nature)}</b><small>Envoyée par la famille · au coffre</small></span>
            </li>))}</ul>)}
        {(fichiers.length > 0 || (equipe && demandees.length > 0)) && <p className="pc-sous">{equipe ? 'Pièces reçues' : 'Vos documents'}</p>}
        {fichiers.length ? (
          <ul className="em-liste">{fichiers.map((x) => {
            const [lib, ton] = ETATS[x.etat ?? 'recue'] ?? ETATS.recue;
            const remplacee = x.etat === 'a_refaire' ? rep.get(x.id) : undefined;
            const aRefaire = x.etat === 'a_refaire' && !remplacee;
            return (
              <li key={x.id} className={`em-piece${aRefaire ? ' pc-refaire' : ''}`}>
                <span className="em-badge">{libNature(x.nature)}</span>
                <span className="em-piece-nom"><b>{x.nom_fichier || x.libelle || 'Fichier'}</b>
                  <small>{[x.confidentiel ? 'Coffre' : '', tailleFichier(x.taille), fmt(x.created_at)].filter(Boolean).join(' · ')}</small></span>
                {x.etat === 'a_refaire' && x.motif && <p className="pc-motif" style={{ gridColumn: '1 / -1' }}>À refaire : {x.motif}</p>}
                {remplacee && <p className="muted" style={{ margin: 0, gridColumn: '1 / -1' }}>Remplacée par « {remplacee.nom_fichier} », envoyée le {fmt(remplacee.created_at)}.</p>}
                <span className="em-actions">
                  <span className={`pastille ${ton} pc-etat`}>{remplacee ? 'Remplacée' : equipe && (x.etat ?? 'recue') === 'recue' ? 'À vérifier' : lib}</span>
                  <button type="button" className="btn o sm" onClick={() => ouvrir(x)}>Ouvrir</button>
                  <button type="button" className="lien" onClick={() => ouvrir(x, true)}>Télécharger</button>
                  {equipe && modifiable && !remplacee && x.etat !== 'acceptee' && <button type="button" className="btn sm" onClick={() => statuer(x, 'acceptee')}>Accepter</button>}
                  {equipe && modifiable && !remplacee && x.etat !== 'a_refaire' && refaire?.id !== x.id && <button type="button" className="btn sm o" onClick={() => setRefaire({ id: x.id, motif: '' })}>À refaire</button>}
                  {boutonRetrait(x)}
                </span>
                {aRefaire && !equipe && modifiable && (<>
                  {consigne(x)}
                  <span className="em-actions" style={{ gridColumn: '1 / -1' }}>
                    <Depot accept={x.nature === 'cv' || x.nature === 'lettre' ? ACCEPTE_EMPLOI : ACCEPTE} occupe={occupe === x.id} deposer={(f) => deposer(x.nature, f, x.id)} libelle="Envoyer un nouveau fichier" /></span></>)}
                {refaire && refaire.id === x.id && (
                  <form className="pc-confirme" onSubmit={(e) => { e.preventDefault(); if (refaire.motif.trim()) statuer(x, 'a_refaire', refaire.motif); }}>
                    <label className="champ"><span>Ce qu’il faut refaire (la famille le lit)</span>
                      <textarea className="input" value={refaire.motif} maxLength={500} required onChange={(e) => setRefaire({ id: x.id, motif: e.target.value })}
                        placeholder="Exemple : la photo est floue, on ne lit pas la date. Reprenez-la à la lumière du jour." />
                      <AvisTexte texte={refaire.motif} equipe libre /></label>
                    <span className="em-actions"><button className="btn sm" disabled={!refaire.motif.trim()}>Demander de refaire</button>
                      <button type="button" className="btn sm o" onClick={() => setRefaire(null)}>Annuler</button></span>
                  </form>)}
                {confirmeRetrait(x)}
              </li>);
          })}</ul>
        ) : equipe && !demandees.length && <p className="muted" style={{ margin: 0 }}>{vide ?? 'Aucune pièce pour le moment.'}</p>}
      </>)}

      {/* Famille : lien discret, zone repliée, seulement si le motif le permet et que rien n'est attendu */}
      {lienLibre && (ouvert ? (
        <div className="pc-ajout">
          <p className="pc-sous" style={{ margin: 0 }}>Joindre un document</p>
          {libres.length > 1 && (
            <div className="puces" role="radiogroup" aria-label="Type de document">{libres.map((k) => (
              <button key={k} type="button" role="radio" className="puce-choix" aria-checked={nature === k} onClick={() => setNature(k)}>{libNature(k)}</button>))}</div>)}
          <Depot accept={nature === 'photo' ? 'image/*' : accept} occupe={occupe === 'libre'} deposer={(f) => deposer(nature, f, 'libre')} />
          <small className="muted">{emploi ? 'Photo, PDF ou Word, 10 Mo au plus.' : 'Photo ou PDF, 10 Mo au plus.'} {['cv', 'lettre', 'photo'].includes(nature) ? '' : 'Ce document ira dans le coffre : seuls la personne qui suit votre demande et le responsable du pôle, ou à défaut son adjoint, pourront l’ouvrir, et vous verrez chaque ouverture.'}</small>
          <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(false)}>Fermer</button>
        </div>
      ) : <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Joindre un document</button>)}

      {/* Équipe : déposer soi-même est rare, replié derrière un lien */}
      {equipe && modifiable && (ouvert ? (
        <div className="pc-ajout">
          <p className="pc-sous" style={{ margin: 0 }}>Ajouter une pièce</p>
          <div className="puces" role="radiogroup" aria-label="Type de document">{(libres.length ? libres : NATURES.map(([k]) => k)).map((k) => (
            <button key={k} type="button" role="radio" className="puce-choix" aria-checked={nature === k} onClick={() => setNature(k)}>{libNature(k)}</button>))}</div>
          <Depot accept={nature === 'photo' ? 'image/*' : ACCEPTE_EMPLOI} occupe={occupe === 'libre'} deposer={(f) => deposer(nature, f, 'libre')} />
          <small className="muted">Photo, PDF ou Word, 10 Mo au plus. {['cv', 'lettre', 'photo'].includes(nature) || coffre === 'equipe' ? ''
            : coffre === 'engagement' ? 'Pièce du coffre : signez d’abord l’engagement de confidentialité (panneau « Coffre »).'
            : 'Pièce du coffre : seuls la personne qui suit la demande et le responsable du pôle, ou à défaut son adjoint, la déposent.'}</small>
          <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(false)}>Fermer</button>
        </div>
      ) : <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Ajouter une pièce soi-même</button>)}

      {ok && <p className="succes" role="status">{ok}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
  if (!cadre) return contenu;
  return (
    <div className="panneau em-p" style={{ display: 'grid', gap: 14 }}>
      {titre && <p className="es-lab" style={{ margin: 0 }}>{titre}</p>}
      {contenu}
    </div>
  );
}
