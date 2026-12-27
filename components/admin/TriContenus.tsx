'use client';
// « À traiter » › Ressources et contenus (V9 correctifs, demandes du président, 27/12, 22 h 19 à 22 h 32).
// Jamais tout d'un coup : quatre onglets avec compteur, des filtres en pastilles, une liste compacte (titre, pôle, motif
// court) ; le détail s'ouvre au toucher dans une FEUILLE DE LECTURE (de côté sur ordinateur, par le bas au téléphone).
//  - À trier : ressources et offres proposées (a_trier) ; cases pour décider en lot ; Garder / Plus tard / Écarter
//    (trier_a_trier), puis les destinations (inchangé : règles de L2 et de L6).
//  - À vérifier : contenus à revoir (a_revoir : fiches démarches, services extérieurs, réponses types), venus des
//    Réglages ; Revu / Vérifié, valider / Modifier (marquer_revu, modifier_contenu). Plus les autres propositions.
//  - Prêtes à publier : ressources validées, pas encore sur l'accueil ; « Publier… » ouvre les destinations.
//  - Publiées : ressources mises en avant sur l'accueil ; « Retirer de l'accueil » (retirer_de_l_accueil).
// Lectures : ressources et offres_pro par leur identifiant (politiques r_ressources et r_offres_pro existantes) ;
// aucune écriture nouvelle, aucun SQL.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate } from '@/lib/donnees';
import { fonctionManquante, messageBase } from '@/lib/parcours';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { ouvrirLien } from '@/components/Notifications';
import { libCible } from '@/components/ressources/commun';
import { aVerifier, domaineDe, lienGeneral, lienValide, type ALaVerifier } from '@/lib/liens';
import VisuelMarque from '@/components/VisuelMarque';
import { Feuille, Ico, useAdmin, type R } from './outils';
import LienVerifiable from './LienVerifiable';
import { Editeur, Lecture as LectureContenu, NOM_OBJET, STATUT, TABLE, type Objet } from './ARevoir';
import type { LigneATraiter } from './ATraiter';
import './tri.css';

type Onglet = 'trier' | 'verifier' | 'prets' | 'publies';
export type ATrierLigne = { objet: 'ressource' | 'offre'; id: string; titre: string; detail?: string | null; pole_id: string; propose_par?: string | null; cree_le: string; date_limite?: string | null; lien?: string | null };
/** Élément affiché dans une liste, quel que soit l'onglet. */
type Element = { cle: string; objet: 'ressource' | 'offre' | Objet; id: string; titre: string; pole_id: string | null; motif: string; alerte?: boolean;
  type: string; publics: string[]; brut: R };

const COLS_RES = 'id,pole_id,titre,description,organisme,lien,lieu,zone,cibles,age_min,age_max,gratuit,date_limite,statut,source,propose_par,created_at,valide_le,mise_en_avant,mise_en_avant_jusqu_au';
const COLS_OFFRE = 'id,type,titre,structure,secteur,ville,departement,debut,fin,description,statut,created_at';
const TYPES_OFFRE: Record<string, string> = { stage_observation: 'Stage d’observation', stage: 'Stage', alternance: 'Alternance', job: 'Job', emploi: 'Emploi' };
const nomPole = (id?: string | null) => (id ? POLES.find((p) => p.id === id)?.nom ?? id : 'Commun');
const poleCourt = (id?: string | null) => nomPole(id).split(/ & |, /)[0];
const auj = () => new Date().toISOString().slice(0, 10);
function ilYa(iso?: string | null) {
  if (!iso) return '';
  const j = Math.floor((Date.now() - +new Date(iso)) / 864e5);
  return j < 1 ? 'aujourd’hui' : j === 1 ? 'hier' : `il y a ${j} jours`;
}
const NOM_TYPE: Record<string, string> = { ressource: 'Ressource', offre: 'Offre', fiche: 'Fiche démarche', service: 'Service extérieur', modele: 'Réponse type' };

/** Le motif court d'une ligne « À vérifier » : ce qu'il faut corriger, en premier ce qui touche le lien. */
function motifRevoir(x: R): { motif: string; alerte: boolean } {
  if (x.source && lienGeneral(x.source)) return { motif: `Lien à vérifier (accueil de ${domaineDe(x.source)})`, alerte: true };
  if (x.objet !== 'modele' && !x.source) return { motif: 'Lien à ajouter', alerte: true };
  return { motif: x.raison ?? 'À revoir', alerte: x.statut === 'a_reverifier' || x.raison === 'Revue dépassée' };
}

