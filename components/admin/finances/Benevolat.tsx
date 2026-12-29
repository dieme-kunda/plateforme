'use client';
// Finances › « Bénévolat et frais » (maquette 14), ouvert par #benevolat : trésorerie et présidence seulement (voit_finances).
// Le pointage de toute l'équipe (bureau compris), les heures par pôle, les frais à décider, la valorisation 864/875, le taux,
// et les documents (convention, lettre de mission, attestations, export comptable, relevé pour l'AG).
// La base décide : finances_benevolat, valider_heures, decider_frais (deux accords à partir de 150 €), regler_taux,
// attestation_benevolat (socle). Un frais validé devient une dépense par la règle unique du lot Finances (fin1) :
// ajouter_depense(…, p_famille = false), puis decider_sortie('depense', …). Sans fin1 en base : l'ancienne
// ajouter_depense (10 arguments) et valider_depense. Rien n'est redéfini ici. Sans le socle : « bientôt ».
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  financesBenevolat, validerHeures, deciderFrais, reglerTaux, attestationBenevolat, fonctionManquante, messageBase,
} from '@/lib/bo/api';
import { NATURES_TEMPS, NATURES_FRAIS, heures } from '@/lib/bo/lexique';
import type { FinancesBenevolat, NatureFrais, NatureTemps, Uuid } from '@/lib/bo/types';
import { Avatar, Bientot, Feuille, Icone, useBandeau } from '@/components/bo/commun';
import { Pastille, StatutFraisP } from '@/components/bo/engagement/Statut';
import { pageAttestation, pageConvention, pageMission, pageReleveAg } from '@/components/bo/engagement/documents';
import {
  aujourdhui, debutMois, finMois, autreMois, jourLong, dateCourte, moisAnnee, nomMois, eurosRonds, eurosCentimes, taux as fTaux, lireMontant,
  csv, telecharger, ouvrirDocument, ecrireDocument, fermerDocument,
} from '@/components/bo/engagement/outils';
import '@/components/bo/engagement/engagement.css';
import { ChampSuggestions, chercherVilles } from '@/components/saisie/Suggestions';

export const ACCROCHE = false;

type Frais = FinancesBenevolat['frais'][number];
type Membre = FinancesBenevolat['equipe'][number];
type Depense = { id: Uuid; reference: string | null; valide_le: string | null; annule_le: string | null; saisi_par: Uuid | null;
  double_accord?: boolean; accord_presidence?: Uuid | null; accord_tresorerie?: Uuid | null };
type Ligne = { id: Uuid; profil_id: Uuid; le: string; minutes: number; nature: NatureTemps; libelle: string | null };

const FONCTIONS: Record<string, string> = {
  president: 'présidence', vice_president: 'vice-présidence', tresorier: 'trésorerie', tresorier_adjoint: 'trésorerie adjointe',
  secretaire: 'secrétariat', secretaire_adjoint: 'secrétariat adjoint', responsable: 'responsable de pôle', adjoint: 'adjoint de pôle',
  charge_mission: 'bénévole', membre: 'bénévole', intervenant: 'intervenant',
};
/** Catégorie de la dépense (table depenses) selon la nature du frais. */
const CATEGORIE: Record<NatureFrais, string> = {
  transport: 'transport', impression: 'communication', fournitures: 'achats', repas: 'reception', telephone: 'communication', autre: 'autre',
};
const refFrais = (id: Uuid) => `frais:${id}`;

