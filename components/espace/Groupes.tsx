'use client';
/**
 * Messagerie, vague 6 (messagerie_v6.sql) : groupes créés par les membres, infos du groupe, transfert d'un message.
 * - Nouveau groupe : un nom, des personnes choisies dans le répertoire (recherche par nom, famille ou ville, filtre Village)
 *   ou dans « Ma famille » (ses enfants mineurs y sont : le répertoire ne montre que les majeurs). 256 personnes au plus.
 *   La base décide (groupe_creer) : carte de membre, blocages, mineurs jamais avec un adulte hors de leur famille directe.
 * - Infos du groupe : photo, nom, responsables, membres ; ajouter (responsable), retirer, nommer responsable ; sourdine ; quitter.
 * - Transférer : vers une autre conversation (texte, photo, vidéo, document, vocal) ; jamais un message retiré ou signalé.
 * Le gouvernement ne lit pas les groupes : c'est dit en bas des infos.
 * Reprise du 30/12 : comme WhatsApp, un nouveau venu lit à partir de son arrivée ; chaque entrée, départ, responsable et
 * changement de nom est écrit dans le fil (ligne grise) et dans « Ce qui s'est passé » des infos (groupe_journal, sans contenu).
 * Groupe de la maison : un simple membre n'invite que sa famille ; une autre personne, seulement par un responsable.
 * Re-vérification du 30/12 : le journal ne garde aucun nom (la base les donne à l'affichage, « Ancien membre » après un
 * effacement ; groupe_journal_lignes) ; « X vous a ajoutée » ; groupe de la maison : retirent un membre la personne qui a créé
 * le groupe et celle qui l'a ajouté (la base décide : « retirable » dans groupe_infos) ; Échap ferme l'écran du dessus.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { messageErreur } from '@/components/famille/commun';
import ChoixVillage from '@/components/ChoixVillage';
import { initialesDe, Picto, type R, teinteDe } from './base';
import { bucketDe, lienSigne, uuid } from './messagerie';
import { preparer } from './Pieces';

export type Personne = { id: string; nom: string; detail?: string | null; mineur?: boolean };
const ini = (nom: string) => { const m = nom.trim().split(/\s+/); return initialesDe(m[0], m.length > 1 ? m[m.length - 1] : ''); };
const MAX = 256;

/** Une ligne du journal d'un groupe (groupe_journal_lignes : noms donnés par la base à l'affichage, jamais gardés dans le
 * journal) : « Awa a ajouté Moussa », « Awa vous a ajoutée », « Un membre a quitté le groupe »… */
export type LigneJournal = { id?: number; le: string; action: string; acteur: string | null; acteur_nom: string | null; cible: string | null; cible_nom: string | null;
  cible_feminin?: boolean | null };
export function phraseJournal(j: LigneJournal, moi: string): string {
  const parMoi = !!j.acteur && j.acteur === moi;
  const pourMoi = !!j.cible && j.cible === moi;
  const qui = parMoi ? 'Vous' : j.acteur_nom || 'La maison';
  const cible = j.cible_nom || 'un ancien membre';
  const Cible = j.cible_nom || 'Un ancien membre';
  const e = j.cible_feminin ? 'e' : '';   // accord seulement si le sexe est connu ; sinon « vous a ajouté »
  // « X vous a ajouté(e) » (et non « X a ajouté vous »), « Vous avez ajouté Y », « X a ajouté Y »
  const geste = (pp: string, suite = '') => (pourMoi ? `${qui} vous a ${pp}${e}${suite}` : `${qui} ${parMoi ? 'avez' : 'a'} ${pp} ${cible}${suite}`);
  switch (j.action) {
    case 'cree': return `${qui} ${parMoi ? 'avez' : 'a'} créé le groupe`;
    case 'ajout': return geste('ajouté');
    case 'retrait': return geste('retiré');
    case 'depart': return pourMoi ? 'Vous avez quitté le groupe' : `${Cible} a quitté le groupe`;
    case 'sortie': return 'Un membre a quitté le groupe';
    case 'responsable':
      if (!j.acteur) return pourMoi ? 'Vous devenez responsable du groupe' : `${Cible} devient responsable du groupe`;
      return geste('nommé', ' responsable');
    case 'plus_responsable': return pourMoi ? 'Vous n’êtes plus responsable' : `${Cible} n’est plus responsable`;
    case 'renomme': return `${qui} ${parMoi ? 'avez' : 'a'} renommé le groupe « ${j.cible_nom ?? ''} »`;
    case 'ferme': return 'Le groupe est fermé';
    default: return 'Le groupe a changé';
  }
}