export default function TriContenus({ pole, propositions, compter }: { pole?: string; propositions: LigneATraiter[]; compter?: (n: number) => void }) {
  const sb = createClient();
  const { gouv, poles } = useAdmin();
  const dirige = useMemo(() => poles.filter((p) => p.fonction === 'responsable' || p.fonction === 'adjoint').map((p) => p.id), [poles]);
  const mesPoles = useMemo(() => poles.filter((p) => p.fonction !== 'jeune_releve').map((p) => p.id), [poles]);
  const peutVerifier = gouv || dirige.length > 0;
  const [onglet, setOnglet] = useState<Onglet>('trier');
  const [trier, setTrier] = useState<ATrierLigne[] | null>(null);
  const [absent, setAbsent] = useState(false);
  const [revoir, setRevoir] = useState<R[] | null>(null);
  const [valides, setValides] = useState<R[] | null>(null);
  const [noms, setNoms] = useState<Record<string, string>>({});
  const [coches, setCoches] = useState<Set<string>>(new Set());
  const [fPole, setFPole] = useState(pole ?? 'tous');
  const [fType, setFType] = useState('tous');
  const [fPublic, setFPublic] = useState('tous');
  const [envoi, setEnvoi] = useState(false);
  const [lecture, setLecture] = useState<Element | null>(null);
  const [destinations, setDestinations] = useState<ATrierLigne[] | null>(null);
  const [edition, setEdition] = useState<{ objet: Objet; ligne: R } | null>(null);
  const caseTout = useRef<HTMLInputElement>(null);

  const chargerTrier = useCallback(async () => {
    const { data, error } = await sb.rpc('a_trier', { p_pole: pole ?? null });
    if (error) { if (fonctionManquante(error)) setAbsent(true); setTrier([]); return; }
    setTrier((data as ATrierLigne[]) ?? []); setCoches(new Set());
  }, [sb, pole]);
  const chargerRevoir = useCallback(async () => {
    if (!peutVerifier) { setRevoir([]); return; }
    const { data, error } = await sb.rpc('a_revoir', { p_jours: 30 });
    setRevoir(error ? [] : ((data as R[]) ?? []).filter((x) => !pole || x.pole_id === pole));
  }, [sb, pole, peutVerifier]);
  const chargerValides = useCallback(async () => {
    // Ressources validées des pôles dont je fais partie (tout pour le gouvernement) : la politique les laisse lire
    let q = sb.from('ressources').select(COLS_RES).eq('statut', 'validee').order('created_at', { ascending: false }).limit(150);
    if (pole) q = q.eq('pole_id', pole); else if (!gouv) q = q.in('pole_id', mesPoles.length ? mesPoles : ['-']);
    const { data, error } = await q;
    const l = error ? [] : ((data as R[]) ?? []).filter((x) => !x.date_limite || x.date_limite >= auj());
    setValides(l);
    const ids = [...new Set(l.map((x) => x.propose_par).filter(Boolean))] as string[];
    if (ids.length) sb.rpc('noms_profils', { p_ids: ids }).then(({ data: n }) => setNoms(Object.fromEntries(((n as R[]) ?? []).map((x) => [x.id, `${x.prenom ?? ''} ${x.nom ?? ''}`.trim()]))));
  }, [sb, pole, gouv, mesPoles]);
  const toutCharger = useCallback(() => { chargerTrier(); chargerRevoir(); chargerValides(); }, [chargerTrier, chargerRevoir, chargerValides]);
  useEffect(() => { toutCharger(); }, [toutCharger]);

  const autres = propositions.filter((x) => x.type !== 'a_revoir' || !peutVerifier);
  const elements: Record<Onglet, Element[]> = useMemo(() => ({
    trier: (trier ?? []).map((x) => {
      const pb = aVerifier({ lien: x.lien, description: x.detail && x.detail.length >= 40 ? x.detail : 'x'.repeat(40), date_limite: x.date_limite }, x.objet === 'ressource');
      return { cle: `${x.objet}:${x.id}`, objet: x.objet, id: x.id, titre: x.titre, pole_id: x.pole_id, type: x.objet, publics: [], brut: x as R, alerte: pb.some((p) => p.cle.startsWith('lien')),
        motif: [x.objet === 'offre' ? 'Offre de la famille' : x.propose_par ? `Proposée par ${x.propose_par}` : 'Ressource', ilYa(x.cree_le), pb.find((p) => p.cle.startsWith('lien'))?.titre].filter(Boolean).join(' · ') };
    }),
    verifier: (revoir ?? []).map((x) => ({ cle: `${x.objet}:${x.cle}`, objet: x.objet as Objet, id: x.cle, titre: x.titre, pole_id: x.pole_id, type: x.objet, publics: [], brut: x, ...motifRevoir(x) })),
    prets: (valides ?? []).filter((x) => !x.mise_en_avant).map((x) => ({ cle: `ressource:${x.id}`, objet: 'ressource' as const, id: x.id, titre: x.titre, pole_id: x.pole_id, type: x.gratuit ? 'gratuit' : 'ressource',
      publics: x.cibles ?? [], brut: x, alerte: aVerifier(x).some((p) => p.cle.startsWith('lien')),
      motif: [x.date_limite ? `jusqu’au ${fmtDate(x.date_limite, { day: 'numeric', month: 'short' })}` : 'sans date limite', aVerifier(x)[0]?.titre].filter(Boolean).join(' · ') })),
    publies: (valides ?? []).filter((x) => x.mise_en_avant).map((x) => ({ cle: `ressource:${x.id}`, objet: 'ressource' as const, id: x.id, titre: x.titre, pole_id: x.pole_id, type: x.gratuit ? 'gratuit' : 'ressource',
      publics: x.cibles ?? [], brut: x, motif: x.mise_en_avant_jusqu_au ? `Sur l’accueil jusqu’au ${fmtDate(x.mise_en_avant_jusqu_au, { day: 'numeric', month: 'short' })}` : 'Sur l’accueil' })),
  }), [trier, revoir, valides]);
  const nb: Record<Onglet, number> = { trier: elements.trier.length, verifier: elements.verifier.length + autres.length, prets: elements.prets.length, publies: elements.publies.length };
  useEffect(() => { compter?.(nb.trier + elements.verifier.length); }, [nb.trier, elements.verifier.length, compter]);

  const liste = elements[onglet];
  const polesPresents = [...new Set(liste.map((x) => x.pole_id ?? ''))];
  const typesPresents = [...new Set(liste.map((x) => x.type))];
  const publicsPresents = [...new Set(liste.flatMap((x) => x.publics))].slice(0, 12);
  const visibles = liste.filter((x) => (fPole === 'tous' || (x.pole_id ?? '') === fPole) && (fType === 'tous' || x.type === fType) && (fPublic === 'tous' || x.publics.includes(fPublic)));
  const choisis = onglet === 'trier' ? visibles.filter((x) => coches.has(x.cle)) : [];
  useEffect(() => { if (caseTout.current) caseTout.current.indeterminate = choisis.length > 0 && choisis.length < visibles.length; }, [choisis.length, visibles.length]);
  const changerOnglet = (o: Onglet) => { setOnglet(o); setFPole(pole ?? 'tous'); setFType('tous'); setFPublic('tous'); setCoches(new Set()); };

  if (absent && !propositions.length && !destinations && !peutVerifier) return null;

  const decider = async (decision: 'garder' | 'ecarter' | 'plus_tard', cibles: Element[]) => {
    if (!cibles.length) return false;
    if (decision === 'ecarter' && !(await confirmer({ question: `Écarter ${cibles.length > 1 ? `${cibles.length} éléments` : `« ${cibles[0].titre} »`} ? ${cibles.length > 1 ? 'Ils ne seront' : 'Il ne sera'} ni gardé${cibles.length > 1 ? 's' : ''} ni diffusé${cibles.length > 1 ? 's' : ''}.`, oui: 'Écarter' }))) return false;
    setEnvoi(true);
    const { data, error } = await sb.rpc('trier_a_trier', { p_elements: cibles.map((x) => ({ objet: x.objet, id: x.id })), p_decision: decision });
    setEnvoi(false);
    if (error) { toast(messageBase(error, 'Le tri n’a pas été enregistré.'), { type: 'err' }); return false; }
    const r = data as { traites: number; refuses: number };
    toast(`${r.traites} élément(s) ${decision === 'garder' ? 'gardé(s) dans la bibliothèque du pôle' : decision === 'ecarter' ? 'écarté(s)' : 'remis à plus tard (dans 7 jours)'}${r.refuses ? ` · ${r.refuses} hors de vos pôles` : ''}.`);
    if (decision === 'garder') setDestinations(cibles.map((x) => x.brut as ATrierLigne));
    toutCharger();
    return true;
  };
  const revu = async (x: Element, valider: boolean) => {
    const { data, error } = await sb.rpc('marquer_revu', { p_objet: x.objet, p_cle: x.id, p_valider: valider, p_source_date: null });
    if (error) { toast(messageBase(error), { type: 'err' }); return; }
    toast(`${valider ? 'Validé' : 'Revu'} : prochaine revue le ${fmtDate(String(data), { dateStyle: 'long' })}.`);
    setLecture(null); chargerRevoir();
  };
  const retirer = async (x: Element) => {
    if (!(await confirmer({ question: `Retirer « ${x.titre} » de l’accueil ? Elle reste dans la bibliothèque du pôle.`, oui: 'Retirer' }))) return;
    const { error } = await sb.rpc('retirer_de_l_accueil', { p_objet: 'ressource', p_id: x.id });
    if (error) { toast(messageBase(error), { type: 'err' }); return; }
    toast('Retirée de l’accueil.'); setLecture(null); chargerValides();
  };
  // Point 8 : après une décision, la page ne bouge pas et le focus passe à la ligne suivante (sans défilement)
  const suivant = (i: number) => setTimeout(() => { const b = document.querySelectorAll<HTMLButtonElement>('.tc .tc-ouvrir'); (b[i] ?? b[i - 1])?.focus({ preventScroll: true }); }, 450);
  const basculer = (x: Element) => setCoches((c) => { const n = new Set(c); if (n.has(x.cle)) n.delete(x.cle); else n.add(x.cle); return n; });
  const ONGLETS: [Onglet, string, string][] = [
    ['trier', 'À trier', 'Nouvelles propositions'], ...(peutVerifier || autres.length ? [['verifier', 'À vérifier', 'Texte ou lien à revoir'] as [Onglet, string, string]] : []),
    ['prets', 'Prêtes à publier', 'Validées, pas encore diffusées'], ['publies', 'Publiées', 'Sur l’accueil'],
  ];
  const AIDE: Record<Onglet, string> = {
    trier: 'Touchez une ligne pour tout lire avant de décider. Cochez pour décider en lot. « Garder » range dans la bibliothèque du pôle sans rien diffuser.',
    verifier: 'Fiches, services et réponses types dont le texte ou le lien est à revoir. Touchez pour lire, corriger, vérifier le lien, puis valider.',
    prets: 'Validées et gardées dans la bibliothèque du pôle. Touchez pour relire, puis « Publier » : accueil, « Pour vous » des personnes concernées.',
    publies: 'Ce qui est sur l’accueil en ce moment, avec la date de fin.',
  };

  return (
    <section aria-labelledby="t-a-trier" className="ad-pile at-section at-trier tc">
      <header>
        <h2 id="t-a-trier" className="ad-h2">Ressources et contenus {nb.trier + nb.verifier > 0 && <span className="ad-compte">{nb.trier + nb.verifier}</span>}</h2>
      </header>
      <div className="tc-onglets" role="tablist" aria-label="Ressources et contenus">
        {ONGLETS.map(([k, l, d]) => (
          <button key={k} type="button" role="tab" id={`tc-o-${k}`} aria-selected={onglet === k} aria-controls="tc-panneau" className="tc-onglet" onClick={() => changerOnglet(k)}>
            <b>{l}</b><span className="tc-n">{nb[k]}</span><small>{d}</small>
          </button>))}
      </div>
      <div id="tc-panneau" role="tabpanel" aria-labelledby={`tc-o-${onglet}`} className="ad-pile">
        <p className="at-aide">{AIDE[onglet]}</p>
        {(polesPresents.length > 1 || typesPresents.length > 1 || publicsPresents.length > 0) && (
          <div className="tc-filtres">
            {!pole && polesPresents.length > 1 && <Filtre label="Pôle" valeur={fPole} changer={setFPole} options={polesPresents.map((p) => [p, p ? poleCourt(p) : 'Commun'])} />}
            {typesPresents.length > 1 && <Filtre label="Type" valeur={fType} changer={setFType} options={typesPresents.map((t) => [t, t === 'gratuit' ? 'Gratuit' : NOM_TYPE[t] ?? t])} />}
            {publicsPresents.length > 0 && <Filtre label="Public" valeur={fPublic} changer={setFPublic} options={publicsPresents.map((c) => [c, libCible(c)])} />}
          </div>)}
        {(onglet === 'trier' ? trier : onglet === 'verifier' ? revoir : valides) === null
          ? <div className="tri sq-tri" role="status" aria-label="Chargement"><i className="sq-l1" /><i className="sq-l2" /></div>
          : !visibles.length ? <p className="tc-vide">{liste.length ? 'Rien avec ces filtres.' : onglet === 'trier' ? 'Aucune proposition à trier.' : onglet === 'verifier' ? 'Aucun contenu à vérifier.' : onglet === 'prets' ? 'Rien n’attend d’être publié.' : 'Rien sur l’accueil en ce moment.'}</p>
            : (
              <div className="tri">
                {onglet === 'trier' && (
                  <div className="tri-tete tc-tete">
                    <label className="case-bo"><input ref={caseTout} type="checkbox" checked={choisis.length === visibles.length} onChange={(e) => setCoches(e.target.checked ? new Set(visibles.map((x) => x.cle)) : new Set())} />
                      <span className="sr">Tout cocher ({visibles.length})</span></label>
                    <span aria-hidden="true">{choisis.length ? `${choisis.length} coché${choisis.length > 1 ? 's' : ''} sur ${visibles.length}` : `Tout cocher (${visibles.length})`}</span>
                  </div>)}
                <ul className="tri-liste">{visibles.map((x) => (
                  <li key={x.cle} className={`tc-ligne${coches.has(x.cle) ? ' choisi' : ''}${onglet === 'trier' ? '' : ' sans-case'}`}>
                    {onglet === 'trier' && <label className="case-bo"><input type="checkbox" checked={coches.has(x.cle)} onChange={() => basculer(x)} /><span className="sr">Choisir « {x.titre} »</span></label>}
                    <button type="button" className="tc-ouvrir" onClick={() => setLecture(x)} aria-haspopup="dialog" title={x.titre}>
                      <b className="tc-titre">{x.titre}</b>
                      <small><span className="etiquette-pole">{poleCourt(x.pole_id)}</span>{x.objet !== 'ressource' && ` · ${NOM_TYPE[x.objet]}`} · <span className={x.alerte ? 'tc-motif alerte' : 'tc-motif'}>{x.motif}</span></small>
                    </button>
                    <Ico n="haut" taille={20} className="tc-chevron" />
                  </li>))}</ul>
                {choisis.length > 0 && (
                  <div className="at-lot" role="group" aria-label="Décision pour la sélection">
                    <span className="at-lot-n" aria-live="polite">{choisis.length} coché{choisis.length > 1 ? 's' : ''}</span>
                    <button type="button" className="btn clair" disabled={envoi} onClick={async () => { const i = visibles.findIndex((v) => coches.has(v.cle)); if (await decider('garder', choisis)) suivant(i); }}><Ico n="garder" taille={22} />Garder</button>
                    <button type="button" className="btn fantome" disabled={envoi} onClick={async () => { const i = visibles.findIndex((v) => coches.has(v.cle)); if (await decider('plus_tard', choisis)) suivant(i); }}><Ico n="horloge" taille={22} />Plus tard</button>
                    <button type="button" className="btn fantome" disabled={envoi} onClick={async () => { const i = visibles.findIndex((v) => coches.has(v.cle)); if (await decider('ecarter', choisis)) suivant(i); }}><Ico n="fermer" taille={22} />Écarter</button>
                  </div>)}
              </div>)}
        {onglet === 'verifier' && autres.length > 0 && <>
          <h3 className="at-sous-titre">Autres propositions à vérifier</h3>
          <ul className="carte-bo rangees">{autres.map((x, i) => (
            <li key={`${x.type}-${i}`} className="rangee sans-avatar"><span className="rangee-txt"><b>{x.titre}</b>{x.qui && <small>{x.qui}</small>}</span>
              <span className="rangee-act"><button type="button" className="btn contour petit" onClick={() => ouvrirLien(x.url || '/admin')}>{x.bouton || 'Ouvrir'}</button></span></li>))}</ul>
        </>}
      </div>

      <FeuilleLecture x={lecture} onglet={onglet} noms={noms} envoi={envoi} fermer={() => setLecture(null)}
        decider={async (d) => {
          if (!lecture) return;
          const i = visibles.findIndex((v) => v.cle === lecture.cle);
          if (await decider(d, [lecture])) { setLecture(null); suivant(i); }
        }}
        revu={(v) => lecture && revu(lecture, v)} modifier={(objet, ligne) => setEdition({ objet, ligne })}
        publier={() => { if (lecture) { const b = lecture.brut; setDestinations([{ objet: 'ressource', id: b.id, titre: b.titre, pole_id: b.pole_id, cree_le: b.created_at, lien: b.lien, date_limite: b.date_limite }]); setLecture(null); } }}
        retirer={() => lecture && retirer(lecture)} apresModif={() => toutCharger()} />
      <Feuille titre={edition ? `Modifier : ${NOM_OBJET[edition.objet]}` : ''} ouverte={!!edition} fermer={() => setEdition(null)} large>
        {edition && <Editeur objet={edition.objet} ligne={edition.ligne} fermer={(m) => { setEdition(null); if (m) { toast(m); setLecture(null); chargerRevoir(); } }} />}
      </Feuille>
      <Feuille titre="Et maintenant, à qui ?" ouverte={!!destinations} fermer={() => { setDestinations(null); chargerValides(); }} cote
        pied={<button type="button" className="btn" onClick={() => { setDestinations(null); chargerValides(); }}>Terminé</button>}>
        {destinations && <Destinations l={destinations} />}
      </Feuille>
    </section>
  );
}

