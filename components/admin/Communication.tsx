'use client';
import { telCsv, telLisible } from '@/lib/telephone';
import { ChampAdresse } from '@/components/saisie/Suggestions';
import { COLS_EV } from '../activites/commun';
// Communication : annonces (publications avec bouton d'action) et événements (tarifs, capacité, inscriptions), inscrits + export.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { deposerPhoto, versIso, versLocal } from '@/components/activites/commun';
import { POLES, SITE, fmtDate, fmtHeure } from '@/lib/donnees';
import Activites from './Activites';
import ReglagesTarifs, { ReglagesAccompagnement } from './ReglagesTarifs';
import Contacts from './Contacts';
import { RUBRIQUES, nomRubrique } from '@/lib/rubriques';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, copier, correspond, eur, exporterCsv, messageErreur, RIEN_ENREGISTRE, useAdmin, type R } from './outils';

type Onglet = 'annonces' | 'evenements' | 'activites' | 'reglages' | 'contacts';

export default function Communication({ param }: { param?: string }) {
  const [onglet, setOnglet] = useState<Onglet>(param?.startsWith('evenement') ? 'evenements' : param?.startsWith('activites') ? 'activites' : param?.startsWith('reglages') ? 'reglages' : 'annonces');
  useEffect(() => { if (param?.startsWith('evenement')) setOnglet('evenements'); else if (param?.startsWith('annonce')) setOnglet('annonces'); else if (param?.startsWith('activites')) setOnglet('activites'); else if (param?.startsWith('contacts')) setOnglet('contacts'); else if (param?.startsWith('reglages')) setOnglet('reglages'); }, [param]);
  const { gouv } = useAdmin();
  const sousActivite = param?.startsWith('activites/') ? param.slice('activites/'.length) : undefined;
  if (onglet === 'activites' && sousActivite) return <div className="ad-page"><Activites vue="communication" prefixe="activites" sous={sousActivite} /></div>;
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Communication</p><h1>Annonces et événements</h1></div></header>
      {/* L4 (D30) : le secrétariat et la présidence ont les annonces seulement ; le reste demeure au gouvernement */}
      {gouv && <Puces<Onglet> label="Rubrique" valeur={onglet} changer={setOnglet} options={[['annonces', 'Annonces'], ['activites', 'Activités et événements'], ['contacts', 'Contacts'], ['evenements', 'Événements (ancien formulaire)'], ['reglages', 'Remise et âge senior']]} />}
      {!gouv || onglet === 'annonces' ? <Annonces nouvelle={param === 'annonce-nouvelle'} ouvrir={param?.startsWith('annonce/') ? param.slice('annonce/'.length) : undefined} /> : onglet === 'contacts' ? <Contacts /> : onglet === 'evenements' ? <Evenements nouveau={param === 'evenement-nouveau'} /> : onglet === 'reglages' ? <><ReglagesTarifs /><ReglagesAccompagnement /></> : <Activites vue="communication" prefixe="activites" />}
    </div>
  );
}

// ---------------- Annonces ----------------
const ACTIONS: [string, string][] = [['aucune', 'Aucun bouton'], ['inscription', 'S’inscrire à un événement'], ['lien', 'Ouvrir un lien'], ['paiement', 'Payer'], ['formulaire', 'Répondre à un formulaire'], ['presence', 'Confirmer sa présence']];
// « À la une » ne se règle plus ici (décision du président, 28/12) : seulement dans Organiser la une, avec une date de fin, 3 contenus au plus
const VIDE_ANNONCE: R = { rubrique: 'information', titre: '', resume: '', contenu: '', public: true, publie: true, image_url: '', pole_id: '', action: 'aucune', action_libelle: '', action_url: '', evenement_id: '' };
const versEdition = (p: R): R => ({ ...VIDE_ANNONCE, ...p, resume: p.resume ?? '', contenu: p.contenu ?? '', pole_id: p.pole_id ?? '', evenement_id: p.evenement_id ?? '', action_libelle: p.action_libelle ?? '', action_url: p.action_url ?? '', image_url: p.image_url ?? '' });

