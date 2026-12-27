'use client';
// « Courrier extérieur » d'un dossier (lot L13) : fil des échanges avec les services (envoyés et reçus), adresse de réponse
// du dossier, accord de la famille, « Écrire à un service ». Réservé au référent et à la direction du pôle (la base décide) ;
// rien ne s'affiche si la base n'a pas encore le lot L13.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { Feuille, Ico, copier } from '@/components/admin/outils';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import EcrireService, { type Depart } from './EcrireService';
import { MOYENS_ACCORD, TRI, absente, erreurCourrier, libMoyen, taille, type FilCourrier, type MessageCourrier, type PieceCourrier } from './commun';
import './courrier.css';

const quand = (iso: string) => `${fmtDate(iso, { day: 'numeric', month: 'short' })} à ${fmtHeure(iso)}`;

export async function ouvrirPieceRecue(chemin?: string) {
  if (!chemin) return;
  const { data, error } = await createClient().storage.from('courrier').createSignedUrl(chemin, 120);
  if (error || !data?.signedUrl) { toast('La pièce n’a pas pu être ouverte.', { type: 'err' }); return; }
  window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
}

export function Pieces({ pieces, recues }: { pieces: PieceCourrier[]; recues?: boolean }) {
  if (!pieces?.length) return null;
  return (
    <div className="cr-pieces">
      {pieces.map((p, i) => recues
        ? <button key={p.chemin ?? i} type="button" className="cr-piece" onClick={() => ouvrirPieceRecue(p.chemin)}><Ico n="piece" />{p.nom}{p.taille ? ` · ${taille(p.taille)}` : ''}</button>
        : <span key={p.id ?? i} className="cr-piece"><Ico n="piece" />{p.nom}</span>)}
    </div>);
}

function Bulle({ m, reprendre, recharger }: { m: MessageCourrier; reprendre: (m: MessageCourrier) => void; recharger: () => void }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(m.sens === 'entrant' && !m.lu);
  const long = (m.corps ?? '').length > 420;
  const lu = async () => {
    const { error } = await sb.rpc('courrier_lu', { p_message: m.id });
    if (error) { toast(erreurCourrier(error), { type: 'err' }); return; }
    toast('Réponse marquée comme lue.'); recharger();
  };
  const transmettre = async () => {
    if (!(await confirmer({ question: 'Transmettre cette réponse à la famille ?', detail: 'Le texte du service part dans les échanges du dossier (la famille est prévenue). Les pièces jointes ne sont pas transmises : ajoutez-les au besoin dans les pièces du dossier.', oui: 'Transmettre' }))) return;
    const { error } = await sb.rpc('courrier_transmettre', { p_message: m.id, p_texte: null });
    if (error) { toast(erreurCourrier(error), { type: 'err' }); return; }
    toast('Réponse transmise à la famille.'); recharger();
  };
  const supprimer = async () => {
    if (!(await confirmer({ question: 'Supprimer ce brouillon ?', oui: 'Supprimer', danger: true }))) return;
    await sb.rpc('courrier_supprimer_brouillon', { p_message: m.id }); recharger();
  };
  const etat = m.sens === 'sortant' ? (
    m.statut === 'envoye' ? <span className="cr-etat"><Ico n="ok" taille={18} />Envoyé{m.par ? ` par ${m.par}` : ''}</span>
      : m.statut === 'echec' ? <span className="cr-etat err"><Ico n="alerte" taille={18} />{m.erreur || 'L’envoi a échoué.'}</span>
      : m.statut === 'a_envoyer' ? <span className="cr-etat">Envoi en cours…</span>
      : <span className="cr-etat err"><Ico n="crayon" taille={18} />Brouillon{m.erreur ? ` : ${m.erreur}` : ''}</span>) : null;
  return (
    <li className={`cr-bulle ${m.sens}${m.sens === 'entrant' && !m.lu ? ' non-lu' : ''}`}>
      <span className="cr-qui">{m.sens === 'entrant' ? <>{m.service_nom || m.de_nom || 'Un service'}{m.de_adresse ? <span className="cr-meta">{m.de_adresse}</span> : null}</> : <>À {m.service_nom || m.a_adresses?.[0]}</>}
        <span className="cr-meta">{quand(m.le)}</span></span>
      {m.objet && <span className="cr-objet">{m.objet}</span>}
      {m.corps && <p className={`cr-corps${long && !ouvert ? ' replie' : ''}`}>{m.corps}</p>}
      {long && <button type="button" className="cr-lien" style={m.sens === 'sortant' ? { color: '#D8C3A5' } : undefined} onClick={() => setOuvert((o) => !o)}>{ouvert ? 'Replier' : 'Lire tout'}</button>}
      <Pieces pieces={m.pieces} recues={m.sens === 'entrant'} />
      {m.sens === 'entrant' && <span className="cr-meta">{[m.tri ? TRI[m.tri] : '', m.lu ? 'lu' : 'pas encore lu', m.transmis ? 'transmis à la famille' : ''].filter(Boolean).join(' · ')}</span>}
      {etat}
      {m.sens === 'entrant' && (
        <div className="cr-actions">
          {!m.lu && <button type="button" className="cr-btn sm" onClick={lu}><Ico n="ok" />J’ai lu</button>}
          {!m.transmis && <button type="button" className="cr-btn sm contour" onClick={transmettre}>Transmettre à la famille</button>}
        </div>)}
      {m.sens === 'sortant' && (m.statut === 'brouillon' || m.statut === 'echec') && (
        <div className="cr-actions">
          <button type="button" className="cr-btn sm doux" onClick={() => reprendre(m)}>{m.statut === 'echec' ? 'Réessayer' : 'Reprendre'}</button>
          <button type="button" className="cr-lien" style={{ color: '#D8C3A5' }} onClick={supprimer}>Supprimer</button>
        </div>)}
    </li>);
}

