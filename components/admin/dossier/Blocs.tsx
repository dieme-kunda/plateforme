'use client';
// Rubriques du dossier, chacune affichée seulement si dossier_personne la renvoie :
// fiche (identité utile, engagements, journal), suivi, activités, finances, fonds d'avenir, chronologie.
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { FORMULES, MOYENS, OBJETS_PAIEMENT, FONCTIONS, POLES, fmtDate } from '@/lib/donnees';
import { phraseJournal, useNomsJournal } from '../Journal';
import { FONCTIONS_BUREAU, type Dossier, type LigneChrono } from '@/lib/dossier';
import { Puces, eur, type R } from '../outils';

const nomPole = (id?: string | null) => (id ? POLES.find((p) => p.id === id)?.nom ?? id : '');
const jour = (d?: string | null) => (d ? fmtDate(d, { dateStyle: 'medium' }) : '');
const BESOINS: Record<string, string> = { handicap: 'Situation de handicap' };

function Ligne({ l, children }: { l: string; children: React.ReactNode }) {
  return <div className="ad-fl"><span>{l}</span><div>{children}</div></div>;
}

/** Ce que la maison sait de la personne (ce que la base renvoie à l'appelant). */
export function FicheDossier({ d }: { d: Dossier }) {
  const id = d.identite;
  const e = d.engagements;
  const infos: [string, React.ReactNode][] = ([
    ['Numéro de membre', id.numero_membre],
    ['Âge', id.age != null ? `${id.age} ans` : null],
    ['Habite', [id.ville, id.pays && id.pays !== 'France' ? id.pays : ''].filter(Boolean).join(' · ')],
    ['Village', id.village],
    ['Membre depuis', id.membre_depuis ? jour(id.membre_depuis) : null],
    ['Activité', id.activite],
    ['Classe', [id.classe, id.etablissement].filter(Boolean).join(' · ')],
    ['Diplôme ou formation', id.formation],
    ['Besoins', id.besoins?.length ? id.besoins.map((b) => BESOINS[b] ?? b.replace(/_/g, ' ')).join(', ') : null],
    ['Partage avec les pôles', id.consentement_poles === undefined ? null : id.consentement_poles ? 'Accepté' : 'Pas encore accepté'],
    ['Fiche saisie par', id.saisi_par],
  ] as [string, React.ReactNode][]).filter(([, v]) => v !== null && v !== undefined && v !== '');
  return (
    <div className="ad-grille-fiche">
      <section className="panneau" aria-labelledby="t-do-fiche">
        <h2 id="t-do-fiche" className="ad-h2">Sa fiche</h2>
        {!infos.length ? <p className="muted">Rien de plus à afficher.</p> : infos.map(([l, v]) => <Ligne key={l} l={l}>{v}</Ligne>)}
        {id.est_membre && <AdressePostaleEquipe personneId={id.personne_id} />}
      </section>
      {e && (e.fonction_bureau || e.poles?.length || e.benevole || e.intervenant || e.accompagnateur || e.sorties_accompagnees) && (
        <section className="panneau" aria-labelledby="t-do-eng">
          <h2 id="t-do-eng" className="ad-h2">Son engagement</h2>
          {e.fonction_bureau && <Ligne l="Bureau">{FONCTIONS_BUREAU[e.fonction_bureau] ?? e.fonction_bureau}</Ligne>}
          {!!e.poles?.length && <Ligne l="Pôles">{e.poles.map((p) => `${nomPole(p.pole_id)} (${(FONCTIONS[p.fonction] ?? p.fonction).toLowerCase()})`).join(', ')}</Ligne>}
          {(e.benevole || e.intervenant) && <Ligne l="Aide la maison">{[e.benevole ? 'bénévole' : '', e.intervenant ? 'intervenant' : ''].filter(Boolean).join(', ')}</Ligne>}
          {(e.accompagnateur || !!e.sorties_accompagnees) && <Ligne l="Sorties">{e.accompagnateur ? 'accompagnateur actif' : 'accompagnateur'}{e.sorties_accompagnees ? ` · ${e.sorties_accompagnees} sortie${e.sorties_accompagnees > 1 ? 's' : ''} accompagnée${e.sorties_accompagnees > 1 ? 's' : ''}` : ''}</Ligne>}
        </section>)}
      {!!d.avenir?.length && (
        <section className="panneau" aria-labelledby="t-do-av">
          <h2 id="t-do-av" className="ad-h2">Fonds d’avenir</h2>
          {d.avenir.map((a) => <Ligne key={a.id} l={a.numero ?? 'Dossier'}>{a.titre ?? 'Sans titre'} · {a.statut}{a.depose_le ? ` · déposé le ${jour(a.depose_le)}` : ''}</Ligne>)}
        </section>)}
      {d.journal && <JournalFiche lignes={d.journal} />}
    </div>
  );
}

