'use client';
// « Contenus à revoir » (parcours_reponse_v2.sql) : fiches démarches, services extérieurs et réponses types à re-vérifier,
// pour les pôles que l'on dirige (tout pour le gouvernement). « Revu » confirme la source et relance la date de revue ;
// « Vérifié, valider » rend actif un contenu « à faire valider ». Édition par la direction du pôle, chaque modification
// garde l'ancienne version (modifier_contenu, versions_de). Repli : message clair si la base n'est pas encore à jour.
import { telErreur, telLisible } from '@/lib/telephone';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate } from '@/lib/donnees';
import { fonctionManquante, messageBase } from '@/lib/parcours';
import { toast } from '@/components/Toast';
import { Chargement, Feuille, Ico, Puces, Vide, correspond, useAdmin, type R } from './outils';
import './parcours.css';
import LienVerifiable from './LienVerifiable';

export type Objet = 'fiche' | 'service' | 'modele';
type Onglet = 'a_revoir' | Objet | 'parcours' | 'reglages';
export const TABLE: Record<Objet, { t: string; cle: string; titre: string }> = {
  fiche: { t: 'fiches_demarches', cle: 'cle', titre: 'titre' },
  service: { t: 'services_exterieurs', cle: 'code', titre: 'nom' },
  modele: { t: 'modeles_reponse', cle: 'cle', titre: 'titre' },
};
export const NOM_OBJET: Record<Objet, string> = { fiche: 'Fiche démarche', service: 'Service extérieur', modele: 'Réponse type' };
export const STATUT: Record<string, [string, string]> = {
  a_valider: ['À faire valider', 'att'], source_verifiee: ['Source vérifiée', 'ok'], valide: ['Validé par le pôle', 'ok'],
  a_reverifier: ['À revérifier', 'err'], propose: ['Proposé', 'att'], archive: ['Archivé', ''],
};
const nomPole = (id?: string | null) => (id ? POLES.find((p) => p.id === id)?.nom ?? id : 'Commun (gouvernement)');

/**
 * Réglages des réponses (V9 correctifs, demande du président 27/12) : les contenus À REVOIR se vérifient désormais dans
 * « À traiter » (onglet « À vérifier ») ; ici ne restent que les réglages : parcours et délais, réponses types, fiches,
 * services extérieurs, permanence décès. `mode="verifier"` garde l'ancien écran complet (lien direct #a-revoir).
 */
