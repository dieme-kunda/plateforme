'use client';
// Back-office, fiche d'une demande de stage ou d'emploi : la recherche, les candidatures (les pièces : bloc « Pièces » de FicheDemande),
// et le réseau de la maison (entrepreneurs, membres qui ont un réseau ou peuvent accueillir un jeune).
// Le site propose les bonnes personnes ; le pôle choisit et envoie en un clic une fiche sans nom ni CV.
import { telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Candidatures, OffresPour } from './SuiviEmploi';
import { libType } from './commun';
import './emploi.css';

type R = Record<string, any>;
const STATUT_RELAIS: Record<string, [string, string]> = { envoye: ['Sollicité', ''], peut_aider: ['Peut aider', 'ok'], pas_dispo: ['Pas disponible', 'att'] };

function messageParDefaut(d: R, age?: number | null) {
  const r: R = d.recherche ?? {};
  const qui = age != null ? (age < 18 ? `Un jeune de la famille (${age} ans)` : `Un membre de la famille (${age} ans)`) : 'Un membre de la famille';
  const quoi = libType(r.type)?.toLowerCase() || 'une opportunité';
  const parts = [`${qui} cherche ${r.type === 'emploi' ? 'un emploi' : r.type === 'alternance' ? 'une alternance' : r.type === 'job' ? 'un job' : `un ${quoi}`}`];
  if (r.metier) parts.push(`dans : ${r.metier}`);
  if (r.ville) parts.push(`autour de ${r.ville}`);
  if (r.debut) parts.push(`à partir du ${new Date(r.debut).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`);
  return `${parts.join(', ')}.\n\nPouvez-vous l’accueillir, ou connaissez-vous quelqu’un qui le pourrait ? Répondez simplement dans votre espace, le pôle fait le lien.`;
}

