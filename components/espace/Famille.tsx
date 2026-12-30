'use client';
/** Famille : mon foyer et mon fromager, répertoire, côté mère, compléter ma fiche, mes informations, partage avec les pôles. */
import { paysProbable, telLisible } from '@/lib/telephone';
import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import Famille from '@/components/famille/Famille';
import dynamic from 'next/dynamic';
// Vague 5 (P17-5) : le fromager (Arbre et ses modules) n'est chargé qu'au toucher de « Fromager », pas avec la liste
const Arbre = dynamic(() => import('@/components/famille/Arbre'), { ssr: false, loading: () => <p className="muted" role="status">Nous dessinons votre fromager…</p> });
import Repertoire from '@/components/famille/Repertoire';
import ChoixVillage from '@/components/ChoixVillage';
import RechercheSaisie, { fonctionAbsente, noterSiHorsListe, proposerVillage, type Lieu } from '@/components/saisie/Recherche';
import { ChampAdresse } from '@/components/saisie/Suggestions';
import ChoixPays from '@/components/saisie/ChoixPays';
import { ACTIVITES, Champ, LOGEMENTS, Tuiles, estMineurDate, messageErreur, type Fiche as FicheFamille, type Personne } from '@/components/famille/commun';
import { lienAffiche, fmtDate } from '@/lib/donnees';
import BoutonCarte from '@/components/carte/BoutonCarte';
import type { Aller, Lignee, R } from './base';

/* ================================================================ Ma famille, répertoire */
export function OngletFamille({ p, ouvrir, aller }: { p: R; ouvrir?: string | null; aller: Aller }) {
  const [vue, setVue] = useState<'liste' | 'fromager'>('liste');
  // « Voir son fromager » depuis la fiche d'un proche : le fromager s'ouvre sur lui
  const [centre, setCentre] = useState<{ id: string; nom: string } | null>(null);
  return (
    <div className="es-pile">
      <div className="es-titre es-titre-l"><h2>Ma famille</h2>
        <div className="puces" role="group" aria-label="Affichage">
          <button type="button" className="puce-choix" aria-pressed={vue === 'liste'} onClick={() => setVue('liste')}>Liste</button>
          <button type="button" className="puce-choix" aria-pressed={vue === 'fromager'} onClick={() => { setCentre(null); setVue('fromager'); }}>Fromager</button>
        </div></div>
      {vue === 'liste' ? <Famille profil={p} ouvrir={ouvrir} voirFromager={(x) => { setCentre(x); setVue('fromager'); }} />
        : <Arbre key={centre?.id ?? 'moi'} depart={centre} onMembre={(x, nom) => aller('repertoire', { personne: { id: x.id, nom } })} />}
    </div>
  );
}

export function OngletRepertoire({ valide, aller, personne }: { valide: boolean; aller: Aller; personne?: { id: string; nom: string } }) {
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Répertoire de la famille</h2>
        <p>Les membres majeurs qui ont accepté d’apparaître au répertoire. Touchez un nom pour voir sa fiche, son fromager et lui écrire.</p></div>
      <Repertoire porteCarte={valide} ouvrirPersonne={personne ?? null} />
      {!valide && <div className="es-actions"><BoutonCarte aller={aller} /></div>}
    </div>
  );
}

