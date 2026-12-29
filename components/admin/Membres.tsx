'use client';
// Membres : liste lisible, recherche, filtres en puces, export ; fiche membre complète.
// Source : liste_membres_bo() (chargée par app/admin/page.tsx) : jamais le lien d'alliance (« Par le mariage »), ni père, mère,
// conjoint ; formule et cotisation vides pour qui n'a pas voit_finances(). Repli sur profils tant que la base n'a pas la fonction.
// L4 : ouvert au secrétariat et à la présidence (lecture ; encaisser, rôles et suspension restent à leurs titulaires) ;
// « Sortie et fin de compte » : décès, démission ou exclusion, effacement, parent de rattachement ; retrait d'un pôle avec
// l'aperçu des dossiers confiés ; demandes de suppression ; membre sans e-mail (D19, ouvert après le forum).
import { paysProbable, telComposer, telCsv, telLisible, telWhatsapp } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { FORMULES, OBJETS_PAIEMENT, MOYENS, STATUTS_DEMANDE, TON_STATUT, FONCTIONS, POLES, fmtDate } from '@/lib/donnees';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, correspond, estCotisant, etatCarte, eur, exporterCsv, initiales, messageErreur, nomDe, useAdmin, type R } from './outils';
import { phraseJournal, useNomsJournal } from './Journal';
import DoublonsArbre from './Doublons';
import DesaccordsFiches from './DesaccordsFiches';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { CarteSuppression, resumeDeces } from './DecesSignales';
import MembreSansEmail from './MembreSansEmail';

type Filtre = 'tous' | 'sans_carte' | 'active' | 'expiree' | 'suspendue' | 'cotisants' | 'seniors' | 'retard' | 'echeance' | 'benevoles' | 'intervenants' | 'gouvernement' | 'reprendre' | 'inacheves';

export default function Membres({ param }: { param?: string }) {
  const { membres, aller } = useAdmin();
  if (param && param !== 'reprendre' && membres.some((m) => m.id === param)) return <FicheMembre id={param} retour={() => aller('membres')} />;
  return <ListeMembres filtreDepart={param === 'reprendre' ? 'reprendre' : undefined} />;
}

