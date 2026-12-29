'use client';
// Page publique diemekunda.com/emploi : chercher un stage, une alternance, un job ou un emploi, sans compte.
// Offres publiques (France Travail) quand l'accès est ouvert, sites utiles, et la porte vers l'accompagnement de la maison.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { ChampSuggestions, chercherMetiersEmploi, chercherVilles } from '@/components/saisie/Suggestions';
import { SITES, TYPES_RECHERCHE, centreVille } from './commun';
import './emploi.css';

type R = Record<string, any>;
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '');

export default function EmploiPublic() {
  const [connecte, setConnecte] = useState(false);
  useEffect(() => { createClient().auth.getSession().then(({ data }) => setConnecte(!!data.session)); }, []);
  const [type, setType] = useState('stage_observation');
  const [metier, setMetier] = useState(''); const [romes, setRomes] = useState('');
  const [ville, setVille] = useState(''); const [insee, setInsee] = useState(''); const [dept, setDept] = useState('');
  const [res, setRes] = useState<{ offres: R[]; sources: R; enPanne?: boolean } | null>(null);
  const [cherche, setCherche] = useState(false);

  const chercher = async (e?: React.FormEvent) => {
    e?.preventDefault(); setCherche(true); setRes(null);
    const p = new URLSearchParams({ type, mots: metier, romes, dept });
    if (insee && (type === 'alternance' || type === 'emploi')) { const c = await centreVille(insee); if (c) { p.set('lat', String(c.lat)); p.set('lon', String(c.lon)); } }
    try { const r = await fetch(`/api/offres?${p}`); setRes(r.ok ? await r.json() : { offres: [], sources: {} }); } catch { setRes({ offres: [], sources: {} }); }
  };
  const motif = type === 'emploi' || type === 'alternance' ? 'Trouver un emploi' : 'Trouver un stage';
  const versDemande = `/espace?service=emploi&motif=${encodeURIComponent(motif)}#demandes`;
  const accompagner = connecte ? versDemande : `/connexion?suite=${encodeURIComponent(versDemande)}`;
  const sites = SITES.filter((s) => s.types.includes(type));
  const branche = res?.sources?.franceTravail || res?.sources?.bonneAlternance;

  return (
    <div className="em-public">
      <header className="em-pub-tete">
        <p className="em-pub-sur">Diémé Kunda · Emploi & stages</p>
        <h1>Un stage, une alternance, un premier emploi : on cherche avec vous.</h1>
        <p>Cherchez près de chez vous, sans créer de compte. Et si vous voulez de l’aide, la maison vous accompagne : CV, lettre, entretien, et le réseau des familles.</p>
      </header>

      <form className="em-bloc" onSubmit={chercher} aria-label="Chercher des offres">
        <div className="tuiles petites em-types" role="radiogroup" aria-label="Ce que je cherche">
          {TYPES_RECHERCHE.map(([k, l, d]) => (
            <button key={k} type="button" role="radio" className="tuile" aria-checked={type === k} onClick={() => setType(k)}><b>{l}</b><span>{d}</span></button>))}
        </div>
        <div className="em-deux">
          <div className="champ"><label htmlFor="ep-metier">Métier ou domaine</label>
            <ChampSuggestions id="ep-metier" valeur={metier} chercher={chercherMetiersEmploi} maxLength={140} placeholder="Ex. : électricien, informatique, petite enfance…"
              onChange={(v) => { setMetier(v); if (v !== metier) setRomes(''); }} onChoisir={(s) => { setMetier(s.valeur); setRomes(s.donnees?.romes ?? ''); }} /></div>
          <div className="champ"><label htmlFor="ep-ville">Ville</label>
            <ChampSuggestions id="ep-ville" valeur={ville} chercher={chercherVilles} maxLength={80} placeholder="Ville ou code postal"
              onChange={(v) => { setVille(v); if (v !== ville) { setInsee(''); setDept(''); } }} onChoisir={(s) => { setVille(s.valeur); setInsee(s.donnees?.insee ?? ''); setDept(s.donnees?.departement ?? ''); }} /></div>
        </div>
        <button className="btn xl" style={{ justifySelf: 'start' }}>Chercher les offres</button>
      </form>

      {cherche && (
        <section className="panneau em-p" aria-live="polite">
          <p className="es-lab">Offres{metier ? ` · ${metier}` : ''}{ville ? ` · ${ville}` : ''}</p>
          {res === null ? <p className="muted">Recherche en cours…</p> : res.offres.length ? (
            <ul className="em-liste">{res.offres.slice(0, 30).map((o) => (
              <li key={o.id} className="em-offre">
                <span className="em-badge">{o.source === 'France Travail' ? 'France Travail' : 'Alternance'}</span>
                <span className="em-offre-txt"><b>{o.lien ? <a href={o.lien} target="_blank" rel="noopener noreferrer">{o.titre}</a> : o.titre}</b>
                  <small>{[o.structure, o.lieu, o.contrat, fmt(o.date)].filter(Boolean).join(' · ')}</small></span>
                {o.lien && <a className="btn o sm" href={o.lien} target="_blank" rel="noopener noreferrer">Postuler</a>}
              </li>))}</ul>
          ) : <p className="muted" style={{ margin: 0 }}>{res.enPanne ? 'Le service des offres ne répond pas en ce moment. Essayez plus tard, ou les sites ci-dessous.' : branche ? 'Aucune offre ne correspond pour l’instant : essayez un métier plus large ou une autre ville.' : 'Les offres publiques arrivent bientôt ici. En attendant, cherchez directement sur les sites ci-dessous.'}</p>}
        </section>
      )}

      <section className="panneau em-p">
        <p className="es-lab">Où chercher aussi</p>
        <ul className="em-sites">{sites.map((s) => (
          <li key={s.nom}><a href={s.url} target="_blank" rel="noopener noreferrer"><b>{s.nom}</b><span>{s.texte}</span></a></li>))}</ul>
      </section>

      <section className="em-pub-maison">
        <div>
          <h2>Se faire accompagner par la maison</h2>
          <p>Un membre du pôle Entrepreneuriat vous aide : trouver le bon stage, faire le CV et la lettre, préparer l’entretien. Et s’il le faut, il sollicite les familles qui ont une entreprise ou un réseau. Pour vous ou pour votre enfant.</p>
        </div>
        <div className="em-pub-actions">
          <Link className="btn" href={accompagner}>{connecte ? 'Faire ma demande' : 'Me connecter et faire ma demande'}</Link>
          {!connecte && <Link className="btn o" href="/connexion?creer=1">Créer mon compte</Link>}
        </div>
      </section>
    </div>
  );
}
