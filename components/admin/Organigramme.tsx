'use client';
/**
 * Back-office « Organigramme » (lot L12), style V9.
 * À relire (texte ou photo modifiés : ni numéro, ni insulte), propositions d'aide, fiches (sans compte comprises,
 * reliées plus tard au compte), ordre d'affichage, instances, « Mettre en avant » un nouveau membre d'équipe (contrat L6).
 * Relecture et fiches : secrétariat et président. Mise en avant : aussi la Communication et le gouvernement (règle L6).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { ouvrirConversation } from '@/components/admin/dossier/ecrire';
import { aplatir, Avatar, erreurOrg, Ico, type Organigramme as Org, type Personne, reduirePhoto, usePhotosOrg } from '@/components/organigramme/commun';
import '@/components/organigramme/organigramme.css';

type R = Record<string, any>;
type Bo = { relecteur: boolean; a_relire: R[]; aides: R[]; fiches: R[]; instances: { code: string; nom: string }[]; poles: { id: string; nom: string }[] };
type Onglet = 'relire' | 'aides' | 'fiches' | 'ordre' | 'instances' | 'avant';
const POSTES: [string, string][] = [['', 'Aucun'], ['president', 'Président'], ['vice_president', 'Vice-président'], ['secretaire', 'Secrétaire'], ['secretaire_adjoint', 'Secrétaire adjoint'], ['tresorier', 'Trésorier'], ['tresorier_adjoint', 'Trésorier adjoint']];
const FONCTIONS: [string, string][] = [['responsable', 'Responsable'], ['adjoint', 'Adjoint'], ['charge_mission', 'Chargé de mission'], ['jeune_releve', 'Jeune de la relève']];
const dans = (jours: number) => { const d = new Date(); d.setDate(d.getDate() + jours); return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }); };

export default function OrganigrammeBo({ param }: { param?: string }) {
  const sb = useMemo(() => createClient(), []);
  const [bo, setBo] = useState<Bo | null>(null);
  const [o, setO] = useState<Org | null>(null);
  const [err, setErr] = useState('');
  const [onglet, setOnglet] = useState<Onglet>(param === 'aides' ? 'aides' : 'relire');
  const charger = useCallback(async () => {
    const [a, b] = await Promise.all([sb.rpc('org_bo'), sb.rpc('organigramme')]);
    if (a.error) { setErr(erreurOrg(a.error)); return; }
    setBo(a.data as Bo); if (!b.error) setO(b.data as Org);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { if (bo && !bo.relecteur && ['relire', 'aides', 'fiches', 'ordre', 'instances'].includes(onglet)) setOnglet('avant'); }, [bo, onglet]);

  if (err) return <div className="org"><div className="org-vide" role="alert"><h1>Organigramme</h1><p>{err}</p></div></div>;
  if (!bo) return <div className="org"><div className="org-squel" role="status" aria-label="Chargement"><div /><div /></div></div>;
  const onglets: [Onglet, string, number?][] = bo.relecteur
    ? [['relire', 'À relire', bo.a_relire.length], ['aides', 'Ils proposent leur aide', bo.aides.length], ['fiches', 'Fiches'], ['ordre', 'Ordre d’affichage'], ['instances', 'Instances'], ['avant', 'Mettre en avant']]
    : [['avant', 'Mettre en avant']];
  return (
    <div className="org">
      <header className="org-tete">
        <h1>Organigramme</h1>
        <p className="org-chapeau">Ce que la famille voit dans « Qui fait vivre la maison ». La composition suit la base (fonctions, pôles, bénévoles validés) : ici, on relit les présentations, on crée les fiches des personnes sans compte et on choisit l’ordre.</p>
        <p><a className="o-lien" href="/espace#organigramme">Voir l’organigramme comme un membre</a></p>
      </header>
      <nav className="org-bo-onglets" aria-label="Organigramme">
        {onglets.map(([k, l, n]) => <button key={k} type="button" aria-pressed={onglet === k} onClick={() => setOnglet(k)}>{l}{!!n && <span className="org-pastille" aria-label={`${n} en attente`}>{n}</span>}</button>)}
      </nav>
      {onglet === 'relire' && <ARelire liste={bo.a_relire} fini={charger} />}
      {onglet === 'aides' && <Aides liste={bo.aides} fini={charger} />}
      {onglet === 'fiches' && <Fiches bo={bo} o={o} fini={charger} />}
      {onglet === 'ordre' && o && <Ordre o={o} fini={charger} />}
      {onglet === 'instances' && o && <Instances bo={bo} o={o} fini={charger} />}
      {onglet === 'avant' && o && <MettreEnAvant o={o} />}
    </div>
  );
}

/* ================================================================ À relire */
function ARelire({ liste, fini }: { liste: R[]; fini: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const lire = usePhotosOrg(liste.flatMap((x) => [x.avant?.photo, x.photo_proposee]));
  const [mots, setMots] = useState<Record<string, string>>({});
  const [ouvert, setOuvert] = useState<string | null>(null);
  if (!liste.length) return <div className="org-vide"><h2>Tout est relu</h2><p className="muted">Quand quelqu’un modifie sa présentation ou sa photo, elle arrive ici avant d’être visible.</p></div>;
  const relire = async (x: R, oui: boolean, quoi = 'tout') => {
    const { error } = await sb.rpc('org_relire', { p_fiche: x.fiche_id, p_accepter: oui, p_mot: oui ? null : (mots[x.fiche_id] ?? '').trim() || null, p_quoi: quoi });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    toast(oui ? `Présentation de ${x.nom} publiée.` : `${x.nom} est prévenu·e de ce qu’il faut revoir.`); setOuvert(null); fini();
  };
  return (
    <section className="org-lignes-bo" aria-label="Présentations à relire">
      {liste.map((x) => (
        <article key={x.fiche_id} className="org-relire">
          <header style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <Avatar p={{ cle: x.fiche_id, initiales: (x.nom ?? '·').split(' ').map((m: string) => m[0]).join('').slice(0, 2), photo: null, nom: x.nom }} taille="s" url={null} />
            <span className="org-r-txt"><b>{x.nom}</b><small>{x.mineur ? 'Mineur · prénom et initiale seulement, photo pour sa famille' : 'Envoyé en relecture'}</small></span>
          </header>
          {x.propose && (
            <div className="org-comparer">
              <div><b>Aujourd’hui</b><p>{x.avant?.ce_que_je_fais || <span className="muted">Rien</span>}</p>
                {!!x.avant?.qualites?.length && <ul className="org-qualites">{x.avant.qualites.map((q: string) => <li key={q}>{q}</li>)}</ul>}
                {x.avant?.mot && <p className="muted">« {x.avant.mot} »</p>}</div>
              <div className="nouveau"><b>Proposé</b><p>{x.propose.ce_que_je_fais || <span className="muted">Rien</span>}</p>
                {!!x.propose.qualites?.length && <ul className="org-qualites">{x.propose.qualites.map((q: string) => <li key={q}>{q}</li>)}</ul>}
                {x.propose.mot && <p>« {x.propose.mot} »</p>}</div>
            </div>)}
          {x.photo_proposee && (
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="muted">Photo proposée :</span>
              <span className="org-av l">{lire(x.photo_proposee) ? <img src={lire(x.photo_proposee)!} alt={`Photo proposée par ${x.nom}`} /> : '…'}</span>
              <span className="muted" style={{ fontSize: 'var(--t-meta)' }}>Une vraie photo de la personne ? Jamais une image créée ou générée.</span>
            </div>)}
          <div className="org-f-actions">
            <button type="button" className="o-btn petit" onClick={() => relire(x, true)}><Ico n="coche" />Publier</button>
            {x.propose && x.photo_proposee && <button type="button" className="o-btn contour petit" onClick={() => relire(x, true, 'texte')}>Publier le texte seulement</button>}
            <button type="button" className="o-btn contour petit" onClick={() => setOuvert(ouvert === x.fiche_id ? null : x.fiche_id)}>Demander une modification</button>
          </div>
          {ouvert === x.fiche_id && (
            <div className="org-champ">
              <label htmlFor={`mot-${x.fiche_id}`}>Votre mot, toujours aimable (la personne le lit)</label>
              <textarea id={`mot-${x.fiche_id}`} maxLength={300} value={mots[x.fiche_id] ?? ''} onChange={(e) => setMots({ ...mots, [x.fiche_id]: e.target.value })} placeholder="Par exemple : merci, pouvez-vous retirer votre numéro ? On vous écrit dans l’application." />
              <div className="org-f-actions"><button type="button" className="o-btn petit" disabled={!(mots[x.fiche_id] ?? '').trim()} onClick={() => relire(x, false)}>Envoyer le mot</button></div>
            </div>)}
        </article>))}
    </section>
  );
}

/* ================================================================ Propositions d'aide */
function Aides({ liste, fini }: { liste: R[]; fini: () => void }) {
  const sb = useMemo(() => createClient(), []);
  if (!liste.length) return <div className="org-vide"><h2>Aucune proposition en attente</h2><p className="muted">Quand un membre touche « Vous voulez aider ? » sur un poste à pourvoir, sa proposition arrive ici.</p></div>;
  return (
    <ul className="org-lignes-bo" aria-label="Propositions d’aide">
      {liste.map((a) => (
        <li key={a.id} className="org-ligne-bo" style={{ gridTemplateColumns: '1fr' }}>
          <span className="org-r-txt"><b>{a.nom}</b><small>{a.pole ? `Pôle ${a.pole}` : 'La maison'}{a.poste ? ` · ${({ responsable: 'responsable', adjoint: 'adjoint', equipe: 'équipe', benevole: 'bénévole' } as R)[a.poste] ?? a.poste}` : ''} · {new Date(a.cree_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</small></span>
          {a.mot && <p>« {a.mot} »</p>}
          <div className="org-f-actions">
            <button type="button" className="o-btn petit" onClick={async () => { const r = await ouvrirConversation(sb, a.profil_id); if (!r.ok) toast(r.erreur, { type: 'err' }); }}><Ico n="bulle" />Écrire</button>
            <button type="button" className="o-btn contour petit" onClick={async () => { const { error } = await sb.rpc('org_aide_traitee', { p_id: a.id }); if (error) toast(erreurOrg(error), { type: 'err' }); else { toast('Proposition traitée.'); fini(); } }}>Marquer comme traitée</button>
          </div>
          <small className="muted">Pour l’ajouter à un pôle ou aux bénévoles : « Équipe et rôles ». Il apparaîtra alors de lui-même dans l’organigramme.</small>
        </li>))}
    </ul>
  );
}

/* ================================================================ Fiches */
function Fiches({ bo, o, fini }: { bo: Bo; o: Org | null; fini: () => void }) {
  const [edit, setEdit] = useState<R | null>(null);
  const sansCompte = bo.fiches.filter((f) => !f.profil_id);
  const nonRelies = sansCompte.filter((f) => !f.poste_bureau && !f.pole_id && !f.groupe && !(f.instances ?? []).length);
  const avecCompte = bo.fiches.filter((f) => f.profil_id);
  const personnes = o ? aplatir(o).filter((p) => p.profil_id) : [];
  if (edit) return <EditerFiche f={edit} bo={bo} fermer={() => setEdit(null)} fini={() => { setEdit(null); fini(); }} />;
  return (
    <div className="org-section">
      <div className="org-f-actions">
        <button type="button" className="o-btn" onClick={() => setEdit({ nouvelle: true, qualites: [] })}><Ico n="plus" />Fiche sans compte</button>
      </div>
      <p className="muted">Une fiche sans compte présente une personne qui n’est pas encore dans l’application (par exemple une secrétaire nommée, un intervenant extérieur). Reliez-la à son compte dès qu’elle en a un.</p>
      {nonRelies.length > 0 && <p className="org-etat attente"><Ico n="horloge" /><span>{nonRelies.length} {nonRelies.length > 1 ? 'fiches ne sont placées' : 'fiche n’est placée'} nulle part : elles n’apparaissent pas. Donnez-leur une place ou reliez-les à un compte.</span></p>}
      <h2>Sans compte</h2>
      <ul className="org-lignes-bo">
        {sansCompte.length === 0 && <li className="muted">Aucune.</li>}
        {sansCompte.map((f) => <LigneFiche key={f.fiche_id} f={f} bo={bo} ouvrir={() => setEdit(f)} />)}
      </ul>
      <h2>Présentations des membres</h2>
      <p className="muted">Touchez une personne pour corriger sa présentation (ce que vous écrivez ici est publié directement).</p>
      <ul className="org-lignes-bo">
        {personnes.map((p) => {
          const f = avecCompte.find((x) => x.profil_id === p.profil_id);
          return <LigneFiche key={p.cle} f={f ?? { profil_id: p.profil_id, prenom: p.prenom, nom: p.nom, qualites: [] }} bo={bo} p={p} ouvrir={() => setEdit(f ?? { profil_id: p.profil_id, prenom: p.prenom, nom: p.nom, qualites: [] })} />;
        })}
      </ul>
    </div>
  );
}
function LigneFiche({ f, bo, p, ouvrir }: { f: R; bo: Bo; p?: Personne & { ou?: string[] }; ouvrir: () => void }) {
  const place = p?.ou?.join(' · ') ?? [POSTES.find(([k]) => k === f.poste_bureau)?.[1], f.pole_id && `${FONCTIONS.find(([k]) => k === f.pole_fonction)?.[1]}, ${bo.poles.find((x) => x.id === f.pole_id)?.nom}`,
    f.groupe === 'benevole' ? 'Bénévole' : f.groupe === 'intervenant' ? 'Intervenant' : null].filter(Boolean).join(' · ');
  return (
    <li className="org-ligne-bo">
      <Avatar p={{ cle: f.fiche_id ?? f.profil_id ?? 'x', initiales: `${(f.prenom ?? '')[0] ?? ''}${(f.nom ?? '')[0] ?? ''}`.toUpperCase(), photo: f.photo ?? p?.photo ?? null, nom: '' }} taille="s" />
      <span className="org-r-txt"><b>{f.nom_affiche || `${f.prenom ?? ''} ${f.nom ?? ''}`.trim() || p?.nom}</b><small>{place || 'Placée nulle part'}{f.source ? ' · portrait officiel' : ''}{f.a_relire ? ' · à relire' : ''}</small></span>
      <button type="button" className="o-btn contour petit" onClick={ouvrir}><Ico n="crayon" />Modifier</button>
    </li>
  );
}
function EditerFiche({ f, bo, fermer, fini }: { f: R; bo: Bo; fermer: () => void; fini: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [v, setV] = useState<R>({ ...f, qualitesTexte: (f.qualites ?? []).join(', ') });
  const [envoi, setEnvoi] = useState(false); const [err, setErr] = useState('');
  const [q, setQ] = useState(''); const [trouves, setTrouves] = useState<R[]>([]);
  const entree = useRef<HTMLInputElement>(null);
  const lire = usePhotosOrg([v.photo]);
  const sansCompte = !v.profil_id;
  const maj = (k: string, x: any) => setV((a) => ({ ...a, [k]: x }));
  const enregistrer = async () => {
    setEnvoi(true); setErr('');
    const p: R = { fiche_id: v.fiche_id ?? null, profil_id: v.profil_id ?? null, nom_affiche: v.nom_affiche ?? '', mission: v.mission ?? '', ce_que_je_fais: v.ce_que_je_fais ?? '', mot: v.mot ?? '',
      qualites: String(v.qualitesTexte ?? '').split(',').map((s) => s.trim()).filter(Boolean), feminin: !!v.feminin };
    if (v.photo !== f.photo) p.photo = v.photo ?? '';
    if (sansCompte) Object.assign(p, { prenom: v.prenom ?? '', nom: v.nom ?? '', mineur: !!v.mineur, poste_bureau: v.poste_bureau ?? '', pole_id: v.pole_id ?? '', pole_fonction: v.pole_fonction ?? '', groupe: v.groupe ?? '', apparait: v.apparait !== false });
    const { error } = await sb.rpc('org_enregistrer_fiche', { p });
    setEnvoi(false);
    if (error) { setErr(erreurOrg(error)); return; }
    toast('Fiche enregistrée.'); fini();
  };
  const photo = async (fichier?: File | null) => {
    if (!fichier) return;
    try {
      let id = v.fiche_id;
      if (!id) { // créer la fiche d'abord (le dossier de la photo porte son numéro)
        const { data, error } = await sb.rpc('org_enregistrer_fiche', { p: v.profil_id ? { profil_id: v.profil_id } : { prenom: v.prenom || 'Sans nom' } });
        if (error) throw error; id = data as string; maj('fiche_id', id);
      }
      const blob = await reduirePhoto(fichier);
      const chemin = `${id}/${Date.now()}.jpg`;
      const { error } = await sb.storage.from('organigramme').upload(chemin, blob, { contentType: 'image/jpeg' });
      if (error) throw error;
      maj('photo', chemin); toast('Photo prête : enregistrez la fiche pour la publier.');
    } catch (x) { toast(erreurOrg(x), { type: 'err' }); }
  };
  const chercher = async () => {
    const { data, error } = await sb.rpc('chercher_personne', { p_q: q, p_limite: 8 });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    setTrouves(((data as R[]) ?? []).filter((x) => x.profil_id));
  };
  const relier = async (profil: string) => {
    // Intégration 2 : les places de la fiche (bureau, pôle) passent dans la base à la liaison (administrateur seulement)
    const places = [v.poste_bureau && POSTES.find(([k]) => k === v.poste_bureau)?.[1],
      v.pole_id && `${FONCTIONS.find(([k]) => k === (v.pole_fonction ?? 'charge_mission'))?.[1] ?? ''} · ${bo.poles.find((x) => x.id === v.pole_id)?.nom ?? v.pole_id}`].filter(Boolean) as string[];
    if (places.length && !(await confirmer({ question: 'Relier la fiche à ce compte ?', detail: `Ses places lui seront données dans « Équipe et rôles » : ${places.join(' ; ')}. Ensuite, l’organigramme suit la base.`, oui: 'Relier et donner ses places' }))) return;
    const { data, error } = await sb.rpc('org_relier_compte', { p_fiche: v.fiche_id, p_profil: profil });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    toast((data as R)?.conseil || 'Fiche reliée au compte.'); fini();
  };
  const supprimer = async () => {
    if (!(await confirmer({ question: sansCompte ? 'Supprimer cette fiche ?' : 'Effacer cette présentation ?', detail: sansCompte ? 'Elle disparaît de l’organigramme.' : 'La personne reste à sa place, sans texte ni photo.', oui: sansCompte ? 'Supprimer' : 'Effacer', danger: true }))) return;
    const { error } = await sb.rpc('org_supprimer_fiche', { p_fiche: v.fiche_id });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    toast('C’est fait.'); fini();
  };
  return (
    <section className="org-bloc org-form" aria-labelledby="ef-t">
      <button type="button" className="org-retour" onClick={fermer}><Ico n="retour" />Fiches</button>
      <h2 id="ef-t">{f.nouvelle ? 'Nouvelle fiche sans compte' : `${v.nom_affiche || `${v.prenom ?? ''} ${v.nom ?? ''}`.trim()}`}</h2>
      {!sansCompte && <p className="org-note">Cette personne a un compte : sa place (bureau, pôle, bénévole) suit « Équipe et rôles ». Ici, seulement sa présentation.</p>}
      {/* Conseil produit / vague 7 (30/12) : aussi pour une personne qui a un compte (sa fiche ne dit pas toujours « une femme ») :
          « Vice-présidente », « Trésorière », « Intervenante »… */}
      <label className="org-interr"><span><b>Accorder au féminin</b><small>« Vice-présidente », « Trésorière », « Adjointe »…{!sansCompte ? ' Cochée, elle l’emporte sur ce que dit sa fiche.' : ''}</small></span><input type="checkbox" checked={!!v.feminin} onChange={(e) => maj('feminin', e.target.checked)} /></label>
      {sansCompte && (
        <>
          <div className="org-grille">
            <div className="org-champ"><label htmlFor="ef-prenom">Prénom</label><input id="ef-prenom" type="text" value={v.prenom ?? ''} onChange={(e) => maj('prenom', e.target.value)} /></div>
            <div className="org-champ"><label htmlFor="ef-nom">Nom</label><input id="ef-nom" type="text" value={v.nom ?? ''} onChange={(e) => maj('nom', e.target.value)} /></div>
          </div>
          <label className="org-interr"><span><b>Mineur</b><small>Prénom et initiale seulement, jamais de photo.</small></span><input type="checkbox" checked={!!v.mineur} onChange={(e) => maj('mineur', e.target.checked)} /></label>
          <div className="org-grille">
            <div className="org-champ"><label htmlFor="ef-poste">Poste au bureau</label>
              <select id="ef-poste" value={v.poste_bureau ?? ''} onChange={(e) => maj('poste_bureau', e.target.value)}>{POSTES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div className="org-champ"><label htmlFor="ef-groupe">Bénévole ou intervenant</label>
              <select id="ef-groupe" value={v.groupe ?? ''} onChange={(e) => maj('groupe', e.target.value)}><option value="">Non</option><option value="benevole">Bénévole</option><option value="intervenant">Intervenant</option></select></div>
            <div className="org-champ"><label htmlFor="ef-pole">Pôle</label>
              <select id="ef-pole" value={v.pole_id ?? ''} onChange={(e) => maj('pole_id', e.target.value)}><option value="">Aucun</option>{bo.poles.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}</select></div>
            {v.pole_id && <div className="org-champ"><label htmlFor="ef-fct">Fonction dans le pôle</label>
              <select id="ef-fct" value={v.pole_fonction ?? 'charge_mission'} onChange={(e) => maj('pole_fonction', e.target.value)}>{FONCTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>}
          </div>
        </>)}
      <div className="org-photo-edit">
        <span className="org-av l">{lire(v.photo) ? <img src={lire(v.photo)!} alt="" /> : `${(v.prenom ?? '')[0] ?? ''}${(v.nom ?? '')[0] ?? ''}`.toUpperCase()}</span>
        <div style={{ display: 'grid', gap: 6 }}>
          <input ref={entree} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => photo(e.target.files?.[0])} />
          <button type="button" className="o-btn contour petit" disabled={!!v.mineur} onClick={() => entree.current?.click()}><Ico n="photo" />{v.photo ? 'Changer la photo' : 'Ajouter une photo'}</button>
          {v.photo && <button type="button" className="o-lien" onClick={() => maj('photo', null)}>Retirer la photo</button>}
          <small className="muted">Une vraie photo de la personne, avec son accord. Jamais une image créée ou générée.</small>
        </div>
      </div>
      <div className="org-champ"><label htmlFor="ef-na">Nom affiché (facultatif)</label><small>Par exemple un surnom entre guillemets (« Aïssatou « Aïssa » Diatta ») ou un titre (« Maître … »).</small><input id="ef-na" type="text" maxLength={120} value={v.nom_affiche ?? ''} onChange={(e) => maj('nom_affiche', e.target.value)} /></div>
      <div className="org-champ"><label htmlFor="ef-mi">Phrase de mission</label><input id="ef-mi" type="text" maxLength={200} value={v.mission ?? ''} onChange={(e) => maj('mission', e.target.value)} /></div>
      <div className="org-champ"><label htmlFor="ef-tx">Ce qu’elle ou il fait</label><textarea id="ef-tx" maxLength={900} value={v.ce_que_je_fais ?? ''} onChange={(e) => maj('ce_que_je_fais', e.target.value)} /><span className="org-compteur">{(v.ce_que_je_fais ?? '').length}/900</span></div>
      <div className="org-champ"><label htmlFor="ef-q">Qualités et compétences</label><small>Séparées par des virgules, huit au plus.</small><input id="ef-q" type="text" value={v.qualitesTexte ?? ''} onChange={(e) => maj('qualitesTexte', e.target.value)} /></div>
      <div className="org-champ"><label htmlFor="ef-mot">Un mot sur soi</label><textarea id="ef-mot" maxLength={300} style={{ minHeight: 80 }} value={v.mot ?? ''} onChange={(e) => maj('mot', e.target.value)} /></div>
      {err && <p className="org-erreur" role="alert">{err}</p>}
      <div className="org-f-actions">
        <button type="button" className="o-btn" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
        <button type="button" className="o-btn contour" onClick={fermer}>Annuler</button>
        {v.fiche_id && <button type="button" className="o-lien" onClick={supprimer}>{sansCompte ? 'Supprimer la fiche' : 'Effacer la présentation'}</button>}
      </div>
      {sansCompte && v.fiche_id && (
        <div className="org-bloc" style={{ background: 'var(--kapok)' }}>
          <h3>Relier à son compte</h3>
          <p className="muted">Quand la personne a créé son compte, cherchez-la et reliez la fiche : sa présentation la suit, et ses places (bureau, pôle) lui sont données. Réservé à un administrateur quand la fiche porte des places.</p>
          <div className="org-ajout"><label className="org-recherche" style={{ flex: 1 }}><Ico n="loupe" /><span className="org-sr">Chercher un compte</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') chercher(); }} placeholder="Nom, prénom, numéro DK…" /></label>
            <button type="button" className="o-btn doux petit" onClick={chercher}>Chercher</button></div>
          <ul className="org-rangees">{trouves.map((x) => (
            <li key={x.profil_id} className="org-rangee" style={{ gridTemplateColumns: '1fr auto' }}>
              <span className="org-r-txt"><b>{x.prenom} {x.nom}</b><small>{[x.numero_membre, x.ville].filter(Boolean).join(' · ')}</small></span>
              <button type="button" className="o-btn petit" onClick={() => relier(x.profil_id)}>Relier</button></li>))}</ul>
        </div>)}
    </section>
  );
}

/* ================================================================ Ordre d'affichage */
function Ordre({ o, fini }: { o: Org; fini: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const listes = useMemo(() => [
    ...o.poles.filter((x) => x.equipe.length > 1).map((x) => ({ id: `pole:${x.id}`, titre: `Équipe du pôle ${x.nom}`, gens: x.equipe })),
    ...o.benevoles.filter((g) => g.personnes.length > 1).map((g) => ({ id: `ben:${g.groupe}`, titre: g.libelle, gens: g.personnes })),
  ], [o]);
  const [choix, setChoix] = useState(listes[0]?.id ?? '');
  const actuelle = listes.find((l) => l.id === choix);
  const [ordre, setOrdre] = useState<Personne[]>(actuelle?.gens ?? []);
  useEffect(() => { setOrdre(actuelle?.gens ?? []); }, [actuelle]);
  if (!listes.length) return <div className="org-vide"><p>Aucune liste de plus d’une personne à ordonner pour l’instant.</p></div>;
  const bouger = (i: number, d: number) => { const l = [...ordre]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); setOrdre(l); };
  const enregistrer = async () => {
    const { error } = await sb.rpc('org_ordonner', { p_cles: ordre.map((p) => p.cle) });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    toast('Ordre enregistré.'); fini();
  };
  return (
    <section className="org-bloc" aria-labelledby="ordre-t">
      <h2 id="ordre-t">Ordre d’affichage</h2>
      <div className="org-champ"><label htmlFor="ordre-l">Liste</label>
        <select id="ordre-l" value={choix} onChange={(e) => setChoix(e.target.value)}>{listes.map((l) => <option key={l.id} value={l.id}>{l.titre}</option>)}</select></div>
      <ol className="org-rangees" style={{ listStyle: 'none' }}>
        {ordre.map((p, i) => (
          <li key={p.cle} className="org-ordre-l">
            <Avatar p={p} taille="s" /><span className="org-r-txt"><b>{p.nom}</b><small>{p.fonction}</small></span>
            <button type="button" disabled={i === 0} onClick={() => bouger(i, -1)} aria-label={`Monter ${p.nom}`}><Ico n="haut" /></button>
            <button type="button" disabled={i === ordre.length - 1} onClick={() => bouger(i, 1)} aria-label={`Descendre ${p.nom}`}><Ico n="bas" /></button>
          </li>))}
      </ol>
      <button type="button" className="o-btn" style={{ justifySelf: 'start' }} onClick={enregistrer}>Enregistrer l’ordre</button>
    </section>
  );
}

/* ================================================================ Instances */
function Instances({ bo, o, fini }: { bo: Bo; o: Org; fini: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [code, setCode] = useState(bo.instances[0]?.code ?? '');
  const [q, setQ] = useState(''); const [trouves, setTrouves] = useState<R[]>([]); const [role, setRole] = useState('');
  const inst = o.instances.find((i) => i.code === code);
  const chercher = async () => {
    const { data, error } = await sb.rpc('chercher_personne', { p_q: q, p_limite: 8 });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    setTrouves(((data as R[]) ?? []).filter((x) => x.profil_id));
  };
  const changer = async (cle: string, oui: boolean) => {
    const { error } = await sb.rpc('org_membre_instance', { p_instance: code, p_cle: cle, p_oui: oui, p_role: role.trim() || null });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    toast(oui ? 'Membre ajouté.' : 'Membre retiré.'); setTrouves([]); setQ(''); fini();
  };
  return (
    <section className="org-bloc" aria-labelledby="inst-t">
      <h2 id="inst-t">Les instances</h2>
      <div className="org-champ"><label htmlFor="inst-c">Instance</label>
        <select id="inst-c" value={code} onChange={(e) => setCode(e.target.value)}>{bo.instances.map((i) => <option key={i.code} value={i.code}>{i.nom}</option>)}</select></div>
      {inst && <p className="muted">{inst.composition}</p>}
      <ul className="org-rangees">
        {(inst?.membres ?? []).map((p) => (
          <li key={p.cle} className="org-rangee">
            <span className="org-r-ouvrir-zone" style={{ gridColumn: '1 / 3' }}><Avatar p={p} taille="s" /><span className="org-r-txt"><b>{p.nom}</b><small>{p.fonction}</small></span></span>
            {/membre de droit/.test(p.fonction) ? <span className="org-etiq vert">Statuts</span> : <button type="button" className="o-btn contour petit" onClick={() => changer(p.cle, false)}>Retirer</button>}
          </li>))}
      </ul>
      <div className="org-champ"><label htmlFor="inst-role">Rôle (facultatif)</label><input id="inst-role" type="text" maxLength={60} value={role} onChange={(e) => setRole(e.target.value)} placeholder="Doyen, membre, rapporteur…" /></div>
      <div className="org-ajout"><label className="org-recherche" style={{ flex: 1 }}><Ico n="loupe" /><span className="org-sr">Chercher un membre</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') chercher(); }} placeholder="Ajouter un membre" /></label>
        <button type="button" className="o-btn doux petit" onClick={chercher}>Chercher</button></div>
      <ul className="org-rangees">{trouves.map((x) => (
        <li key={x.profil_id} className="org-rangee" style={{ gridTemplateColumns: '1fr auto' }}>
          <span className="org-r-txt"><b>{x.prenom} {x.nom}</b><small>{[x.numero_membre, x.ville].filter(Boolean).join(' · ')}</small></span>
          <button type="button" className="o-btn petit" onClick={() => changer(x.profil_id, true)}>Ajouter</button></li>))}</ul>
    </section>
  );
}

/* ================================================================ Mettre en avant (contrat L6) */
function MettreEnAvant({ o }: { o: Org }) {
  const sb = useMemo(() => createClient(), []);
  const [jusqu, setJusqu] = useState(dans(14));
  const cibles = useMemo(() => {
    const l: { p: Personne; pole?: string; libelle: string }[] = [];
    o.poles.forEach((x) => [...x.responsables, ...x.adjoints, ...x.equipe].forEach((p) => { if (p.profil_id && !p.mineur) l.push({ p, pole: x.id, libelle: `${p.fonction}, ${x.nom}` }); }));
    o.benevoles.forEach((g) => g.personnes.forEach((p) => { if (p.profil_id && !p.mineur && !l.some((y) => y.p.cle === p.cle && !y.pole)) l.push({ p, libelle: p.fonction }); }));
    return l;
  }, [o]);
  const pousser = async (c: { p: Personne; pole?: string }) => {
    const { error } = await sb.rpc('org_mettre_en_avant', { p_profil: c.p.profil_id, p_jusqu_au: jusqu, p_pole: c.pole ?? null });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    toast(`« Bienvenue à ${c.p.nom} » est sur l’accueil des membres jusqu’au ${new Date(jusqu).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.`);
  };
  return (
    <section className="org-section" aria-labelledby="avant-t">
      <header><h2 id="avant-t">Mettre en avant sur l’accueil</h2>
        <p>Une carte « Bienvenue à … dans l’équipe » sur l’accueil des membres (jamais le site public). Seulement si la personne l’accepte ; jamais un mineur.</p></header>
      <div className="org-champ" style={{ maxWidth: 280 }}><label htmlFor="avant-j">Jusqu’au</label><input id="avant-j" type="date" value={jusqu} min={dans(0)} max={dans(90)} onChange={(e) => setJusqu(e.target.value)} /></div>
      <ul className="org-lignes-bo">
        {cibles.map((c) => (
          <li key={`${c.p.cle}:${c.pole ?? ''}`} className="org-ligne-bo">
            <Avatar p={c.p} taille="s" />
            <span className="org-r-txt"><b>{c.p.nom}</b><small>{c.libelle}</small></span>
            <button type="button" className="o-btn contour petit" onClick={() => pousser(c)}><Ico n="etoile" />Mettre en avant</button>
          </li>))}
      </ul>
    </section>
  );
}
