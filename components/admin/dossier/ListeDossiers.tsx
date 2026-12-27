'use client';
// Les dossiers DOS- de la personne : en cours, clos, faits pour ses proches. Chaque carte se déplie : la demande,
// ce que la famille a répondu, le fil des échanges et les pièces, seulement quand la base les renvoie (niveau « complet »).
// Le traitement (statut, référent, réponse) se fait dans l'écran de la demande : bouton « Ouvrir la demande ».
import { useEffect, useRef, useState } from 'react';
import { STATUTS_DEMANDE, fmtDate, TON_STATUT } from '@/lib/donnees';
import { pairesReponses } from '@/components/guides/guides';
import { estOuverte, type DemandeDossier } from '@/lib/dossier';
import { Ico, useAdmin } from '../outils';

const TON = TON_STATUT; // mêmes couleurs que l'espace des familles
const ETAT_PIECE: Record<string, string> = { demandee: 'Demandée', recue: 'Reçue', acceptee: 'Acceptée', a_refaire: 'À refaire' };

export function ilYA(iso: string) {
  const h = (Date.now() - +new Date(iso)) / 3600e3;
  if (h < 1) return 'il y a moins d’une heure';
  if (h < 24) return `il y a ${Math.floor(h)} h`;
  const j = Math.floor(h / 24);
  return j < 60 ? `il y a ${j} jour${j > 1 ? 's' : ''}` : `le ${fmtDate(iso, { dateStyle: 'medium' })}`;
}

/** Où se traite une demande pour la personne connectée (null : elle ne la traite pas depuis le back-office).
 *  Membre du pôle : tableau du pôle. Gouvernement référent hors pôle (niveau « complet ») : écran de traitement des Demandes.
 *  Sinon rien : le gouvernement ne lit pas les échanges famille–pôle (décision du président). */
export function useOuvrirDemande() {
  const { aller, gouv, poles } = useAdmin();
  return (x: { id: string; pole_id?: string | null; niveau?: string }) => {
    const p = poles.find((q) => q.id === x.pole_id && q.fonction !== 'jeune_releve');
    if (p) return () => aller(gouv ? 'poles' : 'pole', `${p.id}/${x.id}`);
    if (gouv && x.niveau === 'complet') return () => aller('demandes', `traiter/${x.id}`);
    return null;
  };
}

export default function ListeDossiers({ dossiers, pourProches, focus, prenom }: { dossiers?: DemandeDossier[]; pourProches?: DemandeDossier[]; focus?: string; prenom: string }) {
  const ouverts = (dossiers ?? []).filter((x) => estOuverte(x.statut));
  const clos = (dossiers ?? []).filter((x) => !estOuverte(x.statut));
  const [voirClos, setVoirClos] = useState(!!focus && clos.some((x) => x.id === focus));
  const [voirProches, setVoirProches] = useState(!!focus && (pourProches ?? []).some((x) => x.id === focus));

  if (!dossiers?.length && !pourProches?.length) return <p className="muted">Aucun dossier que vous puissiez voir pour {prenom}.</p>;
  return (
    <div className="ad-pile">
      {dossiers && (
        <section className="ad-pile" aria-labelledby="t-do-cours">
          <h2 id="t-do-cours" className="ad-h2">En cours <span className="ad-compte">{ouverts.length}</span></h2>
          {!ouverts.length ? <p className="muted">Aucun dossier en cours.</p> : <ul className="ad-liste">{ouverts.map((x) => <CarteDossier key={x.id} x={x} focus={focus === x.id} />)}</ul>}
        </section>)}
      {clos.length > 0 && (
        <section className="ad-pile">
          <button type="button" className="ad-do-repli" aria-expanded={voirClos} onClick={() => setVoirClos((v) => !v)}>
            <b>Clos</b><span className="ad-compte">{clos.length}</span><Ico n={voirClos ? 'haut' : 'bas'} /></button>
          {voirClos && <ul className="ad-liste">{clos.map((x) => <CarteDossier key={x.id} x={x} focus={focus === x.id} />)}</ul>}
        </section>)}
      {!!pourProches?.length && (
        <section className="ad-pile">
          <button type="button" className="ad-do-repli" aria-expanded={voirProches} onClick={() => setVoirProches((v) => !v)}>
            <b>Faits pour ses proches</b><span className="ad-compte">{pourProches.length}</span><Ico n={voirProches ? 'haut' : 'bas'} /></button>
          {voirProches && <ul className="ad-liste">{pourProches.map((x) => <CarteDossier key={x.id} x={x} focus={focus === x.id} versPersonne />)}</ul>}
        </section>)}
    </div>
  );
}