/** Photo d'un groupe (lien signé court) ou le pictogramme groupe */
export function AvGroupe({ photo, taille = 'l' }: { photo?: string | null; taille?: 's' | 'l' | 'xl' }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let v = true; setUrl(null); if (photo) lienSigne('pieces_messages', photo).then((u) => { if (v) setUrl(u); }); return () => { v = false; }; }, [photo]);
  if (url) return <span className={`av ${taille === 'xl' ? 'l grp-av-xl' : taille} grp-av-photo`} aria-hidden="true"><img src={url} alt="" /></span>;
  return <span className={`av ${taille === 'xl' ? 'l grp-av-xl' : taille} salon`} data-t="3" aria-hidden="true"><Picto n="groupe" /></span>;
}

/** Écrans ouverts, du plus ancien au plus récent : Échap ne ferme que celui du dessus */
const pileEcrans: symbol[] = [];

/** Plein écran (sous la coquille) avec un en-tête « ‹ » : même gabarit que le fil */
function Ecran({ titre, fermer, children, pied }: { titre: string; fermer: () => void; children: React.ReactNode; pied?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const fermerRef = useRef(fermer);
  fermerRef.current = fermer;
  // le titre reçoit le focus à l'ouverture et quand l'écran change (Infos → Ajouter au groupe), pas à chaque rendu
  useEffect(() => { ref.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }); }, [titre]);
  // Échap : un seul écouteur par écran, stable ; il ferme l'écran du dessus (« Ajouter au groupe » revient aux infos),
  // sauf si une confirmation est ouverte (elle se ferme d'abord)
  useEffect(() => {
    const moi = Symbol('ecran');
    pileEcrans.push(moi);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || pileEcrans[pileEcrans.length - 1] !== moi) return;
      if (document.querySelector('.dk-confirmer')) return;
      e.preventDefault();
      fermerRef.current();
    };
    addEventListener('keydown', esc);
    return () => { removeEventListener('keydown', esc); const i = pileEcrans.indexOf(moi); if (i >= 0) pileEcrans.splice(i, 1); };
  }, []);
  return createPortal(
    <div className="grp-ecran" role="dialog" aria-modal="true" aria-labelledby="grp-t" ref={ref}>
      <header className="grp-tete">
        <button type="button" className="msg-retour" onClick={fermer} aria-label="Revenir"><Picto n="retour" /></button>
        <h1 id="grp-t" tabIndex={-1}>{titre}</h1>
      </header>
      <div className="grp-corps">{children}</div>
      {pied && <div className="grp-pied">{pied}</div>}
    </div>, document.body);
}

