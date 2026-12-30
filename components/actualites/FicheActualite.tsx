'use client';
// Fiche d'une actualité : rubrique, date, pôle, texte complet, bouton d'action, partage, et la cagnotte si elle en a une.
import { mesurer, mesurerOuverture } from '@/lib/mesure';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { POLES } from '@/lib/donnees';
import { nomRubrique } from '@/lib/rubriques';
import CagnotteBloc from './CagnotteBloc';
import { sansEssai, titreEssai } from './actualites';

type R = Record<string, any>;

export default function FicheActualite({ slug }: { slug: string }) {
  const sb = createClient();
  const [a, setA] = useState<R | null | undefined>(undefined);
  const [cagnotte, setCagnotte] = useState<string | null>(null);
  const [ev, setEv] = useState<R | null>(null);
  const [connecte, setConnecte] = useState(false);
  const [copie, setCopie] = useState(false);
  useEffect(() => {
    (async () => {
      const { data: s } = await sb.auth.getSession(); setConnecte(!!s.session);
      const { data: brut } = await sb.from('publications').select('*').eq('slug', slug).eq('publie', true).maybeSingle();
      // Démonstration (« Essai · ») : jamais pour un visiteur ; un membre la lit marquée « Démo », sans le préfixe
      const data = brut && titreEssai(brut.titre) ? (s.session ? { ...brut, titre: sansEssai(brut.titre), demo: true } : null) : brut;
      setA(data ?? null);
      if (!data) return;
      mesurerOuverture('publication', data.id);   // compteur d'impact, sans personne (lib/mesure.ts)
      const [c, e] = await Promise.all([
        sb.from('cagnottes').select('slug').eq('publication_id', data.id).order('ouverte_le', { ascending: false }).limit(1),
        data.evenement_id ? sb.from('evenements').select('slug,titre,debut').eq('id', data.evenement_id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      setCagnotte(c.data?.[0]?.slug ?? null);
      setEv((e as { data: R | null }).data ?? null);
    })();
  }, [sb, slug]);

  if (a === undefined) return <p className="muted">Chargement…</p>;
  if (a === null) return (
    <div className="panneau" style={{ display: 'grid', gap: 12 }}>
      <h1 style={{ fontSize: 34 }}>Actualité introuvable</h1>
      <p style={{ margin: 0 }}>{connecte ? 'Elle a peut-être été retirée.' : 'Elle est peut-être réservée aux membres : connectez-vous pour la lire.'}</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {!connecte && <Link className="btn" href={`/connexion?suite=${encodeURIComponent(`/actualites/${slug}`)}`}>Me connecter</Link>}
        <Link className="btn o" href="/actualites">Toutes les actualités</Link>
      </div>
    </div>
  );
  const pole = POLES.find((p) => p.id === a.pole_id)?.nom;
  const lien = typeof window !== 'undefined' ? location.href.split('?')[0] : '';
  const actionHref = a.action === 'inscription' && ev ? `/activites/${encodeURIComponent(ev.slug)}`
    : a.action_url || null;
  return (
    <article className="fa">
      <p className="fa-meta"><span className={`fa-rub r-${a.rubrique ?? 'information'}`}>{nomRubrique(a.rubrique)}</span>
        {a.publie_le && <span>{new Date(a.publie_le).toLocaleDateString('fr-FR', { dateStyle: 'long' })}</span>}
        {pole && <span>{pole}</span>}{!a.public && <span>Membres</span>}</p>
      {a.demo && <span className="etq-demo">Démo</span>}
      <h1>{a.titre}</h1>
      {a.resume && <p className="fa-resume">{a.resume}</p>}
      {a.image_url && <img className="fa-image" src={a.image_url} alt="" />}
      {a.contenu && <div className="fa-texte">{String(a.contenu).split(/\n{2,}/).map((p: string, k: number) => <p key={k}>{p}</p>)}</div>}
      {a.action !== 'aucune' && actionHref && <a className="btn xl" href={actionHref} onClick={() => { if (a.action === 'inscription') mesurer('publication', a.id, 'inscription'); }}>{a.action_libelle || 'En savoir plus'}</a>}
      {cagnotte && <CagnotteBloc slug={cagnotte} />}
      <div className="cg-partage">
        <a className="btn o sm" href={`https://wa.me/?text=${encodeURIComponent(`${a.titre} — ${lien}`)}`} target="_blank" rel="noopener" onClick={() => mesurer('publication', a.id, 'partage')}>Partager sur WhatsApp</a>
        <button type="button" className="btn o sm" onClick={async () => { try { await navigator.clipboard.writeText(lien); mesurer('publication', a.id, 'partage'); setCopie(true); setTimeout(() => setCopie(false), 2500); } catch { /* copie impossible */ } }}>{copie ? 'Lien copié' : 'Copier le lien'}</button>
        <Link className="btn o sm" href="/actualites">Toutes les actualités</Link>
      </div>
    </article>
  );
}
