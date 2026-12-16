'use client';
// Back-office du gouvernement : barre latérale sur ordinateur, barre du bas sur téléphone, mode Forum plein écran.
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { AdminCtx, COLONNES_PROFIL, Feuille, Ico, type Ctx, type R, type Vue } from '@/components/admin/outils';
import Tableau from '@/components/admin/Tableau';
import Forum, { InscriptionSurPlace } from '@/components/admin/Forum';
import Caisse from '@/components/admin/Caisse';
import Membres from '@/components/admin/Membres';
import Demandes from '@/components/admin/Demandes';
import Communication from '@/components/admin/Communication';
import Villages from '@/components/admin/Villages';
import Journal from '@/components/admin/Journal';
import { FeuilleEncaissement } from '@/components/admin/Encaissement';
import { effacerCarte } from '@/app/carte/cache';
import './admin.css';

const NAV: [Vue, string, string, boolean][] = [ // vue, libellé, pictogramme, réservé au gouvernement
  ['tableau', 'Tableau de bord', 'tableau', true],
  ['forum', 'Accueil et scan', 'scan', false],
  ['caisse', 'Caisse', 'caisse', true],
  ['membres', 'Membres', 'carnet', true],
  ['demandes', 'Demandes', 'demande', true],
  ['communication', 'Annonces et événements', 'annonce', true],
  ['villages', 'Villages', 'maison', true],
  ['journal', 'Journal', 'journal', true],
];
const BAS: [Vue, string, string][] = [['tableau', 'Tableau', 'tableau'], ['forum', 'Scanner', 'scan'], ['membres', 'Membres', 'carnet'], ['caisse', 'Caisse', 'caisse']];

function lireHash(): [Vue, string | undefined] {
  const [v, p] = decodeURIComponent(location.hash.slice(1)).split('/');
  return [(NAV.some(([k]) => k === v) ? v : 'tableau') as Vue, p || undefined];
}

