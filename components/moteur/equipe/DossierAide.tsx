'use client';
// Le dossier d'une aide côté équipe : chaque ligne (M = coffre, S = donnée au service), son état, « Voir » et « Télécharger » pour
// un papier reçu (lien de 60 secondes, noté au journal que la famille voit), « À refaire » avec la raison, et les papiers sans ligne
// à ranger. Au niveau « équipe » (sans suivre), le nombre de papiers au coffre seulement, jamais leur nom (MD47).
// Pôle relais (décision du président du 31/12) : les papiers de SON aide, après l'engagement de confidentialité (sinon le panneau
// pour le signer, le même que le coffre) ; chaque ouverture passe par la même route (journal que la famille voit).
// Accompagnante et direction (essai du 31/12, B1) : même geste. Sans engagement signé, la base ne donne pas les pièces du coffre ;
// l'écran lit l'accès comme le panneau « Coffre » (coffre_contenu) et montre la phrase et le panneau pour signer.
import { useEffect, useState } from 'react';
import { chargerFenetre, fenetreImmediate, telechargerDepuis } from '@/components/emploi/commun';
import { pieceARefaire, phraseErreur, rangerPiece } from '@/lib/moteur/api';
import type { Aide, EspaceMoteur, FicheEquipe, PieceMoteur } from '@/lib/moteur/types';
import type { CtxMoteur } from './FicheMoteur';
import { MentionRelecture } from './commun';
import { nomAffiche } from '@/lib/moteur/pieces';
import { accesPiecesAide, piecesDeLAide, PHRASE_ENGAGEMENT_RELAIS, PHRASE_ENGAGEMENT_SUIVI } from '@/lib/moteur/coffreRelais';
import { Engagement } from '@/components/demandes/Coffre';

const ETATS: Record<string, string> = { attendue: 'Demandé', recue: 'Reçu', a_refaire: 'À refaire', faite_famille: 'Fait par la famille', sans_objet: 'Pas utile' };
const lignesCoffreRecues = (d: EspaceMoteur['dossier'], aide: string) => d.some((l) => l.aide_id === aide && l.va === 'M' && l.etat === 'recue');
const RAISONS: [string, string][] = [['illisible', 'Illisible'], ['coupee', 'Coupé'], ['trop_ancienne', 'Trop ancien'], ['pas_le_bon', 'Pas le bon papier']];

