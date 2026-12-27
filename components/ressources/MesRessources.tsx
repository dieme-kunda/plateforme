'use client';
// Espace membre, « Pour ma famille » : aides, sorties, formations et organismes utiles, choisis selon le foyer
// (âges, retraite, logement, besoins). Les recommandations d'un pôle passent en premier.
// RPC : mes_ressources, marquer_recommandations_vues, proposer_ressource.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { POLES, fmtDate } from '@/lib/donnees';
import { sbClient } from '@/components/famille/commun';
import FormRessource from './FormRessource';
import { lienSur, type Ressource } from './commun';
import { domaineDe } from '@/lib/liens';
import './ressources.css';

const nomPole = (id: string) => POLES.find((p) => p.id === id)?.nom ?? id;

function Carte({ r }: { r: Ressource }) {
  const lien = lienSur(r.lien);
  const bientot = r.date_limite && (new Date(`${r.date_limite}T23:59:59`).getTime() - Date.now()) < 15 * 864e5;
  return (
    <article className={`res-carte${r.recommande ? ' reco' : ''}`}>
      {r.recommande && <p className="res-reco">Recommandé pour vous par le pôle {r.recommande_par}</p>}
      <h4>{r.titre}</h4>
      {r.organisme && <p className="res-org">{r.organisme}</p>}
      {r.description && <p>{r.description}</p>}
      {r.message && <p className="res-mot">« {r.message} »</p>}
      <p className="res-meta">
        {r.pour?.length ? <span>Pour {r.pour.join(', ')}</span> : null}
        {r.gratuit && <span className="res-gratuit">Gratuit</span>}
        {(r.lieu || r.zone) && <span>{[r.lieu, r.zone && r.lieu?.includes(r.zone) ? '' : r.zone].filter(Boolean).join(', ')}</span>}
        {r.date_limite && <span className={bientot ? 'res-urgent' : ''}>Inscription avant le {fmtDate(r.date_limite, { dateStyle: 'long' })}</span>}
      </p>
      {lien && <a className="btn o sm" href={lien} target="_blank" rel="noopener noreferrer">Voir le site<span className="sr"> (nouvel onglet)</span></a>}
      {lien && <small className="res-domaine" title={lien}>Ouvre : {domaineDe(lien)}</small>}
    </article>
  );
}

export default function MesRessources() {
  const sb = sbClient();
  const [liste, setListe] = useState<Ressource[] | null>(null);
  const [form, setForm] = useState(false);
  const [msg, setMsg] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_ressources');
    setListe(error ? [] : ((data as Ressource[]) ?? []));
  }, [sb]);
  useEffect(() => { charger(); sb.rpc('marquer_recommandations_vues'); }, [charger, sb]);

  const recos = useMemo(() => (liste ?? []).filter((r) => r.recommande), [liste]);
  const parPole = useMemo(() => {
    const m = new Map<string, Ressource[]>();
    for (const r of (liste ?? []).filter((x) => !x.recommande)) m.set(r.pole_id, [...(m.get(r.pole_id) ?? []), r]);
    return POLES.filter((p) => m.has(p.id)).map((p) => [p.id, m.get(p.id)!] as const);
  }, [liste]);

  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Pour ma famille</h2>
        <p>Des aides, des sorties, des formations et des organismes utiles, choisis d’après votre foyer : l’âge des enfants, la retraite des parents, le logement, les besoins que vous avez indiqués. Les pôles de la maison les vérifient avant de vous les proposer.</p></div>
      {msg && <p className="succes" role="status">{msg}</p>}
      {liste === null ? <p className="muted">Recherche de ce qui peut vous servir…</p> : (<>
        {recos.length > 0 && (
          <section className="es-pile" aria-labelledby="t-res-reco" style={{ gap: 12 }}>
            <p className="es-lab" id="t-res-reco">Recommandé pour vous</p>
            <div className="res-grille">{recos.map((r) => <Carte key={r.id} r={r} />)}</div>
          </section>)}
        {parPole.map(([pole, rs]) => (
          <section key={pole} className="es-pile" aria-labelledby={`t-res-${pole}`} style={{ gap: 12 }}>
            <p className="es-lab" id={`t-res-${pole}`}>{nomPole(pole)}</p>
            <div className="res-grille">{rs.map((r) => <Carte key={r.id} r={r} />)}</div>
          </section>))}
        {!liste.length && (
          <div className="panneau"><p style={{ margin: 0 }}>Rien pour le moment. Plus votre famille est complète (âges, situation, besoins des enfants), plus la maison peut vous proposer des choses utiles.</p></div>)}
      </>)}
      {form ? <FormRessource onAnnuler={() => setForm(false)} onFini={(n) => { setForm(false); setMsg(n); }} />
        : (
          <div className="panneau" style={{ display: 'grid', gap: 8 }}>
            <p style={{ margin: 0 }}><b>Vous connaissez une bonne adresse ?</b> Une aide, une sortie gratuite, une formation, une association utile : partagez-la, elle servira à d’autres familles.</p>
            <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => { setMsg(''); setForm(true); }}>Proposer une bonne adresse</button>
          </div>)}
    </div>
  );
}
