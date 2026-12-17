'use client';
// Toutes les actualités de la maison, par rubrique : annonces (fiches) et activités à venir de l'agenda.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { POLES } from '@/lib/donnees';
import { RUBRIQUES, nomRubrique, rubriqueActivite, type Rubrique } from '@/lib/rubriques';
import { aVenir, dateLongue, prochaineDate } from '@/components/activites/commun';

type Ligne = { cle: string; rubrique: Rubrique; titre: string; texte?: string; date: number; quand: string; href: string; image?: string | null; pole?: string; membres: boolean };

export default function ListeActualites() {
  const sb = createClient();
  const [l, setL] = useState<Ligne[] | null>(null);
  const [connecte, setConnecte] = useState(false);
  const [rub, setRub] = useState<Rubrique | 'tout'>('tout');
  useEffect(() => {
    const r = new URLSearchParams(location.search).get('rubrique');
    if (r && RUBRIQUES.some(([k]) => k === r)) setRub(r as Rubrique);
    (async () => {
      const { data: s } = await sb.auth.getSession(); const co = !!s.session; setConnecte(co);
      const [p, e] = await Promise.all([
        sb.from('publications').select('id,slug,titre,resume,publie_le,rubrique,image_url,pole_id,public').eq('publie', true).order('publie_le', { ascending: false }).limit(60),
        sb.from('evenements').select('id,slug,titre,accroche,debut,seances,type,photo_url,pole_id,public,statut').eq('statut', 'publie').gte('debut', new Date(Date.now() - 200 * 864e5).toISOString()).order('debut').limit(60),
      ]);
      const pubs: Ligne[] = ((p.data ?? []) as any[]).map((a) => ({ cle: `a${a.id}`, rubrique: (a.rubrique ?? 'information') as Rubrique, titre: a.titre, texte: a.resume,
        date: +new Date(a.publie_le ?? 0), quand: a.publie_le ? new Date(a.publie_le).toLocaleDateString('fr-FR', { dateStyle: 'long' }) : '',
        href: `/actualites/${a.slug}`, image: a.image_url, pole: a.pole_id, membres: !a.public }));
      const evs: Ligne[] = ((e.data ?? []) as any[]).filter((x) => aVenir(x) && x.slug !== 'forum-2027-cache').map((x) => ({ cle: `e${x.id}`, rubrique: rubriqueActivite(x.type), titre: x.titre, texte: x.accroche,
        date: +new Date(prochaineDate(x)), quand: dateLongue(prochaineDate(x)),
        href: x.slug === 'forum-2027' ? '/#forum' : co ? `/espace?activite=${encodeURIComponent(x.slug)}` : `/connexion?suite=${encodeURIComponent(`/espace?activite=${x.slug}`)}`,
        image: x.photo_url, pole: x.pole_id, membres: !x.public }));
      setL([...pubs, ...evs]);
    })();
  }, [sb]);
  const visibles = useMemo(() => (l ?? []).filter((x) => rub === 'tout' || x.rubrique === rub)
    .sort((a, b) => (a.cle[0] === 'e' && b.cle[0] === 'e' ? a.date - b.date : b.date - a.date)), [l, rub]);
  const choisir = (r: Rubrique | 'tout') => { setRub(r); history.replaceState(history.state, '', r === 'tout' ? '/actualites' : `/actualites?rubrique=${r}`); };
  return (
    <div className="la">
      <header className="la-tete"><h1>Les actualités de la maison</h1><p className="muted">Les rendez-vous, les cours, les nouvelles et le carnet des familles.{!connecte && ' Certaines actualités sont réservées aux membres.'}</p></header>
      <div className="la-rubs" role="group" aria-label="Rubriques">
        <button type="button" className={`btn sm ${rub === 'tout' ? '' : 'o'}`} aria-pressed={rub === 'tout'} onClick={() => choisir('tout')}>Tout</button>
        {RUBRIQUES.map(([k, t]) => <button key={k} type="button" className={`btn sm ${rub === k ? '' : 'o'}`} aria-pressed={rub === k} onClick={() => choisir(k)}>{t}</button>)}
      </div>
      {l === null ? <p className="muted">Chargement…</p> : visibles.length === 0 ? <p className="panneau muted" style={{ margin: 0 }}>Rien pour le moment dans cette rubrique.</p> : (
        <ul className="la-liste">{visibles.map((x) => (
          <li key={x.cle}><Link href={x.href} className="la-carte">
            {x.image ? <img src={x.image} alt="" loading="lazy" /> : <span className={`la-pastille r-${x.rubrique}`} aria-hidden="true" />}
            <span className="la-txt">
              <span className="fa-meta"><span className={`fa-rub r-${x.rubrique}`}>{nomRubrique(x.rubrique)}</span><span>{x.quand}</span>{x.pole && <span>{POLES.find((p) => p.id === x.pole)?.nom}</span>}{x.membres && <span>Membres</span>}</span>
              <b>{x.titre}</b>{x.texte && <span className="muted">{x.texte}</span>}
            </span>
          </Link></li>))}
        </ul>
      )}
    </div>
  );
}