export default function ReseauMaison({ d, peutTraiter }: { d: R; peutTraiter: boolean }) {
  const sb = createClient();
  const [aidants, setAidants] = useState<R[] | null>(null);
  const [choix, setChoix] = useState<Set<string>>(new Set());
  const [age, setAge] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [reponses, setReponses] = useState<R[]>([]);
  const charger = useCallback(async () => {
    if (!peutTraiter) { setAidants([]); return; }
    const { data, error } = await sb.rpc('aidants_pour_demande', { p_demande: d.id });
    if (error) { setErr('La liste du réseau n’a pas pu être chargée.'); setAidants([]); return; }
    setAidants((data as R[]) ?? []);
    const { data: rel } = await sb.from('relais_demandes').select('profil_id,statut,reponse,repondu_le').eq('demande_id', d.id);
    setReponses((rel as R[]) ?? []);
  }, [sb, d.id, peutTraiter]);
  useEffect(() => { charger(); }, [charger]);
  // Message par défaut préparé une fois par demande. Quand on passe à une autre demande, tout repart de zéro :
  // le message, les personnes cochées et les avis de la demande précédente ne doivent jamais partir pour celle-ci.
  useEffect(() => {
    let annule = false;
    setChoix(new Set()); setErr(''); setOk(''); setAge(null); setReponses([]);
    setMessage(messageParDefaut(d));
    if (d.pour_personne_id) {
      sb.from('personnes').select('date_naissance,annee_naissance').eq('id', d.pour_personne_id).maybeSingle().then(({ data }) => {
        if (annule) return;
        const a = data?.date_naissance ? Math.floor((Date.now() - new Date(data.date_naissance).getTime()) / 31557600000) : data?.annee_naissance ? new Date().getFullYear() - data.annee_naissance : null;
        setAge(a);
        // on ne remplace que le texte par défaut, jamais ce que le pôle a commencé à écrire entre-temps
        setMessage((m) => (m === messageParDefaut(d) ? messageParDefaut(d, a) : m));
      });
    }
    return () => { annule = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, d.id, d.pour_personne_id]);
  const [offre, setOffre] = useState<R | null>(null);
  useEffect(() => {
    if (!d.offre_id) return;
    sb.from('offres_pro').select('id,titre,type,structure,ville').eq('id', d.offre_id).maybeSingle().then(({ data }) => {
      if (!data) return;
      sb.rpc('auteur_offre', { p_offre: d.offre_id }).then(({ data: a }) => setOffre({ ...data, auteur: ((a as R[]) ?? [])[0] ?? null }));
    });
  }, [sb, d.offre_id]);
  const libres = useMemo(() => (aidants ?? []).filter((a) => !a.statut_relais), [aidants]);
  const tousChoisis = libres.length > 0 && libres.every((a) => choix.has(a.profil_id));
  const solliciter = async () => {
    setErr(''); setOk('');
    if (!choix.size) return setErr('Choisissez au moins une personne.');
    if (message.trim().length < 20) return setErr('Le message est trop court.');
    setEnvoi(true);
    const { data, error } = await sb.rpc('solliciter_aidants', { p_demande: d.id, p_profils: [...choix], p_message: message.trim() });
    setEnvoi(false);
    if (error) return setErr('La sollicitation n’est pas partie. Réessayez.');
    setOk(`${data} membre${Number(data) > 1 ? 's' : ''} sollicité${Number(data) > 1 ? 's' : ''}. Ils reçoivent une notification et répondent dans leur espace.`);
    setChoix(new Set()); charger(); // l'envoi des notifications est planifié côté base (lot 0)
  };
  const r: R = d.recherche ?? {};
  return (
    <>
      <section className="panneau ad-pile em-admin">
        <h2 className="ad-h2">La recherche</h2>
        <dl className="ad-rep-liste">
          <div><dt>Type</dt><dd>{libType(r.type) || 'Non précisé'}</dd></div>
          {r.metier && <div><dt>Métier ou domaine</dt><dd>{r.metier}</dd></div>}
          {r.ville && <div><dt>Ville</dt><dd>{r.ville}{r.departement ? ` (${r.departement})` : ''}</dd></div>}
          {(r.debut || r.fin) && <div><dt>Dates</dt><dd>{[r.debut && `du ${new Date(r.debut).toLocaleDateString('fr-FR')}`, r.fin && `au ${new Date(r.fin).toLocaleDateString('fr-FR')}`].filter(Boolean).join(' ')}</dd></div>}
          {age != null && <div><dt>Âge</dt><dd>{age} ans{age < 18 ? ' · mineur : rien ne part sans l’accord du parent' : ''}</dd></div>}
          {r.aide_cv && <div><dt>CV</dt><dd>Demande de l’aide pour le CV et la lettre</dd></div>}
        </dl>
        {offre && (
          <div className="em-offre famille"><span className="em-badge or">Offre de la famille</span>
            <span className="em-offre-txt"><b>{offre.titre}</b><small>{[libType(offre.type), offre.structure, offre.ville].filter(Boolean).join(' · ')}</small>
              {offre.auteur && <small>Proposée par <b>{offre.auteur.nom}</b>{offre.auteur.telephone ? ` · ${telLisible(offre.auteur.telephone)}` : ''}{offre.auteur.email ? ` · ${offre.auteur.email}` : ''}</small>}</span></div>)}
        {peutTraiter && <p className="small" style={{ margin: 0 }}>Le CV et la lettre sont dans le bloc « Pièces » de la demande.</p>}
      </section>

      <section className="panneau ad-pile em-admin">
        <h2 className="ad-h2">Le réseau de la maison</h2>
        {!peutTraiter ? <p className="muted">Réservé au responsable, à l’adjoint et aux chargés de mission du pôle.</p> : aidants === null ? <p className="muted">…</p> : !aidants.length ? (
          <p className="muted">Personne dans le réseau pour l’instant : les membres apparaissent ici quand ils cochent « Mon réseau » ou « Accueillir un jeune » dans leur fiche, ou quand leur secteur correspond.</p>
        ) : <>
          <p className="small" style={{ margin: 0 }}>Classés par pertinence. La fiche envoyée ne donne ni le nom, ni le CV : vous faites le lien quand quelqu’un peut aider.</p>
          {libres.length > 1 && <button type="button" className="lien" onClick={() => setChoix(tousChoisis ? new Set() : new Set(libres.map((a) => a.profil_id)))}>{tousChoisis ? 'Tout décocher' : 'Tout cocher'}</button>}
          <ul className="em-liste em-aidants">{aidants.map((a) => {
            const rep = reponses.find((x) => x.profil_id === a.profil_id);
            const st = a.statut_relais ? STATUT_RELAIS[a.statut_relais] : null;
            return (
              <li key={a.profil_id} className="em-aidant">
                <label className="em-aidant-l">
                  <input type="checkbox" disabled={!!a.statut_relais} checked={choix.has(a.profil_id) || !!a.statut_relais}
                    onChange={(e) => setChoix((s) => { const n = new Set(s); if (e.target.checked) n.add(a.profil_id); else n.delete(a.profil_id); return n; })} />
                  <span><b>{[a.prenom, a.nom].filter(Boolean).join(' ')}</b><small>{[a.metier, a.ville].filter(Boolean).join(' · ')}</small>
                    <span className="em-raisons">{(a.raisons ?? []).map((x: string) => <i key={x}>{x}</i>)}</span>
                    {rep?.reponse && <span className="em-rep">« {rep.reponse} »</span>}</span>
                </label>
                {st && <span className={`pastille ${st[1]}`}>{st[0]}</span>}
              </li>);
          })}</ul>
          {libres.length > 0 && <>
            <label className="champ"><span>Message envoyé (sans nom ni CV)</span>
              <textarea className="input" rows={5} value={message} maxLength={1200} onChange={(e) => setMessage(e.target.value)} /></label>
            <button className="btn" disabled={envoi || !choix.size} onClick={solliciter}>{envoi ? 'Envoi…' : `Solliciter ${choix.size || ''} ${choix.size > 1 ? 'personnes' : 'personne'}`.replace('  ', ' ')}</button>
          </>}
        </>}
        {ok && <p className="succes" role="status">{ok}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
      </section>

      <section className="panneau ad-pile em-admin">
        <h2 className="ad-h2">Offres et candidatures</h2>
        {peutTraiter ? <Candidatures demande={d.id} /> : <p className="muted">Les candidatures sont suivies par la personne du pôle qui traite la demande.</p>}
        <details className="em-details"><summary>Voir les offres qui correspondent</summary><OffresPour d={d} /></details>
      </section>
    </>
  );
}