export default function ARevoir({ mode = 'verifier' }: { mode?: 'verifier' | 'reglages' }) {
  const sb = createClient();
  const { gouv, poles } = useAdmin();
  const dirige = useMemo(() => poles.filter((p) => p.fonction === 'responsable' || p.fonction === 'adjoint').map((p) => p.id), [poles]);
  const [onglet, setOnglet] = useState<Onglet>(mode === 'reglages' ? 'parcours' : 'a_revoir');
  const [revoir, setRevoir] = useState<R[] | null>(null);
  const [lignes, setLignes] = useState<R[] | null>(null);
  const [absent, setAbsent] = useState(false);
  const [q, setQ] = useState('');
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [edition, setEdition] = useState<{ objet: Objet; ligne: R } | null>(null);
  const [versions, setVersions] = useState<{ objet: Objet; cle: string; titre: string; l: R[] | null } | null>(null);

  const chargerRevoir = useCallback(async () => {
    const { data, error } = await sb.rpc('a_revoir', { p_jours: 30 });
    if (error) { if (fonctionManquante(error)) setAbsent(true); else setErr(messageBase(error)); setRevoir([]); return; }
    setRevoir((data as R[]) ?? []);
  }, [sb]);
  const chargerTable = useCallback(async (o: Objet) => {
    setLignes(null);
    let req = sb.from(TABLE[o].t).select('*').neq('statut', 'archive').order(TABLE[o].titre);
    if (!gouv) req = req.in('pole_id', dirige.length ? dirige : ['-']);
    const { data, error } = await req;
    if (error) { if (fonctionManquante(error)) setAbsent(true); else setErr(messageBase(error)); setLignes([]); return; }
    setLignes((data as R[]) ?? []);
  }, [sb, gouv, dirige]);
  useEffect(() => { if (onglet === 'a_revoir') chargerRevoir(); else if (onglet !== 'parcours' && onglet !== 'reglages') chargerTable(onglet); }, [onglet, chargerRevoir, chargerTable]);
  const recharger = () => (onglet === 'a_revoir' ? chargerRevoir() : onglet === 'parcours' || onglet === 'reglages' ? undefined : chargerTable(onglet));
  const [lecture, setLecture] = useState<{ objet: Objet; ligne: R } | null>(null);
  const lire = async (objet: Objet, cle: string) => {
    setErr('');
    const { data, error } = await sb.from(TABLE[objet].t).select('*').eq(TABLE[objet].cle, cle).maybeSingle();
    if (error || !data) { setErr(error ? messageBase(error) : 'Contenu introuvable.'); return; }
    setLecture({ objet, ligne: data as R });
  };

  const revu = async (objet: Objet, cle: string, valider: boolean) => {
    setErr(''); setOk('');
    const { data, error } = await sb.rpc('marquer_revu', { p_objet: objet, p_cle: cle, p_valider: valider, p_source_date: null });
    if (error) { setErr(messageBase(error)); return; }
    setOk(`${valider ? 'Validé (les actions qui l’utilisent sont activées)' : 'Revu'} : prochaine revue le ${fmtDate(String(data), { dateStyle: 'long' })}.`); toast(valider ? 'Validé.' : 'Revu.'); recharger();
  };
  const ouvrirEdition = async (objet: Objet, cle: string) => {
    setErr('');
    const { data, error } = await sb.from(TABLE[objet].t).select('*').eq(TABLE[objet].cle, cle).maybeSingle();
    if (error || !data) { setErr(error ? messageBase(error) : 'Contenu introuvable.'); return; }
    setEdition({ objet, ligne: data as R });
  };
  const ouvrirVersions = async (objet: Objet, cle: string, titre: string) => {
    setVersions({ objet, cle, titre, l: null });
    const { data, error } = await sb.rpc('versions_de', { p_objet: objet, p_cle: cle });
    if (error) { setErr(messageBase(error)); setVersions(null); return; }
    const l = (data as R[]) ?? [];
    const ids = [...new Set(l.map((v) => v.modifie_par).filter(Boolean))] as string[];
    const noms: Record<string, string> = {};
    if (ids.length) {
      const n = await sb.rpc('noms_profils', { p_ids: ids });
      ((n.data as R[]) ?? []).forEach((x) => { noms[x.id] = `${x.prenom ?? ''} ${x.nom ?? ''}`.trim(); });
    }
    setVersions({ objet, cle, titre, l: l.map((v) => ({ ...v, qui: noms[v.modifie_par] ?? '' })) });
  };

  if (!gouv && !dirige.length) return <div className="ad-page"><Vide titre="Réservé à la direction des pôles." texte="Les contenus (fiches, services, réponses types) sont tenus par le responsable et l’adjoint de chaque pôle." /></div>;
  if (absent) return <div className="ad-page"><header className="ad-titre"><div><p className="lab">Réglages des réponses</p><h1>Contenus à revoir</h1></div></header>
    <Vide titre="Cet écran arrive avec la mise à jour de la base." texte="Les fiches démarches, l’annuaire des services et les réponses types seront modifiables ici dès que la migration du parcours sera appliquée." /></div>;

  const filtre = (l: R[], champs: (x: R) => any[]) => (q.trim() ? l.filter((x) => correspond(q, ...champs(x))) : l);
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">{mode === 'reglages' ? 'Réglages' : 'Réglages des réponses'}</p><h1>{mode === 'reglages' ? 'Contenus des réponses' : 'Contenus à revoir'}</h1></div></header>
      {mode === 'reglages' && <p className="muted">Ce qui est à vérifier ou à valider se trouve dans « À traiter », onglet « À vérifier ». Ici, vous réglez les contenus eux-mêmes.</p>}
      <p className="muted">Chaque fiche, service et réponse type a une source, une date de vérification et une date de prochaine revue. Toute modification garde l’ancienne version.</p>
      <Puces label="Contenus" valeur={onglet} changer={(v) => { setOnglet(v); setQ(''); }} options={[
        ...(mode === 'reglages' ? [] : [['a_revoir', 'À revoir', revoir?.length]] as [Onglet, string, number?][]), ['parcours', 'Parcours et délais'], ['modele', 'Réponses types'], ['fiche', 'Fiches démarches'], ['service', 'Services extérieurs'],
        ...(gouv ? [['reglages', 'Permanence décès']] as [Onglet, string][] : [])]} />
      {onglet !== 'reglages' && <label className="champ"><span>Rechercher</span><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Titre, pôle, organisme…" /></label>}
      {ok && <p className="succes" role="status">{ok}</p>}
      <p className="erreur" role="alert">{err}</p>

      {onglet === 'parcours' ? <Parcours q={q} dirige={dirige} /> : onglet === 'reglages' ? <Permanence /> : onglet === 'a_revoir' ? (!revoir ? <Chargement /> : !revoir.length ? <Vide titre="Rien à revoir." texte="Tous les contenus de vos pôles sont à jour pour les 30 prochains jours." /> : (
        <ul className="rv-liste">
          {filtre(revoir, (x) => [x.titre, x.cle, nomPole(x.pole_id)]).map((x) => {
            const [ls, ton] = STATUT[x.statut] ?? [x.statut, ''];
            return (
              <li key={`${x.objet}-${x.cle}`} className={x.statut === 'a_reverifier' || x.raison === 'Revue dépassée' ? 'urgent' : ''}>
                <div className="rv-tete"><b>{x.titre}</b><span className={`pastille ${ton}`}>{ls}</span>{x.raison !== ls && <span className="pastille">{x.raison}</span>}</div>
                <span className="small">{NOM_OBJET[x.objet as Objet]} · {nomPole(x.pole_id)} · version {x.version} · vérifié le {x.verifie_le ? fmtDate(x.verifie_le, { dateStyle: 'medium' }) : '—'} · prochaine revue le {fmtDate(x.prochaine_revue, { dateStyle: 'medium' })}</span>
                {/* V9 correctifs : l'adresse EXACTE enregistrée, à côté du titre (un lien « accueil du site » est signalé) */}
                {x.source ? <LienVerifiable lien={x.source} compact /> : x.objet !== 'modele' && <span className="small">Aucun lien enregistré.</span>}
                {/^https?:\/\//.test(String(x.source ?? '')) && <a className="small" href={x.source} target="_blank" rel="noopener noreferrer">Ouvrir le lien<span className="sr"> (nouvel onglet)</span></a>}
                <span className="em-actions">
                  {/* G12 : un contenu « à faire valider » se lit puis se valide ; « Revu, rien à changer » ne le laisserait pas inactif */}
                  <button type="button" className="btn sm o" onClick={() => lire(x.objet, x.cle)}>Lire</button>
                  {x.statut === 'a_valider'
                    ? <button type="button" className="btn sm" onClick={() => revu(x.objet, x.cle, true)}>Vérifié, valider</button>
                    : <>
                      <button type="button" className="btn sm" onClick={() => revu(x.objet, x.cle, false)}>Revu, rien à changer</button>
                      {(x.statut === 'source_verifiee' || x.statut === 'propose') && <button type="button" className="btn sm o" onClick={() => revu(x.objet, x.cle, true)}>Vérifié, valider</button>}
                    </>}
                  <button type="button" className="btn sm o" onClick={() => ouvrirEdition(x.objet, x.cle)}><Ico n="crayon" taille={20} /> Modifier</button>
                  <button type="button" className="lien" onClick={() => ouvrirVersions(x.objet, x.cle, x.titre)}>Versions</button>
                </span>
              </li>);
          })}
        </ul>)) : (!lignes ? <Chargement /> : !lignes.length ? <Vide titre="Aucun contenu." texte="Rien pour les pôles que vous dirigez." /> : (
        <ul className="rv-liste">
          {filtre(lignes, (x) => [x[TABLE[onglet].titre], x[TABLE[onglet].cle], nomPole(x.pole_id), x.texte]).map((x) => {
            const cle = x[TABLE[onglet].cle]; const titre = x[TABLE[onglet].titre];
            const [ls, ton] = STATUT[x.statut] ?? [x.statut, ''];
            return (
              <li key={cle}>
                <div className="rv-tete"><b>{titre}</b><span className={`pastille ${ton}`}>{ls}</span>{x.actif === false && <span className="pastille att">Inactif</span>}</div>
                <span className="small">{nomPole(x.pole_id)} · version {x.version} · prochaine revue le {fmtDate(x.prochaine_revue, { dateStyle: 'medium' })}{onglet === 'modele' && x.parcours_cle ? ` · ${x.parcours_cle}` : ''}</span>
                {onglet === 'modele' && <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{String(x.texte).slice(0, 220)}{String(x.texte).length > 220 ? '…' : ''}</p>}
                <span className="em-actions">
                  <button type="button" className="btn sm o" onClick={() => setEdition({ objet: onglet, ligne: x })}><Ico n="crayon" taille={20} /> Modifier</button>
                  <button type="button" className="lien" onClick={() => ouvrirVersions(onglet, cle, titre)}>Versions</button>
                </span>
              </li>);
          })}
        </ul>))}

      <Feuille titre={edition ? `Modifier : ${NOM_OBJET[edition.objet]}` : ''} ouverte={!!edition} fermer={() => setEdition(null)} large>
        {edition && <Editeur objet={edition.objet} ligne={edition.ligne} fermer={(m) => { setEdition(null); if (m) { setOk(m); recharger(); } }} />}
      </Feuille>
      <Feuille titre={lecture ? `${NOM_OBJET[lecture.objet]} : ${lecture.ligne[TABLE[lecture.objet].titre]}` : ''} ouverte={!!lecture} fermer={() => setLecture(null)} large>
        {lecture && <Lecture objet={lecture.objet} l={lecture.ligne} />}
      </Feuille>
      <Feuille titre={versions ? `Versions : ${versions.titre}` : ''} ouverte={!!versions} fermer={() => setVersions(null)}>
        {versions && (!versions.l ? <Chargement /> : !versions.l.length ? <p className="muted">Aucune modification depuis la création.</p> : (
          <ol className="rv-versions">{versions.l.map((v) => (
            <li key={v.id}><b>Version {v.version}</b> · remplacée le {fmtDate(v.modifie_le, { dateStyle: 'medium', timeStyle: 'short' })}{v.qui ? ` par ${v.qui}` : ''}
              <details><summary>Voir le contenu</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: 15 }}>{versions.objet === 'modele' ? v.contenu?.texte : versions.objet === 'fiche' ? [v.contenu?.titre, ...(v.contenu?.etapes ?? [])].join('\n') : [v.contenu?.nom, v.contenu?.telephone, v.contenu?.adresse, v.contenu?.horaires].filter(Boolean).join('\n')}</pre></details></li>))}
          </ol>))}
      </Feuille>
    </div>
  );
}