/* ================================================================ Compléter ma fiche (accueil) — jamais bloquant */
type Action = { t: string; f: () => void };
export function CompleterFiche({ p, aller }: { p: R; aller: Aller }) {
  const sb = createClient();
  const [fam, setFam] = useState<FicheFamille | null | undefined>(undefined);
  useEffect(() => {
    sb.rpc('ma_fiche_famille').then(({ data, error }) => setFam(error ? null : (data as FicheFamille)));
  }, [sb]);
  if (fam === undefined) return null;
  const mineur = estMineurDate(p.date_naissance);
  const pts: { ok: boolean; a?: Action }[] = [];
  const moi = (ok: boolean, t: string) => pts.push({ ok, a: { t, f: () => aller('fiche', { completer: true }) } });
  const famille = (ok: boolean, t: string, ouvrir: string) => pts.push({ ok, a: mineur ? undefined : { t, f: () => aller('famille', { ouvrir }) } });
  // Moi
  moi(!!p.activite, 'Indiquer votre situation (activité, retraite…)');
  moi(!!(p.village_id || p.village), 'Indiquer votre village');
  pts.push({ ok: !!p.consentement_poles_le, a: { t: 'Permettre aux pôles de vous aider', f: () => aller('fiche', { partage: true }) } });
  // Mes proches principaux
  if (fam) {
    const pere = fam.parents.find((x) => x.sexe === 'M');
    const mere = fam.parents.find((x) => x.sexe === 'F');
    const vivant = (x: Personne) => !x.decede && x.niveau !== 'masque' && !x.est_membre && x.modifiable !== false;
    const gere = (x: Personne) => x.niveau !== 'masque' && !x.est_membre && x.modifiable !== false;
    famille(!!mere, 'Ajouter votre mère', 'mere');
    if (mere && gere(mere)) famille(!!mere.nom, 'Ajouter le nom de jeune fille de votre mère', mere.id);
    if (mere && vivant(mere)) famille(!!mere.activite, 'Ajouter la situation de votre mère', mere.id);
    famille(!!pere, 'Ajouter votre père', 'pere');
    if (pere && gere(pere)) famille(!!pere.village_id, 'Ajouter le village de votre père', pere.id);
    if (pere && vivant(pere)) famille(!!pere.activite, 'Ajouter la situation de votre père', pere.id);
    fam.conjoints.filter(vivant).forEach((c) => {
      const qui = c.sexe === 'F' ? 'votre conjointe' : 'votre conjoint';
      famille(!!c.activite, `Ajouter la situation de ${qui}`, c.id);
      // famille_proches (28/12) : plus de relance pour le téléphone d'un proche (seulement avec son accord)
    });
    fam.enfants.filter(vivant).forEach((e) => {
      const nom = e.prenom || 'votre enfant';
      if (e.mineur) famille(!!(e.classe || e.activite), `Ajouter la scolarité de ${nom}`, e.id);
      else famille(!!e.activite, `Ajouter la situation de ${nom}`, e.id);
    });
  }
  const faits = pts.filter((x) => x.ok).length;
  const pct = pts.length ? Math.round((faits / pts.length) * 100) : 100;
  const suite = pts.filter((x) => !x.ok && x.a).slice(0, 3).map((x) => x.a!);
  if (pct >= 100 || !suite.length) return null;
  return (
    <section className="es-completer" aria-labelledby="t-completer">
      <div className="es-completer-tete">
        <div><span className="es-lab" id="t-completer" style={{ margin: 0 }}>Compléter ma fiche</span>
          <b>Votre fiche est remplie à {pct} %</b></div>
        <div className="es-jauge" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Fiche remplie">
          <i style={{ width: `${pct}%` }} /></div>
      </div>
      <p style={{ margin: 0 }} className="muted">Rien n’est obligatoire. Chaque information aide la maison à mieux accompagner votre famille, et vos proches retrouveront leur fiche déjà remplie le jour où ils s’inscriront.</p>
      <ul className="es-a-faire">
        {suite.map((a) => (
          <li key={a.t}><b>{a.t}</b><button className="btn o sm" style={{ justifySelf: 'start' }} onClick={a.f}>Compléter</button></li>))}
      </ul>
    </section>
  );
}