function CarteDossier({ x, focus, versPersonne }: { x: DemandeDossier; focus?: boolean; versPersonne?: boolean }) {
  const { aller } = useAdmin();
  const ouvrirDemande = useOuvrirDemande()(x);
  const [ouvert, setOuvert] = useState(!!focus);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focus) setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120); }, [focus]);

  if (x.niveau === 'confidentiel') return (
    <li className="ad-do-carte confidentiel">
      <div className="ad-do-carte-tete">
        <span className="ad-cd-haut"><span className="pastille"><Ico n="cadenas" taille={18} /> Confidentiel</span><span className={`pastille ${TON[x.statut] ?? ''}`}>{STATUTS_DEMANDE[x.statut] ?? x.statut}</span></span>
        <b>Accompagnement confidentiel{x.pole ? ` · ${x.pole}` : ''}</b>
        <span className="small">Contenu réservé au référent et à la direction du pôle Solidarité.</span>
      </div>
    </li>);

  const paires = pairesReponses(x.reponses);
  // Niveau « supervision » (D1) : ni description, ni réponses, ni fil, ni pièces ; seulement les indicateurs (nb de messages, de pièces)
  const detail = !!(x.description || paires.length || x.fil || x.pieces || x.nb_messages != null);
  const titre = x.objet || x.service || 'Demande';
  return (
    <li ref={ref} className={`ad-do-carte${focus ? ' focus' : ''}`}>
      <button type="button" className="ad-do-carte-tete" aria-expanded={detail ? ouvert : undefined} onClick={() => detail && setOuvert((o) => !o)} disabled={!detail}>
        <span className="ad-cd-haut">
          {x.numero && <span className="ad-do-num">{x.numero}</span>}
          <span className={`pastille ${TON[x.statut] ?? ''}`}>{STATUTS_DEMANDE[x.statut] ?? x.statut}</span>
          {x.urgente && <span className="pastille err">Urgent</span>}
          {x.en_retard && <span className="pastille err">En retard</span>}
        </span>
        <b>{titre}</b>
        <span className="small">{[x.service !== titre ? x.service : '', x.pole, `ouvert le ${fmtDate(x.created_at, { dateStyle: 'medium' })}`].filter(Boolean).join(' · ')}</span>
        <span className="small">{[x.referent ? `Référent : ${x.referent}` : x.niveau !== 'famille' ? 'Sans référent' : '',
          x.dernier_echange ? `${x.dernier_echange.de === 'famille' ? 'la famille a écrit' : 'l’équipe a répondu'} ${ilYA(x.dernier_echange.le)}` : '',
          x.par_un_proche && x.auteur ? `demandé par ${x.auteur}` : ''].filter(Boolean).join(' · ')}</span>
        {detail && <Ico n={ouvert ? 'haut' : 'bas'} className="ad-do-fleche" />}
      </button>
      {ouvert && detail && (
        <div className="ad-do-detail">
          {x.description && <p className="ad-texte">{x.description}</p>}
          {paires.length > 0 && (
            <div className="ad-pile">
              <p className="lab">Ce que la famille a répondu</p>
              <dl className="ad-rep-liste">{paires.map(([q, r]) => <div key={q}><dt>{q}</dt><dd>{r}</dd></div>)}</dl>
            </div>)}
          {x.fil && (
            <div className="ad-pile">
              <p className="lab">Échanges {x.nb_messages != null ? `(${x.nb_messages})` : ''}</p>
              {!x.fil.length ? <p className="muted">Aucun message pour le moment.</p> : (
                <ul className="ad-fil">
                  {x.fil.map((m, i) => (
                    <li key={m.id ?? i} className={`${m.interne ? 'interne' : ''} ${m.de === 'famille' ? 'membre' : 'equipe'}`}>
                      <span className="ad-fil-qui">{m.qui ?? (m.de === 'famille' ? 'La famille' : 'L’équipe')}{m.interne ? ' · note interne' : ''} · {fmtDate(m.le, { dateStyle: 'short', timeStyle: 'short' })}</span>
                      <p>{m.texte}</p>
                    </li>))}
                </ul>)}
            </div>)}
          {!x.fil && x.nb_messages != null && <p className="small">{x.nb_messages} message{x.nb_messages > 1 ? 's' : ''} échangé{x.nb_messages > 1 ? 's' : ''} avec la famille{x.nb_pieces ? ` · ${x.nb_pieces} pièce${x.nb_pieces > 1 ? 's' : ''}` : ''}. Les échanges restent entre la famille et le pôle.</p>}
          {x.pieces && x.pieces.length > 0 && (
            <div className="ad-pile">
              <p className="lab">Pièces</p>
              <ul className="ad-do-pieces">{x.pieces.map((p) => <li key={p.id}><Ico n="piece" taille={22} /><span>{p.libelle || p.nom_fichier || p.nature || 'Pièce'}</span><em>{ETAT_PIECE[p.etat ?? ''] ?? p.etat}</em></li>)}</ul>
            </div>)}
        </div>)}
      {(ouvrirDemande || (versPersonne && x.personne_id)) && (
        <div className="ad-item-actions ad-do-actions">
          {ouvrirDemande && <button className="btn sm" onClick={ouvrirDemande}>Ouvrir la demande</button>}
          {versPersonne && x.personne_id && <button className="btn o sm" onClick={() => aller('dossier', x.personne_id)}>Dossier de la personne</button>}
        </div>)}
    </li>
  );
}
