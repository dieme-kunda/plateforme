'use client';
import { paysProbable } from '@/lib/telephone';
import { pieceInterdite } from '@/lib/piecesInterdites';
import { texteRefuse } from '@/lib/coffre';
import Coffre from '@/components/demandes/Coffre';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import ReseauMaison from '@/components/emploi/ReseauMaison';
import { estRechercheEmploi } from '@/components/emploi/commun';
import EcrireRapport from '@/components/suivi/EcrireRapport';
import Pieces, { NATURES } from '@/components/demandes/Pieces';
import ResumeDemande from './ResumeDemande';
import { libType } from '@/components/emploi/commun';
// Demandes : file de traitement par pôle, référent, statut, échanges avec la famille et notes internes.
// D1 (backoffice_dossier.sql §8) : le gouvernement ne lit plus la table demandes. Quand il ouvre les demandes d'un pôle dont il
// n'est pas membre, la liste vient de liste_demandes_bo (résumé seulement) et une demande s'ouvre sur ResumeDemande
// (dossier, réorienter, attribuer un référent). L'ancien chemin (suivi_demandes + table) ne sert plus que si la base n'a pas
// encore la fonction. Confidentialité santé : catégorie et statut seulement, hors référent et direction du pôle Solidarité.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { SERVICES, STATUTS_DEMANDE, TON_STATUT, AIDE_STATUTS, fmtDate } from '@/lib/donnees';
import FicheAide from './FicheAide';
import ProchaineEtape from './ProchaineEtape';
import InclusOuPrestation from './InclusOuPrestation';
import CourrierDossier from '@/components/courrier/CourrierDossier';
import { COLONNES_GUIDE, lireFiche, lireGuide, memeMotif, pairesReponses, piecesDuMotif, type Connu, type FicheEquipe, type Guide } from '@/components/guides/guides';
import { Chargement, Ico, Puces, Vide, messageErreur, nomDe, telNet, useAdmin, whatsapp, type R, type Vue, telVu } from './outils';
import { paramDossier } from '@/lib/dossier';
import { confirmer } from '@/components/Confirmer';
import { toast } from '@/components/Toast';

/** Demandes vues depuis le tableau d'un pôle : filtrées sur ce pôle, navigation #<vue>/<pôle>/<demande>. */
export type DansPole = { vue: Vue; pole: string; nom: string };

const ORDRE = ['nouvelle', 'prise_en_charge', 'en_cours', 'resolue', 'close'] as const;
type Statut = typeof ORDRE[number];
const TON = TON_STATUT; // mêmes couleurs que l'espace des familles