/** Adresse postale (adresse_postale.sql) : la base dit seulement si elle existe et si l'on peut la voir ; l'adresse ne vient
 *  qu'au clic, et CHAQUE lecture est inscrite au journal par la base. Rien n'apparaît si l'on n'y a pas droit. */
type AdresseEquipe = { adresse: string; complement?: string | null; code_postal?: string | null; ville: string; pays?: string | null; accord_le?: string };
function AdressePostaleEquipe({ personneId }: { personneId: string }) {
  const sb = createClient();
  const [etat, setEtat] = useState<{ peut_voir: boolean; existe: boolean | null } | null>(null);
  const [a, setA] = useState<AdresseEquipe | null | undefined>(undefined);
  const [err, setErr] = useState('');
  useEffect(() => {
    setEtat(null); setA(undefined); setErr('');
    sb.rpc('adresse_postale_existe', { p_personne: personneId }).then(({ data, error }) => setEtat(error ? null : (data as { peut_voir: boolean; existe: boolean | null })));
  }, [sb, personneId]);
  if (!etat?.peut_voir) return null;
  const voir = async () => {
    setErr('');
    const { data, error } = await sb.rpc('adresse_postale_de', { p_personne: personneId });
    if (error) return setErr('L’adresse n’a pas pu être lue. Réessayez.');
    setA((data as AdresseEquipe | null) ?? null);
  };
  return (
    <Ligne l="Adresse postale">
      {!etat.existe ? <span className="muted">Pas donnée</span>
        : a === undefined ? (<>
          <button type="button" className="btn o sm" onClick={voir}>Voir l’adresse</button>
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>Donnée avec son accord, pour le courrier seulement. Votre lecture sera notée au journal.</small>
        </>)
        : a === null ? <span className="muted">Effacée entre-temps (accord retiré)</span>
        : (<>
          <span>{[a.adresse, a.complement, [a.code_postal, a.ville].filter(Boolean).join(' '), a.pays && a.pays !== 'France' ? a.pays : ''].filter(Boolean).join(', ')}</span>
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>Pour le courrier seulement : ne la recopiez pas ailleurs. Lecture notée au journal.</small>
        </>)}
      {err && <p className="erreur" role="alert" style={{ margin: '4px 0 0' }}>{err}</p>}
    </Ligne>
  );
}

function JournalFiche({ lignes }: { lignes: NonNullable<Dossier['journal']> }) {
  const noms = useNomsJournal(lignes as R[]);
  return (
    <section className="panneau" aria-labelledby="t-do-journal">
      <h2 id="t-do-journal" className="ad-h2">Journal de la fiche</h2>
      {!lignes.length ? <p className="muted">Aucune modification enregistrée.</p> : (
        <ul className="ad-journal">
          {lignes.slice(0, 30).map((j, i) => (
            <li key={i}><time>{fmtDate(j.le, { day: '2-digit', month: '2-digit', year: '2-digit' })}</time><p>{phraseJournal({ ...j, acteur_nom: j.qui } as R, noms)}</p></li>))}
        </ul>)}
    </section>
  );
}

