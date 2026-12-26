'use client';
// Dans une demande de stage ou d'emploi : les pièces (CV, lettre), les offres qui correspondent
// (offres de la famille + France Travail + La bonne alternance), et le suivi des candidatures.
// Utilisé côté famille (espace) et côté pôle (back-office, `equipe`).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ACCEPTE_PIECES, NATURES_PIECE, SITES, STATUTS_CANDIDATURE, centreVille, deposerPiece, libType, ouvrirPiece, tailleFichier } from './commun';
import './emploi.css';

type R = Record<string, any>;
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '');

export function PiecesDemande({ demande, modifiable = true }: { demande: string; modifiable?: boolean }) {
  const sb = createClient();
  const [pieces, setPieces] = useState<R[] | null>(null);
  const [nature, setNature] = useState('cv');
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  // Utilisateur connecté : seul l'auteur d'un dépôt (colonne ajoute_par) peut retirer sa pièce.
  const [moi, setMoi] = useState<string | null>(null);
  useEffect(() => { sb.auth.getUser().then(({ data }) => setMoi(data.user?.id ?? null)); }, [sb]);
  const charger = useCallback(() => { sb.from('demande_pieces').select('*').eq('demande_id', demande).order('created_at', { ascending: false }).then(({ data }) => setPieces(data ?? [])); }, [sb, demande]);
  useEffect(() => { charger(); }, [charger]);
  const retirer = async (x: R) => {
    if (!window.confirm(`Retirer « ${x.nom_fichier} » ? Le fichier sera supprimé.`)) return;
    setErr('');
    // 1. On supprime d'abord la ligne ; on vérifie qu'une ligne a bien été supprimée (la règle d'accès peut en toucher 0 sans erreur).
    const { data, error } = await sb.from('demande_pieces').delete().eq('id', x.id).select('id');
    if (error) return setErr('Le fichier n’a pas pu être retiré. Réessayez.');
    if (!data || data.length === 0) { charger(); return setErr('Ce fichier n’a pas été retiré : seule la personne qui l’a déposé peut le retirer.'); }
    // 2. Seulement alors, on efface le fichier du stockage.
    const rm = await sb.storage.from('pieces').remove([x.chemin]);
    if (rm.error) setErr('La pièce est retirée de la liste, mais le fichier n’a pas pu être effacé du stockage. Prévenez l’équipe.');
    charger();
  };
  const ajouter = async (f: File | null) => {
    if (!f) return; setErr(''); setEnvoi(true);
    const e = await deposerPiece(demande, nature, f);
    setEnvoi(false); if (e) setErr(e); charger();
  };
  return (
    <div className="em-pieces">
      {pieces === null ? <p className="muted">…</p> : pieces.length ? (
        <ul className="em-liste">{pieces.map((x) => (
          <li key={x.id} className="em-piece">
            <span className="em-badge">{NATURES_PIECE.find(([k]) => k === x.nature)?.[1] ?? 'Pièce'}</span>
            <span className="em-piece-nom"><b>{x.nom_fichier}</b><small>{[tailleFichier(x.taille), fmt(x.created_at)].filter(Boolean).join(' · ')}</small></span>
            <span className="em-actions"><button type="button" className="btn o sm" onClick={() => ouvrirPiece(x)}>Ouvrir</button>
              <button type="button" className="lien" onClick={() => ouvrirPiece(x, true)}>Télécharger</button>
              {modifiable && moi !== null && x.ajoute_par === moi && <button type="button" className="lien" onClick={() => retirer(x)}>Retirer</button>}</span>
          </li>))}</ul>
      ) : <p className="muted" style={{ margin: 0 }}>Pas encore de CV ni de lettre.</p>}
      {modifiable && (
        <div className="em-ajout">
          <div className="puces" role="radiogroup" aria-label="Type de pièce">{NATURES_PIECE.map(([k, l]) => (
            <button key={k} type="button" role="radio" className="puce-choix" aria-checked={nature === k} aria-pressed={nature === k} onClick={() => setNature(k)}>{l}</button>))}</div>
          <label className="btn o sm">{envoi ? 'Envoi…' : 'Ajouter un fichier'}
            <input type="file" className="sr" accept={ACCEPTE_PIECES} disabled={envoi} onChange={(e) => { ajouter(e.target.files?.[0] ?? null); e.target.value = ''; }} /></label>
        </div>)}
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

export function Candidatures({ demande, ajoutExterne }: { demande: string; ajoutExterne?: (fn: (o: R) => Promise<void>) => void }) {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [f, setF] = useState({ intitule: '', structure: '', lien: '' });
  const [err, setErr] = useState('');
  const charger = useCallback(() => { sb.from('candidatures').select('*').eq('demande_id', demande).order('created_at', { ascending: false }).then(({ data }) => setListe(data ?? [])); }, [sb, demande]);
  useEffect(() => { charger(); }, [charger]);
  const ajouter = useCallback(async (o: R) => {
    setErr('');
    const { error } = await sb.from('candidatures').insert({ demande_id: demande, intitule: String(o.intitule).slice(0, 200), structure: o.structure || null, lien: o.lien || null, source: o.source || null, offre_id: o.offre_id ?? null });
    if (error) setErr('La candidature n’a pas été ajoutée. Réessayez.'); else charger();
  }, [sb, demande, charger]);
  useEffect(() => { ajoutExterne?.(ajouter); }, [ajoutExterne, ajouter]);
  const statut = async (c: R, s: string) => { await sb.from('candidatures').update({ statut: s, updated_at: new Date().toISOString() }).eq('id', c.id); charger(); };
  const obtenue = liste?.some((c) => c.statut === 'obtenue');
  return (
    <div className="em-cands">
      {obtenue && <p className="succes" style={{ margin: 0 }}>Bravo, une place est obtenue. Pensez à prévenir la maison dans les échanges.</p>}
      {liste === null ? <p className="muted">…</p> : liste.length ? (
        <ul className="em-liste">{liste.map((c) => (
          <li key={c.id} className="em-cand">
            <span className="em-cand-txt"><b>{c.lien ? <a href={c.lien} target="_blank" rel="noopener noreferrer">{c.intitule}</a> : c.intitule}</b>
              <small>{[c.structure, c.source, fmt(c.updated_at)].filter(Boolean).join(' · ')}</small></span>
            <label className="em-cand-statut"><span className="sr">Où en est cette candidature</span>
              <select className="input" value={c.statut} onChange={(e) => statut(c, e.target.value)}>
                {STATUTS_CANDIDATURE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </li>))}</ul>
      ) : <p className="muted" style={{ margin: 0 }}>Aucune candidature notée. Ajoutez celles envoyées, ou une offre de la liste en un toucher.</p>}
      <form className="em-cand-form" onSubmit={async (e) => { e.preventDefault(); if (!f.intitule.trim()) return; await ajouter({ ...f, source: 'Ajout manuel' }); setF({ intitule: '', structure: '', lien: '' }); }}>
        <input className="input" aria-label="Poste ou stage" placeholder="Poste ou stage" value={f.intitule} maxLength={200} onChange={(e) => setF({ ...f, intitule: e.target.value })} />
        <input className="input" aria-label="Entreprise" placeholder="Entreprise" value={f.structure} maxLength={120} onChange={(e) => setF({ ...f, structure: e.target.value })} />
        <button className="btn o sm" disabled={!f.intitule.trim()}>Noter la candidature</button>
      </form>
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

/** Offres qui correspondent à la recherche : d'abord celles de la famille, puis les services publics. */
export function OffresPour({ d, ajouter }: { d: R; ajouter?: (o: R) => Promise<void> }) {
  const sb = createClient();
  const r: R = d.recherche ?? {};
  const [famille, setFamille] = useState<R[] | null>(null);
  const [ext, setExt] = useState<{ offres: R[]; sources: R; enPanne?: boolean } | null>(null);
  const [ajoutees, setAjoutees] = useState<Set<string>>(new Set());
  useEffect(() => {
    let vif = true;
    let q = sb.from('offres_pro').select('id,type,titre,structure,secteur,ville,departement,debut,fin,description').eq('statut', 'ouverte').order('created_at', { ascending: false }).limit(20);
    if (r.type) q = q.eq('type', r.type);
    q.then(({ data }) => vif && setFamille(data ?? []));
    (async () => {
      const p = new URLSearchParams({ type: r.type ?? '', mots: r.metier ?? '', romes: r.romes ?? '', dept: r.departement ?? '' });
      if (r.insee && (r.type === 'alternance' || r.type === 'emploi')) { const c = await centreVille(r.insee); if (c) { p.set('lat', String(c.lat)); p.set('lon', String(c.lon)); } }
      try { const x = await fetch(`/api/offres?${p}`); if (vif) setExt(x.ok ? await x.json() : { offres: [], sources: {} }); } catch { if (vif) setExt({ offres: [], sources: {} }); }
    })();
    return () => { vif = false; };
  }, [sb, r.type, r.metier, r.romes, r.departement, r.insee]);
  const sites = useMemo(() => SITES.filter((s) => !r.type || s.types.includes(r.type)), [r.type]);
  const prendre = async (o: R, cle: string) => { if (!ajouter) return; await ajouter(o); setAjoutees((s) => new Set(s).add(cle)); };
  const branche = ext?.sources?.franceTravail || ext?.sources?.bonneAlternance;
  return (
    <div className="em-offres">
      <h4>Dans la famille</h4>
      {famille === null ? <p className="muted">…</p> : famille.length ? (
        <ul className="em-liste">{famille.map((o) => (
          <li key={o.id} className="em-offre famille">
            <span className="em-badge or">Famille</span>
            <span className="em-offre-txt"><b>{o.titre}</b><small>{[libType(o.type), o.structure, o.ville, o.debut ? `dès le ${fmt(o.debut)}` : ''].filter(Boolean).join(' · ')}</small>
              {o.description && <span className="em-offre-desc">{o.description}</span>}</span>
            {ajouter && <button type="button" className="btn sm" disabled={ajoutees.has(o.id)} onClick={() => prendre({ intitule: o.titre, structure: o.structure, source: 'Offre de la famille', offre_id: o.id }, o.id)}>{ajoutees.has(o.id) ? 'Ajoutée' : 'Ça m’intéresse'}</button>}
          </li>))}</ul>
      ) : <p className="muted" style={{ margin: 0 }}>Pas encore d’offre de la famille pour ce type. Le pôle peut solliciter les membres qui ont un réseau.</p>}
      {famille && famille.length > 0 && ajouter && <p className="muted em-note">« Ça m’intéresse » note l’offre dans vos candidatures ; le pôle fait le lien avec le membre qui la propose.</p>}

      <h4>Offres publiques{r.metier ? ` · ${r.metier}` : ''}{r.ville ? ` · ${r.ville}` : ''}</h4>
      {ext === null ? <p className="muted">Recherche des offres…</p> : ext.offres.length ? (
        <ul className="em-liste">{ext.offres.slice(0, 25).map((o) => (
          <li key={o.id} className="em-offre">
            <span className="em-badge">{o.source === 'France Travail' ? 'France Travail' : 'Alternance'}</span>
            <span className="em-offre-txt"><b>{o.lien ? <a href={o.lien} target="_blank" rel="noopener noreferrer">{o.titre}</a> : o.titre}</b>
              <small>{[o.structure, o.lieu, o.contrat, fmt(o.date)].filter(Boolean).join(' · ')}</small></span>
            {ajouter && <button type="button" className="btn o sm" disabled={ajoutees.has(o.id)} onClick={() => prendre({ intitule: o.titre, structure: o.structure, lien: o.lien, source: o.source }, o.id)}>{ajoutees.has(o.id) ? 'Ajoutée' : 'Je postule'}</button>}
          </li>))}</ul>
      ) : <p className="muted" style={{ margin: 0 }}>{ext.enPanne ? 'Le service France Travail ne répond pas en ce moment. Réessayez plus tard, ou cherchez sur les sites ci-dessous.' : branche ? 'Aucune offre publique ne correspond pour l’instant. Essayez un métier plus large, ou les sites ci-dessous.' : 'Cherchez directement sur les sites publics ci-dessous.'}</p>}
      <ul className="em-sites">{sites.map((s) => (
        <li key={s.nom}><a href={s.url} target="_blank" rel="noopener noreferrer"><b>{s.nom}</b><span>{s.texte}</span></a></li>))}</ul>
    </div>
  );
}

/** Bloc complet dans le détail d'une demande côté famille. */
export default function SuiviEmploi({ d, prenom }: { d: R; prenom?: string }) {
  const sb = createClient();
  const [ajout, setAjout] = useState<((o: R) => Promise<void>) | null>(null);
  const [relais, setRelais] = useState<R | null>(null);
  const recevoir = useCallback((fn: (o: R) => Promise<void>) => setAjout(() => fn), []);
  useEffect(() => { sb.rpc('relais_resume', { p_demande: d.id }).then(({ data }) => setRelais(((data as R[]) ?? [])[0] ?? null)); }, [sb, d.id]);
  const r: R = d.recherche ?? {};
  return (
    <div className="em-suivi">
      <div className="panneau em-p">
        <p className="es-lab">La recherche{prenom ? ` de ${prenom}` : ''}</p>
        <p className="em-resume">{[libType(r.type), r.metier, r.ville, r.debut ? `à partir du ${fmt(r.debut)}` : ''].filter(Boolean).join(' · ') || 'Précisez la recherche dans les échanges.'}</p>
        {relais && relais.sollicites > 0 && <p className="em-reseau">Réseau de la maison : {relais.sollicites} membre{relais.sollicites > 1 ? 's' : ''} sollicité{relais.sollicites > 1 ? 's' : ''}{relais.peuvent_aider ? `, ${relais.peuvent_aider} peu${relais.peuvent_aider > 1 ? 'vent' : 't'} aider` : ''}.</p>}
      </div>
      <div className="panneau em-p"><p className="es-lab">CV et lettre de motivation</p><PiecesDemande demande={d.id} modifiable={d.statut !== 'close'} /></div>
      <div className="panneau em-p"><p className="es-lab">Offres pour {prenom ?? 'vous'}</p><OffresPour d={d} ajouter={ajout ?? undefined} /></div>
      <div className="panneau em-p"><p className="es-lab">Candidatures</p><Candidatures demande={d.id} ajoutExterne={recevoir} /></div>
    </div>
  );
}