export default function Demandes({ param, dans }: { param?: string; dans?: DansPole }) {
  const sb = createClient();
  const { aller, gouv, poles: mesPoles } = useAdmin();
  const versDemande = useCallback((id?: string) => (dans ? aller(dans.vue, id ? `${dans.pole}/${id}` : dans.pole) : aller('demandes', id)), [aller, dans]);
  const [suivi, setSuivi] = useState<R[] | null>(null);
  const [detail, setDetail] = useState<Map<string, R>>(new Map());
  const [resumes, setResumes] = useState<Map<string, R> | null>(null); // lignes liste_demandes_bo (gouvernement hors pôle)
  const [pole, setPole] = useState('tous');
  const [vue, setVue] = useState<'ouvertes' | 'terminees'>('ouvertes');
  const [err, setErr] = useState('');
  // Le gouvernement qui est aussi membre actif du pôle lit comme le pôle (niveau « complet ») : chemin habituel
  // B1 : le président, direction de la Solidarité, lit les demandes de santé comme tout responsable du pôle
  const membreActif = !!dans && mesPoles.some((p) => p.id === dans.pole && p.fonction !== 'jeune_releve');
  const resumeSeulement = gouv && !membreActif;
  const charger = useCallback(async () => {
    // « * » : prend aussi numero (DOS-…) et beneficiaire_id dès que la base les a (backoffice_dossier.sql), sans casser avant
    let q = sb.from('demandes').select('*');
    if (dans) q = q.eq('pole_id', dans.pole);
    if (resumeSeulement) {
      // D1 : résumé par la RPC autorisée ; une demande que l'on suit soi-même (référent) se lit en entier (RLS)
      const r = await sb.rpc('liste_demandes_bo', { p_pole: dans?.pole ?? null, p_etat: 'toutes' });
      if (!r.error) {
        const lignes = (r.data as R[]) ?? [];
        setErr(''); setResumes(new Map(lignes.map((x) => [x.id, x])));
        setSuivi(lignes.map((x) => ({ id: x.id, service: x.service, pole: x.pole ?? dans?.nom, statut: x.statut, sante: x.sante, urgente: x.urgente,
          objet: x.objet, created_at: x.created_at, updated_at: x.updated_at, referent: x.referent, pour: x.par_un_proche ? x.personne : null })));
        const complets = lignes.filter((x) => x.niveau === 'complet').map((x) => x.id);
        const d = complets.length ? await sb.from('demandes').select('*').in('id', complets) : { data: [] };
        setDetail(new Map(((d.data as R[]) ?? []).map((x) => [x.id, x])));
        return;
      }
      if (r.error.code !== 'PGRST202' && r.error.code !== '42883') { setErr(messageErreur(r.error)); setSuivi([]); return; }
      setResumes(null); // base pas encore à jour : ancien chemin ci-dessous
    }
    if (gouv && !membreActif) {
      // Bureau : suivi_demandes (V5 : jamais de demande santé) + détail lisible
      const [s, d] = await Promise.all([sb.rpc('suivi_demandes'), q]);
      if (s.error) setErr(messageErreur(s.error)); else setErr('');
      setSuivi(((s.data as R[]) ?? []).filter((x) => !dans || x.pole === dans.nom));
      setDetail(new Map(((d.data as R[]) ?? []).map((x) => [x.id, x])));
      return;
    }
    // Membre d'un pôle : la base ne lui donne que les demandes de ses pôles (RLS)
    const [d, sv] = await Promise.all([q, sb.from('services').select('id,nom')]);
    if (d.error) setErr(messageErreur(d.error)); else setErr('');
    const noms = new Map<string, string>([...SERVICES.map((x) => [x.id, x.nom] as [string, string]), ...((sv.data as R[]) ?? []).map((x) => [x.id, x.nom] as [string, string])]);
    const lignes = ((d.data as R[]) ?? []);
    setSuivi(lignes.map((x) => ({ id: x.id, service: noms.get(x.service_id) ?? 'Demande', pole: dans?.nom ?? x.pole_id, statut: x.statut, sante: x.sante,
      urgente: x.urgente, objet: x.objet, created_at: x.created_at, updated_at: x.updated_at })).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)));
    setDetail(new Map(lignes.map((x) => [x.id, x])));
  }, [sb, dans, gouv, resumeSeulement, membreActif]);
  useEffect(() => { charger(); const t = setInterval(charger, 30000); return () => clearInterval(t); }, [charger]);

  if (param && suivi) {
    const s = suivi.find((x) => x.id === param);
    const res = resumes?.get(param);
    if (res && !detail.get(param)) return <ResumeDemande l={res} retour={() => versDemande()} recharger={charger} libelleRetour={dans ? `Retour au pôle ${dans.nom}` : 'Toutes les demandes'} />;
    // Moteur des demandes (MD48, partie écran) : cet ancien écran (« Résolue », « Clôturée », réorienter) ne s'ouvre pas pour moteur = 2
    const dm = detail.get(param);
    if (s && dm?.moteur === 2) return (
      <div className={dans ? 'ad-pile' : 'ad-page'} data-moteur-renvoi>
        <button type="button" className="lien" onClick={() => versDemande()}>Retour</button>
        <p>Cette demande suit le nouveau suivi par aide. Elle s’ouvre dans sa fiche, avec un onglet par aide.</p>
        {dm.numero && <a className="btn" href={`#demande/${dm.numero}`}>Ouvrir la fiche {dm.numero}</a>}
      </div>);
    if (s) return <FicheDemande s={s} d={detail.get(param)} retour={() => versDemande()} recharger={charger} dans={dans} />;
  }
  if (!suivi) return <div className={dans ? 'ad-pile' : 'ad-page'}><Chargement /></div>;

  const poles = [...new Set(suivi.map((x) => x.pole).filter(Boolean))] as string[];
  const parPole = suivi.filter((x) => pole === 'tous' || x.pole === pole);
  const ouvertes = parPole.filter((x) => ['nouvelle', 'prise_en_charge', 'en_cours'].includes(x.statut));
  const terminees = parPole.filter((x) => ['resolue', 'close'].includes(x.statut));
  const tri = (a: R, b: R) => Number(!!b.urgente) - Number(!!a.urgente) || +new Date(a.created_at) - +new Date(b.created_at);
  const colonnes: [Statut, R[]][] = vue === 'ouvertes'
    ? (['nouvelle', 'prise_en_charge', 'en_cours'] as Statut[]).map((k) => [k, ouvertes.filter((x) => x.statut === k).sort(tri)])
    : (['resolue', 'close'] as Statut[]).map((k) => [k, terminees.filter((x) => x.statut === k).sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))]);

  return (
    <div className={dans ? 'ad-pile' : 'ad-page'}>
      {dans ? <h2 className="ad-h2">Demandes du pôle</h2> : <header className="ad-titre"><div><p className="lab">Accompagnement</p><h1>Demandes</h1></div></header>}
      {resumeSeulement && resumes && <p className="muted">Vous voyez le résumé des demandes : le contenu, les réponses de la famille et l’échange restent au pôle. Touchez une demande pour ouvrir le dossier de la personne ou la réorienter. Le référent est nommé par la direction du pôle.</p>}
      {gouv && !resumes && !membreActif && <p className="muted">Les demandes de santé ne sont visibles que du référent et de la direction du pôle Solidarité.</p>}
      <p className="erreur" role="alert">{err}</p>
      {!dans && <Puces label="Pôle" valeur={pole} changer={setPole} options={[['tous', 'Tous les pôles', suivi.length], ...poles.map((p) => [p, p, suivi.filter((x) => x.pole === p).length] as [string, string, number])]} />}
      <Puces label="État" valeur={vue} changer={setVue} options={[['ouvertes', 'À traiter', ouvertes.length], ['terminees', 'Terminées', terminees.length]]} />
      {!parPole.length ? <Vide titre="Aucune demande." texte={dans ? 'Quand une famille demande de l’aide à ce pôle, la demande arrive ici.' : 'Quand un membre demande de l’aide, elle arrive ici.'} /> : (
        <div className="ad-colonnes">
          {colonnes.map(([k, l]) => (
            <section key={k} className="ad-colonne" aria-label={STATUTS_DEMANDE[k]}>
              <h2 className="ad-h2">{STATUTS_DEMANDE[k]} <span className="ad-compte">{l.length}</span></h2>
              {!l.length ? <p className="muted">Rien ici.</p> : (
                <ul className="ad-liste">
                  {l.map((s) => {
                    const d = detail.get(s.id);
                    return (
                      <li key={s.id}>
                        <button className="ad-carte-demande" onClick={() => versDemande(s.id)}>
                          <span className="ad-cd-haut">
                            {s.urgente && <span className="etq err">Urgent</span>}
                            {s.sante && <span className="pastille"><Ico n="cadenas" taille={18} /> Confidentiel</span>}
                            <span className="small">{(d?.numero ?? s.numero) ? `${d?.numero ?? s.numero} · ` : ''}{fmtDate(s.created_at, { dateStyle: 'medium' })}</span>
                          </span>
                          <b>{s.sante && !d ? s.service : (d?.objet ?? s.objet ?? s.service)}</b>
                          <span className="small">{s.service} · {s.pole}</span>
                          {(d || s.referent !== undefined) && <span className="small">{s.referent ? `Référent : ${s.referent}` : d?.referent_id ? 'Référent désigné' : 'Sans référent'}</span>}
                          {(s.pour || d?.pour_personne_id) && <span className="small">Pour : {s.pour || 'un proche'}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function FicheDemande({ s, d, retour, recharger, dans }: { s: R; d?: R; retour: () => void; recharger: () => Promise<void>; dans?: DansPole }) {
  const sb = createClient();
  const { moi, membres, aller, gouv, poles } = useAdmin();
  // Qui peut agir (V5, I1, comme traite_demande en base) : dans le pôle, responsable, adjoint et chargé de mission (pas les
  // jeunes de la relève), et le référent. Le gouvernement en tant que tel n'agit plus : il réoriente.
  // Nommer un autre référent : la direction du pôle seulement, parmi les membres du pôle.
  const maFonction = d ? poles.find((x) => x.id === d.pole_id)?.fonction : undefined;
  const peutTraiter = maFonction === 'responsable' || maFonction === 'adjoint' || maFonction === 'charge_mission' || (!!d && d.referent_id === moi.id);
  const peutAttribuer = maFonction === 'responsable' || maFonction === 'adjoint';
  const dirigePole = maFonction === 'responsable' || maFonction === 'adjoint';
  // Pièces : CV, lettre, photo et simples demandes de pièce se lisent par l'équipe qui lit la demande ; les pièces du COFFRE
  // (identité, RIB, justificatifs, courriers…) seulement par la personne qui suit la demande et le responsable du pôle (ou à défaut son adjoint), après
  // l'engagement de confidentialité (coffre_pieces). Déposer / demander : le référent et la direction du pôle (voit_pieces).
  const voitPieces = !!d && (d.referent_id === moi.id || dirigePole);
  const [coffreMaj, setCoffreMaj] = useState(0);
  const [coffreAcces, setCoffreAcces] = useState<string | undefined>(undefined);
  const [nbCoffre, setNbCoffre] = useState(0);   // hotfix-pieces : papiers au coffre, pour dire quoi faire au lieu de « Aucune pièce »
  // Précisions écrites par la famille (coffre_pieces) : réservées au référent et au responsable du pôle, ou à défaut son adjoint (engagement signé) ;
  // les autres voient dans la description une mention à la place. null = non lisibles ici.
  const [precisions, setPrecisions] = useState<string | null>(null);
  useEffect(() => {
    if (!d?.id) return;
    sb.from('demande_precisions').select('texte').eq('demande_id', d.id).maybeSingle()
      .then(({ data, error }) => setPrecisions(error ? null : ((data as R | null)?.texte ?? null)));
  }, [sb, d?.id, coffreMaj, coffreAcces]);
  // Réorienter (reorienter_demande) : direction du pôle actuel et bureau ; jamais une demande de santé
  const peutReorienter = !!d && !d.sante && (gouv || dirigePole) && !['resolue', 'close'].includes(d.statut);
  // Contact de l'auteur : contact_demande() ne répond qu'à ceux qui traitent la demande (bureau, membres du pôle hors
  // jeune relève ; santé : référent ou direction du pôle). Pour les autres, ou en cas d'erreur : rien n'est affiché.
  const [contact, setContact] = useState<R | null>(null);
  useEffect(() => {
    setContact(null);
    // presidence_prendre : on ne demande le contact qu'à la base qui le donnera (plus d'erreur 400 pour le bureau qui regarde)
    if (!d?.id || !peutTraiter) return;
    let fini = false;
    sb.rpc('contact_demande', { p_demande: d.id }).then(({ data, error }) => { if (!fini && !error && data) setContact(data as R); });
    return () => { fini = true; };
  }, [sb, d?.id, peutTraiter]);
  // Hors bureau, les fiches des membres ne sont pas lisibles : seuls les noms de l'équipe du pôle sont demandés à la base
  const [nomsHors, setNomsHors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (gouv || !d) return;
    let fini = false;
    (async () => {
      const { data: pm } = await sb.from('pole_membres').select('profil_id').eq('pole_id', d.pole_id);
      const ids = [...new Set([d.referent_id, ...((pm as R[]) ?? []).map((x) => x.profil_id)].filter(Boolean))] as string[];
      const res = await Promise.all(ids.map((id) => sb.rpc('nom_affiche', { p: id }).then(({ data }) => [id, (data as string) ?? 'Membre'] as [string, string])));
      if (!fini) setNomsHors(Object.fromEntries(res));
    })();
    return () => { fini = true; };
  }, [sb, gouv, d]);
  const membreHors = (id?: string | null): R | null => (id && nomsHors[id] ? { id, prenom: nomsHors[id].split(' ')[0], nom: nomsHors[id].split(' ').slice(1).join(' ') } : null);
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState('');
  // G2 : le panneau « Prochaine étape » est la façon d'écrire à la famille ; ce champ sert d'abord aux notes internes
  const [interne, setInterne] = useState(true);
  const [panneau, setPanneau] = useState(false);
  const [choixRef, setChoixRef] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [equipe, setEquipe] = useState<R[]>([]);
  const zoneMessage = useRef<HTMLTextAreaElement>(null);
  // Guide du motif (questions posées à la famille) et fiche d'aide de l'équipe ; sans guide, la fiche reste comme avant
  const [guide, setGuide] = useState<Guide | null>(null);
  const [ficheAide, setFicheAide] = useState<FicheEquipe | null>(null);
  const [aideOuverte, setAideOuverte] = useState(false);
  const motifD = (d?.motif as string | undefined) || (d?.objet as string | undefined) || '';
  useEffect(() => {
    setGuide(null); setFicheAide(null);
    if (!d?.service_id || !motifD) return;
    let fini = false;
    (async () => {
      const { data } = await sb.from('guides').select(COLONNES_GUIDE).eq('service_id', d.service_id);
      const g = ((data as R[] | null) ?? []).map(lireGuide).find((x) => memeMotif(x.motif, motifD));
      if (fini || !g) return;
      setGuide(g);
      const { data: fe } = await sb.from('guides_equipe').select('*').eq('cle', g.cle).maybeSingle();
      if (!fini) setFicheAide(lireFiche(fe ?? {}, g.cle));
    })();
    return () => { fini = true; };
  }, [sb, d?.service_id, motifD]);
  const paires = d ? pairesReponses(d.reponses, guide ?? undefined) : [];
  // Bloc « recherche » (emploi) : saisi au dépôt, c'est une réponse de la famille comme les autres
  const rch: R = (d?.recherche as R | null) ?? {};
  const fmtJ = (x?: string) => (x ? fmtDate(x, { dateStyle: 'medium' }) : '');
  const recherche: [string, string, string[]][] = d?.recherche ? ([
    ['Type de recherche', libType(rch.type), ['niveau', 'type', 'cherche', 'contrat']],
    ['Métier ou domaine', String(rch.metier ?? ''), ['domaine', 'metier', 'secteur', 'poste']],
    ['Secteur géographique', [rch.ville, rch.departement ? `(${rch.departement})` : ''].filter(Boolean).join(' '), ['geographique', 'ville', 'secteur']],
    ['Dates', [rch.debut ? `à partir du ${fmtJ(rch.debut)}` : '', rch.fin ? `jusqu’au ${fmtJ(rch.fin)}` : ''].filter(Boolean).join(' '), ['dates', 'duree', 'quand', 'periode']],
    ['Aide pour le CV', rch.aide_cv ? 'oui, la famille la demande' : '', ['cv']],
  ] as [string, string, string[]][]).filter(([, v]) => v.trim()) : [];
  const peutModifierGuide = !!guide && (gouv || maFonction === 'responsable' || maFonction === 'adjoint');
  const inserer = (t: string) => {
    // Avec le panneau, le texte part dans « Réponse à la famille » (un seul chemin, relu, avec récapitulatif)
    if (panneau) { window.dispatchEvent(new CustomEvent('dk:pe-ajouter', { detail: t })); document.getElementById('t-pe')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    setInterne(false);
    setTexte((x) => (x.trim() ? `${x.trimEnd()}\n\n${t}` : t));
    setTimeout(() => { const z = zoneMessage.current; if (!z) return; z.scrollIntoView({ behavior: 'smooth', block: 'center' }); z.focus({ preventScroll: true }); z.setSelectionRange(z.value.length, z.value.length); }, 60);
  };
  const fiche = d && gouv ? membres.find((m) => m.id === d.auteur_id) : undefined; // bureau : lien vers la fiche
  const nomAuteur = (contact?.nom as string | undefined)?.trim() || '';
  // qui_fait_quoi : prénom composé jamais coupé (« Mamadou Lamine ») : le prénom de la fiche si on l'a, sinon le nom sans le dernier mot
  const motsNom = nomAuteur.split(/\s+/).filter(Boolean);
  const prenomAuteur = ((membres.find((m) => m.id === d?.auteur_id) as R | undefined)?.prenom as string | undefined)?.trim()
    || (motsNom.length > 2 ? motsNom.slice(0, -1).join(' ') : motsNom[0]) || '';
  const telAuteur = (contact?.telephone as string | undefined) ?? '';
  const paysAuteur = paysProbable(contact);
  const waAuteur = whatsapp(telAuteur, paysAuteur);
  // Dossier de la personne : le proche pour qui la demande est faite, sinon l'auteur (beneficiaire_id après la mise à jour de la base)
  const [prenomPour, setPrenomPour] = useState('');
  const [proche, setProche] = useState<R | null>(null); // fiche du proche (prénom, âge, ville, classe) si la base la donne
  useEffect(() => {
    setPrenomPour(''); setProche(null);
    if (!d?.pour_personne_id) return;
    let fini = false;
    (async () => {
      // Lot L8 : personne_de_demande (prénom, âge, mineur, classe, ville ; jamais la date de naissance) ; sinon la table (avant L8)
      const r = await sb.rpc('personne_de_demande', { p_demande: d.id });
      let data: R | null = !r.error ? ((Array.isArray(r.data) ? r.data[0] : r.data) as R | null) : null;
      if (!data) { const t = await sb.from('personnes').select('prenom,date_naissance,annee_naissance,ville,classe').eq('id', d.pour_personne_id).maybeSingle(); data = (t.data as R | null) ?? null; }
      if (fini || !data) return;
      setProche(data);
      if (data.prenom) setPrenomPour(String(data.prenom).trim().split(/\s+/)[0]);
    })();
    return () => { fini = true; };
  }, [sb, d?.pour_personne_id]);
  const ageProche = (() => {
    if (!proche) return null;
    if (proche.age != null) return Number(proche.age);
    if (proche.date_naissance) { const n = new Date(proche.date_naissance); const a = new Date(); let x = a.getFullYear() - n.getFullYear(); if (a < new Date(a.getFullYear(), n.getMonth(), n.getDate())) x--; return x; }
    return proche.annee_naissance ? new Date().getFullYear() - Number(proche.annee_naissance) : null;
  })();
  const pourProche = !!d?.pour_personne_id;
  const pourAutre = !pourProche && typeof (d?.reponses as R | null)?.pour_qui === 'string' ? String((d!.reponses as R).pour_qui) : '';
  const mineur = proche?.mineur === true || (ageProche != null && ageProche < 18);
  const prenomDossier = pourProche ? (prenomPour || 'la personne') : (prenomAuteur || 'la personne');
  const cibleDossier = d ? paramDossier({ personne: d.beneficiaire_id ?? d.pour_personne_id, profil: d.auteur_id, demande: d.id }) : null;
  const ouvrirDossier = cibleDossier ? () => aller('dossier', cibleDossier) : undefined;
  // « Répondre sans écrire » (aînés) : la famille a demandé à être appelée
  const prefereOral = msgs.some((m) => d && m.auteur_id === d.auteur_id && !m.interne && /^(Appelez-moi plutôt|Je n’ai pas compris)/.test(String(m.contenu ?? '')));
  const deuil = !!d && d.service_id === 'sante' && /^deuil$/i.test(String(d.motif ?? '').trim());
  // L5 : le dossier de deuil relié à la demande (parcours, capitaine, appels, calendrier, caisses, avis) ; null si la base ne l'a pas
  const [dossierDeuil, setDossierDeuil] = useState<{ id?: string | null } | null>(null);
  useEffect(() => {
    setDossierDeuil(null);
    if (!deuil || !d) return;
    let fini = false;
    sb.rpc('deuil_de_demande', { p_demande: d.id }).then(({ data, error }) => { if (!fini && !error && data) setDossierDeuil(data as { id?: string | null }); });
    return () => { fini = true; };
  }, [sb, deuil, d]);
  const referent = d?.referent_id ? (gouv ? membres.find((m) => m.id === d.referent_id) : (d.referent_id === moi.id ? moi : membreHors(d.referent_id))) : null;

  const chargerMsgs = useCallback(async () => {
    if (!d) return;
    const { data } = await sb.from('demande_messages').select('*').eq('demande_id', d.id).order('created_at');
    setMsgs(data ?? []);
  }, [sb, d]);
  useEffect(() => { chargerMsgs(); }, [chargerMsgs]);
  useEffect(() => {
    if (!d) return;
    // Référents possibles (V5, I1) : les membres du pôle seulement, hors jeune relève (la base refuse tout autre choix)
    sb.from('pole_membres').select('profil_id,fonction').eq('pole_id', d.pole_id).then(({ data }) => {
      const ids = new Set(((data as R[]) ?? []).filter((x) => x.fonction !== 'jeune_releve').map((x) => x.profil_id));
      setEquipe([...ids].map((id) => (id === moi.id ? moi : membres.find((m) => m.id === id) ?? membreHors(id))).filter(Boolean) as R[]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, d, membres, gouv, nomsHors, moi]);
  // Temps réel : nouveaux messages
  useEffect(() => {
    if (!d) return;
    const ch = sb.channel(`dm-${d.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'demande_messages', filter: `demande_id=eq.${d.id}` }, () => chargerMsgs()).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, d, chargerMsgs]);

  const maj = async (champs: R, msgOk: string) => {
    if (!d) return;
    setErr(''); setOk('');
    const { data, error } = await sb.from('demandes').update(champs).eq('id', d.id).select('id');
    if (error) { setErr(messageErreur(error)); return; }
    if (!data?.length) { setErr(d.auteur_id === moi?.id ? 'Vous êtes l’auteur de cette demande : une autre personne du pôle doit la traiter.' : d.sante ? 'Cette demande de santé est réservée au référent et à la direction du pôle.' : 'Rien n’a été enregistré : vous ne pouvez pas traiter cette demande.'); return; }
    setOk(msgOk); recharger();
  };
  // B2 : « Résolue » et « Clôturée » préviennent la famille : on demande confirmation
  const changerStatut = async (k: Statut) => {
    if (!d || statut === k) return;
    if (k === 'resolue' || k === 'close') {
      const ok = await confirmer({ question: `La famille sera prévenue que sa demande est ${k === 'close' ? 'fermée' : 'réglée'}.`, detail: panneau ? 'Pour lui écrire un mot de clôture, utilisez plutôt « Clore avec solution » dans le panneau Prochaine étape.' : undefined, oui: k === 'close' ? 'Clôturer' : 'Marquer réglée', non: 'Annuler', danger: k === 'close' });
      if (!ok) return;
    }
    await maj({ statut: k }, `Statut : ${STATUTS_DEMANDE[k]}.`);
  };
  const attribuer = async () => {
    if (!d || choixRef === null || choixRef === (d.referent_id ?? '')) return;
    const nom = equipe.find((m) => m.id === choixRef);
    if (!(await confirmer({ question: choixRef ? `Confier la demande à ${nomDe(nom ?? {})} ?` : 'Retirer le référent ?', detail: choixRef ? 'La personne et la famille sont prévenues.' : undefined, oui: 'Confirmer' }))) return;
    await maj({ referent_id: choixRef || null, ...(choixRef && statut === 'nouvelle' ? { statut: 'prise_en_charge' } : {}) }, 'Référent mis à jour.');
    setChoixRef(null);
  };
  const envoyer = async () => {
    if (!d || !texte.trim()) return;
    if (!interne) {
      // coffre_pieces : « carte Vitale », « RIB », « préfecture », « récépissé »… passent ; carte bancaire, dot, question interdite : non
      const refus = texteRefuse(texte);
      if (refus) { setErr(refus); return; }
      if (!(await confirmer({ question: `Envoyer ce message à ${prenomAuteur || 'la famille'} ?`, detail: texte.trim().slice(0, 240), oui: 'Envoyer' }))) return;
    }
    setEnvoi(true); setErr('');
    const { error } = await sb.from('demande_messages').insert({ demande_id: d.id, contenu: texte.trim(), interne });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    setTexte(''); chargerMsgs(); toast(interne ? 'Note ajoutée.' : 'Message envoyé à la famille.');
  };

  const statut = (d?.statut ?? s.statut) as Statut;
  // Tout ce que la famille a déjà donné, pour que la fiche d'aide ne le fasse pas redemander à l'appel
  const villeConcernee = pourProche ? proche?.ville : contact?.ville;
  const connus: Connu[] = d ? [
    ...paires.map(([label, valeur]) => ({ label, valeur })),
    ...recherche.map(([label, valeur, mots]) => ({ label, valeur, mots })),
    ...(pourProche || pourAutre ? [{ label: 'Pour qui', valeur: pourProche ? (prenomPour || 'un proche') : pourAutre, mots: ['concerne', 'parent', 'qui fait', 'pour qui', 'lui-meme', 'elle-meme'] }] : []),
    ...(ageProche != null ? [{ label: 'Âge', valeur: `${ageProche} ans`, mots: ['age', 'naissance'] }] : []),
    ...(proche?.classe ? [{ label: 'Classe', valeur: String(proche.classe), mots: ['classe', 'niveau scolaire'] }] : []),
    ...(villeConcernee ? [{ label: 'Ville', valeur: String(villeConcernee), mots: ['habite', 'domicile', 'adresse', 'ville'] }] : []),
    ...((precisions ?? (String(d.description ?? '').startsWith('[Précisions réservées') ? '' : d.description))?.trim() ? [{ label: 'Précisions écrites', valeur: String(precisions ?? d.description).replace(/\n*— Pour me recontacter :[\s\S]*$/, '').slice(0, 200), mots: ['precisions', 'explique', 'situation'] }] : []).filter((k) => k.valeur.trim()),
    ...(d.urgente != null ? [{ label: 'Urgent', valeur: d.urgente ? 'oui' : 'non', mots: ['urgence', 'urgent', 'presse'] }] : []),
  ] : [];
  return (
    <div className="ad-page">
      <button className="lien ad-retour" onClick={retour}><Ico n="retour" /> {dans ? `Retour au pôle ${dans.nom}` : 'Toutes les demandes'}</button>
      <header className="ad-titre">
        <div>
          <p className="lab">{d?.numero ? `${d.numero} · ` : ''}{s.service} · {s.pole}</p>
          <h1>{d?.objet ?? (s.sante ? 'Demande confidentielle' : s.objet)}</h1>
          <div className="ad-fiche-pastilles">
            <span className={`pastille grande ${TON[statut]}`}>{STATUTS_DEMANDE[statut]}</span>
            {s.urgente && <span className="pastille err grande">Urgent</span>}
            {s.sante && <span className="pastille grande"><Ico n="cadenas" taille={18} /> Confidentiel</span>}
            {d && <span className={`pastille grande${referent ? '' : ' att'}`}>{referent ? `Référent : ${nomDe(referent)}` : d.referent_id ? 'Référent désigné' : 'Sans référent'}</span>}
            {pourProche && <span className="pastille grande">Pour : {prenomPour || 'un proche'}{mineur ? ' (mineur)' : ''}</span>}
            {prefereOral && <span className="pastille grande att"><Ico n="tel" taille={18} /> Préfère l’oral</span>}
          </div>
          {d && <p className="ad-pour" style={{ margin: '10px 0 0', fontSize: 20 }}><b>Pour : {pourProche ? [prenomPour || 'un proche', ageProche != null ? `${ageProche} ans` : '', proche?.ville].filter(Boolean).join(', ') : pourAutre ? pourAutre.replace(/^Un autre proche : /, '') : (prenomAuteur || 'la personne elle-même')}</b>
            {(pourProche || pourAutre) && prenomAuteur ? <> · demandé par {nomAuteur || prenomAuteur}</> : null}</p>}
          {ouvrirDossier && <button className="btn o sm ad-do-bouton" onClick={ouvrirDossier}><Ico n="dossier" /> Dossier de {prenomDossier}</button>}
        </div>
      </header>

      {!d ? (
        <div className="panneau ad-pile">
          <p><b>Demande de santé : confidentielle.</b></p>
          <p>Vous voyez la catégorie et le statut. Seuls le référent et la direction du pôle Solidarité lisent le contenu et y répondent.</p>
          <p className="small">Reçue le {fmtDate(s.created_at, { dateStyle: 'long', timeStyle: 'short' })} · mise à jour le {fmtDate(s.updated_at, { dateStyle: 'long', timeStyle: 'short' })}.</p>
          {s.urgente && <p>En cas d’urgence (décès, hospitalisation), le numéro de la maison est le <a href="tel:+33652358960"><b>06 52 35 89 60</b></a>.</p>}
        </div>
      ) : (
        <div className={`ad-dem-mise${guide ? ' avec-aide' : ''}`}>
        <div className="ad-grille-demande ad-dem-gauche">
          <section className="panneau ad-pile ad-o1">
            <h2 className="ad-h2">La demande</h2>
            <p className="small">Reçue le {fmtDate(d.created_at, { dateStyle: 'long', timeStyle: 'short' })}{d.motif ? <> · motif : <b>{d.motif}</b></> : null}</p>
            {!d.description ? <p className="muted">Pas de description.</p>
              : String(d.description).startsWith('[Précisions réservées') ? (<>
                {precisions ? <p className="ad-texte">{precisions}</p>
                  : <p className="muted">Les précisions écrites par la famille sont réservées à la personne qui suit la demande et au responsable du pôle, ou à défaut à son adjoint{coffreAcces === 'engagement' ? ' : signez l’engagement de confidentialité (panneau « Coffre confidentiel »)' : coffreAcces === 'aucun' ? ' : prenez la demande pour les lire' : ''}.</p>}
                {String(d.description).includes('— Pour me recontacter :') && <p className="ad-texte">{String(d.description).slice(String(d.description).indexOf('— Pour me recontacter :'))}</p>}
              </>) : <p className="ad-texte">{d.description}</p>}
            {contact && (
              <div className="ad-qui ad-contact">
                <div><b>{nomAuteur || 'Membre'}</b><span>{[fiche?.numero_membre, contact.ville, telAuteur && telVu(telAuteur, paysAuteur)].filter(Boolean).join(' · ')}</span></div>
                <div className="ad-item-actions">
                  {telAuteur && <a className="btn o sm" href={`tel:${telNet(telAuteur, paysAuteur)}`}><Ico n="tel" /> Appeler</a>}
                  {waAuteur && <a className="btn o sm" href={waAuteur} target="_blank" rel="noopener noreferrer"><Ico n="whatsapp" /> WhatsApp</a>}
                  {contact.email && <a className="btn o sm" href={`mailto:${contact.email}?subject=${encodeURIComponent(`Votre demande : ${d.objet ?? s.service}`)}`}><Ico n="mail" /> E-mail</a>}
                  {gouv && fiche && <button className="lien" onClick={() => aller('membres', fiche.id)}>Fiche</button>}
                </div>
              </div>
            )}
          </section>

          {(paires.length > 0 || recherche.length > 0) && (
            <section className="panneau ad-pile ad-o2 ad-reponses">
              <h2 className="ad-h2">Ce que la famille a déjà dit</h2>
              <dl className="ad-rep-liste">
                {paires.map(([q, r]) => <div key={q}><dt>{q}</dt><dd>{r}</dd></div>)}
                {recherche.map(([q, r]) => <div key={q}><dt>{q}</dt><dd>{r}</dd></div>)}
              </dl>
              <p className="small" style={{ margin: 0 }}>Ne le redemandez pas : vérifiez seulement si besoin.</p>
            </section>
          )}

          {(d.recherche || estRechercheEmploi(d.service_id, d.motif)) && <ReseauMaison d={d} peutTraiter={peutTraiter} />}

          <section className="panneau ad-pile ad-o4">
            <h2 className="ad-h2">Suivi</h2>
            <div className="ad-qui"><div><b>Référent</b><span>{referent ? nomDe(referent) : 'Personne pour le moment'}</span></div></div>
            {peutTraiter ? <>
            <div className="ad-barre">
              {/* (coffre, vérification 3) quand quelqu'un suit déjà la demande, seule la direction du pôle la reprend (même règle en base) */}
              {d.referent_id !== moi.id && (!d.referent_id || dirigePole) && !['resolue', 'close'].includes(statut) && <button className="btn" onClick={() => maj({ referent_id: moi.id, ...(statut === 'nouvelle' ? { statut: 'prise_en_charge' } : {}) }, 'Vous êtes référent de cette demande.')}>Je m’en occupe</button>}
              {d.referent_id && d.referent_id !== moi.id && !dirigePole && <p className="muted" style={{ margin: 0 }}>{nomDe(d.referent_id)} suit cette demande : pour la reprendre, demandez à la direction du pôle de vous la confier.</p>}
              {peutAttribuer && <label className="champ"><span>Attribuer à…</span>
                <select className="input" value={choixRef ?? d.referent_id ?? ''} onChange={(e) => setChoixRef(e.target.value)}>
                  <option value="">Personne</option>
                  {equipe.map((m) => <option key={m.id} value={m.id}>{nomDe(m)}</option>)}
                </select></label>}
              {peutAttribuer && choixRef !== null && choixRef !== (d.referent_id ?? '') && <button className="btn o" onClick={attribuer}>Attribuer</button>}
            </div>
            <fieldset className="ad-fs"><legend className="lab">Statut</legend>
              <ol className="ad-statuts">
                {ORDRE.map((k, i) => (
                  <li key={k}>
                    <button type="button" className="puce-choix" aria-pressed={statut === k} onClick={() => changerStatut(k)}>
                      {i + 1}. {STATUTS_DEMANDE[k]}
                    </button>
                  </li>
                ))}
              </ol>
            </fieldset>
            <p className="small" style={{ margin: 0 }}>{AIDE_STATUTS}</p>
            {peutReorienter && <Reorienter demande={d.id} serviceActuel={d.service_id} fait={recharger} />}
            </> : <p className="muted">Vous suivez cette demande. La prise en charge revient au responsable, à l’adjoint et aux chargés de mission du pôle.</p>}
            {ok && <p className="succes" role="status">{ok}</p>}
            <p className="erreur" role="alert">{err}</p>
          </section>

          {peutTraiter && (
            <section className="panneau ad-pile ad-o4" aria-labelledby="t-pieces">
              <h2 id="t-pieces" className="ad-h2">Pièces</h2>
              <Pieces demande={d.id} equipe modifiable={voitPieces && !['resolue', 'close'].includes(d.statut)} natures={NATURES.map(([k]) => k)} sante={!!d.sante} recharge={coffreMaj} coffre={coffreAcces} nbCoffre={nbCoffre}
                suggestions={piecesDuMotif(guide ?? undefined, d.service_id, d.motif || d.objet).mode === 'aucune' ? [] : (ficheAide?.documents ?? []).filter((x) => !/garder pour soi|pas [àa] nous|ne jamais nous/i.test(x) && !pieceInterdite(x, { sante: !!d.sante })).slice(0, 8)}
                vide={voitPieces ? 'Aucune pièce. Si un papier manque, touchez « Demander une pièce » : la famille est prévenue.' : 'Aucune pièce ordinaire (CV, lettre, photo). Les pièces confidentielles sont au coffre, ci-dessous.'} />
            </section>
          )}

          {peutTraiter && (
            <div className="ad-o4"><Coffre demande={d.id} cote="equipe" surAcces={(a, n) => { setCoffreAcces(a); setNbCoffre(n); }} apresChangement={() => { setCoffreMaj((n) => n + 1); recharger(); chargerMsgs(); }}
              messages={msgs.map((m) => ({ id: m.id, libelle: `${m.interne ? 'Note' : 'Message'} de ${m.auteur_nom || 'la famille'}, ${fmtDate(m.created_at, { day: 'numeric', month: 'short' })} : ${String(m.contenu ?? '').slice(0, 50)}…` }))} /></div>
          )}

          {deuil && dossierDeuil && (
            <section className="panneau ad-pile ad-o4">
              <h2 className="ad-h2">Le dossier de deuil</h2>
              <p className="small" style={{ margin: 0 }}>Le parcours par étapes, le capitaine, les personnes à appeler, le calendrier, les caisses et l’avis à faire valider par la famille.</p>
              <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => aller('deuil', d.id)}>{dossierDeuil.id ? 'Ouvrir le dossier de deuil' : 'Ouvrir le dossier de deuil (première fois)'}</button>
            </section>)}

          {d.pour_personne_id && !mineur && (
            <section className="panneau ad-pile ad-o5">
              <h2 className="ad-h2">Rapport pour la famille</h2>
              <p className="small" style={{ margin: 0 }}>Cette demande est faite pour un proche. Après chaque visite, courses ou démarche, écrivez ce qui a été fait : ses enfants référents le lisent dans leur espace.</p>
              <EcrireRapport personneDepart={d.pour_personne_id} demande={d.id} />
            </section>
          )}

          {/* Parcours de réponse : prochaine étape, actions en un clic, réponse type, « Confirmer et envoyer » (absent si la base n'est pas à jour) */}
          {peutTraiter && !['resolue', 'close'].includes(d.statut) && <div className="ad-o5 pe-pleine"><ProchaineEtape demande={d.id} onEnvoye={() => { chargerMsgs(); recharger(); }} onCharge={setPanneau} /></div>}
          {/* L2b : « Inclus ou prestation ? » et passerelle vers l'avocate (pôle Juridique, jamais la santé) */}
          {peutTraiter && d.pole_id === 'juridique' && !d.sante && !['resolue', 'close'].includes(d.statut) && <div className="ad-o5"><InclusOuPrestation demande={d.id} prenom={prenomAuteur} inserer={inserer} fait={() => { chargerMsgs(); recharger(); }} /></div>}

          {/* L13 : courrier avec les services extérieurs (référent et direction du pôle ; rien si la base n'a pas L13) */}
          {voitPieces && <div className="ad-o5"><CourrierDossier demande={d.id} prenom={pourProche ? (prenomPour || undefined) : (prenomAuteur || undefined)} compact /></div>}

          <section className="panneau ad-pile ad-fil-zone ad-o5 ad-fil-avant">
            <h2 className="ad-h2">Échanges</h2>
            {!peutTraiter ? <p className="muted">Les échanges avec la famille sont réservés au responsable, à l’adjoint et aux chargés de mission du pôle.</p>
              : !msgs.length ? <p className="muted">Aucun message. Écrivez au membre pour lui dire que sa demande est prise en charge.</p> : (
              <ul className="ad-fil">
                {msgs.map((x) => (
                  <li key={x.id} className={`${x.interne ? 'interne' : ''} ${x.auteur_id === d.auteur_id ? 'membre' : 'equipe'}`}>
                    <span className="ad-fil-qui">{x.auteur_nom}{x.interne ? ' · note interne' : ''} · {fmtDate(x.created_at, { dateStyle: 'short', timeStyle: 'short' })}</span>
                    <p>{x.contenu}</p>
                  </li>
                ))}
              </ul>
            )}
            {peutTraiter && <>
            <div className="puces" role="group" aria-label="Type de message">
              <button type="button" className="puce-choix" aria-pressed={interne} onClick={() => setInterne(true)}>Note interne</button>
              <button type="button" className="puce-choix" aria-pressed={!interne} onClick={() => setInterne(false)}>Message à la famille{panneau ? ' (hors panneau)' : ''}</button>
            </div>
            <label className="champ"><span>{interne ? 'Note interne (invisible de la famille)' : `Message à ${prenomAuteur || 'la personne'}`}</span>
              <textarea ref={zoneMessage} className="input" value={texte} onChange={(e) => { setTexte(e.target.value); setErr(''); }} maxLength={4000} /></label>
            <AvisTexte texte={texte} equipe />
            <button className="btn" disabled={envoi || !texte.trim()} onClick={envoyer}>{envoi ? 'Envoi…' : interne ? 'Ajouter la note' : 'Envoyer à la famille'}</button>
            </>}
          </section>
        </div>
        {guide && (
          <aside className="panneau ad-aide ad-o3" aria-label="Fiche d’aide">
            <button type="button" className="ad-aide-bascule" aria-expanded={aideOuverte} aria-controls="ad-aide-corps" onClick={() => setAideOuverte((o) => !o)}>
              <Ico n="lampe" /><span><b>Fiche d’aide</b><em>{guide.motif} : quoi demander, où orienter</em></span><Ico n="suite" className="ad-aide-fleche" />
            </button>
            <h2 className="ad-h2 ad-aide-titre"><Ico n="lampe" /> Fiche d’aide</h2>
            <div id="ad-aide-corps" className="ad-aide-corps" data-ouvert={aideOuverte}>
              {ficheAide ? <FicheAide fiche={ficheAide} motif={guide.motif} prenom={prenomAuteur || undefined} inserer={peutTraiter ? inserer : undefined}
                dossier={ouvrirDossier ? { libelle: `Dossier de ${prenomDossier}`, ouvrir: ouvrirDossier } : undefined} pour={pourProche ? (prenomPour || 'un proche') : undefined}
                connus={connus} /> : <Chargement />}
              {peutModifierGuide && <button type="button" className="lien" onClick={() => aller('guides', guide.cle)}>Modifier ce guide</button>}
            </div>
          </aside>
        )}
        </div>
      )}
    </div>
  );
}


/** Réorienter une demande mal classée vers un autre service (reorienter_demande, BACKOFFICE_CONTRAT §3.7). */
function Reorienter({ demande, serviceActuel, fait }: { demande: string; serviceActuel?: string; fait: () => void | Promise<void> }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [services, setServices] = useState<R[]>([]);
  const [choix, setChoix] = useState('');
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => {
    if (!ouvert) return;
    sb.from('services').select('id,nom,confidentiel').order('ordre').then(({ data }) => {
      const lus = ((data as R[]) ?? []).length ? (data as R[]) : (SERVICES as R[]);
      setServices(lus.filter((x) => !x.confidentiel && x.id !== 'sante' && x.id !== 'rappel' && x.id !== serviceActuel));
    });
  }, [sb, ouvert, serviceActuel]);
  const valider = async () => {
    setErr(''); setOk('');
    const { error } = await sb.rpc('reorienter_demande', { p_demande: demande, p_service: choix });
    if (error) {
      setErr(error.code === 'PGRST202' || error.code === '42883' ? 'La réorientation arrive avec la mise à jour de la base.' : error.code === 'P0001' && error.message ? error.message : messageErreur(error));
      return;
    }
    setOuvert(false); setOk('Demande réorientée : le nouveau pôle et la famille sont prévenus.'); toast('Demande réorientée.'); await fait();
  };
  if (!ouvert) return <>{ok && <p className="succes" role="status">{ok}</p>}<button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Ce n’est pas pour ce pôle : réorienter</button></>;
  return (
    <form className="pc-form" onSubmit={(e) => { e.preventDefault(); if (choix) valider(); }}>
      <label className="champ"><span>Vers quel service ?</span>
        <select className="input" value={choix} onChange={(e) => setChoix(e.target.value)} required>
          <option value="">Choisir…</option>{services.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}</select></label>
      <p className="small" style={{ margin: 0 }}>Le référent est retiré, le nouveau pôle et la famille sont prévenus, le parcours repart de zéro. Une demande de santé ne se réoriente pas ; un pôle sans personne pour répondre est refusé.</p>
      <span className="em-actions"><button className="btn sm" disabled={!choix}>Réorienter</button>
        <button type="button" className="btn sm o" onClick={() => setOuvert(false)}>Annuler</button></span>
      {err && <p className="erreur" role="alert">{err}</p>}
    </form>
  );
}