/* ---------------------------------------------------------------- Choisir des personnes (répertoire + ma famille) */
function ChoixPersonnes({ choisis, setChoisis, exclus }: { choisis: Personne[]; setChoisis: (l: Personne[]) => void; exclus?: Set<string> }) {
  const sb = useMemo(() => createClient(), []);
  const [q, setQ] = useState('');
  const [village, setVillage] = useState<{ nom: string; id: number | null }>({ nom: '', id: null });
  const [voirVillage, setVoirVillage] = useState(false);
  const [res, setRes] = useState<Personne[] | null>(null);
  const [famille, setFamille] = useState<Personne[]>([]);
  const tour = useRef(0);
  useEffect(() => {
    sb.rpc('groupe_ma_famille').then(({ data }) => setFamille(((data as R[]) ?? []).map((x) => ({ id: x.id, nom: x.nom, mineur: x.mineur, detail: x.mineur ? 'Ma famille · mineur' : 'Ma famille' }))));
  }, [sb]);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2 && !village.id) { setRes(null); return; }
    const n = ++tour.current;
    const h = setTimeout(async () => {
      const { data, error } = await sb.rpc('repertoire', { p_recherche: t.length >= 2 ? t : null, p_ville: null, p_departement: null, p_village_id: village.id,
        p_competence: null, p_langue: null, p_limite: 40, p_decalage: 0 });
      if (n !== tour.current) return;
      if (error) { setRes([]); return; }
      setRes(((data as R[]) ?? []).map((m) => ({ id: m.id, nom: [m.prenom, m.nom].filter(Boolean).join(' '),
        detail: [m.village || m.village2, m.ville].filter(Boolean).join(' · ') || null })));
    }, 300);
    return () => clearTimeout(h);
  }, [sb, q, village.id]);
  const pris = new Set(choisis.map((c) => c.id));
  const basculer = (x: Personne) => {
    if (pris.has(x.id)) setChoisis(choisis.filter((c) => c.id !== x.id));
    else if (choisis.length + (exclus?.size ?? 0) >= MAX) toast(`Un groupe compte ${MAX} personnes au plus.`, { type: 'err' });
    else setChoisis([...choisis, x]);
  };
  const ligne = (x: Personne) => {
    const deja = exclus?.has(x.id);
    return (
      <li key={x.id}>
        <label className={`grp-personne${deja ? ' deja' : ''}`}>
          <input type="checkbox" checked={deja || pris.has(x.id)} disabled={deja} onChange={() => basculer(x)} />
          <span className="av s" data-t={teinteDe(x.id)} aria-hidden="true">{ini(x.nom)}</span>
          <span className="grp-p-txt"><b>{x.nom}</b>{(deja || x.detail) && <small>{deja ? 'Déjà dans le groupe' : x.detail}</small>}</span>
        </label>
      </li>);
  };
  const famVisible = famille.filter((f) => !q.trim() || f.nom.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="grp-choix">
      {choisis.length > 0 && (
        <ul className="grp-puces" aria-label={`${choisis.length} personne${choisis.length > 1 ? 's' : ''} choisie${choisis.length > 1 ? 's' : ''}`}>
          {choisis.map((c) => <li key={c.id}><button type="button" className="filtre" aria-pressed="true" onClick={() => basculer(c)} aria-label={`Retirer ${c.nom}`}>{c.nom}<Picto n="croix" /></button></li>)}
        </ul>)}
      <label className="recherche msg-recherche"><Picto n="loupe" /><span className="sr">Chercher un nom, une famille ou une ville</span>
        <input className="input" type="search" placeholder="Nom, famille ou ville" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="filtres" role="group" aria-label="Filtres">
        {village.id
          ? <button type="button" className="filtre" aria-pressed="true" onClick={() => setVillage({ nom: '', id: null })} aria-label={`Retirer le filtre Village : ${village.nom}`}>{village.nom}<Picto n="croix" /></button>
          : <button type="button" className="filtre" aria-expanded={voirVillage} onClick={() => setVoirVillage(!voirVillage)}>Village<Picto n="bas" /></button>}
      </div>
      {voirVillage && !village.id && (
        <div className="panneau"><ChoixVillage valeur={village.nom} label="Village" aide="Les membres liés à ce village (village du père ou complémentaire)."
          onChange={(nom, id) => { setVillage({ nom, id }); if (id) setVoirVillage(false); }} /></div>)}
      {famVisible.length > 0 && !village.id && (<><p className="es-lab grp-sous">Ma famille</p><ul className="grp-liste">{famVisible.map(ligne)}</ul></>)}
      {res === null ? <p className="muted grp-aide">Tapez un nom, une famille ou une ville, ou choisissez un village. Seuls les membres majeurs du répertoire apparaissent ; vos enfants sont dans « Ma famille ».</p>
        : res.length ? (<><p className="es-lab grp-sous">Répertoire</p><ul className="grp-liste">{res.map(ligne)}</ul></>)
        : <p className="muted grp-aide">Personne ne correspond.</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Nouveau groupe */
export function NouveauGroupe({ fermer, cree }: { fermer: () => void; cree: (canal: string) => void }) {
  const sb = useMemo(() => createClient(), []);
  const [nom, setNom] = useState('');
  const [choisis, setChoisis] = useState<Personne[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const creer = async () => {
    if (nom.trim().length < 2) { setErr('Donnez un nom au groupe (par exemple « Covoiturage du forum »).'); return; }
    if (!choisis.length) { setErr('Choisissez au moins une personne.'); return; }
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('groupe_creer', { p_nom: nom.trim(), p_membres: choisis.map((c) => c.id) });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    const r = data as { canal: string; ajoutes: number; refus: { nom: string; raison: string }[] };
    if (r.refus?.length) toast(`Groupe créé avec ${r.ajoutes} personne${r.ajoutes > 1 ? 's' : ''}. Pas ajouté${r.refus.length > 1 ? 's' : ''} : ${r.refus.map((x) => `${x.nom} (${x.raison})`).join(', ')}.`, { duree: 9000 });
    else toast('Groupe créé.');
    cree(r.canal);
  };
  return (
    <Ecran titre="Nouveau groupe" fermer={fermer}
      pied={<>{err && <p className="erreur" role="alert">{err}</p>}
        <button type="button" className="btn" disabled={envoi} onClick={creer}>{envoi ? 'Création…' : `Créer le groupe${choisis.length ? ` (${choisis.length + 1} personnes)` : ''}`}</button></>}>
      <label className="msg-champ">Nom du groupe
        <input className="input" maxLength={60} value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Cousins d’Argenteuil, Covoiturage du forum…" /></label>
      <p className="grp-aide">Vous en êtes le responsable : vous ajoutez et retirez les membres. Seuls les membres du groupe lisent ses messages ; le gouvernement de la maison ne les lit pas. Une personne ajoutée plus tard lit les messages à partir de son arrivée.</p>
      <ChoixPersonnes choisis={choisis} setChoisis={setChoisis} />
    </Ecran>
  );
}

/* ---------------------------------------------------------------- Infos du groupe */
type Infos = { id: string; nom: string; description: string | null; photo: string | null; de_membres: boolean; cree_le: string; cree_par: string | null;
  moi_admin: boolean; peut_ajouter: boolean; sourdine_jusquau: string | null;
  membres: { id: string; nom: string; admin: boolean; moi: boolean; retirable?: boolean }[];
  arrive_le?: string | null; journal?: LigneJournal[]; moi_createur?: boolean; moi_feminin?: boolean | null };

export function InfosGroupe({ canal, moi, fermer, quitte, change }: { canal: string; moi: string; fermer: () => void; quitte: () => void; change: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [i, setI] = useState<Infos | null>(null);
  const [ajout, setAjout] = useState(false);
  const [choisis, setChoisis] = useState<Personne[]>([]);
  const [nom, setNom] = useState<string | null>(null);
  const [geste, setGeste] = useState<Infos['membres'][number] | null>(null);
  const [toutJournal, setToutJournal] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);
  const lire = useCallback(async () => {
    const { data, error } = await sb.rpc('groupe_infos', { p_canal: canal });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    setI(data as Infos);
  }, [sb, canal]);
  useEffect(() => { lire(); }, [lire]);
  const apres = () => { lire(); change(); };

  const ajouter = async () => {
    if (!choisis.length) return;
    const { data, error } = await sb.rpc('groupe_ajouter', { p_canal: canal, p_membres: choisis.map((c) => c.id) });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    const r = data as { ajoutes: number; refus: { nom: string; raison: string }[] };
    toast(`${r.ajoutes} personne${r.ajoutes > 1 ? 's' : ''} ajoutée${r.ajoutes > 1 ? 's' : ''}.${r.refus?.length ? ` Pas ajouté : ${r.refus.map((x) => `${x.nom} (${x.raison})`).join(', ')}.` : ''}`, { duree: 8000 });
    setAjout(false); setChoisis([]); apres();
  };
  const retirer = async (m: Infos['membres'][number]) => {
    setGeste(null);
    if (!(await confirmer({ question: `Retirer ${m.nom} du groupe ?`, detail: 'Cette personne ne lira plus les messages du groupe. Son retrait est écrit dans le groupe.', oui: 'Retirer', danger: true }))) return;
    const { error } = await sb.rpc('groupe_retirer', { p_canal: canal, p_profil: m.id });
    if (error) toast(messageErreur(error), { type: 'err' }); else { toast(`${m.nom} ne fait plus partie du groupe.`); apres(); }
  };
  const responsable = async (m: Infos['membres'][number], oui: boolean) => {
    setGeste(null);
    const { error } = await sb.rpc('groupe_responsable', { p_canal: canal, p_profil: m.id, p_oui: oui });
    if (error) toast(messageErreur(error), { type: 'err' }); else { toast(oui ? `${m.nom} est responsable du groupe.` : `${m.nom} n’est plus responsable.`); apres(); }
  };
  const quitter = async () => {
    if (!(await confirmer({ question: 'Quitter le groupe ?', detail: 'Vous ne lirez plus ses messages. Un membre pourra vous y inviter de nouveau.', oui: 'Quitter', danger: true }))) return;
    const { error } = await sb.rpc('groupe_quitter', { p_canal: canal });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('Vous avez quitté le groupe.'); quitte();
  };
  const sourdine = async (duree: '8h' | 'semaine' | 'toujours' | 'non') => {
    const { error } = await sb.rpc('regler_sourdine', { p_canal: canal, p_duree: duree });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(duree === 'non' ? 'Le groupe vous prévient de nouveau.' : 'Groupe en sourdine : vous ne serez prévenu que si l’on vous cite (@).'); apres();
  };
  const renommer = async () => {
    if (nom === null) return;
    const { error } = await sb.rpc('groupe_modifier', { p_canal: canal, p_nom: nom.trim() });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    setNom(null); apres();
  };
  const photo = async (f: File) => {
    const b = await preparer(f, 'media');
    if (typeof b === 'string' || b.genre !== 'photo') { toast(typeof b === 'string' ? b : 'Choisissez une photo.', { type: 'err' }); return; }
    const chemin = `${canal}/${moi}/${uuid()}.jpg`;
    const { error: e1 } = await sb.storage.from('pieces_messages').upload(chemin, b.fichier, { contentType: 'image/jpeg', upsert: false });
    if (e1) { toast('La photo n’est pas partie : réessayez.', { type: 'err' }); return; }
    const ancienne = i?.photo;
    const { error } = await sb.rpc('groupe_modifier', { p_canal: canal, p_photo: chemin });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    if (ancienne) sb.storage.from('pieces_messages').remove([ancienne]).then(() => {}, () => {});
    toast('Photo du groupe changée.'); apres();
  };

  if (!i) return <Ecran titre="Infos du groupe" fermer={fermer}><p className="muted">Chargement…</p></Ecran>;
  if (ajout) return (
    <Ecran titre="Ajouter au groupe" fermer={() => { setAjout(false); setChoisis([]); }}
      pied={<button type="button" className="btn" disabled={!choisis.length} onClick={ajouter}>Ajouter{choisis.length ? ` ${choisis.length} personne${choisis.length > 1 ? 's' : ''}` : ''}</button>}>
      <p className="grp-aide">{!i.de_membres && !i.moi_admin
        ? 'Vous pouvez inviter quelqu’un de votre famille. Pour une autre personne, il faut un responsable du groupe.'
        : 'La personne lira les messages postés à partir de son arrivée. Son arrivée est écrite dans le groupe.'}</p>
      <ChoixPersonnes choisis={choisis} setChoisis={setChoisis} exclus={new Set(i.membres.map((m) => m.id))} />
    </Ecran>);
  const enSourdine = i.sourdine_jusquau && new Date(i.sourdine_jusquau) > new Date();
  return (
    <Ecran titre="Infos du groupe" fermer={() => (geste ? setGeste(null) : fermer())}>
      <div className="grp-entete">
        {i.moi_admin && i.de_membres
          ? <button type="button" className="grp-photo-btn" onClick={() => fichier.current?.click()} aria-label="Changer la photo du groupe"><AvGroupe photo={i.photo} taille="xl" /><span className="grp-photo-crayon"><Picto n="crayon" /></span></button>
          : <AvGroupe photo={i.photo} taille="xl" />}
        <input ref={fichier} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) photo(f); }} />
        {nom !== null ? (
          <form className="grp-renommer" onSubmit={(e) => { e.preventDefault(); renommer(); }}>
            <label className="sr" htmlFor="grp-nom">Nom du groupe</label>
            <input id="grp-nom" className="input" maxLength={60} value={nom} onChange={(e) => setNom(e.target.value)} autoFocus />
            <button className="btn sm">Enregistrer</button><button type="button" className="btn o sm" onClick={() => setNom(null)}>Annuler</button>
          </form>
        ) : (
          <h2 className="grp-nom">{i.nom}{i.moi_admin && i.de_membres && <button type="button" className="btn-icone doux" onClick={() => setNom(i.nom)} aria-label="Renommer le groupe"><Picto n="crayon" /></button>}</h2>)}
        <p className="grp-meta">Groupe · {i.membres.length} membre{i.membres.length > 1 ? 's' : ''}{i.de_membres && i.cree_par ? ` · créé par ${i.cree_par}` : ' · groupe de la maison'}</p>
        {i.description && <p className="grp-desc">{i.description}</p>}
      </div>

      <section className="grp-bloc" aria-labelledby="grp-sourdine">
        <p className="es-lab" id="grp-sourdine">Notifications</p>
        {enSourdine
          ? <p className="grp-aide">En sourdine{new Date(i.sourdine_jusquau!).getFullYear() > 9000 ? '' : ` jusqu’au ${new Date(i.sourdine_jusquau!).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`}. Vous restez prévenu si l’on vous cite (@).</p>
          : <p className="grp-aide">Vous êtes prévenu de chaque message (regroupés : « 4 messages »).</p>}
        <div className="filtres" role="group" aria-label="Mettre en sourdine">
          {enSourdine ? <button type="button" className="filtre" onClick={() => sourdine('non')}>Réactiver</button> : <>
            <button type="button" className="filtre" onClick={() => sourdine('8h')}>Sourdine 8 h</button>
            <button type="button" className="filtre" onClick={() => sourdine('semaine')}>1 semaine</button>
            <button type="button" className="filtre" onClick={() => sourdine('toujours')}>Toujours</button></>}
        </div>
      </section>

      <section className="grp-bloc" aria-labelledby="grp-membres">
        <p className="es-lab" id="grp-membres">{i.membres.length} membre{i.membres.length > 1 ? 's' : ''}</p>
        {i.peut_ajouter && <button type="button" className="grp-ajouter" onClick={() => setAjout(true)}><span className="av s grp-plus" aria-hidden="true"><Picto n="plus" /></span><b>Ajouter des membres</b></button>}
        <ul className="grp-liste">
          {i.membres.map((m) => (
            <li key={m.id}>
              <button type="button" className="grp-personne" disabled={m.moi || !((i.de_membres && i.moi_admin) || m.retirable)} onClick={() => setGeste(m)}>
                <span className="av s" data-t={teinteDe(m.id)} aria-hidden="true">{ini(m.nom)}</span>
                <span className="grp-p-txt"><b>{m.moi ? 'Vous' : m.nom}</b></span>
                {m.admin && <span className="grp-resp">Responsable</span>}
              </button>
            </li>))}
        </ul>
        {!i.de_membres && <p className="grp-aide">Groupe de la maison : chaque membre peut y inviter quelqu’un de sa famille{i.moi_admin ? '' : ' (pour une autre personne, il faut un responsable)'}. {i.moi_createur
          ? 'Vous avez créé ce groupe : vous pouvez en retirer tout membre.'
          : 'Un membre est retiré par la personne qui a créé le groupe ou par celle qui l’a ajouté.'} Chacun peut quitter le groupe ; chaque retrait est écrit dans le groupe.</p>}
      </section>

      {(i.journal?.length ?? 0) > 0 && (
        <section className="grp-bloc" aria-labelledby="grp-journal">
          <p className="es-lab" id="grp-journal">Ce qui s’est passé</p>
          <ul className="grp-journal">
            {(toutJournal ? i.journal! : i.journal!.slice(0, 8)).map((j, k) => (
              <li key={`${j.le}-${k}`}><span>{phraseJournal(j, moi)}</span>
                <time dateTime={j.le}>{new Date(j.le).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time></li>))}
          </ul>
          {!toutJournal && i.journal!.length > 8 && <button type="button" className="lien" onClick={() => setToutJournal(true)}>Tout voir</button>}
          {i.arrive_le && <p className="grp-aide">Vous lisez ce groupe depuis votre arrivée, le {new Date(i.arrive_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
        </section>)}

      <div className="msg-feuille-actions"><button type="button" className="danger" onClick={quitter}>Quitter le groupe</button></div>
      <p className="grp-aide grp-confid"><Picto n="cadenas" /> Seuls les membres du groupe lisent ses messages, ses vocaux et ses photos. Le gouvernement de la maison ne les lit pas et ne peut pas s’y ajouter ; s’il y a un problème, signalez le message : le bureau ne reçoit que lui. Chaque arrivée et chaque départ est écrit dans le groupe.</p>

      {geste && createPortal(
        <>
          <div className="msg-voile" onClick={() => setGeste(null)} />
          <div className="msg-feuille" role="dialog" aria-modal="true" aria-label={geste.nom}>
            <p className="msg-feuille-t">{geste.nom}</p>
            <div className="msg-feuille-actions">
              {i.de_membres && i.moi_admin && (geste.admin
                ? <button type="button" className="o" onClick={() => responsable(geste, false)}>Ne plus être responsable</button>
                : <button type="button" className="o" onClick={() => responsable(geste, true)}>Nommer responsable</button>)}
              {geste.retirable && <button type="button" className="danger" onClick={() => retirer(geste)}>Retirer du groupe</button>}
              <button type="button" className="o" onClick={() => setGeste(null)}>Fermer</button>
            </div>
          </div>
        </>, document.body)}
    </Ecran>
  );
}

/* ---------------------------------------------------------------- Transférer un message */
type ConvCourte = { id: string; nom: string; section: string; peut_ecrire: boolean; bloque?: boolean; ne_recoit_plus?: boolean; lecture_seule: boolean; photo?: string | null; autre_id?: string | null };
export function FeuilleTransfert({ m, moi, convs, depuis, fermer, fait }: { m: R; moi: string; convs: ConvCourte[]; depuis: string; fermer: () => void; fait: (canal: string, nom: string) => void }) {
  const sb = useMemo(() => createClient(), []);
  const [q, setQ] = useState('');
  const [envoi, setEnvoi] = useState<string | null>(null);
  const possibles = convs.filter((c) => c.id !== depuis && c.peut_ecrire && !c.bloque && !c.ne_recoit_plus && !c.lecture_seule && (c.section === 'prive' || c.section === 'salon' || c.section === 'pole'))
    .filter((c) => !q.trim() || c.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
  const transferer = async (c: ConvCourte) => {
    setEnvoi(c.id);
    const id = uuid();
    let ligne: R = { id, canal_id: c.id, contenu: m.piece_genre ? (m.piece_legende || '') : m.contenu, transfere_de: m.id };
    if (m.piece_genre && m.piece_chemin) {
      // La pièce est recopiée dans la conversation choisie (ses membres n'ont pas accès à l'autre)
      const b = bucketDe(m.piece_genre);
      const url = await lienSigne(b, m.piece_chemin);
      const blob = url ? await fetch(url).then((r) => (r.ok ? r.blob() : null)).catch(() => null) : null;
      if (!blob) { setEnvoi(null); toast('Le fichier n’a pas pu être recopié : réessayez.', { type: 'err' }); return; }
      const ext = String(m.piece_chemin).split('.').pop();
      const vrai = `${c.id}/${moi}/${uuid()}.${ext}`;
      const { error: e1 } = await sb.storage.from(b).upload(vrai, blob, { contentType: m.piece_mime || blob.type, upsert: false });
      if (e1) { setEnvoi(null); toast('Le fichier n’a pas pu être recopié : réessayez.', { type: 'err' }); return; }
      ligne = { ...ligne, piece_genre: m.piece_genre, piece_chemin: vrai, piece_nom: m.piece_nom, piece_mime: m.piece_mime, piece_taille: blob.size,
        piece_duree_ms: m.piece_duree_ms, piece_largeur: m.piece_largeur, piece_hauteur: m.piece_hauteur };
    }
    const { error } = await sb.from('messages').insert(ligne);
    setEnvoi(null);
    if (error) { toast(messageErreur(error), { type: 'err', duree: 7000 }); return; }
    fait(c.id, c.nom);
  };
  return createPortal(
    <>
      <div className="msg-voile" onClick={fermer} />
      <div className="msg-feuille" role="dialog" aria-modal="true" aria-labelledby="tr-t">
        <p className="msg-feuille-t" id="tr-t">Transférer à…</p>
        <label className="recherche msg-recherche"><Picto n="loupe" /><span className="sr">Chercher une conversation</span>
          <input className="input" type="search" placeholder="Chercher une conversation" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <ul className="grp-liste tr-liste">
          {possibles.slice(0, 40).map((c) => (
            <li key={c.id}><button type="button" className="grp-personne" disabled={!!envoi} onClick={() => transferer(c)}>
              {c.section === 'prive' ? <span className="av s" data-t={teinteDe(c.autre_id ?? c.nom)} aria-hidden="true">{ini(c.nom)}</span> : <AvGroupe photo={c.photo} taille="s" />}
              <span className="grp-p-txt"><b>{c.nom}</b></span>{envoi === c.id && <small>Envoi…</small>}</button></li>))}
          {!possibles.length && <li className="muted">Aucune autre conversation où écrire.</li>}
        </ul>
        <p className="pj-note">Le message part à votre nom, marqué « Transféré ». Un message retiré ou signalé ne se transfère pas.</p>
        <div className="msg-feuille-actions"><button type="button" className="o" onClick={fermer}>Fermer</button></div>
      </div>
    </>, document.body);
}

/** Les réactions proposées (une par personne, comme WhatsApp) */
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