type Champ = { k: string; l: string; type?: 'texte' | 'lignes' | 'date' | 'aide' | 'case' | 'tel'; aide?: string };
const CHAMPS: Record<Objet, Champ[]> = {
  modele: [
    { k: 'titre', l: 'Titre' },
    { k: 'texte', l: 'Texte de la réponse', type: 'texte', aide: 'Champs remplis par la base : {prenom}, {motif}, {accompagnant}, {numero}, {fiche}, {service}, {service_contact}, {service_a_apporter}, {rdv}, {interne}. Blocs complets (intitulé et liste, ou rien du tout) : {bloc_questions}, {bloc_reponses}, {bloc_taches}, {bloc_pieces_recues}, {bloc_pieces_manquantes}, {bloc_interne}, {bloc_solution}. Mettez un bloc seul sur sa ligne. Tout autre champ entre accolades est refusé. Pas de RIB, de numéro de sécurité sociale ni de document médical.' },
    { k: 'prochaine_revue', l: 'Prochaine revue', type: 'date' },
  ],
  fiche: [
    { k: 'titre', l: 'Titre' }, { k: 'pour_qui', l: 'Pour qui' },
    { k: 'etapes', l: 'Étapes (une par ligne)', type: 'lignes' },
    { k: 'a_garder', l: 'À garder pour vous (ne pas envoyer à la maison)', type: 'texte' },
    { k: 'lien_officiel', l: 'Lien officiel (https://…)' }, { k: 'source_titre', l: 'Titre de la source' }, { k: 'source_date', l: 'Date affichée par la source' },
    { k: 'contient_montant', l: 'Contient un montant (revue au 1er janvier)', type: 'case' },
    { k: 'prochaine_revue', l: 'Prochaine revue', type: 'date' },
  ],
  service: [
    { k: 'nom', l: 'Nom' }, { k: 'pour_qui', l: 'Pour qui', type: 'texte' },
    { k: 'telephone', l: 'Téléphone (seulement s’il est écrit sur la page source)', type: 'tel' }, { k: 'telephone_note', l: 'Note sur le téléphone (coût, horaires)' },
    { k: 'email', l: 'E-mail' }, { k: 'site', l: 'Site (https://…)' }, { k: 'adresse', l: 'Adresse' }, { k: 'horaires', l: 'Horaires' },
    { k: 'a_apporter', l: 'À apporter au service (une ligne par document)', type: 'lignes' }, { k: 'limites', l: 'Limites', type: 'texte' },
    { k: 'departements', l: 'Départements couverts (un par ligne ; vide = partout)', type: 'lignes' },
    { k: 'source_url', l: 'Page source (https://…)' }, { k: 'source_date', l: 'Date affichée par la source' },
    { k: 'prochaine_revue', l: 'Prochaine revue', type: 'date' },
  ],
};

