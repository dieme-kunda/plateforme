'use client';
// Encaissement en 2 gestes : (1) choisir le membre, (2) confirmer dans la feuille → reçu en grand.
// Lot L1 (forum) : tarifs lus dans les réglages, restauration (repas, boissons) avec reçu rattaché au forum,
// carnet hors ligne (sans réseau, la ligne est gardée avec la référence du carnet papier), « Caisse du jour »,
// confirmation avant un 2e encaissement identique (indice dk_doublon renvoyé par la base, lot L4).
import { telComposer } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { FORMULES, OBJETS_PAIEMENT, fmtDate } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { libMoyen } from './finances/commun';
import { ageDe, peutEtreSenior, useAgeSenior } from '@/lib/remise';
import { Feuille, Ico, correspond, erreurReseau, etatCarte, eur, exporterCsv, initiales, messageErreur, nomDe, copier, vibrer, useAdmin, type R } from './outils';
import { CLE_REFUS, envoyerCarnet, lireCarnet, lireLS, ecrireLS, noterAuCarnet, useCarnet, useReglagesCaisse, type Article } from './forumOutils';
import { evenementParDefaut, useEvenements } from './Forum';
import { encaisserEnUnGeste } from './finances/encaissementLot';

type Ligne = { objet: 'carte' | 'cotisation_mensuelle' | 'cotisation_senior' | 'don' | 'service'; montant: number; numero?: string; libelle?: string };
type Recu = { nom: string; lignes: Ligne[]; moyen: string; le: string; telephone?: string; parSansCompte?: boolean; carnet?: string; aJour?: string | null };
type Moyen = 'especes' | 'cheque' | 'virement' | 'carte_bancaire';

