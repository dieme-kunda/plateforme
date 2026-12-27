'use client';
// Toutes les actualités de la maison (/actualites), habillage V9 : filtres par type, « À la une » en Nuit, rangées,
// et une colonne « Prochains rendez-vous » + invitation à dire ce qui vous concerne.
// Même fil que l'accueil (lireActualites, jamais un contenu « Essai ») ; ?rubrique=… choisit le filtre, comme avant.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { usePolesCouleurs } from '@/components/activites/commun';
import Icone from '@/components/site/Icone';
import { lireActualites, RUBRIQUES_FIL, trierFil, trierUne, type Actu, type RubriqueFil } from './actualites';
import { CarteActu, LigneActu, SqueletteActus } from './CartesSite';

const FILTRES: Record<RubriqueFil, string> = {
  evenement: 'Événements', cours: 'Cours', information: 'Informations', ressource: 'Aides et bons plans',
  offre: 'Offres et stages', carnet: 'Nouvelles de la famille', appel: 'Appels aux dons',
};
const jourMois = (t: number) => {
  const d = new Date(t);
  return { j: d.toLocaleDateString('fr-FR', { day: 'numeric', timeZone: 'Europe/Paris' }), m: d.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'Europe/Paris' }) };
};

export default function ListeActualites() {
  const poles = usePolesCouleurs();
  const [connecte, setConnecte] = useState<boolean | null>(null);
  const [rub, setRubEtat] = useState<RubriqueFil | 'tout'>('tout');
  const [liste, setListe] = useState<Actu[] | null>(null);
  useEffect(() => {
    const r = new URLSearchParams(location.search).get('rubrique');
    if (r && RUBRIQUES_FIL.some(([k]) => k === r)) setRubEtat(r as RubriqueFil);
    createClient().auth.getSession().then(({ data }) => setConnecte(!!data.session)).catch(() => setConnecte(false));
  }, []);
  useEffect(() => { if (connecte !== null) lireActualites(!connecte).then(setListe).catch(() => setListe([])); }, [connecte]);
  const setRub = (r: RubriqueFil | 'tout') => { setRubEtat(r); history.replaceState(history.state, '', r === 'tout' ? '/actualites' : `/actualites?rubrique=${r}`); };

  const tous = useMemo(() => trierFil(liste ?? []), [liste]);
  const presentes = RUBRIQUES_FIL.filter(([k]) => tous.some((x) => x.rubrique === k));
  const vus = tous.filter((x) => rub === 'tout' || x.rubrique === rub);
  const une = rub === 'tout' ? trierUne(vus)[0] : undefined;
  const lignes = vus.filter((x) => x !== une);
  const rdv = tous.filter((x) => x.genre === 'evenement').sort((a, b) => a.date - b.date).slice(0, 3);
  const pole = (x: Actu) => poles.find((p) => p.id === x.pole);
  const gestes = { ouvrirEvenement: (e: Record<string, any>) => { location.href = e.slug === 'forum-2027' ? '/#forum' : `/activites/${encodeURIComponent(e.slug)}`; },
    ouvrirOffre: () => { location.href = '/espace#demandes'; } };
  const membres = (x: Actu) => x.membres && !!connecte;

  return (
    <>
      <div className="titre-page">
        <h1>Actualités</h1>
        <p>Ce que les pôles ont vérifié et choisi de partager : les rendez-vous, les aides, les offres et les nouvelles de la famille.{connecte === false ? ' Certaines actualités sont réservées aux membres.' : ''}</p>
      </div>
      {presentes.length > 1 && (
        <div className="filtres-site" role="group" aria-label="Choisir un type d’actualité">
          <button type="button" className="filtre" aria-pressed={rub === 'tout'} onClick={() => setRub('tout')}>Tout</button>
          {presentes.map(([k]) => <button key={k} type="button" className="filtre" aria-pressed={rub === k} onClick={() => setRub(k)}>{FILTRES[k]}</button>)}
        </div>
      )}
      <div className="page-actus">
        <div className="liste-actus">
          {liste === null ? <SqueletteActus n={3} ligne /> : vus.length === 0 ? (
            <div className="vide-site">
              <p>{rub === 'tout' ? 'Rien de nouveau pour le moment. Les pôles publient ici leurs nouvelles, leurs bons plans et leurs rendez-vous.' : `Rien pour le moment dans « ${FILTRES[rub]} ».`}</p>
              {rub !== 'tout' && <button type="button" className="btn contour petit" onClick={() => setRub('tout')}>Retirer « {FILTRES[rub]} »</button>}
            </div>
          ) : (<>
            {une && <CarteActu x={une} pole={pole(une)} une membres={membres(une)} gestes={gestes} titre="h2" />}
            {lignes.map((x) => <LigneActu key={x.cle} x={x} pole={pole(x)} membres={membres(x)} gestes={gestes} />)}
          </>)}
        </div>
        <aside className="colonne-actus" aria-label="À côté des actualités">
          {rdv.length > 0 && (
            <section className="agenda-site" aria-labelledby="rdv-titre">
              <h2 id="rdv-titre">Prochains rendez-vous</h2>
              <ul>
                {rdv.map((x, k) => { const d = jourMois(x.date); return (
                  <li key={x.cle} className="rdv">
                    <span className={`date${k === 0 ? ' nuit' : ''}`} aria-hidden="true"><b>{d.j}</b><span>{d.m}</span></span>
                    <span><a href={x.slug === 'forum-2027' ? '/#forum' : `/activites/${encodeURIComponent(x.slug ?? '')}`}>{x.titre}</a><small>{[x.quand, x.lieu].filter(Boolean).join(', ')}</small></span>
                  </li>); })}
              </ul>
              <a className="lien-site" href="/#sorties">Tout l’agenda<Icone n="chevron" /></a>
            </section>
          )}
          <section className="agenda-site" aria-labelledby="concerne-titre">
            <h2 id="concerne-titre">Recevoir ce qui vous concerne</h2>
            <p>Membres : dites-nous sur quoi vous aimeriez être aidé (CAF, logement, emploi…). Les pôles vous enverront ce qui vous concerne, dans « Pour vous ».</p>
            <Link className="btn" href={connecte ? '/espace' : '/connexion?creer=1'}>{connecte ? 'Mon espace' : 'Entrer dans la maison'}</Link>
          </section>
        </aside>
      </div>
    </>
  );
}