export function Editeur({ objet, ligne, fermer }: { objet: Objet; ligne: R; fermer: (msg?: string) => void }) {
  const sb = createClient();
  const versTexte = (c: Champ) => (c.type === 'lignes' ? ((ligne[c.k] as string[] | null) ?? []).join('\n') : c.type === 'case' ? !!ligne[c.k] : (ligne[c.k] ?? ''));
  const [v, setV] = useState<Record<string, any>>(() => Object.fromEntries(CHAMPS[objet].map((c) => [c.k, versTexte(c)])));
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const enregistrer = async () => {
    const champs: Record<string, any> = {};
    for (const c of CHAMPS[objet]) {
      const avant = versTexte(c); const apres = v[c.k];
      if (avant === apres) continue;
      champs[c.k] = c.type === 'lignes' ? String(apres).split('\n').map((x) => x.trim()).filter(Boolean) : c.type === 'case' ? !!apres : (typeof apres === 'string' ? apres.trim() : apres);
    }
    if (!Object.keys(champs).length) { fermer(); return; }
    if (typeof champs.telephone === 'string' && champs.telephone) { const et = telErreur(champs.telephone, { court: true }); if (et) { setErr(`Téléphone : ${et}`); return; } }
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('modifier_contenu', { p_objet: objet, p_cle: ligne[TABLE[objet].cle], p_champs: champs });
    setEnvoi(false);
    if (error) { setErr(messageBase(error, 'La modification n’a pas été enregistrée.')); return; }
    fermer(`Enregistré : version ${data}. L’ancienne version est gardée.`);
  };
  return (
    <form className="rv-form" onSubmit={(e) => { e.preventDefault(); enregistrer(); }}>
      {CHAMPS[objet].map((c) => c.type === 'case' ? (
        <label key={c.k} className="pe-case"><input type="checkbox" checked={!!v[c.k]} onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.checked }))} /><span>{c.l}</span></label>
      ) : c.type === 'tel' ? (
        <ChampTelephone key={c.k} label={c.l} valeur={v[c.k] ?? ''} court autoComplete="off" onChange={(t) => setV((x) => ({ ...x, [c.k]: t }))} />
      ) : (
        <label key={c.k} className="champ"><span>{c.l}</span>
          {c.type === 'texte' || c.type === 'lignes'
            ? <textarea className="input" value={v[c.k]} rows={c.k === 'texte' || c.k === 'etapes' ? 10 : 3} maxLength={4000} onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.value }))} />
            : <input className="input" type={c.type === 'date' ? 'date' : 'text'} value={v[c.k]} onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.value }))} />}
          {c.aide && <small className="muted">{c.aide}</small>}
        </label>))}
      <p className="small" style={{ margin: 0 }}>Statut actuel : {STATUT[ligne.statut]?.[0] ?? ligne.statut} · version {ligne.version}. Après une modification, pensez à « Revu » sur l’écran « À revoir » si vous avez relu la source.</p>
      <span className="em-actions"><button className="btn" disabled={envoi}>{envoi ? 'Enregistrement…' : 'Enregistrer une nouvelle version'}</button>
        <button type="button" className="btn o" onClick={() => fermer()}>Annuler</button></span>
      <p className="erreur" role="alert">{err}</p>
    </form>
  );
}