function Filtre({ label, valeur, changer, options }: { label: string; valeur: string; changer: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="tc-filtre" role="group" aria-label={label}>
      <span className="tc-filtre-l" aria-hidden="true">{label}</span>
      <div className="tc-filtre-puces">
        <button type="button" className="puce-choix" aria-pressed={valeur === 'tous'} onClick={() => changer('tous')}>Tous</button>
        {options.map(([k, l]) => <button key={k} type="button" className="puce-choix" aria-pressed={valeur === k} onClick={() => changer(k)}>{l}</button>)}
      </div>
    </div>);
}

/** Feuille de lecture : tout le contenu, ce qu'il faut corriger, le lien exact, puis les actions de l'onglet. */
function FeuilleLecture({ x, onglet, noms, envoi, fermer, decider, revu, modifier, publier, retirer, apresModif }: {
  x: Element | null; onglet: Onglet; noms: Record<string, string>; envoi: boolean; fermer: () => void;
  decider: (d: 'garder' | 'ecarter' | 'plus_tard') => void; revu: (valider: boolean) => void; modifier: (o: Objet, l: R) => void;
  publier: () => void; retirer: () => void; apresModif: () => void;
}) {
  const sb = createClient();
  const [d, setD] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [lien, setLien] = useState<string | null>(null);
  const [nomAuteur, setNomAuteur] = useState('');
  useEffect(() => {
    setD(null); setErr(''); setLien(null); setNomAuteur('');
    if (!x) return;
    const lire = x.objet === 'ressource' ? sb.from('ressources').select(COLS_RES).eq('id', x.id).maybeSingle()
      : x.objet === 'offre' ? sb.from('offres_pro').select(COLS_OFFRE).eq('id', x.id).maybeSingle()
        : sb.from(TABLE[x.objet].t).select('*').eq(TABLE[x.objet].cle, x.id).maybeSingle();
    lire.then(({ data, error }) => {
      if (error || !data) { setErr(error ? messageBase(error, 'Ce contenu n’a pas pu être lu.') : 'Ce contenu n’est plus disponible (déjà traité, ou hors de vos pôles).'); return; }
      setD(data as R);
      const pp = (data as R).propose_par as string | undefined;
      if (x.objet === 'ressource' && pp && !x.brut.propose_par?.length) sb.rpc('noms_profils', { p_ids: [pp] }).then(({ data: n }) => { const p = ((n as R[]) ?? [])[0]; if (p) setNomAuteur(`${p.prenom ?? ''} ${p.nom ?? ''}`.trim()); });
    }, () => setErr('Ce contenu n’a pas pu être lu. Vérifiez la connexion.'));
  }, [x, sb]);
  if (!x) return null;
  const contenu = x.objet === 'ressource' || x.objet === 'offre';
  const auteur = x.objet === 'offre' ? 'Un membre de la famille' : (typeof x.brut.propose_par === 'string' && !/^[0-9a-f-]{36}$/.test(x.brut.propose_par) ? x.brut.propose_par : '')
    || nomAuteur || (d?.propose_par ? noms[d.propose_par] : '') || (d?.source === 'agent' ? 'Veille' : '');
  const lienActuel = lien ?? (x.objet === 'fiche' ? d?.lien_officiel : x.objet === 'service' ? (d?.source_url || d?.site) : d?.lien) ?? null;
  const pb: ALaVerifier[] = !d ? [] : contenu ? aVerifier({ lien: d.lien, description: d.description, date_limite: d.date_limite ?? d.fin }, x.objet === 'ressource')
    : problemesContenu(x.objet as Objet, d, x.brut);
  const enregistrerLien = async (v: string) => {
    const { error } = await sb.rpc('modifier_ressource', { p_id: x.id, d: { lien: v } });
    if (error) { toast(messageBase(error, 'Le lien n’a pas été enregistré.'), { type: 'err' }); return false; }
    setLien(v); setD((o) => (o ? { ...o, lien: v } : o)); toast('Lien enregistré.'); apresModif(); return true;
  };
  const pied = !d ? undefined : onglet === 'trier' ? (
    <div className="tc-pied" role="group" aria-label="Décision">
      <button type="button" className="btn" disabled={envoi} onClick={() => decider('garder')}><Ico n="garder" taille={22} />Garder</button>
      <button type="button" className="btn o" disabled={envoi} onClick={() => decider('plus_tard')}><Ico n="horloge" taille={22} />Plus tard</button>
      <button type="button" className="btn o" disabled={envoi} onClick={() => decider('ecarter')}><Ico n="fermer" taille={22} />Écarter</button>
    </div>
  ) : onglet === 'verifier' ? (
    <div className="tc-pied" role="group" aria-label="Décision">
      {x.brut.statut === 'a_valider' || x.brut.statut === 'source_verifiee' || x.brut.statut === 'propose'
        ? <button type="button" className="btn" onClick={() => revu(true)}><Ico n="ok" taille={22} />Vérifié, valider</button>
        : <button type="button" className="btn" onClick={() => revu(false)}><Ico n="ok" taille={22} />Revu, rien à changer</button>}
      <button type="button" className="btn o" onClick={() => modifier(x.objet as Objet, d)}><Ico n="crayon" taille={22} />Modifier</button>
    </div>
  ) : onglet === 'prets' ? (
    <div className="tc-pied"><button type="button" className="btn" onClick={publier}><Ico n="envoyer" taille={22} />Publier…</button></div>
  ) : <div className="tc-pied"><button type="button" className="btn o" onClick={retirer}><Ico n="fermer" taille={22} />Retirer de l’accueil</button></div>;

  return (
    <Feuille titre={x.titre} ouverte={!!x} fermer={fermer} cote pied={pied}>
      <div className="tc-lecture">
        <p className="tc-badges"><span className="etiquette-pole">{nomPole(x.pole_id)}</span><span className="etiquette">{NOM_TYPE[x.objet]}</span>
          {x.objet === 'offre' && d?.type && <span className="etiquette">{TYPES_OFFRE[d.type] ?? d.type}</span>}
          {x.objet !== 'ressource' && x.objet !== 'offre' && x.brut.statut && <span className="etiquette">{STATUT[x.brut.statut]?.[0] ?? x.brut.statut}</span>}
          {d?.gratuit && <span className="etiquette">Gratuit</span>}</p>
        {err && <p className="erreur" role="alert">{err}</p>}
        {!d && !err && <p className="muted" role="status">Chargement…</p>}
        {d && <>
          {pb.length > 0 && (
            <div className="tc-corriger" role="note">
              <b><Ico n="alerte" taille={20} />Ce qu’il faut vérifier</b>
              <ul>{pb.map((p, i) => <li key={i}><b>{p.titre}</b> : {p.detail}</li>)}</ul>
            </div>)}
          {contenu && <>
            <p className="tc-qui">{auteur ? `Proposée par ${auteur}` : 'Proposée'}{d.created_at ? `, le ${fmtDate(d.created_at, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}{d.source === 'agent' ? ' (veille automatique)' : ''}</p>
            {d.description ? <div className="tc-texte">{String(d.description).split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div> : <p className="muted">Pas de descriptif.</p>}
            <dl className="tc-infos">
              {(d.organisme || d.structure) && <><dt>{x.objet === 'offre' ? 'Structure' : 'Organisme'}</dt><dd>{d.organisme || d.structure}</dd></>}
              {d.secteur && <><dt>Secteur</dt><dd>{d.secteur}</dd></>}
              {(d.lieu || d.zone || d.ville) && <><dt>Où</dt><dd>{[d.lieu, d.zone, d.ville, d.departement].filter(Boolean).join(' · ')}</dd></>}
              {(d.age_min || d.age_max) && <><dt>Âge</dt><dd>{d.age_min && d.age_max ? `de ${d.age_min} à ${d.age_max} ans` : d.age_min ? `à partir de ${d.age_min} ans` : `jusqu’à ${d.age_max} ans`}</dd></>}
              {(d.date_limite || d.fin) && <><dt>Valable</dt><dd>jusqu’au {fmtDate(d.date_limite || d.fin, { day: 'numeric', month: 'long', year: 'numeric' })}</dd></>}
              {d.debut && <><dt>Début</dt><dd>{fmtDate(d.debut, { day: 'numeric', month: 'long', year: 'numeric' })}</dd></>}
            </dl>
            {(d.cibles ?? []).length > 0 && <div><p className="tc-lab">Publics visés</p><p className="tc-publics">{(d.cibles as string[]).map((c) => <span key={c} className="etiquette">{libCible(c)}</span>)}</p></div>}
          </>}
          {!contenu && <LectureContenu objet={x.objet as Objet} l={d} />}
          {(x.objet !== 'offre') && <LienModifiable lien={lienActuel} modifiable={x.objet === 'ressource'} enregistrer={enregistrerLien} />}
          {x.objet === 'ressource' && <ApercuCarte titre={d.titre} texte={d.description} pole={d.pole_id} lien={lienActuel} limite={d.date_limite} organisme={d.organisme} />}
        </>}
      </div>
    </Feuille>
  );
}

/** Ce qu'il faut corriger dans une fiche, un service ou une réponse type (raison donnée par la base + contrôles du texte et du lien). */
function problemesContenu(objet: Objet, d: R, ligne: R): ALaVerifier[] {
  const out: ALaVerifier[] = [];
  if (ligne.raison) out.push({ cle: 'texte_court', titre: ligne.raison, detail: ligne.raison === 'À faire valider' ? 'Relisez le contenu et son lien, puis « Vérifié, valider » : il devient utilisable dans les réponses.' : ligne.raison === 'Revue dépassée' ? 'La date de revue est passée : vérifiez que le texte et le lien sont toujours justes.' : 'Signalé par l’équipe : à corriger.' });
  const lien = objet === 'fiche' ? d.lien_officiel : objet === 'service' ? (d.source_url || d.site) : null;
  if (objet !== 'modele') out.push(...aVerifier({ lien, description: 'x'.repeat(40) }).filter((p) => p.cle.startsWith('lien')));
  const morceaux: string[] = objet === 'fiche' ? ((d.etapes as any[]) ?? []).map((e) => (typeof e === 'string' ? e : e?.texte ?? '')) : objet === 'modele' ? [String(d.texte ?? '')] : [String(d.pour_qui ?? ''), String(d.limites ?? '')];
  const part = morceaux.find((t) => /à rédiger|a rediger|non lu|non vérifié|à compléter/i.test(t));
  if (part) out.push({ cle: 'texte_a_rediger', titre: 'Texte à revoir', detail: `« ${part.slice(0, 220)}${part.length > 220 ? '…' : ''} »` });
  return out;
}

/** Le lien exact, modifiable pour une ressource ; Ouvrir et Vérifier. */
function LienModifiable({ lien, modifiable, enregistrer }: { lien: string | null; modifiable: boolean; enregistrer: (v: string) => Promise<boolean> }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(lien ?? '');
  const bascule = useRef<HTMLButtonElement>(null);
  useEffect(() => { setV(lien ?? ''); }, [lien]);
  // (vérif V9) le formulaire disparaît après « Enregistrer » ou « Annuler » : le focus revient sur « Corriger le lien »
  // au lieu de tomber hors de la feuille.
  const fermerEdition = () => { setEdit(false); setTimeout(() => bascule.current?.focus({ preventScroll: true }), 0); };
  const ok = !v.trim() || !!lienValide(v);
  return (
    <div className="tc-lien">
      <LienVerifiable lien={lien} />
      {modifiable && (edit ? (
        <form className="tc-lien-form" onSubmit={async (e) => { e.preventDefault(); if (ok && await enregistrer(v.trim())) fermerEdition(); }}>
          <label className="champ"><span>Adresse exacte de la page (https://…)</span>
            <input className="input" type="url" inputMode="url" value={v} onChange={(e) => setV(e.target.value)} aria-invalid={!ok} placeholder="https://www.exemple.fr/la-page-precise" /></label>
          {!ok && <p className="erreur" style={{ margin: 0 }}>L’adresse doit commencer par https:// (ou http://).</p>}
          <span className="em-actions"><button className="btn sm" disabled={!ok}>Enregistrer le lien</button><button type="button" className="btn sm o" onClick={() => { fermerEdition(); setV(lien ?? ''); }}>Annuler</button></span>
        </form>
      ) : <button ref={bascule} type="button" className="lien" onClick={() => setEdit(true)}><Ico n="crayon" taille={18} />{lien ? 'Corriger le lien' : 'Ajouter le lien'}</button>)}
    </div>);
}

/** Aperçu de la carte telle qu'elle s'affichera sur l'accueil (À la une) et dans « Pour vous » : visuel de marque sans photo. */
export function ApercuCarte({ titre, texte, pole, lien, limite, organisme }: { titre: string; texte?: string | null; pole?: string | null; lien?: string | null; limite?: string | null; organisme?: string | null }) {
  const [couleur, setCouleur] = useState<string | null>(null);
  useEffect(() => { if (pole) createClient().from('poles').select('couleur').eq('id', pole).maybeSingle().then(({ data }) => setCouleur((data as R | null)?.couleur ?? null), () => {}); }, [pole]);
  const quand = limite ? `Jusqu’au ${fmtDate(limite, { day: 'numeric', month: 'long' })}` : organisme || undefined;
  return (
    <div className="tc-apercu">
      <p className="tc-lab">Aperçu de la carte (accueil et « Pour vous »)</p>
      <article className="fil-carte fil-ressource illus avec-marque tc-apercu-carte" style={{ ['--fc' as string]: couleur || '#1B283B' }}>
        <VisuelMarque pole={poleCourt(pole)} couleur={couleur} date={quand} />
        <div className="fil-corps">
          <div className="fil-etiquettes"><span className="fil-une">À la une</span><span className="fil-genre">Bons plans</span>{pole && <span className="fil-pole">{poleCourt(pole)}</span>}</div>
          {quand && <p className="fil-quand">{quand}</p>}
          <h3>{titre}</h3>
          {texte && <p className="fil-texte">{texte}</p>}
          {lienValide(lien) ? <span className="btn cr" aria-hidden="true">Voir le site</span> : <span className="tc-sans-lien">Sans lien : la carte n’aura pas de bouton.</span>}
        </div>
      </article>
      {lienValide(lien) && <p className="small">Le bouton « Voir le site » ouvrira : <b>{lien}</b></p>}
    </div>);
}

const CIBLES: [string, string][] = [
  // L2b : besoins déclarés dans le profil (« Sur quoi aimeriez-vous être aidé ? ») ; santé : seulement le pôle Solidarité
  ['aide_caf', 'A demandé de l’aide : CAF et allocations'], ['aide_logement', 'A demandé de l’aide : logement'], ['aide_emploi', 'A demandé de l’aide : emploi et formation'],
  ['aide_papiers', 'A demandé de l’aide : papiers et démarches'], ['aide_scolarite', 'A demandé de l’aide : scolarité des enfants'], ['aide_juridique', 'A demandé de l’aide : questions juridiques'],
  ['jeune', '16-25 ans'], ['etudiant', 'Étudiants'], ['recherche_emploi', 'En recherche d’emploi'], ['senior', 'Aînés (63 ans et plus)'],
  ['retraite', 'Retraités'], ['locataire', 'Locataires'], ['heberge', 'Hébergés'], ['parent', 'Parents d’enfants mineurs'],
  ['soutien_scolaire', 'Besoin de soutien scolaire'], ['orientation', 'Orientation'], ['stage_alternance', 'Stage ou alternance'], ['activites', 'Activités et sorties'], ['garde', 'Garde d’enfant'],
];

/** Destinations après « Garder » ou « Publier » : où ça va apparaître, envoyer aux personnes concernées (aperçu d'abord), mettre en avant sur l'accueil. */
export function Destinations({ l }: { l: ATrierLigne[] }) {
  const sb = createClient();
  const ressources = l.filter((x) => x.objet === 'ressource');
  const [cibles, setCibles] = useState<string[]>([]);
  const [deps, setDeps] = useState('');
  const [apercu, setApercu] = useState<Record<string, number> | null>(null);
  const [fin, setFin] = useState(() => new Date(Date.now() + 14 * 86400e3).toISOString().slice(0, 10));
  const [envoi, setEnvoi] = useState(false);
  const [pourVisiteurs, setPourVisiteurs] = useState(false);
  const [faits, setFaits] = useState<{ envoye?: number; accueil?: boolean }>({});
  const criteres = () => ({ ...(cibles.length ? { cibles } : {}), ...(deps.trim() ? { departements: deps.split(/[\s,;]+/).filter(Boolean) } : {}) });
  const voir = async () => {
    setEnvoi(true);
    const res = await Promise.all(ressources.map((x) => sb.rpc('envoyer_ressource', { p_ressource: x.id, p_criteres: criteres(), p_essai: true }).then(({ data, error }) => [x.id, error ? -1 : Number((data as R)?.destinataires ?? 0)] as [string, number])));
    setEnvoi(false); setApercu(Object.fromEntries(res));
  };
  const envoyer = async () => {
    const total = Object.values(apercu ?? {}).filter((n) => n > 0).reduce((a, b) => a + b, 0);
    if (!total || !(await confirmer({ question: `Envoyer à ${total} famille(s) ? Elles le verront dans « Pour vous » (Aides et bons plans), jamais la nuit.`, oui: 'Envoyer' }))) return;
    setEnvoi(true);
    let n = 0;
    for (const x of ressources) {
      const { data, error } = await sb.rpc('envoyer_ressource', { p_ressource: x.id, p_criteres: criteres(), p_essai: false });
      if (error) { toast(messageBase(error), { type: 'err' }); continue; }
      n += Number((data as R)?.destinataires ?? 0);
    }
    setEnvoi(false); setApercu(null); setFaits((f) => ({ ...f, envoye: (f.envoye ?? 0) + n })); toast(`Envoyé à ${n} famille(s).`);
  };
  const avant = async () => {
    setEnvoi(true);
    let n = 0;
    // Intégration L6 : mettre_sur_accueil applique la règle de L2 (mettre_en_avant) ET range le contenu dans l'ordre de l'accueil
    // (Communication) ; « aussi pour les visiteurs » ne vaut que pour une ressource (jamais une offre, jamais la carte de l'avocate).
    for (const x of l) {
      let { error } = await sb.rpc('mettre_sur_accueil', { p_objet: x.objet, p_id: x.id, p_jusqu_au: fin, p_public: x.objet === 'ressource' && pourVisiteurs });
      if (error && fonctionManquante(error)) ({ error } = await sb.rpc('mettre_en_avant', { p_objet: x.objet, p_id: x.id, p_oui: true, p_jusqu_au: fin }));
      if (error) toast(messageBase(error), { type: 'err' }); else n++;
    }
    setEnvoi(false); if (n) setFaits((f) => ({ ...f, accueil: true }));
    toast(`${n} élément(s) mis en avant sur l’accueil jusqu’au ${fmtDate(fin, { day: 'numeric', month: 'long' })}.`);
  };
  const total = Object.values(apercu ?? {}).filter((n) => n > 0).reduce((a, b) => a + b, 0);
  const un = ressources.length === 1 ? ressources[0] : null;
  return (
    <div className="ad-pile">
      <div className="tc-ou" role="list" aria-label="Où ça apparaît">
        <p className="tc-lab">Où ça apparaît</p>
        <p role="listitem" className="ok"><Ico n="ok" taille={20} /><span><b>Bibliothèque du pôle</b> : {l.length > 1 ? `${l.length} éléments gardés` : 'gardé'}. Rien n’est encore diffusé.</span></p>
        <p role="listitem" className={faits.envoye ? 'ok' : ''}><Ico n={faits.envoye ? 'ok' : 'envoyer'} taille={20} /><span><b>« Pour vous »</b> des personnes concernées : {faits.envoye ? `envoyé à ${faits.envoye} famille(s)` : 'seulement si vous l’envoyez (ci-dessous)'}.</span></p>
        <p role="listitem" className={faits.accueil ? 'ok' : ''}><Ico n={faits.accueil ? 'ok' : 'annonce'} taille={20} /><span><b>Accueil, « À la une »</b> : {faits.accueil ? `jusqu’au ${fmtDate(fin, { day: 'numeric', month: 'long' })}` : 'seulement si vous la mettez en avant (ci-dessous)'}{pourVisiteurs ? ', aussi pour les visiteurs du site' : ', pour les membres connectés'}.</span></p>
      </div>
      {un && <ApercuDepuisId id={un.id} />}
      {ressources.length > 0 && (
        <fieldset className="groupe"><legend><Ico n="envoyer" />Envoyer aux personnes concernées</legend>
          <p>Seulement les familles qui ont accepté le partage avec les pôles. Sans choix, le public de chaque ressource. Aucune donnée de santé hors Solidarité.</p>
          <div className="puces" role="group" aria-label="Public">{CIBLES.map(([k, lib]) => (
            <button key={k} type="button" className="puce-choix" aria-pressed={cibles.includes(k)} onClick={() => { setApercu(null); setCibles((c) => (c.includes(k) ? c.filter((y) => y !== k) : [...c, k])); }}>{lib}</button>))}</div>
          <label className="champ"><span>Départements (facultatif, séparés par des virgules)</span><input className="input" value={deps} inputMode="numeric" placeholder="93, 95" onChange={(e) => { setApercu(null); setDeps(e.target.value); }} /></label>
          {apercu && (
            <div className="apercu-bo" role="status"><Ico n="equipe" />
              <div><b>{total} famille{total > 1 ? 's' : ''}</b>
                <ul>{ressources.map((x) => <li key={x.id}>{x.titre} : {apercu[x.id] < 0 ? 'indisponible' : `${apercu[x.id]} famille${apercu[x.id] > 1 ? 's' : ''}`}</li>)}</ul></div>
            </div>)}
          <span className="em-actions">
            <button type="button" className="btn contour petit" disabled={envoi} onClick={voir}>Voir combien de familles</button>
            <button type="button" className="btn petit" disabled={envoi || !apercu} onClick={envoyer}><Ico n="envoyer" taille={20} />Envoyer</button>
          </span>
        </fieldset>)}
      <fieldset className="groupe"><legend><Ico n="annonce" />Mettre en avant sur l’accueil</legend>
        <label className="champ"><span>Jusqu’au</span><input className="input" type="date" value={fin} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setFin(e.target.value)} /></label>
        {ressources.length > 0 && <label className="pe-case"><input type="checkbox" checked={pourVisiteurs} onChange={(e) => setPourVisiteurs(e.target.checked)} /><span>Aussi pour les visiteurs du site (ressources seulement)</span></label>}
        <button type="button" className="btn contour petit" style={{ justifySelf: 'start' }} disabled={envoi} onClick={avant}>Mettre en avant</button>
      </fieldset>
    </div>
  );
}

function ApercuDepuisId({ id }: { id: string }) {
  const [r, setR] = useState<R | null>(null);
  useEffect(() => { createClient().from('ressources').select(COLS_RES).eq('id', id).maybeSingle().then(({ data }) => setR((data as R) ?? null), () => {}); }, [id]);
  if (!r) return null;
  return <ApercuCarte titre={r.titre} texte={r.description} pole={r.pole_id} lien={r.lien} limite={r.date_limite} organisme={r.organisme} />;
}