export function SuiviDossier({ suivi }: { suivi: NonNullable<Dossier['suivi']> }) {
  return (
    <ul className="ad-liste">
      {suivi.map((r) => (
        <li key={r.id} className="ad-item">
          <div className="ad-item-txt">
            <b>{r.type === 'appel' ? 'Appel' : r.type === 'visite' ? 'Visite' : 'Rapport de suivi'}{r.auteur ? ` · ${r.auteur}` : ''}</b>
            <span>{jour(r.le)}{r.prochaine_le ? ` · prochaine fois le ${jour(r.prochaine_le)}` : ''}</span>
            {r.fait && <p className="ad-texte"><b>Fait :</b> {r.fait}</p>}
            {r.pas_fait && <p className="ad-texte"><b>Pas fait :</b> {r.pas_fait}</p>}
            {r.texte && <p className="ad-texte">{r.texte}</p>}
            {!r.fait && !r.pas_fait && !r.texte && <span className="small">Le texte est réservé au référent et au pôle qui suit la personne.</span>}
          </div>
        </li>))}
    </ul>
  );
}

/** Registre des activités (registre_activites.sql) : « Venu » d'après le même calcul que le scanner, la fiche et le registre
 *  (feuille de présence de chaque séance, pointage, accompagnants compris). Sans le lot en base : l'indication d'avant. */
