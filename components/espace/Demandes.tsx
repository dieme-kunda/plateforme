'use client';
/** Demandes : liste, nouvelle demande (guide de questions), détail et suivi, actions de la famille. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import QuestionsGuide, { reponsesConnues } from '@/components/guides/QuestionsGuide';
import { valeursConnues } from '@/components/guides/connus';
import BlocRecherche, { rechercheEnBase, rechercheVide, type Recherche } from '@/components/emploi/BlocRecherche';
import SuiviEmploi from '@/components/emploi/SuiviEmploi';
import Pieces from '@/components/demandes/Pieces';
import Coffre, { MasquerPassage } from '@/components/demandes/Coffre';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import SuiviParcours from '@/components/demandes/SuiviParcours';
import SuiviCourrierFamille from '@/components/courrier/SuiviCourrierFamille';
import AppelsFamille from '@/components/deuil/AppelsFamille';
import CoinEmploi from '@/components/emploi/CoinEmploi';
import { deposerPiece, estRechercheEmploi, libType, typeSelonAge } from '@/components/emploi/commun';
import { ACCORD_SANTE, COLONNES_GUIDE, demandeUrgence, guidePour, lireGuide, memeMotif, motifsDuService, pairesReponses, piecesDuMotif, questionDuBlocRecherche, questionEnDouble, questionVisible, reponsesLisibles, type Guide, type Valeurs } from '@/components/guides/guides';
import { messageErreur } from '@/components/famille/commun';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { paysProbable, telErreur, telLisible } from '@/lib/telephone';
import { POLES, SERVICES, STATUTS_DEMANDE, fmtDate, fmtHeure } from '@/lib/donnees';
import { echeanceLisible } from '@/lib/parcours';
import { toast } from '@/components/Toast';
import { type Aller, ETAPES_ACCOMP, lireMesDemandes, MOTIFS, Picto, pictoService, type R, URGENCE, URGENCE_TEL } from './base';
import { FeuilleService, Urgence } from './commun';
import { BandeauCarte, CommentPayer } from './Paiements';
import RappelCarte from './RappelCarte';
import { useEtatCarte } from '@/lib/carte';
import { type Avocate, type DemandeAvocat, lireAvocate, nomCourt, ouverte as avOuverte } from '@/components/avocate/commun';
import { InclusPrestation, PhotoAvocate } from '@/components/avocate/CarteAvocate';
import PageJuridique from '@/components/avocate/PageJuridique';
import DemandeAvocate from '@/components/avocate/DemandeAvocate';
import SuiviAvocate, { LigneAvocat } from '@/components/avocate/SuiviAvocate';
import EspaceAvocate from '@/components/avocate/EspaceAvocate';
// Refonte (D) : l'espace de la famille pour sa demande (étapes, prochain point, annonces, avis) ; repli silencieux sans le socle
import EspaceDemande, { type EtatSocle } from './demande/EspaceDemande';
import { uuid } from './messagerie';
import { recompterNotifications } from '@/components/Notifications';
import { estMineurDate } from '@/components/famille/commun';
import { ObjetsDuMessage } from '@/components/demandes/ObjetsJoints';
import { REPONSES_RAPIDES } from '@/lib/bo/lexique';
import type { ObjetJoint, QuiAgit } from '@/lib/bo/types';
import { quiAgitDemande } from '@/lib/bo/api';
// Moteur des demandes (moteur = 2) : dépôt par pôle et suivi par aide ; l'ancien moteur garde son affichage, sans mélange
import { moteurDisponible } from '@/lib/moteur/api';
import type { CatalogueDepot, EtatAide } from '@/lib/moteur/types';
import DepotParPole from '@/components/moteur/DepotParPole';
import SuiviMoteur from '@/components/moteur/SuiviMoteur';
import FriseMoteur from '@/components/moteur/Frise';

const MODES = [['appel', 'Par téléphone'], ['message', 'Par message (SMS, WhatsApp)'], ['email', 'Par e-mail']];
const CRENEAUX = ['Le matin', 'L’après-midi', 'Le soir', 'Le week-end'];
const FRISE = ['nouvelle', 'prise_en_charge', 'en_cours', 'resolue'];
const nomPole = (id?: string | null) => POLES.find((x) => x.id === id)?.nom ?? 'concerné';
/** Service « Être rappelé » : jamais une tuile, seulement le bouton « Être rappelé ». */
const tuiles = (l: R[]) => l.filter((x) => x.id !== 'rappel');
/** Départ du formulaire du deuil existant (un seul endroit : le moteur et l'ancien chemin l'ouvrent pareil). */
const DEPART_DEUIL = { service: 'sante', motif: 'Deuil', deces: true } as const;
const estDeuil = (service?: string, motif?: string) => service === 'sante' && /^deuil$/i.test((motif ?? '').trim());
/** Motifs scolaires : la demande est pour un enfant (« Pour quel enfant ? »). */
const MOTIFS_ENFANT = /^(école de mon enfant|aide aux devoirs|orientation|cours du soir)/i;
const BROUILLON = 'dk-brouillon-demande';
const lireBrouillon = (): R | null => { try { const b = JSON.parse(sessionStorage.getItem(BROUILLON) ?? 'null'); return b && Date.now() - (b.t ?? 0) < 24 * 3600e3 ? b : null; } catch { return null; } };
const effacerBrouillon = () => { try { sessionStorage.removeItem(BROUILLON); } catch { /* rien */ } };
/** Numéro de dossier, avec « Copier » (à donner si l'on appelle la maison). */
export function NumeroDossier({ numero }: { numero?: string | null }) {
  if (!numero) return null;
  const copier = async () => { try { await navigator.clipboard.writeText(numero); toast('Numéro copié.'); } catch { toast(`Votre numéro : ${numero}`); } };
  return <span className="es-dos">Dossier {numero}<button type="button" className="lien" onClick={copier} aria-label={`Copier le numéro ${numero}`}>Copier</button></span>;
}
/** Bouton « Un décès dans la famille » : un seul écran, urgent d'office (aussi pour l'accueil, lot L6). */
export function BoutonDeces({ ouvrir }: { ouvrir: () => void }) {
  return (
    <button type="button" className="es-deces" onClick={ouvrir}>
      <b>Un décès dans la famille</b>
      <span>Dites-le-nous en un écran : une personne de la maison vous rappelle, même le soir. Seul le pôle Solidarité le lit.</span>
    </button>
  );
}