/** « Lire » : le contenu tel que la famille ou l'équipe le verra, avant de valider. */
export function Lecture({ objet, l }: { objet: Objet; l: R }) {
  if (objet === 'modele') {
    // Aperçu avec un exemple fictif : les blocs vides disparaissent, comme dans la base
    const ex: Record<string, string> = { prenom: 'Awa', motif: 'CAF', accompagnant: 'Rokia', numero: 'DOS-2027-0001', fiche: 'Faire une réclamation à la CAF', service: 'France Services',
      service_contact: 'Tél. 01 00 00 00 00', service_a_apporter: 'le courrier', rdv: 'un appel demain matin', interne: 'nous appelons la CAF pour vous',
      bloc_questions: 'Pour bien vous aider, dites-nous si vous le pouvez :\n- Y a-t-il une date limite ?', bloc_taches: 'Il reste dans votre liste « Ce que vous devez faire » :\n- Envoyer : le courrier',
      bloc_pieces_recues: 'Merci, nous avons bien reçu :\n- Le courrier', bloc_pieces_manquantes: '', bloc_reponses: '', bloc_interne: '', bloc_solution: '' };
    const t = String(l.texte ?? '').replace(/\{([a-z_]+)\}/g, (_, k) => ex[k] ?? `{${k}}`).replace(/\n{2,}/g, '\n').replace(/^\s*\n/gm, '');
    return <div className="ad-pile"><p className="small" style={{ margin: 0 }}>Ce que la famille lira (exemple fictif) :</p><pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: 17 }}>{t}</pre></div>;
  }
  if (objet === 'fiche') return (
    <div className="ad-pile">{l.pour_qui && <p style={{ margin: 0 }}><b>Pour qui :</b> {l.pour_qui}</p>}
      <ol>{((l.etapes as any[]) ?? []).map((e, i) => <li key={i}>{typeof e === 'string' ? e : e?.texte ?? JSON.stringify(e)}</li>)}</ol>
      {l.a_garder && <p style={{ margin: 0 }}><b>À garder pour soi :</b> {l.a_garder}</p>}
      <LienVerifiable lien={l.lien_officiel} libelle="Lien officiel enregistré" />
      <p className="small" style={{ margin: 0 }}>Source : {l.source_titre ?? '—'}{l.source_date ? ` (${l.source_date})` : ''}</p></div>);
  return (
    <div className="ad-pile"><p style={{ margin: 0 }}><b>{l.nom}</b>{l.pour_qui ? ` · ${l.pour_qui}` : ''}</p>
      <p style={{ margin: 0 }}>{[l.telephone && `Tél. ${telLisible(l.telephone)}`, l.adresse, l.horaires].filter(Boolean).join(' · ')}</p>
      {l.limites && <p className="small" style={{ margin: 0 }}>{l.limites}</p>}
      {l.site && <LienVerifiable lien={l.site} libelle="Site du service" />}
      <LienVerifiable lien={l.source_url} libelle="Page source enregistrée" /></div>);
}