/* ================================================================ Mes oncles (côté mère, « Assempoul ») */
type Oncle = { id: string; prenom: string | null; nom: string | null; ville: string | null; village: string | null; metier: string | null };
export function OngletOncles({ valide, aller }: { valide: boolean; aller: Aller }) {
  const sb = createClient();
  const [lignee, setLignee] = useState<Lignee | null | undefined>(undefined);
  const [liste, setListe] = useState<Oncle[] | null>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  useEffect(() => {
    sb.rpc('ma_lignee').then(({ data }) => setLignee((data as Lignee) ?? null));
  }, [sb]);
  useEffect(() => {
    if (!lignee?.cote_mere || !valide) return;
    sb.rpc('mes_oncles').then(({ data, error }) => { if (error) setErr(messageErreur(error)); else setListe((data ?? []) as Oncle[]); });
  }, [sb, lignee?.cote_mere, valide]);
  const ecrire = async (m: Oncle) => {
    setInfo(''); setErr('');
    const { data, error } = await sb.rpc('ouvrir_conversation', { autre: m.id });
    if (error) return setErr(messageErreur(error));
    window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: data, avec: `${m.prenom ?? ''} ${m.nom ?? ''}`.trim() } }));
    setInfo(`Conversation ouverte avec ${m.prenom ?? 'ce membre'} : retrouvez-la dans vos messages.`);
  };
  const nom = lignee?.cote_mere;
  return (
    <div className="es-pile">
      <div className="es-titre">{nom && <p className="fa-lignee" style={{ margin: 0 }}>{lignee?.kunda || 'Diémé Kunda'} · Assempoul {nom}</p>}<h2>{nom ? `Côté mère : vous êtes Assempoul ${nom}` : 'Mes oncles, côté mère'}</h2>
        {nom && <p>Chez les Diola, la famille de votre mère vous protège et vous aide ; vous lui devez respect et présence, notamment aux funérailles. Tous les {nom} sont vos oncles et tantes, quel que soit leur âge.</p>}      </div>
      {lignee === undefined ? <p className="muted" aria-live="polite">…</p> : !nom ? (
        <div className="panneau" style={{ display: 'grid', gap: 12 }}>
          <h3>Ajoutez votre mère avec son nom de naissance</h3>
          <p style={{ margin: 0 }}>Votre côté mère vient du nom de jeune fille de votre mère. Ajoutez-la dans « Ma famille », avec son nom de naissance : nous retrouverons ses frères, ses sœurs et toute sa famille parmi les membres.</p>
          <button className="btn" style={{ justifySelf: 'start' }} onClick={() => aller('famille', { ouvrir: 'mere' })}>Ajouter ma mère</button>
        </div>
      ) : !valide ? (
        <div className="panneau" style={{ display: 'grid', gap: 12 }}>
          <p style={{ margin: 0 }}>La liste des {nom} membres de la maison s’ouvre avec la carte (30 € par an), comme le répertoire.</p>
          <BoutonCarte aller={aller} className="btn o" style={{ justifySelf: 'start' }} />
        </div>
      ) : (<>
        {info && <p className="succes" role="status">{info}</p>}
        {err && <p className="erreur" role="alert">{err}</p>}
        {liste === null ? <p className="muted">Recherche des {nom}…</p> : liste.length ? (
          <div className="fa-membres">
            {liste.map((m, i) => (
              <article className="fa-membre-carte" key={m.id} style={{ ['--i' as any]: i }}>
                <span className="fa-initiales" aria-hidden="true">{((m.prenom?.[0] ?? '') + (m.nom?.[0] ?? '')).toUpperCase() || '·'}</span>
                <b>{[m.prenom, m.nom].filter(Boolean).join(' ')}</b>
                <p>{[m.ville, m.village].filter(Boolean).join(' · ')}</p>
                <p>{m.metier}</p>
                <div className="fa-boutons"><button className="btn o sm" onClick={() => ecrire(m)}>Écrire</button></div>
              </article>))}
          </div>
        ) : (
          <div className="es-vide"><p>Aucun {nom} n’apparaît encore dans le répertoire. La liste grandit au fil des inscriptions : parlez de la maison autour de vous.</p></div>
        )}
        <p className="small" style={{ margin: 0 }}>N’apparaissent ici que les membres majeurs porteurs de la carte : chaque membre adulte est au répertoire.</p>
      </>)}
    </div>
  );
}

