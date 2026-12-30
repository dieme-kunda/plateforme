'use client';
// Dossier de la personne (#dossier/<personne>[/<demande>] ou #dossier/m/<profil>[/<demande>]).
// Une seule lecture : dossier_personne(), filtrée par la base selon les droits de chacun. Une rubrique que la base
// ne renvoie pas n'apparaît pas (pas d'onglet vide). Chaque ouverture est inscrite au journal par la base.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { erreurDossier, lireParamDossier, nomPersonne, prenomDe, type Dossier } from '@/lib/dossier';
import { Chargement, Ico, Vide, useAdmin } from '../outils';
import FeuilleNaissance, { BUREAU_NAISSANCE } from '../FeuilleNaissance';
import EnteteDossier from './EnteteDossier';
import ListeDossiers, { useOuvrirDemande } from './ListeDossiers';
import FamilleDossier from './FamilleDossier';
import NotesPersonne from './NotesPersonne';
import { ActivitesDossier, ChronologieDossier, FicheDossier, FinancesDossier, SuiviDossier } from './Blocs';
import CourrierPersonne, { useCourrierPersonne } from '@/components/courrier/CourrierPersonne';
import '@/components/guides/guides.css';

type Onglet = 'dossiers' | 'famille' | 'fiche' | 'chrono' | 'activites' | 'suivi' | 'notes' | 'finances' | 'courrier';

export default function DossierPersonne({ param }: { param?: string }) {
  const sb = createClient();
  const { aller, moi, membres, rechargerMembres } = useAdmin();
  const [naissance, setNaissance] = useState(false);
  const cible = useMemo(() => lireParamDossier(param), [param]);
  const [d, setD] = useState<Dossier | null>(null);
  const [err, setErr] = useState('');
  const [onglet, setOnglet] = useState<Onglet | null>(null);
  const ouvrirDemande = useOuvrirDemande();
  // L13 : courrier extérieur des dossiers que je suis (null : base sans L13 ; [] : rien à montrer)
  const courrier = useCourrierPersonne(d?.identite.personne_id);

  const charger = useCallback(async () => {
    if (!cible.personne && !cible.profil) { setErr('Aucune personne choisie.'); return; }
    const { data, error } = await sb.rpc('dossier_personne', cible.personne ? { p_personne: cible.personne } : { p_profil: cible.profil });
    if (error || !data) { setErr(erreurDossier(error, 'Le dossier n’a pas pu être chargé. Vérifiez la connexion, puis réessayez.')); setD(null); return; }
    setErr(''); setD(data as Dossier);
  }, [sb, cible.personne, cible.profil]);
  useEffect(() => { setD(null); setErr(''); setOnglet(null); charger(); }, [charger]);

  const retour = () => (history.length > 1 ? history.back() : aller('personnes'));
  if (err) return (
    <div className="ad-page">
      <button className="lien ad-retour" onClick={retour}><Ico n="retour" /> Retour</button>
      <Vide titre="Dossier indisponible" texte={err}><button className="btn o sm" onClick={charger}>Réessayer</button></Vide>
    </div>);
  if (!d) return <div className="ad-page"><Chargement texte="Ouverture du dossier…" /></div>;

  const nom = nomPersonne(d.identite);
  const prenom = prenomDe(d.identite) || nom;
  const notes = d.notes ?? [];
  const onglets: [Onglet, string, number?][] = [];
  if (d.dossiers || d.demandes_pour_proches) onglets.push(['dossiers', 'Dossiers', (d.dossiers?.length ?? 0) + (d.demandes_pour_proches?.length ?? 0)]);
  onglets.push(['famille', 'Famille']);
  onglets.push(['fiche', 'Fiche']);
  if (d.chronologie?.length) onglets.push(['chrono', 'Chronologie']);
  if (d.activites?.length) onglets.push(['activites', 'Activités', d.activites.length]);
  if (d.suivi?.length) onglets.push(['suivi', 'Suivi', d.suivi.length]);
  if (d.droits.peut_noter || notes.length) onglets.push(['notes', 'Notes', notes.length]);
  if (d.finances) onglets.push(['finances', 'Finances']);
  if (courrier?.length) onglets.push(['courrier', 'Courrier extérieur', courrier.reduce((n, l) => n + l.non_lus, 0) || undefined]);
  const actif: Onglet = onglet && onglets.some(([k]) => k === onglet) ? onglet : cible.demande && onglets.some(([k]) => k === 'dossiers') ? 'dossiers' : (d.dossiers?.length ? 'dossiers' : 'famille');

  // « Retour à la demande » quand on vient d'une demande que l'on traite
  const demandeOrigine = cible.demande ? [...(d.dossiers ?? []), ...(d.demandes_pour_proches ?? [])].find((x) => x.id === cible.demande) : undefined;
  const versOrigine = demandeOrigine ? ouvrirDemande(demandeOrigine) : null;

  return (
    <div className="ad-page ad-dossier">
      {versOrigine
        ? <button className="lien ad-retour" onClick={versOrigine}><Ico n="retour" /> Retour à la demande {demandeOrigine?.numero ?? ''}</button>
        : <button className="lien ad-retour" onClick={retour}><Ico n="retour" /> Retour</button>}
      <EnteteDossier d={d} versNotes={onglets.some(([k]) => k === 'notes') && d.droits.peut_noter ? () => setOnglet('notes') : undefined} />
      {/* carte_renouvellement : correction de la date de naissance d'un membre (secrétariat, trésorerie, présidence) */}
      {d.identite.profil_id && d.identite.profil_id !== moi?.id && BUREAU_NAISSANCE.includes(moi?.fonction_bureau) && (<>
        <div className="es-actions" style={{ marginTop: 0 }}><button type="button" className="btn o sm" onClick={() => setNaissance(true)}>Corriger la date de naissance</button></div>
        <FeuilleNaissance ouverte={naissance} m={{ id: d.identite.profil_id, prenom: d.identite.prenom, nom: d.identite.nom, date_naissance: membres.find((x) => x.id === d.identite.profil_id)?.date_naissance }} fermer={() => setNaissance(false)} recharger={async () => { await Promise.all([charger(), rechargerMembres()]); }} />
      </>)}

      <nav className="ad-do-onglets" aria-label={`Dossier de ${prenom}`}>
        {onglets.map(([k, l, n]) => (
          <button key={k} type="button" className="puce-choix" aria-pressed={actif === k} onClick={() => setOnglet(k)}>
            {l}{n !== undefined && n > 0 && <span className="ad-compte">{n}</span>}</button>))}
      </nav>

      {actif === 'dossiers' && <ListeDossiers dossiers={d.dossiers} pourProches={d.demandes_pour_proches} focus={cible.demande} prenom={prenom} />}
      {actif === 'famille' && <FamilleDossier personneId={d.identite.personne_id} nom={nom} foyers={d.foyers} />}
      {actif === 'fiche' && <FicheDossier d={d} />}
      {actif === 'chrono' && d.chronologie && <ChronologieDossier lignes={d.chronologie} />}
      {actif === 'activites' && d.activites && <ActivitesDossier activites={d.activites} personneId={d.identite.personne_id} />}
      {actif === 'suivi' && d.suivi && <SuiviDossier suivi={d.suivi} />}
      {actif === 'notes' && <NotesPersonne personneId={d.identite.personne_id} notes={notes} peutNoter={d.droits.peut_noter} recharger={charger} />}
      {actif === 'finances' && d.finances && <FinancesDossier f={d.finances} />}
      {actif === 'courrier' && courrier && <CourrierPersonne lignes={courrier} prenom={prenom} focus={cible.demande} />}
    </div>
  );
}