function Annonces({ nouvelle, ouvrir }: { nouvelle: boolean; ouvrir?: string }) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [edit, setEdit] = useState<R | null>(nouvelle ? { ...VIDE_ANNONCE } : null);
  const [supp, setSupp] = useState<R | null>(null);
  const [msg, setMsg] = useState('');
  const charger = useCallback(async () => { const { data } = await sb.from('publications').select('*').order('created_at', { ascending: false }); setL(data ?? []); }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { if (nouvelle) setEdit({ ...VIDE_ANNONCE }); }, [nouvelle]);
  // #communication/annonce/<id> (tâche de diffusion « Relire et publier », « Ajouter un visuel ») : l'annonce s'ouvre en modification
  useEffect(() => { const p = ouvrir && l?.find((x) => x.id === ouvrir); if (p) setEdit(versEdition(p)); }, [ouvrir, l]);
  const basculer = async (p: R) => {
    const { data, error } = await sb.from('publications').update({ publie: !p.publie, publie_le: !p.publie ? new Date().toISOString() : p.publie_le }).eq('id', p.id).select('id');
    setMsg(error ? messageErreur(error) : !data?.length ? RIEN_ENREGISTRE : !p.publie ? 'Annonce publiée.' : 'Annonce retirée.'); charger();
  };
  const whatsapp = (p: R) => `*${p.titre}*\n${p.resume ? `${p.resume}\n` : ''}${p.contenu ? `\n${p.contenu}\n` : ''}${p.slug ? `\nLire : ${SITE.url}/actualites/${p.slug}` : p.action_url ? `\n${p.action_libelle || 'En savoir plus'} : ${p.action_url.startsWith('/') ? SITE.url + p.action_url : p.action_url}` : `\n${SITE.url}`}\n\n— Diémé Kunda`;
  return (
    <section className="ad-pile">
      <div className="ad-barre"><button className="btn xl" onClick={() => setEdit({ ...VIDE_ANNONCE })}><Ico n="annonce" /> Nouvelle annonce</button></div>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!l ? <Chargement /> : !l.length ? <Vide titre="Aucune annonce pour le moment." texte="Écrivez la première : elle apparaîtra sur le site et dans l’espace des membres." /> : (
        <ul className="ad-liste">
          {l.map((p) => (
            <li key={p.id} className="ad-item ad-annonce">
              <div className="ad-item-txt">
                <b>{p.titre}</b>
                <span>{p.resume}</span>
                <span className="ad-lm-tags">
                  <em className={p.publie ? 'ok' : ''}>{p.publie ? `Publiée${p.publie_le ? ` le ${fmtDate(p.publie_le, { dateStyle: 'medium' })}` : ''}` : 'Brouillon'}</em>
                  <em>{nomRubrique(p.rubrique)}</em>
                  <em>{p.public ? 'Tout le monde' : 'Membres seulement'}</em>
                  {p.action !== 'aucune' && <em>Bouton : {p.action_libelle || ACTIONS.find(([k]) => k === p.action)?.[1]}</em>}
                </span>
              </div>
              <div className="ad-item-actions">
                <button className="btn sm" onClick={() => basculer(p)}>{p.publie ? 'Retirer' : 'Publier'}</button>
                <button className="btn o sm" onClick={() => setEdit(versEdition(p))}>Modifier</button>
                <BoutonCopier texte={whatsapp(p)} libelle="Copier pour WhatsApp" />
                {p.slug && p.publie && <a className="btn o sm" href={`/actualites/${p.slug}`} target="_blank" rel="noopener">Voir la fiche</a>}
                <button className="btn o sm ad-danger-o" onClick={() => setSupp(p)}>Supprimer</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {edit && <FormAnnonce depart={edit} fermer={() => setEdit(null)} fini={(m) => { setEdit(null); setMsg(m); charger(); }} />}
      <Feuille titre="Supprimer l’annonce" ouverte={!!supp} fermer={() => setSupp(null)}
        pied={<button className="btn xl plein danger" onClick={async () => { const { error } = await sb.from('publications').delete().eq('id', supp!.id); setSupp(null); setMsg(error ? messageErreur(error) : 'Annonce supprimée.'); charger(); }}>Supprimer définitivement</button>}>
        <p>« {supp?.titre} » sera supprimée du site et de l’espace des membres. Pour la cacher seulement, choisissez plutôt « Retirer ».</p>
      </Feuille>
    </section>
  );
}

function BoutonCopier({ texte, libelle }: { texte: string; libelle: string }) {
  const [ok, setOk] = useState(false);
  return <button className="btn o sm" onClick={async () => { setOk(await copier(texte)); setTimeout(() => setOk(false), 2500); }}>{ok ? 'Copié' : libelle}</button>;
}

function FormAnnonce({ depart, fermer, fini }: { depart: R; fermer: () => void; fini: (msg: string) => void }) {
  const sb = createClient();
  const { moi } = useAdmin();
  const [a, setA] = useState<R>(depart);
  const [evs, setEvs] = useState<R[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { sb.from('evenements').select('id,titre,debut,slug,public').order('debut', { ascending: false }).then(({ data }) => setEvs(data ?? [])); }, [sb]);
  const ch = (k: string, v: any) => setA((x) => ({ ...x, [k]: v }));
  const besoinUrl = ['lien', 'paiement', 'formulaire'].includes(a.action);
  const valide = a.titre.trim().length > 2 && (!besoinUrl || /^https?:\/\//.test(a.action_url.trim())) && (a.action !== 'inscription' || a.evenement_id);
  const enregistrer = async () => {
    setEnvoi(true); setErr('');
    const ev = evs.find((e) => e.id === a.evenement_id);
    const ligne: R = {
      titre: a.titre.trim(), resume: a.resume.trim() || null, contenu: a.contenu.trim() || null, public: !!a.public, publie: !!a.publie,
      publie_le: a.publie ? (a.publie_le ?? new Date().toISOString()) : null, pole_id: a.pole_id || null, action: a.action,
      action_libelle: a.action === 'aucune' ? null : (a.action_libelle.trim() || ACTIONS.find(([k]) => k === a.action)?.[1]),
      // communication (30/12, P30-6) : « S'inscrire » ouvre la fiche de l'activité (lien interne, accepté partout), plus la liste du site
      action_url: besoinUrl ? a.action_url.trim() : a.action === 'inscription' && ev ? (ev.slug ? (ev.public ? `/activites/${ev.slug}` : `/espace?activite=${ev.slug}#agenda`) : '/espace#agenda') : null,
      evenement_id: a.action === 'inscription' || a.evenement_id ? (a.evenement_id || null) : null,
      image_url: a.image_url || null, rubrique: a.rubrique || 'information',
    };
    const { data, error } = a.id ? await sb.from('publications').update(ligne).eq('id', a.id).select('id') : await sb.from('publications').insert({ ...ligne, auteur_id: moi.id }).select('id');
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    if (!data?.length) { setErr(RIEN_ENREGISTRE); return; }
    fini(a.id ? 'Annonce modifiée.' : a.publie ? 'Annonce publiée.' : 'Brouillon enregistré.');
  };
  return (
    <Feuille titre={a.id ? 'Modifier l’annonce' : 'Nouvelle annonce'} ouverte large fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!valide || envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : a.publie ? 'Publier l’annonce' : 'Enregistrer le brouillon'}</button></>}>
      <div className="ad-pile">
        <fieldset className="ad-fs"><legend className="lab">Rubrique</legend>
          <div className="puces">{RUBRIQUES.map(([k, t, d]) => <button key={k} type="button" className="puce-choix" title={d} aria-pressed={(a.rubrique || 'information') === k}
            onClick={() => { ch('rubrique', k); if (k === 'carnet') ch('public', false); }}>{t}</button>)}</div>
          {a.rubrique === 'carnet' && <small>Le carnet (naissances, mariages, décès) est réservé aux membres par défaut. Pour un décès, ouvrez ensuite la cagnotte depuis Finances → Cagnottes.</small>}
        </fieldset>
        <label className="champ"><span>Titre</span><input className="input" value={a.titre} onChange={(e) => ch('titre', e.target.value)} maxLength={120} /></label>
        <label className="champ"><span>En une phrase</span><input className="input" value={a.resume} onChange={(e) => ch('resume', e.target.value)} maxLength={240} /><small>S’affiche sous le titre. Phrases courtes, ton chaleureux.</small></label>
        <label className="champ"><span>Texte complet (facultatif)</span><textarea className="input" value={a.contenu} onChange={(e) => ch('contenu', e.target.value)} /></label>
        <fieldset className="ad-fs"><legend className="lab">Pour qui</legend>
          <div className="tuiles petites">
            <button type="button" className="tuile" aria-pressed={!!a.public} onClick={() => ch('public', true)}><b>Tout le monde</b><span>Site public et espace membre.</span></button>
            <button type="button" className="tuile" aria-pressed={!a.public} onClick={() => ch('public', false)}><b>Membres seulement</b><span>Ceux qui ont signé la charte.</span></button>
          </div>
        </fieldset>
        <div className="act-photo">
          <span className="lab">Une image (facultatif)</span>
          <div className="act-photo-apercu">
            {a.image_url ? <img src={a.image_url} alt="Aperçu de l’image de l’annonce" /> : <div><Ico n="annonce" taille={44} /><p className="small">Un lieu, un objet, un paysage. Pas de visage.</p></div>}
          </div>
          <div className="act-photo-actions">
            <label className="btn o">
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={async (e) => { const fi = e.target.files?.[0]; if (!fi) return; setErr(''); try { ch('image_url', await deposerPhoto(fi, a.pole_id || null)); } catch (x) { setErr(messageErreur(x)); } e.target.value = ''; }} />
              {a.image_url ? 'Changer l’image' : 'Ajouter une image'}
            </label>
            {a.image_url && <button type="button" className="btn o" onClick={() => ch('image_url', '')}>Retirer l’image</button>}
          </div>
        </div>
        <p className="small">« À la une » : dans Activités et annonces, <a href="#une">Organiser la une</a> (3 contenus au plus, chacun avec une date de fin).</p>
        <label className="champ"><span>Pôle (facultatif)</span>
          <select className="input" value={a.pole_id} onChange={(e) => ch('pole_id', e.target.value)}><option value="">Le gouvernement</option>{POLES.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}</select></label>
        <fieldset className="ad-fs"><legend className="lab">Bouton d’action</legend>
          <div className="puces">{ACTIONS.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={a.action === k} onClick={() => ch('action', k)}>{l}</button>)}</div>
        </fieldset>
        {a.action === 'inscription' && (
          <label className="champ"><span>Événement</span>
            <select className="input" value={a.evenement_id} onChange={(e) => ch('evenement_id', e.target.value)}><option value="">Choisir…</option>{evs.map((e) => <option key={e.id} value={e.id}>{e.titre} — {fmtDate(e.debut, { dateStyle: 'medium' })}</option>)}</select></label>
        )}
        {besoinUrl && <label className="champ"><span>Adresse du lien</span><input className="input" type="url" inputMode="url" value={a.action_url} onChange={(e) => ch('action_url', e.target.value)} placeholder="https://…" /></label>}
        {a.action !== 'aucune' && <label className="champ"><span>Texte du bouton</span><input className="input" value={a.action_libelle} onChange={(e) => ch('action_libelle', e.target.value)} placeholder={ACTIONS.find(([k]) => k === a.action)?.[1]} maxLength={40} /></label>}
        <label className="coche"><input type="checkbox" checked={!!a.publie} onChange={(e) => ch('publie', e.target.checked)} /><span>Publier tout de suite</span></label>
      </div>
    </Feuille>
  );
}

// ---------------- Événements ----------------
const VIDE_EV: R = { titre: '', slug: '', accroche: '', description: '', lieu: '', adresse: '', debut: '', fin: '', capacite: '', tarif: '', prix_carte: '', prix_cotisant: '', public: true, reserve_porteurs: false, inscriptions_ouvertes: true };
// Saisie toujours en heure de Paris, quel que soit le fuseau du téléphone (diaspora B1, lot L1)
const slugDe = (t: string, d: string) => `${t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)}${d ? `-${d.slice(0, 10)}` : ''}`;

function Evenements({ nouveau }: { nouveau: boolean }) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [comptes, setComptes] = useState<Record<string, { n: number; p: number; e: number }>>({});
  const [edit, setEdit] = useState<R | null>(nouveau ? { ...VIDE_EV } : null);
  const [voir, setVoir] = useState<R | null>(null);
  const [msg, setMsg] = useState('');
  const [quand, setQuand] = useState<'avenir' | 'passes'>('avenir');
  const charger = useCallback(async () => {
    const [e, i] = await Promise.all([sb.from('evenements').select(COLS_EV).order('debut'), sb.from('inscriptions').select('evenement_id,nb_personnes,pointe_le').is('annulee_le', null)]);
    setL(e.data ?? []);
    const c: Record<string, { n: number; p: number; e: number }> = {};
    for (const x of (i.data as R[]) ?? []) { const k = (c[x.evenement_id] ??= { n: 0, p: 0, e: 0 }); k.n++; k.p += x.nb_personnes || 1; if (x.pointe_le) k.e += x.nb_personnes || 1; }
    setComptes(c);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { if (nouveau) setEdit({ ...VIDE_EV }); }, [nouveau]);
  if (voir) return <Inscrits ev={voir} retour={() => { setVoir(null); charger(); }} />;
  const limite = Date.now() - 12 * 3600e3;
  const vus = (l ?? []).filter((e) => (quand === 'avenir' ? new Date(e.fin ?? e.debut).getTime() >= limite : new Date(e.fin ?? e.debut).getTime() < limite));
  if (quand === 'passes') vus.reverse();
  return (
    <section className="ad-pile">
      <div className="ad-barre"><button className="btn xl" onClick={() => setEdit({ ...VIDE_EV })}><Ico n="agenda" /> Nouvel événement</button></div>
      <Puces label="Quand" valeur={quand} changer={setQuand} options={[['avenir', 'À venir'], ['passes', 'Passés']]} />
      {msg && <p className="succes" role="status">{msg}</p>}
      {!l ? <Chargement /> : !vus.length ? <Vide titre={quand === 'avenir' ? 'Aucun événement à venir.' : 'Aucun événement passé.'} /> : (
        <ul className="ad-liste">
          {vus.map((e) => {
            const c = comptes[e.id] ?? { n: 0, p: 0, e: 0 };
            return (
              <li key={e.id} className="ad-item ad-annonce">
                <div className="ad-item-txt">
                  <b>{e.titre}</b>
                  <span>{fmtDate(e.debut, { dateStyle: 'full', timeStyle: 'short' })}{e.lieu ? ` · ${e.lieu}` : ''}</span>
                  <span className="ad-lm-tags">
                    <em>{c.p} inscrit{c.p > 1 ? 's' : ''}{e.capacite ? ` / ${e.capacite} places` : ''}</em>
                    {c.e > 0 && <em className="ok">{c.e} entré{c.e > 1 ? 's' : ''}</em>}
                    <em>{e.prix_carte == null ? (e.tarif || 'Sans tarif') : `${eur(e.prix_carte)} · cotisant ${eur(e.prix_cotisant ?? e.prix_carte)}`}</em>
                    <em className={e.inscriptions_ouvertes ? 'ok' : ''}>{e.inscriptions_ouvertes ? 'Inscriptions ouvertes' : 'Inscriptions closes'}</em>
                    {!e.public && <em>{e.type === 'reunion' ? 'Réunion non publique' : 'Membres seulement'}</em>}
                  </span>
                </div>
                <div className="ad-item-actions">
                  <button className="btn sm" onClick={() => setVoir(e)}>Voir les inscrits</button>
                  <button className="btn o sm" onClick={() => setEdit({ ...VIDE_EV, ...Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v ?? ''])), debut: versLocal(e.debut), fin: versLocal(e.fin) })}>Modifier</button>
                  <button className="btn o sm" onClick={async () => { const { data, error } = await sb.from('evenements').update({ inscriptions_ouvertes: !e.inscriptions_ouvertes }).eq('id', e.id).select('id'); setMsg(error ? messageErreur(error) : !data?.length ? RIEN_ENREGISTRE : e.inscriptions_ouvertes ? 'Inscriptions fermées.' : 'Inscriptions ouvertes.'); charger(); }}>{e.inscriptions_ouvertes ? 'Fermer les inscriptions' : 'Ouvrir les inscriptions'}</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {edit && <FormEvenement depart={edit} fermer={() => setEdit(null)} fini={(m) => { setEdit(null); setMsg(m); charger(); }} />}
    </section>
  );
}

function FormEvenement({ depart, fermer, fini }: { depart: R; fermer: () => void; fini: (m: string) => void }) {
  const sb = createClient();
  const [e, setE] = useState<R>(depart);
  const [slugTouche, setSlugTouche] = useState(!!depart.id);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const ch = (k: string, v: any) => setE((x) => { const n = { ...x, [k]: v }; if (!slugTouche && (k === 'titre' || k === 'debut')) n.slug = slugDe(n.titre, n.debut); return n; });
  const num = (v: any) => (String(v).trim() === '' ? null : Number(String(v).replace(',', '.')));
  const valide = e.titre.trim().length > 2 && e.debut && /^[a-z0-9-]{3,}$/.test(e.slug) && (!e.fin || e.fin >= e.debut);
  const enregistrer = async () => {
    setEnvoi(true); setErr('');
    const pc = num(e.prix_carte), pk = num(e.prix_cotisant);
    if ((pc !== null && (Number.isNaN(pc) || pc < 0)) || (pk !== null && (Number.isNaN(pk) || pk < 0))) { setEnvoi(false); setErr('Les prix doivent être des nombres positifs.'); return; }
    const ligne: R = {
      titre: e.titre.trim(), slug: e.slug, accroche: e.accroche.trim() || null, description: e.description.trim() || null, lieu: e.lieu.trim() || null,
      adresse: e.adresse.trim() || null, debut: versIso(e.debut), fin: e.fin ? versIso(e.fin) : null,
      capacite: num(e.capacite), tarif: e.tarif.trim() || null, prix_carte: pc, prix_cotisant: pk ?? pc,
      public: !!e.public, reserve_porteurs: !!e.reserve_porteurs, inscriptions_ouvertes: !!e.inscriptions_ouvertes,
    };
    const { error } = e.id ? await sb.from('evenements').update(ligne).eq('id', e.id) : await sb.from('evenements').insert(ligne);
    setEnvoi(false);
    if (error) { setErr(/duplicate|unique/i.test(error.message) ? 'Cette adresse courte existe déjà : changez-la.' : messageErreur(error)); return; }
    fini(e.id ? 'Événement modifié.' : 'Événement créé.');
  };
  return (
    <Feuille titre={e.id ? 'Modifier l’événement' : 'Nouvel événement'} ouverte large fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!valide || envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : e.id ? 'Enregistrer' : 'Créer l’événement'}</button></>}>
      <div className="ad-pile">
        <label className="champ"><span>Titre</span><input className="input" value={e.titre} onChange={(x) => ch('titre', x.target.value)} maxLength={120} /></label>
        <label className="champ"><span>Accroche</span><input className="input" value={e.accroche} onChange={(x) => ch('accroche', x.target.value)} maxLength={200} /></label>
        <label className="champ"><span>Description</span><textarea className="input" value={e.description} onChange={(x) => ch('description', x.target.value)} /></label>
        <div className="grille2">
          <label className="champ"><span>Début (heure de Paris)</span><input className="input" type="datetime-local" value={e.debut} onChange={(x) => ch('debut', x.target.value)} /></label>
          <label className="champ"><span>Fin (facultatif, heure de Paris)</span><input className="input" type="datetime-local" value={e.fin} min={e.debut} onChange={(x) => ch('fin', x.target.value)} /></label>
          <label className="champ"><span>Lieu</span><input className="input" value={e.lieu} onChange={(x) => ch('lieu', x.target.value)} /></label>
          <div className="champ"><label className="champ-lab" htmlFor="evt-adresse">Adresse</label><ChampAdresse id="evt-adresse" label="Adresse de l’événement" valeur={e.adresse} onChange={(v) => ch('adresse', v)} /></div>
          <label className="champ"><span>Capacité (places)</span><input className="input" inputMode="numeric" value={e.capacite} onChange={(x) => ch('capacite', x.target.value.replace(/\D/g, ''))} placeholder="Sans limite" /></label>
          <label className="champ"><span>Tarif affiché</span><input className="input" value={e.tarif} onChange={(x) => ch('tarif', x.target.value)} placeholder="Par exemple : Entrée libre" /></label>
          <label className="champ"><span>Prix carte (€)</span><input className="input" inputMode="decimal" value={e.prix_carte} onChange={(x) => ch('prix_carte', x.target.value)} placeholder="Vide = sans prix" /><small>Porteur de la carte seule : prix plein.</small></label>
          <label className="champ"><span>Prix cotisant (€)</span><input className="input" inputMode="decimal" value={e.prix_cotisant} onChange={(x) => ch('prix_cotisant', x.target.value)} /><small>Prix normal moins la remise des cotisants (par exemple −70 % : 20 € → 6 €).</small></label>
        </div>
        <fieldset className="ad-fs"><legend className="lab">Qui peut voir et s’inscrire</legend>
          <div className="tuiles petites">
            <button type="button" className="tuile" aria-pressed={!!e.public && !e.reserve_porteurs} onClick={() => setE((x) => ({ ...x, public: true, reserve_porteurs: false }))}><b>Tout le monde</b><span>Visible sur le site, visiteurs compris.</span></button>
            <button type="button" className="tuile" aria-pressed={!!e.public && !!e.reserve_porteurs} onClick={() => setE((x) => ({ ...x, public: true, reserve_porteurs: true }))}><b>Porteurs de la carte</b><span>Visible de tous, inscription avec la carte.</span></button>
            <button type="button" className="tuile" aria-pressed={!e.public} onClick={() => setE((x) => ({ ...x, public: false }))}>{e.type === 'reunion'
              ? <><b>Non publique</b><span>Invisible du site public. Pour une réunion, « Tous les membres » ou « Réservée aux concernés (pôle, invités, inscrits) » se choisit dans Activités.</span></>
              : <><b>Membres seulement</b><span>Invisible du site public.</span></>}</button>
          </div>
        </fieldset>
        <label className="coche"><input type="checkbox" checked={!!e.inscriptions_ouvertes} onChange={(x) => ch('inscriptions_ouvertes', x.target.checked)} /><span>Inscriptions ouvertes</span></label>
        <label className="champ"><span>Adresse courte (lien)</span><input className="input" value={e.slug} onChange={(x) => { setSlugTouche(true); setE((y) => ({ ...y, slug: x.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })); }} /><small>Lettres, chiffres et tirets.</small></label>
      </div>
    </Feuille>
  );
}

function Inscrits({ ev, retour }: { ev: R; retour: () => void }) {
  const sb = createClient();
  const { inscrire, gouv } = useAdmin();
  const [l, setL] = useState<R[] | null>(null);
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'entres' | 'attendus'>('tous');
  const [msg, setMsg] = useState('');
  const charger = useCallback(async () => { const { data } = await sb.from('inscriptions').select('*').eq('evenement_id', ev.id).order('created_at', { ascending: false }); setL(data ?? []); }, [sb, ev.id]);
  useEffect(() => { charger(); const t = setInterval(charger, 20000); return () => clearInterval(t); }, [charger]);
  const faireEntrer = async (i: R) => {
    const { data, error } = await sb.rpc('pointer', { ev: ev.id, valeur: i.code });
    const r = (data as R[])?.[0];
    setMsg(error ? messageErreur(error) : r?.ok ? `${i.nom} : ${r.deja ? 'déjà entré' : 'entrée enregistrée'}.` : r?.message ?? '');
    charger();
  };
  if (!l) return <Chargement />;
  const total = l.reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const entres = l.filter((i) => i.pointe_le).reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const vus = l.filter((i) => (filtre === 'tous' || (filtre === 'entres' ? i.pointe_le : !i.pointe_le)) && correspond(q, i.nom, i.telephone, i.email, i.code));
  const exporter = () => exporterCsv(`inscrits-${ev.slug}-${aujourdhui()}.csv`, ['Code', 'Nom', 'Téléphone', 'E-mail', 'Personnes', 'Membre', 'Prix appliqué', 'Inscrit le', 'Entré à'],
    l.map((i) => [i.code, i.nom, telCsv(i.telephone), i.email, i.nb_personnes, i.profil_id ? 'oui' : 'non', i.prix_applique ?? '', fmtDate(i.created_at, { dateStyle: 'short', timeStyle: 'short' }), i.pointe_le ? fmtHeure(i.pointe_le) : '']));
  return (
    <section className="ad-pile">
      <button className="lien ad-retour" onClick={retour}><Ico n="retour" /> Tous les événements</button>
      <h2 className="ad-h2">{ev.titre}</h2>
      <p className="muted">{fmtDate(ev.debut, { dateStyle: 'full', timeStyle: 'short' })}{ev.lieu ? ` · ${ev.lieu}` : ''}</p>
      <div className="ad-chiffres">
        <div className="ad-chiffre"><b>{l.length}</b><span>inscriptions</span></div>
        <div className="ad-chiffre"><b>{total}{ev.capacite ? <small> / {ev.capacite}</small> : null}</b><span>personnes attendues</span></div>
        <div className="ad-chiffre"><b>{entres}</b><span>personnes entrées</span></div>
      </div>
      <div className="ad-barre">
        <input className="input" type="search" placeholder="Nom, téléphone, code…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un inscrit" />
        <button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter en tableur</button>
        {gouv && <button className="btn o sm" onClick={() => inscrire(ev.id)}><Ico n="ajout" /> Inscrire quelqu’un</button>}
      </div>
      <Puces label="Filtre" valeur={filtre} changer={setFiltre} options={[['tous', 'Tous'], ['attendus', 'Pas encore entrés'], ['entres', 'Entrés']]} />
      {msg && <p className="succes" role="status">{msg}</p>}
      {!vus.length ? <Vide titre="Personne ici." /> : (
        <ul className="ad-liste">
          {vus.map((i) => (
            <li key={i.id} className="ad-item">
              <div className="ad-item-txt">
                <b>{i.nom}{i.nb_personnes > 1 ? ` (+${i.nb_personnes - 1})` : ''}</b>
                <span>{[telLisible(i.telephone), i.email].filter(Boolean).join(' · ') || '—'}</span>
                <span>Code {i.code}{i.profil_id ? ' · membre' : ''}</span>
              </div>
              <div className="ad-item-droite">
                {i.pointe_le ? <span className="pastille ok">Entré à {fmtHeure(i.pointe_le)}</span> : <button className="btn sm" onClick={() => faireEntrer(i)}>Faire entrer</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