function ListeMembres({ filtreDepart }: { filtreDepart?: Filtre }) {
  const sb = createClient();
  const { membres, aller, finances, gouv, secretariat } = useAdmin();
  const [q, setQ] = useState('');
  const [suppressions, setSuppressions] = useState<R[]>([]);
  const [sansEmail, setSansEmail] = useState(false);
  useEffect(() => {
    if (!gouv && !secretariat) return;
    sb.from('demandes_suppression_compte').select('profil_id,demande_le,motif,statut').eq('statut', 'en_attente').order('demande_le')
      .then(({ data }) => setSuppressions((data as R[]) ?? []), () => setSuppressions([]));
  }, [sb, gouv, secretariat]);
  const [filtre, setFiltre] = useState<Filtre>(filtreDepart ?? 'tous');
  const [n, setN] = useState(50);
  const [aReprendre, setAReprendre] = useState<Set<string> | null>(null);
  useEffect(() => {
    sb.rpc('fiches_a_reprendre').then(({ data }) => {
      setAReprendre(new Set(((data as R[]) ?? []).filter((f) => !f.parents_saisis || !f.foyer_saisi).map((f) => f.id)));
    });
  }, [sb]);
  const dans30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const signes = membres.filter((m) => m.charte_signee_le);
  const test: Record<Filtre, (m: R) => boolean> = {
    tous: (m) => !!m.charte_signee_le,
    sans_carte: (m) => !!m.charte_signee_le && etatCarte(m).cle === 'sans_carte',
    active: (m) => etatCarte(m).cle === 'active',
    expiree: (m) => etatCarte(m).cle === 'expiree',
    suspendue: (m) => etatCarte(m).cle === 'suspendue',
    cotisants: (m) => estCotisant(m) && m.formule === 'cotisant',
    seniors: (m) => estCotisant(m) && m.formule === 'senior',
    // tresorerie : cotisant ou senior, carte active, cotisation plus à jour (la relance douce J+7 part dans son espace)
    retard: (m) => (m.formule === 'cotisant' || m.formule === 'senior') && etatCarte(m).cle === 'active' && !!m.cotisation_a_jour_jusquau && m.cotisation_a_jour_jusquau < aujourdhui(),
    echeance: (m) => etatCarte(m).cle === 'active' && !!m.carte_valide_jusquau && m.carte_valide_jusquau <= dans30,
    benevoles: (m) => !!m.benevole,
    intervenants: (m) => !!m.intervenant,
    gouvernement: (m) => m.role === 'gouvernement' || m.role === 'admin',
    reprendre: (m) => !!aReprendre?.has(m.id),
    inacheves: (m) => !m.charte_signee_le,
  };
  const compte = (f: Filtre) => membres.filter(test[f]).length;
  const vus = useMemo(() => membres.filter(test[filtre]).filter((m) => correspond(q, m.prenom, m.nom, m.email, m.telephone, m.numero_membre, m.ville, m.village, m.metier))
    .sort((a, b) => `${a.nom ?? ''} ${a.prenom ?? ''}`.localeCompare(`${b.nom ?? ''} ${b.prenom ?? ''}`, 'fr')), [membres, filtre, q, aReprendre]); // eslint-disable-line react-hooks/exhaustive-deps

  const exporter = () => exporterCsv(`membres-dieme-kunda-${aujourdhui()}.csv`,
    ['Numéro', 'Prénom', 'Nom', 'E-mail', 'Téléphone', 'Ville', 'Département', 'Village', 'Carte', 'Valable jusqu’au', 'Formule', 'Cotisation à jour jusqu’au', 'Bénévole', 'Intervenant', 'Charte signée le'],
    vus.map((m) => [m.numero_membre, m.prenom, m.nom, m.email, telCsv(m.telephone, paysProbable(m)), m.ville, m.departement, m.village, etatCarte(m).libelle,
      m.carte_valide_jusquau ?? '', FORMULES[m.formule] ?? '', m.cotisation_a_jour_jusquau ?? '', m.benevole ? 'oui' : '', m.intervenant ? 'oui' : '',
      m.charte_signee_le ? fmtDate(m.charte_signee_le, { dateStyle: 'short' }) : '']));

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div><p className="lab">La maison</p><h1>Membres <span className="ad-titre-n">{signes.length}</span></h1></div>
        <div className="ad-barre">
          {(gouv || secretariat) && <button className="btn o sm" onClick={() => setSansEmail(true)}><Ico n="plus" /> Membre sans e-mail</button>}
          <button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter en tableur</button>
        </div>
      </header>
      {suppressions.length > 0 && (
        <section className="ad-pile" aria-labelledby="t-suppr">
          <h2 id="t-suppr" className="ad-h2">Suppressions de compte demandées <span className="ad-compte">{suppressions.length}</span></h2>
          <ul className="ad-liste">{suppressions.map((x) => (
            <CarteSuppression key={x.profil_id} s={x} nom={nomDe(membres.find((m) => m.id === x.profil_id))} ouvrir={() => aller('membres', x.profil_id)} />))}</ul>
        </section>)}
      <MembreSansEmail ouverte={sansEmail} fermer={() => setSansEmail(false)} />
      <DoublonsArbre />
      <DesaccordsFiches />
      <input className="input ad-grande-recherche" type="search" placeholder="Rechercher un nom, un téléphone, un numéro, une ville…" value={q}
        onChange={(e) => { setQ(e.target.value); setN(50); }} aria-label="Rechercher un membre" />
      <Puces<Filtre> label="Filtrer les membres" valeur={filtre} changer={(f) => { setFiltre(f); setN(50); }} options={[
        ['tous', 'Tous', compte('tous')], ['sans_carte', 'Sans carte', compte('sans_carte')], ['active', 'Carte active', compte('active')],
        ['echeance', 'Échéance < 30 j', compte('echeance')], ['expiree', 'Expirée', compte('expiree')], ['suspendue', 'Suspendue', compte('suspendue')],
        ...(finances ? [['cotisants', 'Cotisants', compte('cotisants')], ['seniors', 'Seniors', compte('seniors')], ['retard', 'En retard', compte('retard')]] as [Filtre, string, number][] : []), ['benevoles', 'Bénévoles', compte('benevoles')],
        ['intervenants', 'Intervenants', compte('intervenants')], ['gouvernement', 'Gouvernement', compte('gouvernement')],
        ['reprendre', 'Fiche famille à reprendre', aReprendre ? compte('reprendre') : undefined], ['inacheves', 'Inscription inachevée', compte('inacheves')],
      ]} />
      <p className="ad-resume"><b>{vus.length}</b> personne{vus.length > 1 ? 's' : ''}</p>
      {!vus.length ? <Vide titre="Personne ne correspond." texte="Essayez un autre filtre ou une autre orthographe." /> : (
        <ul className="ad-liste">
          {vus.slice(0, n).map((m) => {
            const c = etatCarte(m);
            return (
              <li key={m.id}>
                <button className="ad-ligne-membre grand" onClick={() => aller('membres', m.id)}>
                  <span className="ad-init" aria-hidden="true">{initiales(m)}</span>
                  <span className="ad-lm-txt">
                    <b>{nomDe(m)}</b>
                    <span>{[m.numero_membre, m.telephone, m.ville].filter(Boolean).join(' · ') || m.email}</span>
                    <span className="ad-lm-tags">
                      {estCotisant(m) && <em>{FORMULES[m.formule]}</em>}
                      {filtre === 'retard' && <em>Cotisation due depuis le {fmtDate(m.cotisation_a_jour_jusquau, { dateStyle: 'short' })}</em>}
                      {m.benevole && <em>Bénévole</em>}{m.intervenant && <em>Intervenant</em>}
                      {(m.role === 'gouvernement' || m.role === 'admin') && <em>Gouvernement</em>}
                    </span>
                  </span>
                  <span className={`pastille ${c.ton}`}>{c.libelle}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {vus.length > n && <button className="btn o" onClick={() => setN(n + 100)}>Afficher plus ({vus.length - n})</button>}
    </div>
  );
}

type OngletFiche = 'resume' | 'famille' | 'paiements' | 'demandes' | 'journal';

function FicheMembre({ id, retour }: { id: string; retour: () => void }) {
  const sb = createClient();
  const { membres, encaisser, admin, rechargerMembres, moi, finances, aller, gouv, tresorerie } = useAdmin();
  const m = membres.find((x) => x.id === id)!;
  const [onglet, setOnglet] = useState<OngletFiche>('resume');
  const [feuille, setFeuille] = useState<'' | 'roles' | 'suspendre' | 'lever' | 'sortie' | 'naissance'>('');
  const [compte, setCompte] = useState<R | null>(null);
  const lireCompte = useCallback(async () => {
    const { data, error } = await sb.rpc('etat_compte_bo', { p_profil: id });
    setCompte(error ? null : (data as R));
  }, [sb, id]);
  useEffect(() => { lireCompte(); }, [lireCompte]);
  const finCompte = compte?.decede_le ? `Décédé(e) le ${fmtDate(compte.decede_le, { dateStyle: 'long' })}`
    : compte?.efface_le ? 'Compte effacé' : compte?.sortie_le ? (compte.sortie_type === 'exclusion' ? 'Exclu(e) de la maison' : 'A quitté la maison (démission)') : '';
  const c = etatCarte(m);
  const tel = telComposer(m.telephone, paysProbable(m));
  const wa = telWhatsapp(m.telephone, paysProbable(m)) || null;
  const aidePar = m.saisie_aidee_par ? membres.find((x) => x.id === m.saisie_aidee_par) ?? null : null;

  return (
    <div className="ad-page">
      <button className="lien ad-retour" onClick={retour}><Ico n="retour" /> Tous les membres</button>
      <header className="ad-fiche-tete">
        <span className="ad-init xl" aria-hidden="true">{initiales(m)}</span>
        <div className="ad-fiche-id">
          <h1>{nomDe(m)}</h1>
          <p>{[m.numero_membre, m.village, m.ville].filter(Boolean).join(' · ')}</p>
          <div className="ad-fiche-pastilles">
            <span className={`pastille ${c.ton} grande`}>{c.libelle}</span>
            {estCotisant(m) && <span className="pastille ok grande">{FORMULES[m.formule]} à jour</span>}
            {m.role !== 'membre' && <span className="pastille grande">{m.role === 'admin' ? 'Administrateur' : 'Gouvernement'}</span>}
            {finCompte && <span className="pastille err grande">{finCompte}</span>}
            {compte?.suppression?.statut === 'en_attente' && <span className="pastille att grande">Suppression demandée</span>}
            {compte?.mineur && compte?.foyer_parent && <span className="pastille grande">Rattaché(e) à {compte.foyer_parent}</span>}
          </div>
          {tel && <div className="ad-fiche-contact">
            <a className="btn o sm" href={`tel:${tel}`}><Ico n="tel" /> Appeler</a>
            {wa && <a className="btn o sm" href={wa} target="_blank" rel="noopener noreferrer"><Ico n="message" /> WhatsApp</a>}
          </div>}
        </div>
      </header>
      <div className="ad-fiche-actions">
        {tresorerie && !compte?.decede_le && !compte?.efface_le && <button className="btn xl" onClick={() => encaisser(m)}><Ico n="caisse" /> Encaisser</button>}
        <button className="btn o" onClick={() => aller('dossier', `m/${m.id}`)}><Ico n="dossier" /> Son dossier, son fromager, lui écrire</button>
        {gouv && <button className="btn o" onClick={() => setFeuille('roles')}>Rôles et pôles</button>}
        {gouv && (c.cle === 'suspendue' ? <button className="btn o" onClick={() => setFeuille('lever')}>Lever la suspension</button>
          : c.cle !== 'sans_carte' && <button className="btn o ad-danger-o" onClick={() => setFeuille('suspendre')}>Suspendre la carte</button>)}
        {compte && <button className="btn o" onClick={() => setFeuille('sortie')}>Sortie et fin de compte</button>}
        {BUREAU_NAISSANCE.includes(moi?.fonction_bureau) && <button className="btn o" onClick={() => setFeuille('naissance')}>Corriger la date de naissance</button>}
      </div>
      <Puces<OngletFiche> label="Rubriques de la fiche" valeur={onglet} changer={setOnglet}
        options={[['resume', 'Résumé'], ['famille', 'Famille'], ...(finances ? [['paiements', 'Paiements'] as [OngletFiche, string]] : []), ['demandes', 'Demandes'], ['journal', 'Journal']]} />
      {onglet === 'resume' && <Resume m={m} aidePar={aidePar} />}
      {onglet === 'famille' && <FamilleMembre m={m} />}
      {onglet === 'paiements' && finances && <PaiementsMembre id={m.id} />}
      {onglet === 'demandes' && <DemandesMembre id={m.id} />}
      {onglet === 'journal' && <JournalMembre id={m.id} />}

      <FeuilleRoles ouverte={feuille === 'roles'} m={m} admin={admin} fermer={() => setFeuille('')} recharger={rechargerMembres} />
      <FeuilleSuspension ouverte={feuille === 'suspendre' || feuille === 'lever'} lever={feuille === 'lever'} m={m} parQui={nomDe(moi)}
        fermer={() => setFeuille('')} recharger={rechargerMembres} sb={sb} />
      <FeuilleNaissance ouverte={feuille === 'naissance'} m={m} fermer={() => setFeuille('')} recharger={rechargerMembres} />
      {compte && <FeuilleSortie ouverte={feuille === 'sortie'} m={m} compte={compte} gouv={gouv} moiId={moi.id}
        fermer={() => setFeuille('')} recharger={async () => { await Promise.all([rechargerMembres(), lireCompte()]); }} />}
    </div>
  );
}

function Ligne({ l, v }: { l: string; v: any }) {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) return null;
  return <div className="ad-fl"><span>{l}</span><div>{Array.isArray(v) ? v.join(', ') : v}</div></div>;
}

function Resume({ m, aidePar }: { m: R; aidePar?: R | null }) {
  const { finances } = useAdmin();
  const sb = createClient();
  const [refs, setRefs] = useState<{ langues: R; competences: R; village?: string }>({ langues: {}, competences: {} });
  useEffect(() => {
    Promise.all([
      sb.from('ref_langues').select('code,libelle'), sb.from('ref_competences').select('code,libelle'),
      m.village_id ? sb.from('villages').select('nom').eq('id', m.village_id).maybeSingle() : Promise.resolve({ data: null }),
    ]).then(([l, c, v]: any[]) => setRefs({
      langues: Object.fromEntries((l.data ?? []).map((x: R) => [x.code, x.libelle])),
      competences: Object.fromEntries((c.data ?? []).map((x: R) => [x.code, x.libelle])),
      village: v?.data?.nom,
    }));
  }, [sb, m.village_id]);
  const DISPO: R = { soir_semaine: 'Le soir en semaine', weekend: 'Le week-end', vacances: 'Pendant les vacances', ponctuel: 'Ponctuellement', a_distance: 'À distance' };
  const APPORT: R = { temps: 'Du temps', competence: 'Une compétence', trajet: 'Des trajets', materiel: 'Du matériel', don: 'Des dons', reseau: 'Son réseau', stage: 'Accueillir un jeune' };
  const oui = (b: any) => (b ? 'Oui' : 'Non');
  return (
    <div className="ad-grille-fiche">
      <section className="panneau">
        <h2 className="ad-h2">Carte et participation</h2>
        <Ligne l="Carte" v={etatCarte(m).libelle} />
        <Ligne l="Valable jusqu’au" v={m.carte_valide_jusquau && fmtDate(m.carte_valide_jusquau, { dateStyle: 'long' })} />
        {finances && <>
        <Ligne l="Formule" v={FORMULES[m.formule]} />
        <Ligne l="Formule souhaitée" v={m.formule_souhaitee && FORMULES[m.formule_souhaitee]} />
        <Ligne l="Cotisation à jour jusqu’au" v={m.cotisation_a_jour_jusquau && fmtDate(m.cotisation_a_jour_jusquau, { dateStyle: 'long' })} />
        </>}
        <Ligne l="Rôles" v={[m.benevole && 'Bénévole', m.intervenant && 'Intervenant'].filter(Boolean).join(', ') || 'Aucun'} />
        <Ligne l="Charte signée" v={m.charte_signee_le ? fmtDate(m.charte_signee_le, { dateStyle: 'long', timeStyle: 'short' }) : 'Pas encore'} />
        <Ligne l="Inscription aidée par" v={aidePar ? nomDe(aidePar) : m.saisie_aidee ? 'Oui (saisie aidée)' : null} />
        <Ligne l="Compte créé le" v={m.created_at && fmtDate(m.created_at, { dateStyle: 'long' })} />
      </section>
      <section className="panneau">
        <h2 className="ad-h2">Coordonnées</h2>
        <Ligne l="E-mail" v={m.email} />
        <Ligne l="Téléphone" v={m.telephone ? telLisible(m.telephone, paysProbable(m)) : m.telephone} />
        <Ligne l="Né(e) le" v={m.date_naissance && fmtDate(m.date_naissance, { dateStyle: 'long' })} />
        <Ligne l="Ville" v={[m.ville, m.departement && `(${m.departement})`, m.pays && m.pays !== 'France' ? m.pays : ''].filter(Boolean).join(' ')} />
        <Ligne l="Présenté par" v={m.parrain} />
        <Ligne l="Village d’origine" v={refs.village ?? m.village} />
      </section>
      <section className="panneau">
        <h2 className="ad-h2">Ce que la personne apporte</h2>
        <Ligne l="Métier" v={m.metier} />
        <Ligne l="Langues" v={(m.langues_codes ?? []).map((k: string) => refs.langues[k] ?? k).concat(m.langues && !(m.langues_codes ?? []).length ? [m.langues] : [])} />
        <Ligne l="Compétences" v={(m.competences_codes ?? []).map((k: string) => refs.competences[k] ?? k)} />
        <Ligne l="Précisions" v={m.competences} />
        <Ligne l="Disponibilités" v={(m.disponibilites_codes ?? []).map((k: string) => DISPO[k] ?? k).concat(m.disponibilites && !(m.disponibilites_codes ?? []).length ? [m.disponibilites] : [])} />
        <Ligne l="Peut apporter" v={(m.apport_codes ?? []).map((k: string) => APPORT[k] ?? k).concat(m.apport && !(m.apport_codes ?? []).length ? [m.apport] : [])} />
      </section>
      <section className="panneau">
        <h2 className="ad-h2">Consentements</h2>
        <Ligne l="Données personnelles" v={oui(m.consentement_rgpd)} />
        <Ligne l="Répertoire des membres" v={oui(m.visible_annuaire)} />
        <Ligne l="Photos et vidéos" v={oui(m.consentement_image)} />
        <Ligne l="Nouvelles par message" v={oui(m.consentement_nouvelles)} />
      </section>
    </div>
  );
}

// Famille : le gouvernement « gère » toutes les fiches du registre ; on lit l'arbre resserré (1 génération) de la personne.
function FamilleMembre({ m }: { m: R }) {
  const sb = createClient();
  const [etat, setEtat] = useState<{ arbre?: R; err?: string; personne?: string | null } | null>(null);
  useEffect(() => {
    (async () => {
      // V5 (I5) : la fiche personne vient de liste_membres_bo (personne_id) ; plus de lecture directe de personnes
      const p = m.personne_id ? { id: m.personne_id as string } : null;
      if (!p) { setEtat({ personne: null }); return; }
      const { data, error } = await sb.rpc('arbre', { p_personne: p.id, p_generations: 1, p_collateraux: false });
      setEtat(error ? { err: messageErreur(error), personne: p.id } : { arbre: data as R, personne: p.id });
    })();
  }, [sb, m.id]);
  if (!etat) return <Chargement />;
  // V5 (I5) : ni Père, ni Mère, ni Conjoint (champs de l'ancien formulaire, jamais renvoyés par liste_membres_bo)
  const anciens: [string, any][] = [['Enfants', m.enfants], ['Frères et sœurs', m.fratrie], ['Arrivée des parents', m.annee_arrivee_parents]];
  const aAnciens = anciens.some(([, v]) => v && String(v).trim());
  const noeuds: R[] = (etat.arbre?.noeuds ?? []).filter((n: R) => n.id !== etat.personne && n.niveau !== 'masque');
  const liens: R[] = etat.arbre?.liens ?? [];
  const conjoints = new Set(liens.filter((l) => l.type === 'conjoint' && (l.de === etat.personne || l.vers === etat.personne)).map((l) => (l.de === etat.personne ? l.vers : l.de)));
  const groupes: [string, R[]][] = [
    ['Parents', noeuds.filter((n) => n.generation === 1)],
    ['Conjoint(e)', noeuds.filter((n) => conjoints.has(n.id))],
    ['Frères et sœurs', noeuds.filter((n) => n.generation === 0 && !conjoints.has(n.id))],
    ['Enfants', noeuds.filter((n) => n.generation === -1)],
  ];
  const age = (n: R) => n.date_naissance ? `né(e) le ${fmtDate(n.date_naissance, { dateStyle: 'medium' })}` : n.annee_naissance ? `né(e) en ${n.annee_naissance}` : '';
  return (
    <div className="ad-pile">
      {etat.err && <p className="erreur">Fromager indisponible : {etat.err}</p>}
      {etat.personne === null && <p className="muted">Cette personne n’a pas encore de fiche dans le registre des familles.</p>}
      {etat.arbre && (
        <div className="ad-grille-fiche">
          {groupes.map(([titre, l]) => (
            <section key={titre} className="panneau">
              <h2 className="ad-h2">{titre}</h2>
              {!l.length ? <p className="muted">Personne de saisi.</p> : (
                <ul className="ad-famille">
                  {l.map((n) => (
                    <li key={n.id}>
                      <b>{[n.prenom, n.nom].filter(Boolean).join(' ') || 'Fiche protégée'}</b>
                      <span>{[n.mineur && 'Mineur', age(n), n.decede && 'Décédé(e)', n.village, n.est_membre && 'Membre'].filter(Boolean).join(' · ')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
      {aAnciens && (
        <section className="panneau">
          <h2 className="ad-h2">Saisie ancienne (texte libre, à reprendre avec la personne)</h2>
          {anciens.map(([l, v]) => <Ligne key={l} l={l} v={v} />)}
        </section>
      )}
      <p className="small">L’origine du conjoint n’est jamais affichée ici : elle reste dans le foyer.</p>
    </div>
  );
}

function PaiementsMembre({ id }: { id: string }) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  useEffect(() => { sb.from('paiements').select('*').eq('profil_id', id).order('created_at', { ascending: false }).then(({ data }) => setL(data ?? [])); }, [sb, id]);
  if (!l) return <Chargement />;
  if (!l.length) return <Vide titre="Aucun paiement enregistré." />;
  return (
    <ul className="ad-liste">
      {l.map((p) => (
        <li key={p.id} className="ad-item">
          <div className="ad-item-txt"><b>{p.sens === 'remboursement' ? 'Remboursement · ' : ''}{OBJETS_PAIEMENT[p.objet]}</b><span>Reçu {p.numero_recu} · {MOYENS[p.moyen] ?? p.moyen} · {fmtDate(p.created_at, { dateStyle: 'medium' })}{p.sens === 'remboursement' && p.note ? ` · ${p.note}` : ''}</span></div>
          <b className={`ad-montant${p.sens === 'remboursement' ? ' negatif' : ''}`}>{p.sens === 'remboursement' ? '− ' : ''}{eur(p.montant)}</b>
        </li>
      ))}
    </ul>
  );
}

/** Demandes du membre : résumé donné par dossier_personne (ses dossiers + ceux faits pour ses proches) ; le gouvernement ne lit
 *  plus la table demandes (D1). Repli sur la lecture directe tant que la base n'a pas la fonction. */
function DemandesMembre({ id }: { id: string }) {
  const sb = createClient();
  const { aller } = useAdmin();
  const [l, setL] = useState<R[] | null>(null);
  useEffect(() => {
    (async () => {
      const r = await sb.rpc('dossier_personne', { p_profil: id });
      if (!r.error && r.data) {
        const dsr = r.data as R;
        setL([...((dsr.dossiers as R[]) ?? []), ...((dsr.demandes_pour_proches as R[]) ?? []).map((x) => ({ ...x, pour_proche: true }))]);
        return;
      }
      const { data } = await sb.from('demandes').select('id,objet,statut,urgente,created_at,services(nom)').eq('auteur_id', id).order('created_at', { ascending: false });
      setL(((data as R[]) ?? []).map((x) => ({ ...x, service: x.services?.nom })));
    })();
  }, [sb, id]);
  if (!l) return <Chargement />;
  return (
    <div className="ad-pile">
      {!l.length ? <Vide titre="Aucune demande visible." /> : (
        <ul className="ad-liste">
          {l.map((d) => {
            const conf = d.niveau === 'confidentiel';
            return (
              <li key={d.id}><button className="ad-ligne-membre" onClick={() => aller('demandes', d.id)}>
                <span className="ad-lm-txt"><b>{conf ? 'Accompagnement confidentiel' : d.objet ?? d.service}</b>
                  <span>{[d.numero, conf ? '' : d.service, d.pour_proche ? 'pour un proche' : '', fmtDate(d.created_at, { dateStyle: 'medium' })].filter(Boolean).join(' · ')}</span></span>
                <span className={`pastille ${TON_STATUT[d.statut] ?? ''}`}>{STATUTS_DEMANDE[d.statut]}</span>
              </button></li>);
          })}
        </ul>
      )}
      <p className="small">Les demandes de santé n’apparaissent qu’au référent et à la direction du pôle Solidarité.</p>
    </div>
  );
}

function JournalMembre({ id }: { id: string }) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  useEffect(() => { sb.from('journal').select('*').or(`personne_id.eq.${id},objet_id.eq.${id},acteur_id.eq.${id}`)  /* intégration L3 : personne_id (journal classé) */.order('le', { ascending: false }).limit(100).then(({ data }) => setL(data ?? [])); }, [sb, id]);
  const noms = useNomsJournal(l ?? []);
  if (!l) return <Chargement />;
  if (!l.length) return <Vide titre="Rien au journal pour cette personne." />;
  return (
    <ul className="ad-journal">
      {l.map((j) => <li key={j.id}><time>{fmtDate(j.le, { dateStyle: 'short', timeStyle: 'short' })}</time><p>{phraseJournal(j, noms)}</p></li>)}
    </ul>
  );
}

function FeuilleRoles({ ouverte, m, admin, fermer, recharger }: { ouverte: boolean; m: R; admin: boolean; fermer: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [benevole, setBenevole] = useState(false);
  const [intervenant, setIntervenant] = useState(false);
  const [role, setRole] = useState('membre');
  const [poles, setPoles] = useState<R[]>([]);
  const [listePoles, setListePoles] = useState<R[]>(POLES);
  const [ajoutPole, setAjoutPole] = useState('');
  const [ajoutFonction, setAjoutFonction] = useState('charge_mission');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const chargerPoles = useCallback(async () => {
    const { data } = await sb.from('pole_membres').select('pole_id,fonction').eq('profil_id', m.id); setPoles(data ?? []);
  }, [sb, m.id]);
  useEffect(() => {
    if (!ouverte) return;
    setBenevole(!!m.benevole); setIntervenant(!!m.intervenant); setRole(m.role ?? 'membre'); setErr(''); setMsg(''); chargerPoles();
    sb.from('poles').select('id,nom').eq('actif', true).order('ordre').then(({ data }) => { if (data?.length) setListePoles(data); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouverte, m.id, sb, chargerPoles]); // m.id (et non m) : le rechargement des membres ne doit pas effacer le message « Rôles enregistrés »
  const nomPole = (id: string) => listePoles.find((p) => p.id === id)?.nom ?? id;
  const enregistrer = async () => {
    setEnvoi(true); setErr(''); setMsg('');
    // definir_acces explique un refus (au lieu d'ignorer en silence un changement non autorisé)
    const { error } = await sb.rpc('definir_acces', { p_profil: m.id, p_role: role });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    await recharger(); setMsg('Accès enregistré.');
  };
  // Bénévole et intervenant s'enregistrent dès qu'on touche la tuile (comme les pôles)
  const basculer = async (cle: 'benevole' | 'intervenant', v: boolean) => {
    setErr(''); setMsg('');
    if (cle === 'benevole') setBenevole(v); else setIntervenant(v);
    const { error } = await sb.rpc('definir_acces', { p_profil: m.id, [cle === 'benevole' ? 'p_benevole' : 'p_intervenant']: v });
    if (error) { setErr(messageErreur(error)); if (cle === 'benevole') setBenevole(!v); else setIntervenant(!v); return; }
    await recharger(); setMsg(`${cle === 'benevole' ? 'Bénévole' : 'Intervenant'} : ${v ? 'oui' : 'non'}. Enregistré.`);
  };
  const ajouter = async () => {
    if (!ajoutPole) return;
    setErr(''); setMsg('');
    const { data, error } = await sb.rpc('nommer_au_pole', { p_profil: m.id, p_pole: ajoutPole, p_fonction: ajoutFonction });
    if (error) { setErr(messageErreur(error)); return; }
    const fait = `${nomDe(m)} rejoint ${nomPole(ajoutPole)} (${(FONCTIONS[ajoutFonction] ?? ajoutFonction).toLowerCase()}).`;
    setAjoutPole(''); chargerPoles();
    setMsg((data as R)?.nb_postes > 2 ? `${fait} Attention : ${nomDe(m)} a maintenant ${(data as R).nb_postes} postes dans les pôles (la règle est 2 au maximum).` : fait);
  };
  // L4 (C12) : avant de retirer, dire ce qui sera confié à la direction du pôle (dossiers_de_membre) ; la personne perd l'accès.
  const retirer = async (pole: string) => {
    setErr(''); setMsg('');
    const { data: ap } = await sb.rpc('dossiers_de_membre', { p_profil: m.id, p_pole: pole });
    const a = (ap as R) ?? {};
    const charge = [a.dossiers ? `${a.dossiers} dossier${a.dossiers > 1 ? 's' : ''}` : '', a.taches ? `${a.taches} tâche${a.taches > 1 ? 's' : ''}` : ''].filter(Boolean).join(' et ');
    const ok = await confirmer({
      question: `Retirer ${nomDe(m)} du pôle ${nomPole(pole)} ?`,
      detail: `${charge ? `${m.prenom ?? 'Cette personne'} suit ${charge} : ils seront confiés à la direction du pôle, qui est prévenue. ` : ''}Elle n’aura plus accès aux dossiers de ce pôle.`,
      oui: 'Retirer du pôle', non: 'Revenir', danger: true,
    });
    if (!ok) return;
    const { error } = await sb.rpc('retirer_du_pole', { p_profil: m.id, p_pole: pole });
    if (error) { setErr(messageErreur(error)); return; }
    chargerPoles(); setMsg(`${nomDe(m)} est retiré(e) du pôle ${nomPole(pole)}.${charge ? ` ${charge} confié(s) à la direction du pôle.` : ''}`);
  };
  return (
    <Feuille titre={`Rôles et pôles de ${nomDe(m)}`} ouverte={ouverte} fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p>{msg && <p className="succes" role="status">{msg}</p>}
        {admin && role !== m.role && <button className="btn xl plein" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer l’accès'}</button>}</>}>
      <div className="ad-pile">
        {/* « tuiles » (et non « petites ») : à 390 px, « Intervenant » passait sous la coche */}
        <div className="tuiles">
          <button type="button" className="tuile" aria-pressed={benevole} onClick={() => basculer('benevole', !benevole)}><b>Bénévole</b><span>Accueille et scanne les cartes aux événements. A son « Espace bénévole ».</span></button>
          <button type="button" className="tuile" aria-pressed={intervenant} onClick={() => basculer('intervenant', !intervenant)}><b>Intervenant</b><span>Anime un cours, un atelier, une permanence.</span></button>
        </div>
        {admin ? (
          <fieldset className="ad-fs"><legend className="lab">Accès à la plateforme</legend>
            <div className="puces">
              {[['membre', 'Membre'], ['gouvernement', 'Gouvernement'], ['admin', 'Administrateur']].map(([k, l]) => (
                <button key={k} type="button" className="puce-choix" aria-pressed={role === k} onClick={() => setRole(k)}>{l}</button>))}
            </div>
            <small className="aide">Seul un administrateur nomme au gouvernement.</small>
          </fieldset>
        ) : <p className="small">Accès : {m.role === 'admin' ? 'Administrateur' : m.role === 'gouvernement' ? 'Gouvernement' : 'Membre'}. Seul un administrateur peut le changer.</p>}
        <fieldset className="ad-fs"><legend className="lab">Pôles</legend>
          {!poles.length ? <p className="muted">Rattaché à aucun pôle.</p> : (
            <ul className="ad-liste">
              {poles.map((p) => (
                <li key={p.pole_id} className="ad-item">
                  <div className="ad-item-txt"><b>{nomPole(p.pole_id)}</b><span>{FONCTIONS[p.fonction]}</span></div>
                  <button className="btn o sm" onClick={() => retirer(p.pole_id)}>Retirer</button>
                </li>
              ))}
            </ul>
          )}
          <div className="grille2">
            <label className="champ"><span>Ajouter au pôle</span>
              <select className="input" value={ajoutPole} onChange={(e) => setAjoutPole(e.target.value)}>
                <option value="">Choisir…</option>
                {listePoles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select></label>
            <label className="champ"><span>Fonction</span>
              <select className="input" value={ajoutFonction} onChange={(e) => setAjoutFonction(e.target.value)}>
                {Object.entries(FONCTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></label>
          </div>
          <button className="btn o sm" disabled={!ajoutPole} onClick={ajouter}>Ajouter au pôle</button>
          <small className="aide">Le responsable et l’adjoint voient les noms des familles qui ont donné leur accord ; les chargés de mission et les jeunes de la relève voient seulement les chiffres. Pour changer une fonction, ajoutez de nouveau la personne au même pôle.</small>
        </fieldset>
      </div>
    </Feuille>
  );
}

function FeuilleSuspension({ ouverte, lever, m, parQui, fermer, recharger, sb }: { ouverte: boolean; lever: boolean; m: R; parQui: string; fermer: () => void; recharger: () => Promise<void>; sb: any }) {
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [fait, setFait] = useState(false);
  useEffect(() => { if (ouverte) { setMotif(''); setErr(''); setFait(false); setEnvoi(false); } }, [ouverte]);
  const valider = async () => {
    setEnvoi(true); setErr('');
    const statut = lever ? (m.carte_valide_jusquau && m.carte_valide_jusquau >= aujourdhui() ? 'active' : 'expiree') : 'suspendue';
    // Le motif part au journal avec le changement (changer_statut_carte)
    const { error } = await sb.rpc('changer_statut_carte', { p_profil: m.id, p_statut: statut, p_motif: motif.trim() });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    await recharger(); setFait(true);
  };
  return (
    <Feuille titre={lever ? 'Lever la suspension' : 'Suspendre la carte'} ouverte={ouverte} fermer={fermer}
      pied={fait ? <button className="btn xl plein" onClick={fermer}>Fermer</button> : <><p className="erreur" role="alert">{err}</p>
        <button className={`btn xl plein${lever ? '' : ' danger'}`} disabled={envoi || motif.trim().length < 10} onClick={valider}>
          {envoi ? 'Enregistrement…' : lever ? 'Lever la suspension' : `Suspendre la carte de ${m.prenom ?? 'ce membre'}`}</button></>}>
      {fait ? (
        <div className="ad-fait"><Ico n="ok" taille={48} /><b>{lever ? 'Suspension levée.' : 'Carte suspendue.'}</b>
          <p className="small">Le changement et son motif sont inscrits au journal :</p>
          <blockquote className="ad-motif">« {motif.trim()} » — {parQui}, le {fmtDate(new Date(), { dateStyle: 'long' })}</blockquote></div>
      ) : (
        <div className="ad-pile">
          {!lever && <p>Suspendre une carte est une décision du bureau, prise pour une raison écrite. Indiquez cette raison.</p>}
          <label className="champ"><span>{lever ? 'Raison de la levée' : 'Raison de la suspension'}</span>
            <textarea className="input" value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={500} />
            <small>10 caractères au moins.</small></label>
        </div>
      )}
    </Feuille>
  );
}

/** L4 : « Sortie et fin de compte » : décès (bureau, direction Solidarité), démission ou exclusion et retour (gouvernement),
 *  effacement complet (gouvernement), parent de rattachement d'un mineur (gouvernement). */
function FeuilleSortie({ ouverte, m, compte, gouv, moiId, fermer, recharger }: {
  ouverte: boolean; m: R; compte: R; gouv: boolean; moiId: string; fermer: () => void; recharger: () => Promise<void>;
}) {
  const sb = createClient();
  const { membres } = useAdmin();
  const [action, setAction] = useState<'' | 'deces' | 'demission' | 'exclusion' | 'retour' | 'effacer' | 'parent'>('');
  const [motif, setMotif] = useState('');
  const [date, setDate] = useState('');
  const [parent, setParent] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [fait, setFait] = useState('');
  useEffect(() => { if (ouverte) { setAction(''); setMotif(''); setDate(''); setParent(''); setErr(''); setFait(''); } }, [ouverte]);
  const fini = !!(compte.decede_le || compte.efface_le);
  const sorti = !!compte.sortie_le && ['demission', 'exclusion'].includes(compte.sortie_type);
  const soi = m.id === moiId;
  const parents = membres.filter((x) => x.id !== m.id && x.charte_signee_le && x.date_naissance && x.date_naissance <= new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10));

  const valider = async () => {
    setEnvoi(true); setErr('');
    let r: { data: any; error: any };
    if (action === 'deces') {
      if (!compte.personne_id) { setEnvoi(false); setErr('Ce membre n’a pas de fiche au registre : écrivez à l’administrateur technique.'); return; }
      r = await sb.rpc('declarer_deces_membre', { p_personne: compte.personne_id, p_date: date || null, p_garder_prive: true });
    } else if (action === 'demission' || action === 'exclusion') {
      r = await sb.rpc('sortie_membre', { p_profil: m.id, p_type: action, p_motif: motif.trim() });
    } else if (action === 'retour') {
      r = await sb.rpc('annuler_sortie_membre', { p_profil: m.id, p_motif: motif.trim() });
    } else if (action === 'parent') {
      r = await sb.rpc('changer_parent_rattachement', { p_mineur: m.id, p_parent: parent || null, p_motif: motif.trim() });
    } else {
      r = await sb.rpc('effacer_compte', { p_profil: m.id, p_motif: motif.trim() });
      if (!r.error) {
        // Les fichiers (pièces, photos) se retirent du stockage par l'écran ; la base renvoie leurs chemins
        const chemins: string[] = (r.data as R)?.chemins ?? [];
        const pieces = chemins.filter((c) => c.startsWith('demandes/')), photos = chemins.filter((c) => !c.startsWith('demandes/'));
        if (pieces.length) await sb.storage.from('pieces').remove(pieces);
        if (photos.length) await sb.storage.from('photos').remove(photos.map((c) => c.replace(/^photos\//, '')));
      }
    }
    setEnvoi(false);
    if (r.error) { setErr(messageErreur(r.error)); return; }
    const texte = action === 'deces' ? resumeDeces(r.data as R)
      : action === 'demission' || action === 'exclusion' ? `Sortie enregistrée. ${(r.data as R)?.dossiers ? `${(r.data as R).dossiers} dossier(s) confié(s) à la direction des pôles. ` : ''}Rôles, pôles, salons et répertoire retirés.`
      : action === 'retour' ? 'Retour enregistré : la personne retrouve son compte. Ses rôles et pôles sont à redonner si besoin.'
      : action === 'parent' ? 'Rattachement modifié.'
      : 'Compte effacé : plus rien d’identifiant ne reste ; les reçus et les dossiers restent, anonymes. Supprimez maintenant le compte dans Supabase > Authentication > Users (rien d’autre ne sera détruit).';
    setFait(texte); toast(action === 'effacer' ? 'Compte effacé.' : 'C’est enregistré.', { type: 'ok' });
    await recharger();
  };
  const besoinMotif = action !== 'deces' && action !== '';
  const pret = !envoi && !!action && (!besoinMotif || motif.trim().length >= 10) && (action !== 'parent' || !!parent);
  const choix: [typeof action, string, string, boolean][] = [
    ['deces', 'Déclarer le décès', 'Après avoir parlé avec la famille. Carte, relances, notifications et répertoire s’arrêtent.', !fini],
    ['demission', 'Démission', 'La personne quitte la maison. Ses dossiers sont confiés.', gouv && !fini && !sorti && !soi],
    ['exclusion', 'Exclusion', 'Décision du bureau, motif écrit. La carte est suspendue.', gouv && !fini && !sorti && !soi],
    ['retour', 'Annuler la sortie', 'La personne revient.', gouv && sorti],
    ['parent', 'Changer de parent de rattachement', 'Pour un mineur (décès, séparation, placement).', gouv && !!compte.mineur && !fini],
    ['effacer', 'Effacer le compte', compte.suppression?.statut === 'en_attente' ? 'Le membre l’a demandé. Rien d’identifiant ne reste.' : 'Rien d’identifiant ne reste. À faire à la demande du membre.', gouv && !compte.efface_le && !soi],
  ];
  const visibles = choix.filter((c) => c[3]);
  return (
    <Feuille titre={`Sortie et fin de compte : ${nomDe(m)}`} ouverte={ouverte} fermer={fermer}
      pied={fait ? <button className="btn xl plein" onClick={fermer}>Fermer</button> : <><p className="erreur" role="alert">{err}</p>
        <button className={`btn xl plein${action === 'effacer' || action === 'exclusion' ? ' danger' : ''}`} disabled={!pret} onClick={valider}>
          {envoi ? 'Enregistrement…' : action ? choix.find((c) => c[0] === action)![1] : 'Choisissez une action'}</button></>}>
      {fait ? <div className="ad-fait"><Ico n="ok" taille={48} /><p>{fait}</p></div> : (
        <div className="ad-pile">
          {compte.suppression?.statut === 'en_attente' && <p className="ad-horsligne">Suppression demandée le {fmtDate(compte.suppression.demande_le, { dateStyle: 'long' })}{compte.suppression.motif ? ` : « ${compte.suppression.motif} »` : ''}. Délai de 30 jours, annulable par le membre.</p>}
          {!visibles.length ? <p className="muted">Aucune action possible pour votre fonction sur ce compte.</p> : (
            <div className="tuiles">
              {visibles.map(([k, l, aide]) => (
                <button key={k} type="button" className="tuile" aria-pressed={action === k} onClick={() => { setAction(k); setErr(''); }}><b>{l}</b><span>{aide}</span></button>))}
            </div>)}
          {action === 'deces' && (
            <label className="champ"><span>Date du décès (facultative)</span>
              <input className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} /></label>)}
          {action === 'parent' && (
            <label className="champ"><span>Nouveau parent de rattachement (membre majeur)</span>
              <select className="input" value={parent} onChange={(e) => setParent(e.target.value)}>
                <option value="">Choisir…</option>
                {parents.map((p) => <option key={p.id} value={p.id}>{nomDe(p)}{p.numero_membre ? ` · ${p.numero_membre}` : ''}</option>)}
              </select></label>)}
          {besoinMotif && (
            <label className="champ"><span>Motif (inscrit au journal)</span>
              <textarea className="input" value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={500} />
              <small>10 caractères au moins.</small></label>)}
          {action === 'effacer' && <p className="small">Les dossiers sont clos et vidés de leurs textes, les pièces et photos supprimées, la fiche du registre vidée, le journal purgé de ses données. Les reçus restent (obligation comptable), au nom « Ancien membre ». Refusé si un prêt du Fonds d’avenir n’est pas soldé.</p>}
        </div>)}
    </Feuille>
  );
}

/* Correction d'une date de naissance (carte_renouvellement) : secrétariat, trésorerie, présidence. La date est figée pour le membre
 * dès qu'elle est renseignée (le tarif senior la relit) ; la base journalise le motif et prévient le membre, sans la date. */
const BUREAU_NAISSANCE = ['president', 'vice_president', 'tresorier', 'tresorier_adjoint', 'secretaire', 'secretaire_adjoint'];
function FeuilleNaissance({ ouverte, m, fermer, recharger }: { ouverte: boolean; m: R; fermer: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [date, setDate] = useState('');
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (ouverte) { setDate(m.date_naissance ? String(m.date_naissance).slice(0, 10) : ''); setMotif(''); setErr(''); } }, [ouverte, m.date_naissance]);
  const valider = async () => {
    if (!date) { setErr('Choisissez la date.'); return; }
    if (motif.trim().length < 3) { setErr('Indiquez le motif : pièce vue, demande du membre…'); return; }
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('corriger_date_naissance', { p_membre: m.id, p_date: date, p_motif: motif.trim() });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    await recharger(); fermer();
  };
  return (
    <Feuille titre={`Date de naissance de ${nomDe(m)}`} ouverte={ouverte} fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi} onClick={valider}>{envoi ? 'Enregistrement…' : 'Corriger la date'}</button></>}>
      <div className="ad-pile">
        <p style={{ margin: 0 }}>Le membre ne peut plus la changer lui-même : elle décide du tarif senior. La correction est notée au journal avec son motif, et le membre est prévenu.</p>
        <label className="champ"><span>Date de naissance</span><input className="input" type="date" value={date} max={aujourdhui()} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="champ"><span>Motif</span><input className="input" value={motif} maxLength={300} placeholder="Pièce d’identité vue, demande du membre…" onChange={(e) => setMotif(e.target.value)} /></label>
      </div>
    </Feuille>
  );
}