export default function DossierAide({ ctx, aide, fiche, e }: { ctx: CtxMoteur; aide: Aide; fiche: FicheEquipe; e: EspaceMoteur }) {
  const [err, setErr] = useState('');
  const [secours, setSecours] = useState<{ url: string; nom: string } | null>(null);
  const [refaire, setRefaire] = useState<string | null>(null);
  const lignes = e.dossier.filter((l) => l.aide_id === aide.id);
  const relais = e.niveau === 'relais';
  const suit = e.niveau === 'suivi' || e.niveau === 'presidence_sante';
  // l'engagement est-il signé ? (lecture du coffre, comme Coffre.tsx) ; relu après chaque rechargement de la fiche
  const [lu, setLu] = useState<{ acces: string; nb: number; engagement: EspaceMoteur['engagement'] } | null>(null);
  useEffect(() => {
    if (!suit) { setLu(null); return; }
    let vivant = true;
    ctx.sb.rpc('coffre_contenu', { p_demande: e.demande.id }).then(({ data, error }) => {
      if (!vivant) return;
      const c = (error ? null : data) as { acces?: string; nb_pieces?: number; engagement?: EspaceMoteur['engagement'] } | null;
      setLu(c ? { acces: String(c.acces ?? ''), nb: Number(c.nb_pieces ?? 0), engagement: c.engagement ?? null } : null);
    }, () => { if (vivant) setLu(null); });
    return () => { vivant = false; };
  }, [ctx.sb, e, suit]);
  const acces = accesPiecesAide(e, lu?.acces);
  const engagement = relais ? e.engagement : lu?.engagement;
  // l'accompagnante : le panneau dès qu'un papier est au coffre (ou qu'une ligne du coffre est reçue)
  const montrerEngagement = acces === 'signer' && !!engagement && (relais || (lu?.nb ?? 0) > 0 || lignesCoffreRecues(e.dossier, aide.id));
  const pieces = relais ? piecesDeLAide(e.pieces ?? [], aide.id) : e.pieces ?? [];
  const aRanger = pieces.filter((x) => !x.ligne_id && !x.remplacee && (x.aide_id === aide.id || (!relais && !x.aide_id)));
  const lignesM = lignes.filter((l) => l.va === 'M' && l.demandee && l.etat !== 'recue');
  const ouvrir = async (x: PieceMoteur, telecharger = false) => {
    setErr(''); setSecours(null);
    const nom = nomAffiche(x, fiche.dossier?.find((l) => l.id === x.ligne_id)?.nature);
    const fenetre = telecharger ? null : fenetreImmediate();
    const r = await fetch('/api/coffre/fichier', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ piece: x.id, telecharger }) })
      .then((y) => y.json()).catch(() => ({ erreur: 'Le papier ne s’ouvre pas. Vérifiez la connexion, puis réessayez.' }));
    if (r?.url) { if (telecharger) await telechargerDepuis(r.url, nom); else if (!chargerFenetre(fenetre, r.url)) setSecours({ url: r.url, nom }); return; }
    fenetre?.close(); setErr(r?.erreur || 'Le papier ne s’ouvre pas.');
  };
  const marquer = async (ligne: string, raison: string) => {
    const r = await pieceARefaire(ctx.sb, aide.id, ligne, raison);
    if (r.error) { setErr(phraseErreur(r.error)); return; }
    setRefaire(null); ctx.fait(`${ctx.prenom} lit que ce papier est à refaire, et pourquoi.`);
  };
  const ranger = async (piece: string, ligne: string) => {
    const r = await rangerPiece(ctx.sb, piece, aide.id, ligne);
    if (r.error) { setErr(phraseErreur(r.error)); return; }
    ctx.fait('Le papier est rangé sur sa ligne.');
  };
  const nomLigne = (id: string) => fiche.dossier?.find((l) => l.id === id);
  return (
    <div className="mt" data-dossier-equipe>
      {e.niveau === 'equipe' && (e.nb_pieces_coffre ?? 0) > 0 && <p className="mt-alerte">{e.nb_pieces_coffre} papier(s) au coffre. Seules la personne qui accompagne et la direction du pôle les ouvrent.</p>}
      {montrerEngagement && (
        <div data-engagement-relais={relais ? '' : undefined} data-engagement-suivi={relais ? undefined : ''} style={{ display: 'grid', gap: 8 }}>
          <p className="mt-alerte" style={{ margin: 0 }}>{relais ? PHRASE_ENGAGEMENT_RELAIS : PHRASE_ENGAGEMENT_SUIVI}</p>
          <Engagement e={engagement!} signe={() => ctx.fait(relais ? 'Engagement signé : les papiers de cette aide s’ouvrent maintenant.' : 'Engagement signé : les papiers du coffre s’ouvrent maintenant.')} />
        </div>)}
      {!lignes.length && <p className="mt-sous">Aucun papier demandé pour l’instant. La liste part avec le compte rendu de l’appel.</p>}
      {lignes.map((l) => {
        const f = nomLigne(l.ligne_id);
        const p = l.piece_id ? pieces.find((x) => x.id === l.piece_id) : undefined;
        const ok = l.etat === 'recue' || l.etat === 'faite_famille';
        return (
          <div key={l.ligne_id} className={`mt-ligne${ok ? ' ok' : l.etat === 'a_refaire' ? ' refaire' : ''}`} data-ligne-equipe={l.ligne_id} data-etat={l.etat}>
            <span className="st" aria-hidden="true">{ok ? '✓' : l.etat === 'a_refaire' ? '!' : ''}</span>
            <div>
              <b>{l.nom}</b>
              <p className="pq">{l.va === 'S' ? 'Donné au service par la famille' : l.va === 'M' ? 'Au coffre' : 'Sans papier'} · {ETATS[l.etat] ?? l.etat}{l.demandee ? '' : ' · pas encore demandé'}{l.compte ? ' · compte dans la barre' : ''}</p>
              {(l.attente_relecture || f?.attente_relecture) && <MentionRelecture />}
              {p && l.va === 'M' && acces === 'ouvrir' && (
                <div className="ou">
                  <button type="button" className="btn o sm" onClick={() => ouvrir(p)}>Voir</button>
                  <button type="button" className="btn o sm" onClick={() => ouvrir(p, true)}>Télécharger</button>
                  {l.etat === 'recue' && (refaire === l.ligne_id
                    ? <span className="mt-pilules">{RAISONS.map(([k, t]) => <button key={k} type="button" onClick={() => marquer(l.ligne_id, k)}>{t}</button>)}</span>
                    : <button type="button" className="btn o sm" onClick={() => setRefaire(l.ligne_id)}>À refaire</button>)}
                </div>)}
            </div>
          </div>);
      })}
      {aRanger.length > 0 && acces === 'ouvrir' && <div><p className="mt-lab">Papiers à ranger</p>
        {aRanger.map((x) => (
          <div key={x.id} className="mt-ligne"><span className="st" aria-hidden="true" /><div><b>{nomAffiche(x)}</b>
            <div className="ou">
              <button type="button" className="btn o sm" onClick={() => ouvrir(x)}>Voir</button>
              <button type="button" className="btn o sm" onClick={() => ouvrir(x, true)}>Télécharger</button>
              {!relais && lignesM.length > 0 && <select className="mt-champ" style={{ width: 'auto', minHeight: 40, padding: '0 10px' }} defaultValue="" aria-label="Ranger sur la ligne" onChange={(ev) => ev.target.value && ranger(x.id, ev.target.value)}>
                <option value="">Ranger sur…</option>{lignesM.map((l) => <option key={l.ligne_id} value={l.ligne_id}>{l.nom}</option>)}</select>}
            </div></div></div>))}</div>}
      {secours && <p className="mt-note">Le navigateur a bloqué la fenêtre : <a href={secours.url} target="_blank" rel="noopener noreferrer">ouvrir « {secours.nom} »</a>.</p>}
      {err && <p className="mt-erreur" role="alert">{err}</p>}
    </div>
  );
}