export default function Benevolat(_: { param?: string }) {
  const sb = createClient();
  const { montrer } = useBandeau();
  const id = useId();
  const [periode, setPeriode] = useState<'exercice' | 'mois'>('exercice');
  const [d, setD] = useState<FinancesBenevolat | null>(null);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'absent' | 'erreur'>('charge');
  const [erreur, setErreur] = useState('');
  const [moi, setMoi] = useState<Uuid | null>(null);
  const [deps, setDeps] = useState<Record<Uuid, Depense>>({});
  const [fin1, setFin1] = useState<boolean | null>(null);
  const [occupe, setOccupe] = useState<string>('');
  const [poles, setPoles] = useState<{ id: string; nom: string }[]>([]);
  const [signataire, setSignataire] = useState<string | null | undefined>(undefined);
  // feuilles
  const [aValider, setAValider] = useState<Uuid[] | null>(null);
  const [refus, setRefus] = useState<Frais | null>(null);
  const [nouveauTaux, setNouveauTaux] = useState(false);
  const [docOuvert, setDocOuvert] = useState<'' | 'convention' | 'mission' | 'attestations'>('');
  const [docErreur, setDocErreur] = useState('');

  const chargerDepenses = useCallback(async (frais: Frais[]) => {
    const valides = frais.filter((f) => f.statut === 'valide');
    if (!valides.length) { setDeps({}); return; }
    const refs = valides.map((f) => refFrais(f.id));
    const lies = valides.map((f) => f.depense_id).filter(Boolean) as Uuid[];
    const lire = async (cols: string) => {
      const q = sb.from('depenses').select(cols);
      return lies.length ? q.or(`reference.in.(${refs.join(',')}),id.in.(${lies.join(',')})`) : q.in('reference', refs);
    };
    let { data, error } = await lire('id, reference, valide_le, annule_le, saisi_par, double_accord, accord_presidence, accord_tresorerie');
    if (error && fonctionManquante(error)) { setFin1(false); ({ data, error } = await lire('id, reference, valide_le, annule_le, saisi_par')); }
    else if (!error) setFin1(true);
    if (error || !data) { setDeps({}); return; }
    const parFrais: Record<Uuid, Depense> = {};
    for (const dep of data as unknown as Depense[]) {
      const f = valides.find((x) => x.depense_id === dep.id || refFrais(x.id) === dep.reference);
      if (f && (!parFrais[f.id] || !dep.annule_le)) parFrais[f.id] = dep;
    }
    setDeps(parFrais);
  }, [sb]);

  const charger = useCallback(async (p: 'exercice' | 'mois') => {
    const j = aujourdhui();
    const { data, error } = await financesBenevolat(sb, p === 'mois' ? debutMois(j) : undefined, p === 'mois' ? j : undefined);
    if (fonctionManquante(error)) { setEtat('absent'); return; }
    if (error || !data) { setErreur(messageBase(error)); setEtat('erreur'); return; }
    setD(data); setEtat('ok');
    chargerDepenses(data.frais);
  }, [sb, chargerDepenses]);

  useEffect(() => { charger(periode); }, [charger, periode]);
  useEffect(() => {
    sb.auth.getUser().then(({ data }) => setMoi(data.user?.id ?? null));
    sb.from('poles').select('id, nom').order('nom').then(({ data }) => setPoles((data as { id: string; nom: string }[]) ?? []));
  }, [sb]);

  const recharger = () => charger(periode);
  const equipe = useMemo(() => [...(d?.equipe ?? [])].sort((a, b) =>
    (a.pole === 'Bureau' ? '0' : a.pole ?? 'zz').localeCompare(b.pole === 'Bureau' ? '0' : b.pole ?? 'zz', 'fr') || a.nom.localeCompare(b.nom, 'fr')), [d]);
  const nomDe = (p: Uuid) => d?.equipe.find((m) => m.profil_id === p)?.nom ?? '';
  const tousAValider = useMemo(() => (d?.equipe ?? []).flatMap((m) => m.a_valider_ids ?? []), [d]);

  // ------------------------------------------------------------------ frais
  async function passerEnDepense(f: Frais): Promise<string> {
    const base = {
      p_date: f.le, p_montant: f.montant, p_categorie: CATEGORIE[f.nature] ?? 'autre',
      p_libelle: `Frais avancé : ${f.libelle} (${f.nom})`.slice(0, 200), p_fournisseur: null, p_pole: f.pole_id,
      p_moyen: 'virement', p_reference: refFrais(f.id), p_justificatif: f.justificatif, p_evenement: null,
    };
    let { error } = await sb.rpc('ajouter_depense', { ...base, p_famille: false });
    if (error && fonctionManquante(error)) { setFin1(false); ({ error } = await sb.rpc('ajouter_depense', base)); }
    return error ? messageBase(error) : '';
  }

  async function valider(f: Frais) {
    setOccupe(f.id);
    const premier = f.deux_accords && !f.premier_accord;
    const { error } = await deciderFrais(sb, f.id, 'valide');
    if (error) { setOccupe(''); montrer(messageBase(error)); return; }
    if (premier) {
      setOccupe(''); await recharger();
      montrer('Votre accord est noté. À partir de 150 €, il faut aussi celui de l’autre côté : présidence ou trésorerie.');
      return;
    }
    // bo2 : la base crée elle-même la dépense, déjà accordée avec les accords du frais (frais_avances.depense_id) ;
    // sans bo2 en base, l'écran la propose comme avant (ajouter_depense, puis decider_sortie)
    const { data: lu } = await sb.from('frais_avances').select('depense_id').eq('id', f.id).maybeSingle();
    if ((lu as { depense_id: Uuid | null } | null)?.depense_id) {
      setOccupe(''); await recharger();
      montrer(`Frais validé : ${eurosCentimes(f.montant)}. La dépense est enregistrée avec ${f.deux_accords ? 'ces deux accords' : 'votre accord'} : rien à redemander.`);
      return;
    }
    const e = await passerEnDepense(f);
    setOccupe(''); await recharger();
    montrer(e ? `Frais validé. La dépense n’a pas pu être proposée : ${e}` : `Frais validé : ${eurosCentimes(f.montant)}. La dépense est proposée dans les Dépenses.`);
  }
  async function decider(f: Frais, decision: 'ticket_demande' | 'rembourse' | 'refuse', motif?: string) {
    setOccupe(f.id);
    const { error } = await deciderFrais(sb, f.id, decision, motif);
    setOccupe('');
    if (error) { montrer(messageBase(error)); return; }
    await recharger();
    montrer(decision === 'ticket_demande' ? `${f.nom.split(' ')[0]} est prévenu(e) : le ticket est demandé.`
      : decision === 'rembourse' ? `Noté remboursé : ${eurosCentimes(f.montant)}. ${f.nom.split(' ')[0]} le voit dans « Mon engagement ».`
      : 'Frais non retenu. La personne est prévenue.');
  }
  async function enDepense(f: Frais) {
    setOccupe(f.id);
    const e = await passerEnDepense(f);
    setOccupe(''); await chargerDepenses(d?.frais ?? []);
    montrer(e || 'Dépense proposée dans les Dépenses.');
  }
  async function accorderDepense(f: Frais, dep: Depense) {
    setOccupe(f.id);
    let { data, error } = await sb.rpc('decider_sortie', { p_genre: 'depense', p_id: dep.id, p_accord: true, p_motif: null });
    if (error && fonctionManquante(error)) ({ data, error } = await sb.rpc('valider_depense', { p_depense: dep.id }));
    setOccupe('');
    if (error) { montrer(messageBase(error)); return; }
    await chargerDepenses(d?.frais ?? []);
    montrer(data === 'en_attente_presidence' ? 'Votre accord est noté. Il manque celui de la présidence.'
      : data === 'en_attente_tresorerie' ? 'Votre accord est noté. Il manque celui de la trésorerie.'
      : 'Dépense accordée : le frais peut être remboursé.');
  }

  function etatDepense(dep: Depense | undefined): string {
    if (!dep) return fin1 === false ? '' : 'Pas encore proposée en dépense.';
    if (dep.annule_le) return 'La dépense a été refusée ou annulée.';
    if (dep.valide_le) return 'Dépense enregistrée et accordée : à rembourser.';
    if (dep.double_accord) {
      if (!dep.accord_presidence && !dep.accord_tresorerie) return 'Dépense proposée : en attente des accords de la présidence et de la trésorerie.';
      return !dep.accord_presidence ? 'Dépense proposée : en attente de l’accord de la présidence.' : 'Dépense proposée : en attente de l’accord de la trésorerie.';
    }
    return fin1 ? 'Dépense proposée : en attente de l’accord d’une autre personne (trésorerie ou présidence).' : 'Dépense proposée : à valider dans les Dépenses.';
  }

  // ------------------------------------------------------------------ documents
  async function leSignataire() {
    if (signataire !== undefined) return signataire;
    const { data } = await attestationBenevolat(sb);
    const s = data?.signataire ?? null; setSignataire(s); return s;
  }
  async function exporter() {
    if (!d) return;
    setOccupe('export');
    const ex = periode === 'exercice' ? d : (await financesBenevolat(sb)).data;
    if (!ex) { setOccupe(''); montrer('L’export n’a pas pu être préparé. Réessayez.'); return; }
    const fin = ex.au < aujourdhui() ? ex.au : aujourdhui();
    const lignes: unknown[][] = [[`Bénévolat et frais, ${ex.exercice}`], [`Du ${dateCourte(ex.du)} au ${dateCourte(fin)}`], [], ['Mois', 'Heures', 'Minutes', 'Valeur (€)', 'Personnes']];
    for (let m = debutMois(ex.du); m <= fin; m = autreMois(m, 1)) {
      const r = (await financesBenevolat(sb, m < ex.du ? ex.du : m, finMois(m) > fin ? fin : finMois(m))).data;
      if (r) lignes.push([moisAnnee(m), heures(r.minutes), r.minutes, r.valeur, r.personnes]);
    }
    lignes.push(['Total', heures(ex.minutes), ex.minutes, ex.valeur, ex.personnes], [], ['Comptes', '864 personnel bénévole (débit)', ex.comptes['864'], '875 bénévolat (crédit)', ex.comptes['875']],
      [], ['Personne', 'Fonction', 'Pôle', 'Heures du mois', 'Heures de l’exercice', 'Valeur (€)', 'À valider'],
      ...ex.equipe.map((m) => [m.nom, FONCTIONS[m.fonction ?? ''] ?? m.fonction ?? '', m.pole ?? '', heures(m.minutes_mois), heures(m.minutes_exercice), m.valeur, m.a_valider]),
      [], ['Frais en cours', 'Personne', 'Libellé', 'Nature', 'Montant (€)', 'État', 'Ticket'],
      ...ex.frais.map((f) => [f.le, f.nom, f.libelle, NATURES_FRAIS[f.nature] ?? f.nature, f.montant, f.statut, f.justificatif ? 'oui' : 'non']),
      [], ['Méthode', ex.methode]);
    telecharger(`benevolat-${ex.exercice.replace(/\s+/g, '-').toLowerCase()}.csv`, csv(lignes));
    setOccupe('');
    montrer('Export comptable téléchargé.');
  }
  async function releveAg() {
    setDocErreur('');
    const f = ouvrirDocument();
    const { data, error } = periode === 'exercice' && d ? { data: d, error: null } : await financesBenevolat(sb);
    if (error || !data) { fermerDocument(f); setDocErreur(messageBase(error)); return; }
    ecrireDocument(f, 'Le bénévolat dans la maison', pageReleveAg(data));
  }

  if (etat === 'absent') return <div className="ad-page"><h1 className="bo-sr">Bénévolat et frais</h1><Bientot titre="Bénévolat et frais" texte="Le pointage, les frais avancés et la valorisation arrivent bientôt ici." /></div>;
  if (etat === 'charge' && !d) return <div className="ad-page"><h1 className="bv-h1">Bénévolat et frais</h1><p className="bo-meta" role="status">Chargement du pointage et des frais…</p></div>;
  if (etat === 'erreur' && !d) return (
    <div className="ad-page"><h1>Bénévolat et frais</h1><p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{erreur}</p>
      <button type="button" className="bo-btn contour" onClick={() => { setEtat('charge'); recharger(); }}>Réessayer</button></div>);
  if (!d) return null;

  const sansTicket = d.frais.filter((f) => !f.justificatif && f.statut !== 'valide').length;
  const nbFrais = d.frais.length;
  const maxPole = Math.max(1, ...d.par_pole.map((p) => p.minutes));
  const totalMois = d.equipe.reduce((s, m) => s + m.minutes_mois, 0);
  const libMois = nomMois(aujourdhui());

  return (
    <div className="ad-page bv">
      <div className="bv-tete">
        <div>
          <h1>Bénévolat et frais</h1>
          <p className="bv-reserve"><Icone n="cadenas" taille={18} />Réservé à la trésorerie et à la présidence. Aucun montant de frais n’est visible ailleurs.</p>
        </div>
        <div className="cg-pilules" role="group" aria-label="Période">
          <button type="button" className="cg-pil" aria-pressed={periode === 'mois'} onClick={() => setPeriode('mois')}>{moisAnnee(aujourdhui())}</button>
          <button type="button" className="cg-pil" aria-pressed={periode === 'exercice'} onClick={() => setPeriode('exercice')}>{d.exercice}</button>
        </div>
      </div>

      <div className="bv-quatre">
        <div className="bv-k"><b>{heures(d.minutes)}</b><p className="lib">données par l’équipe</p><p className="evo">{periode === 'mois' ? `en ${libMois}` : `depuis ${moisAnnee(d.du)}`}, bureau compris</p></div>
        <div className="bv-k"><b>{eurosRonds(d.valeur)}</b><p className="lib">de bénévolat valorisé</p><p className="evo">au SMIC en vigueur le jour de l’action</p></div>
        <div className="bv-k"><b>{d.personnes}</b><p className="lib">{d.personnes > 1 ? 'personnes ont donné du temps' : 'personne a donné du temps'}</p><p className="evo">{d.dont_bureau ? `dont ${d.dont_bureau} du bureau` : 'membres de l’équipe'}</p></div>
        <div className="bv-k"><b>{eurosCentimes(d.frais_a_rembourser)}</b><p className="lib">de frais à rembourser</p>
          <p className="evo">{nbFrais ? `${nbFrais} ${nbFrais > 1 ? 'demandes' : 'demande'}${sansTicket ? `, dont ${sansTicket} sans ticket` : ''}` : 'aucune demande en cours'}</p></div>
      </div>

      <div className="bv-deux">
        <section className="cg-carte" aria-labelledby={`${id}-pt`}>
          <h2 id={`${id}-pt`} className="bv-h2">Le pointage de l’équipe
            {tousAValider.length > 0 && <button type="button" className="bo-btn contour petit" onClick={() => setAValider(tousAValider)}>
              <Icone n="coche" />Valider {tousAValider.length > 1 ? `les ${tousAValider.length} pointages en attente` : 'le pointage en attente'}</button>}</h2>
          {equipe.length === 0 ? <p className="bo-meta">Personne n’a encore de temps noté sur la période.</p> : (
            <table className="bv-table">
              <thead><tr><th scope="col">Personne</th><th scope="col">Pôle</th><th scope="col" className="n">{libMois[0].toUpperCase() + libMois.slice(1)}</th>
                <th scope="col" className="n">{periode === 'mois' ? 'Période' : 'Exercice'}</th><th scope="col" className="n">Valeur</th><th scope="col"><span className="bo-sr">État</span></th></tr></thead>
              <tbody>
                {equipe.map((m: Membre) => (
                  <tr key={m.profil_id}>
                    <td className="bv-pers"><span className="bv-p"><Avatar cle={m.profil_id} prenom={m.nom} taille="s" /><span><b>{m.nom}</b><small>{FONCTIONS[m.fonction ?? ''] ?? m.fonction ?? 'bénévole'}</small></span></span></td>
                    <td className="bv-pole">{m.pole ?? ''}</td>
                    <td className="n" data-col={libMois[0].toUpperCase() + libMois.slice(1)}>{heures(m.minutes_mois)}</td>
                    <td className="n" data-col={periode === 'mois' ? 'Période' : 'Exercice'}>{heures(m.minutes_exercice)}</td>
                    <td className="n" data-col="Valeur">{eurosRonds(m.valeur)}</td>
                    <td className="bv-etat n">{m.a_valider > 0
                      ? <button type="button" className="bv-ligne-btn" onClick={() => setAValider(m.a_valider_ids)} aria-label={`${m.nom} : ${m.a_valider} à valider, voir et valider`}>
                          <Pastille ton="mil" icone="horloge" mot={m.a_valider > 1 ? `${m.a_valider} à valider` : 'À valider'} /></button>
                      : <Pastille ton="riz" icone="coche2" mot="Validé" />}</td>
                  </tr>))}
              </tbody>
              <tfoot><tr><td className="bv-pers">Total</td><td className="bv-pole"></td><td className="n" data-col={libMois}>{heures(totalMois)}</td>
                <td className="n" data-col="Période">{heures(d.minutes)}</td><td className="n" data-col="Valeur">{eurosRonds(d.valeur)}</td><td></td></tr></tfoot>
            </table>)}
          <p className="bo-meta">Tiré des pointages validés et des gestes notés dans l’application. Les heures rémunérées et les frais ne sont pas valorisés. Vos propres heures sont validées par une autre personne.</p>
        </section>

        <div>
          <section className="cg-carte" aria-labelledby={`${id}-po`}>
            <h2 id={`${id}-po`}>Par pôle, {periode === 'mois' ? `en ${libMois}` : 'sur l’exercice'}</h2>
            {d.par_pole.length === 0 ? <p className="bo-meta">Rien encore.</p> : (
              <div className="bv-barres">
                {d.par_pole.map((p) => (
                  <div className="bv-barre" key={p.pole}><span>{p.pole}</span><span className="piste" aria-hidden="true"><i style={{ width: `${Math.round((p.minutes / maxPole) * 100)}%` }} /></span><span className="v">{heures(p.minutes)}</span></div>))}
              </div>)}
          </section>
          <section className="cg-carte" aria-labelledby={`${id}-co`}>
            <h2 id={`${id}-co`}>Pour la comptabilité</h2>
            <p className="bo-meta" style={{ margin: '6px 0 0' }}>Contributions volontaires en nature, au pied du compte de résultat. Le résultat ne change pas.</p>
            <div className="bv-ecr"><span>864, personnel bénévole (débit)</span><b>{eurosRonds(d.comptes['864'])}</b><span>875, bénévolat (crédit)</span><b>{eurosRonds(d.comptes['875'])}</b></div>
            <p className="cg-info"><Icone n="alerte" taille={20} /><span>{d.comptes.note.replace(/^.*?(À trancher)/, '$1')}</span></p>
            <div className="bv-taux"><span>Taux en vigueur : <b>{fTaux(d.taux)}</b> de l’heure (SMIC horaire brut).</span>
              <button type="button" className="bo-btn contour petit" onClick={() => setNouveauTaux(true)}>Nouveau taux</button></div>
          </section>
        </div>
      </div>

      <div className="bv-trois">
        <section className="cg-carte" aria-labelledby={`${id}-fr`}>
          <h2 id={`${id}-fr`} className="bv-h2">Frais à rembourser {nbFrais > 0 && <span className="cg-compteur">{nbFrais}</span>}</h2>
          {nbFrais === 0 && <p className="bo-meta">Aucun frais en attente. Les bénévoles les déclarent dans « Mon engagement », avec la photo du ticket.</p>}
          {d.frais.map((f) => {
            const dep = deps[f.id];
            const prenom = f.nom.split(' ')[0];
            const sien = !!moi && f.profil_id === moi;
            const monAccord = !!moi && f.premier_accord?.id === moi;
            const enCours = occupe === f.id;
            const remboursable = f.statut === 'valide' && (dep?.valide_le || (fin1 === false && !dep));
            return (
              <div className="bv-fr" key={f.id}>
                <Avatar cle={f.profil_id} prenom={f.nom} taille="s" />
                <div>
                  <div className="t">{prenom} : {f.libelle}</div>
                  <div className="d">{jourLong(f.le)}, {NATURES_FRAIS[f.nature]?.toLowerCase()}, {f.justificatif ? 'ticket joint' : <b className="lat-t" style={{ color: 'var(--laterite)' }}>sans ticket</b>}</div>
                  <div className="etat"><StatutFraisP s={f.statut} mot={f.statut === 'en_attente' && f.premier_accord ? 'Un accord sur deux' : undefined} /></div>
                  {f.deux_accords && f.statut !== 'valide' && <p className="accord">À partir de 150 €, deux accords : la présidence et la trésorerie.
                    {f.premier_accord && <> Premier accord : {monAccord ? 'le vôtre' : f.premier_accord.prenom ?? 'donné'}, le {jourLong(f.premier_accord.le.slice(0, 10))}.</>}</p>}
                  {f.statut === 'valide' && etatDepense(dep) && <p className="accord">{etatDepense(dep)}</p>}
                  {f.statut === 'valide' && !f.justificatif && <p className="accord">Pas de pièce, pas de remboursement : demandez le ticket à {prenom}.</p>}
                  {sien && <p className="accord">C’est votre frais : une autre personne de la trésorerie ou de la présidence décide.</p>}
                </div>
                <b>{eurosCentimes(f.montant)}</b>
                {!sien && (
                  <div className="act">
                    {(f.statut === 'en_attente' || f.statut === 'ticket_demande') && !monAccord && (
                      <button type="button" className="bo-btn petit bv-btn-riz" disabled={enCours} onClick={() => valider(f)}>
                        {f.premier_accord ? 'Donner le second accord' : f.deux_accords ? 'Donner mon accord' : 'Valider'}<span className="bo-sr"> : {prenom}, {f.libelle}</span></button>)}
                    {(f.statut === 'en_attente' || f.statut === 'valide') && !f.justificatif && (
                      <button type="button" className="bo-btn petit contour" disabled={enCours} onClick={() => decider(f, 'ticket_demande')}>Demander le ticket</button>)}
                    {f.statut === 'valide' && !dep && fin1 !== false && (
                      <button type="button" className="bo-btn petit contour" disabled={enCours} onClick={() => enDepense(f)}>Passer en dépense</button>)}
                    {f.statut === 'valide' && dep && !dep.valide_le && !dep.annule_le && dep.saisi_par !== moi && dep.accord_presidence !== moi && dep.accord_tresorerie !== moi && (
                      <button type="button" className="bo-btn petit bv-btn-riz" disabled={enCours} onClick={() => accorderDepense(f, dep)}>Accorder la dépense</button>)}
                    {remboursable && f.justificatif && (
                      <button type="button" className="bo-btn petit bv-btn-riz" disabled={enCours} onClick={() => decider(f, 'rembourse')}>Noter remboursé</button>)}
                    {f.statut !== 'valide' && (
                      <button type="button" className="bo-btn petit contour" disabled={enCours} onClick={() => setRefus(f)}>Refuser<span className="bo-sr"> : {prenom}, {f.libelle}</span></button>)}
                  </div>)}
              </div>);
          })}
          <p className="bo-meta" style={{ marginTop: 10 }}>Validé, le frais devient une dépense de la maison, accordée selon la règle des Finances. Une fois remboursé, la personne le voit dans « Mon engagement ». Aucun montant n’est visible hors de la trésorerie, de la présidence et de la personne concernée.</p>
        </section>

        <section className="cg-carte" aria-labelledby={`${id}-do`}>
          <h2 id={`${id}-do`}>Générer un document</h2>
          <div className="bv-docs">
            <button type="button" className="bv-doc" onClick={() => setDocOuvert('convention')}><span className="ic" aria-hidden="true"><Icone n="doc" /></span><span><b>Convention de bénévolat</b><span className="s">pour un nouveau bénévole, à signer</span></span></button>
            <button type="button" className="bv-doc" onClick={() => setDocOuvert('mission')}><span className="ic" aria-hidden="true"><Icone n="doc" /></span><span><b>Lettre de mission</b><span className="s">pour un bénévole ou un intervenant : mission, durée, conditions</span></span></button>
            <button type="button" className="bv-doc" onClick={() => setDocOuvert('attestations')}><span className="ic" aria-hidden="true"><Icone n="doc" /></span><span><b>Attestations de bénévolat</b><span className="s">{d.equipe.length} {d.equipe.length > 1 ? 'prêtes' : 'prête'}, signées par la présidence</span></span></button>
            <button type="button" className="bv-doc" onClick={exporter} disabled={occupe === 'export'}><span className="ic" aria-hidden="true"><Icone n="tableau" /></span><span><b>Export comptable</b><span className="s">{occupe === 'export' ? 'Préparation…' : 'heures, valorisation, frais, par mois (tableur)'}</span></span></button>
            <button type="button" className="bv-doc" onClick={releveAg}><span className="ic" aria-hidden="true"><Icone n="groupe" /></span><span><b>Relevé pour l’AG</b><span className="s">heures par pôle, sans montant individuel</span></span></button>
          </div>
          {docErreur && <p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{docErreur}</p>}
        </section>
      </div>
      <p className="bv-methode">Méthode : {d.methode}</p>

      <FeuilleValider ids={aValider} fermer={() => setAValider(null)} nomDe={nomDe} moi={moi} apres={recharger} />
      <FeuilleRefus frais={refus} fermer={() => setRefus(null)} refuser={async (f, motif) => { setRefus(null); await decider(f, 'refuse', motif); }} />
      <FeuilleTaux ouverte={nouveauTaux} fermer={() => setNouveauTaux(false)} apres={(t) => { recharger(); montrer(t); }} />
      <FeuilleDocument quoi={docOuvert} fermer={() => setDocOuvert('')} equipe={equipe} poles={poles} du={d.du} au={d.au}
        signataire={leSignataire} erreur={(e) => montrer(e)} />
    </div>
  );
}