/* ================================================================ Ma fiche : compléter ce qui ne se demande pas à l’inscription */
function CompleterMoi({ p, sexe, recharger, ouvert, adresse, setAdresse }: { p: R; sexe?: string | null; recharger: () => Promise<void>; ouvert: boolean;
  adresse: Adresse | null | 'absente' | undefined; setAdresse: (a: Adresse | null) => void }) {
  const sb = createClient();
  const femme = sexe === 'F';
  const voirNomUsage = sexe !== 'M';
  const [f, setF] = useState({
    activite: (p.activite ?? '') as string, metier: p.metier ?? '', logement: (p.logement ?? '') as string,
    nom_usage: p.nom_usage ?? '', village2: p.village2 ?? '', village2_type: (p.village2_type ?? '') as string,
    formation: (p.formation ?? '') as string,
  });
  const majeur = !estMineurDate(p.date_naissance);
  const [etat, setEtat] = useState<'' | 'envoi' | 'ok'>('');
  const [err, setErr] = useState('');
  const [village2Lieu, setVillage2Lieu] = useState<{ id: number | null; lieu?: Lieu | null }>({ id: null });
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (ouvert) setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }, [ouvert]);
  const maj = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setEtat(''); };
  const enregistrer = async () => {
    setErr(''); setEtat('envoi');
    const v2 = f.village2.trim();
    const champs: R = {
      activite: f.activite || null, logement: f.logement || null,
      village2: v2 || null, village2_type: v2 ? (f.village2_type || 'autre') : null,
    };
    if (['en_activite', 'retraite', 'recherche_emploi', 'autre'].includes(f.activite)) champs.metier = f.metier.trim() || null;
    if (voirNomUsage) champs.nom_usage = f.nom_usage.trim() || null;
    // diplôme ou formation : envoyé seulement s'il change (une base sans la colonne n'est pas gênée) ; jamais dans « Listes à enrichir »
    if (majeur && f.formation.trim() !== (p.formation ?? '')) champs.formation = f.formation.trim() || null;
    // Village nouveau avec son lieu : proposé d'abord (la fiche le retrouve ensuite, avec son pays)
    if (v2 && !village2Lieu.id && village2Lieu.lieu && v2 !== (p.village2 ?? '')) await proposerVillage(v2, village2Lieu.lieu);
    const { error } = await sb.from('profils').update(champs).eq('id', p.id);
    if (!error && champs.metier && champs.metier !== (p.metier ?? '')) noterSiHorsListe('metier', champs.metier);
    if (error) { setEtat(''); return setErr(messageErreur(error)); }
    setEtat('ok'); await recharger();
  };
  const voirMetier = ['en_activite', 'retraite', 'recherche_emploi', 'autre'].includes(f.activite);
  return (
    <details className="panneau es-completer-moi" open={ouvert || undefined} ref={ref} id="completer">
      <summary><b>Compléter ma fiche</b><span>Situation, diplôme, logement, adresse postale, village complémentaire{voirNomUsage ? ', nom d’épouse' : ''}. Tout est facultatif.</span></summary>
      <div style={{ display: 'grid', gap: 20, marginTop: 14 }}>
        {voirNomUsage && (
          <Champ label={femme ? 'Mon nom d’épouse' : 'Mon nom d’épouse (pour une femme mariée)'} facultatif aide="Votre nom de naissance reste votre nom dans la maison.">
            <input className="input" maxLength={80} value={f.nom_usage} onChange={(e) => maj('nom_usage', e.target.value)} />
          </Champ>)}
        <Champ label="Aujourd’hui, je suis" facultatif aide="Pour vous proposer la bonne aide au bon moment : retraite, emploi, démarches (pôles Juridique, Solidarité, Entrepreneuriat).">
          <Tuiles petites label="Ma situation" valeur={f.activite} onChange={(v) => maj('activite', f.activite === v ? '' : v)}
            options={ACTIVITES.map(([v, t]) => ({ v, t }))} />
        </Champ>
        {voirMetier && (
          <Champ label={f.activite === 'retraite' ? (femme ? 'Retraitée de quel métier ?' : 'Retraité de quel métier ?') : 'Mon métier'} facultatif>
            <RechercheSaisie type="metier" label="Mon métier" valeur={f.metier} maxLength={80} onChange={(v) => maj('metier', v)} />
          </Champ>)}
        {majeur && (
          <Champ label="Mon diplôme ou ma formation" facultatif aide="Vu seulement par vous et par les pôles Éducation & Jeunesse et Entrepreneuriat, pour vous proposer formations, stages et offres. Jamais dans le répertoire.">
            <RechercheSaisie type="formation" label="Mon diplôme ou ma formation" valeur={f.formation} maxLength={160} onChange={(v) => maj('formation', v)}
              placeholder="Par exemple : CAP cuisine, BTS MCO, licence de droit" />
          </Champ>)}
        <Champ label="Mon logement" facultatif aide="Sert au pôle Juridique & Protection des familles (assurances, succession, logement). Jamais montré aux autres membres.">
          <Tuiles petites label="Mon logement" valeur={f.logement} onChange={(v) => maj('logement', f.logement === v ? '' : v)}
            options={LOGEMENTS.map(([v, t]) => ({ v, t }))} />
        </Champ>
        {majeur && adresse !== undefined && adresse !== 'absente' && <BlocAdressePostale adresse={adresse} onChange={setAdresse} />}
        <ChoixVillage valeur={f.village2} label="Mon village complémentaire (facultatif)" aide="Par exemple le village de votre mère. Il sert au pôle Culture & Patrimoine et au pôle Village & Développement."
          onChange={(nom, id, lieu) => { maj('village2', nom); setVillage2Lieu({ id, lieu }); }} />
        {f.village2.trim() && (
          <Champ label="Ce village est">
            <Tuiles petites label="Type du village" valeur={f.village2_type} onChange={(v) => maj('village2_type', f.village2_type === v ? '' : v)}
              options={[{ v: 'maternel', t: 'Celui de ma mère' }, ...(femme || p.lien === 'mariage' ? [{ v: 'origine', t: 'Mon village d’origine' }] : []), { v: 'autre', t: 'Autre' }]} />
          </Champ>)}
        {err && <p className="erreur" role="alert">{err}</p>}
        {etat === 'ok' && <p className="succes" role="status">✓ Enregistré</p>}
        <button className="btn" style={{ justifySelf: 'start' }} disabled={etat === 'envoi'} onClick={enregistrer}>{etat === 'envoi' ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </details>
  );
}

