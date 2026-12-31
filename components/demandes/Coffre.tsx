'use client';
// Le coffre confidentiel d'une demande (coffre_pieces.sql). Côté famille : ce qui est protégé, qui l'a ouvert et quand,
// « Retirer ». Côté équipe : l'engagement de confidentialité à signer avant tout premier accès, les numéros protégés
// (« Afficher » est noté au journal, que la famille voit), « Effacer » après la démarche, et « Masquer un passage »
// (numéro ou détail de santé écrit en clair). Rien n'est affiché si la base n'a pas encore le coffre.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { LIB_ACTION } from '@/lib/coffre';
import './demandes.css';

type R = Record<string, any>;
export type MessagePourMasque = { id: string; libelle: string };

const quand = (d?: string | null) => (d ? `le ${fmtDate(d, { day: 'numeric', month: 'short' })} à ${fmtHeure(d)}` : '');
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

function Journal({ lignes, famille }: { lignes: R[]; famille: boolean }) {
  if (!lignes?.length) return <p className="muted" style={{ margin: 0 }}>{famille ? 'Personne de l’équipe n’a encore ouvert vos documents protégés.' : 'Aucune ouverture pour le moment.'}</p>;
  return (
    <ul className="cf-journal">
      {lignes.slice(0, 30).map((j, i) => (
        <li key={i}><b>{j.qui}</b>{j.role && j.qui !== 'Vous' && j.role !== 'famille' ? ` (${j.role})` : ''} {LIB_ACTION[j.action] ?? j.action}
          {j.objet && j.action !== 'masquage' ? ` « ${j.objet} »` : j.action === 'masquage' && j.objet ? ` : ${j.objet.toLowerCase()}` : ''} <small>{quand(j.le)}</small></li>))}
    </ul>
  );
}

