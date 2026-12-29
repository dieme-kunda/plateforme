'use client';
// Back-office : toutes les offres de stage et d'emploi déposées par les membres (pôle Entrepreneuriat et bureau).
// On voit qui propose, on fait le lien avec les familles, on ferme une offre pourvue.
import { telLisible } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { libType } from '@/components/emploi/commun';
import { Chargement, Vide } from './outils';
import '@/components/emploi/emploi.css';

type R = Record<string, any>;
const STATUTS: [string, string][] = [['ouverte', 'Ouvertes'], ['pourvue', 'Pourvues'], ['fermee', 'Fermées']];
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export default function OffresFamille() {
  const sb = createClient();
  const [offres, setOffres] = useState<R[] | null>(null);
  const [auteurs, setAuteurs] = useState<Record<string, R>>({});
  const [interet, setInteret] = useState<Record<string, number>>({});
  const [statut, setStatut] = useState('ouverte');
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('offres_pro').select('*').order('created_at', { ascending: false });
    if (error) { setErr('Les offres n’ont pas pu être chargées.'); setOffres([]); return; }
    setOffres(data ?? []);
    const ids = (data ?? []).map((o) => o.id);
    const res = await Promise.all(ids.map((id) => sb.rpc('auteur_offre', { p_offre: id }).then(({ data: a }) => [id, ((a as R[]) ?? [])[0] ?? null] as [string, R | null])));
    setAuteurs(Object.fromEntries(res.filter(([, a]) => a)) as Record<string, R>);
    if (ids.length) {
      // V5 (M7) : compteur par interets_offres() (la table demandes n'est plus lisible par le gouvernement)
      const { data: d } = await sb.rpc('interets_offres', { p_offres: ids });
      const n: Record<string, number> = {};
      ((d as R[]) ?? []).forEach((x) => { n[x.offre_id] = Number(x.n ?? 0); });
      setInteret(n);
    }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const liste = useMemo(() => (offres ?? []).filter((o) => o.statut === statut), [offres, statut]);
  const changer = async (o: R, s: string) => {
    setErr('');
    const { error } = await sb.from('offres_pro').update({ statut: s, updated_at: new Date().toISOString() }).eq('id', o.id);
    if (error) setErr('Le changement n’a pas été enregistré.'); else charger();
  };
  return (
    <div className="ad-page">
      <header className="ad-titre"><div>
        <p className="lab">Pôle Entrepreneuriat</p>
        <h1>Offres de la famille</h1>
        <p className="ad-sous">Les stages, alternances et emplois que les membres proposent dans leur structure. Les familles les voient dans leur espace ; vous faites le lien. Page publique des offres : <a href="/emploi" target="_blank" rel="noopener noreferrer">diemekunda.com/emploi</a>.</p>
      </div></header>
      <div className="puces" role="group" aria-label="Statut">{STATUTS.map(([k, l]) => (
        <button key={k} type="button" className="puce-choix" aria-pressed={statut === k} onClick={() => setStatut(k)}>{l} ({(offres ?? []).filter((o) => o.statut === k).length})</button>))}</div>
      {err && <p className="erreur" role="alert">{err}</p>}
      {offres === null ? <Chargement /> : !liste.length ? (
        <Vide titre={statut === 'ouverte' ? 'Aucune offre ouverte.' : 'Rien ici.'} texte="Les membres proposent un stage ou un emploi depuis leur espace, rubrique « Stages, emploi & orientation »." />
      ) : (
        <ul className="em-liste">{liste.map((o) => {
          const a = auteurs[o.id];
          return (
            <li key={o.id} className="em-offre famille">
              <span className="em-badge or">{libType(o.type)}</span>
              <span className="em-offre-txt"><b>{o.titre}</b>
                <small>{[o.structure, o.secteur, o.ville, o.debut ? `dès le ${fmt(o.debut)}` : '', `déposée le ${fmt(o.created_at)}`].filter(Boolean).join(' · ')}</small>
                {o.description && <span className="em-offre-desc">{o.description}</span>}
                {a && <small>Proposée par <b>{a.nom}</b>{a.telephone ? ` · ${telLisible(a.telephone)}` : ''}{a.email ? ` · ${a.email}` : ''}</small>}
                {interet[o.id] ? <small className="em-reseau">{interet[o.id]} demande{interet[o.id] > 1 ? 's' : ''} de famille pour cette offre (voir Demandes)</small> : null}</span>
              <span className="em-actions">
                {o.statut === 'ouverte' ? <><button className="btn o sm" onClick={() => changer(o, 'pourvue')}>Pourvue</button><button className="lien" onClick={() => changer(o, 'fermee')}>Fermer</button></>
                  : <button className="lien" onClick={() => changer(o, 'ouverte')}>Rouvrir</button>}
              </span>
            </li>);
        })}</ul>
      )}
    </div>
  );
}
