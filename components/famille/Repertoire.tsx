'use client';
import { paysProbable, telHref, telLisible, telWhatsapp } from '@/lib/telephone';
import dynamic from 'next/dynamic';
// Vague 5 (P17-5) : fromager et mini-fromager chargés seulement quand on les ouvre
const Arbre = dynamic(() => import('./Arbre'), { ssr: false, loading: () => <p className="muted" role="status">Nous dessinons le fromager…</p> });
const MiniFromager = dynamic(() => import('./MiniFromager'), { ssr: false });
import { AvatarV9 } from '@/components/espace/ui';
import { Picto } from '@/components/espace/base';
/* Répertoire des membres : recherche + filtres en puces. Données : repertoire(...) (porteurs de la carte, majeurs, consentants). */
import { useCallback, useEffect, useRef, useState } from 'react';
import ChoixVillage from '@/components/ChoixVillage';
import { FORUM_DATE } from '@/lib/donnees';
import { useEtatCarte } from '@/lib/carte';
import { ChampDepartement, ChampSuggestions, chercherVilles } from '@/components/saisie/Suggestions';
import { DEPARTEMENTS_IDF, PICTOS, Puces, estMineurDate, messageErreur, nomDepartement, sbClient, useRefs } from './commun';
import { emailsVisibles } from '@/lib/bo/api';
import { de, que } from '@/lib/elision';

type Membre = { id: string; prenom: string | null; nom: string | null; ville: string | null; departement: string | null; village: string | null; metier: string | null; competences: string[] | null; langues: string[] | null; precisions: string | null;
  cote_mere?: string | null; village2?: string | null; telephone?: string | null; personne_id?: string | null; photo?: string | null; fromager?: boolean };
const PAGE = 30;

/** `ouvrirPersonne` : ouvrir directement la fiche d'un membre touché dans un fromager (id de sa fiche personne). */
/** L4 : WhatsApp avec l'indicatif (+221, +33, 00…) ; un numéro français 0X XX XX XX XX passe en 33. */
function lienWhatsapp(t: string, pays?: string | null) {
  return telWhatsapp(t, pays);   // jamais un wa.me sans indicatif : un ancien numéro est lu dans le pays du membre, sinon en France
}

/** Vague 6 : le répertoire garde la recherche, les filtres, la liste et la position au retour d'une fiche
 *  (et quand on revient d'une conversation ouverte par « Écrire »), le temps de la visite. */
const memo = { pays: '', q: '', dept: '', langue: '', competence: '', ville: '', village: { nom: '', id: null as number | null }, liste: [] as Membre[], fin: false, defil: 0 };

