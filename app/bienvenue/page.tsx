'use client';
/* =====================================================================
   Entrer dans la maison — parcours guidé, une question par écran.
   Sauvegarde à chaque écran ; reprise là où l'on s'est arrêté.
   Écrit : profils (champs structurés), RPC signer_charte, ma_fiche_famille,
   modifier_personne, ajouter_parent / _conjoint / _enfant / _frere_soeur.
   N'écrit plus les anciens textes : pere, mere, conjoint, enfants, fratrie, langues, apport.
   ===================================================================== */
import { DejaDansLArbre, useChangementFamille } from '@/components/famille/Doublons';
import { AjouterProche, ConjointInscrit } from '@/components/famille/Proches';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DECALOGUE, ENGAGEMENT, RUPTURES } from '@/lib/charte';
import Signature from '@/components/Signature';
import CarteMembre from '@/components/CarteMembre';
import MesBesoins from '@/components/besoins/MesBesoins';
import MesTalents from '@/components/talents/MesTalents';
import { TALENTS } from '@/lib/talents';
import EnTete from '@/components/EnTete';
import ChoixVillage from '@/components/ChoixVillage';
import { ChampDepartement, ChampSuggestions, chercherVilles } from '@/components/saisie/Suggestions';
import Recherche, { noterSiHorsListe, proposerVillage, type Lieu } from '@/components/saisie/Recherche';
import ChoixLangues from '@/components/saisie/ChoixLangues';
import ChoixPays from '@/components/saisie/ChoixPays';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { paysProbable, telErreur } from '@/lib/telephone';
import { libParent, placerParents,
  APPORTS, Champ, DateTrois, DEPARTEMENTS_AUTRES, DEPARTEMENTS_IDF, DEPT_HORS_FRANCE, DISPONIBILITES, Fiche, FichePersonne, Personne, PICTOS,
  Puces, QUALITES_COUPLE, RolePersonne, TEXTE_PROCHES, Tuiles, ageDe, datesTexte, estMineurDate, messageErreur, neeTexte, nomComplet, nomDepartement, sbClient, useRefs,
  decedeTexte,
} from '@/components/famille/commun';
import '../espace.css';
import './bienvenue.css';
import { peutEtreSenior, useReglagesTarifs } from '@/lib/remise';
import { FORMULES, FORUM_DATE, finCarte } from '@/lib/donnees';
import { etatCarte, usePaiementEnLigne } from '@/lib/carte';
import Racines from '@/components/famille/Racines';

type Profil = Record<string, any>;
// Les mêmes questions qu'avant, regroupées en 10 écrans (au lieu de 23) pour un parcours plus court à vivre
const ETAPES = ['Bienvenue', 'La charte', 'Qui je suis', 'Mon lien', 'Ma famille', 'Ce que j’apporte', 'Mes choix', 'Ma carte'];
const ECRANS: { id: string; e: number }[] = [
  { id: 'accueil', e: 0 },
  { id: 'decalogue', e: 1 }, { id: 'signature', e: 1 },
  { id: 'moi', e: 2 },
  { id: 'lien', e: 3 },
  { id: 'parents', e: 4 }, { id: 'foyer', e: 4 },
  { id: 'apport', e: 5 }, { id: 'talents', e: 5 },
  { id: 'choix', e: 6 },
  { id: 'recap', e: 7 },
];
const IDX = (id: string) => Math.max(0, ECRANS.findIndex((x) => x.id === id));
const SIGNATURE = IDX('signature');
// Liens venant de l'espace (?etape=…) et anciens écrans gardés en reprise
const ALIAS: Record<string, string> = {
  charte: 'decalogue', engagement: 'signature', donnees: 'signature',
  nom: 'moi', naissance: 'moi', contact: 'moi', lieu: 'moi', metier: 'moi',
  village: 'lien', pere: 'parents', mere: 'parents', conjoint: 'foyer', enfants: 'foyer', fratrie: 'foyer',
  langues: 'apport', competences: 'apport', dispo: 'apport', participation: 'choix',
};
const normal = (id?: string | null) => (id ? (ALIAS[id] ?? id) : '');
const ROMAINS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const LIENS_TUILES = [
  { v: 'pere', t: 'Diémé par mon père', d: 'Je porte le nom par mon père', i: PICTOS.racines },
  { v: 'mere_asseumpoul', t: 'Diémé par ma mère', d: 'Assempoul : le nom me rattache par ma mère', i: PICTOS.branche },
  { v: 'mariage', t: 'Par le mariage', d: 'Mon conjoint est de la famille', i: PICTOS.anneaux },
  { v: 'ami', t: 'Ami de la maison', d: 'Un membre me présente', i: PICTOS.porte },
];