type Venue = { evenement_id: string; venu: boolean; seances: number; seances_venues: number; annulee: boolean };
export function ActivitesDossier({ activites, personneId }: { activites: NonNullable<Dossier['activites']>; personneId?: string }) {
  const sb = useMemo(() => createClient(), []);
  const [venues, setVenues] = useState<Map<string, Venue> | null>(null);
  useEffect(() => {
    if (!personneId) return;
    sb.rpc('activites_venues_personne', { p_personne: personneId }).then(({ data, error }) => {
      if (!error && Array.isArray(data)) setVenues(new Map((data as Venue[]).map((v) => [v.evenement_id, v])));
    });
  }, [sb, personneId]);
  // Lot en base : sa réponse fait foi (un brouillon n'y est pas : pas de présence) ; sinon l'indication d'avant
  const venu = (a: (typeof activites)[number]) => (venues ? !!venues.get(a.evenement_id)?.venu : !!a.present);
  const nbVenues = new Set(activites.filter((a) => !a.annulee && venu(a)).map((a) => a.evenement_id)).size;
  return (
    <>
      {venues && <p className="small" role="status" style={{ margin: '0 0 10px' }}>{nbVenues > 0 ? `Présence à ${nbVenues} activité${nbVenues > 1 ? 's' : ''} (scanner, pointage ou feuille d’émargement).` : 'Aucune présence notée à une activité pour l’instant.'}</p>}
      <ul className="ad-liste">
        {activites.map((a, i) => {
          const v = venues?.get(a.evenement_id);
          return (
            <li key={`${a.evenement_id}-${i}`} className="ad-item">
              <div className="ad-item-txt">
                <b>{a.titre ?? 'Activité'}</b>
                <span>{[jour(a.le), nomPole(a.pole_id), a.inscrit_par ? `inscrit par ${a.inscrit_par}` : ''].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="ad-item-droite">
                {a.annulee ? <span className="pastille">Annulée</span> : venu(a)
                  ? <span className="pastille ok">{v && v.seances > 1 ? `Présent · ${v.seances_venues} séance${v.seances_venues > 1 ? 's' : ''} sur ${v.seances}` : 'Présent'}</span> : null}
                {a.paye !== undefined && <span className={`pastille ${a.paye ? 'ok' : 'att'}`}>{a.paye ? `Payé${a.prix ? ` · ${eur(a.prix)}` : ''}` : 'Non payé'}</span>}
              </div>
            </li>);
        })}
      </ul>
    </>
  );
}

export function FinancesDossier({ f }: { f: NonNullable<Dossier['finances']> }) {
  return (
    <div className="ad-pile">
      <section className="panneau">
        <h2 className="ad-h2">Carte et cotisation</h2>
        <Ligne l="Formule">{FORMULES[f.formule ?? ''] ?? f.formule ?? '—'}</Ligne>
        <Ligne l="Carte valable jusqu’au">{f.carte_jusquau ? jour(f.carte_jusquau) : '—'}</Ligne>
        <Ligne l="Cotisation">{f.cotisation_jusquau ? `${f.cotisation_a_jour ? 'à jour' : 'en retard'} · jusqu’au ${jour(f.cotisation_jusquau)}` : '—'}</Ligne>
        {f.virement_permanent_le && <Ligne l="Virement permanent">depuis le {jour(f.virement_permanent_le)}</Ligne>}
      </section>
      <section className="ad-pile">
        <h2 className="ad-h2">Reçus <span className="ad-compte">{f.paiements?.length ?? 0}</span></h2>
        {!f.paiements?.length ? <p className="muted">Aucun paiement enregistré.</p> : (
          <ul className="ad-liste">
            {f.paiements.map((p) => (
              <li key={p.id} className="ad-item">
                <div className="ad-item-txt">
                  <b>{OBJETS_PAIEMENT[p.objet ?? ''] ?? p.objet}{p.sens === 'remboursement' ? ' (remboursement)' : ''}</b>
                  <span>{[p.numero_recu, jour(p.le), MOYENS[p.moyen ?? ''] ?? p.moyen, p.moyen === 'especes' ? (p.depose ? 'déposé en banque' : 'pas encore déposé') : ''].filter(Boolean).join(' · ')}</span>
                </div>
                <span className="ad-montant">{eur(p.montant)}</span>
              </li>))}
          </ul>)}
      </section>
      {!!f.en_ligne?.length && (
        <section className="ad-pile">
          <h2 className="ad-h2">Paiements en ligne</h2>
          <ul className="ad-liste">
            {f.en_ligne.map((o, i) => (
              <li key={i} className="ad-item">
                <div className="ad-item-txt">
                  <b>{OBJETS_PAIEMENT[o.objet ?? ''] ?? o.objet}{o.pour ? ` · pour ${o.pour}` : ''}</b>
                  <span>{[jour(o.le), o.statut, o.echeances && o.echeances > 1 ? `${o.echeances} échéances${o.fin_echeancier ? ` jusqu’au ${jour(o.fin_echeancier)}` : ''}` : ''].filter(Boolean).join(' · ')}</span>
                </div>
                <span className="ad-montant">{eur(o.montant)}</span>
              </li>))}
          </ul>
        </section>)}
    </div>
  );
}

const TYPES_CHRONO: [string, string, string[]][] = [
  ['tout', 'Tout', []],
  ['dossiers', 'Dossiers', ['dossier', 'dossier_clos', 'piece']],
  ['echanges', 'Échanges', ['echange', 'note_demande']],
  ['activites', 'Activités', ['activite', 'inscription']],
  ['paiements', 'Paiements', ['paiement']],
  ['suivi', 'Suivi et notes', ['rapport', 'note']],
];

export function ChronologieDossier({ lignes }: { lignes: LigneChrono[] }) {
  const [f, setF] = useState('tout');
  const types = TYPES_CHRONO.filter(([k, , t]) => k === 'tout' || lignes.some((l) => t.includes(l.type)));
  const vues = f === 'tout' ? lignes : lignes.filter((l) => TYPES_CHRONO.find(([k]) => k === f)?.[2].includes(l.type));
  const mois = new Map<string, LigneChrono[]>();
  vues.forEach((l) => { const k = fmtDate(l.le, { month: 'long', year: 'numeric' }); mois.set(k, [...(mois.get(k) ?? []), l]); });
  return (
    <div className="ad-pile">
      {types.length > 2 && <Puces label="Filtrer la chronologie" valeur={f} changer={setF} options={types.map(([k, l, t]) => [k, l, k === 'tout' ? lignes.length : lignes.filter((x) => t.includes(x.type)).length])} />}
      {!vues.length ? <p className="muted">Rien à afficher.</p> : [...mois].map(([m, ls]) => (
        <section key={m} className="ad-pile">
          <h3 className="lab ad-do-mois">{m}</h3>
          <ul className="ad-journal">
            {ls.map((l, i) => <li key={`${l.le}-${i}`}><time>{fmtDate(l.le, { day: '2-digit', month: '2-digit' })}</time><p>{l.texte}</p></li>)}
          </ul>
        </section>))}
    </div>
  );
}