export function Demandes({ p, valide, aller, extra }: { p: R; valide: boolean; aller: Aller; extra: R }) {
  const sb = createClient();
  const [services, setServices] = useState<R[]>(SERVICES as R[]);
  const [liste, setListe] = useState<R[] | null>(null);
  // #demandes/nouvelle[/étape], #demandes/deces, #demandes/rappel, #demandes/<id> : le bouton Retour du téléphone reste dans la rubrique
  const route = String(extra.voir ?? '');
  const routeNouvelle = /^nouvelle(\/\d)?$/.test(route);
  const routeDeces = route === 'deces' || !!extra.deces;
  const routeRappel = route === 'rappel' || !!extra.rappel;
  // L2b : #demandes/juridique (page du pôle), #demandes/avocate (espace de l'avocate), #demandes/avocat/<id> (suivi),
  // #demandes/avocat-rdv, #demandes/avocat-contrat, #demandes/avocat-confirmer/<id> (formulaire)
  const routeAvocat = /^(juridique|avocate|avocat\/.+|avocat-rdv|avocat-contrat|avocat-confirmer\/.+)$/.test(route) ? route : (extra.juridique ? 'juridique' : '');
  const [av, setAv] = useState<string>(routeAvocat);
  const [avocate, setAvocate] = useState<Avocate | null>(null);
  const [mesAvocat, setMesAvocat] = useState<DemandeAvocat[] | null>(null);
  const [aRepondreAvocate, setARepondreAvocate] = useState(0);
  const [vue, setVue] = useState<'liste' | 'nouvelle' | 'detail' | 'rappel'>(routeRappel ? 'rappel' : extra.service || extra.nouvelle || routeNouvelle || routeDeces ? 'nouvelle' : extra.voir && !routeAvocat ? 'detail' : 'liste');
  const [voir, setVoir] = useState<string | null>(extra.voir && !routeNouvelle && !routeDeces && !routeRappel && !routeAvocat ? extra.voir : null);
  const [depart, setDepart] = useState<{ service?: string; motif?: string; offre?: R; deces?: boolean; etape?: number }>(
    routeDeces ? { ...DEPART_DEUIL } : { service: extra.service, motif: extra.motif, etape: routeNouvelle ? (route.includes('/') ? Number(route.split('/')[1]) : 1) : undefined });
  const ouvrir = (v: 'nouvelle' | 'detail' | 'rappel', h: string) => { if (location.hash !== `#demandes/${h}`) history.pushState({ dk: 'demandes' }, '', `#demandes/${h}`); setVue(v); };
  const versListe = () => { if (history.state?.dk === 'demandes' && !history.state?.fin) history.back(); else { if (location.hash.startsWith('#demandes/')) history.replaceState(null, '', '#demandes'); setAv(''); setVue('liste'); charger(); } };
  const ouvrirAv = (h: string, remplacer = false) => { const u = `#demandes/${h}`; if (location.hash !== u) (remplacer ? history.replaceState : history.pushState).call(history, { dk: 'demandes', fin: remplacer || undefined }, '', u); setAv(h); window.scrollTo({ top: 0 }); };
  // Sans carte : le service demandé (tuile de l'accueil, lien du site public) s'ouvre en feuille explicative
  const [decouvrir, setDecouvrir] = useState<R | null>(() => (!valide && extra.service && extra.service !== 'adhesion' ? (SERVICES as R[]).find((x) => x.id === extra.service) ?? null : null));
  const [rappelCarte, setRappelCarte] = useState(false);
  const boutonCarte = useEtatCarte()?.bouton ?? 'Ma carte · 30 €';
  // Moteur des demandes : son catalogue en base (null : on cherche ; false : pas encore en base, l'ancien chemin reste)
  const [cat, setCat] = useState<CatalogueDepot | null | false>(null);
  // L'écran du moteur seulement si le moteur est complet en base (jamais à moitié avec M0 seul)
  useEffect(() => { let fini = false; moteurDisponible(sb).then((c) => { if (!fini) setCat(c); }); return () => { fini = true; }; }, [sb]);
  const charger = useCallback(() => {
    sb.from('services').select('*').order('ordre').then(({ data }) => { if (data?.length) setServices(data); });
    if (cat === null) return;
    lireMesDemandes(sb, p.id, `id,numero,service_id,pole_id,objet,motif,reponses,description,statut,urgente,sante,referent_id,created_at,updated_at,recherche,secteurs,pour_personne_id,auteur_id${cat ? ',moteur' : ''}`)
      .then(setListe);
    // L'avocate : fiche (réglage) et mes demandes ; repli silencieux si la base n'est pas à jour
    lireAvocate(sb).then((a) => {
      setAvocate(a);
      if (a.moi) sb.rpc('demandes_avocate').then(({ data }) => setARepondreAvocate(((data as DemandeAvocat[]) ?? []).filter((x) => x.statut === 'demandee').length));
    });
    sb.rpc('mes_demandes_avocate').then(({ data, error }) => setMesAvocat(error ? [] : ((data as DemandeAvocat[]) ?? [])));
  }, [sb, p.id, cat]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [vue]);

  // ---- L'avocate de l'organisation (lot L2b) : accessible aussi sans carte active (prestation facturée par l'avocate)
  if (av) {
    const a = avocate ?? { affiche: false };
    if (avocate === null || mesAvocat === null) return <p className="muted" aria-live="polite">…</p>;
    if (av === 'avocate') return a.moi ? <EspaceAvocate retour={versListe} /> : <p className="muted">Cet espace est réservé à l’avocate de l’organisation.</p>;
    if (av === 'juridique') return <PageJuridique a={a} mesDemandes={mesAvocat} retour={versListe} ouvrir={(id) => ouvrirAv(`avocat/${id}`)}
      demander={(t) => ouvrirAv(t === 'contrat' ? 'avocat-contrat' : 'avocat-rdv')}
      faireDemande={() => { setAv(''); setDepart({ service: 'demarches' }); ouvrir('nouvelle', 'nouvelle'); }} />;
    if (av === 'avocat-rdv' || av === 'avocat-contrat' || av.startsWith('avocat-confirmer/')) {
      const prop = av.startsWith('avocat-confirmer/') ? mesAvocat.find((x) => x.id === av.split('/')[1]) ?? null : null;
      return <DemandeAvocate p={p} a={a} type={av === 'avocat-contrat' ? 'contrat' : 'rdv'} proposition={prop} fermer={versListe}
        fini={(id) => { charger(); ouvrirAv(`avocat/${id}`, true); }} />;
    }
    const d = mesAvocat.find((x) => x.id === av.split('/')[1]);
    if (!d) return <div className="es-pile"><p>Cette demande n’est plus disponible.</p><button className="btn o" onClick={versListe}>Mes demandes</button></div>;
    return <SuiviAvocate d={d} a={a} retour={versListe} actualiser={charger} confirmer={() => ouvrirAv(`avocat-confirmer/${d.id}`)} />;
  }
  const entreeAvocate = (
    <>
      {avocate?.moi && <button type="button" className="av-entree" onClick={() => ouvrirAv('avocate')}>
        <PhotoAvocate a={avocate} /><span><b>Mon espace avocate</b><small>Les demandes de rendez-vous et de contrats</small></span>
        {aRepondreAvocate > 0 ? <span className="av-compte" aria-label={`${aRepondreAvocate} à répondre`}>{aRepondreAvocate}</span> : <i aria-hidden="true">›</i>}</button>}
      {avocate && !avocate.moi && <button type="button" className="av-entree" onClick={() => ouvrirAv('juridique')}>
        <PhotoAvocate a={avocate} /><span><b>Juridique et avocate</b><small>{avocate.affiche && avocate.prenom ? `Être défendu, divorcer, un contrat : rendez-vous avec ${avocate.prenom}, l’avocate de la famille` : 'Ce qui est inclus, et le rendez-vous avec l’avocate de l’organisation'}</small></span><i aria-hidden="true">›</i></button>}
      {!!mesAvocat?.length && <div style={{ display: 'grid', gap: 10 }}><p className="es-lab" style={{ margin: 0 }}>Avec l’avocate</p>
        {mesAvocat.filter((x) => avOuverte(x.statut) || Date.now() - +new Date(x.maj_le) < 30 * 86400e3).map((x) => <LigneAvocat key={x.id} d={x} ouvrir={() => ouvrirAv(`avocat/${x.id}`)} />)}</div>}
    </>
  );

  // Sans carte valable (P59-5) : « Adhésion & carte » reste ouvert (écrire, être rappelé) ; c'est là qu'on règle sa carte
  const ouvertSansCarte = (s: R) => !!s.ouvert_sans_carte || s.id === 'adhesion';
  if (!valide && rappelCarte) return <RappelCarte p={p} fermer={() => setRappelCarte(false)} voir={(id) => { setRappelCarte(false); charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); }} />;
  if (!valide && vue === 'nouvelle' && depart.service === 'adhesion') return <NouvelleDemande key="adhesion-sans-carte" p={p} services={services.filter((x) => x.id === 'adhesion')} depart="adhesion" motifDepart={depart.motif}
    offre={undefined} pour={undefined} deces={false} etapeDepart={depart.etape} annuler={versListe} avocate={avocate} versJuridique={() => { effacerBrouillon(); setVue('liste'); ouvrirAv('juridique', true); }}
    fini={(id) => { charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); }} />;
  const dSansCarte = !valide && vue === 'detail' ? liste?.find((x) => x.id === voir && ouvertSansCarte({ id: x.service_id })) : undefined;
  if (dSansCarte) return <DetailDemande p={p} d={dSansCarte} services={services} actualiser={charger} aller={aller} retour={versListe} />;
  // Moteur, sans carte : les aides urgentes ouvertes à tous (§ 1.2) ; le décès ouvre le formulaire du deuil existant
  const voirMoteur = (id: string) => { charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); };
  const versDeuil = () => { setDepart({ ...DEPART_DEUIL }); ouvrir('nouvelle', 'deces'); };
  const dMoteurSansCarte = !valide && vue === 'detail' ? liste?.find((x) => x.id === voir && x.moteur === 2) : undefined;
  if (dMoteurSansCarte) return <SuiviMoteur p={p} demande={dMoteurSansCarte.id} retour={versListe} />;
  if (!valide && cat && vue === 'nouvelle' && depart.deces) return <NouvelleDemande key="deces-sans-carte" p={p} services={services} depart={DEPART_DEUIL.service} motifDepart={DEPART_DEUIL.motif} offre={undefined} pour={undefined}
    deces etapeDepart={undefined} annuler={versListe} avocate={avocate} versJuridique={() => { effacerBrouillon(); setVue('liste'); ouvrirAv('juridique', true); }}
    fini={(id) => { charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); }} />;
  if (!valide && cat && vue === 'nouvelle' && depart.service !== 'adhesion') return <DepotParPole key="moteur-sans-carte" p={p} catalogue={cat} ouvrirDeuil={versDeuil} voirDemande={voirMoteur} annuler={versListe} />;
  if (!valide) return (
    <div className="es-pile">
      <div className="es-titre"><h2>Demandes d’accompagnement</h2></div>
      {entreeAvocate}
      <BandeauCarte aller={aller} />
      <div className="es-actions" style={{ marginTop: 0 }}>
        <button type="button" className="btn o" onClick={() => setRappelCarte(true)}><Picto n="tel" style={{ width: 22, height: 22, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />Être rappelé pour ma carte</button>
      </div>
      <Urgence compact />
      {cat && <>
        <button type="button" className="btn xl" style={{ justifySelf: 'start' }} onClick={() => { setDepart({}); ouvrir('nouvelle', 'nouvelle'); }}>Une urgence : faire une demande</button>
        <BoutonDeces ouvrir={versDeuil} />
        {!!liste?.some((x) => x.moteur === 2) && <div style={{ display: 'grid', gap: 8 }}><p className="es-lab" style={{ margin: 0 }}>Mes demandes</p>
          {liste.filter((x) => x.moteur === 2).map((x) => (
            <button key={x.id} type="button" className="es-dem" onClick={() => { setVoir(x.id); ouvrir('detail', x.id); }}>
              <div className="es-dem-tete"><div><b>{x.objet}</b><span>{x.numero ? `${x.numero} · ` : ''}envoyée le {fmtDate(x.created_at, { day: 'numeric', month: 'long' })}</span></div></div>
              <FriseMoteur etat={ETAT_MOTEUR(x.statut)} /></button>))}</div>}
      </>}
      {!!liste?.length && liste.some((x) => ouvertSansCarte({ id: x.service_id }) && OUVERTE(x.statut)) && (
        <div style={{ display: 'grid', gap: 8 }}><p className="es-lab" style={{ margin: 0 }}>Mes demandes pour ma carte</p>
          {liste.filter((x) => ouvertSansCarte({ id: x.service_id }) && OUVERTE(x.statut)).map((x) => (
            <button key={x.id} type="button" className="tuile es-service" onClick={() => { setVoir(x.id); ouvrir('detail', x.id); }}>
              <Picto n={pictoService(x.service_id)} /><b>{x.objet}</b><span>{x.numero ? `${x.numero}, ` : ''}envoyée le {fmtDate(x.created_at, { day: 'numeric', month: 'long' })}</span></button>))}
        </div>)}
      <p className="es-lab" style={{ margin: 0 }}>Touchez un service pour savoir ce qu’il fait pour vous</p>
      <div className="es-services" aria-label="Les neuf services">{tuiles(services).map((s) => (
        <button key={s.id} type="button" className={`tuile es-service${ouvertSansCarte(s) ? '' : ' verrou'}`} aria-haspopup="dialog" onClick={() => setDecouvrir(s)}>
          <Picto n={pictoService(s.id)} /><b>{s.nom}</b><span>{s.description}</span>
          {ouvertSansCarte(s) ? <span className="pastille ok es-requise">Ouvert à tous</span> : <span className="pastille att es-requise">Carte obligatoire</span>}</button>))}</div>
      <div className="panneau" style={{ display: 'grid', gap: 14 }}>
        <span className="es-lab" style={{ margin: 0 }}><Picto n="cadenas" style={{ width: 22, height: 22, stroke: 'var(--bronze)', fill: 'none', strokeWidth: 1.9 }} />Avec la carte</span>
        <p style={{ margin: 0 }}>Avec la carte, vous pouvez demander un accompagnement dans nos neuf services, écrire dans les salons de la maison, profiter des prix membres et retrouver la famille dans le répertoire. 30 € par an.</p>
        <CommentPayer />
        <div className="es-actions"><button className="btn" onClick={() => aller('paiements')}>{boutonCarte}</button><button className="btn o" onClick={() => aller('accompagne')}>Comment on vous accompagne</button></div>
      </div>
      {decouvrir && <FeuilleService s={decouvrir} aller={aller} fermer={() => setDecouvrir(null)}
        rappelCarte={ouvertSansCarte(decouvrir) ? () => setRappelCarte(true) : undefined}
        ecrire={ouvertSansCarte(decouvrir) ? () => { setDepart({ service: 'adhesion' }); ouvrir('nouvelle', 'nouvelle'); } : undefined} />}
    </div>
  );

  // Moteur : « Faire une demande » et « Être rappelé » passent par le dépôt par pôle ; le décès, l'adhésion et une offre gardent leur chemin
  const versDeuilV = () => { setDepart({ ...DEPART_DEUIL }); ouvrir('nouvelle', 'deces'); };
  const voirMoteurV = (id: string) => { charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); };
  if (cat && vue === 'rappel') return <DepotParPole key="moteur-rappel" p={p} catalogue={cat} mode="rappel" ouvrirDeuil={versDeuilV} voirDemande={voirMoteurV} annuler={versListe} />;
  if (cat && vue === 'nouvelle' && !depart.deces && !depart.offre && depart.service !== 'adhesion') return <DepotParPole key="moteur" p={p} catalogue={cat} ouvrirDeuil={versDeuilV} voirDemande={voirMoteurV} annuler={versListe} />;
  if (vue === 'rappel') return <RappelPourUneDemande ouvertes={(liste ?? []).filter((x) => OUVERTE(x.statut))}
    ouvrir={(id) => { charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); }}>
    <EtreRappele p={p} services={services} fermer={versListe} fini={(id) => { charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); }} />
  </RappelPourUneDemande>;
  if (vue === 'nouvelle') return <NouvelleDemande key={`${depart.service}-${depart.motif}-${depart.deces ? 'd' : ''}`} p={p} services={services} depart={depart.service} motifDepart={depart.motif} offre={depart.offre} pour={extra.pour}
    deces={!!depart.deces} etapeDepart={depart.etape} annuler={versListe} avocate={avocate} versJuridique={() => { effacerBrouillon(); setVue('liste'); ouvrirAv('juridique', true); }}
    fini={(id) => { charger(); setVoir(id); history.replaceState({ dk: 'demandes', fin: true }, '', `#demandes/${id}`); setVue('detail'); }} />;

  const d = liste?.find((x) => x.id === voir);
  if (vue === 'detail' && d && d.moteur === 2) return <SuiviMoteur p={p} demande={d.id} retour={versListe} />;
  if (vue === 'detail' && d) return <DetailDemande p={p} d={d} services={services} actualiser={charger} aller={aller} retour={versListe} />;

  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Mes demandes</h2><p>Une question, un courrier, un projet, une épreuve : dites-le-nous, une personne de la maison vous recontacte.</p></div>
      <button className="btn xl" style={{ justifySelf: 'start' }} onClick={() => { setDepart({}); ouvrir('nouvelle', 'nouvelle'); }}><Picto n="plus" style={{ width: 24, height: 24, stroke: 'currentColor', fill: 'none', strokeWidth: 2.2 }} />Faire une demande</button>
      <div className="es-actions" style={{ marginTop: 0 }}>
        <button type="button" className="btn o" onClick={() => ouvrir('rappel', 'rappel')}><Picto n="tel" style={{ width: 22, height: 22, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />Être rappelé par la maison</button>
      </div>
      <BoutonDeces ouvrir={() => { setDepart({ ...DEPART_DEUIL }); ouvrir('nouvelle', 'deces'); }} />
      <Urgence compact />
      {entreeAvocate}
      {liste === null ? <p className="muted">…</p> : liste.length ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {liste.map((x) => {
            const s = services.find((y) => y.id === x.service_id);
            return (
              <button key={x.id} className="es-dem" onClick={() => { setVoir(x.id); ouvrir('detail', x.id); }}>
                <div className="es-dem-tete"><Picto n={pictoService(x.service_id)} /><div><b>{x.objet}</b><span>{x.numero ? `${x.numero} · ` : ''}{s?.nom ?? 'Demande'}{x.pour_prenom ? ` · pour ${x.pour_prenom}` : ''} · envoyée le {fmtDate(x.created_at, { day: 'numeric', month: 'long' })}{x.urgente ? ' · urgente' : ''}</span></div></div>
                {x.moteur === 2 ? <FriseMoteur etat={ETAT_MOTEUR(x.statut)} /> : <Frise statut={x.statut} />}
              </button>);
          })}
        </div>
      ) : (
        <div className="es-vide"><p>Vous n’avez pas encore fait de demande. Un courrier à comprendre, une question de retraite, un enfant qui cherche un stage ? Nous sommes là.</p>
          <button className="btn" onClick={() => { setDepart({}); ouvrir('nouvelle', 'nouvelle'); }}>Faire une demande</button></div>
      )}
      <button className="lien" style={{ justifySelf: 'start' }} onClick={() => aller('accompagne')}>Comment on vous accompagne →</button>
      <CoinEmploi p={p} demander={(service, motif, offre) => { setDepart({ service, motif, offre }); ouvrir('nouvelle', 'nouvelle'); }} />
    </div>
  );
}