export default function Admin() {
  const sb = createClient();
  const router = useRouter();
  const [moi, setMoi] = useState<R | null>(null);
  const [acces, setAcces] = useState<'?' | 'gouv' | 'accueil' | 'non'>('?');
  const [membres, setMembres] = useState<R[]>([]);
  const [vue, setVue] = useState<Vue>('tableau');
  const [param, setParam] = useState<string | undefined>();
  const [plus, setPlus] = useState(false);
  const [enLigne, setEnLigne] = useState(true);
  const [enc, setEnc] = useState<{ ouverte: boolean; membre: R | null }>({ ouverte: false, membre: null });
  const [insc, setInsc] = useState<{ ouverte: boolean; ev?: string }>({ ouverte: false });

  // Accès : gouvernement et administrateurs ; les bénévoles et responsables de pôle n'ont que l'accueil (scan)
  useEffect(() => {
    (async () => {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) { router.replace('/connexion'); return; }
      const { data } = await sb.from('profils').select(COLONNES_PROFIL).eq('id', u.user.id).single();
      if (!data) { router.replace('/espace'); return; }
      const p = data as R;
      setMoi(p);
      if (p.role === 'gouvernement' || p.role === 'admin') { setAcces('gouv'); return; }
      const { data: pm } = await sb.from('pole_membres').select('fonction').eq('profil_id', p.id).in('fonction', ['responsable', 'adjoint']).limit(1);
      if (p.benevole || pm?.length) { setAcces('accueil'); setVue('forum'); } else { setAcces('non'); router.replace('/espace'); }
    })();
  }, [sb, router]);

  const rechargerMembres = useCallback(async () => {
    const { data } = await sb.from('profils').select(COLONNES_PROFIL).order('nom');
    if (data) setMembres(data as R[]);
  }, [sb]);
  useEffect(() => { if (acces === 'gouv') rechargerMembres(); }, [acces, rechargerMembres]);

  // Navigation par l'adresse (#membres/<id>) : le bouton Retour du téléphone fonctionne
  useEffect(() => {
    const lire = () => { const [v, p] = lireHash(); setVue(acces === 'accueil' ? 'forum' : v); setParam(p); };
    lire(); window.addEventListener('hashchange', lire); return () => window.removeEventListener('hashchange', lire);
  }, [acces]);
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
    moi, gouv: acces === 'gouv', admin: moi.role === 'admin', membres, rechargerMembres, aller, enLigne,
    encaisser: (m?: R | null) => setEnc({ ouverte: true, membre: m ?? null }),
    inscrire: (ev?: string) => setInsc({ ouverte: true, ev }),
  }), [moi, acces, membres, rechargerMembres, aller, enLigne]);

  const sortir = async () => { effacerCarte(); await sb.auth.signOut(); router.replace('/'); }; // la carte gardée sur le téléphone part avec la session

  if (!ctx || acces === '?' || acces === 'non') return <main className="ad-attente"><p className="ad-charge" role="status">Chargement du back-office…</p></main>;
  const gouv = acces === 'gouv';
  const navVue = NAV.filter(([, , , g]) => gouv || !g);

  return (
    <AdminCtx.Provider value={ctx}>
      <div className={`ad${vue === 'forum' ? ' ad-mode-forum' : ''}`}>
        <aside className="ad-cote" aria-label="Navigation du back-office">
          <Link className="ad-marque" href="/"><img src="/img/monogramme.png" alt="" /><span><b>Diémé Kunda</b><em>Gouvernement</em></span></Link>
          <nav>
            <ul>
              {navVue.map(([k, l, i]) => (
                <li key={k}><button aria-current={vue === k ? 'page' : undefined} onClick={() => aller(k)}><Ico n={i} />{l}</button></li>
              ))}
            </ul>
          </nav>
          <div className="ad-cote-bas">
            <span className="ad-moi">{moi!.prenom} {moi!.nom}</span>
            <Link className="lien" href="/espace">Mon espace</Link>
            <button className="lien" onClick={sortir}>Se déconnecter</button>
          </div>
        </aside>

        <main className="ad-main" id="contenu">
          {!enLigne && vue !== 'forum' && <p className="ad-horsligne" role="status"><Ico n="nuage" /> Pas de réseau. Les données affichées peuvent dater un peu.</p>}
          {vue === 'tableau' && gouv && <Tableau />}
          {vue === 'caisse' && gouv && <Caisse param={param} />}
          {vue === 'membres' && gouv && <Membres param={param} />}
          {vue === 'demandes' && gouv && <Demandes param={param} />}
          {vue === 'communication' && gouv && <Communication param={param} />}
          {vue === 'villages' && gouv && <Villages />}
          {vue === 'journal' && gouv && <Journal />}
        </main>

        {vue === 'forum' && <Forum fermer={() => (gouv ? aller('tableau') : router.push('/espace'))} />}

        {gouv && vue !== 'forum' && (
          <nav className="ad-bas" aria-label="Navigation principale">
            {BAS.map(([k, l, i]) => (
              <button key={k} aria-current={vue === k ? 'page' : undefined} onClick={() => aller(k)}><Ico n={i} /><span>{l}</span></button>
            ))}
            <button aria-expanded={plus} onClick={() => setPlus(true)} aria-current={['demandes', 'communication', 'villages', 'journal'].includes(vue) ? 'page' : undefined}><Ico n="plus" /><span>Plus</span></button>
          </nav>
        )}

        <Feuille titre="Plus" ouverte={plus} fermer={() => setPlus(false)}>
          <ul className="ad-plus">
            {navVue.filter(([k]) => !BAS.some(([b]) => b === k)).map(([k, l, i]) => (
              <li key={k}><button className="ad-ligne-membre" onClick={() => aller(k)}><Ico n={i} /><span className="ad-lm-txt"><b>{l}</b></span><Ico n="suite" /></button></li>
            ))}
            <li><Link className="ad-ligne-membre" href="/espace"><Ico n="maison" /><span className="ad-lm-txt"><b>Mon espace</b></span><Ico n="suite" /></Link></li>
            <li><button className="ad-ligne-membre" onClick={sortir}><Ico n="sortie" /><span className="ad-lm-txt"><b>Se déconnecter</b></span></button></li>
          </ul>
        </Feuille>

        {gouv && <FeuilleEncaissement ouverte={enc.ouverte} membreDepart={enc.membre} fermer={() => setEnc({ ouverte: false, membre: null })} />}
        {gouv && <InscriptionSurPlace ouverte={insc.ouverte} evDepart={insc.ev} fermer={() => setInsc({ ouverte: false })} />}
      </div>
    </AdminCtx.Provider>
  );
}