/** Parcours du pôle : marquer comme relu, régler les délais par étape, activer les actions à valider. */
function Parcours({ q, dirige }: { q: string; dirige: string[] }) {
  const sb = createClient();
  const { gouv } = useAdmin();
  const [l, setL] = useState<R[] | null>(null);
  const [etapes, setEtapes] = useState<R[]>([]);
  const [actions, setActions] = useState<R[]>([]);
  const [ouvert, setOuvert] = useState('');
  const charger = useCallback(async () => {
    let req = sb.from('parcours').select('cle,libelle,pole_id,statut,relu_le').order('libelle');
    if (!gouv) req = req.in('pole_id', dirige.length ? dirige : ['-']);
    const { data } = await req;
    setL((data as R[]) ?? []);
  }, [sb, gouv, dirige]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => {
    if (!ouvert) return;
    sb.from('parcours_etapes').select('*').eq('parcours_cle', ouvert).order('ordre').then(({ data }) => setEtapes((data as R[]) ?? []));
    sb.from('actions_types').select('cle,libelle,etape_ordre,statut,actif').eq('parcours_cle', ouvert).eq('statut', 'a_valider').then(({ data }) => setActions((data as R[]) ?? []));
  }, [sb, ouvert]);
  const appel = async (f: string, args: Record<string, unknown>, ok: string) => {
    const { error } = await sb.rpc(f, args);
    if (error) { toast(fonctionManquante(error) ? 'Cette action arrive avec la mise à jour de la base.' : messageBase(error), { type: 'err' }); return false; }
    toast(ok); return true;
  };
  if (!l) return <Chargement />;
  const liste = q.trim() ? l.filter((x) => correspond(q, x.libelle, x.cle)) : l;
  if (!liste.length) return <Vide titre="Aucun parcours." texte="Rien pour les pôles que vous dirigez." />;
  return (
    <ul className="rv-liste">{liste.map((x) => (
      <li key={x.cle}>
        <div className="rv-tete"><b>{x.libelle}</b><span className={`pastille ${x.statut === 'valide' ? 'ok' : 'att'}`}>{x.statut === 'valide' ? `Relu${x.relu_le ? ` le ${fmtDate(x.relu_le, { dateStyle: 'medium' })}` : ''}` : 'Pas encore relu'}</span></div>
        <span className="em-actions">
          {x.statut !== 'valide' && <button type="button" className="btn sm" onClick={async () => { if (await appel('relire_parcours', { p_cle: x.cle }, 'Parcours marqué comme relu.')) charger(); }}>Marquer comme relu</button>}
          <button type="button" className="btn sm o" aria-expanded={ouvert === x.cle} onClick={() => setOuvert(ouvert === x.cle ? '' : x.cle)}>{ouvert === x.cle ? 'Replier' : 'Délais et actions'}</button>
        </span>
        {ouvert === x.cle && <div className="ad-pile">
          {etapes.map((e) => <DelaiEtape key={e.ordre} parcours={x.cle} e={e} enregistrer={(h, hu) => appel('regler_delai', { p_parcours: x.cle, p_ordre: e.ordre, p_heures: h, p_heures_urgent: hu }, 'Délai enregistré.')} />)}
          {actions.length > 0 && <><p className="lab" style={{ margin: 0 }}>Actions à valider</p>
            <ul className="pe-liste">{actions.map((a) => <li key={a.cle}>{a.libelle} <button type="button" className="lien" onClick={async () => { if (await appel('marquer_revu', { p_objet: 'action', p_cle: a.cle, p_valider: true, p_source_date: null }, 'Action activée.')) setActions((z) => z.filter((y) => y.cle !== a.cle)); }}>Activer</button></li>)}</ul></>}
        </div>}
      </li>))}</ul>
  );
}

