'use client';
// Documents de la maison : l'armoire de chaque pôle. On y dépose les affiches, dépliants, bulletins, questionnaires,
// argumentaires, modèles et comptes rendus, pour les retrouver et les imprimer. Le gouvernement voit toutes les armoires ;
// un membre de pôle voit celle de son pôle et les documents de toute la maison.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Chargement, Feuille, Ico, RIEN_ENREGISTRE, Vide, correspond, messageErreur, useAdmin, type R } from './outils';
import { confirmer } from '@/components/Confirmer';

export const CATEGORIES_DOC: [string, string][] = [
  ['affiche', 'Affiches et kakémonos'], ['depliant', 'Dépliants'], ['bulletin', 'Bulletins et formulaires'],
  ['questionnaire', 'Questionnaires'], ['argumentaire', 'Argumentaires'], ['fiche', 'Fiches pratiques'],
  ['modele', 'Modèles de courrier'], ['compte_rendu', 'Comptes rendus'], ['charte', 'Charte et textes de référence'],
  ['archive', 'Archives'], ['autre', 'Autres'],
];
const LIB = Object.fromEntries(CATEGORIES_DOC);
const MAISON = 'maison';
const ACCEPTE = '.pdf,.jpg,.jpeg,.png,.webp,.svg,.docx,.xlsx,.pptx';
const taille = (o?: number | null) => (!o ? '' : o < 1048576 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1048576).toFixed(1).replace('.', ',')} Mo`);
const propre = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').slice(-80);

export default function Documents() {
  const sb = createClient();
  const { gouv, poles: mesPoles, aller } = useAdmin();
  // Navigation par dossiers : rien n'est ouvert en arrivant ; on choisit une armoire, puis un type de document
  const [dossier, setDossier] = useState<string | null>(null);
  const [tousPoles, setTousPoles] = useState<R[]>([]);
  const [docs, setDocs] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [armoire, setArmoire] = useState<string>('');
  const [q, setQ] = useState('');
  const [voirArchives, setVoirArchives] = useState(false);
  const [f, setF] = useState<R | null>(null);
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [errF, setErrF] = useState('');

  // Armoires où la personne peut déposer : toute la maison (gouvernement), ses pôles hors jeune de la relève
  const deposables = useMemo(() => {
    const l: [string, string][] = [];
    if (gouv) l.push([MAISON, 'Toute la maison']);
    const source = gouv ? tousPoles.map((p) => ({ id: p.id, nom: p.nom })) : mesPoles.filter((p) => p.fonction !== 'jeune_releve');
    source.forEach((p) => l.push([p.id, p.nom]));
    return l;
  }, [gouv, tousPoles, mesPoles]);
  const visibles = useMemo(() => {
    const l: [string, string][] = [['tout', 'Tout'], [MAISON, 'Toute la maison']];
    (gouv ? tousPoles : mesPoles).forEach((p: R) => l.push([p.id, p.nom]));
    return l;
  }, [gouv, tousPoles, mesPoles]);
  const nomPole = (id?: string | null) => (!id ? 'Toute la maison' : (tousPoles.find((p) => p.id === id)?.nom ?? mesPoles.find((p) => p.id === id)?.nom ?? id));
  const peutGerer = (d: R) => (gouv ? true : !!d.pole_id && mesPoles.some((p) => p.id === d.pole_id && p.fonction !== 'jeune_releve'));

  const charger = useCallback(async () => {
    const [{ data, error }, ps] = await Promise.all([
      sb.from('documents').select('*').eq('administratif', false).order('created_at', { ascending: false }),
      sb.from('poles').select('id, nom, ordre').order('ordre'),
    ]);
    if (error) setErr(messageErreur(error)); else { setDocs(data ?? []); setErr(''); }
    if (!ps.error) setTousPoles(ps.data ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const liste = useMemo(() => (docs ?? []).filter((d) =>
    (voirArchives ? d.archive : !d.archive)
    && (q.trim() ? correspond(q, d.titre, d.description, d.nom_fichier, LIB[d.categorie])
        : (armoire === 'tout' || (armoire === MAISON ? !d.pole_id : d.pole_id === armoire)) && (!dossier || d.categorie === dossier))), [docs, voirArchives, armoire, q, dossier]);
  const dansArmoire = (id: string) => (docs ?? []).filter((d) => (voirArchives ? d.archive : !d.archive) && (id === MAISON ? !d.pole_id : d.pole_id === id));

  const ouvrir = async (d: R, imprimer = false) => {
    const fen = window.open('', '_blank');
    const { data, error } = await sb.storage.from('documents').createSignedUrl(d.chemin, 600);
    if (error || !data?.signedUrl) { fen?.close(); setErr('Le document n’a pas pu être ouvert. Vérifiez vos droits ou la connexion.'); return; }
    if (fen) {
      fen.location.href = data.signedUrl;
      if (imprimer && d.type_mime === 'application/pdf') fen.addEventListener?.('load', () => { try { fen.print(); } catch { /* le lecteur PDF du navigateur garde son bouton Imprimer */ } });
    } else window.location.href = data.signedUrl;
  };

  const nouveau = () => {
    setErrF(''); setMsg(''); setFichier(null);
    const defaut = armoire && deposables.some(([id]) => id === armoire) ? armoire : deposables[0]?.[0];
    setF({ titre: '', categorie: dossier ?? 'autre', description: '', format: '', pole: defaut ?? MAISON, archive: false });
  };

  const enregistrer = async () => {
    if (!f) return;
    if (!f.titre?.trim()) return setErrF('Donnez un titre au document.');
    if (!f.id && !fichier) return setErrF('Choisissez le fichier à déposer.');
    if (fichier && fichier.size > 50 * 1048576) return setErrF('Le fichier dépasse 50 Mo. Exportez-le en PDF plus léger.');
    setEnvoi(true); setErrF('');
    const poleId = f.pole === MAISON ? null : f.pole;
    let chemin = f.chemin, nom = f.nom_fichier, type = f.type_mime, poids = f.taille;
    if (fichier) {
      chemin = `${poleId ?? MAISON}/${Date.now()}-${propre(fichier.name)}`;
      const up = await sb.storage.from('documents').upload(chemin, fichier, { contentType: fichier.type || undefined, upsert: false });
      if (up.error) { setEnvoi(false); return setErrF(`Le fichier n’a pas pu être déposé : ${messageErreur(up.error)}`); }
      nom = fichier.name; type = fichier.type || null; poids = fichier.size;
    }
    const ligne = { titre: f.titre.trim(), categorie: f.categorie, description: f.description?.trim() || null, format: f.format?.trim() || null,
      pole_id: poleId, chemin, nom_fichier: nom, type_mime: type, taille: poids, archive: !!f.archive, updated_at: new Date().toISOString() };
    const { data, error } = f.id ? await sb.from('documents').update(ligne).eq('id', f.id).select('id') : await sb.from('documents').insert(ligne).select('id');
    if (error || !data?.length) {
      if (fichier) await sb.storage.from('documents').remove([chemin]);
      setEnvoi(false);
      return setErrF(error ? messageErreur(error) : RIEN_ENREGISTRE);
    }
    if (fichier && f.id && f.chemin && f.chemin !== chemin) await sb.storage.from('documents').remove([f.chemin]);
    setEnvoi(false);
    setMsg(`« ${ligne.titre} » est rangé dans l’armoire ${poleId ? `du pôle ${nomPole(poleId)}` : 'de toute la maison'}${ligne.archive ? ', aux archives' : ''}.`);
    setF(null); setFichier(null); charger();
  };

  const basculerArchive = async (d: R) => {
    setMsg(''); setErr('');
    const { data, error } = await sb.from('documents').update({ archive: !d.archive, updated_at: new Date().toISOString() }).eq('id', d.id).select('id');
    if (error) return setErr(messageErreur(error));
    if (!data?.length) return setErr(RIEN_ENREGISTRE);
    setMsg(d.archive ? `« ${d.titre} » est revenu parmi les documents en cours.` : `« ${d.titre} » est rangé aux archives.`);
    charger();
  };

  const supprimer = async () => {
    if (!f?.id) return;
    if (!(await confirmer({ question: `Supprimer définitivement « ${f.titre} » et son fichier ?`, detail: 'Pour le garder sans l’afficher, rangez-le plutôt aux archives.', oui: 'Supprimer', danger: true }))) return;
    setEnvoi(true);
    const { data, error } = await sb.from('documents').delete().eq('id', f.id).select('id');
    if (error || !data?.length) { setEnvoi(false); return setErrF(error ? messageErreur(error) : RIEN_ENREGISTRE); }
    await sb.storage.from('documents').remove([f.chemin]);
    setEnvoi(false);
    setMsg(`« ${f.titre} » est supprimé.`);
    setF(null); charger();
  };


  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div>
          <p className="lab">Les armoires des pôles</p>
          <h1>Documents</h1>
          <p className="ad-sous">Affiches, dépliants, bulletins, questionnaires et modèles : chaque pôle range ici ses documents, pour les retrouver et les imprimer au bon moment.</p>
        </div>
        {deposables.length > 0 && <button className="btn plein" onClick={nouveau}><Ico n="ajout" taille={22} />Déposer un document</button>}
      </header>
      <div className="eq-messages" aria-live="polite">
        {err && <p className="erreur" role="alert">{err}</p>}
        {msg && <p className="succes" role="status">{msg}</p>}
      </div>

      <div className="doc-filtres">
        <label className="champ doc-recherche"><span className="sr">Rechercher un document</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher dans tous les dossiers : bulletin, forum, CAF…" /></label>
        {!q.trim() && (armoire || dossier) && (
          <nav className="doc-fil" aria-label="Où je suis">
            <button className="lien" onClick={() => { setArmoire(''); setDossier(null); }}>Documents</button>
            {armoire && <><span aria-hidden="true">›</span><button className="lien" onClick={() => setDossier(null)}>{nomPole(armoire === MAISON ? null : armoire)}</button></>}
            {dossier && <><span aria-hidden="true">›</span><b>{LIB[dossier]}</b></>}
          </nav>)}
        <button type="button" className="lien" aria-pressed={voirArchives} onClick={() => setVoirArchives(!voirArchives)}>
          {voirArchives ? 'Revenir aux documents en cours' : 'Voir les archives'}</button>
      </div>

      {!docs ? <Chargement /> : !q.trim() && !armoire ? (
        <div className="doc-dossiers">
          {gouv && (
            <button type="button" className="doc-dossier admin" onClick={() => aller('administratif')}>
              <span className="doc-dossier-ico" aria-hidden="true"><Ico n="dossier" taille={30} /></span>
              <b>Documents administratifs</b><span>Statuts, PV, Journal officiel, SIREN, banque, assurances, organigramme · réservé au bureau</span>
            </button>)}
          {visibles.filter(([id]) => id !== 'tout').map(([id, nom]) => {
            const n = dansArmoire(id).length;
            return (
              <button key={id} type="button" className={`doc-dossier${n ? '' : ' vide'}`} onClick={() => { setArmoire(id); setDossier(null); }}>
                <span className="doc-dossier-ico" aria-hidden="true"><Ico n="dossier" taille={30} /></span>
                <b>{nom}</b><span>{n ? `${n} document${n > 1 ? 's' : ''}` : 'Vide pour l’instant'}</span>
              </button>);
          })}
        </div>
      ) : !q.trim() && !dossier ? (() => {
        const ds = dansArmoire(armoire);
        const cats = CATEGORIES_DOC.map(([c, l]) => [c, l, ds.filter((d) => d.categorie === c).length] as const).filter(([, , n]) => n);
        return cats.length ? (
          <div className="doc-dossiers">
            {cats.map(([c, l, n]) => (
              <button key={c} type="button" className="doc-dossier" onClick={() => setDossier(c)}>
                <span className="doc-dossier-ico" aria-hidden="true"><Ico n="dossier" taille={30} /></span>
                <b>{l}</b><span>{n} document{n > 1 ? 's' : ''}</span>
              </button>))}
          </div>
        ) : (
          <Vide titre={voirArchives ? 'Aucune archive dans ce dossier.' : 'Ce dossier est vide.'} texte="Déposez le premier document de ce pôle.">
            {!voirArchives && deposables.some(([id]) => id === armoire) && <button className="btn plein" onClick={nouveau}>Déposer un document</button>}
          </Vide>);
      })() : !liste.length ? (
        <Vide titre={q ? 'Aucun document ne correspond.' : 'Ce dossier est vide.'} texte={q ? 'Essayez un autre mot.' : ''} />
      ) : (
        <ul className="doc-liste">
          {liste.map((d) => (
            <li key={d.id} className="doc-carte">
              <span className="doc-type" aria-hidden="true">{(d.nom_fichier?.split('.').pop() ?? 'doc').slice(0, 4).toUpperCase()}</span>
              <div className="doc-corps">
                <b>{d.titre}</b>
                <span className="muted">{[q.trim() ? nomPole(d.pole_id) : null, LIB[d.categorie], d.format, taille(d.taille), new Date(d.created_at).toLocaleDateString('fr-FR')].filter(Boolean).join(' · ')}</span>
                {d.description && <span className="doc-desc">{d.description}</span>}
              </div>
              <div className="doc-actions">
                <button className="btn" onClick={() => ouvrir(d)}>Ouvrir</button>
                {d.type_mime === 'application/pdf' && <button className="btn" onClick={() => ouvrir(d, true)}>Imprimer</button>}
                {peutGerer(d) && <button className="lien" onClick={() => basculerArchive(d)}>{d.archive ? 'Sortir des archives' : 'Archiver'}</button>}
                {peutGerer(d) && <button className="lien" onClick={() => { setErrF(''); setMsg(''); setFichier(null); setF({ ...d, pole: d.pole_id ?? MAISON }); }}>Modifier</button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Feuille titre={f?.id ? `Modifier « ${f.titre} »` : 'Déposer un document'} ouverte={!!f} fermer={() => setF(null)}
        pied={<><p className="erreur" role="alert">{errF}</p>
          <button className="btn xl plein" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : f?.id ? 'Enregistrer' : 'Déposer'}</button>
          {f?.id && <button className="lien" disabled={envoi} onClick={supprimer}>Supprimer ce document</button>}</>}>
        {f && (
          <div className="ad-pile">
            <label className="champ"><span>{f.id ? 'Remplacer le fichier (facultatif)' : 'Le fichier'}</span>
              <input className="input" type="file" accept={ACCEPTE} onChange={(e) => {
                const x = e.target.files?.[0] ?? null; setFichier(x);
                if (x && !f.titre?.trim()) setF({ ...f, titre: x.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') });
              }} />
              <small className="muted">PDF de préférence pour l’impression. Images, Word, Excel et PowerPoint acceptés, 50 Mo au plus.{f.id ? ` Fichier actuel : ${f.nom_fichier}.` : ''}</small></label>
            <label className="champ"><span>Titre</span>
              <input className="input" value={f.titre} onChange={(e) => setF({ ...f, titre: e.target.value })} placeholder="Ex. Bulletin d’adhésion A4" /></label>
            <label className="champ"><span>Armoire</span>
              <select className="input" value={f.pole} onChange={(e) => setF({ ...f, pole: e.target.value })}>
                {deposables.map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}
              </select></label>
            <fieldset className="ad-fs"><legend className="lab">Type de document</legend>
              <div className="puces">
                {CATEGORIES_DOC.map(([c, l]) => <button key={c} type="button" className="puce-choix" aria-pressed={f.categorie === c} onClick={() => setF({ ...f, categorie: c })}>{l}</button>)}
              </div>
            </fieldset>
            <label className="champ"><span>Format d’impression (facultatif)</span>
              <input className="input" value={f.format ?? ''} onChange={(e) => setF({ ...f, format: e.target.value })} placeholder="A4 recto-verso, A3, 85 × 200 cm…" /></label>
            <label className="champ"><span>À quoi il sert (facultatif)</span>
              <textarea className="input" rows={2} value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Pour le stand du forum, 200 exemplaires…" /></label>
            <button type="button" className="tuile" aria-pressed={!!f.archive} onClick={() => setF({ ...f, archive: !f.archive })}>
              <b>{f.archive ? 'Aux archives' : 'En cours'}</b><span>{f.archive ? 'Gardé, mais rangé à part.' : 'Visible dans l’armoire.'}</span></button>
          </div>
        )}
      </Feuille>
    </div>
  );
}
