'use client';
// Back-office : barre latérale sur ordinateur, barre du bas sur téléphone, mode Forum plein écran.
// Accès selon mes_acces() : bureau et administrateurs (tout + Pôles) · membres de pôle (Mon pôle + accueil) · bénévoles (accueil).
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { AdminCtx, COLONNES_PROFIL, Feuille, Ico, type Ctx, type PoleAcces, type R, type Vue } from '@/components/admin/outils';
import Poles, { MonPole } from '@/components/admin/Poles';
import Tableau from '@/components/admin/Tableau';
import Forum, { InscriptionSurPlace } from '@/components/admin/Forum';
import Finances from '@/components/admin/finances/Finances';
import Membres from '@/components/admin/Membres';
import Demandes from '@/components/admin/Demandes';
import Guides from '@/components/admin/Guides';
import Communication from '@/components/admin/Communication';
import Villages from '@/components/admin/Villages';
import Journal from '@/components/admin/Journal';
import Equipe from '@/components/admin/Equipe';
import MotsJoola from '@/components/admin/MotsJoola';
import FondsAvenir from '@/components/admin/FondsAvenir';
import OffresFamille from '@/components/admin/OffresFamille';
import DocumentsAdministratifs from '@/components/admin/DocumentsAdministratifs';
import Documents from '@/components/admin/Documents';
import { FeuilleEncaissement } from '@/components/admin/Encaissement';
import { effacerCarte } from '@/app/carte/cache';
import Notifications from '@/components/Notifications';
import { useATraiter } from '@/components/admin/ATraiter';
import './admin.css';
import './finances.css';

type Acces = { role?: string; gouvernement?: boolean; admin?: boolean; benevole?: boolean; intervenant?: boolean; consentement_poles?: boolean; poles?: PoleAcces[] };
type Niveau = 'gouv' | 'pole' | 'accueil';

// Navigation du gouvernement, rangée par usage
const GROUPES_GOUV: [string, [Vue, string, string][]][] = [
  ['Au quotidien', [['tableau', 'Tableau de bord', 'tableau'], ['forum', 'Accueil et scan', 'scan'], ['demandes', 'Demandes', 'demande']]],
  ['Les personnes', [['membres', 'Membres', 'carnet'], ['equipe', 'Équipe et rôles', 'equipe']]],
  ['La vie de la maison', [['communication', 'Annonces et événements', 'annonce'], ['poles', 'Pôles', 'pole'], ['guides', 'Guides d’accompagnement', 'guide'], ['documents', 'Documents', 'dossier'], ['offres', 'Offres de la famille', 'pole'], ['mots', 'Mots en joola', 'mots']]],
  ['Gestion', [['administratif', 'Documents administratifs', 'dossier'], ['finances', 'Finances', 'caisse'], ['avenir', 'Fonds d’avenir', 'caisse'], ['villages', 'Villages', 'maison'], ['journal', 'Journal', 'journal']]],
];
const NAV_GOUV: [Vue, string, string][] = GROUPES_GOUV.flatMap(([, l]) => l);
const BAS_GOUV: [Vue, string, string][] = [['tableau', 'Tableau', 'tableau'], ['forum', 'Scanner', 'scan'], ['membres', 'Membres', 'carnet'], ['finances', 'Finances', 'caisse']];

function navDe(niveau: Niveau, nbPoles: number, peutPointer: boolean, tresorerie: boolean, culture = false, dirige = false, commission = false, entrepreneur = false): [Vue, string, string][] {
  if (niveau === 'gouv') return NAV_GOUV;
  const n: [Vue, string, string][] = [];
  if (niveau === 'pole') n.push(['pole', nbPoles > 1 ? 'Mes pôles' : 'Mon pôle', 'pole'], ['guides', 'Guides d’accompagnement', 'guide']);
  if (niveau === 'pole') n.push(['documents', 'Documents', 'dossier']);
  if (niveau === 'pole' && culture) n.push(['mots', 'Mots en joola', 'mots']);
  if (niveau === 'pole' && entrepreneur) n.push(['offres', 'Offres de la famille', 'pole']);
  if (niveau === 'pole' && dirige) n.push(['equipe', 'Équipe et rôles', 'equipe']);
  if (tresorerie) n.push(['finances', 'Finances', 'caisse']);
  if (commission) n.push(['avenir', 'Fonds d’avenir', 'caisse']);
  if (peutPointer) n.push(['forum', 'Accueil et scan', 'scan']);
  return n;
}
const vueDepart = (niveau: Niveau): Vue => (niveau === 'gouv' ? 'tableau' : niveau === 'pole' ? 'pole' : 'forum');