/** Moteur : l'état de la demande est dérivé de ses aides (§ 2.3) ; trois mots, comme sur chaque aide. */
const ETAT_MOTEUR = (statut?: string): EtatAide => (statut === 'resolue' || statut === 'close' ? 'terminee' : statut === 'nouvelle' ? 'recue' : 'en_cours');
/** Frise des statuts (mêmes mots que le back-office). Seule une demande résolue porte la coche finale ;
 *  une demande clôturée ou annulée l'affiche telle quelle, sans ✓. */
function Frise({ statut, annulee, verticale }: { statut: string; annulee?: boolean; verticale?: boolean }) {
  const close = statut === 'close';
  const i = close || statut === 'resolue' ? 3 : Math.max(0, FRISE.indexOf(statut));
  const libFin = close ? (annulee ? 'Annulée' : STATUTS_DEMANDE.close) : STATUTS_DEMANDE.resolue;
  const etat = (j: number) => close ? (j === 0 ? 'fait' : j === 3 ? 'clos' : 'a-venir') : j < i ? 'fait' : j === i ? (statut === 'resolue' ? 'fait' : 'ici') : 'a-venir';
  if (verticale) return (
    // V9 : frise verticale reliée par le fil bronze (plein = fait, pointillé = à venir)
    <ol className="dem-etapes" aria-label={`Étape : ${close ? libFin : STATUTS_DEMANDE[statut] ?? statut}`}>
      {FRISE.map((s, j) => (
        <li key={s} className={etat(j)} aria-current={j === i ? 'step' : undefined}>
          <span className="pt" aria-hidden="true">{etat(j) === 'fait' ? <Picto n="coche" /> : etat(j) === 'clos' ? '–' : j + 1}</span>
          <b>{j === 3 ? libFin : STATUTS_DEMANDE[s]}</b>
        </li>))}
    </ol>
  );
  return (
    <ol className="es-frise" aria-label={`Étape : ${close ? libFin : STATUTS_DEMANDE[statut] ?? statut}`}>
      {FRISE.map((s, j) => (
        // Clôturée ou annulée : on ne coche pas des étapes qui n'ont peut-être pas eu lieu (seule « Nouvelle » est sûre)
        <li key={s} className={close ? (j === 0 ? 'fait' : j === 3 ? 'clos' : '') : j < i ? 'fait' : j === i ? (statut === 'resolue' ? 'fait' : 'ici') : ''} aria-current={j === i ? 'step' : undefined}>
          <i>{close ? (j === 0 ? <Picto n="coche" /> : j === 3 ? '–' : '') : j < i || (j === 3 && statut === 'resolue') ? <Picto n="coche" /> : ''}</i>{j === 3 ? libFin : STATUTS_DEMANDE[s]}</li>))}
    </ol>
  );
}
const ACCORDS_PERSONNE = (pr: string) => [`${pr} est d’accord`, `${pr} ne peut pas répondre en ce moment`, 'Pas encore demandé'];
const ETAPES_DEUIL: [string, string][] = [
  ['Une personne de la maison vous rappelle.', 'La permanence décès est prévenue tout de suite, même le soir. Gardez votre téléphone près de vous.'],
  ['Nous faisons les premières démarches avec vous.', 'Déclaration, obsèques ou rapatriement au Sénégal, papiers : vous recevez les fiches utiles, pas à pas.'],
  ['Rien n’est annoncé sans votre accord.', 'Seul le pôle Solidarité lit votre demande. La famille Diémé Kunda n’est prévenue que si vous le voulez.'],
];