export default function Bienvenue() {
  const sb = sbClient();
  const router = useRouter();
  const refs = useRefs();
  const [p, setP] = useState<Profil | null>(null);
  const [email, setEmail] = useState('');
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [idx, setIdx] = useState(0);
  const [sens, setSens] = useState<1 | -1>(1);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [errG, setErrG] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [enregistre, setEnregistre] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [rgpd, setRgpd] = useState(false);
  const [sexe, setSexe] = useState('');
  const [registre, setRegistre] = useState(false);
  const [aide, setAide] = useState(false);
  const [form, setForm] = useState<{ role: RolePersonne; initial?: Personne | null; prefill?: { prenom?: string; nom?: string } } | null>(null);
  // Conjoint déjà membre (retours du 28/12, 3 h 54) : libre, en attente de sa confirmation, ou confirmé
  const [etatConjoint, setEtatConjoint] = useState<'libre' | 'attente' | 'confirme'>('libre');
  const [perdu, setPerdu] = useState(false);
  const [lecture, setLecture] = useState(false);
  // Saisie assistée : département déduit de la ville, parrain choisi dans la liste, lieu d'un village nouveau
  const [depOuvert, setDepOuvert] = useState(false);
  const [parrainChoisi, setParrainChoisi] = useState<{ id: string; texte: string } | null>(null);
  const [villages, setVillages] = useState<Record<'village' | 'village2', { id: number | null; lieu?: Lieu | null }>>({ village: { id: null }, village2: { id: null } });
  const metierInitial = useRef<string>('');
  // M3 : une fois renseignée, la date de naissance ne se change plus ici (la base refuse ; la maison corrige sur demande)
  const naissanceFigee = useRef(false);
  const [correction, setCorrection] = useState<'' | 'ouverte' | 'envoyee'>('');
  const [bonneDate, setBonneDate] = useState('');
  const corps = useRef<HTMLDivElement>(null);
  const onSig = useCallback((d: string | null) => setSig(d), []);
  const cle = p ? `dk-bienvenue-${p.id}` : '';

  const chargerFiche = useCallback(async () => {
    const { data, error } = await sb.rpc('ma_fiche_famille');
    if (!error && data) {
      const f = data as Fiche; setFiche(f);
      setSexe((s) => s || f.moi?.sexe || ''); setRegistre(f.moi?.visibilite === 'membres');
    }
  }, [sb]);

  // Un lien confirmé ailleurs (temps réel, retour sur l'écran) : la famille se recharge seule
  useChangementFamille(chargerFiche);

  /* ---------- Chargement et reprise ---------- */
  useEffect(() => {
    (async () => {
      const u = await sb.auth.getUser();
      if (!u.data.user) { router.replace('/connexion'); return; }
      const { data } = await sb.from('profils').select('*').eq('id', u.data.user.id).maybeSingle();
      if (!data) { setPerdu(true); return; }
      setP(data); setEmail(u.data.user?.email ?? data.email ?? ''); setRgpd(!!data.consentement_rgpd); metierInitial.current = String(data.metier ?? '').trim(); naissanceFigee.current = !!data.date_naissance;
      try { setAide(localStorage.getItem(`dk-aide-${data.id}`) === '1'); } catch { /* stockage indisponible */ }
      if (data.charte_signee_le) await chargerFiche();
      const qs = new URLSearchParams(location.search);
      let depart = 'accueil';
      let garde = '';
      try { garde = localStorage.getItem(`dk-bienvenue-${data.id}`) ?? ''; } catch { /* rien */ }
      if (!garde && data.etape_onboarding) garde = data.etape_onboarding;
      garde = normal(garde);
      const voulu = normal(qs.get('etape'));
      const existe = (id: string) => ECRANS.some((x) => x.id === id);
      if (!data.charte_signee_le) depart = garde && existe(garde) && IDX(garde) <= SIGNATURE ? garde : 'accueil';
      else if (voulu && existe(voulu)) depart = voulu;
      else if (qs.has('modifier')) depart = 'moi';
      else if (!data.fiche_complete) depart = garde && existe(garde) && IDX(garde) > SIGNATURE ? garde : 'moi';
      else if (!data.formule_souhaitee) depart = 'choix';
      else depart = 'recap';
      setIdx(IDX(depart));
    })();
  }, [sb, chargerFiche]);

  useEffect(() => {
    if (!cle) return;
    try { localStorage.setItem(cle, ECRANS[idx].id); } catch { /* rien */ }
    const t = setTimeout(() => { if (p?.charte_signee_le) sb.from('profils').update({ etape_onboarding: ECRANS[idx].id }).eq('id', p.id).then(() => {}); }, 800);
    return () => clearTimeout(t);
  }, [cle, idx]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setErrs({}); setErrG(''); setForm(null); setEnregistre(false); corps.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); }, [idx]);
  useEffect(() => () => { try { speechSynthesis.cancel(); } catch { /* rien */ } }, []);

  const maj = (k: string, v: any) => { setP((x) => ({ ...x, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); setEnregistre(false); };
  const ecran = ECRANS[idx].id;
  const etape = ECRANS[idx].e;
  const signe = !!p?.charte_signee_le;
  const mineur = estMineurDate(p?.date_naissance);
  const age = ageDe(p?.date_naissance);
  const { pct, ageSenior } = useReglagesTarifs();
  const seniorOk = peutEtreSenior(p?.date_naissance, ageSenior);
  // P59-2 : un membre qui a déjà eu une carte (active, expirée ou suspendue) n'est jamais traité comme un nouveau :
  // pas de « Vous rejoignez la maison », pas d'« Étape 7 sur 8 », pas de « Votre carte est prête » à côté d'une carte expirée.
  const ec = etatCarte(p);
  const ancienMembre = !!p && (!!p.carte_valide_jusquau || ec.etat !== 'jamais');
  const enLigne = usePaiementEnLigne();
  const ecransEtape = ECRANS.filter((x) => x.e === etape);
  const rang = ecransEtape.findIndex((x) => x.id === ecran);

  const aller = (n: number) => { setSens(n >= idx ? 1 : -1); setIdx(Math.min(Math.max(n, 0), ECRANS.length - 1)); };
  const suivant = () => aller(idx + 1);
  const retour = () => aller(idx - 1);
  const montrerErreurs = (e: Record<string, string>) => {
    setErrs(e);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.fa-en-erreur')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    return false;
  };
  const ecrire = async (champs: Profil) => {
    setEnvoi(true); setErrG('');
    const { error } = await sb.from('profils').update(champs).eq('id', p!.id);
    setEnvoi(false);
    if (error) { setErrG(messageErreur(error)); return false; }
    setP((x) => ({ ...x, ...champs })); setEnregistre(true);
    if (champs.date_naissance) naissanceFigee.current = true;
    return true;
  };

  /* ---------- Validation et enregistrement de chaque écran ---------- */
  const valider = async (): Promise<boolean> => {
    if (!p) return false;
    const t = (k: string) => String(p[k] ?? '').trim();
    switch (ecran) {
      case 'signature': {
        if (signe) return true;
        const e: Record<string, string> = {};
        if (!rgpd) e.rgpd = 'Cochez cette case pour continuer : sans elle, nous ne pouvons pas garder votre fiche.';
        if (!sig) e.sig = 'Votre signature est un peu courte. Recommencez en entier, comme sur un papier.';
        if (Object.keys(e).length) return montrerErreurs(e);
        if (!p.consentement_rgpd && !(await ecrire({ consentement_rgpd: true }))) return false;
        setEnvoi(true); setErrG('');
        const { error } = await sb.rpc('signer_charte', { signature: sig });
        if (error) { setEnvoi(false); setErrG(messageErreur(error)); return false; }
        const { data } = await sb.from('profils').select('*').eq('id', p!.id).single();
        setEnvoi(false);
        if (data) setP(data);
        await chargerFiche();
        return false; // on reste sur l'écran pour révéler le numéro de membre
      }
      case 'moi': {
        const e: Record<string, string> = {};
        if (!t('prenom')) e.prenom = 'Il nous manque votre prénom.';
        if (!t('nom')) e.nom = 'Il nous manque votre nom.';
        if (sexe !== 'F' && sexe !== 'M') e.sexe = 'Touchez « Une femme » ou « Un homme » : c’est ce qui fait « père » ou « mère » dans le fromager.';
        if (!p.date_naissance) e.date_naissance = 'Choisissez le jour, le mois et l’année.';
        else if (new Date(p.date_naissance) > new Date()) e.date_naissance = 'Cette date est dans le futur.';
        { const et = telErreur(t('telephone'), { requis: true, pays: paysProbable(p) }); if (et) e.telephone = t('telephone') ? et : 'Il nous manque votre numéro de téléphone.'; }
        if (!t('ville')) e.ville = 'Il nous manque votre ville. Écrivez-la ici.';
        if (p.departement === '99' && !t('pays')) e.pays = 'Dans quel pays vivez-vous ?';
        if (t('metier').length > 80) e.metier = 'Faites court : 80 caractères au plus.';
        if (Object.keys(e).length) return montrerErreurs(e);
        const nomEpouse = sexe === 'F' ? (t('nom_usage') || null) : (p.nom_usage ? null : undefined);
        if (!(await ecrire({
          prenom: t('prenom'), nom: t('nom'), ...(nomEpouse !== undefined ? { nom_usage: nomEpouse } : {}),
          date_naissance: p.date_naissance, telephone: t('telephone'),
          ville: t('ville'), departement: p.departement || null, pays: p.departement === '99' ? t('pays') : 'France',
          metier: t('metier') || null,
        }))) return false;
        // Métier hors de la liste des métiers : proposé au bureau (« Listes à enrichir »), sans rien bloquer
        if (t('metier') && t('metier') !== metierInitial.current) { noterSiHorsListe('metier', t('metier')); metierInitial.current = t('metier'); }
        if (fiche?.moi?.id && (sexe || '') !== (fiche.moi.sexe || '')) {
          const { error } = await sb.rpc('modifier_personne', { p_id: fiche.moi.id, p_donnees: { sexe } });
          if (error) { setErrG(messageErreur(error)); return false; }
          await chargerFiche();
        }
        return true;
      }
      case 'lien': {
        if (!p.lien) return montrerErreurs({ lien: 'Touchez la réponse qui vous correspond.' });
        if (p.lien === 'ami' && !t('parrain')) return montrerErreurs({ parrain: 'Un ami de la maison indique qui le présente.' });
        const v2 = t('village2');
        // Village nouveau avec son pays / sa région : proposé d'abord, pour que la fiche le retrouve avec le bon lieu
        for (const k of ['village', 'village2'] as const) {
          const v = villages[k];
          if (t(k) && !v.id && v.lieu) await proposerVillage(t(k), v.lieu);
        }
        const ok = await ecrire({
          lien: p.lien, parrain: p.lien === 'ami' ? t('parrain') : (t('parrain') || null),
          village: t('village') || null, village2: v2 || null, village2_type: v2 ? (p.village2_type || 'autre') : null,
        });
        // Parrain choisi dans la liste : la base écrit son nom complet (le navigateur n'a que l'initiale)
        if (ok && parrainChoisi && parrainChoisi.texte === t('parrain')) {
          const { data } = await sb.rpc('definir_parrain', { p_parrain: parrainChoisi.id });
          if (typeof data === 'string') setP((x) => ({ ...x, parrain: data }));
        }
        return ok;
      }
      case 'apport':
        return ecrire({
          langues_codes: p.langues_codes ?? [], competences_codes: p.competences_codes ?? [], competences: t('competences') || null,
          disponibilites_codes: p.disponibilites_codes ?? [], apport_codes: p.apport_codes ?? [],
        });
      case 'choix': {
        if (!p.formule_souhaitee) return montrerErreurs({ formule: 'Touchez la formule qui vous convient.' });
        if (p.formule_souhaitee === 'senior' && !peutEtreSenior(p.date_naissance, ageSenior)) return montrerErreurs({ formule: `La cotisation senior est proposée à partir de ${ageSenior} ans. Choisissez une autre formule, ou corrigez votre date de naissance.` });
        if (p.formule_souhaitee === 'senior' && !p.declare_senior) return montrerErreurs({ senior: `Cochez la déclaration « ${ageSenior} ans ou plus ».` });
        if (!(await ecrire({
          // Décision du président (28/12, 2 h 23) : tout adulte apparaît au répertoire (interne) ; on ne pose plus la question
          ...(age === null || age >= 18 ? { visible_annuaire: true } : {}), consentement_image: !!p.consentement_image, consentement_nouvelles: !!p.consentement_nouvelles,
          consentement_poles_le: p.consentement_poles_le ?? null,
          formule_souhaitee: p.formule_souhaitee, declare_senior: p.formule_souhaitee === 'senior', fiche_complete: true,
        }))) return false;
        if (fiche?.moi?.id && (fiche.moi.visibilite === 'membres') !== registre) {
          const { error } = await sb.rpc('modifier_personne', { p_id: fiche.moi.id, p_donnees: { visibilite: registre ? 'membres' : 'foyer' } });
          if (error) { setErrG(messageErreur(error)); return false; }
          await chargerFiche();
        }
        return true;
      }
      default:
        return true;
    }
  };
  const continuer = async () => { if (await valider()) suivant(); };

  const ecouter = () => {
    try {
      if (lecture) { speechSynthesis.cancel(); setLecture(false); return; }
      const u = new SpeechSynthesisUtterance(DECALOGUE.map(([a, b], k) => `${k + 1}. ${a} ${b}`).join(' '));
      u.lang = 'fr-FR'; u.rate = 0.92; u.onend = () => setLecture(false);
      speechSynthesis.cancel(); speechSynthesis.speak(u); setLecture(true);
    } catch { setLecture(false); }
  };
  const basculerAide = (v: boolean) => { setAide(v); try { localStorage.setItem(`dk-aide-${p!.id}`, v ? '1' : '0'); } catch { /* rien */ } };

  /* ---------- Pré-remplissage depuis les anciens textes de la fiche ---------- */
  const decoupeNom = (s?: string | null) => { const m = (s ?? '').trim().split(/\s+/); return m[0] ? { prenom: m[0], nom: m.slice(1).join(' ') } : undefined; };
  // Vague 5 : les parents par les liens (un parent sans sexe compte ; deux parents reliés = plus rien à ajouter)
  const plB = placerParents(fiche?.parents);
  const pere = plB.pere ?? (plB.complet ? plB.neutres[0] : undefined);
  const mere = plB.mere ?? (plB.complet ? plB.neutres[plB.pere ? 0 : 1] : undefined);
  const conjointsVisibles = useMemo(() => (fiche?.conjoints ?? []).filter((c) => c.niveau !== 'masque'), [fiche]);
  // coups_de_main : « Ce que je sais faire », étape facultative (enregistrée toute seule par MesTalents)
  const [nbTalents, setNbTalents] = useState(0);

  if (!p) return <><EnTete /><main className="w app-corps">{perdu ? (<div className="panneau" style={{ display: 'grid', gap: 12, maxWidth: 620 }}><h2>Votre fiche ne se charge pas</h2><p style={{ margin: 0 }}>Réessayez dans un instant. Si cela continue, écrivez à contactdiemekunda@gmail.com.</p><button className="btn" style={{ justifySelf: 'start' }} onClick={() => location.reload()}>Réessayer</button></div>) : <p className="muted" aria-live="polite">Chargement…</p>}</main></>;

  /* ---------- Barre du bas : retour + bouton principal ---------- */
  const familleEcran = ecran === 'parents' || ecran === 'foyer';
  const vide = (ecran === 'parents' && !plB.aUnParent)
    || (ecran === 'foyer' && etatConjoint !== 'attente' && !fiche?.conjoints.length && !fiche?.enfants.length && !fiche?.fratrie.length);
  const libelle = ecran === 'accueil' ? 'Commencer' : ecran === 'decalogue' ? 'J’ai lu, continuer'
    : ecran === 'signature' ? (signe ? 'Continuer' : 'J’accepte et je signe') : ecran === 'choix' ? 'Enregistrer mes choix'
      : (familleEcran && (vide || mineur)) || (ecran === 'talents' && !nbTalents) ? 'Je le ferai plus tard' : 'Continuer';
  const bloque = idx > SIGNATURE && !signe;

  const carteFamille = (x: Personne, role: RolePersonne, lib: string) => (
    <article className="fa-carte" key={x.id}>
      <span className="fa-role">{lib}</span>
      <b className="fa-nom">{x.niveau === 'masque' ? 'Fiche privée' : nomComplet(x) || '—'}{x.decede && <span className="fa-decede"> · {decedeTexte(x)}</span>}</b>
      {x.niveau !== 'masque' && neeTexte(x) && <span className="fa-nee">{neeTexte(x)}</span>}
      <span className="fa-detail">{[datesTexte(x), x.village].filter(Boolean).join(' · ')}</span>
      {x.modifiable !== false && !x.est_membre && x.niveau !== 'masque' && form?.initial?.id !== x.id && (
        <div className="fa-boutons"><button className="btn o sm" onClick={() => setForm({ role, initial: x })}>Modifier</button></div>)}
      {x.est_membre && <span className="pastille ok" style={{ justifySelf: 'start' }}>Membre</span>}
    </article>
  );
  const formulaire = (role: RolePersonne, prefill?: { prenom?: string; nom?: string }, toujours = false) => {
    const ouvert = form?.role === role || toujours;
    if (!ouvert) return null;
    const initial = form?.role === role ? form.initial : null;
    return (
      <FichePersonne key={`${role}-${initial?.id ?? 'n'}`} role={role} initial={initial} prefill={initial ? undefined : prefill}
        conjoints={conjointsVisibles} aPere={!!pere} aMere={!!mere} nomDefaut={p.nom ?? ''}
        libelleBouton={initial ? 'Enregistrer' : (role === 'pere' || role === 'mere') ? `Enregistrer ${role === 'pere' ? 'mon père' : 'ma mère'}` : 'Ajouter'}
        onAnnuler={form ? () => setForm(null) : undefined}
        onFini={async () => {
          await chargerFiche(); setForm(null); setEnregistre(true);
        }} />
    );
  };
  const mineurFamille = mineur && (
    <div className="panneau"><p style={{ margin: 0 }}>Vous avez moins de 18 ans : c’est votre parent qui ajoute la famille depuis son espace. Passez simplement cette étape.</p></div>);

  return (
    <>
      <EnTete prenom={p.prenom} />
      <main className="w app-corps bv">
        {aide && (
          <div className="bv-aide" role="note">{PICTOS.maison}
            <p><b>Vous aidez un proche.</b> Il est assis à côté de vous : lisez-lui chaque question et remplissez avec lui. C’est lui qui signe la charte avec son doigt. Ce compte est le sien.
              {' '}<button className="lien" onClick={() => basculerAide(false)}>Je remplis pour moi</button></p>
          </div>)}

        <nav aria-label="Étapes de l’inscription">
          <ol className="etapes bv-etapes">
            {ETAPES.map((nom, k) => {
              const premier = ECRANS.findIndex((x) => x.e === k);
              const accessible = k !== etape && (premier <= SIGNATURE || signe) && (k < etape || (signe && !!p.fiche_complete));
              return (
                <li key={nom} className={k < etape ? 'fait' : k === etape ? 'ici' : ''}>
                  {accessible ? <button type="button" onClick={() => aller(premier)} aria-label={`Revenir à l’étape ${k + 1} : ${nom}`}><span>{nom}</span></button>
                    : <span aria-current={k === etape ? 'step' : undefined}>{nom}</span>}
                </li>);
            })}
          </ol>
          <p className="bv-ou">{ancienMembre && p.fiche_complete
            ? <><b>Ma fiche</b> · {ETAPES[etape]}</>
            : <><b>Étape {etape + 1} sur {ETAPES.length}</b> · {ETAPES[etape]}{ecransEtape.length > 1 && ` · question ${rang + 1} sur ${ecransEtape.length}`}</>}</p>
        </nav>

        <div ref={corps} tabIndex={-1} key={ecran} className={`bv-ecran ${sens > 0 ? 'avance' : 'recule'}`} aria-live="polite">

          {/* ===== 1. Bienvenue ===== */}
          {ecran === 'accueil' && (<>
            <h1 className="bv-titre">Kasuumay, bienvenue dans la maison</h1>
            <p className="bv-lead">Quatre temps, une dizaine de minutes. Tout est enregistré au fur et à mesure : vous pouvez vous arrêter et reprendre plus tard.</p>
            <div className="bv-minute panneau">
              <p className="lab">La maison en 1 minute</p>
              <div className="bv-minute-grille">
                <div><b>Qui sommes-nous ?</b><p>L’organisation familiale des Diémé et de leurs amis, en France et en Casamance. « Kunda », en joola, c’est la maison : les gens qui la tiennent debout.</p></div>
                <div><b>Pourquoi nous organiser ?</b><p>Nos parents vieillissent, nos enfants grandissent loin du village. Ensemble, nous nous entraidons, nous transmettons et nous bâtissons.</p></div>
                <div><b>Qui la fait vivre ?</b><p>Un gouvernement élu, huit pôles avec chacun son responsable de pôle, des intervenants, des bénévoles et les jeunes de la relève.</p></div>
                <div><b>Ce que nous ne sommes pas</b><p>Nous ne remplaçons ni l’avocat, ni le notaire, ni l’assistante sociale. Nous informons, orientons, mettons en relation et accompagnons.</p></div>
              </div>
            </div>
            <ol className="bv-suite">
              <li><span>1</span><div><b>Je signe la charte</b><p>Je lis ou j’écoute le Décalogue, puis je signe avec le doigt. Je reçois mon numéro de membre.</p></div></li>
              <li><span>2</span><div><b>Je me présente</b><p>Qui je suis, mon lien avec la maison, mon village.</p></div></li>
              <li><span>3</span><div><b>Je présente ma famille</b><p>Mes parents, mon foyer. Presque tout se fait en touchant des cases, et je peux compléter plus tard.</p></div></li>
              <li><span>4</span><div><b>Je reçois ma carte</b><p>Elle s’active quand mes 30 € sont réglés : en espèces au forum, ou en ligne dès que le paiement sera ouvert. Rien à payer aujourd’hui.</p></div></li>
            </ol>
            <div className="bv-pour-qui">
              <p className="lab">Qui remplit ?</p>
              <Tuiles label="Qui remplit le parcours" valeur={aide ? 'proche' : 'moi'} onChange={(v) => basculerAide(v === 'proche')}
                options={[{ v: 'moi', t: 'Je remplis pour moi', i: PICTOS.maison },
                  { v: 'proche', t: 'J’aide un proche', d: 'Il est assis à côté de moi, sur son compte. Je lis les questions avec lui.', i: PICTOS.calebasse }]} />
            </div>
          </>)}

          {/* ===== 2. La charte ===== */}
          {ecran === 'decalogue' && (<>
            <h1 className="bv-titre">Dix phrases pour vivre ensemble</h1>
            <p className="bv-lead">Nous les lisons à voix haute à chaque assemblée. Prenez le temps, ou touchez « Écouter ».</p>
            <button type="button" className="btn o bv-ecouter" onClick={ecouter} aria-pressed={lecture}>{PICTOS.ecouter}{lecture ? 'Arrêter la lecture' : 'Écouter le Décalogue'}</button>
            <ol className="bv-decalogue">
              {DECALOGUE.map(([a, b], k) => <li key={a} style={{ ['--i' as any]: k }}><span aria-hidden="true">{ROMAINS[k]}</span><div><b>{a}</b><p>{b}</p></div></li>)}
            </ol>
          </>)}
          {ecran === 'signature' && (signe ? (
            <div className="bv-signee">
              <div className="bv-tampon" aria-hidden="true"><img src="/img/monogramme-192.webp" alt="" /></div>
              <h1 className="bv-titre">Bienvenue dans la maison{p.prenom ? `, ${p.prenom}` : ''}</h1>
              <p className="bv-lead">Votre numéro de membre :</p>
              <p className="bv-numero">{String(p.numero_membre ?? '').split('').map((c, k) => <span key={k} style={{ ['--i' as any]: k }}>{c}</span>)}</p>
              <p className="muted">Gardez-le, c’est le vôtre pour toujours. Charte signée le {new Date(p.charte_signee_le).toLocaleDateString('fr-FR', { dateStyle: 'long' })}.</p>
            </div>
          ) : (<>
            <h1 className="bv-titre">Je m’engage et je signe</h1>
            <blockquote className="bv-engagement">{ENGAGEMENT}</blockquote>
            <details className="panneau bv-replie"><summary>Ce qui met fin à l’appartenance</summary><ul className="bv-ruptures">{RUPTURES.map((r) => <li key={r}>{r}</li>)}</ul></details>
            <details className="panneau bv-replie"><summary>Vos informations sont en sécurité</summary>
              <p style={{ marginTop: 8 }}>Elles servent à vous accueillir et à vous accompagner. Elles ne sont jamais vendues ni transmises. Vous les modifiez depuis votre espace, et vous pouvez les faire supprimer sur simple demande par e-mail. <a className="lien" href="/mentions-legales" target="_blank">Tout savoir</a></p>
              <ul className="bv-points">
                <li>Votre téléphone, votre e-mail et votre date de naissance ne sont jamais montrés aux autres membres.</li>
                <li>Ce que vous dites de vos proches reste dans votre foyer, sauf si vous choisissez de le montrer, avec leur accord.</li>
                <li>Aucune question sur la religion, la nationalité ou la situation administrative.</li>
              </ul>
            </details>
            <Champ id="rgpd" label="Mon accord" erreur={errs.rgpd}>
              <label className="coche bv-coche-forte"><input type="checkbox" checked={rgpd} onChange={(e) => { setRgpd(e.target.checked); setErrs((x) => ({ ...x, rgpd: '' })); }} />
                <span>J’accepte que Diémé Kunda conserve les informations de ma fiche pour gérer mon adhésion et m’accompagner.</span></label>
            </Champ>
            {aide && <p className="fa-note">{PICTOS.maison}<span>Tendez le téléphone à votre proche : c’est lui qui signe.</span></p>}
            <Champ id="sig" label="Ma signature, avec le doigt, comme sur un papier" erreur={errs.sig}><div className="bv-signature"><Signature onChange={(d) => { onSig(d); setErrs((x) => ({ ...x, sig: '' })); }} /></div></Champ>
          </>))}

          {/* ===== 3. Qui je suis ===== */}
          {ecran === 'moi' && (<>
            <h1 className="bv-titre">Faisons connaissance</h1>
            <p className="bv-lead">Tout sur un seul écran. Nous avons déjà rempli ce que nous savions : vérifiez et complétez.</p>
            <h2 className="bv-sous">Mon nom</h2>
            <div className="grille2">
              <Champ id="prenom" label="Prénom" erreur={errs.prenom}><input className="input" aria-labelledby="prenom-l" autoComplete="given-name" value={p.prenom ?? ''} aria-invalid={!!errs.prenom || undefined} onChange={(e) => maj('prenom', e.target.value)} /></Champ>
              <Champ id="nom" label={sexe === 'F' ? 'Nom de naissance (jeune fille)' : 'Nom'} erreur={errs.nom}><input className="input" aria-labelledby="nom-l" autoComplete="family-name" value={p.nom ?? ''} aria-invalid={!!errs.nom || undefined} onChange={(e) => maj('nom', e.target.value)} /></Champ>
            </div>
            {/* Décision du président (30/12) : « Homme » ou « Femme », obligatoire ; plus de « Je préfère ne pas répondre » */}
            <Champ id="sexe" label="Je suis" erreur={errs.sexe} aide="Pour le fromager de la famille : « père » ou « mère », « fils » ou « fille ».">
              <Tuiles petites label="Je suis" valeur={sexe} onChange={(v) => { setSexe(v); setEnregistre(false); setErrs((x) => ({ ...x, sexe: '' })); }}
                options={[{ v: 'F', t: 'Une femme' }, { v: 'M', t: 'Un homme' }]} />
            </Champ>
            {sexe === 'F' && (
              <Champ id="nom_usage" label="Nom d’épouse (si vous êtes mariée)" facultatif aide="Votre nom de naissance reste votre nom dans la maison : il dit votre famille.">
                <input className="input" maxLength={80} value={p.nom_usage ?? ''} onChange={(e) => maj('nom_usage', e.target.value)} />
              </Champ>)}
            <h2 className="bv-sous">Ma naissance</h2>
            <p className="small bv-pourquoi">Pour vous proposer les bonnes activités, et la cotisation senior à partir de {ageSenior} ans. Jamais montrée aux autres membres.</p>
            <Champ id="date_naissance" label="Je suis né(e) le" erreur={errs.date_naissance}>
              {naissanceFigee.current && p.date_naissance
                ? <div style={{ display: 'grid', gap: 8 }}>
                    <p style={{ margin: 0 }}><b>{new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${String(p.date_naissance).slice(0, 10)}T12:00:00Z`))}</b><br />
                      <span className="small">Déjà enregistrée : elle ne se change plus ici. Une erreur ? La maison la corrige sur demande, avec une pièce si besoin.</span></p>
                    {correction === 'envoyee' ? <p className="succes small" role="status" style={{ margin: 0 }}>Demande envoyée : la maison vous recontacte et corrige votre fiche.</p>
                      : correction === 'ouverte' ? (
                        <div style={{ display: 'grid', gap: 6 }}>
                          <label className="champ"><span>La bonne date (facultatif)</span><input className="input" value={bonneDate} maxLength={40} placeholder="ex. 12 mars 1961" onChange={(e) => setBonneDate(e.target.value)} /></label>
                          <button type="button" className="btn o" style={{ justifySelf: 'start' }} onClick={async () => {
                            const { error } = await sb.from('demandes').insert({ service_id: 'adhesion', objet: 'Corriger ma date de naissance', motif: 'Corriger ma date de naissance',
                              description: `Merci de corriger ma date de naissance.${bonneDate.trim() ? ` La bonne date : ${bonneDate.trim()}.` : ''}` });
                            if (error) { setErrG(messageErreur(error)); return; }
                            setCorrection('envoyee');
                          }}>Envoyer la demande</button>
                        </div>)
                      : <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => setCorrection('ouverte')}>Demander une correction</button>}
                  </div>
                : <DateTrois valeur={p.date_naissance} onChange={(v) => maj('date_naissance', v || null)} invalide={!!errs.date_naissance} label="Date de naissance" />}
            </Champ>
            <h2 className="bv-sous">Me joindre</h2>
            <Champ label="Vous êtes connecté avec"><p className="bv-email">{email || '—'}</p></Champ>
            <Champ id="telephone" label="Mon téléphone" erreur={errs.telephone} aide="Pas en France ? Touchez +33 et choisissez votre pays (Belgique, Sénégal…).">
              <ChampTelephone id="telephone-saisie" labelledBy="telephone-l" describedBy={errs.telephone ? 'telephone-e' : undefined} valeur={p.telephone} invalide={!!errs.telephone}
                paysDefaut={paysProbable(p)} onChange={(v) => maj('telephone', v)} />
            </Champ>
            <h2 className="bv-sous">Où je vis</h2>
            <p className="small bv-pourquoi">Pour les visites, les permanences et les sorties près de chez vous.</p>
            <Champ id="ville" label="Ma ville" erreur={errs.ville}>
              <ChampSuggestions id="ville-saisie" valeur={p.ville ?? ''} autoComplete="address-level2" placeholder="Tapez votre ville ou votre code postal" invalide={!!errs.ville}
                onChange={(v) => maj('ville', v)} chercher={chercherVilles} onChoisir={(s) => { if (s.donnees?.departement) { maj('departement', s.donnees.departement); setDepOuvert(false); } }} />
              <small>En choisissant votre ville dans la liste, le département se remplit tout seul.</small>
            </Champ>
            {p.departement && !depOuvert ? (
              <Champ label="Mon département">
                <p className="sa-ligne" style={{ margin: 0 }}><b>{p.departement === DEPT_HORS_FRANCE[0] ? DEPT_HORS_FRANCE[1] : `${p.departement} · ${nomDepartement(p.departement)}`}</b>
                  <button type="button" className="lien" onClick={() => setDepOuvert(true)}>Modifier</button></p>
              </Champ>
            ) : (
              <Champ label="Mon département" facultatif>
                <Puces multiple={false} label="Département en Île-de-France" valeur={[...DEPARTEMENTS_IDF, DEPT_HORS_FRANCE].some(([c]) => c === p.departement) ? p.departement : ''} onChange={(v) => maj('departement', v || null)}
                  options={[...DEPARTEMENTS_IDF.map(([c, n]) => [c, `${c} · ${n}`] as [string, string]), [DEPT_HORS_FRANCE[0], DEPT_HORS_FRANCE[1]]]} />
                <ChampDepartement code={[...DEPARTEMENTS_IDF, DEPT_HORS_FRANCE].some(([c]) => c === p.departement) ? '' : (p.departement ?? '')} onChange={(c) => maj('departement', c || null)}
                  label="Un autre département" placeholder={`Un autre département : tapez 13, Nord, Gironde… (${DEPARTEMENTS_AUTRES.length} au choix)`} />
              </Champ>)}
            {p.departement === '99' && (
              <Champ id="pays" label="Le pays où je vis" erreur={errs.pays}>
                <ChoixPays label="Le pays où je vis" valeur={p.pays === 'France' ? '' : (p.pays ?? '')} onChange={(v) => maj('pays', v)} exclure={['France']}
                  enTete={['Sénégal', 'Gambie', 'Guinée-Bissau', 'Mali', 'Belgique', 'Espagne']} />
              </Champ>)}
            <h2 className="bv-sous">Mon métier</h2>
            <Champ id="metier" label="Mon métier" facultatif erreur={errs.metier} aide="Montré aux membres dans le répertoire de la maison (jamais sur le site public).">
              <Recherche type="metier" id="metier-saisie" label="Mon métier" valeur={p.metier ?? ''} maxLength={80} invalide={!!errs.metier}
                placeholder="Par exemple : électricien, infirmière, retraitée" onChange={(v) => maj('metier', v)} />
            </Champ>
          </>)}

          {/* ===== 4. Mon lien ===== */}
          {ecran === 'lien' && (<>
            <h1 className="bv-titre">Comment êtes-vous lié à la maison ?</h1>
            <p className="bv-lead">Cela nous aide à vous placer dans le registre des familles.</p>
            <Champ id="lien" label="Mon lien" erreur={errs.lien}>
              <Tuiles label="Mon lien avec la maison" valeur={p.lien} onChange={(v) => maj('lien', v)} options={LIENS_TUILES} />
            </Champ>
            {p.lien === 'ami' && (
              <Champ id="parrain" label="Qui vous présente ?" erreur={errs.parrain} aide="Tapez son prénom et son nom : les membres du répertoire s’affichent. Vous pouvez aussi écrire son numéro de membre (DK-…).">
                <Recherche type="parrain" id="parrain-saisie" label="Qui vous présente ?" valeur={p.parrain ?? ''} invalide={!!errs.parrain} maxLength={120}
                  indice="Pas dans la liste ? Écrivez son nom ou son numéro : le bureau retrouvera la personne."
                  onChange={(v) => { maj('parrain', v); if (parrainChoisi && v !== parrainChoisi.texte) setParrainChoisi(null); }}
                  onChoisir={(s) => { if (s.donnees?.id) setParrainChoisi({ id: s.donnees.id, texte: s.valeur }); }} />
              </Champ>)}
            {p.lien === 'mariage' && signe && !mineur && (
              <ConjointInscrit titre="Votre conjoint est-il déjà membre ?" onEtat={setEtatConjoint}
                onVillage={(v) => { if (!String(p.village ?? '').trim()) maj('village', v); }}
                onPasInscrit={() => { /* il sera ajouté à l'étape « Ma famille » */ }} />)}
            <h2 className="bv-sous">{p.lien === 'mariage' ? 'Le village de votre conjoint' : 'Mon village d’origine'}</h2>
            <p className="small bv-pourquoi">{p.lien === 'mariage'
              ? 'Vous êtes rattaché(e) à la maison par votre conjoint : son village suffit. Votre propre village peut aller juste en dessous.'
              : 'Celui de votre père, ou celui auquel vous vous rattachez. Le registre joola est d’abord une affaire de villages.'}</p>
            <ChoixVillage valeur={p.village ?? ''} onChange={(nom, id, lieu) => { maj('village', nom); setVillages((x) => ({ ...x, village: { id, lieu } })); }}
              aide="Tapez les premières lettres. S’il n’est pas dans la liste, gardez ce que vous avez écrit : le bureau le vérifiera." />
            <ChoixVillage valeur={p.village2 ?? ''} onChange={(nom, id, lieu) => { maj('village2', nom); setVillages((x) => ({ ...x, village2: { id, lieu } })); }} label="Un village complémentaire (facultatif)"
              aide={sexe === 'F' || p.lien === 'mariage' ? `Par exemple le village de votre mère, ou votre village d’origine si vous êtes entré${sexe === 'F' ? 'e' : sexe === 'M' ? '' : '(e)'} dans la famille par le mariage.` : 'Par exemple le village de votre mère.'} />
            {!!String(p.village2 ?? '').trim() && (
              <Champ label="Ce village est">
                <Tuiles petites label="Type du village complémentaire" valeur={p.village2_type ?? ''} onChange={(v) => maj('village2_type', p.village2_type === v ? null : v)}
                  options={[{ v: 'maternel', t: 'Celui de ma mère' }, ...(sexe === 'F' || p.lien === 'mariage' ? [{ v: 'origine', t: 'Mon village d’origine' }] : []), { v: 'autre', t: 'Autre' }]} />
              </Champ>)}
          </>)}

          {/* ===== 5. Mes parents ===== */}
          {ecran === 'parents' && (<>
            <h1 className="bv-titre">Vos parents</h1>
            {p.lien === 'mariage' ? (
              <p className="bv-lead">Vous êtes rattaché(e) à la maison par votre conjoint : cette étape n’est pas obligatoire pour terminer. Mais votre arbre à vous compte aussi : vos parents, vos frères et vos sœurs ont leur place dans votre fromager, même s’ils ne sont pas de la famille Diémé. Ajoutez-les maintenant ou plus tard.</p>
            ) : (
              <p className="bv-lead">Pour vous retrouver dans le registre et le fromager de la famille. S’ils sont déjà membres, cochez la case et tapez leur prénom et leur nom : nous les retrouvons parmi les membres.</p>)}
            {!mineur && <DejaDansLArbre onRelie={chargerFiche} />}
            {/* Vérification S2 : un parent sans « homme » ou « femme » est montré tel quel (« Mon parent ») ; on ne propose jamais un 2e père */}
            {!mineurFamille && plB.neutres.length > 0 && (
              <section className="bv-bloc">
                <h2 className="bv-sous">Mes parents</h2>
                <div className="fa-grille">{plB.tous.map((x) => carteFamille(x, x.sexe === 'F' ? 'mere' : 'pere', libParent(x)))}</div>
                {!plB.complet && (form?.role === 'pere'
                  ? <AjouterProche depuis={null} dansFeuille={false} onFini={async () => { await chargerFiche(); setEnregistre(true); }} onFermer={() => { setForm(null); chargerFiche(); }} />
                  : !form && <button className="fa-ajout bv-ajout" onClick={() => setForm({ role: 'pere' })}>{PICTOS.plus}J’ajoute mon autre parent</button>)}
              </section>)}
            {mineurFamille || plB.neutres.length > 0 || (['pere', 'mere'] as const).map((role) => {
              const x = role === 'pere' ? pere : mere;
              const ancien = role === 'pere' ? p.pere : p.mere;
              return (
                <section key={role} className="bv-bloc">
                  <h2 className="bv-sous">{role === 'pere' ? 'Mon père' : 'Ma mère'}</h2>
                  {x ? (<div className="fa-grille">{carteFamille(x, role, role === 'pere' ? 'Mon père' : 'Ma mère')}</div>) : null}
                  {/* Vague 5 : un seul formulaire pour AJOUTER un parent (celui de « Ajouter un proche », sans village prérempli) ; l'ancien sert à modifier */}
                  {form?.role === role ? (x || form.initial ? formulaire(role)
                    : <AjouterProche depuis={null} lien={role} dansFeuille={false} prefill={decoupeNom(ancien)}
                        onFini={async () => { await chargerFiche(); setEnregistre(true); }} onFermer={() => { setForm(null); chargerFiche(); }} />)
                    : !x && !form && <button className="fa-ajout bv-ajout" onClick={() => setForm({ role })}>{PICTOS.plus}{role === 'pere' ? 'J’ajoute mon père' : 'J’ajoute ma mère'}</button>}
                  {!x && ancien && <p className="small">Vous aviez noté : « {ancien} ». Nous l’avons repris, vérifiez.</p>}
                </section>);
            })}
            {!mineur && <p className="fa-note">{PICTOS.lettre}<span>{TEXTE_PROCHES}</span></p>}
            {/* « Mes racines » (décision du président, 30/12) : facultatif, modifiable ensuite dans « Moi » */}
            {!mineur && fiche?.moi?.id && <section className="bv-bloc"><h2 className="bv-sous">Mes racines <small className="muted">(facultatif)</small></h2>
              <Racines personneId={null} moi titre={false} /></section>}
          </>)}

          {/* ===== 6. Mon foyer ===== */}
          {ecran === 'foyer' && (<>
            <h1 className="bv-titre">Votre foyer</h1>
            <p className="bv-lead">Votre conjoint, vos enfants, vos frères et sœurs. Ajoutez-les un par un ; ce que vous ne savez pas, vous le complèterez plus tard.</p>
            {mineurFamille || (<>
            <h2 className="bv-sous">Mon conjoint</h2>
            <>
              {!!fiche?.conjoints.length && <div className="fa-grille">{fiche.conjoints.map((c) => carteFamille(c, 'conjoint', `${c.sexe === 'F' ? 'Conjointe' : 'Conjoint'}${c.qualite ? ` · ${QUALITES_COUPLE[c.qualite]?.toLowerCase()}` : ''}`))}</div>}
              {form?.role !== 'conjoint' && (
                <ConjointInscrit onEtat={setEtatConjoint} onPasInscrit={(saisie) => { const [pr, ...r] = saisie.trim().split(/\s+/); setForm({ role: 'conjoint', prefill: { prenom: pr ?? '', nom: r.join(' ') } }); }} />)}
              {form?.role === 'conjoint' ? formulaire('conjoint', form.prefill ?? decoupeNom(p.conjoint))
                : !form && etatConjoint === 'libre' && <button className="fa-ajout bv-ajout" onClick={() => setForm({ role: 'conjoint' })}>{PICTOS.anneaux}{fiche?.conjoints.length ? 'Ajouter un autre conjoint' : 'Mon conjoint n’est pas membre : je l’ajoute'}</button>}
              {!fiche?.conjoints.length && p.conjoint && <p className="small">Vous aviez noté : « {p.conjoint} ».</p>}
            </>
            <h2 className="bv-sous">Mes enfants</h2>
            <p className="small bv-pourquoi">Les enfants mineurs sont couverts par votre carte et profitent de vos prix réduits.</p>
            <>
              {!!fiche?.enfants.length && <div className="fa-grille">{fiche.enfants.map((e) => carteFamille(e, 'enfant', `${e.sexe === 'F' ? 'Fille' : e.sexe === 'M' ? 'Fils' : 'Enfant'}`))}</div>}
              {form?.role === 'enfant' ? formulaire('enfant') : !form && <button className="fa-ajout bv-ajout" onClick={() => setForm({ role: 'enfant' })}>{PICTOS.plus}{fiche?.enfants.length ? 'Ajouter un autre enfant' : 'Ajouter un enfant'}</button>}
              {!fiche?.enfants.length && p.enfants && <p className="small">Vous aviez noté : « {p.enfants} ».</p>}
            </>
            <h2 className="bv-sous">Mes frères et sœurs</h2>
            {(!plB.aUnParent ? (
              <div className="panneau"><p style={{ margin: 0 }}>La fratrie se rattache à vos parents. Renseignez d’abord votre père ou votre mère.</p>
                <button className="lien" onClick={() => aller(IDX('parents'))}>Revenir à mes parents</button></div>
            ) : (<>
              {!!fiche?.fratrie.length && <div className="fa-grille">{fiche.fratrie.map((s) => carteFamille(s, 'fratrie', `${s.sexe === 'F' ? 'Sœur' : s.sexe === 'M' ? 'Frère' : 'Frère ou sœur'}${s.demi ? ' (demi)' : ''}`))}</div>}
              {form?.role === 'fratrie' ? formulaire('fratrie') : !form && <button className="fa-ajout bv-ajout" onClick={() => setForm({ role: 'fratrie' })}>{PICTOS.plus}Ajouter un frère ou une sœur</button>}
              {!fiche?.fratrie.length && p.fratrie && <p className="small">Vous aviez noté : « {p.fratrie} ».</p>}
            </>))}
            </>)}
          </>)}

          {/* ===== Allô Cousin : ce que je sais faire (coups_de_main, facultatif, modifiable ensuite dans la rubrique « Allô Cousin ») ===== */}
          {ecran === 'talents' && (<>
            <h1 className="bv-titre">{TALENTS.titre} : ce que je sais faire</h1>
            <p className="bv-lead">Bricoler, faire des plats, garder des enfants, aider aux devoirs… Touchez ce que vous savez faire : la famille pourra vous solliciter. Rien n’est obligatoire, vous pourrez changer plus tard dans « {TALENTS.titre} ».</p>
            <MesTalents inscription onNombre={setNbTalents} />
          </>)}

          {/* ===== 7. Ce que j'apporte ===== */}
          {ecran === 'apport' && (<>
            <h1 className="bv-titre">Ce que vous apportez à la maison</h1>
            <p className="bv-lead">Vos langues, vos savoir-faire, votre temps. On touche des cases, rien n’est obligatoire.</p>
            <h2 className="bv-sous">Les langues que je parle</h2>
            <p className="small bv-pourquoi">Pour les cours de joola et pour accompagner nos anciens dans leur langue.</p>
            <ChoixLangues valeur={p.langues_codes ?? []} onChange={(v) => maj('langues_codes', v)} />
            {p.langues && !(p.langues_codes ?? []).length && <p className="small">Vous aviez noté : « {p.langues} ».</p>}
            <h2 className="bv-sous">Mes compétences</h2>
            {[...new Set(refs.competences.map((c) => c.categorie))].map((cat) => (
              <Champ key={cat} label={cat}>
                <Puces label={cat} valeur={p.competences_codes ?? []} onChange={(v) => maj('competences_codes', v)}
                  options={refs.competences.filter((c) => c.categorie === cat).map((c) => [c.code, c.libelle])} />
              </Champ>))}
            <Champ label="Des précisions" facultatif>
              <textarea className="input" value={p.competences ?? ''} onChange={(e) => maj('competences', e.target.value)} placeholder="Par exemple : je fais les déclarations d’impôts, je répare les téléphones" />
            </Champ>
            <h2 className="bv-sous">Ce que je peux apporter</h2>
            <Champ label="Je peux apporter">
              <Tuiles petites multiple label="Ce que je peux apporter" valeur={p.apport_codes ?? []} onChange={(v) => maj('apport_codes', v)}
                options={APPORTS.map(([v, t, d]) => ({ v, t, d }))} />
            </Champ>
            <Champ label="Je suis plutôt disponible">
              <Puces label="Disponibilités" valeur={p.disponibilites_codes ?? []} onChange={(v) => maj('disponibilites_codes', v)} options={DISPONIBILITES} />
            </Champ>
          </>)}
          {ecran === 'choix' && (<>
            <h1 className="bv-titre">Vos choix et votre formule</h1>
            <p className="bv-lead">Pour les photos, les nouvelles et les pôles, rien n’est activé sans votre accord. Vous pouvez changer d’avis à tout moment.</p>
            <div className="panneau" role="note" style={{ display: 'grid', gap: 6, margin: '0 0 18px' }}>
              <b>{ancienMembre ? 'Vous êtes déjà membre de la maison' : age !== null && age < 18 ? 'Votre famille est prévenue de votre arrivée' : 'Vous rejoignez la maison'}</b>
              <p style={{ margin: 0 }}>{ancienMembre
                ? 'Votre arrivée a été annoncée à votre inscription : rien n’est annoncé de nouveau. Ici, vous changez seulement vos choix de partage et votre formule.'
                : age !== null && age < 18
                ? 'Votre arrivée est annoncée à votre famille seulement. Les mineurs n’apparaissent pas dans le répertoire.'
                : `Comme chaque membre adulte, vous apparaissez dans le répertoire de la maison et les membres sont prévenus : « ${p.prenom || 'Vous'} a rejoint la maison ». Seuls les membres le voient, jamais le site public. Votre téléphone et votre e-mail restent cachés : vous pourrez choisir de les montrer dans « Moi ».`}</p>
            </div>
            <h2 className="bv-sous">Ce que je partage</h2>
            <div className="bv-choix">
              <label className="coche"><input type="checkbox" checked={registre} onChange={(e) => { setRegistre(e.target.checked); setEnregistre(false); }} />
                <span><b>Montrer ma fiche dans le registre de la famille</b> (le fromager que voient les autres membres).</span></label>
              <label className="coche"><input type="checkbox" checked={!!p.consentement_image} onChange={(e) => maj('consentement_image', e.target.checked)} />
                <span><b>Apparaître sur les photos et vidéos</b> de la maison.</span></label>
              <label className="coche"><input type="checkbox" checked={!!p.consentement_nouvelles} onChange={(e) => maj('consentement_nouvelles', e.target.checked)} />
                <span><b>Recevoir les nouvelles de la maison</b> par e-mail.</span></label>
              <label className="coche"><input type="checkbox" checked={!!p.consentement_poles_le} onChange={(e) => maj('consentement_poles_le', e.target.checked ? new Date().toISOString() : null)} />
                <span><b>J’accepte que les pôles concernés voient ce qui est utile pour aider ma famille</b> (scolarité des enfants, situation des aînés, recherche d’emploi…). Les noms ne sont visibles que par le responsable et l’adjoint du pôle.</span></label>
            </div>

          {/* ===== Ma formule (même écran) ===== */}
            <h2 className="bv-sous">Ma formule</h2>
            <p className="small bv-pourquoi">Avec la carte (30 € par an), vous accédez à toutes les activités et à l’accompagnement. Avec la cotisation, facultative, jusqu’à −{pct} % sur les sorties, cours et ateliers, pour vous et vos enfants mineurs. Les prix varient selon l’activité.</p>
            <Champ id="formule" label="Ma formule" erreur={errs.formule}>
              <div className="bv-formules">
                <Tuiles label="Formule" valeur={p.formule_souhaitee} onChange={(v) => maj('formule_souhaitee', v)} options={[
                  { v: 'carte_seule', t: 'Carte seule', d: '30 € par an · toutes les activités, au prix normal', i: PICTOS.carte },
                  { v: 'cotisant', t: 'Carte + cotisation', d: `30 € par an + 30 € par mois · jusqu’à −${pct} % sur les sorties, cours et ateliers, pour vous et vos enfants mineurs`, i: PICTOS.calendrier },
                  { v: 'senior', t: 'Carte + cotisation senior', i: PICTOS.canne, off: !seniorOk,
                    d: seniorOk ? `Seniors (à partir de ${ageSenior} ans) : 30 € par an + 10 €/mois, même remise que les cotisants (jusqu’à −${pct} %)`
                      : `À partir de ${ageSenior} ans${age === null ? ' : indiquez votre date de naissance pour la choisir' : ''}. 10 €/mois, même remise que les cotisants.` },
                ]} />
              </div>
            </Champ>
            {p.formule_souhaitee === 'senior' && (
              <Champ id="senior" label="Ma déclaration" erreur={errs.senior}>
                <label className="coche bv-coche-forte"><input type="checkbox" checked={!!p.declare_senior} onChange={(e) => maj('declare_senior', e.target.checked)} />
                  <span>Je déclare avoir {ageSenior} ans ou plus. Aucun justificatif n’est demandé : la parole suffit.</span></label>
                {!seniorOk && <small>{age === null ? `Indiquez votre date de naissance : cette formule est proposée à partir de ${ageSenior} ans.` : `Selon votre date de naissance, vous avez ${age} ans : cette formule est proposée à partir de ${ageSenior} ans.`}</small>}
              </Champ>)}
            <p className="small">La cotisation donne des prix réduits, pas un droit à une aide : chaque aide du fonds est décidée sur dossier, dans la limite des fonds disponibles. Vous pourrez changer de formule plus tard.</p>
          </>)}

          {/* ===== 9. Récapitulatif ===== */}
          {ecran === 'recap' && (<>
            <h1 className="bv-titre">{ec.etat === 'expiree' ? ec.titre : ec.etat === 'active' ? 'Votre carte' : ec.etat === 'suspendue' ? ec.titre : 'Votre carte est prête'}</h1>
            <p className="bv-lead">{ec.etat === 'expiree' ? `Renouvelez-la pour rouvrir les demandes, les salons et les prix membres : 30 €, valable jusqu’au 31 décembre ${finCarte().slice(0, 4)}. Votre espace reste ouvert.`
              : ec.etat === 'active' ? `Valable jusqu’au ${ec.finTexte}. Vos choix sont enregistrés.`
              : ec.etat === 'suspendue' ? 'Prenez contact avec la trésorerie : le service « Adhésion & carte » reste ouvert.'
              : 'Elle s’active dès que vos 30 € sont réglés. En attendant, votre espace est ouvert.'}</p>
            <div className="bv-carte"><CarteMembre c={{ prenom: p.prenom, nom: p.nom, numero: p.numero_membre, formule: p.statut === 'active' ? p.formule : p.formule_souhaitee, statut: p.statut, valide_jusquau: p.carte_valide_jusquau, jeton: p.carte_jeton }} /></div>
            {(ec.etat === 'jamais' || ec.etat === 'expiree') && (
              <div className="panneau bv-activer">
                <p className="lab">{ec.etat === 'expiree' ? 'Comment renouveler ma carte' : 'Comment activer ma carte'}</p>
                {enLigne?.actif && <p><b>En ligne, tout de suite :</b> par carte bancaire, depuis Mes paiements (paiement sécurisé HelloAsso). <a className="lien" href="/espace#paiements">{ec.bouton}</a></p>}
                <p><b>Au forum du {FORUM_DATE.court} :</b> réglez en espèces à l’accueil. Vous recevez un reçu numéroté et la carte {ec.etat === 'expiree' ? 'est renouvelée' : 's’active'} sur-le-champ.</p>
                <p><b>Toute l’année :</b> auprès de la trésorerie de la maison (espèces, chèque ou virement).</p>
                <p className="small" style={{ margin: 0 }}>Un décès, une hospitalisation ? Appelez tout de suite le <a href="tel:+33652358960">06 52 35 89 60</a>.</p>
              </div>)}
            {/* L2b : facultatif, sans écran obligatoire en plus */}
            <div className="panneau" style={{ margin: '18px 0' }}><MesBesoins inscription /></div>
            <div className="bv-recap">
              {([
                ['Qui je suis', `${nomComplet(p)}${p.date_naissance ? ` · ${age} ans` : ''}${p.ville ? ` · ${p.ville}` : ''}${p.departement ? ` (${nomDepartement(p.departement)})` : ''}`, 'moi'],
                ['Mon lien', `${LIENS_TUILES.find((l) => l.v === p.lien)?.t ?? '—'}${p.village ? ` · ${p.village}` : ''}${p.village2 ? ` et ${p.village2}` : ''}`, 'lien'],
                ['Mes parents', [pere && nomComplet(pere), mere && nomComplet(mere)].filter(Boolean).join(' et ') || 'À compléter', 'parents'],
                ['Mon foyer', `${fiche?.conjoints.length ?? 0} conjoint · ${fiche?.enfants.length ?? 0} enfant${(fiche?.enfants.length ?? 0) > 1 ? 's' : ''} · ${fiche?.fratrie.length ?? 0} frère${(fiche?.fratrie.length ?? 0) > 1 ? 's' : ''} ou sœur${(fiche?.fratrie.length ?? 0) > 1 ? 's' : ''}`, 'foyer'],
                ['Ce que j’apporte', (p.langues_codes ?? []).map((c: string) => refs.langues.find((l) => l.code === c)?.libelle ?? c).join(', ') || 'À compléter', 'apport'],
                ['Mes choix', [(age === null || age >= 18) && 'répertoire', registre && 'registre', p.consentement_image && 'photos', p.consentement_nouvelles && 'nouvelles', p.consentement_poles_le && 'pôles'].filter(Boolean).join(', ') || 'Aucun partage', 'choix'],
                ['Ma formule', FORMULES[p.formule_souhaitee as string] ?? '—', 'choix'],
              ] as [string, string, string][]).map(([t, v, e]) => (
                <div key={t}><span className="lab">{t}</span><p>{v}</p><button className="lien" onClick={() => aller(IDX(e))}>Modifier</button></div>))}
            </div>
          </>)}
        </div>

        {errG && <p className="erreur bv-erreur" role="alert">{errG}</p>}
        {enregistre && !errG && <p className="succes bv-ok" role="status">✓ Enregistré</p>}
        {bloque && <p className="erreur" role="alert">Signez d’abord la charte : rien ne s’ouvre avant.</p>}

        <div className="bv-barre">
          {idx > 0 ? <button type="button" className="btn o" onClick={retour}>← Retour</button> : <span />}
          {ecran === 'recap'
            ? <button type="button" className="btn" onClick={() => { try { localStorage.removeItem(cle); } catch { /* rien */ } router.push('/espace'); }}>Aller à mon espace</button>
            : <button type="button" className="btn" disabled={envoi || bloque || (familleEcran && !!form)} onClick={continuer}>{envoi ? 'Enregistrement…' : `${libelle} →`}</button>}
        </div>
        {familleEcran && !!form && <p className="small bv-indice">Terminez ou annulez la fiche en cours pour continuer.</p>}
      </main>
    </>
  );
}