/* ================================================================ Ma fiche */
const DISPOS: Record<string, string> = { soir_semaine: 'Les soirs de semaine', weekend: 'Le week-end', vacances: 'Pendant les vacances', ponctuel: 'De temps en temps', a_distance: 'À distance' };
const APPORTS: Record<string, string> = { temps: 'Du temps', competence: 'Une compétence', trajet: 'Des trajets en voiture', materiel: 'Du matériel', don: 'Un don', reseau: 'Mon réseau', stage: 'Accueillir un jeune en stage ou en emploi' };

export function Fiche({ p, lignee, recharger, completer, partage }: { p: R; lignee: Lignee | null; recharger: () => Promise<void>; completer: boolean; partage?: boolean }) {
  const sb = createClient();
  const [sexe, setSexe] = useState<string | null>(null);
  const [montrerMere, setMontrerMere] = useState<boolean>(p.afficher_cote_mere !== false);
  const [errMere, setErrMere] = useState('');
  useEffect(() => { sb.rpc('ma_fiche_famille').then(({ data }) => setSexe((data as FicheFamille | null)?.moi?.sexe ?? null)); }, [sb]);
  useEffect(() => { setMontrerMere(p.afficher_cote_mere !== false); }, [p.afficher_cote_mere]);
  const basculerMere = async () => {
    const v = !montrerMere; setMontrerMere(v); setErrMere('');
    const { error } = await sb.from('profils').update({ afficher_cote_mere: v }).eq('id', p.id);
    if (error) { setMontrerMere(!v); return setErrMere(messageErreur(error)); }
    await recharger();
  };
  const [montrerTel, setMontrerTel] = useState<boolean>(!!p.telephone_visible);
  const [errTel, setErrTel] = useState('');
  const basculerTel = async () => {
    const v = !montrerTel; setMontrerTel(v); setErrTel('');
    const { error } = await sb.from('profils').update({ telephone_visible: v }).eq('id', p.id);
    if (error) { setMontrerTel(!v); return setErrTel(messageErreur(error)); }
    await recharger();
  };
  // Adresse postale (adresse_postale.sql) : lue par sa fonction, jamais par la table ; 'absente' : base sans la fonction
  const [adresse, setAdresse] = useState<Adresse | null | 'absente' | undefined>(undefined);
  useEffect(() => {
    sb.rpc('mon_adresse_postale').then(({ data, error }) => setAdresse(error ? (fonctionAbsente(error) ? 'absente' : null) : ((data as Adresse | null) ?? null)));
  }, [sb]);
  const [langues, setLangues] = useState<Record<string, string>>({});
  const [comp, setComp] = useState<Record<string, string>>({});
  const [village, setVillage] = useState<string | null>(null);
  useEffect(() => {
    sb.from('ref_langues').select('code,libelle').then(({ data }) => setLangues(Object.fromEntries((data ?? []).map((x: R) => [x.code, x.libelle]))));
    sb.from('ref_competences').select('code,libelle').then(({ data }) => setComp(Object.fromEntries((data ?? []).map((x: R) => [x.code, x.libelle]))));
    if (p.village_id) sb.from('villages').select('nom').eq('id', p.village_id).maybeSingle().then(({ data }) => setVillage(data?.nom ?? null));
  }, [sb, p.village_id]);
  const liste = (codes: string[] | null | undefined, m: Record<string, string>, ancien?: string | null) =>
    codes?.length ? codes.map((c) => m[c] ?? c).join(', ') : ancien || '';
  const oui = (b: boolean) => (b ? 'Oui' : 'Non');
  const blocs: [string, [string, any][]][] = [
    ['Mes coordonnées', [['Numéro de membre', p.numero_membre], ['Nom', `${p.prenom ?? ''} ${p.nom ?? ''}`], ['Nom d’épouse', p.nom_usage], ['E-mail', p.email], ['Téléphone', p.telephone],
      ['Date de naissance', p.date_naissance && fmtDate(p.date_naissance, { dateStyle: 'long' })], ['Ville', [p.ville, p.departement && `(${p.departement})`, p.pays].filter(Boolean).join(' ')]]],
    ['Mes racines', [['Lien avec la maison', lienAffiche(p.lien)], ['Village d’origine', village || p.village],
      ['Village complémentaire', p.village2 && `${p.village2}${p.village2_type ? ` (${{ maternel: 'celui de ma mère', origine: 'mon village d’origine', alliance: 'autre', autre: 'autre' }[p.village2_type as string] ?? ''})` : ''}`],
      ['Présenté par', p.parrain]]],
    ['Ma situation', [['Aujourd’hui', ACTIVITES.find(([k]) => k === p.activite)?.[1]], ['Logement', LOGEMENTS.find(([k]) => k === p.logement)?.[1]],
      ['Adresse postale', adresse && adresse !== 'absente' ? texteAdresse(adresse) : null]]],
    ['Ce que j’apporte', [['Langues', liste(p.langues_codes, langues, p.langues)], ['Métier', p.metier], ['Diplôme ou formation', p.formation], ['Compétences', liste(p.competences_codes, comp, p.competences)],
      ['Disponibilités', liste(p.disponibilites_codes, DISPOS, p.disponibilites)], ['Je peux apporter', liste(p.apport_codes, APPORTS, p.apport)]]],
    ['Mes choix', [['Dans le répertoire des membres', estMineurDate(p.date_naissance) ? 'Non (mineur : visible de ma famille seulement)' : 'Oui, comme chaque membre adulte'], ['Photos et vidéos', oui(p.consentement_image)], ['Nouvelles par e-mail', oui(p.consentement_nouvelles)],
      ['Partage avec les pôles', p.consentement_poles_le ? `Oui, depuis le ${fmtDate(p.consentement_poles_le, { dateStyle: 'long' })}` : 'Non'],
      ['Charte signée le', p.charte_signee_le && fmtDate(p.charte_signee_le, { dateStyle: 'long' })]]],
  ];
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Mes informations</h2><p>Ce que la maison sait de vous. Vous pouvez tout modifier, à tout moment.</p></div>
      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Ma lignée</span>
        <b>{lignee?.cote_mere ? `${lignee.kunda || 'Diémé Kunda'} · Assempoul ${lignee.cote_mere}` : (lignee?.kunda || 'Diémé Kunda')}</b>
        {lignee?.cote_mere ? (<>
          <label className="coche"><input type="checkbox" role="switch" checked={montrerMere} onChange={basculerMere} />
            <span>Afficher mon côté mère (Assempoul {lignee.cote_mere}) dans le répertoire et sur ma carte</span></label>
          {errMere && <p className="erreur" role="alert">{errMere}</p>}
        </>) : lignee ? (
          <p className="muted" style={{ margin: 0 }}>Votre côté mère vient du nom de jeune fille de votre mère : ajoutez-la dans « Ma famille ».</p>
        ) : null}
      </div>
      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Connexion</span>
        <p style={{ margin: 0 }}>{p.mot_de_passe_le ? 'Vous avez un mot de passe. Vous pouvez le changer quand vous voulez.' : 'Vous n’avez pas encore de mot de passe : vous entrez avec un code reçu par e-mail.'}</p>
        <a className="btn o" style={{ justifySelf: 'start' }} href="/mot-de-passe">{p.mot_de_passe_le ? 'Changer mon mot de passe' : 'Créer mon mot de passe'}</a>
      </div>
      <div className="panneau es-lignee">
        <span className="es-lab" style={{ margin: 0 }}>Ce que les autres membres voient</span>
        <p style={{ margin: 0 }}>Par défaut, vos coordonnées et celles de vos proches restent entre vous et votre foyer. Vous pouvez choisir de partager votre téléphone avec les membres du répertoire.</p>
        <label className="coche"><input type="checkbox" role="switch" checked={montrerTel} onChange={basculerTel} disabled={!p.telephone} />
          <span>{p.telephone ? `Montrer mon téléphone (${telLisible(p.telephone, paysProbable(p))}) dans le répertoire` : 'Ajoutez d’abord votre téléphone pour pouvoir le partager'}</span></label>
        {errTel && <p className="erreur" role="alert">{errTel}</p>}
      </div>
      <PartagePoles p={p} recharger={recharger} miseEnAvant={!!partage} />
      <a className="btn xl" style={{ justifySelf: 'start' }} href="/bienvenue?modifier=1">Modifier ma fiche</a>
      <CompleterMoi key={sexe ?? "?"} p={p} sexe={sexe} recharger={recharger} ouvert={completer} adresse={adresse} setAdresse={setAdresse} />
      <div className="es-fiche">
        {blocs.map(([t, lignes]) => (
          <div className="panneau" key={t}><h3>{t}</h3>
            {lignes.filter(([, v]) => v).map(([k, v]) => <div className="es-ligne" key={k}><span>{k}</span><div>{v}</div></div>)}
            {!lignes.some(([, v]) => v) && <p className="muted" style={{ margin: 0 }}>Rien pour l’instant.</p>}
          </div>))}
      </div>
      {p.charte_signature && <div className="panneau" style={{ display: 'grid', gap: 10 }}><h3>Ma signature de la charte</h3>
        <img src={p.charte_signature} alt="Ma signature de la charte" style={{ maxWidth: 320, background: '#fff', borderRadius: 12, border: '1px solid var(--line)' }} /></div>}
      <p className="muted" style={{ margin: 0 }}>Votre foyer, vos parents et vos enfants se trouvent dans <b>Ma famille</b>.</p>
    </div>
  );
}