export default function CourrierDossier({ demande, prenom, compact }: { demande: string; prenom?: string; compact?: boolean }) {
  const sb = createClient();
  const [fil, setFil] = useState<FilCourrier | null>(null);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'refuse' | 'absent' | 'erreur'>('charge');
  const [ecrire, setEcrire] = useState(false);
  const [depart, setDepart] = useState<Depart | null>(null);
  const [accordOuvert, setAccordOuvert] = useState(false);
  const [moyen, setMoyen] = useState('');

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('courrier_de_demande', { p_demande: demande });
    if (error) { setEtat(absente(error) ? 'absent' : error.hint === 'dk_courrier_refuse' || /réservé/i.test(error.message ?? '') ? 'refuse' : 'erreur'); return; }
    setFil(data as FilCourrier); setEtat('ok');
  }, [sb, demande]);
  useEffect(() => { setEtat('charge'); setFil(null); charger(); }, [charger]);

  if (etat === 'absent') return null;
  const titre = <h2 id={`cr-t-${demande}`}>Courrier extérieur</h2>;
  if (etat === 'charge') return <section className="cr cr-carte" aria-labelledby={`cr-t-${demande}`}>{titre}<div className="cr-squelette" aria-hidden="true" /></section>;
  if (etat === 'refuse') return compact ? null : <section className="cr cr-carte" aria-labelledby={`cr-t-${demande}`}>{titre}<p className="cr-meta">Les échanges avec les services (CAF, préfecture…) sont réservés au référent du dossier et à la direction du pôle.</p></section>;
  if (etat === 'erreur' || !fil) return <section className="cr cr-carte" aria-labelledby={`cr-t-${demande}`}>{titre}<p className="cr-meta">Le courrier n’a pas pu être chargé.</p><button className="cr-btn sm contour" onClick={charger}>Réessayer</button></section>;

  const nonLus = fil.messages.filter((m) => m.sens === 'entrant' && !m.lu).length;
  const reprendre = (m: MessageCourrier) => { setDepart({ objet: m.objet ?? '', corps: m.corps ?? '', email: m.a_adresses?.[0], nom: m.service_nom ?? '', pieces: m.pieces.map((p) => p.id!).filter(Boolean) }); setEcrire(true); };
  const noterAccord = async () => {
    if (!moyen) return;
    const { error } = await sb.rpc('courrier_noter_accord', { p_demande: demande, p_moyen: moyen });
    if (error) { toast(erreurCourrier(error), { type: 'err' }); return; }
    setAccordOuvert(false); toast('Accord de la famille noté.'); charger();
  };
  const copierAdresse = async (t: string) => { if (await copier(t)) toast('Adresse copiée.'); };

  return (
    <section className="cr cr-carte" aria-labelledby={`cr-t-${demande}`} id="courrier">
      <div className="cr-tete">
        <div>{titre}<p className="cr-meta">Les échanges par e-mail avec les services (CAF, préfecture, consulat, mairie…) pour {fil.numero}.</p></div>
        {nonLus > 0 && <span className="cr-pastille ok"><span className="cr-compte">{nonLus}</span> réponse{nonLus > 1 ? 's' : ''} à lire</span>}
      </div>

      {!fil.accord ? (
        <div className="cr-alerte" role="note">
          <b>La famille n’a pas encore donné son accord pour qu’on écrive à un service.</b>
          <span>Demandez-le-lui (téléphone, échanges, permanence). Sans son accord, rien ne part.</span>
          <button className="cr-btn sm" style={{ justifySelf: 'start' }} onClick={() => setAccordOuvert(true)}>Noter son accord</button>
        </div>
      ) : fil.accord_note ? <p className="cr-meta"><Ico n="ok" taille={18} /> Accord de la famille noté {libMoyen(fil.accord_note.moyen)}, le {fmtDate(fil.accord_note.le, { dateStyle: 'medium' })}{fil.accord_note.par ? ` par ${fil.accord_note.par}` : ''}.</p> : null}

      {fil.messages.length ? <ul className="cr-fil">{fil.messages.map((m) => <Bulle key={m.id} m={m} reprendre={reprendre} recharger={charger} />)}</ul>
        : <div className="cr-vide"><p>Aucun échange avec un service pour l’instant.</p><p className="cr-meta">Écrivez à la CAF, à la préfecture ou au consulat : leur réponse arrivera ici, et vous serez prévenu.</p></div>}

      {fil.ouverte && <button className="cr-btn plein" disabled={!fil.accord} onClick={() => { setDepart(null); setEcrire(true); }}><Ico n="mail" />Écrire à un service</button>}

      {fil.adresse_dossier && (
        <details className="cr-carte doux">
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Adresses de ce dossier</summary>
          <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
            <p className="cr-meta">Les services répondent à l’adresse propre au dossier (elle est mise d’office en « Répondre à ») ; leurs réponses se rangent ici toutes seules{fil.sante ? ', après confirmation par la direction de Solidarité (dossier de santé)' : ''} :</p>
            <div className="cr-adresse"><code>{fil.adresse_dossier}</code><button className="cr-lien" onClick={() => copierAdresse(fil.adresse_dossier!)}>Copier</button></div>
            <p className="cr-meta">Un e-mail reçu ailleurs (votre Gmail, par exemple) ? Transférez-le à <b>{fil.expediteur.a_trier}</b> en gardant « {fil.numero} » dans l’objet : il arrive dans « Courrier à trier » avec ce dossier déjà proposé, la direction du pôle le range en un clic.</p>
          </div>
        </details>)}

      <EcrireService fil={fil} ouverte={ecrire} fermer={() => setEcrire(false)} fait={charger} prenom={prenom} depart={depart} />
      <Feuille titre="Noter l’accord de la famille" ouverte={accordOuvert} fermer={() => setAccordOuvert(false)}
        pied={<div className="cr cr-actions" style={{ display: 'flex' }}><button className="cr-btn" disabled={!moyen} onClick={noterAccord}>Noter l’accord</button><button className="cr-btn contour" onClick={() => setAccordOuvert(false)}>Annuler</button></div>}>
        <div className="cr">
          <p>La famille accepte que la maison écrive aux services pour ce dossier et leur envoie les pièces utiles. Comment l’a-t-elle dit ?</p>
          <div className="cr-choix" role="radiogroup" aria-label="Comment la famille a donné son accord">
            {MOYENS_ACCORD.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={moyen === k} aria-pressed={moyen === k} className="cr-option" onClick={() => setMoyen(k)}><span><b>{l}</b></span></button>)}
          </div>
          <p className="cr-meta">L’accord est noté au journal, avec votre nom.</p>
        </div>
      </Feuille>
    </section>
  );
}