/** Le panneau de l'engagement de confidentialité (exporté : la vue relais du moteur le montre aussi, même texte, même signature). */
export function Engagement({ e, signe, ancre }: { e: R; signe: () => void; ancre?: string }) {
  const sb = createClient();
  const [lu, setLu] = useState(false); const [envoi, setEnvoi] = useState(false); const [err, setErr] = useState('');
  const signer = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('signer_engagement_confidentialite', { p_version: e.version });
    setEnvoi(false);
    if (error) { setErr(error.message || 'La signature n’est pas enregistrée. Réessayez.'); return; }
    signe();
  };
  return (
    <div className="cf-engagement" id={ancre} tabIndex={-1}>
      <p style={{ margin: 0 }}><b>Avant d’ouvrir le coffre, signez l’engagement de confidentialité.</b> Une seule fois : il vaut pour toutes les demandes.</p>
      <div className="cf-texte" tabIndex={0} aria-label="Texte de l’engagement">{String(e.texte ?? '')}</div>
      <label className="gd-accord"><input type="checkbox" checked={lu} onChange={(x) => setLu(x.target.checked)} />
        <span>J’ai lu cet engagement et je m’engage à le respecter.</span></label>
      <button type="button" className="btn sm" style={{ justifySelf: 'start' }} disabled={!lu || envoi} onClick={signer}>{envoi ? 'Signature…' : 'Je signe l’engagement'}</button>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

/** « Masquer un passage » : le passage exact est retiré du texte (et des notifications déjà créées dans l'application). */
export function MasquerPassage({ demande, messages, fait, famille = false }: { demande: string; messages: MessagePourMasque[]; fait: () => void; famille?: boolean }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [source, setSource] = useState(''); const [extrait, setExtrait] = useState(''); const [genre, setGenre] = useState<'numero' | 'sante' | 'autre'>('numero');
  const [envoi, setEnvoi] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  if (!ouvert) return (<>
    <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => { setOuvert(true); setOk(''); }}>
      {famille ? 'Retirer un passage de ce que j’ai écrit (numéro, détail de santé)' : 'Masquer un passage écrit en clair (numéro, détail de santé)'}</button>
    {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
  </>);
  const masquer = async () => {
    setEnvoi(true); setErr(''); setOk('');
    const { data, error } = await sb.rpc('coffre_masquer_passage', { p_demande: demande, p_message: source || null, p_extrait: extrait, p_genre: genre });
    setEnvoi(false);
    if (error) { setErr(error.message || 'Le passage n’a pas été masqué. Réessayez.'); return; }
    setExtrait(''); setOuvert(false);
    setOk(genre === 'sante' && !(data as R)?.garde
      ? 'Le détail de santé est retiré du texte. Il n’est gardé nulle part (la santé se traite au pôle Solidarité, avec l’accord de la personne).'
      : 'Le passage est retiré du texte et rangé au coffre.');
    fait();
  };
  return (
    <form className="cf-masque" onSubmit={(e) => { e.preventDefault(); if (extrait.trim().length >= 3) masquer(); }}>
      <p className="pc-sous" style={{ margin: 0 }}>Masquer un passage</p>
      <label className="champ"><span>Où est-il écrit ?</span>
        <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">{famille ? 'Ma demande (objet, précisions, réponses)' : 'La demande (objet, précisions, réponses)'}</option>
          {messages.map((m) => <option key={m.id} value={m.id}>{m.libelle}</option>)}
        </select></label>
      <label className="champ"><span>Copiez le passage exact à masquer</span>
        <textarea className="input" value={extrait} maxLength={2000} onChange={(e) => { setExtrait(e.target.value); setErr(''); }} placeholder="Exemple : je dois me faire opérer du genou en janvier" /></label>
      <div className="puces" role="radiogroup" aria-label="Ce que c’est">
        {([['numero', 'Un numéro'], ['sante', 'Un détail de santé'], ['autre', 'Autre chose']] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" className="puce-choix" aria-checked={genre === k} onClick={() => setGenre(k)}>{l}</button>))}
      </div>
      <small className="muted">Le passage disparaît du texte et des notifications de l’application. Un e-mail déjà parti ne se rappelle pas.</small>
      <span className="em-actions"><button className="btn sm" disabled={envoi || extrait.trim().length < 3}>{envoi ? 'Un instant…' : 'Masquer'}</button>
        <button type="button" className="btn sm o" onClick={() => setOuvert(false)}>Annuler</button></span>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
    </form>
  );
}

export default function Coffre({ demande, cote, messages = [], apresChangement, surAcces }: {
  demande: string; cote: 'famille' | 'equipe'; messages?: MessagePourMasque[]; apresChangement?: () => void;
  /** Côté équipe : l'accès au coffre ('equipe' | 'engagement' | 'aucun') et le nombre de papiers au coffre, pour que « Pièces »
   *  dise la vérité (hotfix-pieces : et ce qu'il faut faire pour les ouvrir). */
  surAcces?: (acces: string, nbPieces: number) => void;
}) {
  const sb = createClient();
  const [c, setC] = useState<R | null>(null);
  const [vus, setVus] = useState<Record<string, string>>({});
  const [confirme, setConfirme] = useState<string | null>(null);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('coffre_contenu', { p_demande: demande });
    setC(error ? null : (data as R));
    if (!error) surAcces?.(String((data as R)?.acces ?? 'aucun'), Number((data as R)?.nb_pieces ?? 0));
  }, [sb, demande]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { charger(); }, [charger]);
  const apres = () => { charger(); apresChangement?.(); };

  const voir = async (id: string) => {
    if (vus[id]) { setVus(({ [id]: _, ...reste }) => reste); return; }
    setErr('');
    const { data, error } = await sb.rpc('coffre_voir_numero', { p_id: id });
    if (error) { setErr(error.message || 'Le numéro ne s’affiche pas. Réessayez.'); return; }
    setVus((v) => ({ ...v, [id]: String(data ?? '') }));
    setTimeout(() => setVus(({ [id]: _, ...reste }) => reste), 60000);   // masqué de nouveau au bout d'une minute
    if (cote === 'equipe') charger();
  };
  const retirer = async (id: string) => {
    setErr(''); setOk(''); setConfirme(null);
    const { error } = await sb.rpc('coffre_retirer', { p_piece: null, p_numero: id });
    if (error) { setErr(error.message || 'Le numéro n’a pas été retiré. Réessayez.'); return; }
    setOk(cote === 'famille' ? 'Le numéro est retiré du coffre.' : 'Le numéro est effacé du coffre.');
    apres();
  };

  if (!c) return null;
  const acces = c.acces as string;
  const nbP = Number(c.nb_pieces ?? 0), nbN = Number(c.nb_numeros ?? 0);
  const numeros: R[] = c.numeros ?? [];
  const journal: R[] = c.journal ?? [];
  const delai = Number(c.delai_jours ?? 30);
  const effacement = c.efface_le ? `Effacement prévu ${quand(c.efface_le)}.` : `Les documents, les numéros et les précisions écrites par la famille sont effacés de l’application ${delai} jours après la fin de la demande.`;
  const qui = c.referent ? `${String(c.referent).split(' ')[0]}, qui suit votre demande,` : 'la personne qui suivra votre demande';

  // ------------------------------------------------------------------ Famille
  if (cote === 'famille') {
    if (!nbP && !nbN && !journal.length) return null;
    return (
      <section className="panneau cf-coffre" aria-labelledby={`cf-${demande}`}>
        <h2 className="es-lab" id={`cf-${demande}`} style={{ margin: 0 }}>Vos documents protégés</h2>
        <p style={{ margin: 0 }}>{[nbP ? pluriel(nbP, 'document', 'documents') : '', nbN ? pluriel(nbN, 'numéro', 'numéros') : ''].filter(Boolean).join(' et ')} dans le coffre de votre demande.
          Seuls {qui} et le responsable du pôle, ou à défaut son adjoint, peuvent les ouvrir, après avoir signé un engagement de confidentialité. Vous voyez ci-dessous chaque ouverture.</p>
        {numeros.length > 0 && (
          <ul className="em-liste">{numeros.map((n) => (
            <li key={n.id} className="em-piece">
              <span className="em-badge">Coffre</span>
              <span className="em-piece-nom"><b>{vus[n.id] ?? n.apercu}</b><small>{n.origine === 'passage' ? 'Passage masqué' : 'Retiré de votre texte'} {quand(n.le)}</small></span>
              <span className="em-actions">
                {n.genre !== 'sante' && <button type="button" className="lien" onClick={() => voir(n.id)}>{vus[n.id] ? 'Cacher' : 'Voir'}</button>}
                {confirme === n.id
                  ? <><button type="button" className="btn sm danger" onClick={() => retirer(n.id)}>Oui, retirer</button><button type="button" className="btn sm o" onClick={() => setConfirme(null)}>Non</button></>
                  : <button type="button" className="lien" onClick={() => setConfirme(n.id)}>Retirer</button>}
              </span>
            </li>))}</ul>)}
        <p className="pc-sous" style={{ margin: 0 }}>Qui a ouvert vos documents</p>
        <Journal lignes={journal} famille />
        <small className="muted">{effacement} Vous pouvez retirer un document ou un numéro à tout moment.</small>
        {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
        {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      </section>
    );
  }

  // ------------------------------------------------------------------ Équipe
  return (
    <section className="panneau ad-pile cf-coffre" aria-labelledby={`cf-${demande}`}>
      <h2 className="ad-h2" id={`cf-${demande}`}>Coffre confidentiel</h2>
      <p className="small" style={{ margin: 0 }}>{nbP || nbN
        ? `${[nbP ? pluriel(nbP, 'pièce', 'pièces') : '', nbN ? pluriel(nbN, 'numéro', 'numéros') : ''].filter(Boolean).join(' et ')} protégé${nbP + nbN > 1 ? 's' : ''}.`
        : 'Rien dans le coffre pour le moment.'} Seuls la personne qui suit la demande et le responsable du pôle, ou à défaut son adjoint, l’ouvrent, après l’engagement de confidentialité. Chaque ouverture est notée, et la famille la voit.</p>
      {acces === 'aucun' && (nbP > 0 || nbN > 0) && <p className="muted" style={{ margin: 0 }}>Pour y accéder, prenez la demande (vous en devenez la personne qui la suit).</p>}
      {acces === 'engagement' && c.engagement && <Engagement e={c.engagement} signe={apres} ancre={`cf-engagement-${demande}`} />}
      {acces === 'equipe' && (<>
        {numeros.length > 0 && (
          <ul className="em-liste">{numeros.map((n) => (
            <li key={n.id} className="em-piece">
              <span className="em-badge">{n.genre === 'nir' ? 'Sécu' : n.genre === 'iban' || n.genre === 'rib' ? 'Compte' : n.genre === 'sante' ? 'Santé' : 'Passage'}</span>
              <span className="em-piece-nom"><b className={vus[n.id] ? 'cf-valeur' : undefined}>{vus[n.id] ?? n.apercu}</b>
                <small>{n.origine === 'message' ? 'Retiré d’un message' : n.origine === 'passage' ? 'Passage masqué' : 'Retiré de la demande'} {quand(n.le)}</small></span>
              <span className="em-actions">
                <button type="button" className="btn o sm" onClick={() => voir(n.id)}>{vus[n.id] ? 'Cacher' : 'Afficher'}</button>
                {confirme === n.id
                  ? <><button type="button" className="btn sm danger" onClick={() => retirer(n.id)}>Oui, effacer</button><button type="button" className="btn sm o" onClick={() => setConfirme(null)}>Non</button></>
                  : <button type="button" className="lien" onClick={() => setConfirme(n.id)}>Effacer (démarche faite)</button>}
              </span>
            </li>))}</ul>)}
        {nbP > 0 && <p className="muted" style={{ margin: 0 }}>Les pièces du coffre sont dans « Pièces », marquées « Coffre » : « Voir » ou « Télécharger ». Une fois la démarche faite, effacez-les.</p>}
        <p className="pc-sous" style={{ margin: 0 }}>Journal du coffre (la famille le voit)</p>
        <Journal lignes={journal} famille={false} />
        <small className="muted">{effacement}</small>
      </>)}
      <MasquerPassage demande={demande} messages={messages} fait={apres} />
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </section>
  );
}

