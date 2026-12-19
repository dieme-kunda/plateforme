'use client';
// Documents administratifs : les papiers officiels de l'organisation, réservés au bureau.
// Statuts, règlement intérieur, PV, récépissé et publication au Journal officiel, RNA, SIREN, banque, assurances,
// domiciliation, organigramme, livre des règles, contrats, courriers officiels, comptes.
// Un papier arrive : on le dépose ici tout de suite ; on le télécharge d'un toucher. Une nouvelle version garde l'ancienne aux archives.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Chargement, Feuille, Ico, RIEN_ENREGISTRE, Vide, correspond, messageErreur, type R } from './outils';

export const RUBRIQUES_ADMIN: [string, string, string][] = [
  ['statuts', 'Statuts', 'Textes fondateurs'], ['reglement', 'Règlement intérieur', 'Textes fondateurs'], ['charte', 'Charte et Décalogue', 'Textes fondateurs'],
  ['pv', 'Procès-verbaux d’assemblée', 'Assemblées'],
  ['publication', 'Récépissé et Journal officiel', 'Déclaration'], ['identifiants', 'RNA, SIREN, SIRET', 'Déclaration'],
  ['domiciliation', 'Siège et domiciliation', 'Siège'],
  ['banque', 'Banque (RIB, contrats)', 'Argent'], ['comptes', 'Comptes et bilans', 'Argent'], ['assurance', 'Assurances', 'Argent'],
  ['organigramme', 'Organigramme', 'Organisation'], ['livre_regles', 'Livre des règles', 'Organisation'],
  ['contrat', 'Contrats et conventions', 'Courriers'], ['courrier_officiel', 'Courriers officiels', 'Courriers'], ['autre', 'Autres papiers', 'Courriers'],
];
const LIB = Object.fromEntries(RUBRIQUES_ADMIN.map(([k, l]) => [k, l]));
const GROUPES = [...new Set(RUBRIQUES_ADMIN.map(([, , g]) => g))];
/** Ce qu'une organisation en règle doit avoir sous la main. */
const ATTENDUS: [string, string][] = [
  ['statuts', 'Statuts signés'], ['reglement', 'Règlement intérieur'], ['charte', 'Charte'], ['pv', 'PV de l’assemblée constitutive'],
  ['publication', 'Récépissé de la préfecture et annonce au Journal officiel'], ['identifiants', 'Avis de situation SIREN'],
  ['domiciliation', 'Attestation de domiciliation'], ['banque', 'RIB du compte de l’organisation'], ['assurance', 'Attestation d’assurance responsabilité civile'],
  ['organigramme', 'Organigramme'], ['livre_regles', 'Livre des règles'],
];
const ACCEPTE = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.pptx,.odt';
const taille = (o?: number | null) => (!o ? '' : o < 1048576 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1048576).toFixed(1).replace('.', ',')} Mo`);
const propre = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').slice(-80);

export default function DocumentsAdministratifs() {
  const sb = useMemo(() => createClient(), []);
  const [docs, setDocs] = useState<R[] | null>(null);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [archives, setArchives] = useState(false);
  const [f, setF] = useState<R | null>(null);
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false); const [errF, setErrF] = useState('');
  const [glisse, setGlisse] = useState(false);
  const [groupe, setGroupe] = useState<string | null>(null);

  const charger = useCallback(async () => {
    const { data, error } = await sb.from('documents').select('*').eq('administratif', true).order('date_document', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
    if (error) setErr(messageErreur(error)); else { setDocs(data ?? []); setErr(''); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const liste = useMemo(() => (docs ?? []).filter((d) => (archives ? d.archive : !d.archive) && (!q.trim() || correspond(q, d.titre, d.description, d.nom_fichier, LIB[d.categorie]))), [docs, archives, q]);
  const groupeDe = (c: string) => RUBRIQUES_ADMIN.find(([k]) => k === c)?.[2];
  const manquants = ATTENDUS.filter(([k]) => !(docs ?? []).some((d) => d.categorie === k && !d.archive));

  const telecharger = async (d: R, voir = false) => {
    const { data, error } = await sb.storage.from('documents').createSignedUrl(d.chemin, 600, voir ? undefined : { download: d.nom_fichier || true });
    if (error || !data?.signedUrl) return setErr('Le document n’a pas pu être ouvert. Vérifiez la connexion.');
    if (voir) window.open(data.signedUrl, '_blank', 'noopener'); else window.location.href = data.signedUrl;
  };
  const nouveau = (categorie = 'autre', base?: R) => {
    setErrF(''); setMsg(''); setFichier(null);
    setF(base ? { titre: base.titre, categorie: base.categorie, description: base.description ?? '', date_document: '', remplace: base }
      : { titre: categorie !== 'autre' ? (ATTENDUS.find(([k]) => k === categorie)?.[1] ?? '') : '', categorie, description: '', date_document: '' });
  };
  const choisirFichier = (x: File | null) => {
    setFichier(x);
    if (x && f && !f.titre?.trim()) setF({ ...f, titre: x.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') });
  };

  const enregistrer = async () => {
    if (!f) return;
    if (!f.titre?.trim()) return setErrF('Donnez un titre au document.');
    if (!f.id && !fichier) return setErrF('Choisissez le fichier à déposer.');
    if (fichier && fichier.size > 50 * 1048576) return setErrF('Le fichier dépasse 50 Mo.');
    setEnvoi(true); setErrF('');
    let chemin = f.chemin, nom = f.nom_fichier, type = f.type_mime, poids = f.taille;
    if (fichier) {
      chemin = `bureau/${Date.now()}-${propre(fichier.name)}`;
      const up = await sb.storage.from('documents').upload(chemin, fichier, { contentType: fichier.type || undefined, upsert: false });
      if (up.error) { setEnvoi(false); return setErrF(`Le fichier n’a pas pu être déposé : ${messageErreur(up.error)}`); }
      nom = fichier.name; type = fichier.type || null; poids = fichier.size;
    }
    const ligne = { titre: f.titre.trim(), categorie: f.categorie, description: f.description?.trim() || null, date_document: f.date_document || null,
      administratif: true, pole_id: null, chemin, nom_fichier: nom, type_mime: type, taille: poids, archive: false, updated_at: new Date().toISOString() };
    const { data, error } = f.id ? await sb.from('documents').update(ligne).eq('id', f.id).select('id') : await sb.from('documents').insert(ligne).select('id');
    if (error || !data?.length) {
      if (fichier) await sb.storage.from('documents').remove([chemin]);
      setEnvoi(false); return setErrF(error ? messageErreur(error) : RIEN_ENREGISTRE);
    }
    // Nouvelle version : l'ancienne part aux archives, rien n'est perdu
    if (f.remplace?.id) await sb.from('documents').update({ archive: true, updated_at: new Date().toISOString() }).eq('id', f.remplace.id);
    setEnvoi(false);
    setMsg(`« ${ligne.titre} » est rangé dans « ${LIB[ligne.categorie]} »${f.remplace ? ' ; l’ancienne version est aux archives' : ''}.`);
    setF(null); setFichier(null); charger();
  };
  const archiver = async (d: R) => {
    const { error } = await sb.from('documents').update({ archive: !d.archive, updated_at: new Date().toISOString() }).eq('id', d.id);
    if (error) return setErr(messageErreur(error));
    setMsg(d.archive ? `« ${d.titre} » est revenu parmi les documents en cours.` : `« ${d.titre} » est rangé aux archives.`); charger();
  };

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div>
          <p className="lab">Réservé au bureau</p>
          <h1>Documents administratifs</h1>
          <p className="ad-sous">Tous les papiers officiels de l’organisation, au même endroit. Un papier arrive : déposez-le tout de suite. Chacun se télécharge d’un toucher ; une nouvelle version garde l’ancienne aux archives.</p>
        </div>
        <button className="btn plein" onClick={() => nouveau(groupe ? RUBRIQUES_ADMIN.find(([, , g]) => g === groupe)?.[0] : undefined)}><Ico n="ajout" taille={22} />Déposer un document</button>
      </header>
      <div className="eq-messages" aria-live="polite">
        {err && <p className="erreur" role="alert">{err}</p>}
        {msg && <p className="succes" role="status">{msg}</p>}
      </div>

      {docs && manquants.length > 0 && (
        <section className="panneau ad-pile" aria-labelledby="t-manquants">
          <h2 className="ad-h2" id="t-manquants">Il manque encore {manquants.length} papier{manquants.length > 1 ? 's' : ''}</h2>
          <div className="puces">{manquants.map(([k, l]) => <button key={k} type="button" className="puce-choix" onClick={() => nouveau(k)}>+ {l}</button>)}</div>
        </section>)}

      <div className="dadm-outils">
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher : statuts, SIREN, assurance…" aria-label="Chercher un document" />
        <button type="button" className="puce-choix" aria-pressed={archives} onClick={() => setArchives(!archives)}>{archives ? 'Voir les documents en cours' : 'Voir les archives'}</button>
      </div>

      {!q.trim() && groupe && (
        <nav className="doc-fil" aria-label="Où je suis"><button className="lien" onClick={() => setGroupe(null)}>Documents administratifs</button><span aria-hidden="true">›</span><b>{groupe}</b></nav>)}
      {!docs ? <Chargement /> : !q.trim() && !groupe ? (
        <div className="doc-dossiers">
          {GROUPES.map((g) => {
            const n = liste.filter((d) => groupeDe(d.categorie) === g).length;
            const sous = RUBRIQUES_ADMIN.filter(([, , x]) => x === g).map(([, l]) => l).join(', ');
            return (
              <button key={g} type="button" className={`doc-dossier${n ? '' : ' vide'}`} onClick={() => setGroupe(g)}>
                <span className="doc-dossier-ico" aria-hidden="true"><Ico n="dossier" taille={30} /></span>
                <b>{g}</b><span>{n ? `${n} document${n > 1 ? 's' : ''}` : 'Vide pour l’instant'} · {sous}</span>
              </button>);
          })}
        </div>
      ) : (() => {
        const l = liste.filter((d) => q.trim() || groupeDe(d.categorie) === groupe);
        if (!l.length) return <Vide titre={q ? 'Aucun document ne correspond.' : archives ? 'Aucun document aux archives ici.' : 'Ce dossier est vide.'} texte={q ? 'Essayez un autre mot.' : 'Déposez le premier papier de ce dossier.'} />;
        return (
          <ul className="dadm-liste">{l.map((d) => (
            <li key={d.id} className="dadm-doc">
              <div className="dadm-ico" aria-hidden="true">{(d.nom_fichier?.split('.').pop() || 'doc').slice(0, 4).toUpperCase()}</div>
              <div className="dadm-txt">
                <b>{d.titre}</b>
                <span>{LIB[d.categorie] ?? d.categorie}{d.date_document ? ` · ${fmtDate(d.date_document, { dateStyle: 'long' })}` : ''}{d.taille ? ` · ${taille(d.taille)}` : ''}</span>
                {d.description && <small>{d.description}</small>}
              </div>
              <div className="dadm-act">
                <button className="btn sm" onClick={() => telecharger(d)}>Télécharger</button>
                <button className="btn o sm" onClick={() => telecharger(d, true)}>Ouvrir</button>
                {!d.archive && <button className="lien" onClick={() => nouveau(d.categorie, d)}>Nouvelle version</button>}
                <button className="lien" onClick={() => archiver(d)}>{d.archive ? 'Ressortir' : 'Archiver'}</button>
              </div>
            </li>))}</ul>);
      })()}

      <Feuille titre={f?.remplace ? `Nouvelle version : ${f.remplace.titre}` : 'Déposer un document administratif'} ouverte={!!f} fermer={() => setF(null)}
        pied={<><p className="erreur" role="alert">{errF}</p><button className="btn xl plein" disabled={envoi} onClick={enregistrer}>{envoi ? 'Dépôt en cours…' : 'Ranger le document'}</button></>}>
        {f && (
          <div className="ad-pile">
            <label className={`dadm-depot${glisse ? ' glisse' : ''}`} onDragOver={(e) => { e.preventDefault(); setGlisse(true); }} onDragLeave={() => setGlisse(false)}
              onDrop={(e) => { e.preventDefault(); setGlisse(false); choisirFichier(e.dataTransfer.files?.[0] ?? null); }}>
              <input type="file" accept={ACCEPTE} onChange={(e) => choisirFichier(e.target.files?.[0] ?? null)} />
              <b>{fichier ? fichier.name : 'Choisir le fichier'}</b>
              <span>{fichier ? taille(fichier.size) : 'PDF, photo, Word, Excel… ou glissez-le ici. Sur téléphone, vous pouvez prendre le papier en photo.'}</span>
            </label>
            <label className="champ"><span>Titre</span><input className="input" value={f.titre} onChange={(e) => setF({ ...f, titre: e.target.value })} placeholder="Ex. Récépissé de déclaration en préfecture" /></label>
            <fieldset className="ad-fs"><legend className="lab">Rubrique</legend>
              <div className="puces">{RUBRIQUES_ADMIN.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={f.categorie === k} onClick={() => setF({ ...f, categorie: k })}>{l}</button>)}</div>
            </fieldset>
            <label className="champ"><span>Date du document (facultatif)</span><input className="input" type="date" value={f.date_document ?? ''} onChange={(e) => setF({ ...f, date_document: e.target.value })} /></label>
            <label className="champ"><span>Note (facultatif)</span><input className="input" value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ex. version signée déposée en préfecture" /></label>
            <p className="small" style={{ margin: 0 }}>Seuls les membres du bureau voient et téléchargent ces documents.</p>
          </div>)}
      </Feuille>
    </div>
  );
}
