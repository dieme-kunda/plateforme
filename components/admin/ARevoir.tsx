'use client';
// « Contenus à revoir » (parcours_reponse_v2.sql) : fiches démarches, services extérieurs et réponses types à re-vérifier,
// pour les pôles que l'on dirige (tout pour le gouvernement). « Revu » confirme la source et relance la date de revue ;
// « Vérifié, valider » rend actif un contenu « à faire valider ». Édition par la direction du pôle, chaque modification
// garde l'ancienne version (modifier_contenu, versions_de). Repli : message clair si la base n'est pas encore à jour.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate } from '@/lib/donnees';
import { fonctionManquante, messageBase } from '@/lib/parcours';
import { Chargement, Feuille, Ico, Puces, Vide, correspond, useAdmin, type R } from './outils';
import './parcours.css';

type Objet = 'fiche' | 'service' | 'modele';
type Onglet = 'a_revoir' | Objet;
const TABLE: Record<Objet, { t: string; cle: string; titre: string }> = {
  fiche: { t: 'fiches_demarches', cle: 'cle', titre: 'titre' },
  service: { t: 'services_exterieurs', cle: 'code', titre: 'nom' },
  modele: { t: 'modeles_reponse', cle: 'cle', titre: 'titre' },
};
const NOM_OBJET: Record<Objet, string> = { fiche: 'Fiche démarche', service: 'Service extérieur', modele: 'Réponse type' };
const STATUT: Record<string, [string, string]> = {
  a_valider: ['À faire valider', 'att'], source_verifiee: ['Source vérifiée', 'ok'], valide: ['Validé par le pôle', 'ok'],
  a_reverifier: ['À revérifier', 'err'], propose: ['Proposé', 'att'], archive: ['Archivé', ''],
};
const nomPole = (id?: string | null) => (id ? POLES.find((p) => p.id === id)?.nom ?? id : 'Commun (gouvernement)');

export default function ARevoir() {
  const sb = createClient();
  const { gouv, poles } = useAdmin();
  const dirige = useMemo(() => poles.filter((p) => p.fonction === 'responsable' || p.fonction === 'adjoint').map((p) => p.id), [poles]);
  const [onglet, setOnglet] = useState<Onglet>('a_revoir');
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
  useEffect(() => { if (onglet === 'a_revoir') chargerRevoir(); else chargerTable(onglet); }, [onglet, chargerRevoir, chargerTable]);
  const recharger = () => (onglet === 'a_revoir' ? chargerRevoir() : chargerTable(onglet));

  const revu = async (objet: Objet, cle: string, valider: boolean) => {
    setErr(''); setOk('');
    const { data, error } = await sb.rpc('marquer_revu', { p_objet: objet, p_cle: cle, p_valider: valider, p_source_date: null });
    if (error) { setErr(messageBase(error)); return; }
    setOk(`${valider ? 'Validé' : 'Revu'} : prochaine revue le ${fmtDate(String(data), { dateStyle: 'long' })}.`); recharger();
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
      <header className="ad-titre"><div><p className="lab">Réglages des réponses</p><h1>Contenus à revoir</h1></div></header>
      <p className="muted">Chaque fiche, service et réponse type a une source, une date de vérification et une date de prochaine revue. Toute modification garde l’ancienne version.</p>
      <Puces label="Contenus" valeur={onglet} changer={(v) => { setOnglet(v); setQ(''); }} options={[
        ['a_revoir', 'À revoir', revoir?.length], ['modele', 'Réponses types'], ['fiche', 'Fiches démarches'], ['service', 'Services extérieurs']]} />
      <label className="champ"><span>Rechercher</span><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Titre, pôle, organisme…" /></label>
      {ok && <p className="succes" role="status">{ok}</p>}
      <p className="erreur" role="alert">{err}</p>

      {onglet === 'a_revoir' ? (!revoir ? <Chargement /> : !revoir.length ? <Vide titre="Rien à revoir." texte="Tous les contenus de vos pôles sont à jour pour les 30 prochains jours." /> : (
        <ul className="rv-liste">
          {filtre(revoir, (x) => [x.titre, x.cle, nomPole(x.pole_id)]).map((x) => {
            const [ls, ton] = STATUT[x.statut] ?? [x.statut, ''];
            return (
              <li key={`${x.objet}-${x.cle}`} className={x.statut === 'a_reverifier' || x.raison === 'Revue dépassée' ? 'urgent' : ''}>
                <div className="rv-tete"><b>{x.titre}</b><span className={`pastille ${ton}`}>{ls}</span><span className="pastille">{x.raison}</span></div>
                <span className="small">{NOM_OBJET[x.objet as Objet]} · {nomPole(x.pole_id)} · version {x.version} · vérifié le {x.verifie_le ? fmtDate(x.verifie_le, { dateStyle: 'medium' }) : '—'} · prochaine revue le {fmtDate(x.prochaine_revue, { dateStyle: 'medium' })}</span>
                {/^https:\/\//.test(String(x.source ?? '')) ? <a className="small" href={x.source} target="_blank" rel="noopener noreferrer">Ouvrir la source officielle</a> : x.source ? <span className="small">Source : {x.source}</span> : null}
                <span className="em-actions">
                  <button type="button" className="btn sm" onClick={() => revu(x.objet, x.cle, false)}>Revu, rien à changer</button>
                  {(x.statut === 'a_valider' || x.statut === 'source_verifiee' || x.statut === 'propose') && <button type="button" className="btn sm o" onClick={() => revu(x.objet, x.cle, true)}>Vérifié, valider</button>}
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

type Champ = { k: string; l: string; type?: 'texte' | 'lignes' | 'date' | 'aide' | 'case'; aide?: string };
const CHAMPS: Record<Objet, Champ[]> = {
  modele: [
    { k: 'titre', l: 'Titre' },
    { k: 'texte', l: 'Texte de la réponse', type: 'texte', aide: 'Champs remplis par la base : {prenom}, {motif}, {accompagnant}, {reponses}, {questions}, {taches}, {interne}, {pieces_recues}, {pieces_manquantes}, {service}, {service_contact}, {service_a_apporter}, {fiche}, {rdv}, {solution}. Pas de RIB, de numéro de sécurité sociale ni de document médical.' },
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
    { k: 'telephone', l: 'Téléphone (seulement s’il est écrit sur la page source)' }, { k: 'telephone_note', l: 'Note sur le téléphone (coût, horaires)' },
    { k: 'email', l: 'E-mail' }, { k: 'site', l: 'Site (https://…)' }, { k: 'adresse', l: 'Adresse' }, { k: 'horaires', l: 'Horaires' },
    { k: 'a_apporter', l: 'À apporter au service (une ligne par document)', type: 'lignes' }, { k: 'limites', l: 'Limites', type: 'texte' },
    { k: 'departements', l: 'Départements couverts (un par ligne ; vide = partout)', type: 'lignes' },
    { k: 'source_url', l: 'Page source (https://…)' }, { k: 'source_date', l: 'Date affichée par la source' },
    { k: 'prochaine_revue', l: 'Prochaine revue', type: 'date' },
  ],
};

function Editeur({ objet, ligne, fermer }: { objet: Objet; ligne: R; fermer: (msg?: string) => void }) {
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