function DelaiEtape({ e, enregistrer }: { parcours: string; e: R; enregistrer: (h: number, hu: number) => Promise<boolean> }) {
  const [h, setH] = useState(String(e.delai_heures)); const [hu, setHu] = useState(String(e.delai_urgent_heures));
  const change = h !== String(e.delai_heures) || hu !== String(e.delai_urgent_heures);
  return (
    <div className="pe-ligne">
      <span style={{ flex: '1 1 100%' }}><b>{e.ordre}. {String(e.titre_equipe).split(/[,:(]/)[0]}</b>{e.delai_note ? <span className="pe-meta"> {e.delai_note}</span> : null}</span>
      <label className="champ"><span>Délai (heures{Number(h) > 4 ? ' ouvrées' : ''})</span><input className="input" type="number" min={1} max={720} value={h} onChange={(x) => setH(x.target.value)} /></label>
      <label className="champ"><span>Si urgent (heures)</span><input className="input" type="number" min={1} max={720} value={hu} onChange={(x) => setHu(x.target.value)} /></label>
      {change && <button type="button" className="btn o sm" onClick={() => enregistrer(Number(h), Number(hu))}>Enregistrer</button>}
    </div>);
}

/** Permanence décès (gouvernement, présidence) : titulaire et suppléant, prévenus pour un deuil urgent, même la nuit. */
function Permanence() {
  const sb = createClient();
  const { membres } = useAdmin();
  const [p, setP] = useState<R | null>(null);
  const [t, setT] = useState(''); const [s, setS] = useState('');
  const [absente, setAbsente] = useState(false);
  useEffect(() => {
    sb.rpc('permanence_deces').then(({ data, error }) => {
      if (error) { setAbsente(fonctionManquante(error)); return; }
      const d = data as R; setP(d); setT(d?.titulaire?.id ?? ''); setS(d?.suppleant?.id ?? '');
    });
  }, [sb]);
  if (absente) return <Vide titre="Cet écran arrive avec la mise à jour de la base." texte="La permanence décès se règle ici dès que la migration du lot L2 est appliquée." />;
  const enregistrer = async () => {
    const { error } = await sb.rpc('regler_permanence_deces', { p_titulaire: t || null, p_suppleant: s || null });
    if (error) { toast(messageBase(error), { type: 'err' }); return; }
    toast('Permanence décès enregistrée.');
  };
  const options = [...membres].sort((a, b) => String(a.prenom ?? '').localeCompare(String(b.prenom ?? '')));
  return (
    <div className="ad-pile panneau">
      <p style={{ margin: 0 }}>Pour un décès signalé dans l’application, la direction Solidarité et la permanence sont prévenues tout de suite, <b>même la nuit</b> (seul cas permis). Sans rappel de la famille, la permanence est relancée à 20 min, 1 h puis 3 h. La permanence voit le prénom et le téléphone de la famille, jamais la demande.</p>
      {p && <p className="small" style={{ margin: 0 }}>Aujourd’hui : {p.titulaire?.nom ?? '—'} (titulaire){p.suppleant ? `, ${p.suppleant.nom} (suppléant·e)` : ''}.</p>}
      <label className="champ"><span>Titulaire</span><select className="input" value={t} onChange={(e) => setT(e.target.value)}><option value="">Choisir…</option>{options.map((m) => <option key={m.id} value={m.id}>{m.prenom} {m.nom}</option>)}</select></label>
      <label className="champ"><span>Suppléant·e</span><select className="input" value={s} onChange={(e) => setS(e.target.value)}><option value="">Personne</option>{options.filter((m) => m.id !== t).map((m) => <option key={m.id} value={m.id}>{m.prenom} {m.nom}</option>)}</select></label>
      <button type="button" className="btn" style={{ justifySelf: 'start' }} disabled={!t} onClick={enregistrer}>Enregistrer</button>
    </div>);
}