function NouvelleDemande({ p, services, depart, motifDepart, offre, pour, deces, etapeDepart, annuler, fini, avocate, versJuridique }: { p: R; services: R[]; depart?: string; motifDepart?: string; offre?: R; pour?: string; deces?: boolean; etapeDepart?: number; annuler: () => void; fini: (id: string) => void; avocate?: Avocate | null; versJuridique?: () => void }) {
  const sb = createClient();
  // Brouillon gardé dans le téléphone (un mauvais toucher, le bouton Retour, un appel : rien n'est perdu)
  const [brouillon] = useState<R | null>(() => {
    const b = lireBrouillon();
    if (!b || offre || deces) return null;
    if (depart && b.f?.service_id !== depart) return null;
    return b;
  });
  const [etape, setEtape] = useState<number>(brouillon ? Math.min(4, Math.max(1, Number(etapeDepart ?? brouillon.etape ?? 2))) : deces ? 2 : depart ? 2 : 1);
  const [sens, setSens] = useState<'d' | 'g'>('d');
  const [f, setF] = useState(() => brouillon?.f ?? { service_id: depart ?? '', objet: offre ? `Offre de la famille : ${offre.titre}`.slice(0, 200) : motifDepart ?? '', motif: motifDepart ?? '', precisions: '', urgente: (deces ? true : null) as boolean | null,
    mode: p.telephone ? 'appel' : 'email', tel: p.telephone ?? '', email: p.email ?? '', creneaux: [] as string[] });
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [envoyee, setEnvoyee] = useState<{ id: string; numero?: string | null } | null>(null);
  const [proches, setProches] = useState<R[]>([]);
  const [pourQui, setPourQui] = useState<string>(brouillon?.pourQui ?? pour ?? '');
  const [pourAutre, setPourAutre] = useState<string>(brouillon?.pourAutre ?? '');
  const [accord, setAccord] = useState<boolean>(!!brouillon?.accord);
  const [accordPersonne, setAccordPersonne] = useState<string>(brouillon?.accordPersonne ?? '');
  const [annonce, setAnnonce] = useState<string>(brouillon?.annonce ?? '');
  const [pieceDepot, setPieceDepot] = useState<File | null>(null);
  const contactConnu = !!(p.telephone || p.email);
  const [contactOuvert, setContactOuvert] = useState(!contactConnu);
  useEffect(() => { sb.rpc('mes_proches_suivis').then(({ data }) => setProches(((data as R[]) ?? []).filter((x) => x.referent && !x.decede))); }, [sb]);
  const [enfants, setEnfants] = useState<R[]>([]);
  useEffect(() => { sb.rpc('mes_enfants').then(({ data }) => setEnfants(((data as R[]) ?? []).map((x) => ({ ...x, personne_id: x.id, enfant: true })))); }, [sb]);
  const [recherche, setRecherche] = useState<Recherche>(() => rechercheVide());
  const [avert, setAvert] = useState('');
  const modeDeuil = deces || estDeuil(f.service_id, f.motif);
  const pourEnfants = ['emploi', 'jeunesse', 'demarches', 'sante', 'culture'].includes(f.service_id);
  const pourListe = [...(pourEnfants ? enfants : []), ...proches.filter((x) => !enfants.some((e) => e.personne_id === x.personne_id) || !pourEnfants)];
  const procheChoisi = pourListe.find((x) => x.personne_id === pourQui);
  const pourUnAutre = pourEnfants && pourQui === 'autre';
  const blocEmploi = estRechercheEmploi(f.service_id, f.motif);
  const enfantChoisi = enfants.find((x) => x.personne_id === pourQui);
  // G9 : motif scolaire → la demande est pour un enfant ; un seul enfant : choisi d'office
  const pourUnEnfant = MOTIFS_ENFANT.test(f.motif) && enfants.length > 0;
  useEffect(() => {
    if (pourUnEnfant && enfants.length === 1 && !pourQui) setPourQui(enfants[0].personne_id);
  }, [pourUnEnfant, enfants, pourQui]);
  useEffect(() => {
    if (!blocEmploi) return;
    const a = enfantChoisi?.age as number | undefined;
    const t = offre?.type ?? (/stage/i.test(f.motif) ? (a != null && a < 16 ? 'stage_observation' : 'stage')
      : /emploi/i.test(f.motif) ? (a != null && a < 18 ? 'job' : enfantChoisi ? typeSelonAge(a) : 'emploi') : null);
    if (t) setRecherche((rr) => (rr.type === t ? rr : { ...rr, type: t }));
  }, [blocEmploi, f.motif, enfantChoisi, offre]);
  const nomProche = (x: R) => (x.prenom ? x.prenom.charAt(0).toUpperCase() + x.prenom.slice(1) : 'mon proche');
  const objetRef = useRef<HTMLInputElement>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [valeurs, setValeurs] = useState<Valeurs>(brouillon?.valeurs ?? {});
  useEffect(() => {
    let fini = false;
    sb.from('guides').select(COLONNES_GUIDE).eq('actif', true).order('ordre').then(({ data, error }) => { if (!fini && !error && Array.isArray(data)) setGuides(data.map(lireGuide)); });
    return () => { fini = true; };
  }, [sb]);
  // Brouillon : écrit à chaque changement, effacé à l'envoi ou à « Recommencer »
  useEffect(() => {
    if (envoyee || offre) return;
    try { sessionStorage.setItem(BROUILLON, JSON.stringify({ t: Date.now(), etape, f, pourQui, pourAutre, valeurs, accord, accordPersonne, annonce, deces: !!deces })); } catch { /* stockage plein ou privé */ }
  }, [etape, f, pourQui, pourAutre, valeurs, accord, accordPersonne, annonce, envoyee, offre, deces]);
  // Pendant le formulaire, la barre du bas disparaît (le bouton principal n'est jamais recouvert)
  useEffect(() => { document.body.classList.add('dk-formulaire'); return () => document.body.classList.remove('dk-formulaire'); }, []);
  const guideBrut = guidePour(guides, f.service_id, f.motif);
  const urgenceDemandee = !modeDeuil && demandeUrgence(guideBrut, f.service_id, f.motif);
  const guide = guideBrut ? { ...guideBrut, questions: guideBrut.questions.filter((q) => !questionEnDouble(guideBrut, q) && !(blocEmploi && questionDuBlocRecherche(q))) } : undefined;
  const connus = valeursConnues(guide, { p, proche: procheChoisi, autre: pourUnAutre, enfants });
  const s = services.find((x) => x.id === f.service_id);
  const confidentiel = !!s?.confidentiel || f.service_id === 'sante';
  // Accord santé : texte de la base ; un guide sans accord (deuil) n'en demande pas
  const accordDuGuide = guide ? ('accord' in guide ? guide.accord : ACCORD_SANTE) : null;
  const texteAccord = confidentiel && !modeDeuil && guide && guide.questions.length && accordDuGuide ? accordDuGuide : null;
  const questionsOuvertes = !texteAccord || accord;
  // G11 : santé pour un proche : l'accord de la personne concernée
  const prenomConcerne = procheChoisi ? nomProche(procheChoisi) : pourAutre.trim().split(/\s+/).slice(-1)[0] || 'La personne';
  const demandeAccordPersonne = confidentiel && !modeDeuil && (!!procheChoisi && !procheChoisi.enfant || pourUnAutre);
  const reponses: R = questionsOuvertes ? { ...reponsesConnues(guide, valeurs, connus), ...reponsesLisibles(guide ? { ...guide, questions: guide.questions.filter((q) => questionVisible(q, valeurs)) } : undefined, valeurs) } : {};
  if (pourUnAutre && pourAutre.trim()) reponses.pour_qui = `Un autre proche : ${pourAutre.trim()}`.slice(0, 200);
  if (demandeAccordPersonne && accordPersonne) reponses.accord_personne = accordPersonne;
  if (modeDeuil && annonce) reponses.annonce = annonce;
  const paires = pairesReponses(reponses, guide);
  const pieces = piecesDuMotif(guideBrut, f.service_id, f.motif);
  const natureDepot = !blocEmploi && pieces.mode === 'au_depot' ? (pieces.types[0] ?? 'autre') : null;
  // Étape 4 sur 3 quand les coordonnées sont connues (aînés C1)
  const total = modeDeuil ? 1 : contactConnu && !contactOuvert ? 3 : 4;
  const rang = modeDeuil ? 1 : etape === 4 && total === 3 ? 3 : etape;
  const montrerErreur = (m: string) => {
    setErr(m);
    try { navigator.vibrate?.(30); } catch { /* rien */ }
    requestAnimationFrame(() => document.querySelector('.es-pied .erreur')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    return false;
  };
  const pas = (n: number) => {
    setErr(''); setSens(n > etape ? 'd' : 'g'); setEtape(n); window.scrollTo({ top: 0 });
    // Retour du téléphone : chaque étape a son entrée d'historique
    if (n > etape) history.pushState({ dk: 'demandes' }, '', `#demandes/nouvelle/${n}`);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.es-assistant .es-vue h2')?.focus());
  };
  const revenir = () => { if (history.state?.dk === 'demandes' && /^#demandes\/nouvelle\/\d/.test(location.hash)) history.back(); else pas(precedente); };
  const precedente = etape === 4 && contactConnu && !contactOuvert ? 2 : etape - 1;
  const recommencer = () => { effacerBrouillon(); setF({ service_id: depart ?? '', objet: '', motif: motifDepart ?? '', precisions: '', urgente: null, mode: p.telephone ? 'appel' : 'email', tel: p.telephone ?? '', email: p.email ?? '', creneaux: [] });
    setValeurs({}); setPourQui(pour ?? ''); setPourAutre(''); setAccord(false); setAccordPersonne(''); setAnnonce(''); setEtape(depart ? 2 : 1); setErr(''); };

  const suite2 = () => {
    if (!f.motif && !f.objet.trim()) { objetRef.current?.focus(); return montrerErreur('Dites-nous en quelques mots de quoi il s’agit (touchez un motif ou écrivez).'); }
    if (pourUnAutre && !pourAutre.trim()) return montrerErreur('Dites-nous pour qui est la demande (prénom et lien, par exemple « ma tante Awa »).');
    if (pourUnEnfant && enfants.length > 1 && !pourQui) return montrerErreur('Pour quel enfant ? Touchez son prénom.');
    if (demandeAccordPersonne && !accordPersonne) return montrerErreur(`${prenomConcerne} est-il d’accord ? Touchez une réponse.`);
    if (texteAccord && !accord && Object.values(valeurs).some((v) => (Array.isArray(v) ? v.length : String(v ?? '').trim()))) return montrerErreur('Cochez la case d’accord pour envoyer vos réponses, ou effacez-les.');
    pas(contactConnu && !contactOuvert ? 4 : 3);
  };
  const suite3 = () => {
    if ((f.mode === 'appel' || f.mode === 'message') && !f.tel.trim()) return montrerErreur('Indiquez un numéro de téléphone pour qu’on vous rappelle.');
    if (f.mode === 'appel' || f.mode === 'message') { const et = telErreur(f.tel, { pays: paysProbable(p) }); if (et) return montrerErreur(et); }
    if (f.mode === 'email' && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return montrerErreur('Indiquez une adresse e-mail valide.');
    pas(4);
  };
  const joindre = `${MODES.find((m) => m[0] === f.mode)?.[1]}${f.mode === 'email' ? ` : ${f.email.trim()}` : ` : ${telLisible(f.tel, paysProbable(p))}`}${f.creneaux.length ? `, de préférence ${f.creneaux.join(', ').toLowerCase()}` : ''}`;

  const envoyer = async () => {
    if (modeDeuil && !f.tel.trim()) return montrerErreur('Indiquez le numéro où la maison peut vous rappeler.');
    if (modeDeuil) { const et = telErreur(f.tel, { pays: paysProbable(p) }); if (et) return montrerErreur(et); }
    setErr(''); setEnvoi(true);
    const joindreDeuil = `Par téléphone : ${telLisible(f.tel, paysProbable(p))}`;
    const description = [modeDeuil ? '' : f.precisions.trim(), `— Pour me recontacter : ${modeDeuil ? joindreDeuil : joindre}.`].filter(Boolean).join('\n\n');
    const ligne: R = { service_id: f.service_id, objet: modeDeuil ? 'Un décès dans la famille' : (f.objet.trim() || f.motif).slice(0, 200), description,
      urgente: modeDeuil ? true : urgenceDemandee && !!f.urgente };
    if (f.motif) ligne.motif = f.motif.slice(0, 80);
    if (procheChoisi && !modeDeuil) ligne.pour_personne_id = procheChoisi.personne_id;
    if (Object.keys(reponses).length) ligne.reponses = reponses;
    if (texteAccord && accord && guide?.accord !== undefined) ligne.accord_sante_le = new Date().toISOString();
    if (blocEmploi) { ligne.recherche = rechercheEnBase(recherche); ligne.secteurs = recherche.secteurs; }
    if (offre?.id) ligne.offre_id = offre.id;
    // numero : seulement si la base le donne (sinon on relit sans)
    let r = await sb.from('demandes').insert(ligne).select('id,numero').single();
    if (r.error && /numero/.test(r.error.message ?? '')) r = await sb.from('demandes').insert(ligne).select('id').single() as typeof r;
    const { data, error } = r;
    if (!error && data?.id && (blocEmploi || (natureDepot && pieceDepot))) {
      const ennuis = (await Promise.all(blocEmploi
        ? [recherche.cv && deposerPiece(data.id, 'cv', recherche.cv), recherche.lettre && deposerPiece(data.id, 'lettre', recherche.lettre)]
        : [pieceDepot && natureDepot && deposerPiece(data.id, natureDepot, pieceDepot)])).filter(Boolean);
      if (ennuis.length) setAvert(`${ennuis.join(' ')} Vous pourrez l’ajouter depuis le suivi de la demande.`);
    }
    setEnvoi(false);
    if (error && (error as R).hint === 'dk_demande_refusee' && error.message) return montrerErreur(error.message);
    if (error) return montrerErreur(/row-level security|permission denied/i.test(error.message ?? '') || error.code === '42501'
      ? 'La demande n’est pas partie : votre carte doit être active et la charte signée. Si c’est le cas, appelez-nous, nous la saisissons avec vous.'
      : 'La demande n’est pas partie. Vérifiez votre connexion et réessayez. Si cela continue, appelez-nous.');
    effacerBrouillon();
    setEnvoyee({ id: data?.id ?? '', numero: (data as R | null)?.numero ?? null });
    window.scrollTo({ top: 0 });
  };

  if (envoyee !== null) return (
    <div className="es-pile">
      <div className="es-envoye">
        <svg viewBox="0 0 120 120" aria-hidden="true"><g className="env"><rect x="22" y="34" width="76" height="52" rx="6" /><path d="M22 40l38 26 38-26" /></g><path d="M38 100h44" /></svg>
        {modeDeuil ? <>
          <h2 style={{ fontSize: 'clamp(32px,5vw,44px)' }}>Toutes nos condoléances</h2>
          <p style={{ margin: 0, maxWidth: '52ch' }}>La famille Diémé Kunda est avec vous. Une personne de la maison vous rappelle au {telLisible(f.tel, paysProbable(p))}, même ce soir. Si personne ne vous a rappelé dans l’heure, appelez le <a href={URGENCE_TEL}>{URGENCE}</a>.</p>
        </> : <>
          <h2 style={{ fontSize: 'clamp(32px,5vw,44px)' }}>Votre demande est bien partie</h2>
          <p style={{ margin: 0, maxWidth: '52ch' }}>Elle est arrivée au pôle {nomPole(s?.pole_id)}. Une personne de la maison vous recontacte {f.mode === 'email' ? 'par e-mail' : f.mode === 'message' ? 'par message' : 'par téléphone'}. Vous suivez tout ici, et la cloche en haut de l’écran vous prévient quand elle avance.</p>
        </>}
        {envoyee.numero && <p style={{ margin: 0 }}>Votre numéro de dossier, à donner si vous appelez : <NumeroDossier numero={envoyee.numero} /></p>}
        {avert && <p className="erreur" style={{ margin: 0 }}>{avert}</p>}
        {!modeDeuil && urgenceDemandee && f.urgente && <p style={{ margin: 0 }}><b>C’est urgent ?</b> Pour un décès ou une hospitalisation, appelez aussi le <a href={URGENCE_TEL}>{URGENCE}</a>.</p>}
      </div>
      <Frise statut="nouvelle" />
      <div className="panneau"><p className="es-lab">Ce qui va se passer</p><ol className="es-etapes4 clair">{(modeDeuil ? ETAPES_DEUIL : ETAPES_ACCOMP).map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol></div>
      <div className="es-actions"><button className="btn xl" onClick={() => fini(envoyee.id)}>Suivre ma demande</button></div>
    </div>
  );

  // Un décès dans la famille : un seul écran, urgent d'office, sans « Pour qui ? » ni case santé
  if (modeDeuil) return (
    <div className="es-pile es-assistant">
      <div className="es-assistant-tete">
        <div className="haut"><button className="lien" onClick={annuler}>← Mes demandes</button><span>Un seul écran</span></div>
      </div>
      <div className="es-vue es-pile">
        <div className="es-titre"><span className="es-lab" style={{ margin: 0 }}>Un décès dans la famille</span><h2 tabIndex={-1}>Toutes nos condoléances</h2>
          <p>Répondez seulement à ce que vous pouvez. Une personne de la maison vous rappelle très vite, même le soir.</p></div>
        <div className="es-conf"><Picto n="cadenas" />Seul le pôle Solidarité lit votre demande. Rien n’est annoncé aux membres sans votre accord.</div>
        {guide && <QuestionsGuide guide={{ ...guide, intro: "" }} valeurs={valeurs} changer={setValeurs} connus={connus} titre="Pour préparer l’appel" />}
        <div className="champ"><span>Peut-on prévenir les membres de la famille Diémé Kunda ?</span>
          <div className="puces" role="radiogroup" aria-label="Prévenir les membres">
            {['Oui', 'Pas encore'].map((x) => <button key={x} type="button" role="radio" className="puce-choix" aria-checked={annonce === x} onClick={() => setAnnonce(annonce === x ? '' : x)}>{x}</button>)}
          </div><small>Vous pourrez changer d’avis : rien ne part sans votre « oui ».</small></div>
        <ChampTelephone label="Le numéro où l’on vous rappelle" valeur={f.tel} paysDefaut={paysProbable(p)} onChange={(v) => setF((x: typeof f) => ({ ...x, tel: v }))} />
      </div>
      <div className="es-pied colle">
        <p className="erreur" role="alert">{err}</p>
        <button className="btn o" onClick={annuler}>Annuler</button>
        <button className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Prévenir la maison'}</button>
      </div>
    </div>
  );

  return (
    <div className="es-pile es-assistant">
      <div className="es-assistant-tete">
        <div className="haut"><button className="lien" onClick={() => (etape === 1 || (etape === 2 && depart) ? annuler() : revenir())}>← {etape === 1 || (etape === 2 && depart) ? 'Mes demandes' : 'Revenir'}</button><span>Étape {rang} sur {total}</span></div>
        <div className="es-progres" role="progressbar" aria-label="Avancement de la demande" aria-valuemin={1} aria-valuemax={total} aria-valuenow={rang}><i style={{ width: `${(rang / total) * 100}%` }} /></div>
        {brouillon && <p className="es-reprise" role="status">Vous reprenez la demande commencée à {new Date(brouillon.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.
          <button type="button" className="lien" onClick={recommencer}>Recommencer</button></p>}
      </div>

      <div key={etape} className="es-vue es-pile" data-sens={sens}>
        {etape === 1 && (<>
          {/* Conseil produit (30/12) : UN seul rappel deuil (au lieu de trois blocs), compact, pour que la question remonte au-dessus du pli. */}
          <div className="es-urgence compact es-deuil-un" role="note">
            <div><b>Un décès, une hospitalisation ?</b><p>La maison répond de jour comme de nuit.</p></div>
            <div className="es-deuil-un-actions">
              <button type="button" className="btn sm" onClick={() => { setValeurs({}); setF({ ...f, service_id: 'sante', motif: 'Deuil', objet: '', urgente: true }); setSens('d'); setEtape(2); window.scrollTo({ top: 0 }); }}>Signaler un décès</button>
              <a className="btn o sm" href={URGENCE_TEL}><Picto n="tel" style={{ width: 20, height: 20, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />{URGENCE}</a>
            </div>
          </div>
          <h2 tabIndex={-1}>Pour quoi avez-vous besoin de nous ?</h2>
          <div className="es-services" role="radiogroup" aria-label="Le service">
            {tuiles(services).map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={f.service_id === x.id} className="tuile es-service"
                onClick={() => { if (f.service_id !== x.id) setValeurs({}); setF({ ...f, service_id: x.id, objet: f.service_id === x.id ? f.objet : '', motif: f.service_id === x.id ? f.motif : '' }); pas(2); }}>
                <Picto n={pictoService(x.id)} /><b>{x.nom}</b><span>{x.description}</span>
                {(x.confidentiel || x.id === 'sante') && <span className="conf">Confidentiel</span>}</button>))}
          </div>
          <p className="muted" style={{ margin: 0 }}>Pas sûr ? Choisissez le plus proche, nous transmettrons au bon pôle. Ou touchez « Être rappelé » dans Mes demandes.</p>
        </>)}

        {etape === 2 && (<>
          <div className="es-titre"><span className="es-lab" style={{ margin: 0 }}>{s?.nom}</span><h2 tabIndex={-1}>Expliquez-nous</h2><p>Quelques mots suffisent. Vous pourrez en dire plus à la personne qui vous recontacte.</p></div>
          <p className="es-reprise" style={{ margin: 0 }}><b>Un seul toucher suffit :</b> choisissez ce qui vous concerne, puis « Continuer ». Le reste est facultatif.</p>
          {confidentiel && <div className="es-conf"><Picto n="cadenas" />Cette demande est confidentielle. Seules les personnes du pôle Solidarité qui suivent votre demande la lisent.</div>}
          {s?.pole_id === 'juridique' && (
            <details className="panneau" style={{ display: 'grid', gap: 10 }}>
              <summary><b>Inclus ou prestation de l’avocate ?</b> <span className="muted">Touchez pour savoir</span></summary>
              <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
                <InclusPrestation a={avocate} titre={false} />
                {versJuridique && <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={versJuridique}>Pour être défendu : rendez-vous avec {nomCourt(avocate)}</button>}
              </div>
            </details>)}
          <div className="champ"><span>De quoi s’agit-il ?</span>
            <div className="puces">{motifsDuService(guides, f.service_id, MOTIFS[f.service_id] ?? []).map((m) => (
              <button key={m} type="button" className="puce-choix" aria-pressed={m !== 'Autre chose' && f.motif === m}
                onClick={() => { if (m === 'Autre chose') { setF({ ...f, objet: offre ? f.objet : '', motif: '' }); setTimeout(() => objetRef.current?.focus(), 30); } else setF({ ...f, objet: f.objet === f.motif ? '' : f.objet, motif: m, ...(estDeuil(f.service_id, m) ? { urgente: true } : {}) }); }}>{m}</button>))}</div></div>
          {(pourListe.length > 0 || pourEnfants) && (
            <div className="champ"><span>{pourUnEnfant ? 'Pour quel enfant ?' : 'Pour qui ?'}</span>
              <div className="puces" role="radiogroup" aria-label={pourUnEnfant ? 'Pour quel enfant' : 'Pour qui'}>
                {!pourUnEnfant && <button type="button" role="radio" className="puce-choix" aria-checked={!pourQui} onClick={() => setPourQui('')}>Pour moi</button>}
                {(pourUnEnfant ? enfants : pourListe).map((x) => <button key={x.personne_id} type="button" role="radio" className="puce-choix" aria-checked={pourQui === x.personne_id}
                  onClick={() => setPourQui(x.personne_id)}>Pour {nomProche(x)}{x.enfant && x.age != null ? ` (${x.age} ans)` : ''}</button>)}
                {pourUnEnfant && <button type="button" role="radio" className="puce-choix" aria-checked={!pourQui} onClick={() => setPourQui('')}>Pour moi</button>}
                {pourEnfants && !pourUnEnfant && <button type="button" role="radio" className="puce-choix" aria-checked={pourUnAutre} onClick={() => setPourQui('autre')}>Un autre proche</button>}
              </div>
              {pourUnAutre && <label className="champ" style={{ marginTop: 8 }}><span>Pour qui ? (prénom et lien)</span>
                <input className="input" value={pourAutre} maxLength={120} onChange={(e) => setPourAutre(e.target.value)} placeholder="Exemple : ma tante Awa" /></label>}
              {procheChoisi?.enfant && <small>Vous suivez la demande pour {nomProche(procheChoisi)}, même s’il n’a pas l’application.</small>}
              {procheChoisi && !procheChoisi.enfant && <small>{confidentiel ? 'Demande confidentielle : vous seul la suivez.' : `Les autres référents de ${nomProche(procheChoisi)} la suivent aussi, et les rapports arrivent dans « Suivi de mes proches ».`}</small>}</div>
          )}
          {demandeAccordPersonne && (
            <div className="es-accord-personne" role="radiogroup" aria-label={`Accord de ${prenomConcerne}`}>
              <b>{prenomConcerne} est-il d’accord pour que vous fassiez cette demande ?</b>
              <div className="puces">{ACCORDS_PERSONNE(prenomConcerne).map((x) => (
                <button key={x} type="button" role="radio" className="puce-choix" aria-checked={accordPersonne === x} onClick={() => setAccordPersonne(x)}>{x}</button>))}</div>
              <small>Le pôle Solidarité en tient compte avant d’appeler.</small>
            </div>)}
          {!f.motif && <label className="champ"><span>En une phrase</span>
            <small>Vous n’aimez pas écrire ? Touchez le micro de votre clavier et parlez.</small>
            <input ref={objetRef} className="input" value={f.objet} maxLength={200} enterKeyHint="done" onChange={(e) => { setF({ ...f, objet: e.target.value }); setErr(''); }}
              placeholder={confidentiel ? 'Exemple : j’aimerais une visite pour ma mère' : 'Exemple : je n’ai pas reçu ma retraite de mars'} aria-invalid={!!err && !f.objet.trim()} /></label>}
          {!modeDeuil && <AvisTexte texte={f.objet} sante={confidentiel} />}
          {offre && <div className="es-conf" style={{ borderColor: 'var(--bronze)' }}><Picto n="emploi" />Pour l’offre de la famille : <b>{offre.titre}</b>{offre.structure ? ` (${offre.structure})` : ''}. Le pôle fait le lien avec le membre qui la propose.</div>}
          {blocEmploi && <BlocRecherche r={recherche} changer={setRecherche} prenom={procheChoisi ? nomProche(procheChoisi) : undefined} />}
          {texteAccord && (
            <label className="gd-accord"><input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
              <span>{texteAccord}<small style={{ display: 'block', marginTop: 4 }}>{accord ? 'Merci. Les questions sont ci-dessous, toutes facultatives.' : 'Les quelques questions s’affichent quand vous cochez. Vous pouvez aussi ne rien cocher et tout dire à l’appel.'}</small></span></label>)}
          {guide && questionsOuvertes && <QuestionsGuide guide={guide} valeurs={valeurs} changer={setValeurs} connus={connus} />}
          {natureDepot && (
            <div className="champ"><span>{natureDepot === 'cv' ? 'Votre CV (facultatif)' : 'Une photo du courrier (facultatif)'}</span>
              {pieceDepot ? (
                <span className="em-fichier-choisi"><b>{pieceDepot.name}</b>
                  <button type="button" className="lien" onClick={() => setPieceDepot(null)}>Retirer</button></span>
              ) : (
                <label className="btn o sm" style={{ justifySelf: 'start' }}>{natureDepot === 'cv' ? 'Joindre votre CV' : 'Joindre une photo du courrier'}
                  <input type="file" className="sr" accept={natureDepot === 'cv' ? 'image/*,application/pdf,.doc,.docx' : 'image/*,application/pdf'}
                    onChange={(e) => { const fi = e.target.files?.[0] ?? null; e.target.value = ''; if (fi) setPieceDepot(fi); }} /></label>)}
              <small>{natureDepot === 'cv' ? 'PDF, Word ou photo, 10 Mo au plus. Seuls vous et la personne qui suit la demande le voient.' : 'Masquez les numéros (sécurité sociale, allocataire, compte) avant la photo. Photo ou PDF, 10 Mo au plus.'}</small></div>)}
          <label className="champ"><span>Précisions (facultatif)</span>
            <small>Vous n’aimez pas écrire ? Touchez le micro de votre clavier et parlez.</small>
            <textarea className="input" value={f.precisions} onChange={(e) => { setF({ ...f, precisions: e.target.value }); setErr(''); }}
              placeholder={confidentiel ? 'Ce dont vous avez besoin concrètement (sans détail médical)' : 'Ce qui s’est passé, les dates, ce que vous avez déjà essayé…'} /></label>
          <AvisTexte texte={f.precisions} sante={confidentiel} />
          {urgenceDemandee && <div className="champ"><span>Est-ce urgent ?</span>
            <div className="tuiles petites" role="radiogroup">
              <button type="button" role="radio" className="tuile" aria-checked={f.urgente === true} onClick={() => setF({ ...f, urgente: true })}><b>Oui, c’est urgent</b><span>Ça ne peut pas attendre quelques jours</span></button>
              <button type="button" role="radio" className="tuile" aria-checked={f.urgente === false} onClick={() => setF({ ...f, urgente: false })}><b>Ça peut attendre</b><span>Quelques jours, c’est possible</span></button>
            </div>
            {f.urgente && <small>Pour un décès ou une hospitalisation, appelez tout de suite le <a href={URGENCE_TEL}>{URGENCE}</a>.</small>}</div>}
        </>)}

        {etape === 3 && (<>
          <div className="es-titre"><h2 tabIndex={-1}>Comment vous joindre ?</h2><p>Nous avons repris vos coordonnées : vérifiez-les.</p></div>
          <div className="champ"><span>Je préfère être recontacté…</span>
            <div className="tuiles petites" role="radiogroup">{MODES.map(([k, l]) => (
              <button key={k} type="button" role="radio" className="tuile" aria-checked={f.mode === k} onClick={() => setF({ ...f, mode: k })}><b>{l}</b></button>))}</div></div>
          {f.mode !== 'email'
            ? <ChampTelephone label="Mon numéro de téléphone" valeur={f.tel} paysDefaut={paysProbable(p)} onChange={(v) => setF((x: typeof f) => ({ ...x, tel: v }))} />
            : <label className="champ"><span>Mon adresse e-mail</span><input className="input" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>}
          <div className="champ"><span>Plutôt… (facultatif)</span>
            <div className="puces">{CRENEAUX.map((c) => (
              <button key={c} type="button" className="puce-choix" aria-pressed={f.creneaux.includes(c)}
                onClick={() => setF({ ...f, creneaux: f.creneaux.includes(c) ? f.creneaux.filter((x: string) => x !== c) : [...f.creneaux, c] })}>{c}</button>))}</div></div>
        </>)}

        {etape === 4 && (<>
          <div className="es-titre"><h2 tabIndex={-1}>Vérifiez et envoyez</h2></div>
          <div className="es-recap">
            <div><span>Service</span>{s?.nom}{confidentiel ? ' · confidentiel' : ''}</div>
            {procheChoisi && <div><span>Pour</span>{nomProche(procheChoisi)} {procheChoisi.nom ?? ''}</div>}
            {pourUnAutre && pourAutre.trim() && <div><span>Pour</span>{pourAutre.trim()}</div>}
            {demandeAccordPersonne && accordPersonne && <div><span>Accord de la personne</span>{accordPersonne}</div>}
            <div><span>Objet</span>{f.objet.trim() || f.motif}</div>
            {blocEmploi && <div><span>La recherche</span>{[libType(recherche.type), recherche.metier, recherche.ville].filter(Boolean).join(' · ')}{(recherche.cv || recherche.lettre) ? ` · joints : ${[recherche.cv && 'CV', recherche.lettre && 'lettre'].filter(Boolean).join(' et ')}` : ''}</div>}
            {paires.length > 0 && <div><span>Vos réponses</span><ul className="gd-recap">{paires.map(([q, r]) => <li key={q}><span>{q}</span><b>{r}</b></li>)}</ul></div>}
            {f.precisions.trim() && <div><span>Précisions</span><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{f.precisions.trim()}</p></div>}
            {natureDepot && pieceDepot && <div><span>Pièce jointe</span>{pieceDepot.name}</div>}
            {natureDepot && !pieceDepot && brouillon && <div><span>Pièce jointe</span>À joindre de nouveau, ou plus tard depuis le suivi de la demande.</div>}
            {urgenceDemandee && f.urgente && <div><span>Urgent</span>Oui</div>}
            <div><span>Pour me recontacter</span>{joindre}{' '}<button type="button" className="lien" onClick={() => { setContactOuvert(true); pas(3); }}>Modifier</button></div>
          </div>
          <div className="panneau"><p className="es-lab">Ce qui va se passer</p>
            <ol className="es-etapes4 clair">{ETAPES_ACCOMP.map(([t, d]) => <li key={t}><div><b>{t}</b><span>{d}</span></div></li>)}</ol>
            <p className="muted" style={{ margin: '14px 0 0' }}>Nous informons, orientons, mettons en relation et accompagnons. Une demande d’accompagnement est un service, pas une aide financière.</p></div>
        </>)}
      </div>

      {etape > 1 && (
        <div className="es-pied colle">
          <p className="erreur" role="alert">{err}</p>
          <button className="btn o" onClick={() => (etape === 2 && depart ? annuler() : revenir())}>Revenir</button>
          {etape === 2 && <button className="btn" onClick={suite2}>Continuer</button>}
          {etape === 3 && <button className="btn" onClick={suite3}>Continuer</button>}
          {etape === 4 && <button className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer ma demande'}</button>}
        </div>
      )}
      {etape === 1 && err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

/** qui_fait_quoi : « Être rappelé » quand une demande est déjà ouverte : c'est pour elle (le message « Appelez-moi plutôt » part
 *  dans SES échanges, la personne qui la suit est prévenue), ou pour autre chose (nouvelle demande). Plus de doublon sans lien. */
function RappelPourUneDemande({ ouvertes, ouvrir, children }: { ouvertes: R[]; ouvrir: (id: string) => void; children: ReactNode }) {
  const sb = createClient();
  const [choix, setChoix] = useState<string | null>(ouvertes.length ? null : 'autre');
  const [creneau, setCreneau] = useState('');
  const [envoi, setEnvoi] = useState(false); const [err, setErr] = useState('');
  if (choix === 'autre' || !ouvertes.length) return <>{children}</>;
  const d = ouvertes.find((x) => x.id === choix);
  const envoyer = async () => {
    if (!d) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.from('demande_messages').insert({ id: uuid(), demande_id: d.id, contenu: `Appelez-moi plutôt, s’il vous plaît.${creneau ? ` De préférence ${creneau.toLowerCase()}.` : ''}` });
    setEnvoi(false);
    if (error) { setErr(error.hint === 'dk_message_interdit' && error.message ? error.message : 'Le message n’est pas parti. Réessayez.'); return; }
    toast('C’est noté : la personne qui suit votre demande vous appelle.');
    ouvrir(d.id);
  };
  return (
    <div className="es-pile es-rappel" role="group" aria-labelledby="t-rappel-d">
      <div className="es-titre"><h2 id="t-rappel-d" tabIndex={-1}>Être rappelé par la maison</h2><p>C’est pour une demande déjà envoyée ?</p></div>
      <div className="es-rappel-tuiles" role="radiogroup" aria-label="La demande">
        {ouvertes.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={choix === x.id} className="tuile es-service" onClick={() => setChoix(x.id)}>
            <Picto n={pictoService(x.service_id)} /><b>{x.objet}</b><span>{x.numero ? `${x.numero}, ` : ''}envoyée le {fmtDate(x.created_at, { day: 'numeric', month: 'long' })}</span></button>))}
        <button type="button" role="radio" aria-checked={false} className="tuile es-service" onClick={() => setChoix('autre')}>
          <Picto n="aide" /><b>Pour autre chose</b><span>Une nouvelle demande</span></button>
      </div>
      {d && <div className="champ"><span>Plutôt (facultatif)</span>
        <div className="puces">{['Le matin', 'L’après-midi'].map((c) => <button key={c} type="button" className="puce-choix" aria-pressed={creneau === c} onClick={() => setCreneau(creneau === c ? '' : c)}>{c}</button>)}</div></div>}
      <div className="es-pied colle">
        <p className="erreur" role="alert">{err}</p>
        <button className="btn" disabled={!d || envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Oui, appelez-moi pour cette demande'}</button>
      </div>
    </div>
  );
}

/** « Être rappelé par la maison » (aînés) : 3 touchers, aucun texte à écrire. Aussi pour l'accueil (lot L6). */
export function EtreRappele({ p, services, fermer, fini }: { p: R; services?: R[]; fermer: () => void; fini?: (id: string) => void }) {
  const sb = createClient();
  const [sujet, setSujet] = useState<string>('');
  const [creneau, setCreneau] = useState('');
  const [tel, setTel] = useState(p.telephone ?? '');
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [fait, setFait] = useState<{ id: string; numero?: string | null } | null>(null);
  useEffect(() => { document.body.classList.add('dk-formulaire'); return () => document.body.classList.remove('dk-formulaire'); }, []);
  const SUJETS: [string, string, string][] = [
    ['demarches', 'Un papier, un courrier', 'demarches'], ['sante', 'Santé, présence', 'sante'],
    ['adhesion', 'Une activité, la carte', 'adhesion'], ['rappel', 'Je ne sais pas', 'aide'],
  ];
  const dispo = (id: string) => id === 'rappel' || !services || services.some((x) => x.id === id);
  const envoyer = async () => {
    if (!tel.trim()) { setErr('Indiquez le numéro où l’on vous appelle.'); return; }
    { const et = telErreur(tel, { pays: paysProbable(p) }); if (et) { setErr(et); return; } }
    setEnvoi(true); setErr('');
    const ligne: R = { service_id: sujet, objet: 'Être rappelé par la maison', motif: 'Être rappelé',
      description: `— Pour me recontacter : Par téléphone : ${telLisible(tel, paysProbable(p))}${creneau ? `, de préférence ${creneau.toLowerCase()}` : ''}.`, reponses: { canal: 'appel' } };
    let r = await sb.from('demandes').insert(ligne).select('id,numero').single();
    // Base pas encore à jour (pas de service « rappel ») : la demande part au pôle Solidarité
    if (r.error && sujet === 'rappel' && /foreign key|services|violates/i.test(r.error.message ?? '')) r = await sb.from('demandes').insert({ ...ligne, service_id: 'famille' }).select('id,numero').single();
    setEnvoi(false);
    if (r.error) { setErr((r.error as R).hint === 'dk_demande_refusee' && r.error.message ? r.error.message : 'La demande n’est pas partie. Réessayez, ou appelez-nous.'); return; }
    setFait({ id: r.data?.id, numero: (r.data as R)?.numero });
  };
  if (fait) return (
    <div className="es-pile es-rappel">
      <div className="es-envoye"><h2 style={{ fontSize: 'clamp(30px,5vw,40px)' }}>C’est noté</h2>
        <p style={{ margin: 0 }}>Une personne de la maison vous appelle au {telLisible(tel, paysProbable(p))} sous 48 heures{creneau ? `, ${creneau.toLowerCase()}` : ''}.</p>
        {fait.numero && <p style={{ margin: 0 }}><NumeroDossier numero={fait.numero} /></p>}</div>
      <div className="es-actions">{fini && <button className="btn xl" onClick={() => fini(fait.id)}>Voir ma demande</button>}<button className="btn o" onClick={fermer}>Fermer</button></div>
    </div>
  );
  return (
    <div className="es-pile es-rappel" role="group" aria-labelledby="t-rappel">
      <button className="lien" style={{ justifySelf: 'start' }} onClick={fermer}>← Retour</button>
      <div className="es-titre"><h2 id="t-rappel" tabIndex={-1}>Être rappelé par la maison</h2><p>Aucun texte à écrire : une personne vous appelle et fait la demande avec vous.</p></div>
      <p className="es-lab" style={{ margin: 0 }}>C’est à propos de…</p>
      <div className="es-rappel-tuiles" role="radiogroup" aria-label="Le sujet">
        {SUJETS.filter(([id]) => dispo(id)).map(([id, l, pic]) => (
          <button key={id} type="button" role="radio" aria-checked={sujet === id} className="tuile es-service" onClick={() => setSujet(id)}>
            <Picto n={pic} /><b>{l}</b>{id === 'sante' && <span>Confidentiel : seul le pôle Solidarité le voit</span>}</button>))}
      </div>
      {sujet && <>
        <ChampTelephone label="On vous appelle au" valeur={tel} paysDefaut={paysProbable(p)} onChange={setTel} inputStyle={{ fontSize: 24 }} />
        <div className="champ"><span>Plutôt (facultatif)</span>
          <div className="puces">{['Le matin', 'L’après-midi'].map((c) => <button key={c} type="button" className="puce-choix" aria-pressed={creneau === c} onClick={() => setCreneau(creneau === c ? '' : c)}>{c}</button>)}</div></div>
      </>}
      <div className="es-pied colle">
        <p className="erreur" role="alert">{err}</p>
        <button className="btn o" onClick={fermer}>Annuler</button>
        <button className="btn" disabled={!sujet || envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Oui, appelez-moi'}</button>
      </div>
    </div>
  );
}

type Suivi = { referent_prenom: string | null; pole_nom: string | null; statut: string | null; delai_texte: string | null; en_retard: boolean | null;
  numero?: string | null; echeance_le?: string | null; attendu_de?: string | null };
const OUVERTE = (statut?: string) => statut === 'nouvelle' || statut === 'prise_en_charge' || statut === 'en_cours';

/** Bandeau « [Prénom] (pôle X) suit votre demande · réponse sous … » (suivi_demande).
 *  qui_fait_quoi : avec `qa` (qui_agit_demande), les mots de LA règle : « Personne ne l'a encore prise (depuis 2 j) », le vrai rôle. */
function BandeauSuivi({ s, statut, qa }: { s: Suivi; statut: string; qa?: QuiAgit | null }) {
  if (qa?.cote && OUVERTE(statut)) {
    const fam = qa.cote === 'famille';
    return (
      <div className={`dm-suivi${fam ? ' main-famille' : qa.cote === 'personne' || qa.en_retard ? ' retard' : ' main-maison'}`} role="status">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        <div style={{ display: 'grid', gap: 4 }}>
          <b className="dm-main">{qa.famille}</b>
          {qa.accompagnant && <p><b>{qa.accompagnant}</b> ({qa.role ?? 'la maison'}) suit votre demande.</p>}
          {qa.detail && <p>{qa.detail}</p>}
        </div>
      </div>
    );
  }
  const pole = s.pole_nom ? (/^p[ôo]le\b/i.test(s.pole_nom) ? s.pole_nom.replace(/^P/, 'p') : `pôle ${s.pole_nom}`) : 'pôle concerné';
  // Délai réel (échéance du parcours) : « avant 23 h 10 », « d'ici jeudi » ; sinon le texte de la base
  const reel = echeanceLisible(s.echeance_le);
  const delai = reel || (s.delai_texte ?? '').trim().replace(/^réponse\s+/i, '');
  const qui = s.referent_prenom ? <><b>{s.referent_prenom}</b> ({pole}) suit votre demande</> : <>Le <b>{pole}</b> a bien votre demande</>;
  const attendFamille = s.attendu_de === 'famille';
  return (
    <div className={`dm-suivi${attendFamille && OUVERTE(statut) ? ' main-famille' : s.en_retard ? ' retard' : ' main-maison'}`} role="status">
      {attendFamille && OUVERTE(statut)
        ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V6.5a1.5 1.5 0 0 1 3 0V11M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V12" /><path d="M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L4 14.5a1.5 1.5 0 0 1 2.5-1.7L7 13.5" /></svg>
        : <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>}
      <div style={{ display: 'grid', gap: 4 }}>
        {OUVERTE(statut) && <b className="dm-main">{attendFamille ? 'À vous de jouer' : 'Nous nous en occupons'}</b>}
        <p>{qui}{OUVERTE(statut) && !attendFamille && delai && !s.en_retard ? <> · réponse {delai}</> : null}.</p>
        {OUVERTE(statut) && attendFamille && <p>La maison attend votre réponse : regardez « Ce que vous devez faire » ci-dessous.</p>}
        {OUVERTE(statut) && s.en_retard && !attendFamille && <p>La réponse tarde un peu. Vous pouvez relancer l’équipe avec le bouton « Relancer » ci-dessous.</p>}
      </div>
    </div>
  );
}

const ACTIONS_FAMILLE: Record<'reglee' | 'relancer' | 'annuler', { bouton: string; question: string; oui: string; fait: string }> = {
  reglee: { bouton: 'C’est réglé', question: 'Votre souci est réglé ? La demande sera marquée comme terminée et l’équipe en sera prévenue.', oui: 'Oui, c’est réglé', fait: 'Merci ! Votre demande est marquée comme réglée. L’équipe est prévenue.' },
  relancer: { bouton: 'Relancer', question: 'La personne qui suit votre demande (ou le pôle) et la direction du pôle reçoivent un rappel. Vous pouvez relancer une fois par jour.', oui: 'Envoyer la relance', fait: 'Votre relance est partie : le pôle et sa direction sont prévenus.' },
  annuler: { bouton: 'Annuler ma demande', question: 'Vous n’avez plus besoin de cette aide ? La demande sera fermée et l’équipe prévenue. Vous pourrez en faire une nouvelle à tout moment.', oui: 'Oui, annuler la demande', fait: 'Votre demande est annulée. L’équipe est prévenue.' },
};

/** Boutons de la famille : C'est réglé, Relancer, Annuler (famille_demande), avec une confirmation douce. */
function ActionsFamille({ d, fait, enRetard, deuilRecent, relanceDes }: { d: R; fait: (message: string) => void; enRetard: boolean; deuilRecent: boolean; relanceDes?: string }) {
  const sb = createClient();
  const [action, setAction] = useState<keyof typeof ACTIONS_FAMILLE | null>(null);
  const [mot, setMot] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const confirmer = async () => {
    if (!action) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('famille_demande', { p_id: d.id, p_action: action, p_message: mot.trim() || null });
    setEnvoi(false);
    if (error) {
      setErr(action === 'relancer' && error.hint === 'dk_relance_tot' && error.message ? error.message
        : action === 'relancer' && /48|24 h|déjà|deja|trop t[ôo]t|attend/i.test(error.message ?? '')
        ? 'Vous avez déjà relancé il y a moins de 24 h. L’équipe a bien votre rappel ; vous pourrez relancer de nouveau ensuite.'
        : messageErreur(error));
      return;
    }
    const message = ACTIONS_FAMILLE[action].fait;
    setAction(null); setMot('');
    fait(message); // le message est affiché par le détail : il reste visible même si la demande se ferme
  };
  return (
    <div className="panneau dm-actions">
      <p className="es-lab">Où en êtes-vous ?</p>
      {!action ? (
        <div className="es-actions" style={{ marginTop: 0 }}>
          {!deuilRecent && <button type="button" className="btn o sm" onClick={() => setAction('reglee')}>{ACTIONS_FAMILLE.reglee.bouton}</button>}
          {/* « Relancer » dès que le délai est passé (qui_fait_quoi : sans référent, 24 h au plus) */}
          {enRetard && <button type="button" className="btn o sm" onClick={() => setAction('relancer')}>{ACTIONS_FAMILLE.relancer.bouton}</button>}
          <button type="button" className="lien" onClick={() => setAction('annuler')}>{ACTIONS_FAMILLE.annuler.bouton}</button>
          {!enRetard && relanceDes && <p className="small" style={{ margin: 0, flexBasis: '100%' }}>Si rien ne bouge, vous pourrez relancer {relanceDes}.</p>}
        </div>
      ) : (
        <div className="dm-confirme" role="group" aria-label={ACTIONS_FAMILLE[action].bouton}>
          <p>{ACTIONS_FAMILLE[action].question}</p>
          <label className="champ"><span>Un mot pour l’équipe (facultatif)</span>
            <textarea className="input" style={{ minHeight: 90 }} value={mot} maxLength={1000} onChange={(e) => setMot(e.target.value)} /></label>
          <div className="es-actions" style={{ marginTop: 0 }}>
            <button type="button" className="btn sm" disabled={envoi} onClick={confirmer}>{envoi ? 'Envoi…' : ACTIONS_FAMILLE[action].oui}</button>
            <button type="button" className="btn o sm" disabled={envoi} onClick={() => { setAction(null); setErr(''); }}>Non, revenir</button>
          </div>
        </div>
      )}
      <p className="erreur" role="alert">{err}</p>
    </div>
  );
}

// Les mêmes réponses rapides que l'aperçu du composeur de l'accompagnant (demandes_defauts : lib/bo/lexique REPONSES_RAPIDES)
const SANS_ECRIRE = REPONSES_RAPIDES;

/** « Ce que vous avez écrit », avec « Modifier ma demande » tant que personne ne l'a prise (modifier_ma_demande, coffre_pieces).
 *  La ligne « — Pour me recontacter : … » reste telle quelle (elle se change dans Moi). */
const SUFFIXE_CONTACT = /\n*— Pour me recontacter :[\s\S]*$/;
const MENTION = '[Précisions réservées';
function CeQueVousAvezEcrit({ d, modifiable, fait, messages = [] }: { d: R; modifiable: boolean; fait: () => void; messages?: { id: string; libelle: string }[] }) {
  const sb = createClient();
  // Les précisions sont rangées à part (coffre_pieces) : la famille les relit ici ; la description n'en garde qu'une mention
  const [prec, setPrec] = useState<string | null>(null);
  const [maj, setMaj] = useState(0);
  useEffect(() => {
    sb.from('demande_precisions').select('texte').eq('demande_id', d.id).maybeSingle()
      .then(({ data, error }) => setPrec(error ? null : ((data as R | null)?.texte ?? null)));
  }, [sb, d.id, d.description, maj]);
  const brut = String(d.description ?? '');
  const reservee = brut.startsWith(MENTION);
  const texteSeul = reservee ? (prec ?? '') : brut.replace(SUFFIXE_CONTACT, '');
  const suffixe = brut.includes('— Pour me recontacter :') ? brut.slice(brut.indexOf('— Pour me recontacter :')) : '';
  const affiche = [texteSeul, suffixe].filter(Boolean).join('\n\n');
  const [edition, setEdition] = useState(false);
  const [objet, setObjet] = useState(String(d.objet ?? '')); const [precisions, setPrecisions] = useState(texteSeul);
  const [envoi, setEnvoi] = useState(false); const [err, setErr] = useState('');
  const enregistrer = async () => {
    setEnvoi(true); setErr('');
    const desc = [precisions.trim(), suffixe.trim()].filter(Boolean).join('\n\n');   // la base range de nouveau les précisions à part
    const { error } = await sb.rpc('modifier_ma_demande', { p_demande: d.id, p_objet: objet.trim(), p_description: desc });
    setEnvoi(false);
    if (error) { setErr(error.message || 'La modification n’est pas enregistrée. Réessayez.'); return; }
    setEdition(false); fait();
  };
  if (!edition) return (
    <div className="panneau" style={{ display: 'grid', gap: 10 }}>
      <p className="es-lab" style={{ margin: 0 }}>Ce que vous avez écrit</p>
      {affiche ? <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{affiche}</p> : <p className="muted" style={{ margin: 0 }}>Pas de précisions.</p>}
      {reservee && <small className="muted">Vos précisions ne sont lues que par la personne qui suit votre demande et le responsable du pôle, ou à défaut son adjoint. Elles sont effacées 30 jours après la fin de la demande.</small>}
      {!modifiable && d.statut !== 'close' && <MasquerPassage demande={d.id} messages={messages} famille fait={() => { setMaj((n) => n + 1); fait(); }} />}
      {modifiable && <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => { setObjet(String(d.objet ?? '')); setPrecisions(texteSeul); setEdition(true); }}>Modifier ma demande</button>}
      {modifiable && <small className="muted">Vous pouvez la modifier tant que personne ne l’a prise en charge.</small>}
    </div>);
  return (
    <form className="panneau" style={{ display: 'grid', gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (objet.trim().length >= 3) enregistrer(); }}>
      <p className="es-lab" style={{ margin: 0 }}>Modifier ma demande</p>
      <label className="champ"><span>En quelques mots</span>
        <input className="input" value={objet} maxLength={200} onChange={(e) => { setObjet(e.target.value); setErr(''); }} /></label>
      <AvisTexte texte={objet} sante={!!d.sante} />
      <label className="champ"><span>Précisions</span>
        <textarea className="input" value={precisions} maxLength={3800} onChange={(e) => { setPrecisions(e.target.value); setErr(''); }} /></label>
      <AvisTexte texte={precisions} sante={!!d.sante} />
      <span className="es-actions"><button className="btn sm" disabled={envoi || objet.trim().length < 3}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
        <button type="button" className="btn o sm" onClick={() => { setEdition(false); setErr(''); }}>Annuler</button></span>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </form>);
}

function DetailDemande({ p, d, services, retour, actualiser, aller }: { p: R; d: R; services: R[]; retour: () => void; actualiser: () => void; aller?: Aller }) {
  const sb = createClient();
  // Qui suit la demande, le délai de réponse annoncé, le retard (suivi_demande) ; sans réponse de la base : pas de bandeau
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  // qui_fait_quoi : qui doit agir (la même règle que l'équipe), la relance possible, depuis quand elle attend
  const [qa, setQa] = useState<QuiAgit | null>(null);
  const chargerSuivi = useCallback(() => {
    sb.rpc('suivi_demande', { p_id: d.id }).then(({ data, error }) => {
      if (error || !data) { setSuivi(null); return; }
      setSuivi(((Array.isArray(data) ? data[0] : data) as Suivi | undefined) ?? null);
    });
    quiAgitDemande(sb, d.id).then(({ data, error }) => setQa(error ? null : data ?? null));
  }, [sb, d.id]);
  const [accuse, setAccuse] = useState('');
  useEffect(() => { chargerSuivi(); }, [chargerSuivi, d.statut, d.referent_id]);
  const [resultat, setResultat] = useState('');
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState(''); const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [avis, setAvis] = useState(false);
  // Le nouvel espace (socle) remplace le bandeau de suivi quand la demande a ses démarches, et l'avis quand il y a un bilan
  const [socle, setSocle] = useState<EtatSocle>({ besoins: false, bilan: false });
  const s = services.find((x) => x.id === d.service_id);
  const deuil = estDeuil(d.service_id, d.motif);
  const deuilRecent = deuil && Date.now() - +new Date(d.created_at) < 7 * 86400e3;
  // Lien avec le lot culture : le rassemblement (présences, messages) ouvert pour ce deuil, s'il existe
  const [rassemblement, setRassemblement] = useState<string | null>(null);
  useEffect(() => {
    if (!deuil) return;
    let fini = false;
    sb.rpc('rassemblement_de_demande', { p_demande: d.id }).then(({ data, error }) => { const id = (data as R | null)?.id; if (!fini && !error && id) setRassemblement(String(id)); });
    return () => { fini = true; };
  }, [sb, d.id, deuil]);
  // Guide du motif : libellés des réponses et mode des pièces jointes (guides.pieces)
  const [guideD, setGuideD] = useState<Guide | undefined>();
  const aReponses = !!d.reponses && typeof d.reponses === 'object' && Object.keys(d.reponses).length > 0;
  useEffect(() => {
    if (!d.service_id || !(d.motif || d.objet)) return;
    let fini = false;
    sb.from('guides').select(COLONNES_GUIDE).eq('service_id', d.service_id).then(({ data }) => {
      if (!fini && Array.isArray(data)) setGuideD(data.map(lireGuide).find((g) => memeMotif(g.motif, d.motif || d.objet)));
    });
    return () => { fini = true; };
  }, [sb, d.service_id, d.motif, d.objet]);
  const piecesD = piecesDuMotif(guideD, d.service_id, d.motif || d.objet);
  const vosReponses = aReponses ? pairesReponses(d.reponses, guideD) : [];
  const [prenomPour, setPrenomPour] = useState('');
  useEffect(() => {
    if (!d.pour_personne_id) return;
    sb.from('personnes').select('prenom').eq('id', d.pour_personne_id).maybeSingle().then(({ data }) => { const x = (data?.prenom as string | undefined)?.trim(); if (x) setPrenomPour(x.charAt(0).toUpperCase() + x.slice(1)); });
  }, [sb, d.pour_personne_id]);
  // demandes_defauts : ce qui est parti AVEC les messages de la maison (guide, fiche, service) — une carte sous le message
  const [objets, setObjets] = useState<ObjetJoint[]>([]);
  const chargerObjets = useCallback(() => {
    sb.from('demande_message_objets').select('message_id,type,ref,titre,detail').eq('demande_id', d.id).not('message_id', 'is', null).order('cree_le')
      .then(({ data, error }) => setObjets(error ? [] : ((data ?? []) as ObjetJoint[])));
  }, [sb, d.id]);
  // Lot M (messagerie_defauts) : ouvrir la demande marque lues ses notifications (« Réponse à votre demande ») ;
  // une réponse arrivée pendant qu'on la regarde ne fait pas sonner le téléphone
  const marquerLue = useCallback(() => {
    sb.rpc('marquer_demande_lue', { p_demande: d.id }).then(({ error }) => { if (!error) recompterNotifications(); });
  }, [sb, d.id]);
  useEffect(() => {
    marquerLue();
    sb.from('demande_messages').select('id,auteur_id,auteur_nom,contenu,created_at').eq('demande_id', d.id).eq('interne', false).order('created_at')
      .then(({ data }) => setMsgs(data ?? []));
    chargerObjets();
    const ch = sb.channel(`dm-${d.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'demande_messages', filter: `demande_id=eq.${d.id}` },
      (pl: any) => {
        if (pl.new.interne) return;
        setMsgs((m) => (m.some((x) => x.id === pl.new.id) ? m : [...m, pl.new]));
        chargerObjets();
        if (pl.new.auteur_id !== p.id && document.visibilityState === 'visible') marquerLue();
      }).subscribe();
    const vis = () => { if (document.visibilityState === 'visible') marquerLue(); };
    document.addEventListener('visibilitychange', vis);
    return () => { sb.removeChannel(ch); document.removeEventListener('visibilitychange', vis); };
  }, [sb, d.id, p.id, marquerLue, chargerObjets]);
  // Lot M : identifiant choisi par l'appareil, gardé tant que le même texte n'est pas parti. « Réessayer » après une coupure
  // renvoie le même identifiant : la base refuse le double (clé primaire), et on retrouve le message déjà arrivé.
  const enAttente = useRef<{ contenu: string; id: string } | null>(null);
  const ecrire = async (contenu: string) => {
    setErr(''); const c = contenu.trim(); if (!c) return false;
    const id = enAttente.current?.contenu === c ? enAttente.current.id : uuid();
    enAttente.current = { contenu: c, id };
    setEnvoi(true);
    let { data, error } = await sb.from('demande_messages').insert({ id, demande_id: d.id, contenu: c }).select('id,auteur_id,auteur_nom,contenu,created_at').single();
    if (error) {
      const { data: la } = await sb.from('demande_messages').select('id,auteur_id,auteur_nom,contenu,created_at').eq('id', id).maybeSingle();
      if (la) { data = la; error = null; }
    }
    setEnvoi(false);
    // Refus de la base (IBAN, n° de sécurité sociale…) : afficher sa raison, sinon la famille réessaie en boucle
    if (error) { setErr(error.hint === 'dk_message_interdit' && error.message ? error.message : 'Le message n’est pas parti. Réessayez.'); return false; }
    enAttente.current = null;
    if (data) setMsgs((m) => (m.some((x) => x.id === data.id) ? m : [...m, data]));
    // qui_fait_quoi : accusé de réception (qui est prévenu, et quand si c'est la nuit)
    const h = Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    const qui = qa?.accompagnant ? `${qa.accompagnant} est prévenu` : `Le pôle ${nomPole(d.pole_id ?? s?.pole_id)} est prévenu`;
    setAccuse(`Message reçu. ${qui}${h >= 21 || h < 8 ? ' : la notification part à 8 h, pour ne réveiller personne' : ''}.`);
    return true;
  };
  const referent = d.referent_id ? (msgs.find((m) => m.auteur_id === d.referent_id)?.auteur_nom ?? suivi?.referent_prenom ?? null) : null;
  // Annulée par la famille : la base passe la demande en « close » et écrit ce message dans le fil
  const annulee = d.statut === 'close' && msgs.some((m) => typeof m.contenu === 'string' && m.contenu.startsWith('La famille a annulé la demande'));
  const aide: Record<string, string> = {
    nouvelle: `Votre demande est bien arrivée au pôle ${nomPole(d.pole_id ?? s?.pole_id)}. Une personne va la prendre en charge.`,
    prise_en_charge: `${referent ? referent.split(' ')[0] : 'Votre accompagnant'} s’occupe de votre demande et va vous recontacter.`,
    en_cours: 'Nous avançons avec vous. Les échanges apparaissent ci-dessous.',
    resolue: 'Cette demande est résolue. Cette aide vous a-t-elle servi ? Votre réponse compte.',
    close: annulee ? 'Vous avez annulé cette demande. Vous pouvez en faire une nouvelle à tout moment.' : 'Cette demande est clôturée. Si le besoin revient, faites une nouvelle demande.',
  };
  // « L'aide a-t-elle servi ? » seulement pour une demande résolue (jamais après une annulation ou une clôture)
  const fini = d.statut === 'resolue';
  // coffre_pieces : « Modifier ma demande » tant que personne ne l'a prise (pas de référent, aucun message de l'équipe)
  const modifiable = d.auteur_id === p.id && d.statut === 'nouvelle' && !d.referent_id && !msgs.some((m) => m.auteur_id && m.auteur_id !== p.id);
  const dejaAvis = avis || msgs.some((m) => m.auteur_id === p.id && m.contenu.startsWith('Mon retour :'));
  return (
    <div className="es-pile">
      <button type="button" className="es-retour" onClick={retour}><Picto n="retour" />Mes demandes</button>
      <div className="demande-tete">
        <p className="dm-pole"><Picto n={pictoService(d.service_id)} />{s?.nom}{d.urgente ? ', urgente' : ''}</p>
        <h1 className="es-titre-ecran">{d.objet}</h1>
        {prenomPour && <p className="pour">Pour {prenomPour}</p>}
        <p className="meta">Envoyée le {fmtDate(d.created_at, { dateStyle: 'long' })}{referent ? `, suivie par ${referent}` : ''}</p>
        <NumeroDossier numero={d.numero ?? suivi?.numero} />
      </div>
      {d.sante && <div className="es-conf"><Picto n="cadenas" />{deuil ? 'Seul le pôle Solidarité lit votre demande. Rien n’est annoncé aux membres sans votre accord.' : 'Cette demande est confidentielle. Seules les personnes du pôle Solidarité qui suivent votre demande la lisent.'}</div>}
      {deuil && OUVERTE(d.statut) && <p style={{ margin: 0 }}>Si personne ne vous a encore rappelé, appelez le <a href={URGENCE_TEL}>{URGENCE}</a>, même la nuit.</p>}
      {deuil && <AppelsFamille demande={d.id} />}
      {suivi && OUVERTE(d.statut) && !socle.bandeau && <BandeauSuivi s={suivi} statut={d.statut} qa={qa} />}
      {/* Refonte (D) : l'espace de la famille (rien si la base n'a pas le socle ou si la demande n'a pas de démarches) */}
      <EspaceDemande demande={d.id} ouverte={OUVERTE(d.statut)} sante={!!d.sante} mineur={estMineurDate(p.date_naissance)} ecrire={ecrire} surSocle={setSocle} repli={null} />
      {/* Parcours de réponse : « Nous nous en occupons », « Ce que vous devez faire », fiches et services (rien si la base n'est pas à jour) */}
      <SuiviParcours demande={d.id} ouverte={OUVERTE(d.statut)} onAgi={chargerSuivi} deuilRecent={deuil && Date.now() - +new Date(d.created_at) < 24 * 3600e3} />
      <section className="panneau dm-etapes-bloc" aria-labelledby="t-etapes" style={{ display: 'grid', gap: 16 }}>
        <h2 className="es-lab" id="t-etapes" style={{ margin: 0 }}>Les étapes</h2>
        <Frise statut={d.statut} annulee={annulee} verticale />
        <p style={{ margin: 0 }}>{aide[d.statut]}</p>
        {fini && !socle.bilan && (dejaAvis ? <span className="pastille ok" style={{ justifySelf: 'start' }}>Merci pour votre retour</span> : (
          <div className="es-actions">
            {['Oui, cette aide m’a servi', 'Un peu', 'Pas vraiment'].map((r) => (
              <button key={r} className="btn o sm" disabled={envoi} onClick={async () => { if (await ecrire(`Mon retour : ${r}.`)) setAvis(true); }}>{r}</button>))}
          </div>))}
      </section>
      {/* L13 : « La maison a écrit à la CAF », « La CAF a répondu » (sans le contenu) */}
      <SuiviCourrierFamille demande={d.id} />
      {rassemblement && (
        <div className="panneau" style={{ display: 'grid', gap: 10 }}>
          <p className="es-lab" style={{ margin: 0 }}>Le rassemblement</p>
          <p style={{ margin: 0 }}>Les membres qui viennent, leurs messages et les voitures sont réunis ici, pour vous seulement.</p>
          <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => aller?.('memoire', { rassemblement })}>Voir les présences et les messages</button>
        </div>)}
      {(d.description || modifiable) && <CeQueVousAvezEcrit d={d} modifiable={modifiable} fait={() => { setResultat('Votre demande est à jour.'); actualiser(); }}
        messages={msgs.filter((m) => m.auteur_id === p.id).map((m) => ({ id: m.id, libelle: `Mon message du ${fmtDate(m.created_at, { day: 'numeric', month: 'short' })} : ${String(m.contenu ?? '').slice(0, 50)}…` }))} />}
      {resultat && <p className="succes" role="status">{resultat}</p>}
      {OUVERTE(d.statut) && <ActionsFamille d={d} enRetard={qa?.relance ? qa.relance.possible : !!suivi?.en_retard && suivi?.attendu_de !== 'famille'}
        relanceDes={qa?.relance?.des_mots} deuilRecent={deuilRecent} fait={(m) => { setResultat(m); actualiser(); chargerSuivi(); }} />}
      {vosReponses.length > 0 && <div className="panneau"><p className="es-lab">Vos réponses{d.motif ? ` · ${d.motif}` : ''}</p><ul className="gd-recap">{vosReponses.map(([q, r]) => <li key={q}><span>{q}</span><b>{r}</b></li>)}</ul></div>}
      {/* Pièces : rien par défaut ; « La maison vous demande » quand le pôle a demandé un document ; lien discret si le motif le permet */}
      {(d.recherche || estRechercheEmploi(d.service_id, d.motif)) ? <SuiviEmploi d={d} prenom={prenomPour || undefined} /> : (
        <Pieces demande={d.id} modifiable={OUVERTE(d.statut)} mode={d.sante ? 'sur_demande' : piecesD.mode} types={piecesD.types} cadre titre="Documents" sante={!!d.sante} />)}
      {/* coffre_pieces : numéros protégés, qui a ouvert quoi et quand, « Retirer » (rien si le coffre est vide ou si la base ne l'a pas) */}
      <Coffre demande={d.id} cote="famille" />

      <section aria-labelledby="t-echanges" style={{ display: 'grid', gap: 14 }}>
        <p className="es-lab" id="t-echanges" style={{ margin: 0 }}>Échanges avec la maison</p>
        <div className="es-fil" aria-live="polite">
          {msgs.length ? msgs.map((m) => (
            <div key={m.id} className={`es-bulle${m.auteur_id === p.id ? ' moi' : ''}`}>
              <small>{m.auteur_id === p.id ? 'Vous' : m.auteur_nom || 'La maison'} · {fmtDate(m.created_at, { day: 'numeric', month: 'short' })} à {fmtHeure(m.created_at)}</small>
              <p>{m.contenu}</p>
              <ObjetsDuMessage sb={sb} objets={objets.filter((o) => o.message_id === m.id)} sombre={m.auteur_id === p.id} /></div>))
            : <p className="muted" style={{ margin: 0 }}>Pas encore d’échange. La personne qui prend votre demande en charge vous écrira ici ou vous recontactera directement.</p>}
        </div>
        {/* Répondre sans écrire (aînés) : sous le dernier message de la maison, un message type part dans le fil (aucune IA) */}
        {d.statut !== 'close' && msgs.length > 0 && msgs[msgs.length - 1].auteur_id !== p.id && (
          <div className="es-sans-ecrire" role="group" aria-label="Répondre sans écrire">
            {SANS_ECRIRE.map(([l, t]) => <button key={l} type="button" className="btn o" disabled={envoi} onClick={async () => { if (await ecrire(t)) toast('Votre réponse est partie.'); }}>{l}</button>)}
          </div>)}
        {d.statut !== 'close' && (
          <form className="es-ecrire" onSubmit={async (e) => { e.preventDefault(); if (await ecrire(texte)) setTexte(''); }}>
            <label className="sr" htmlFor="dm-texte">Votre message</label>
            <textarea id="dm-texte" className="input" value={texte} onChange={(e) => { setTexte(e.target.value); setErr(''); }} placeholder="Écrire à la maison…" maxLength={4000} />
            <button className="btn" disabled={envoi || !texte.trim()}>Envoyer</button>
          </form>)}
        {d.statut !== 'close' && <AvisTexte texte={texte} sante={!!d.sante} />}
        {accuse && !err && <p className="succes" role="status">{accuse}</p>}
        <p className="erreur" role="alert">{err}</p>
      </section>
    </div>
  );
}
