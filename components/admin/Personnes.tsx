'use client';
// Rubrique « Personnes » : le RÉPERTOIRE du back-office. Tous les inscrits (charte signée), filtres village,
// ville ou département, pôle, statut de carte ; un appui ouvre le Dossier de la personne (fromager, fiches, famille, Écrire).
// Registre (bureau, secrétariat) et trésorerie : la liste vient des fiches lisibles (profils, filtrées par la base).
// Pôles : les personnes dont le pôle traite une demande (liste_demandes_bo) ; la recherche ouvre les autres dossiers permis.
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES } from '@/lib/donnees';
import { nomDepartement } from '@/lib/departements';
import { estOuverte, erreurDossier, paramDossier } from '@/lib/dossier';
import RecherchePersonne from './RecherchePersonne';
import { Chargement, Ico, Puces, Vide, correspond, etatCarte, initiales, nomDe, useAdmin, type R } from './outils';

type Carte = 'toutes' | 'active' | 'sans_carte' | 'expiree' | 'suspendue';
const PAGE = 60;

export default function Personnes() {
  const { registre, finances } = useAdmin();
  return registre || finances ? <RepertoireRegistre /> : <PersonnesDuPole />;
}

function RepertoireRegistre() {
  const sb = createClient();
  const { membres: profilsLus, membresCharges, aller } = useAdmin();
  // Source : liste_membres_bo() (registre, trésorier, adjoint, présidence ; jamais le lien d'alliance, finances seulement
  // pour voit_finances). Avant la mise à jour de la base : repli sur les fiches déjà lues (profils).
  const [liste, setListe] = useState<R[] | null>(null);
  useEffect(() => {
    sb.rpc('liste_membres_bo').then(({ data, error }) => setListe(error ? null : ((data as R[]) ?? [])));
  }, [sb]);
  const membres = liste ?? profilsLus;
  const [q, setQ] = useState('');
  const [carte, setCarte] = useState<Carte>('toutes');
  const [village, setVillage] = useState('');
  const [ville, setVille] = useState('');
  const [dept, setDept] = useState('');
  const [pole, setPole] = useState('');
  const [n, setN] = useState(PAGE);
  const [equipes, setEquipes] = useState<Map<string, Set<string>> | null>(null);
  useEffect(() => {
    sb.from('pole_membres').select('profil_id,pole_id').then(({ data }) => {
      const m = new Map<string, Set<string>>();
      ((data as R[]) ?? []).forEach((x) => m.set(x.pole_id, new Set([...(m.get(x.pole_id) ?? []), x.profil_id])));
      setEquipes(m);
    });
  }, [sb]);

  const inscrits = useMemo(() => membres.filter((m) => m.charte_signee_le), [membres]);
  const villages = useMemo(() => [...new Set(inscrits.map((m) => (m.village ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')), [inscrits]);
  const villes = useMemo(() => [...new Set(inscrits.map((m) => (m.ville ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')), [inscrits]);
  const depts = useMemo(() => [...new Set(inscrits.map((m) => m.departement).filter(Boolean))].sort() as string[], [inscrits]);
  const polesPresents = POLES.filter((p) => equipes?.get(p.id)?.size);

  const vus = useMemo(() => inscrits
    .filter((m) => carte === 'toutes' || etatCarte(m).cle === carte)
    .filter((m) => !village || (m.village ?? '').trim() === village)
    .filter((m) => !ville || correspond(ville, m.ville))
    .filter((m) => !dept || m.departement === dept)
    .filter((m) => !pole || !!equipes?.get(pole)?.has(m.id))
    .filter((m) => correspond(q, m.prenom, m.nom, m.numero_membre, m.telephone, m.ville, m.village, m.metier))
    .sort((a, b) => `${a.nom ?? ''} ${a.prenom ?? ''}`.localeCompare(`${b.nom ?? ''} ${b.prenom ?? ''}`, 'fr')),
  [inscrits, carte, village, ville, dept, pole, equipes, q]);
  useEffect(() => { setN(PAGE); }, [carte, village, ville, dept, pole, q]);
  const compte = (c: Carte) => inscrits.filter((m) => c === 'toutes' || etatCarte(m).cle === c).length;
  const filtres = [village, ville, dept, pole].filter(Boolean).length;

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div><p className="lab">Répertoire</p><h1>Personnes <span className="ad-titre-n">{inscrits.length}</span></h1></div>
      </header>
      <p className="ad-resume">Tous les adhérents inscrits. Touchez un nom : son dossier s’ouvre, avec son fromager, ses fiches, sa famille, et le bouton « Écrire ».</p>
      <RecherchePersonne grande />
      <label className="champ"><span>Filtrer la liste</span>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, prénom, numéro DK-, téléphone, métier" /></label>
      <Puces label="Carte" valeur={carte} changer={setCarte} options={[['toutes', 'Tous', compte('toutes')], ['active', 'Carte active', compte('active')], ['sans_carte', 'Sans carte', compte('sans_carte')], ['expiree', 'Expirée', compte('expiree')], ['suspendue', 'Suspendue', compte('suspendue')]]} />
      <div className="ad-do-filtres">
        <label className="champ"><span>Village</span>
          <select className="input" value={village} onChange={(e) => setVillage(e.target.value)}>
            <option value="">Tous les villages</option>{villages.map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
        <label className="champ"><span>Ville</span>
          <input className="input" list="ad-do-villes" value={ville} onChange={(e) => setVille(e.target.value)} placeholder="Toutes les villes" />
          <datalist id="ad-do-villes">{villes.map((v) => <option key={v} value={v} />)}</datalist></label>
        <label className="champ"><span>Département</span>
          <select className="input" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Tous les départements</option>{depts.map((c) => <option key={c} value={c}>{c === '99' ? 'Hors de France' : `${c} · ${nomDepartement(c) || c}`}</option>)}</select></label>
        <label className="champ"><span>Pôle (équipe)</span>
          <select className="input" value={pole} onChange={(e) => setPole(e.target.value)} disabled={!equipes}>
            <option value="">Tous</option>{polesPresents.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}</select></label>
      </div>
      {filtres > 0 && <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => { setVillage(''); setVille(''); setDept(''); setPole(''); }}>Retirer les filtres</button>}
      <p className="lab" aria-live="polite" style={{ margin: 0 }}>{vus.length} personne{vus.length > 1 ? 's' : ''}</p>
      {!membres.length && !membresCharges && !liste ? <Chargement /> : !vus.length ? <Vide titre="Personne ne correspond." texte="Essayez avec moins de filtres." /> : (
        <ul className="ad-liste">
          {vus.slice(0, n).map((m) => {
            const c = etatCarte(m);
            return (
              <li key={m.id}>
                <button type="button" className="ad-ligne-membre" onClick={() => aller('dossier', paramDossier({ personne: m.personne_id, profil: m.id }) ?? undefined)}>
                  <span className="ad-init" aria-hidden="true">{initiales(m)}</span>
                  <span className="ad-lm-txt">
                    <b>{nomDe(m)}</b>
                    <span>{[m.numero_membre, m.ville, m.village ? `village ${m.village}` : ''].filter(Boolean).join(' · ')}</span>
                    <span className="ad-lm-tags"><em className={c.ton === 'ok' ? 'ok' : 'att'}>{c.libelle}</em></span>
                  </span>
                  <Ico n="suite" />
                </button>
              </li>);
          })}
        </ul>)}
      {vus.length > n && <button className="btn o" style={{ justifySelf: 'center' }} onClick={() => setN((x) => x + PAGE)}>Voir plus ({vus.length - n} de plus)</button>}
    </div>
  );
}

/** Hors registre : les personnes dont mes pôles traitent une demande, et la recherche (dossiers que la base me permet d'ouvrir). */
function PersonnesDuPole() {
  const sb = createClient();
  const { aller, poles } = useAdmin();
  const [lignes, setLignes] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    sb.rpc('liste_demandes_bo', { p_pole: null, p_etat: 'toutes' }).then(({ data, error }) => {
      if (error) { setErr(erreurDossier(error, 'La liste n’a pas pu être chargée.')); setLignes([]); return; }
      setLignes((data as R[]) ?? []);
    });
  }, [sb]);
  const personnes = useMemo(() => {
    const m = new Map<string, { id: string; nom: string; ouvertes: number; total: number; poles: Set<string> }>();
    (lignes ?? []).filter((l) => l.personne_id).forEach((l) => {
      const x = m.get(l.personne_id) ?? { id: l.personne_id, nom: l.personne || 'Sans nom', ouvertes: 0, total: 0, poles: new Set<string>() };
      x.total++; if (estOuverte(l.statut)) x.ouvertes++; if (l.pole) x.poles.add(l.pole);
      m.set(l.personne_id, x);
    });
    return [...m.values()].filter((x) => correspond(q, x.nom)).sort((a, b) => b.ouvertes - a.ouvertes || a.nom.localeCompare(b.nom, 'fr'));
  }, [lignes, q]);

  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">{poles.length ? (poles.length > 1 ? 'Mes pôles' : poles[0].nom) : 'Mes suivis'}</p><h1>Personnes</h1></div></header>
      <p className="ad-resume">Cherchez une personne par son nom, son téléphone ou un numéro DK- ou DOS- : vous ouvrez les dossiers que vos droits permettent (demandes de votre pôle, familles qui ont accepté le partage, personnes que vous suivez).</p>
      <RecherchePersonne grande />
      <h2 className="ad-h2">Les personnes de vos demandes {lignes && <span className="ad-compte">{personnes.length}</span>}</h2>
      {err && <p className="erreur" role="alert">{err}</p>}
      {lignes && lignes.length > 0 && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrer par nom" aria-label="Filtrer par nom" />}
      {!lignes ? <Chargement /> : !personnes.length ? (!err && <Vide titre="Personne pour le moment." texte="Quand une famille fait une demande à votre pôle, la personne apparaît ici." />) : (
        <ul className="ad-liste">
          {personnes.map((p) => (
            <li key={p.id}>
              <button type="button" className="ad-ligne-membre" onClick={() => aller('dossier', p.id)}>
                <span className="ad-init" aria-hidden="true">{initiales({ prenom: p.nom.split(' ')[0], nom: p.nom.split(' ').slice(1).join(' ') })}</span>
                <span className="ad-lm-txt">
                  <b>{p.nom}</b>
                  <span>{[...p.poles].join(', ')}</span>
                  <span className="ad-lm-tags">{p.ouvertes > 0 && <em className="att">{p.ouvertes} en cours</em>}<em>{p.total} dossier{p.total > 1 ? 's' : ''}</em></span>
                </span>
                <Ico n="suite" />
              </button>
            </li>))}
        </ul>)}
    </div>
  );
}