// #vue/paramètre (le paramètre peut contenir « / » : #poles/education/<demande>)
function lireHash(nav: [Vue, string, string][], depart: Vue): [Vue, string | undefined] {
  const [h, ...reste] = decodeURIComponent(location.hash.slice(1)).split('/');
  let v = h;
  if (v === 'caisse') { v = 'finances'; if (reste[0] === 'depot' || reste[0] === 'cloture') reste[0] = 'depots'; } // anciens liens « Caisse »
  if (v === 'pole' && !nav.some(([k]) => k === 'pole') && nav.some(([k]) => k === 'poles')) v = 'poles'; // lien « Mes pôles » de l'espace, ouvert par le bureau
  if (v === 'poles' && !nav.some(([k]) => k === 'poles') && nav.some(([k]) => k === 'pole')) v = 'pole'; // lien d'une notification (#poles/<pôle>/…) ouvert par un membre du pôle
  return [(nav.some(([k]) => k === v) ? v : depart) as Vue, reste.join('/') || undefined];
}

export default function Admin() {
  const sb = createClient();
  const router = useRouter();
  const [moi, setMoi] = useState<R | null>(null);
  const [acces, setAcces] = useState<Acces | null>(null);
  const [niveau, setNiveau] = useState<'?' | Niveau | 'non'>('?');
  const [membres, setMembres] = useState<R[]>([]);
  const [vue, setVue] = useState<Vue>('tableau');
  const [param, setParam] = useState<string | undefined>();
  const [plus, setPlus] = useState(false);
  const [enLigne, setEnLigne] = useState(true);
  const [enc, setEnc] = useState<{ ouverte: boolean; membre: R | null }>({ ouverte: false, membre: null });
  const [insc, setInsc] = useState<{ ouverte: boolean; ev?: string }>({ ouverte: false });

  // Accès : mes_acces() décide (bureau, membre de pôle, bénévole) ; sans rien de tout cela, retour à l'espace membre
  useEffect(() => {
    (async () => {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) { router.replace('/connexion'); return; }
      const [{ data }, { data: a, error: ea }] = await Promise.all([
        sb.from('profils').select(COLONNES_PROFIL).eq('id', u.user.id).single(),
        sb.rpc('mes_acces'),
      ]);
      if (!data) { router.replace('/espace'); return; }
      const p = data as R;
      // Repli si mes_acces() ne répond pas : le rôle de la fiche suffit pour le bureau
      const ac: Acces = !ea && a ? (a as Acces) : { role: p.role, gouvernement: p.role === 'gouvernement' || p.role === 'admin', admin: p.role === 'admin', benevole: !!p.benevole, poles: [] };
      setMoi(p); setAcces(ac);
      if (ac.gouvernement) setNiveau('gouv');
      else if (ac.poles?.length) setNiveau('pole');
      else if (ac.benevole) setNiveau('accueil');
      else { setNiveau('non'); router.replace('/espace'); }
    })();
  }, [sb, router]);

  // Notifications en attente (nouvelle activité, sollicitations) : envoyées dès que l'équipe ouvre l'outil, puis toutes les 2 minutes
  const poles = useMemo(() => acces?.poles ?? [], [acces]);
  // Scanner : la base (peut_pointer) l'ouvre au bureau, aux bénévoles et à tout membre d'un pôle
  const peutPointer = !!(acces?.gouvernement || acces?.benevole || poles.length > 0);
  // Trésorerie (est_tresorerie en base) : le bureau, ou un membre du pôle Finances hors jeune relève
  const tresorerie = !!(acces?.gouvernement || poles.some((p) => p.id === 'finances' && p.fonction !== 'jeune_releve'));
  // Pôle Culture (hors jeune de la relève) : gère les mots en joola ; responsable ou adjoint : compose son équipe
  const culture = poles.some((p) => p.id === 'culture' && p.fonction !== 'jeune_releve');
  const entrepreneur = poles.some((p) => p.id === 'entrepreneuriat' && p.fonction !== 'jeune_releve');
  const dirige = poles.some((p) => p.fonction === 'responsable' || p.fonction === 'adjoint');
  // Commission du fonds d'avenir : bureau, trésorerie, et la personne qui dirige le pôle Juridique
  const commission = tresorerie || poles.some((p) => p.id === 'juridique' && (p.fonction === 'responsable' || p.fonction === 'adjoint'));
  const nav = useMemo(() => (niveau === '?' || niveau === 'non' ? [] : navDe(niveau, poles.length, peutPointer, tresorerie, culture, dirige, commission, entrepreneur)), [niveau, poles.length, peutPointer, tresorerie, culture, dirige, commission, entrepreneur]);
  const depart: Vue = niveau === '?' || niveau === 'non' ? 'tableau' : vueDepart(niveau);
  // Compteur « À traiter » (mes_a_traiter) dans la navigation : sur « Tableau de bord » (bureau) ou « Mon pôle »
  const { lignes: lignesAT } = useATraiter(niveau === 'gouv' || niveau === 'pole');
  const nbAT = lignesAT?.length ?? 0;
  const vueAT: Vue = niveau === 'gouv' ? 'tableau' : 'pole';
  const compteAT = (k: Vue) => (k === vueAT && nbAT > 0
    ? <span className="ad-compte nt-compte">{nbAT}<span className="sr"> à traiter</span></span> : null);
  const compteBas = (k: Vue) => (k === vueAT && nbAT > 0
    ? <span className="nt-bas-compte">{nbAT > 99 ? '99+' : nbAT}<span className="sr"> à traiter</span></span> : null);

  const rechargerMembres = useCallback(async () => {
    const { data } = await sb.from('profils').select(COLONNES_PROFIL).order('nom');
    if (data) setMembres(data as R[]);
  }, [sb]);
  useEffect(() => { if (niveau === 'gouv' || tresorerie) rechargerMembres(); }, [niveau, tresorerie, rechargerMembres]);

  // Navigation par l'adresse (#membres/<id>) : le bouton Retour du téléphone fonctionne
  useEffect(() => {
    if (!nav.length) return;
    const lire = () => { const [v, p] = lireHash(nav, depart); setVue(v); setParam(p); };
    lire(); window.addEventListener('hashchange', lire); return () => window.removeEventListener('hashchange', lire);
  }, [nav, depart]);
  const aller = useCallback((v: Vue, p?: string) => {
    const h = `#${v}${p ? `/${p}` : ''}`;
    if (location.hash !== h) location.hash = h; else { setVue(v); setParam(p); }
    setPlus(false);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const maj = () => setEnLigne(navigator.onLine);
    maj(); window.addEventListener('online', maj); window.addEventListener('offline', maj);
    return () => { window.removeEventListener('online', maj); window.removeEventListener('offline', maj); };
  }, []);

  const ctx: Ctx | null = useMemo(() => moi && ({
    moi, gouv: niveau === 'gouv', admin: moi.role === 'admin', membres, rechargerMembres, aller, enLigne, poles, peutPointer, tresorerie,
    encaisser: (m?: R | null) => setEnc({ ouverte: true, membre: m ?? null }),
    inscrire: (ev?: string) => setInsc({ ouverte: true, ev }),
  }), [moi, niveau, membres, rechargerMembres, aller, enLigne, poles, peutPointer, tresorerie]);

  const sortir = async () => { effacerCarte(); await sb.auth.signOut(); router.replace('/'); }; // la carte gardée sur le téléphone part avec la session

  if (!ctx || niveau === '?' || niveau === 'non') return <main className="ad-attente"><p className="ad-charge" role="status">Chargement du back-office…</p></main>;
  const gouv = niveau === 'gouv';
  const navVue = nav;
  const vueOk = nav.some(([k]) => k === vue);

  return (
    <AdminCtx.Provider value={ctx}>
      <div className={`ad${vue === 'forum' ? ' ad-mode-forum' : ''}`}>
        <aside className="ad-cote" aria-label="Navigation du back-office">
          <Link className="ad-marque" href="/"><img src="/img/monogramme.png" alt="" /><span><b>Diémé Kunda</b><em>{gouv ? 'Gouvernement' : 'Back-office'}</em></span></Link>
          <Notifications variante="admin" />
          <nav>
            {gouv ? GROUPES_GOUV.map(([g, liste]) => (
              <div key={g} className="ad-groupe">
                <p className="ad-groupe-l">{g}</p>
                <ul>
                  {liste.map(([k, l, i]) => (
                    <li key={k}><button aria-current={vue === k ? 'page' : undefined} onClick={() => aller(k)}><Ico n={i} />{l}{compteAT(k)}</button></li>
                  ))}
                </ul>
              </div>
            )) : (
              <ul>
                {navVue.map(([k, l, i]) => (
                  <li key={k}><button aria-current={vue === k ? 'page' : undefined} onClick={() => aller(k)}><Ico n={i} />{l}{compteAT(k)}</button></li>
                ))}
              </ul>
            )}
          </nav>
          <div className="ad-cote-bas">
            <span className="ad-moi">{moi!.prenom} {moi!.nom}</span>
            <Link className="lien" href="/espace">Mon espace</Link>
            <button className="lien" onClick={sortir}>Se déconnecter</button>
          </div>
        </aside>

        <main className="ad-main" id="contenu">
          {vue !== 'forum' && <div className="nt-ad-tel"><Notifications variante="admin-tel" /></div>}
          {!enLigne && vue !== 'forum' && <p className="ad-horsligne" role="status"><Ico n="nuage" /> Pas de réseau. Les données affichées peuvent dater un peu.</p>}
          {vue === 'tableau' && gouv && <Tableau />}
          {vue === 'finances' && tresorerie && <Finances param={param} />}
          {vue === 'membres' && gouv && <Membres param={param} />}
          {vue === 'demandes' && gouv && <Demandes param={param} />}
          {vue === 'communication' && gouv && <Communication param={param} />}
          {vue === 'villages' && gouv && <Villages />}
          {vue === 'journal' && gouv && <Journal />}
          {vue === 'poles' && gouv && <Poles param={param} />}
          {vue === 'pole' && niveau === 'pole' && <MonPole param={param} />}
          {vue === 'guides' && (gouv || niveau === 'pole') && <Guides param={param} />}
          {vue === 'equipe' && (gouv || dirige) && <Equipe />}
          {vue === 'mots' && (gouv || culture) && <MotsJoola />}
          {vue === 'avenir' && (gouv || commission) && <FondsAvenir decide={gouv || tresorerie} />}
          {vue === 'administratif' && gouv && <DocumentsAdministratifs />}
          {vue === 'documents' && (gouv || niveau === 'pole') && <Documents />}
          {vue === 'offres' && (gouv || entrepreneur) && <OffresFamille />}
        </main>

        {vue === 'forum' && vueOk && <Forum evDepart={param} fermer={() => (gouv ? aller('tableau') : niveau === 'pole' ? aller('pole') : router.push('/espace'))} />}

        {niveau === 'pole' && vue !== 'forum' && (
          <nav className={`ad-bas ad-bas-pole${tresorerie ? ' quatre' : ''}`} aria-label="Navigation principale" style={{ gridTemplateColumns: `repeat(${3 + (peutPointer ? 1 : 0) + (tresorerie ? 1 : 0)}, 1fr)` }}>
            <button aria-current={vue === 'pole' ? 'page' : undefined} onClick={() => aller('pole')}><Ico n="pole" /><span>{poles.length > 1 ? 'Mes pôles' : 'Mon pôle'}</span>{compteBas('pole')}</button>
            <button aria-current={vue === 'guides' ? 'page' : undefined} onClick={() => aller('guides')}><Ico n="guide" /><span>Guides</span></button>
            {peutPointer && <button onClick={() => aller('forum')}><Ico n="scan" /><span>Scanner</span></button>}
            {tresorerie && <button aria-current={vue === 'finances' ? 'page' : undefined} onClick={() => aller('finances')}><Ico n="caisse" /><span>Finances</span></button>}
            <button aria-expanded={plus} onClick={() => setPlus(true)} aria-current={['mots', 'equipe', 'documents', 'avenir', 'administratif', 'offres'].includes(vue) ? 'page' : undefined}><Ico n="plus" /><span>Plus</span></button>
          </nav>
        )}

        {gouv && vue !== 'forum' && (
          <nav className="ad-bas" aria-label="Navigation principale">
            {BAS_GOUV.map(([k, l, i]) => (
              <button key={k} aria-current={vue === k ? 'page' : undefined} onClick={() => aller(k)}><Ico n={i} /><span>{l}</span>{compteBas(k)}</button>
            ))}
            <button aria-expanded={plus} onClick={() => setPlus(true)} aria-current={['demandes', 'guides', 'poles', 'communication', 'villages', 'journal', 'equipe', 'mots', 'documents', 'avenir', 'administratif', 'offres'].includes(vue) ? 'page' : undefined}><Ico n="plus" /><span>Plus</span></button>
          </nav>
        )}

        <Feuille titre="Plus" ouverte={plus} fermer={() => setPlus(false)}>
          <ul className="ad-plus">
            {navVue.filter(([k]) => (gouv ? !BAS_GOUV.some(([b]) => b === k) : !['pole', 'guides', 'forum', 'finances'].includes(k))).map(([k, l, i]) => (
              <li key={k}><button className="ad-ligne-membre" aria-current={vue === k ? 'page' : undefined} onClick={() => aller(k)}><Ico n={i} /><span className="ad-lm-txt"><b>{l}</b></span><Ico n="suite" /></button></li>
            ))}
            <li><Link className="ad-ligne-membre" href="/espace"><Ico n="maison" /><span className="ad-lm-txt"><b>Mon espace</b></span><Ico n="suite" /></Link></li>
            <li><button className="ad-ligne-membre" onClick={sortir}><Ico n="sortie" /><span className="ad-lm-txt"><b>Se déconnecter</b></span></button></li>
          </ul>
        </Feuille>

        {tresorerie && <FeuilleEncaissement ouverte={enc.ouverte} membreDepart={enc.membre} fermer={() => setEnc({ ouverte: false, membre: null })} />}
        {peutPointer && <InscriptionSurPlace ouverte={insc.ouverte} evDepart={insc.ev} fermer={() => setInsc({ ouverte: false })} />}
      </div>
    </AdminCtx.Provider>
  );
}