export default function Repertoire({ porteCarte, ouvrirPersonne }: { porteCarte: boolean; ouvrirPersonne?: { id: string; nom: string } | null }) {
  const carte = useEtatCarte();
  const [ouverte, setOuverteBrut] = useState<Membre | null>(null);
  const fichePoussee = useRef(false);
  const setOuverte = useCallback((m: Membre | null) => {
    if (m) memo.defil = window.scrollY;
    setOuverteBrut(m);
    if (m && !fichePoussee.current && !location.hash.startsWith('#repertoire/fiche')) { history.pushState(null, '', '#repertoire/fiche'); fichePoussee.current = true; }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);
  const fermerFiche = () => { if (fichePoussee.current) { history.back(); return; } setOuverteBrut(null); };
  const sb = sbClient();
  const refs = useRefs();
  const [moi, setMoi] = useState<{ id: string; visible_annuaire: boolean; date_naissance: string | null; village?: string | null; village2?: string | null } | null>(null);
  const [q, setQ] = useState(memo.q);
  const [dept, setDept] = useState(memo.dept);
  const [pays, setPays] = useState(memo.pays);   // vague 5 : « France », « hors_france » ou un pays
  const [langue, setLangue] = useState(memo.langue);
  const [competence, setCompetence] = useState(memo.competence);
  const [ville, setVille] = useState(memo.ville);
  const [village, setVillage] = useState<{ nom: string; id: number | null }>(memo.village);
  const [ouvert, setOuvert] = useState('');
  const [villeSaisie, setVilleSaisie] = useState(memo.ville);
  const [liste, setListe] = useState<Membre[]>(memo.liste);
  const [fin, setFin] = useState(memo.fin);
  useEffect(() => { Object.assign(memo, { pays, q, dept, langue, competence, ville, village, liste, fin }); }, [pays, q, dept, langue, competence, ville, village, liste, fin]);
  // Retour de la fiche (ou dans l'onglet) : la liste reprend là où on l'avait laissée
  const premierRendu = useRef(true);
  useEffect(() => {
    if (ouverte) return;
    if (premierRendu.current && !memo.defil) { premierRendu.current = false; return; }
    premierRendu.current = false;
    const y = memo.defil;
    if (y) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior })));
  }, [ouverte]);
  const [chargement, setChargement] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const tour = useRef(0);

  useEffect(() => {
    sb.auth.getSession().then(({ data: s }) => sb.from('profils').select('id, visible_annuaire, date_naissance, village, village2').eq('id', s.session?.user.id ?? '').maybeSingle())
      .then(({ data }: { data: any }) => data && setMoi(data));
  }, [sb]);
  const mineur = estMineurDate(moi?.date_naissance);
  const actif = porteCarte && !!moi && !mineur;

  const chercher = useCallback(async (decalage: number) => {
    const n = ++tour.current;
    setChargement(true); setErr('');
    const { data, error } = await sb.rpc('repertoire', {
      p_recherche: q.trim() || null, p_ville: ville.trim() || null, p_departement: dept || null, p_village_id: village.id,
      p_competence: competence || null, p_langue: langue || null, p_limite: PAGE, p_decalage: decalage,
      ...(pays ? { p_pays: pays } : {}),
    });
    if (n !== tour.current) return;
    setChargement(false);
    if (error) return setErr(messageErreur(error));
    const r = (data ?? []) as Membre[];
    setListe((l) => decalage ? [...l, ...r] : r); setFin(r.length < PAGE);
  }, [sb, q, ville, dept, village.id, competence, langue, pays]);
  useEffect(() => { if (!actif) return; const t = setTimeout(() => chercher(0), 300); return () => clearTimeout(t); }, [actif, chercher]);

  const apparaitre = async () => {
    if (!moi) return;
    const { error } = await sb.from('profils').update({ visible_annuaire: true }).eq('id', moi.id);
    if (error) return setErr(messageErreur(error));
    setMoi({ ...moi, visible_annuaire: true }); setInfo('Vous apparaissez maintenant dans le répertoire, comme chaque membre adulte.');
  };
  const ecrire = async (m: Membre) => {
    setInfo(''); setErr('');
    const { data, error } = await sb.rpc('ouvrir_conversation', { autre: m.id });
    if (error) return setErr(messageErreur(error));
    window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: data, avec: `${m.prenom ?? ''} ${m.nom ?? ''}`.trim() } }));
    setInfo(`Conversation ouverte avec ${m.prenom ?? 'ce membre'} : retrouvez-la dans vos messages.`);
  };
  // Un membre touché dans un fromager : on retrouve sa fiche du répertoire (s'il a choisi d'y apparaître)
  const trouver = useCallback(async (personneId: string, nom: string) => {
    setInfo(''); setErr('');
    const prenom = nom.trim().split(/\s+/)[0] || null;
    const { data, error } = await sb.rpc('repertoire', { p_recherche: prenom, p_ville: null, p_departement: null, p_village_id: null, p_competence: null, p_langue: null, p_limite: 100, p_decalage: 0 });
    if (error) return setErr(messageErreur(error));
    const m = ((data ?? []) as Membre[]).find((x) => x.personne_id === personneId);
    if (m) setOuverte(m);
    else setInfo(`${nom} n’apparaît pas encore au répertoire (inscription pas terminée, ou mineur). Vous pouvez demander à la maison de faire le lien.`);
  }, [sb]);
  const dejaOuvert = useRef('');
  useEffect(() => {
    if (!actif || !ouvrirPersonne || dejaOuvert.current === ouvrirPersonne.id) return;
    dejaOuvert.current = ouvrirPersonne.id;
    trouver(ouvrirPersonne.id, ouvrirPersonne.nom);
  }, [actif, ouvrirPersonne, trouver]);
  const effacer = () => { setPays(''); setQ(''); setDept(''); setLangue(''); setCompetence(''); setVille(''); setVillage({ nom: '', id: null }); };

  if (!porteCarte) return (
    <div className="panneau fa-vide">{PICTOS.carte}
      <h3>{carte?.etat === 'expiree' ? `${carte.titre} : le répertoire est en pause` : 'Le répertoire est réservé aux porteurs d’une carte valable'}</h3>
      <p style={{ margin: 0 }}>Avec la carte, vous retrouvez la famille : un électricien, une infirmière, quelqu’un de votre village ou qui parle joola près de chez vous. 30 € par an.</p>
      <p className="small" style={{ margin: 0 }}>En ligne par carte bancaire dans Mes paiements, au forum du {FORUM_DATE.court} en espèces à l’accueil, ou auprès de la trésorerie toute l’année.</p>
    </div>);
  if (moi && mineur) return (
    <div className="panneau fa-vide">{PICTOS.maison}<p style={{ margin: 0 }}>Le répertoire est réservé aux membres majeurs. Vos parents peuvent vous aider à retrouver un membre de la famille.</p></div>);
  if (!moi) return <p className="muted">Chargement du répertoire…</p>;

  const filtres = [dept, langue, competence, ville, village.id, pays].filter(Boolean).length;
  const categories = [...new Set(refs.competences.map((c) => c.categorie))];

  // La fiche s'ouvre comme une page (le bouton Retour du téléphone ramène à la liste)
  if (ouverte) return <FicheMembre key={ouverte.id} m={ouverte} refs={refs} moi={moi} ecrire={ecrire} fermer={fermerFiche}
    autreMembre={(id, nom) => { setOuverteBrut(null); trouver(id, nom); }} />;

  const nomDept = dept ? (nomDepartement(dept) || dept) : '';
  const libComp = competence ? refs.competences.find((c) => c.code === competence)?.libelle ?? competence : '';
  const libLangue = langue ? refs.langues.find((l) => l.code === langue)?.libelle ?? langue : '';
  // Une seule rangée de filtres : actif = puce nuit avec une croix (le toucher le retire), sinon le choix s'ouvre dessous
  const filtre = (k: string, l: string, actif: string, retirer: () => void) => actif ? (
    <button key={k} type="button" className="filtre" aria-pressed="true" onClick={retirer} aria-label={`Retirer le filtre ${l} : ${actif}`}>{actif}<Picto n="croix" /></button>
  ) : (
    <button key={k} type="button" className="filtre" aria-expanded={ouvert === k} onClick={() => setOuvert(ouvert === k ? '' : k)}>{l}<Picto n="bas" /></button>);
  // Compte en phrase : « 12 membres dans le Val-de-Marne »
  const n = liste.length;
  const ou = [pays && (pays === 'hors_france' ? 'hors de France' : pays === 'Sénégal' ? 'au Sénégal' : `en ${pays}`), ville && `à ${ville}`, dept && `dans le département ${nomDept}`, village.id && `liés à ${village.nom}`, competence && `(${libComp})`, langue && `qui parlent ${libLangue}`].filter(Boolean).join(' ');
  const compte = chargement && !n ? 'Recherche…' : `${n}${fin ? '' : ' ou plus'} membre${n > 1 ? 's' : ''}${ou ? ` ${ou}` : ''}${q ? ` pour « ${q} »` : ''}`;
  // Groupes par initiale du nom de famille (lettres collantes, comme les contacts du téléphone)
  const groupes: [string, Membre[]][] = [];
  liste.forEach((m) => {
    const l = (m.nom ?? m.prenom ?? '#').trim().charAt(0).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') || '#';
    const g = groupes.find(([k]) => k === l); if (g) g[1].push(m); else groupes.push([l, [m]]);
  });

  return (
    <div className="fa-repertoire">
      {!moi.visible_annuaire && (
        <div className="fa-note" role="note">{PICTOS.loupe}
          <span style={{ display: 'grid', gap: 10 }}>
            <span>Vous n’apparaissez pas encore ici : comme chaque membre adulte, vous devriez y être. Touchez le bouton pour vous y ajouter. La famille verrait votre prénom, nom, ville, département, villages, côté mère (si vous l’acceptez), métier, compétences et langues (sauf une langue des signes, visible par vous uniquement) ; jamais votre téléphone, votre e-mail ni votre date de naissance.</span>
            <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={apparaitre}>M’ajouter au répertoire</button></span>
        </div>)}

      <label className="recherche"><Picto n="loupe" /><span className="sr">Rechercher un membre</span>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, prénom, métier…" /></label>

      <div className="filtres" role="group" aria-label="Filtres">
        {filtre('pays', 'Pays', pays === 'hors_france' ? 'Hors de France' : pays, () => setPays(''))}
        {filtre('dept', 'Département', nomDept, () => setDept(''))}
        {filtre('village', 'Village', village.id ? village.nom : '', () => setVillage({ nom: '', id: null }))}
        {filtre('ville', 'Ville', ville, () => setVille(''))}
        {filtre('competence', 'Métier', libComp, () => setCompetence(''))}
        {filtre('langue', 'Langue', libLangue ? `Parle ${libLangue}` : '', () => setLangue(''))}
      </div>
      {ouvert === 'pays' && (
        <div className="fa-filtre panneau"><span>Pays</span>
          <Puces multiple={false} label="Pays" valeur={pays} onChange={(v: string) => { setPays(v); if (v) setOuvert(''); }}
            options={[['France', 'France'], ['hors_france', 'Hors de France'], ['Sénégal', 'Sénégal'], ['Gambie', 'Gambie'], ['Espagne', 'Espagne']]} /></div>)}
      {ouvert === 'dept' && (
        <div className="fa-filtre panneau"><span>Département</span>
          <Puces multiple={false} label="Département" valeur={DEPARTEMENTS_IDF.some(([c]) => c === dept) ? dept : ''} onChange={(v: string) => { setDept(v); if (v) setOuvert(''); }}
            options={DEPARTEMENTS_IDF.map(([c, nd]) => [c, `${nd} (${c})`])} />
          <ChampDepartement code={DEPARTEMENTS_IDF.some(([c]) => c === dept) ? '' : dept} onChange={(v: string) => { setDept(v); if (v) setOuvert(''); }} label="Autre département" placeholder="Autre département : tapez 13, Nord, Gironde…" />
        </div>)}
      {ouvert === 'ville' && (
        <div className="fa-filtre panneau"><span>Ville</span>
          <ChampSuggestions valeur={villeSaisie} onChange={(v) => { setVilleSaisie(v); }} chercher={chercherVilles} placeholder="Par exemple : Montreuil" label="Ville"
            onChoisir={(x) => { setVille(x.valeur); setVilleSaisie(''); setOuvert(''); }} />
          <div className="es-actions"><button className="btn sm" disabled={!villeSaisie.trim()} onClick={() => { setVille(villeSaisie.trim()); setVilleSaisie(''); setOuvert(''); }}>Filtrer</button></div>
        </div>)}
      {ouvert === 'village' && (
        <div className="fa-filtre panneau">
          <ChoixVillage valeur={village.nom} label="Village" aide="Touchez un village dans la liste. Le village du père et le village complémentaire comptent tous les deux."
            onChange={(nom, id) => { setVillage({ nom, id }); if (id) setOuvert(''); }} />
        </div>)}
      {ouvert === 'competence' && (
        <div className="fa-filtre panneau">
          {categories.map((cat) => (
            <div className="fa-filtre" key={cat}><span>{cat}</span>
              <Puces multiple={false} label={cat} valeur={competence} onChange={(v: string) => { setCompetence(v); if (v) setOuvert(''); }}
                options={refs.competences.filter((c) => c.categorie === cat).map((c) => [c.code, c.libelle])} />
            </div>))}
        </div>)}
      {ouvert === 'langue' && (
        <div className="fa-filtre panneau"><span>Parle</span>
          <Puces multiple={false} label="Langue" valeur={langue} onChange={(v: string) => { setLangue(v); if (v) setOuvert(''); }} options={refs.langues.filter((l) => l.code !== 'autre' && !l.parent && l.valide !== false && !(l as { sensible?: boolean }).sensible).map((l) => [l.code, l.libelle])} />
          <small>Les parlers (fogny, kasa…) comptent avec leur langue.</small>
        </div>)}

      {info && <p className="succes" role="status">{info}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      <p className="fa-compte" aria-live="polite">{compte}</p>

      {!chargement && liste.length === 0 && !err ? (
        filtres || q ? (
          <div className="vide"><h3>Personne ne correspond</h3>
            <p>Essayez avec moins de filtres.</p>
            <button type="button" className="btn o" onClick={() => { effacer(); setOuvert(''); }}>{filtres === 1 && !q ? `Retirer « ${nomDept || ville || village.nom || libComp || libLangue} »` : 'Retirer les filtres'}</button></div>
        ) : (
          <div className="vide"><span className="rond" aria-hidden="true"><Picto n="groupe" /></span><h3>Le répertoire se remplit</h3>
            <p>Les membres y figurent quand leur carte est active et qu’ils ont accepté d’être retrouvés. Revenez après le forum.</p></div>)
      ) : (
        <div className="fa-groupes">
          {groupes.map(([l, ms]) => (
            <section key={l} aria-label={`Noms en ${l}`}>
              <h3 className="fa-lettre" aria-hidden="true">{l}</h3>
              <ul className="membres">
                {ms.map((m) => {
                  const nom = [m.prenom, m.nom].filter(Boolean).join(' ');
                  return (
                    <li className="membre" key={m.id}>
                      <button type="button" className="membre-ouvrir" onClick={() => setOuverte(m)} aria-label={`Fiche ${de(nom)}`}>
                        <AvatarV9 id={m.personne_id ?? m.id} prenom={m.prenom} nom={m.nom} photo={m.photo} />
                        <span className="membre-txt"><span className="nom">{nom}</span>
                          <span className="ligne2" title={[m.ville, m.metier].filter(Boolean).join(', ') || undefined}>{[m.ville, m.metier].filter(Boolean).join(', ') || (m.cote_mere ? `Côté mère : Assempoul ${m.cote_mere}` : '')}</span>
                          {(m.village || m.village2) && <span className="etiquette"><Picto n="case" />{m.village || m.village2}</span>}</span>
                      </button>
                      <button type="button" className="btn-icone doux ecrire-rond" onClick={() => ecrire(m)} aria-label={`Écrire à ${nom}`}><Picto n="bulle" /></button>
                    </li>);
                })}
              </ul>
            </section>))}
        </div>)}
      {!fin && liste.length > 0 && <button className="btn o" style={{ justifySelf: 'center' }} disabled={chargement} onClick={() => chercher(liste.length)}>{chargement ? 'Recherche…' : 'Voir plus de membres'}</button>}
      <p className="note-discrete"><Picto n="cadenas" /><span>Tous les membres majeurs apparaissent ici ; les mineurs, jamais. Aucune adresse n’est affichée, et un téléphone seulement si la personne l’a choisi (dans « Moi »).</span></p>
    </div>
  );
}