/* ---------------------------------------------------------------- Partage avec les pôles (accord de la famille, modifiable à tout moment) */
const TEXTE_ACCORD_POLES = 'J’accepte que les pôles concernés voient ce qui est utile pour aider ma famille (scolarité des enfants, situation des aînés, recherche d’emploi…). Les noms ne sont visibles que par le responsable et l’adjoint du pôle.';
function PartagePoles({ p, recharger, miseEnAvant }: { p: R; recharger: () => Promise<void>; miseEnAvant: boolean }) {
  const sb = createClient();
  const ref = useRef<HTMLDivElement>(null);
  const [accord, setAccord] = useState<boolean>(!!p.consentement_poles_le);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => { setAccord(!!p.consentement_poles_le); }, [p.consentement_poles_le]);
  useEffect(() => { if (miseEnAvant) ref.current?.scrollIntoView({ block: 'center' }); }, [miseEnAvant]);
  const basculer = async () => {
    const v = !accord; setAccord(v); setErr(''); setOk('');
    const { error } = await sb.from('profils').update({ consentement_poles_le: v ? new Date().toISOString() : null }).eq('id', p.id);
    if (error) { setAccord(!v); return setErr(messageErreur(error)); }
    setOk(v ? 'Merci. Les pôles pourront mieux accompagner votre famille.' : 'C’est noté : les pôles ne voient plus les informations de votre famille.');
    await recharger();
  };
  return (
    <div ref={ref} className="panneau es-lignee" style={miseEnAvant ? { borderColor: 'var(--bronze)' } : undefined}>
      <span className="es-lab" style={{ margin: 0 }}>Partage avec les pôles</span>
      <p style={{ margin: 0 }}>Chaque pôle (éducation, solidarité, emploi…) aide mieux quand il sait ce dont votre famille a besoin. C’est vous qui décidez, et vous pouvez changer d’avis à tout moment.</p>
      <label className="coche"><input type="checkbox" checked={accord} onChange={basculer} />
        <span>{TEXTE_ACCORD_POLES}</span></label>
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Adresse postale (décision du président, 29/12) */
// Adulte seulement. Accord explicite : case jamais pré-cochée, à recocher pour chaque modification. Retirer l'accord EFFACE l'adresse.
// Lue et écrite par des fonctions (mon_adresse_postale, enregistrer_mon_adresse, retirer_mon_adresse) : la table est fermée à l'API.
type Adresse = { adresse: string; complement?: string | null; code_postal?: string | null; ville: string; pays: string; accord_le?: string; modifiee_le?: string };
const TEXTE_ACCORD_ADRESSE = 'J’accepte que Diémé Kunda garde mon adresse postale pour m’écrire par courrier. Elle n’est jamais dans le répertoire ni montrée aux autres membres. Je peux retirer mon accord à tout moment : l’adresse est alors effacée.';
const texteAdresse = (a: Adresse) => [a.adresse, a.complement, [a.code_postal, a.ville].filter(Boolean).join(' '), a.pays && a.pays !== 'France' ? a.pays : ''].filter(Boolean).join(', ');
const vide = (a?: Adresse | null) => ({ adresse: a?.adresse ?? '', complement: a?.complement ?? '', code_postal: a?.code_postal ?? '', ville: a?.ville ?? '', pays: a?.pays ?? 'France' });

function BlocAdressePostale({ adresse, onChange }: { adresse: Adresse | null; onChange: (a: Adresse | null) => void }) {
  const sb = createClient();
  const [modifier, setModifier] = useState(false);
  const [accord, setAccord] = useState(false);
  const [f, setF] = useState(() => vide(adresse));
  const [envoi, setEnvoi] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const maj = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setOk(''); setErr(''); };
  const formulaire = !adresse || modifier;
  const enregistrer = async () => {
    setErr(''); setOk('');
    if (!accord) return setErr('Cochez d’abord la case d’accord.');
    if (!f.adresse.trim() || !f.ville.trim()) return setErr('Écrivez au moins le numéro, la rue et la ville.');
    setEnvoi(true);
    const { data, error } = await sb.rpc('enregistrer_mon_adresse', {
      p_adresse: f.adresse.trim(), p_complement: f.complement.trim() || null, p_code_postal: f.code_postal.trim() || null,
      p_ville: f.ville.trim(), p_pays: f.pays.trim() || 'France', p_accord: accord,
    });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    onChange(data as Adresse); setModifier(false); setAccord(false); setOk('✓ Adresse enregistrée.');
  };
  const retirer = async () => {
    setErr(''); setOk(''); setEnvoi(true);
    const { error } = await sb.rpc('retirer_mon_adresse');
    setEnvoi(false); setConfirmer(false);
    if (error) return setErr(messageErreur(error));
    onChange(null); setF(vide(null)); setModifier(false); setAccord(false); setOk('C’est fait : votre adresse postale est effacée.');
  };
  return (
    <fieldset className="es-adresse" style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 14, margin: 0, display: 'grid', gap: 12, minWidth: 0 }}>
      <legend style={{ padding: '0 6px' }}><b>Mon adresse postale</b><em className="fa-facultatif"> · facultatif</em></legend>
      <p className="small" style={{ margin: 0 }}>Seulement pour vous écrire par courrier : convocation à l’assemblée générale, reçu de don, faire-part. Seuls le gouvernement
        de la maison (bureau et responsables de pôle), le secrétariat, la trésorerie et la personne qui traite votre demande peuvent la lire, et chaque lecture est notée. Jamais dans le répertoire ni montrée aux autres membres.</p>
      {!formulaire && adresse && (<>
        <p style={{ margin: 0 }}><b>{texteAdresse(adresse)}</b>{adresse.accord_le && <><br /><span className="small muted">Accord donné le {fmtDate(adresse.accord_le, { dateStyle: 'long' })}</span></>}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn o sm" onClick={() => { setF(vide(adresse)); setModifier(true); setAccord(false); setOk(''); }}>Modifier</button>
          {!confirmer && <button type="button" className="lien" onClick={() => setConfirmer(true)}>Retirer mon accord</button>}
        </div>
        {confirmer && (
          <div role="group" aria-label="Retirer mon accord" style={{ display: 'grid', gap: 8 }}>
            <p style={{ margin: 0 }}>Votre adresse sera effacée tout de suite. La maison ne pourra plus vous écrire par courrier.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn danger sm" disabled={envoi} onClick={retirer}>{envoi ? 'Effacement…' : 'Oui, effacer mon adresse'}</button>
              <button type="button" className="lien" onClick={() => setConfirmer(false)}>Garder mon adresse</button>
            </div>
          </div>)}
      </>)}
      {formulaire && (<>
        <label className="coche"><input type="checkbox" checked={accord} onChange={(e) => { setAccord(e.target.checked); setErr(''); }} />
          <span>{TEXTE_ACCORD_ADRESSE}</span></label>
        {accord && (<>
          <ChampAdresse valeur={f.adresse} onChange={(v) => maj('adresse', v)} label="Numéro et rue" codePostal={f.code_postal} ville={f.ville}
            onCodePostal={(v) => maj('code_postal', v)} onVille={(v) => maj('ville', v)} />
          <label className="champ"><span>Complément (bâtiment, étage, chez…)</span>
            <input className="input" maxLength={120} value={f.complement} autoComplete="address-line2" onChange={(e) => maj('complement', e.target.value)} /></label>
          <div className="champ"><span>Pays</span><ChoixPays label="Pays de l’adresse" valeur={f.pays} onChange={(v) => maj('pays', v)} /></div>
        </>)}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn sm" disabled={envoi || !accord} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer mon adresse'}</button>
          {adresse && <button type="button" className="lien" onClick={() => { setModifier(false); setAccord(false); setErr(''); }}>Annuler</button>}
        </div>
      </>)}
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
    </fieldset>
  );
}