// Recherche d'un membre (nom, téléphone, numéro, ville, village). Sans la liste des membres (chargé de mission
// Finances hors bureau) : recherche à l'accueil en base, sans téléphone ni finances (chercher_membre_accueil).
export function RechercheMembre({ choisir, autoFocus = true, limite = 8 }: { choisir: (m: R) => void; autoFocus?: boolean; limite?: number }) {
  const { membres } = useAdmin();
  const sb = createClient();
  const [q, setQ] = useState('');
  const [distants, setDistants] = useState<R[]>([]);
  useEffect(() => {
    if (membres.length || q.trim().length < 2) { setDistants([]); return; }
    const t = setTimeout(async () => {
      const { data, error } = await sb.rpc('chercher_membre_accueil', { p_q: q.trim() });
      setDistants(error ? [] : ((data as R[]) ?? []).map((m) => ({ id: m.id, prenom: m.nom, nom: '', numero_membre: m.numero_membre, ville: m.ville,
        statut: m.carte_valide ? 'active' : m.a_une_carte ? 'expiree' : 'sans_carte' })));
    }, 250);
    return () => clearTimeout(t);
  }, [q, membres.length, sb]);
  const vus = useMemo(() => {
    if (!q.trim()) return [];
    if (!membres.length) return distants.slice(0, limite);
    return membres.filter((m) => correspond(q, m.prenom, m.nom, m.telephone, m.numero_membre, m.email, m.ville, m.village)).slice(0, limite);
  }, [q, membres, limite, distants]);
  return (
    <div className="ad-recherche">
      <label className="champ">
        <span>Chercher le membre</span>
        <input className="input" type="search" autoFocus={autoFocus} placeholder="Nom, téléphone ou numéro DK-…" value={q}
          onChange={(e) => setQ(e.target.value)} autoComplete="off" enterKeyHint="search" />
      </label>
      {q.trim() && !vus.length && <p className="muted">Personne ne correspond. Vérifiez l’orthographe ou cherchez par téléphone.</p>}
      <ul className="ad-resultats">
        {vus.map((m) => {
          const c = etatCarte(m);
          return (
            <li key={m.id}>
              <button type="button" className="ad-ligne-membre" onClick={() => choisir(m)}>
                <span className="ad-init" aria-hidden="true">{initiales(m)}</span>
                <span className="ad-lm-txt"><b>{nomDe(m)}</b><span>{[m.numero_membre, m.telephone, m.ville].filter(Boolean).join(' · ')}</span></span>
                <span className={`pastille ${c.ton}`}>{c.libelle}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Situation → objets proposés d'office
function preRemplir(m: R | null): Set<Ligne['objet']> {
  const s = new Set<Ligne['objet']>();
  if (!m) { s.add('don'); return s; }
  const c = etatCarte(m);
  if (c.cle !== 'active') s.add('carte');
  const f = m.formule_souhaitee ?? m.formule;
  // la cotisation souhaitée est proposée avec la carte ; une carte déjà active sans cotisation : rien d'office
  if (f === 'senior') s.add('cotisation_senior');
  else if (f === 'cotisant') s.add('cotisation_mensuelle');
  return s;
}

export function FeuilleEncaissement({ ouverte, membreDepart, fermer }: { ouverte: boolean; membreDepart: R | null; fermer: () => void }) {
  const sb = createClient();
  const { rechargerMembres, tresorerie, moi, enLigne } = useAdmin();
  const { tarifs, menu: menuCaisse } = useReglagesCaisse();
  const [vue, setVue] = useState<'encaisser' | 'vente' | 'bilan'>('encaisser');
  const [horsLigne, setHorsLigne] = useState(false);
  const [carnet, setCarnet] = useState('');
  useEnvoiCarnet(enLigne);
  const [membre, setMembre] = useState<R | null>(membreDepart);
  const [sansCompte, setSansCompte] = useState(false);
  const [payeur, setPayeur] = useState('');
  const [objets, setObjets] = useState<Set<Ligne['objet']>>(new Set());
  const [mois, setMois] = useState(1);
  const [don, setDon] = useState('');
  const [moyen, setMoyen] = useState<Moyen>('especes');
  const [reference, setReference] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [recu, setRecu] = useState<Recu | null>(null);
  const ageSenior = useAgeSenior();
  // P55-3 : « payé par » un autre membre (le reçu reste au nom du membre ; le payeur est gardé et prévenu)
  const [parAutre, setParAutre] = useState(false);
  const [payePar, setPayePar] = useState<R | null>(null);

  useEffect(() => {
    if (!ouverte) return;
    rechargerMembres(); // liste des membres à jour à chaque ouverture (inscrits du jour, cartes activées)
    setMembre(membreDepart); setSansCompte(false); setPayeur(''); setObjets(preRemplir(membreDepart));
    setMois(1); setDon(''); setMoyen('especes'); setReference(''); setErr(''); setRecu(null); setEnvoi(false);
    setVue('encaisser'); setHorsLigne(false); setCarnet(''); setParAutre(false); setPayePar(null);
  }, [ouverte, membreDepart, rechargerMembres]);

  const choisirMembre = (m: R) => { setMembre(m); setObjets(preRemplir(m)); setErr(''); setParAutre(false); setPayePar(null); };
  const basculer = (o: Ligne['objet']) => setObjets((s) => {
    const n = new Set(s);
    if (n.has(o)) n.delete(o); else {
      n.add(o);
      if (o === 'cotisation_mensuelle') n.delete('cotisation_senior');
      if (o === 'cotisation_senior') n.delete('cotisation_mensuelle');
    }
    return n;
  });

  const lignes: Ligne[] = [];
  // Montants lus dans les réglages (la base refuse un montant différent du tarif)
  if (!sansCompte && objets.has('carte')) lignes.push({ objet: 'carte', montant: tarifs.carte });
  if (!sansCompte && objets.has('cotisation_mensuelle')) for (let i = 0; i < mois; i++) lignes.push({ objet: 'cotisation_mensuelle', montant: tarifs.cotisation });
  if (!sansCompte && objets.has('cotisation_senior')) for (let i = 0; i < mois; i++) lignes.push({ objet: 'cotisation_senior', montant: tarifs.senior });
  const montantDon = Math.round(Number(String(don).replace(',', '.')) * 100) / 100;
  if ((sansCompte || objets.has('don')) && montantDon > 0) lignes.push({ objet: 'don', montant: montantDon });
  const total = lignes.reduce((s, l) => s + l.montant, 0);
  const cotis = objets.has('cotisation_mensuelle') || objets.has('cotisation_senior');
  // P46-7 : cotisation senior pour un membre plus jeune que l'âge senior, ou sans date de naissance : refusée, comme à
  // l'inscription et en ligne (la base refuse aussi). On propose la cotisation mensuelle ou de corriger la fiche.
  const seniorDouteux = !sansCompte && !!membre && objets.has('cotisation_senior') && !peutEtreSenior(membre.date_naissance, ageSenior);
  const ageMembre = ageDe(membre?.date_naissance);
  const payeurOk = !parAutre || !(objets.has('carte') || objets.has('cotisation_mensuelle') || objets.has('cotisation_senior')) || (!!payePar && payePar.id !== membre?.id);
  const pret = tresorerie && lignes.length > 0 && (sansCompte ? payeur.trim().length > 1 : !!membre) && !seniorDouteux && payeurOk && !envoi;
  // « À jour jusqu'au … » et ce que donne l'encaissement (même règle que la base : un mois de plus à partir de l'échéance, ou d'aujourd'hui)
  const aujP = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const cotisJusquau: string | null = membre?.cotisation_a_jour_jusquau ? String(membre.cotisation_a_jour_jusquau).slice(0, 10) : null;
  // Aperçu calculé par la base (cotisation_apres : le même calcul que l'encaissement, fin de mois comprise)
  const [apresCotis, setApresCotis] = useState<string | null>(null);
  useEffect(() => {
    setApresCotis(null);
    if (!cotis || !membre || sansCompte) return;
    let vivant = true;
    sb.rpc('cotisation_apres', { p_jusquau: cotisJusquau, p_mois: mois }).then(({ data, error }) => { if (vivant && !error && typeof data === 'string') setApresCotis(data); });
    return () => { vivant = false; };
  }, [cotis, membre?.id, sansCompte, cotisJusquau, mois]); // eslint-disable-line react-hooks/exhaustive-deps

  const argsDe = (l: Ligne) => {
    const ref = moyen !== 'especes' ? reference.trim() : '';
    return { p_profil: sansCompte ? null : membre!.id, p_objet: l.objet, p_montant: l.montant, p_moyen: moyen, p_note: sansCompte ? payeur.trim() : null, p_reference: ref || null,
      ...(!sansCompte && parAutre && payePar && l.objet !== 'don' && l.objet !== 'service' ? { p_paye_par: payePar.id } : {}) };
  };
  const cleGeste = useRef<string | undefined>(undefined);
  // N1 : un autre geste (autre membre, autres lignes, autre moyen, nouvelle ouverture) = une nouvelle clé
  useEffect(() => { cleGeste.current = undefined; }, [ouverte, membre?.id, lignes.length, total, moyen, reference, payePar?.id]);
  const valider = async () => {
    if (!pret) return;
    setEnvoi(true); setErr('');
    // tresorerie (P20-4) : tout le geste en une fois (tout ou rien) ; sans encaisser_lot en base, ligne par ligne comme avant.
    // La clé du geste reste la même tant que le geste n'a pas abouti (nouvel essai après une coupure : aucun reçu en double).
    if (!cleGeste.current) cleGeste.current = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : undefined;
    try {
      const ref1 = moyen !== 'especes' ? reference.trim() : '';
      const g = await encaisserEnUnGeste(sb, { profil: sansCompte ? null : membre!.id, lignes, moyen, note: sansCompte ? payeur.trim() : null,
        reference: ref1 || null, payePar: !sansCompte && parAutre && payePar ? payePar.id : null, cle: cleGeste.current });
      if (g.fait) {
        cleGeste.current = undefined;
        vibrer(60);
        setRecu({ nom: sansCompte ? payeur.trim() : `${nomDe(membre)}${parAutre && payePar ? ` (réglé par ${nomDe(payePar)})` : ''}`, lignes: lignes.map((l, i) => ({ ...l, numero: g.numeros[i] })),
          moyen, le: new Date().toISOString(), telephone: membre?.telephone, parSansCompte: sansCompte, aJour: cotis ? g.aJour : null });
        setEnvoi(false); rechargerMembres(); return;
      }
      if (g.annule) { cleGeste.current = undefined; setEnvoi(false); setErr('Rien n’a été encaissé.'); return; }
      if (!g.absente) { if ((g.erreur as { hint?: string } | undefined)?.hint === 'dk_geste_autre') cleGeste.current = undefined; throw g.erreur; }
    } catch (e) {
      setEnvoi(false);
      if (erreurReseau(e)) { setHorsLigne(true); return; }
      setErr(messageErreur(e)); return;
    }
    const faits: Ligne[] = [];
    try {
      for (const l of lignes) {
        // Sans compte, la note porte le nom du donateur. La référence (n° de chèque, de transaction) a sa propre colonne.
        const args = argsDe(l);
        let { data, error } = await sb.rpc('encaisser', args);
        // Même membre, même objet, même montant il y a quelques minutes (lot L4) : on demande avant de recommencer
        if (error && error.hint === 'dk_doublon') {
          if (!(await confirmer({ question: 'Déjà encaissé ?', detail: error.message, oui: 'Oui, il paie une 2e fois', non: 'Non, ne pas encaisser' }))) {
            if (faits.length) break;
            setEnvoi(false); setErr('Rien n’a été encaissé.'); return;
          }
          ({ data, error } = await sb.rpc('encaisser', { ...args, p_doublon_ok: true }));
        }
        // Base pas encore à jour (encaisser sans p_reference ou sans p_paye_par) : la référence et le payeur passent dans la note
        if (error && (error.code === 'PGRST202' || /p_reference|p_paye_par/.test(error.message ?? ''))) {
          const { p_reference, p_paye_par, ...sansRef } = args as typeof args & { p_paye_par?: string };
          const note = [args.p_note, p_paye_par && payePar ? `Payé par ${nomDe(payePar)}` : null, p_reference ? `Réf. ${p_reference}` : null].filter(Boolean).join(' · ') || null;
          ({ data, error } = await sb.rpc('encaisser', { ...sansRef, p_note: note }));
        }
        if (error) throw error;
        faits.push({ ...l, numero: String(data) });
      }
    } catch (e) {
      setEnvoi(false);
      if (!faits.length && erreurReseau(e)) { setHorsLigne(true); return; } // pas de réseau : proposer le carnet hors ligne
      if (faits.length) {
        setRecu({ nom: sansCompte ? payeur.trim() : nomDe(membre), lignes: faits, moyen, le: new Date().toISOString(), telephone: membre?.telephone });
        setErr(`Attention : seuls ${faits.length} encaissement(s) sur ${lignes.length} ont été enregistrés. ${messageErreur(e)}`);
      } else setErr(messageErreur(e));
      rechargerMembres();
      return;
    }
    vibrer(60);
    setRecu({ nom: sansCompte ? payeur.trim() : `${nomDe(membre)}${parAutre && payePar ? ` (réglé par ${nomDe(payePar)})` : ''}`, lignes: faits, moyen, le: new Date().toISOString(), telephone: membre?.telephone, parSansCompte: sansCompte });
    setEnvoi(false);
    rechargerMembres();
  };
  const noterHorsLigne = () => {
    if (!carnet.trim()) return;
    const nom = sansCompte ? payeur.trim() : nomDe(membre);
    noterAuCarnet(lignes.map((l) => ({ fn: 'encaisser' as const, args: argsDe(l), libelle: `${OBJETS_PAIEMENT[l.objet]} · ${nom}`, montant: l.montant, carnet: carnet.trim() })));
    vibrer(60);
    setRecu({ nom, lignes, moyen, le: new Date().toISOString(), carnet: carnet.trim() });
  };

  if (recu && ouverte) return <EcranRecu recu={recu} avertissement={err} parQui={nomDe(moi)} fermer={fermer} />;
  if (vue === 'vente') return <FeuilleVente ouverte={ouverte} fermer={fermer} retour={() => setVue('encaisser')} />;
  if (vue === 'bilan') return <FeuilleCaisseDuJour ouverte={ouverte} fermer={fermer} retour={() => setVue('encaisser')} />;

  const libelleMoyen = moyen === 'especes' ? 'en espèces' : moyen === 'cheque' ? 'par chèque' : moyen === 'carte_bancaire' ? 'par carte bancaire' : 'par virement';
  return (
    <Feuille titre={membre && !sansCompte ? `Encaisser pour ${nomDe(membre)}` : 'Encaisser'} ouverte={ouverte} fermer={fermer}
      pied={(membre || sansCompte) ? (horsLigne ? (
        <PiedCarnet carnet={carnet} setCarnet={setCarnet} total={total} noter={noterHorsLigne} reessayer={() => { setHorsLigne(false); valider(); }} />
      ) : (
        <>
          <p className="erreur" role="alert">{err}</p>
          <button className="btn xl plein" disabled={!pret} onClick={valider}>
            {envoi ? 'Enregistrement…' : lignes.length ? `Encaisser ${eur(total)} ${libelleMoyen}` : 'Choisissez ce qui est payé'}
          </button>
        </>
      )) : null}>
      {!tresorerie && <p className="erreur">L’encaissement est réservé à la trésorerie et au gouvernement.</p>}
      {!membre && !sansCompte ? (
        <div className="ad-pile">
          <div className="tuiles petites">
            {menuCaisse.length > 0 && <button type="button" className="tuile" onClick={() => setVue('vente')}><b>Restauration</b><span>Repas, boissons : reçu rattaché au forum.</span></button>}
            <button type="button" className="tuile" onClick={() => setVue('bilan')}><b>Caisse du jour</b><span>Cartes, cotisations, dons, ventes, espèces à déposer.</span></button>
          </div>
          <RechercheMembre choisir={choisirMembre} />
          <button type="button" className="lien" onClick={() => { setSansCompte(true); setObjets(new Set(['don'])); }}>
            Don d’une personne sans compte
          </button>
        </div>
      ) : (
        <div className="ad-pile">
          {membre && !sansCompte && (
            <div className="ad-qui">
              <span className="ad-init" aria-hidden="true">{initiales(membre)}</span>
              <div><b>{nomDe(membre)}</b><span>{membre.numero_membre} · {etatCarte(membre).libelle}{membre.carte_valide_jusquau ? ` (${etatCarte(membre).cle === 'active' ? 'jusqu’au' : 'le'} ${fmtDate(membre.carte_valide_jusquau, { dateStyle: 'short' })})` : ''}{membre.formule_souhaitee ? ` · souhaite : ${FORMULES[membre.formule_souhaitee]}` : ''}</span>
                {cotisJusquau && <span>{cotisJusquau >= aujP ? `Cotisation à jour jusqu’au ${fmtDate(cotisJusquau, { dateStyle: 'long' })}` : `Cotisation : plus à jour depuis le ${fmtDate(cotisJusquau, { dateStyle: 'long' })} (les mois passés ne sont pas dus : elle reprend aujourd’hui)`}</span>}</div>
              {!membreDepart && <button type="button" className="lien" onClick={() => setMembre(null)}>Changer</button>}
            </div>
          )}
          {sansCompte && (
            <label className="champ"><span>Nom de la personne qui donne</span>
              <input className="input" value={payeur} onChange={(e) => setPayeur(e.target.value)} placeholder="Prénom et nom" autoComplete="off" />
              <small>Un don n’ouvre aucun droit. Le reçu porte ce nom.</small>
            </label>
          )}
          {!sansCompte && (
            <fieldset className="ad-fs">
              <legend className="lab">Ce qui est payé</legend>
              <div className="tuiles petites">
                <button type="button" className="tuile" aria-pressed={objets.has('carte')} onClick={() => basculer('carte')}>
                  <b>Carte · {eur(tarifs.carte)}</b><span>Pour l’année. Obligatoire pour les services.</span></button>
                <button type="button" className="tuile" aria-pressed={objets.has('cotisation_mensuelle')} onClick={() => basculer('cotisation_mensuelle')}>
                  <b>Mensuelle · {eur(tarifs.cotisation)}</b><span>Par mois, facultative.</span></button>
                <button type="button" className="tuile" aria-pressed={objets.has('cotisation_senior')} onClick={() => basculer('cotisation_senior')}>
                  <b>Senior · {eur(tarifs.senior)}</b><span>Par mois, à partir de {ageSenior} ans.</span></button>
                <button type="button" className="tuile" aria-pressed={objets.has('don')} onClick={() => basculer('don')}>
                  <b>Don</b><span>Montant libre.</span></button>
              </div>
            </fieldset>
          )}
          {seniorDouteux && (
            <div className="panneau ad-avert-senior" role="alert">
              <p style={{ margin: 0 }}><b>Attention :</b> {ageMembre === null
                ? `la date de naissance de ce membre n’est pas renseignée. La cotisation senior est réservée aux membres de ${ageSenior} ans et plus.`
                : `ce membre a ${ageMembre} ans. La cotisation senior est réservée aux membres de ${ageSenior} ans et plus.`}</p>
              <p className="small" style={{ margin: 0 }}>Encaissez la cotisation mensuelle, ou corrigez d’abord la date de naissance dans sa fiche si elle est fausse.</p>
            </div>
          )}
          {cotis && !sansCompte && (
            <div className="ad-mois" role="group" aria-label="Nombre de mois">
              <span className="lab">Nombre de mois</span>
              <button type="button" className="btn o sm" aria-label="Un mois de moins" onClick={() => setMois((x) => Math.max(1, x - 1))}>−</button>
              <b aria-live="polite">{mois} mois</b>
              <button type="button" className="btn o sm" aria-label="Un mois de plus" onClick={() => setMois((x) => Math.min(12, x + 1))}>+</button>
            </div>
          )}
          {cotis && !sansCompte && apresCotis && (
            <p className="small" role="status" style={{ margin: 0 }}>Après ce paiement : cotisation à jour jusqu’au <b>{fmtDate(apresCotis, { dateStyle: 'long' })}</b> ({mois} reçu{mois > 1 ? 's' : ''}, un par mois).</p>
          )}
          {!sansCompte && membre && (objets.has('carte') || cotis) && (
            <fieldset className="ad-fs">
              <legend className="lab">Qui paie ? (carte et cotisation)</legend>
              <label className="coche"><input type="checkbox" checked={parAutre} onChange={(e) => { setParAutre(e.target.checked); if (!e.target.checked) setPayePar(null); }} />
                <span>Payé par un autre membre (un enfant, un neveu…) : le reçu reste au nom de {membre.prenom ?? 'ce membre'}, le payeur est noté et prévenu.</span></label>
              {parAutre && (payePar
                ? <p style={{ margin: 0 }}>Payé par <b>{nomDe(payePar)}</b>{payePar.numero_membre ? ` (${payePar.numero_membre})` : ''} <button type="button" className="lien" onClick={() => setPayePar(null)}>Changer</button></p>
                : <RechercheMembre choisir={(m) => setPayePar(m.id === membre.id || m.sortie_le || m.decede_le ? null : m)} autoFocus={false} limite={5} />)}
              {parAutre && !payePar && <p className="small muted" style={{ margin: 0 }}>Cherchez le membre qui paie.</p>}
            </fieldset>
          )}
          {(sansCompte || objets.has('don')) && (
            <label className="champ"><span>Montant du don (€)</span>
              <input className="input" inputMode="decimal" value={don} onChange={(e) => setDon(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Par exemple 20" />
            </label>
          )}
          <fieldset className="ad-fs">
            <legend className="lab">Moyen de paiement</legend>
            <div className="puces">
              {(['especes', 'cheque', 'virement', 'carte_bancaire'] as const).map((k) => (
                <button key={k} type="button" className="puce-choix" aria-pressed={moyen === k} onClick={() => setMoyen(k)}>{libMoyen(k)}</button>
              ))}
            </div>
          </fieldset>
          {moyen !== 'especes' && (
            <label className="champ"><span>Référence (facultatif)</span>
              <input className="input" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} placeholder={moyen === 'cheque' ? 'N° du chèque' : 'N° de transaction'} autoComplete="off" />
              <small>Elle figure sur le reçu, pour retrouver le paiement sur le relevé.</small>
            </label>
          )}
          {lignes.length > 0 && (
            <ul className="ad-detail-total">
              {groupe(lignes).map(([o, n, m]) => <li key={o}><span>{o}{n > 1 ? ` × ${n}` : ''}</span><b>{eur(m)}</b></li>)}
              <li className="total"><span>Total</span><b>{eur(total)}</b></li>
            </ul>
          )}
          {cotis && mois > 1 && <p className="small">Un reçu par mois est établi ({mois} reçus).</p>}
        </div>
      )}
    </Feuille>
  );
}

const libLigne = (l: Ligne) => l.libelle ?? OBJETS_PAIEMENT[l.objet] ?? l.objet;
function groupe(lignes: Ligne[]): [string, number, number][] {
  const m = new Map<string, [number, number]>();
  for (const l of lignes) { const k = libLigne(l); const x = m.get(k) ?? [0, 0]; m.set(k, [x[0] + 1, x[1] + l.montant]); }
  return [...m.entries()].map(([o, [n, t]]) => [o, n, t]);
}

export function EcranRecu({ recu, avertissement, parQui, fermer, encore }: { recu: Recu; avertissement?: string; parQui: string; fermer: () => void; encore?: { libelle: string; faire: () => void } }) {
  const [copie, setCopie] = useState(false);
  const total = recu.lignes.reduce((s, l) => s + l.montant, 0);
  const numeros = recu.lignes.map((l) => l.numero).filter(Boolean) as string[];
  const texte = `Diémé Kunda — ${recu.carnet ? `carnet ${recu.carnet} (reçu établi au retour du réseau)` : `reçu ${numeros.join(', ')}`}\n${recu.nom}\n${groupe(recu.lignes).map(([o, n, m]) => `${o}${n > 1 ? ` × ${n}` : ''} : ${eur(m)}`).join('\n')}\nTotal : ${eur(total)} (${libMoyen(recu.moyen)})\nLe ${fmtDate(recu.le, { dateStyle: 'long', timeStyle: 'short' })}. Merci !`;
  const sms = recu.telephone && telComposer(recu.telephone) ? `sms:${telComposer(recu.telephone)}?&body=${encodeURIComponent(texte)}` : null;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, [fermer]);
  return (
    <div className="recu-fond" role="dialog" aria-modal="true" aria-label="Reçu">
      <div className="recu">
        <div className="recu-coche" aria-hidden="true"><Ico n="ok" taille={44} /></div>
        <p className="lab">{recu.carnet ? 'Noté au carnet hors ligne' : 'Reçu'}</p>
        <p className="recu-num">{recu.carnet ? `Carnet ${recu.carnet}` : numeros.length === 1 ? numeros[0] : `${numeros[0]} … ${numeros[numeros.length - 1]}`}</p>
        <p className="recu-montant">{eur(total)}</p>
        <p className="recu-nom">{recu.nom}</p>
        <ul className="ad-detail-total">
          {groupe(recu.lignes).map(([o, n, m]) => <li key={o}><span>{o}{n > 1 ? ` × ${n}` : ''}</span><b>{eur(m)}</b></li>)}
          <li><span>Moyen</span><b>{libMoyen(recu.moyen)}</b></li>
          <li><span>Encaissé par</span><b>{parQui}</b></li>
          <li><span>Le</span><b>{fmtDate(recu.le, { dateStyle: 'medium', timeStyle: 'short' })}</b></li>
          {recu.aJour && <li><span>Cotisation à jour jusqu’au</span><b>{fmtDate(recu.aJour, { dateStyle: 'long' })}</b></li>}
        </ul>
        {numeros.length > 1 && <p className="small">Reçus : {numeros.join(', ')}</p>}
        {avertissement && <p className="erreur" role="alert">{avertissement}</p>}
        <p className="small">{recu.carnet ? 'Pas de réseau : remettez le reçu du carnet papier. La ligne est gardée sur cet appareil et le reçu numéroté sera établi dès le retour du réseau.' : 'Montrez ce reçu. Un membre le retrouve aussi dans son espace.'}</p>
        <div className="recu-actions">
          <button className="btn o sm" onClick={async () => setCopie(await copier(texte))}>{copie ? 'Texte copié' : 'Copier le reçu'}</button>
          {sms && <a className="btn o sm" href={sms}>Envoyer par SMS</a>}
          <button className="btn o sm" onClick={() => window.print()}>Imprimer</button>
          {encore && <button className="btn o" onClick={encore.faire}>{encore.libelle}</button>}
          <button className="btn xl plein" onClick={fermer}>Terminé</button>
        </div>
      </div>
    </div>
  );
}

// ---------- Carnet hors ligne ----------
function PiedCarnet({ carnet, setCarnet, total, noter, reessayer }: { carnet: string; setCarnet: (v: string) => void; total: number; noter: () => void; reessayer: () => void }) {
  return (
    <div className="ad-pile">
      <p className="erreur" role="alert"><b>Pas de réseau.</b> Encaissez quand même : remplissez le carnet papier, puis notez ici son numéro. Le reçu numéroté sera établi tout seul au retour du réseau.</p>
      <label className="champ"><span>Référence du carnet papier (n° de page ou de souche)</span>
        <input className="input" value={carnet} maxLength={20} onChange={(e) => setCarnet(e.target.value)} placeholder="Par exemple 12" autoComplete="off" /></label>
      <button className="btn xl plein" disabled={!carnet.trim()} onClick={noter}>Noter {eur(total)} dans le carnet hors ligne</button>
      <button className="btn o" onClick={reessayer}>Réessayer en ligne</button>
    </div>
  );
}

/** Envoie le carnet hors ligne dès que le réseau revient (et toutes les 30 s s'il reste des lignes). */
function useEnvoiCarnet(enLigne: boolean) {
  const envoyer = useCallback(async () => {
    if (!navigator.onLine || !lireCarnet().length) return;
    const { faits, refus } = await envoyerCarnet();
    if (faits.length) toast(`Carnet hors ligne envoyé : ${faits.length} reçu${faits.length > 1 ? 's' : ''} établi${faits.length > 1 ? 's' : ''}.`, { type: 'ok' });
    if (refus.length) toast(`${refus.length} ligne${refus.length > 1 ? 's' : ''} du carnet refusée${refus.length > 1 ? 's' : ''} : voir « Caisse du jour ».`, { type: 'err' });
  }, []);
  useEffect(() => { if (enLigne) envoyer(); }, [enLigne, envoyer]);
  useEffect(() => { const t = setInterval(envoyer, 30000); return () => clearInterval(t); }, [envoyer]);
}

// ---------- Restauration du forum : articles du menu (réglage forum_menu), quantités, reçu rattaché à l'activité ----------
function FeuilleVente({ ouverte, fermer, retour }: { ouverte: boolean; fermer: () => void; retour: () => void }) {
  const sb = createClient();
  const { moi, tresorerie } = useAdmin();
  const { menu } = useReglagesCaisse();
  const evs = useEvenements();
  const [ev, setEv] = useState('');
  const [q, setQ] = useState<Record<string, number>>({});
  const [autre, setAutre] = useState<{ libelle: string; prix: string; n: number }>({ libelle: '', prix: '', n: 1 });
  const [moyen, setMoyen] = useState<Moyen>('especes');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [horsLigne, setHorsLigne] = useState(false);
  const [carnet, setCarnet] = useState('');
  const [recu, setRecu] = useState<Recu | null>(null);
  useEffect(() => { if (!ev && evs.length) setEv(evenementParDefaut(evs)); }, [evs, ev]);
  const evActuel = evs.find((e) => e.id === ev);
  const prixAutre = Math.round(Number(autre.prix.replace(',', '.')) * 100) / 100;
  const articles: (Article & { n: number })[] = [
    ...menu.map((a) => ({ ...a, n: q[a.libelle] ?? 0 })).filter((a) => a.n > 0),
    ...(autre.libelle.trim() && prixAutre > 0 ? [{ libelle: autre.libelle.trim(), prix: prixAutre, n: autre.n }] : []),
  ];
  const total = Math.round(articles.reduce((s, a) => s + a.n * a.prix, 0) * 100) / 100;
  const pret = tresorerie && !!ev && articles.length > 0 && !envoi;
  const maj = (k: string, d: number) => setQ((x) => ({ ...x, [k]: Math.max(0, Math.min(50, (x[k] ?? 0) + d)) }));
  const lignesRecu = (numeros: string[] = []): Ligne[] => articles.map((a, i) => ({ objet: 'service', libelle: `${a.libelle} × ${a.n}`, montant: a.n * a.prix, numero: numeros[i] }));
  const argsDe = (a: Article & { n: number }) => ({ p_evenement: ev, p_libelle: a.libelle, p_quantite: a.n, p_prix_unitaire: a.prix, p_moyen: moyen, p_reference: null });

  const valider = async () => {
    if (!pret) return;
    setEnvoi(true); setErr('');
    const numeros: string[] = [];
    try {
      for (const a of articles) {
        const { data, error } = await sb.rpc('encaisser_vente', argsDe(a));
        if (error) throw error;
        numeros.push(String(data));
      }
    } catch (e) {
      setEnvoi(false);
      if (!numeros.length && erreurReseau(e)) { setHorsLigne(true); return; }
      if (/encaisser_vente|could not find the function/i.test(String((e as any)?.message ?? ''))) { setErr('La caisse du forum n’est pas encore en service. Notez les ventes sur le carnet papier.'); return; }
      if (numeros.length) { setRecu({ nom: `Vente · ${evActuel?.titre ?? ''}`, lignes: lignesRecu(numeros).slice(0, numeros.length), moyen, le: new Date().toISOString() }); setErr(`Attention : seuls ${numeros.length} article(s) sur ${articles.length} enregistrés. ${messageErreur(e)}`); return; }
      setErr(messageErreur(e)); return;
    }
    vibrer(60); setEnvoi(false);
    setRecu({ nom: `Vente · ${evActuel?.titre ?? ''}`, lignes: lignesRecu(numeros), moyen, le: new Date().toISOString() });
  };
  const noter = () => {
    if (!carnet.trim()) return;
    noterAuCarnet(articles.map((a) => ({ fn: 'encaisser_vente' as const, args: argsDe(a), libelle: `Vente ${a.libelle} × ${a.n}`, montant: a.n * a.prix, carnet: carnet.trim() })));
    vibrer(60);
    setRecu({ nom: `Vente · ${evActuel?.titre ?? ''}`, lignes: lignesRecu(), moyen, le: new Date().toISOString(), carnet: carnet.trim() });
  };
  const encore = () => { setRecu(null); setQ({}); setAutre({ libelle: '', prix: '', n: 1 }); setHorsLigne(false); setCarnet(''); setErr(''); };

  if (recu && ouverte) return <EcranRecu recu={recu} avertissement={err} parQui={nomDe(moi)} fermer={fermer} encore={{ libelle: 'Nouvelle vente', faire: encore }} />;
  return (
    <Feuille titre="Restauration" ouverte={ouverte} fermer={fermer}
      pied={horsLigne ? <PiedCarnet carnet={carnet} setCarnet={setCarnet} total={total} noter={noter} reessayer={() => { setHorsLigne(false); valider(); }} /> : (
        <><p className="erreur" role="alert">{err}</p>
          <button className="btn xl plein" disabled={!pret} onClick={valider}>{envoi ? 'Enregistrement…' : total > 0 ? `Encaisser ${eur(total)} ${moyen === 'especes' ? 'en espèces' : libMoyen(moyen).toLowerCase()}` : 'Choisissez les articles'}</button></>
      )}>
      <div className="ad-pile">
        <button type="button" className="lien" onClick={retour}><Ico n="retour" /> Encaisser une carte ou un don</button>
        {!tresorerie && <p className="erreur">L’encaissement est réservé à la trésorerie et au gouvernement.</p>}
        <label className="champ"><span>Activité</span>
          <select className="input" value={ev} onChange={(e) => setEv(e.target.value)}>
            {evs.map((e) => <option key={e.id} value={e.id}>{e.titre} — {fmtDate(e.debut, { dateStyle: 'medium' })}</option>)}
          </select></label>
        <ul className="ad-resultats" aria-label="Articles">
          {menu.map((a) => (
            <li key={a.libelle} className="ad-mois" role="group" aria-label={`${a.libelle}, ${eur(a.prix)}`}>
              <span className="lab" style={{ flex: 1 }}>{a.libelle} · {eur(a.prix)}</span>
              <button type="button" className="btn o sm" aria-label={`Un ${a.libelle.toLowerCase()} de moins`} onClick={() => maj(a.libelle, -1)} disabled={!q[a.libelle]}>−</button>
              <b aria-live="polite" style={{ minWidth: 28, textAlign: 'center' }}>{q[a.libelle] ?? 0}</b>
              <button type="button" className="btn o sm" aria-label={`Un ${a.libelle.toLowerCase()} de plus`} onClick={() => maj(a.libelle, 1)}>+</button>
            </li>
          ))}
        </ul>
        <details>
          <summary className="lab">Autre article</summary>
          <div className="ad-pile">
            <label className="champ"><span>Ce qui est vendu</span><input className="input" maxLength={40} value={autre.libelle} onChange={(e) => setAutre({ ...autre, libelle: e.target.value })} placeholder="Par exemple : Bissap 50 cl" /></label>
            <label className="champ"><span>Prix unitaire (€)</span><input className="input" inputMode="decimal" value={autre.prix} onChange={(e) => setAutre({ ...autre, prix: e.target.value.replace(/[^\d.,]/g, '') })} /></label>
            <div className="ad-mois" role="group" aria-label="Quantité">
              <span className="lab">Quantité</span>
              <button type="button" className="btn o sm" aria-label="Un de moins" onClick={() => setAutre({ ...autre, n: Math.max(1, autre.n - 1) })}>−</button>
              <b aria-live="polite">{autre.n}</b>
              <button type="button" className="btn o sm" aria-label="Un de plus" onClick={() => setAutre({ ...autre, n: Math.min(50, autre.n + 1) })}>+</button>
            </div>
          </div>
        </details>
        <fieldset className="ad-fs">
          <legend className="lab">Moyen de paiement</legend>
          <div className="puces">{(['especes', 'carte_bancaire', 'cheque'] as const).map((k) => <button key={k} type="button" className="puce-choix" aria-pressed={moyen === k} onClick={() => setMoyen(k)}>{libMoyen(k)}</button>)}</div>
        </fieldset>
        {articles.length > 0 && (
          <ul className="ad-detail-total">
            {articles.map((a) => <li key={a.libelle}><span>{a.libelle} × {a.n}</span><b>{eur(a.n * a.prix)}</b></li>)}
            <li className="total"><span>Total</span><b>{eur(total)}</b></li>
          </ul>
        )}
        <p className="small">Un reçu numéroté par article, rattaché à l’activité. Les prix se règlent dans les réglages (« forum_menu »).</p>
      </div>
    </Feuille>
  );
}

// ---------- Caisse du jour : ce qui a été encaissé aujourd'hui, et les espèces à déposer ----------
function FeuilleCaisseDuJour({ ouverte, fermer, retour }: { ouverte: boolean; fermer: () => void; retour: () => void }) {
  const sb = createClient();
  const attente = useCarnet();
  const [c, setC] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [refus, setRefus] = useState<string[]>([]);
  const charger = useCallback(async () => {
    setErr(''); setRefus(lireLS<string[]>(CLE_REFUS, []));
    const { data, error } = await sb.rpc('caisse_du_jour', {});
    if (error) { setErr(/caisse_du_jour|could not find the function/i.test(error.message ?? '') ? 'Le bilan de caisse n’est pas encore en service.' : messageErreur(error)); return; }
    setC(data as R);
  }, [sb]);
  useEffect(() => { if (ouverte) charger(); }, [ouverte, charger]);
  const lignes: R[] = c?.lignes ?? [];
  const parObjet = Object.entries(lignes.reduce<Record<string, number>>((m, l) => { const k = OBJETS_PAIEMENT[l.objet] ?? l.objet; m[k] = (m[k] ?? 0) + (l.sens === 'remboursement' ? -1 : 1) * Number(l.total); return m; }, {}));
  const exporter = () => exporterCsv(`caisse-${c?.jour ?? 'jour'}.csv`, ['Objet', 'Moyen', 'Sens', 'Nombre', 'Total'],
    [...lignes.map((l) => [OBJETS_PAIEMENT[l.objet] ?? l.objet, libMoyen(l.moyen), l.sens, l.nb, l.total]), ...(c?.ventes ?? []).map((v: R) => [`Vente ${v.libelle}`, '', '', v.quantite, v.total])]);
  return (
    <Feuille titre="Caisse du jour" ouverte={ouverte} fermer={fermer}>
      <div className="ad-pile">
        <button type="button" className="lien" onClick={retour}><Ico n="retour" /> Revenir à l’encaissement</button>
        {err && <p className="erreur" role="alert">{err}</p>}
        {attente.length > 0 && <p className="panneau" role="status"><b>{attente.length} ligne{attente.length > 1 ? 's' : ''} du carnet hors ligne</b> en attente d’envoi ({eur(attente.reduce((s, l) => s + l.montant, 0))}) : elles ne sont pas encore comptées ci-dessous.</p>}
        {refus.length > 0 && (
          <div className="panneau" role="alert">
            <p style={{ margin: 0 }}><b>Lignes du carnet refusées par la base</b> (argent reçu, à régler avec le trésorier) :</p>
            <ul>{refus.map((r, i) => <li key={i}>{r}</li>)}</ul>
            <button className="lien" onClick={async () => { if (await confirmer('Ces lignes sont réglées avec le trésorier ?')) { ecrireLS(CLE_REFUS, []); setRefus([]); } }}>C’est réglé, effacer</button>
          </div>
        )}
        {c && (<>
          <p className="small">{fmtDate(c.jour, { dateStyle: 'full' })} · {c.perimetre === 'tout' ? 'toute la caisse' : 'ce que vous avez encaissé vous-même'}</p>
          {!lignes.length ? <p className="muted">Rien d’encaissé aujourd’hui.</p> : (
            <ul className="ad-detail-total">
              {parObjet.map(([k, t]) => <li key={k}><span>{k}</span><b>{eur(t)}</b></li>)}
              <li className="total"><span>Total du jour</span><b>{eur(c.total)}</b></li>
              <li><span>Espèces à déposer</span><b>{eur(c.especes)}</b></li>
            </ul>
          )}
          {(c.ventes ?? []).length > 0 && (<>
            <h3 className="lab">Restauration</h3>
            <ul className="ad-detail-total">{(c.ventes as R[]).map((v) => <li key={v.libelle}><span>{v.libelle} × {v.quantite}</span><b>{eur(v.total)}</b></li>)}</ul>
          </>)}
          <div className="act-actions">
            <button className="btn o sm" onClick={charger}>Actualiser</button>
            {lignes.length > 0 && <button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter (tableur)</button>}
          </div>
        </>)}
      </div>
    </Feuille>
  );
}