/** Fiche d'un membre (V9) : une vraie page. « Écrire » et « Son fromager » côte à côte, ce qu'il partage, son mini-fromager. */
function FicheMembre({ m, refs, moi, ecrire, fermer, autreMembre }: { m: Membre; refs: { competences: { code: string; libelle: string }[]; langues: { code: string; libelle: string }[] }; moi: { village?: string | null; village2?: string | null } | null; ecrire: (m: Membre) => void; fermer: () => void; autreMembre: (personneId: string, nom: string) => void }) {
  const [fromager, setFromager] = useState(false);
  // bo2 : l'e-mail, seulement si la personne a choisi de le montrer (« Moi » › Montrer mon e-mail) ; sans bo2 en base, rien
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => { let vivant = true; void emailsVisibles(sbClient(), [m.id]).then(({ data }) => { if (vivant) setEmail(data?.[0]?.email ?? null); }); return () => { vivant = false; }; }, [m.id]);
  const titre = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titre.current?.focus({ preventScroll: true }); }, [fromager]);
  const nom = [m.prenom, m.nom].filter(Boolean).join(' ');
  const voitFromager = !!(m.personne_id && m.fromager);
  // Phrase commune, calculée simplement : même village (le sien ou le complémentaire)
  const mesVillages = [moi?.village, moi?.village2].filter(Boolean).map((v) => String(v).toLowerCase());
  const commun = [m.village, m.village2].find((v) => v && mesVillages.includes(v.toLowerCase()));
  if (fromager && m.personne_id) return (
    <div className="fa-fiche-page">
      <button type="button" className="es-retour" onClick={() => setFromager(false)}><Picto n="retour" />Fiche {de(m.prenom ?? nom)}</button>
      <h1 className="es-titre-ecran" tabIndex={-1} ref={titre}>Le fromager de {nom}</h1>
      <Arbre depart={{ id: m.personne_id, nom }} ancre onMembre={(p, n) => autreMembre(p.id, n)} />
    </div>
  );
  return (
    <div className="fa-fiche-page">
      <button type="button" className="es-retour" onClick={fermer}><Picto n="retour" />Répertoire</button>
      <div className="fiche-tete">
        <AvatarV9 id={m.personne_id ?? m.id} prenom={m.prenom} nom={m.nom} photo={m.photo} taille="xl" alt={m.photo ? `Photo de ${nom}` : undefined} />
        <div className="identite">
          <h1 tabIndex={-1} ref={titre}>{nom}</h1>
          {m.cote_mere && <p>Côté mère : Assempoul {m.cote_mere}</p>}
        </div>
        {commun && <p className="lien-commun"><Picto n="case" />Comme vous, de {commun}</p>}
      </div>
      <div className={`actions-fiche${voitFromager ? '' : ' seul'}`}>
        <button type="button" className="btn" onClick={() => ecrire(m)}><Picto n="bulle" />Écrire dans Diémé Kunda</button>
        {voitFromager && <button type="button" className="btn o" onClick={() => setFromager(true)}><Picto n="fromager" />Son fromager</button>}
      </div>
      <section aria-labelledby="fm-partage">
        <h2 className="es-lab" id="fm-partage">{m.prenom ? `Ce ${que(m.prenom)} partage` : 'Ce que ce membre partage'}</h2>
        <dl className="infos carte-blanche">
          {(m.ville || m.departement) && <div><dt>Habite</dt><dd>{[m.ville, m.departement && m.departement !== '99' ? nomDepartement(m.departement) : null].filter(Boolean).join(', ')}</dd></div>}
          {(m.village || m.village2) && <div><dt>Village</dt><dd>{m.village && m.village2 && m.village2 !== m.village ? `${m.village} et ${m.village2}` : (m.village || m.village2)}</dd></div>}
          {m.metier && <div><dt>Métier</dt><dd>{m.metier}</dd></div>}
          {(m.competences?.length ?? 0) > 0 && <div><dt>Sait faire</dt><dd>{(m.competences ?? []).map((c) => refs.competences.find((x) => x.code === c)?.libelle ?? c).join(', ')}</dd></div>}
          {(m.langues?.length ?? 0) > 0 && <div><dt>Parle</dt><dd>{(m.langues ?? []).map((l) => refs.langues.find((x) => x.code === l)?.libelle ?? l).join(', ')}</dd></div>}
          {m.precisions && <div><dt>En plus</dt><dd>{m.precisions}</dd></div>}
        </dl>
        {m.telephone && <p className="fa-tel">Écrivez-lui d’abord ici (« Écrire dans Diémé Kunda ») : la conversation reste dans la famille. {m.prenom ?? 'Ce membre'} a aussi choisi de montrer son numéro : <a className="lien" href={telHref(m.telephone, paysProbable(m))}>Appeler le {telLisible(m.telephone, paysProbable(m))}</a>{lienWhatsapp(m.telephone, paysProbable(m)) && <> · <a className="lien" target="_blank" rel="noopener noreferrer" href={lienWhatsapp(m.telephone, paysProbable(m))}>WhatsApp<span className="sr"> (nouvel onglet)</span></a></>}</p>}
        {email && <p className="fa-tel">{m.prenom ?? 'Ce membre'} a choisi de montrer son e-mail : <a className="lien" href={`mailto:${email}`}>{email}</a></p>}
      </section>
      {voitFromager && m.personne_id && <MiniFromager personne={m.personne_id} nom={nom} ouvrirTout={() => setFromager(true)} />}
      <p className="note-discrete"><Picto n="cadenas" /><span>Adresse et date de naissance ne sont jamais affichées ; le téléphone et l’e-mail, seulement si la personne l’a choisi. Écrivez dans l’appli : c’est le plus simple.</span></p>
    </div>
  );
}