// ------------------------------------------------------------------ Valider les pointages
function FeuilleValider({ ids, fermer, nomDe, moi, apres }: { ids: Uuid[] | null; fermer: () => void; nomDe: (p: Uuid) => string; moi: Uuid | null; apres: () => Promise<void> | void }) {
  const sb = createClient();
  const { montrer } = useBandeau();
  const [lignes, setLignes] = useState<Ligne[] | null>(null);
  const [info, setInfo] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    if (!ids?.length) { setLignes(null); return; }
    setInfo('');
    sb.from('temps_donne').select('id, profil_id, le, minutes, nature, libelle').in('id', ids).order('le')
      .then(({ data }) => setLignes((data as Ligne[]) ?? []));
  }, [ids, sb]);
  async function decider(cibles: Uuid[], ok: boolean) {
    setEnvoi(true);
    const { data: n, error } = await validerHeures(sb, cibles, ok);
    setEnvoi(false);
    if (error) { setInfo(messageBase(error)); return; }
    const faits = n ?? 0;
    const reste = cibles.length - faits;
    await apres();
    const { data } = await sb.from('temps_donne').select('id, profil_id, le, minutes, nature, libelle').in('id', ids ?? []).eq('statut', 'a_valider').order('le');
    setLignes((data as Ligne[]) ?? []);
    setInfo(reste > 0 ? `${faits} ${ok ? 'validé(s)' : 'non retenu(s)'}. ${reste} ne peu${reste > 1 ? 'vent' : 't'} pas l’être par vous : vos propres heures, ou un temps que seule la direction du pôle de la personne peut valider.` : '');
    if (reste === 0) { montrer(ok ? `${faits > 1 ? `${faits} pointages validés` : 'Pointage validé'}. Merci.` : 'Noté : pas retenu.'); if (!(data ?? []).length) fermer(); }
  }
  const restants = (lignes ?? []).filter((l) => l.profil_id !== moi);
  return (
    <Feuille titre="Pointages à valider" sousTitre="Ce que chacun a ajouté à la main : réunion, permanence, forum." ouverte={!!ids} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Fermer</button>,
        <button key="b" type="button" className="bo-btn" disabled={envoi || !restants.length} onClick={() => decider(restants.map((l) => l.id), true)}>
          {restants.length > 1 ? `Valider les ${restants.length}` : 'Valider'}</button>]}>
      {lignes === null ? <p className="bo-meta" role="status">Chargement…</p> : lignes.length === 0 ? <p className="bo-meta">Plus rien à valider.</p> : (
        <div className="bv-valider">
          {lignes.map((l) => (
            <div key={l.id}>
              <span className="t">{nomDe(l.profil_id) || 'Un membre'} : {l.libelle || NATURES_TEMPS[l.nature]}</span><b>{heures(l.minutes)}</b>
              <span className="d">{jourLong(l.le)}{l.profil_id === moi ? ' · vos heures : une autre personne les valide' : ''}</span>
              {l.profil_id !== moi && <span className="act">
                <button type="button" className="bo-btn petit bv-btn-riz" disabled={envoi} onClick={() => decider([l.id], true)}>Valider</button>
                <button type="button" className="bo-btn petit contour" disabled={envoi} onClick={() => decider([l.id], false)}>Pas retenu</button></span>}
            </div>))}
        </div>)}
      {info && <p className="cg-info" role="status"><Icone n="alerte" taille={20} /><span>{info}</span></p>}
    </Feuille>
  );
}

