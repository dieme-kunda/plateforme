'use client';
// Espace des familles, page « Mes demandes » : stages, emploi & orientation au même endroit.
// 1. La maison vous sollicite (le pôle a besoin de votre réseau) ; 2. les offres de la famille, et proposer la sienne ;
// 3. orientation : forums, salons, cours du soir et sites utiles.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ChampSuggestions, chercherMetiersEmploi, chercherVilles } from '@/components/saisie/Suggestions';
import Recherche, { noterSiHorsListe } from '@/components/saisie/Recherche';
import { SITES, TYPES_RECHERCHE, libType } from './commun';
import { titreEssai } from '@/components/actualites/actualites';
import './emploi.css';

type R = Record<string, any>;
const fmt = (d?: string | null, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) => (d ? new Date(d).toLocaleDateString('fr-FR', o) : '');
const vide = { type: 'stage', titre: '', structure: '', secteur: '', ville: '', departement: '', debut: '', fin: '', description: '' };

export default function CoinEmploi({ p, demander }: { p: R; demander: (service: string, motif: string, offre?: R) => void }) {
  const sb = createClient();
  const [relais, setRelais] = useState<R[]>([]);
  const [offres, setOffres] = useState<R[] | null>(null);
  const [evts, setEvts] = useState<R[]>([]);
  const [form, setForm] = useState<typeof vide | null>(null);
  const [rep, setRep] = useState<Record<string, string>>({});
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [envoi, setEnvoi] = useState(false);
  const majeur = !p.date_naissance || new Date(p.date_naissance) <= new Date(new Date().setFullYear(new Date().getFullYear() - 18));
  const charger = useCallback(() => {
    sb.rpc('mes_relais').then(({ data }) => setRelais((data as R[]) ?? []));
    sb.from('offres_pro').select('*').order('created_at', { ascending: false }).limit(40).then(({ data }) => setOffres(data ?? []));
    sb.from('evenements').select('id,titre,debut,lieu,pole_id,slug').in('pole_id', ['education', 'entrepreneuriat']).eq('statut', 'publie').gte('debut', new Date().toISOString()).order('debut').limit(6)
      .then(({ data }) => setEvts((data ?? []).filter((e) => !titreEssai(e.titre))));   // démonstration : pas ici (sans étiquette « Démo »)
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const repondre = async (x: R, statut: string) => {
    setErr('');
    const { error } = await sb.rpc('repondre_relais', { p_id: x.id, p_statut: statut, p_reponse: rep[x.id] ?? '' });
    if (error) return setErr('La réponse n’est pas partie. Réessayez.');
    charger();
  };
  const publier = async () => {
    if (!form) return;
    setErr(''); setOk('');
    if (form.titre.trim().length < 3) return setErr('Donnez un intitulé à l’offre (ex. : stage d’observation en agence immobilière).');
    setEnvoi(true);
    const { error } = await sb.from('offres_pro').insert({ type: form.type, titre: form.titre.trim(), structure: form.structure.trim() || null, secteur: form.secteur.trim() || null,
      ville: form.ville.trim() || null, departement: form.departement || null, debut: form.debut || null, fin: form.fin || null, description: form.description.trim() || null });
    setEnvoi(false);
    if (error) return setErr('L’offre n’a pas été publiée : la carte doit être active et la charte signée.');
    noterSiHorsListe('structure', form.structure, form.ville.trim() || null);
    setForm(null); setOk('Merci ! Votre offre est visible par les familles, et le pôle Entrepreneuriat fait le lien.'); charger();
  };
  const changerStatut = async (o: R, statut: string) => { await sb.from('offres_pro').update({ statut, updated_at: new Date().toISOString() }).eq('id', o.id); charger(); };
  const ouvertes = (offres ?? []).filter((o) => o.statut === 'ouverte' && o.auteur_id !== p.id);
  const miennes = (offres ?? []).filter((o) => o.auteur_id === p.id);
  const enAttente = relais.filter((x) => x.statut === 'envoye');

  return (
    <section className="em-coin" aria-labelledby="em-coin-t">
      <div className="es-titre"><h2 id="em-coin-t" style={{ fontSize: 'clamp(26px,3.6vw,34px)' }}>Stages, emploi & orientation</h2>
        <p>Un stage pour un enfant, une alternance, un emploi : la maison cherche avec vous, dans la famille et ailleurs.</p></div>
      <div className="em-raccourcis">
        <button type="button" className="tuile" onClick={() => demander('emploi', 'Trouver un stage')}><b>Trouver un stage</b><span>Pour moi ou pour mon enfant, de la 3e aux études</span></button>
        <button type="button" className="tuile" onClick={() => demander('emploi', 'Trouver un emploi')}><b>Trouver un emploi ou une alternance</b><span>Offres de la famille et offres publiques</span></button>
        <button type="button" className="tuile" onClick={() => demander('emploi', 'Faire mon CV')}><b>Faire mon CV et ma lettre</b><span>Un membre du pôle vous aide</span></button>
        <button type="button" className="tuile" onClick={() => demander('jeunesse', 'Orientation')}><b>Orientation</b><span>Choisir une filière, Parcoursup, découvrir des métiers</span></button>
      </div>
      <a className="btn o" style={{ justifySelf: 'start' }} href="/emploi">Voir toutes les offres d’emploi et de stage</a>

      {relais.length > 0 && (
        <div className="panneau em-p em-relais">
          <p className="es-lab">La maison a besoin de votre réseau{enAttente.length ? ` · ${enAttente.length} en attente` : ''}</p>
          <ul className="em-liste">{relais.map((x) => (
            <li key={x.id} className="em-relais-l">
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{x.message}</p>
              <small className="muted">Envoyé le {fmt(x.envoye_le)}</small>
              {x.statut === 'envoye' ? <>
                <label className="champ"><span className="sr">Votre réponse</span>
                  <textarea className="input" rows={2} placeholder="Facultatif : une piste, un contact, des dates…" value={rep[x.id] ?? ''} maxLength={1000} onChange={(e) => setRep({ ...rep, [x.id]: e.target.value })} /></label>
                <div className="es-actions"><button className="btn sm" onClick={() => repondre(x, 'peut_aider')}>Je peux aider</button><button className="btn o sm" onClick={() => repondre(x, 'pas_dispo')}>Pas cette fois</button></div>
              </> : <span className={`pastille ${x.statut === 'peut_aider' ? 'ok' : ''}`}>{x.statut === 'peut_aider' ? 'Vous avez dit : je peux aider. Le pôle vous recontacte.' : 'Vous avez répondu : pas cette fois.'}</span>}
            </li>))}</ul>
        </div>
      )}

      <div className="panneau em-p">
        <p className="es-lab">Offres de la famille</p>
        {offres === null ? <p className="muted">…</p> : ouvertes.length ? (
          <ul className="em-liste">{ouvertes.slice(0, 8).map((o) => (
            <li key={o.id} className="em-offre famille">
              <span className="em-badge or">{libType(o.type)}</span>
              <span className="em-offre-txt"><b>{o.titre}</b><small>{[o.structure, o.ville, o.debut ? `dès le ${fmt(o.debut)}` : ''].filter(Boolean).join(' · ')}</small>
                {o.description && <span className="em-offre-desc">{o.description}</span>}</span>
              <button type="button" className="btn sm" onClick={() => demander('emploi', o.type === 'emploi' || o.type === 'alternance' ? 'Trouver un emploi' : 'Trouver un stage', o)}>Ça m’intéresse</button>
            </li>))}</ul>
        ) : <p className="muted" style={{ margin: 0 }}>Pas encore d’offre. Vous avez une entreprise, un service, un commerce ? Proposez un stage ou un emploi à un jeune de la famille.</p>}
        {majeur && !form && <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => { setErr(''); setOk(''); setForm({ ...vide }); }}>Proposer un stage ou un emploi</button>}
        {form && (
          <div className="em-form">
            <div className="tuiles petites em-types" role="radiogroup" aria-label="Type d’offre">{TYPES_RECHERCHE.map(([k, l]) => (
              <button key={k} type="button" role="radio" className="tuile" aria-checked={form.type === k} onClick={() => setForm({ ...form, type: k })}><b>{l}</b></button>))}</div>
            <label className="champ"><span>Intitulé</span><input className="input" value={form.titre} maxLength={140} onChange={(e) => setForm({ ...form, titre: e.target.value })} placeholder="Ex. : stage d’observation dans une agence de BTP" /></label>
            <div className="em-deux">
              <div className="champ"><label htmlFor="em-o-structure">Structure (facultatif)</label>
                <Recherche type="structure" id="em-o-structure" label="Structure" valeur={form.structure} maxLength={120} onChange={(v) => setForm({ ...form, structure: v })} placeholder="Nom de l’entreprise ou du service" indice={false} /></div>
              <div className="champ"><label htmlFor="em-o-metier">Métier ou domaine</label>
                <ChampSuggestions id="em-o-metier" valeur={form.secteur} chercher={chercherMetiersEmploi} maxLength={140} onChange={(v) => setForm({ ...form, secteur: v })} placeholder="Commencez à écrire…" /></div>
            </div>
            <div className="em-deux">
              <div className="champ"><label htmlFor="em-o-ville">Ville</label>
                <ChampSuggestions id="em-o-ville" valeur={form.ville} chercher={chercherVilles} maxLength={80} onChange={(v) => setForm({ ...form, ville: v, ...(v !== form.ville ? { departement: '' } : {}) })}
                  onChoisir={(s) => setForm({ ...form, ville: s.valeur, departement: s.donnees?.departement ?? '' })} placeholder="Ville ou code postal" /></div>
              <div className="em-deux">
                <label className="champ"><span>Début</span><input className="input" type="date" value={form.debut} onChange={(e) => setForm({ ...form, debut: e.target.value })} /></label>
                <label className="champ"><span>Fin</span><input className="input" type="date" value={form.fin} min={form.debut || undefined} onChange={(e) => setForm({ ...form, fin: e.target.value })} /></label>
              </div>
            </div>
            <label className="champ"><span>Ce qu’il fera, ce qu’il faut (facultatif)</span><textarea className="input" rows={3} value={form.description} maxLength={1500} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Horaires, tenue, âge minimum, permis…" /></label>
            <p className="muted" style={{ margin: 0 }}>Vos coordonnées ne sont pas affichées : le pôle Entrepreneuriat fait le lien avec les familles.</p>
            <div className="es-actions"><button className="btn" disabled={envoi} onClick={publier}>{envoi ? 'Publication…' : 'Publier l’offre'}</button><button className="btn o" onClick={() => setForm(null)}>Annuler</button></div>
          </div>
        )}
        {miennes.length > 0 && <>
          <p className="es-lab" style={{ marginTop: 8 }}>Mes offres</p>
          <ul className="em-liste">{miennes.map((o) => (
            <li key={o.id} className="em-offre">
              <span className="em-offre-txt"><b>{o.titre}</b><small>{[libType(o.type), o.ville, o.statut === 'ouverte' ? 'visible' : o.statut === 'pourvue' ? 'pourvue' : 'fermée'].filter(Boolean).join(' · ')}</small></span>
              {o.statut === 'ouverte' ? <button type="button" className="lien" onClick={() => changerStatut(o, 'pourvue')}>Marquer pourvue</button>
                : <button type="button" className="lien" onClick={() => changerStatut(o, 'ouverte')}>Rouvrir</button>}
            </li>))}</ul>
        </>}
        {ok && <p className="succes" role="status">{ok}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
      </div>

      <div className="panneau em-p">
        <p className="es-lab">Orientation : forums, métiers, cours du soir</p>
        {evts.length > 0 ? (
          <ul className="em-liste">{evts.map((e) => (
            <li key={e.id} className="em-offre"><span className="em-badge">{fmt(e.debut, { day: 'numeric', month: 'short' })}</span>
              <span className="em-offre-txt"><b>{e.titre}</b><small>{e.lieu}</small></span>
              {e.slug && <a className="lien" href={`/activites/${encodeURIComponent(e.slug)}`}>Voir</a>}</li>))}</ul>
        ) : <p className="muted" style={{ margin: 0 }}>Les prochains forums des métiers, visites d’entreprise et cours du soir de la maison s’afficheront ici.</p>}
        <ul className="em-sites">{SITES.map((s) => (
          <li key={s.nom}><a href={s.url} target="_blank" rel="noopener noreferrer"><b>{s.nom}</b><span>{s.texte}</span></a></li>))}
          <li><a href="https://www.parcoursup.gouv.fr" target="_blank" rel="noopener noreferrer"><b>Parcoursup</b><span>Les vœux après le bac, le calendrier.</span></a></li></ul>
        <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={() => demander('jeunesse', 'Cours du soir')}>S’inscrire aux cours du soir</button>
      </div>
    </section>
  );
}