// ------------------------------------------------------------------ Refuser un frais
function FeuilleRefus({ frais, fermer, refuser }: { frais: Frais | null; fermer: () => void; refuser: (f: Frais, motif?: string) => void }) {
  const id = useId();
  const [motif, setMotif] = useState('');
  useEffect(() => { setMotif(''); }, [frais]);
  return (
    <Feuille titre="Ne pas retenir ce frais" sousTitre={frais ? `${frais.nom} : ${frais.libelle}, ${eurosCentimes(frais.montant)}` : undefined} ouverte={!!frais} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" onClick={() => frais && refuser(frais, motif.trim() || undefined)}>Ne pas retenir</button>]}>
      <label className="cg-champ" htmlFor={`${id}-m`}><span className="cg-lab">Pourquoi ? (la personne le lira)</span>
        <textarea id={`${id}-m`} maxLength={200} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Cette dépense n’avait pas été prévue avec le pôle." /></label>
      <p className="cg-prive"><Icone n="cadenas" taille={18} /><span>Restez simple et bienveillant : la personne a voulu aider.</span></p>
    </Feuille>
  );
}

// ------------------------------------------------------------------ Nouveau taux
function FeuilleTaux({ ouverte, fermer, apres }: { ouverte: boolean; fermer: () => void; apres: (texte: string) => void }) {
  const sb = createClient();
  const id = useId();
  const [du, setDu] = useState(autreMois(debutMois(aujourdhui()), 1));
  const [t, setT] = useState('');
  const [source, setSource] = useState('');
  const [erreur, setErreur] = useState('');
  async function enregistrer() {
    const v = lireMontant(t);
    if (v == null) { setErreur('Indiquez le taux horaire brut, par exemple 12,51.'); return; }
    const { error } = await reglerTaux(sb, du, v, source.trim());
    if (error) { setErreur(messageBase(error)); return; }
    setErreur(''); setT(''); setSource(''); fermer();
    apres(`Nouveau taux enregistré : ${fTaux(v)} à partir du ${dateCourte(du)}.`);
  }
  return (
    <Feuille titre="Nouveau taux de valorisation" sousTitre="Le SMIC horaire brut. Il s’applique à partir de sa date, jamais en arrière." ouverte={ouverte} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" onClick={enregistrer}>Enregistrer le taux</button>]}>
      <div className="cg-form">
        <label className="cg-champ" htmlFor={`${id}-d`}><span className="cg-lab">À partir du</span>
          <input id={`${id}-d`} type="date" value={du} onChange={(e) => setDu(e.target.value)} /></label>
        <label className="cg-champ" htmlFor={`${id}-t`}><span className="cg-lab">Taux horaire brut</span>
          <span className="cg-euro"><input id={`${id}-t`} inputMode="decimal" placeholder="12,51" value={t} onChange={(e) => setT(e.target.value)} /><span aria-hidden="true">€</span></span></label>
        <label className="cg-champ" htmlFor={`${id}-s`}><span className="cg-lab">Source</span>
          <input id={`${id}-s`} maxLength={200} placeholder="Décret du …, Service-Public.fr" value={source} onChange={(e) => setSource(e.target.value)} /></label>
        <p className="cg-prive"><Icone n="alerte" taille={18} /><span>Vérifiez sur Service-Public.fr qu’un décret est paru. Les heures déjà données gardent le taux de leur date.</span></p>
        {erreur && <p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{erreur}</p>}
      </div>
    </Feuille>
  );
}

// ------------------------------------------------------------------ Convention, lettre de mission, attestations
function FeuilleDocument({ quoi, fermer, equipe, poles, du, au, signataire, erreur }: {
  quoi: '' | 'convention' | 'mission' | 'attestations'; fermer: () => void; equipe: Membre[]; poles: { id: string; nom: string }[];
  du: string; au: string; signataire: () => Promise<string | null>; erreur: (e: string) => void;
}) {
  const sb = createClient();
  const id = useId();
  const [qui, setQui] = useState<string>('');       // profil_id, '_autre' ou '_toutes'
  const [nom, setNom] = useState('');
  const [pole, setPole] = useState('');
  const [missions, setMissions] = useState('');
  const [titre, setTitre] = useState('');
  const [debut, setDebut] = useState(aujourdhui());
  const [fin, setFin] = useState('');
  const [lieu, setLieu] = useState('');
  const [referent, setReferent] = useState('');
  const [remunere, setRemunere] = useState(false);
  const [msg, setMsg] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    setMsg(''); setQui(quoi === 'attestations' ? '_toutes' : ''); setNom(''); setPole(''); setFin(''); setLieu(''); setReferent(''); setRemunere(false); setDebut(aujourdhui());
    setTitre(''); setMissions(quoi === 'convention' ? 'Accompagner les familles du pôle : leur expliquer, les orienter vers le bon service, faire le point avec elles.' : '');
  }, [quoi]);
  const membre = equipe.find((m) => m.profil_id === qui);
  const nomChoisi = qui === '_autre' ? nom.trim() : membre?.nom ?? '';
  const finEx = au < aujourdhui() ? au : aujourdhui();

  async function preparer() {
    if (quoi !== 'attestations' && !nomChoisi) { setMsg('Choisissez la personne, ou écrivez son nom.'); return; }
    if (quoi === 'convention' && !missions.trim()) { setMsg('Décrivez les missions en quelques lignes.'); return; }
    if (quoi === 'mission' && (!titre.trim() || !missions.trim())) { setMsg('Donnez un titre à la mission et décrivez-la.'); return; }
    setMsg(''); setEnvoi(true);
    const f = ouvrirDocument();
    try {
      const s = await signataire();
      const nomPole = poles.find((p) => p.id === pole)?.nom ?? (pole || membre?.pole || '');
      if (quoi === 'convention') ecrireDocument(f, `Convention de bénévolat, ${nomChoisi}`, pageConvention({ nom: nomChoisi, pole: nomPole === 'Bureau' ? '' : nomPole, missions: missions.trim(), debut, fin: fin || undefined, signataire: s }));
      else if (quoi === 'mission') ecrireDocument(f, `Lettre de mission, ${nomChoisi}`, pageMission({ nom: nomChoisi, pole: nomPole === 'Bureau' ? '' : nomPole, titre: titre.trim(),
        description: missions.trim(), du: debut, au: fin || undefined, lieu: lieu.trim() || undefined, referent: referent.trim() || undefined, remunere, signataire: s }));
      else {
        const cibles = qui === '_toutes' ? equipe : equipe.filter((m) => m.profil_id === qui);
        const pages: string[] = [];
        for (const m of cibles) {
          const { data, error } = await attestationBenevolat(sb, m.profil_id, du, finEx);
          if (error) { fermerDocument(f); erreur(messageBase(error)); return; }
          if (data && data.minutes > 0) pages.push(pageAttestation(data));
        }
        if (!pages.length) { fermerDocument(f); setMsg('Aucune heure comptée sur la période : rien à attester.'); return; }
        ecrireDocument(f, pages.length > 1 ? `Attestations de bénévolat (${pages.length})` : 'Attestation de bénévolat', pages.join(''));
      }
      fermer();
    } finally { setEnvoi(false); }
  }

  const titreF = quoi === 'convention' ? 'Convention de bénévolat' : quoi === 'mission' ? 'Lettre de mission' : 'Attestations de bénévolat';
  return (
    <Feuille titre={titreF} sousTitre={quoi === 'attestations' ? `Période : du ${dateCourte(du)} au ${dateCourte(finEx)}.` : 'Préparée ici, à imprimer ou à enregistrer en PDF, puis à signer.'}
      ouverte={!!quoi} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" disabled={envoi} onClick={preparer}><Icone n="doc" />{envoi ? 'Préparation…' : 'Préparer le document'}</button>]}>
      <div className="cg-form">
        <label className="cg-champ" htmlFor={`${id}-q`}><span className="cg-lab">{quoi === 'attestations' ? 'Pour qui ?' : 'La personne'}</span>
          <select id={`${id}-q`} value={qui} onChange={(e) => { setQui(e.target.value); const m = equipe.find((x) => x.profil_id === e.target.value); if (m) setPole(poles.find((p) => p.nom === m.pole)?.id ?? ''); }}>
            {quoi === 'attestations' ? <option value="_toutes">Toute l’équipe ({equipe.length}), une page par personne</option> : <option value="">Choisir…</option>}
            {equipe.map((m) => <option key={m.profil_id} value={m.profil_id}>{m.nom}{m.pole ? `, ${m.pole}` : ''}</option>)}
            {quoi !== 'attestations' && <option value="_autre">Une autre personne (nouveau bénévole, intervenant)</option>}
          </select></label>
        {qui === '_autre' && <label className="cg-champ" htmlFor={`${id}-n`}><span className="cg-lab">Prénom et nom</span>
          <input id={`${id}-n`} maxLength={120} value={nom} onChange={(e) => setNom(e.target.value)} autoComplete="off" /></label>}
        {quoi !== 'attestations' && <>
          <label className="cg-champ" htmlFor={`${id}-p`}><span className="cg-lab">Pôle</span>
            <select id={`${id}-p`} value={pole} onChange={(e) => setPole(e.target.value)}>
              <option value="">Sans pôle précis</option>
              {poles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select></label>
          {quoi === 'mission' && <label className="cg-champ" htmlFor={`${id}-t`}><span className="cg-lab">La mission, en un titre</span>
            <input id={`${id}-t`} maxLength={120} value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="Accompagner la sortie des jeunes du 14 février" /></label>}
          <label className="cg-champ" htmlFor={`${id}-m`}><span className="cg-lab">{quoi === 'mission' ? 'Ce qu’on attend' : 'Les missions'}</span>
            <textarea id={`${id}-m`} maxLength={800} value={missions} onChange={(e) => setMissions(e.target.value)} /></label>
          <label className="cg-champ" htmlFor={`${id}-d`}><span className="cg-lab">À partir du</span>
            <input id={`${id}-d`} type="date" value={debut} onChange={(e) => setDebut(e.target.value || aujourdhui())} /></label>
          <label className="cg-champ" htmlFor={`${id}-f`}><span className="cg-lab">Jusqu’au (facultatif)</span>
            <input id={`${id}-f`} type="date" value={fin} min={debut} onChange={(e) => setFin(e.target.value)} /></label>
          {quoi === 'mission' && <>
            <label className="cg-champ" htmlFor={`${id}-l`}><span className="cg-lab">Lieu (facultatif)</span>
              <ChampSuggestions id={`${id}-l`} maxLength={120} valeur={lieu} onChange={setLieu} chercher={chercherVilles} placeholder="Ville ou code postal" /></label>
            <label className="cg-champ" htmlFor={`${id}-r`}><span className="cg-lab">Référent (facultatif)</span>
              <input id={`${id}-r`} maxLength={120} value={referent} onChange={(e) => setReferent(e.target.value)} /></label>
            <label className="cg-case"><input type="checkbox" checked={remunere} onChange={(e) => setRemunere(e.target.checked)} />Intervenant rémunéré (contrat signé à part)</label>
          </>}
        </>}
        {msg && <p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{msg}</p>}
      </div>
    </Feuille>
  );
}
