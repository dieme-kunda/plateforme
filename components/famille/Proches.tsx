'use client';
/* =====================================================================
   Mes proches dans le fromager (demande du président, 28/12, 3 h 05)
   « Mon frère ne s'inscrira peut-être jamais, mais il faut qu'il soit dans mon arbre. »
   - AjouterProche : un proche sans compte en 3 étapes au plus (qui, qui est-ce, vérifier), autour de moi
     ou autour d'une fiche de ma famille proche (« Ajouter son enfant », « Ajouter ses parents »…).
     Informations minimales : prénom, nom, sexe, naissance (facultative), village, en vie ou décédé, photo.
     Jamais de téléphone, d'e-mail, de santé, de religion, de nationalité ni de statut.
   - FicheProche : la fiche d'un proche (« ajouté par John, complété par Mamy »), compléter ou corriger,
     ce qui est « à vérifier », ajouter autour de lui, son mini-fromager.
   - MesDesaccords : ce que j'ai à régler (garder ma version ou prendre l'autre).
   RPC (famille_proches.sql) : ajouter_proche, completer_proche, fiche_proche, repondre_desaccord, mes_desaccords.
   Sans le SQL en base, ces écrans se taisent (rien ne casse) : voir `absente`.
   ===================================================================== */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ChoixVillage from '@/components/ChoixVillage';
import type { Lieu } from '@/components/saisie/Recherche';
import { ChercherProche, ChoixAnnee, DateTrois, MOIS, Tuiles, confirmationMajorite, g, initiales, messageErreur, placerParents, resoudreVillage, sbClient, type Fiche, type OptionTuile, type Personne } from './commun';
import { AvisDoublon, chercherDoublons, joli, signalerChangementFamille, useChangementFamille, type Doublon } from './Doublons';
import { Avatar, ChoixPhoto } from './Photo';
import { de } from '@/lib/elision';
import Racines from './Racines';
import dynamic from 'next/dynamic';
// Vague 5 (P17-5) : le mini-fromager d'une fiche est chargé à l'ouverture de la fiche
const MiniFromager = dynamic(() => import('./MiniFromager'), { ssr: false });

/* ---------- Types renvoyés par fiche_proche() ---------- */
export type Desaccord = {
  id: string; personne_id?: string; personne?: string | null; champ: string; libelle: string; actuel: string; propose: string;
  actuel_par: string; propose_par: string; statut: 'ouvert' | 'a_trancher'; a_moi?: boolean; de_moi?: boolean; le: string; motif?: string | null;
};
type Ligne = { action: string; par: string; le: string; champs: string[] };
type Petit = { id: string; prenom: string | null; sexe?: 'F' | 'M' | null };
export type FicheProcheT = Personne & {
  niveau: string; compte: boolean; moi: boolean; ajoute_par?: string | null; notre_enfant?: boolean;
  droits: { completer: boolean; ajouter: boolean; signaler_deces: boolean; trancher: boolean };
  historique: Ligne[]; desaccords: Desaccord[]; a_verifier: boolean; parents: Petit[]; conjoints: Petit[];
};
export type LienProche = 'pere' | 'mere' | 'enfant' | 'conjoint' | 'frere_soeur' | 'demi_frere_soeur' | 'grand_parent' | 'oncle_tante' | 'cousin';

/** Le SQL famille_proches n'est pas encore en base : on n'affiche rien de neuf. */
const absente = (e: any) => /Could not find the function|PGRST202|42883|does not exist/i.test(`${e?.code ?? ''} ${e?.message ?? ''}`);

const beau = (x?: string | null) => (x ?? '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const nomDe = (p?: Partial<Personne> | null) => [beau(p?.prenom), (p?.nom_usage || p?.nom || '').toUpperCase()].filter(Boolean).join(' ');
const e_ = (p?: { sexe?: string | null } | null) => (p?.sexe === 'F' ? 'e' : '');
const dateLongue = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`; };
const LIB_CHAMP: Record<string, string> = { prenom: 'prénom', nom: 'nom', nom_usage: 'nom d’épouse', sexe: 'sexe', naissance: 'naissance', village: 'village', deces: 'en vie ou décédé', photo: 'photo' };

/* ---------- Feuille du bas (téléphone) / panneau de droite (ordinateur) ---------- */
export function Feuille({ titre, fermer, children, large }: { titre: string; fermer: () => void; children: React.ReactNode; large?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, '');
  const fermerRef = useRef(fermer); fermerRef.current = fermer;
  const [ici, setIci] = useState(false);
  useEffect(() => {
    setIci(true);
    const avantFocus = document.activeElement as HTMLElement | null;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermerRef.current(); };
    addEventListener('keydown', esc);
    const avant = document.body.style.overflow; document.body.style.overflow = 'hidden';
    setTimeout(() => ref.current?.querySelector<HTMLElement>('.pr-fermer')?.focus(), 30);
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = avant; avantFocus?.focus?.({ preventScroll: true }); };
  }, []);
  if (!ici) return null;
  return createPortal(
    <>
      <div className="pr-voile" onClick={() => fermerRef.current()} />
      <div className={`pr-feuille${large ? ' large' : ''}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} ref={ref}>
        <div className="pr-poignee" aria-hidden="true" />
        <div className="pr-tete">
          <h2 id={`${id}-t`}>{titre}</h2>
          <button type="button" className="pr-fermer" onClick={() => fermerRef.current()} aria-label="Fermer">×</button>
        </div>
        {children}
      </div>
    </>, document.body);
}

/* Vérification du 28/12 (décision 2, « plus de différences ») : plus de signe « a un compte » / « ajouté par la famille ».
   Qui a rempli la fiche reste dans « Qui a rempli cette fiche » (historique), lu par la famille. */

/* =====================================================================
   AJOUTER UN PROCHE : 3 étapes au plus
   ===================================================================== */
type Choix = { lien: LienProche | 'neveu' | 'petit'; depuis: string | null; avec?: string | null; confirme?: boolean };
type Saisie = {
  prenom: string; nom: string; sexe: '' | 'F' | 'M'; naissance: 'annee' | 'date' | 'inconnue'; annee: number | null; date: string;
  mineur: boolean | null; decede: boolean; anneeDeces: number | null; villageNom: string; village: number | null; lieu?: Lieu | null;
};
const SAISIE_VIDE: Saisie = { prenom: '', nom: '', sexe: '', naissance: 'annee', annee: null, date: '', mineur: null, decede: false, anneeDeces: null, villageNom: '', village: null };

export function AjouterProche({ depuis, nomDepuis, lien: lienImpose, onFini, onFermer, dansFeuille = true, prefill }: {
  /** null = moi */ depuis: string | null; nomDepuis?: string; lien?: LienProche | null;
  /** inscription : ce que la personne avait noté (« Famara Diémé ») */ prefill?: { prenom?: string; nom?: string };
  onFini?: (id: string) => void; onFermer: () => void; dansFeuille?: boolean;
}) {
  const sb = sbClient();
  const moiMeme = !depuis;
  const [autour, setAutour] = useState<FicheProcheT | null>(null);
  const [famille, setFamille] = useState<Fiche | null>(null);
  const [etape, setEtape] = useState<1 | 2 | 3 | 4>(lienImpose ? 2 : 1);
  const [choix, setChoix] = useState<Choix>({ lien: lienImpose ?? ('' as any), depuis });
  const [f, setF] = useState<Saisie>({ ...SAISIE_VIDE, prenom: prefill?.prenom ?? '', nom: prefill?.nom ?? '' });
  // « Qui voit » (vague 5, P02/P07) : « foyer » = ma famille (foyer et famille proche, dans le fromager) ; « membres » = registre de la famille
  const [voit, setVoit] = useState<'' | 'foyer' | 'membres'>('');
  const [accordRegistre, setAccordRegistre] = useState(false);
  // Oncles et tantes déjà dans le fromager (pour « Un cousin ou une cousine »)
  const [oncles, setOncles] = useState<Personne[]>([]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [errG, setErrG] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [doublons, setDoublons] = useState<Doublon[] | null>(null);
  const [cree, setCree] = useState<{ id: string; note?: string } | null>(null);
  const haut = useRef<HTMLDivElement>(null);

  // Ce qu'il faut savoir de la personne autour de qui l'on ajoute : ses parents, ses conjoints (et, pour moi, ma fratrie et mes enfants)
  useEffect(() => {
    let vif = true;
    (async () => {
      const { data: m } = await sb.rpc('ma_fiche_famille');
      if (!vif) return;
      const fam = (m as Fiche) ?? null; setFamille(fam);
      const cible = depuis ?? fam?.moi?.id ?? null;
      if (!cible) return;
      const { data, error } = await sb.rpc('fiche_proche', { p: cible });
      if (!vif) return;
      if (error) { if (!absente(error)) setErrG(messageErreur(error)); return; }
      setAutour(data as FicheProcheT);
      // nom proposé : celui de la personne pour son enfant, son frère, sa sœur, son père
      const n = (data as FicheProcheT)?.nom ?? '';
      if (n) setF((x) => (x.nom ? x : { ...x, nom: beau(n) }));
    })();
    return () => { vif = false; };
  }, [sb, depuis]);
  useEffect(() => { haut.current?.scrollIntoView({ block: 'nearest' }); }, [etape]);
  useEffect(() => {
    if (choix.lien !== 'cousin' || !moiMeme) return;
    let vif = true;
    sb.rpc('arbre', { p_personne: null, p_generations: 2, p_collateraux: true }).then(({ data }) => {
      if (!vif || !data) return;
      const a = data as { racine: string; noeuds: Personne[] | null; liens: { de: string; vers: string; type: string; qualite?: string | null }[] };
      const naissance = (l: { type: string; qualite?: string | null }) => l.type === 'parent' && l.qualite !== 'conjoint' && l.qualite !== 'alliance';
      const mesP = a.liens.filter((l) => naissance(l) && l.vers === a.racine).map((l) => l.de);
      const gps = a.liens.filter((l) => naissance(l) && mesP.includes(l.vers)).map((l) => l.de);
      const ids = new Set(a.liens.filter((l) => naissance(l) && gps.includes(l.de) && !mesP.includes(l.vers) && l.vers !== a.racine).map((l) => l.vers));
      setOncles((a.noeuds ?? []).filter((n) => ids.has(n.id) && n.niveau !== 'masque' && !n.masque));
    }, () => {});
    return () => { vif = false; };
  }, [sb, choix.lien, moiMeme]);

  const qui = moiMeme ? 'vous' : (nomDepuis || nomDe(autour) || 'cette personne');
  // Vague 5 (P17-2) : parents par les liens ; un parent sans sexe compte (fratrie ouverte, pas de 3e parent proposé)
  const pl = placerParents(autour?.parents as Personne[] | undefined);
  const { pere, mere } = pl;
  const prenoms = pl.tous.map((x) => beau(x.prenom)).filter(Boolean).join(' et ');
  // Un seul parent relié, sans sexe : on demande d'abord qui c'est (« Famara est-il votre père ? »), sans proposer un 2e père
  const neutreSeul = !pl.complet && !pere && !mere && pl.neutres.length === 1 ? pl.neutres[0] : null;
  const fratrie = (famille?.fratrie ?? []).filter((x) => x.niveau !== 'masque' && !x.masque);
  const enfants = (famille?.enfants ?? []).filter((x) => x.niveau !== 'masque' && !x.masque && x.qualite !== 'alliance');
  const S = (m: string, f2: string, n: string) => (moiMeme ? m : f2 || n);

  const options: OptionTuile[] = [
    { v: 'pere', t: moiMeme ? 'Mon père' : 'Son père', off: !pl.peutAjouterPere, d: pere ? 'Déjà dans le fromager' : pl.complet ? `Deux parents déjà reliés : ${prenoms}` : undefined },
    { v: 'mere', t: moiMeme ? 'Ma mère' : 'Sa mère', off: !pl.peutAjouterMere, d: mere ? 'Déjà dans le fromager' : pl.complet ? `Deux parents déjà reliés : ${prenoms}` : undefined },
    { v: 'frere_soeur', t: 'Un frère ou une sœur', d: !pl.aUnParent ? 'Ajoutez d’abord le père ou la mère' : `Mêmes parents : ${prenoms}`, off: !pl.aUnParent },
    { v: 'demi_frere_soeur', t: 'Un demi-frère ou une demi-sœur', d: !pl.aUnParent ? 'Ajoutez d’abord le père ou la mère' : 'Un seul parent en commun', off: !pl.aUnParent },
    { v: 'conjoint', t: S('Mon conjoint ou ma conjointe', 'Son conjoint ou sa conjointe', '') },
    { v: 'enfant', t: S('Mon enfant', 'Son enfant', '') },
    ...(moiMeme ? [
      { v: 'neveu', t: 'Un neveu ou une nièce', d: fratrie.length ? 'L’enfant d’un frère ou d’une sœur' : 'Ajoutez d’abord ce frère ou cette sœur', off: !fratrie.length },
      { v: 'petit', t: 'Un petit-enfant', d: enfants.length ? 'L’enfant de mon enfant' : 'Ajoutez d’abord votre enfant', off: !enfants.length },
      // Vague 5 (P02/P07) : grand-parent, oncle ou tante, cousin ou cousine
      { v: 'grand_parent', t: 'Un grand-parent', d: pl.aUnParent ? 'Le père ou la mère de mon père ou de ma mère' : 'Ajoutez d’abord votre père ou votre mère', off: !pl.aUnParent },
      { v: 'oncle_tante', t: 'Un oncle ou une tante', d: pl.aUnParent ? 'Le frère ou la sœur de mon père ou de ma mère' : 'Ajoutez d’abord votre père ou votre mère', off: !pl.aUnParent },
      { v: 'cousin', t: 'Un cousin ou une cousine', d: 'L’enfant d’un oncle ou d’une tante' },
    ] as OptionTuile[] : []),
  ];
  const lienFinal: LienProche | null = choix.lien === 'neveu' || choix.lien === 'petit' ? 'enfant' : (choix.lien || null) as LienProche | null;
  const estParent = lienFinal === 'pere' || lienFinal === 'mere';
  const sexeFinal = choix.lien === 'pere' ? 'M' : choix.lien === 'mere' ? 'F' : f.sexe;
  const demanderMineur = !estParent && choix.lien !== 'grand_parent' && !f.decede && (f.naissance === 'inconnue' || (f.naissance === 'annee' && !f.annee) || (f.naissance === 'date' && !f.date));
  const libLien = (() => {
    const ancre = choix.lien === 'neveu' ? fratrie.find((x) => x.id === choix.depuis) : choix.lien === 'petit' ? enfants.find((x) => x.id === choix.depuis) : null;
    const de = ancre ? beau(ancre.prenom) : moiMeme ? null : beau(autour?.prenom) || qui;
    const fem = sexeFinal === 'F';
    switch (choix.lien) {
      case 'pere': return de ? `père de ${de}` : 'votre père';
      case 'mere': return de ? `mère de ${de}` : 'votre mère';
      case 'frere_soeur': return de ? `${fem ? 'sœur' : sexeFinal === 'M' ? 'frère' : 'frère ou sœur'} de ${de}` : fem ? 'votre sœur' : sexeFinal === 'M' ? 'votre frère' : 'votre frère ou votre sœur';
      case 'demi_frere_soeur': return de ? `${fem ? 'demi-sœur' : 'demi-frère'} de ${de}` : fem ? 'votre demi-sœur' : 'votre demi-frère';
      case 'conjoint': return de ? `${fem ? 'conjointe' : 'conjoint'} de ${de}` : fem ? 'votre conjointe' : 'votre conjoint';
      case 'enfant': return de ? `${fem ? 'fille' : sexeFinal === 'M' ? 'fils' : 'enfant'} de ${de}` : fem ? 'votre fille' : sexeFinal === 'M' ? 'votre fils' : 'votre enfant';
      case 'neveu': return `${fem ? 'nièce' : 'neveu'}, ${fem ? 'fille' : sexeFinal === 'M' ? 'fils' : 'enfant'} de ${de ?? 'votre frère ou sœur'}`;
      case 'petit': return `${fem ? 'petite-fille' : 'petit-fils'}, ${fem ? 'fille' : sexeFinal === 'M' ? 'fils' : 'enfant'} de ${de ?? 'votre enfant'}`;
      case 'grand_parent': { const par = pl.tous.find((x) => x.id === choix.avec); return `${fem ? 'grand-mère' : sexeFinal === 'M' ? 'grand-père' : 'grand-parent'}${par ? `, ${fem ? 'mère' : sexeFinal === 'M' ? 'père' : 'parent'} de ${beau(par.prenom)}` : ''}`; }
      case 'oncle_tante': { const par = pl.tous.find((x) => x.id === choix.avec); return `${fem ? 'tante' : sexeFinal === 'M' ? 'oncle' : 'oncle ou tante'}${par ? `, ${fem ? 'sœur' : sexeFinal === 'M' ? 'frère' : 'frère ou sœur'} de ${beau(par.prenom)}` : ''}`; }
      case 'cousin': { const o = oncles.find((x) => x.id === choix.avec); return `${fem ? 'cousine' : sexeFinal === 'M' ? 'cousin' : 'cousin ou cousine'}${o ? `, ${fem ? 'fille' : sexeFinal === 'M' ? 'fils' : 'enfant'} de ${beau(o.prenom)}` : ''}`; }
      default: return '';
    }
  })();
  const ageSaisi = f.naissance === 'date' && f.date ? (Date.now() - +new Date(f.date)) / 31557600000 : f.naissance === 'annee' && f.annee ? new Date().getFullYear() - f.annee : null;
  const mineurSaisi = !f.decede && (ageSaisi !== null ? ageSaisi < 18 : f.mineur === true);
  const maj = (k: keyof Saisie, v: any) => { setF((x) => ({ ...x, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };

  const valider1 = () => {
    const e: Record<string, string> = {};
    if (!choix.lien) e.lien = 'Touchez qui vous ajoutez.';
    if ((choix.lien === 'neveu' || choix.lien === 'petit') && !choix.depuis) e.ancre = choix.lien === 'neveu' ? 'De quel frère ou de quelle sœur ?' : 'De quel enfant ?';
    if (choix.lien === 'demi_frere_soeur' && !choix.avec) e.avec = 'Touchez le parent en commun.';
    if ((choix.lien === 'grand_parent' || choix.lien === 'oncle_tante') && !choix.avec) e.avec = 'De quel côté : touchez votre père ou votre mère.';
    if (choix.lien === 'cousin' && !choix.avec) e.avec = oncles.length ? 'Touchez l’oncle ou la tante dont c’est l’enfant.' : 'Ajoutez d’abord cet oncle ou cette tante.';
    if (neutreSeul && (choix.lien === 'pere' || choix.lien === 'mere') && !choix.confirme) e.lien = `Dites-nous d’abord si ${beau(neutreSeul.prenom) || 'ce parent'} est ${choix.lien === 'pere' ? 'le père' : 'la mère'}.`;
    setErrs(e); if (!Object.keys(e).length) setEtape(2);
  };
  const valider2 = () => {
    const e: Record<string, string> = {};
    if (!f.prenom.trim()) e.prenom = 'Il nous manque le prénom.';
    if (!estParent && f.sexe !== 'F' && f.sexe !== 'M') e.sexe = 'Touchez « Une femme » ou « Un homme » : c’est ce qui fait « fils » ou « fille », « frère » ou « sœur » dans le fromager.';
    if (demanderMineur && f.mineur === null) e.mineur = 'Répondez Oui ou Non : sans date de naissance, c’est ce qui protège les mineurs.';
    if (f.decede && f.anneeDeces && f.annee && f.anneeDeces < f.annee) e.anneeDeces = 'L’année du décès est avant l’année de naissance.';
    setErrs(e);
    if (Object.keys(e).length) { requestAnimationFrame(() => haut.current?.parentElement?.querySelector('.fa-en-erreur')?.scrollIntoView({ block: 'center', behavior: 'smooth' })); return; }
    setDoublons(null); setEtape(3);
    const an = f.naissance === 'annee' ? f.annee : f.naissance === 'date' && f.date ? Number(f.date.slice(0, 4)) : null;
    chercherDoublons(f.prenom.trim(), f.nom.trim(), an).then((d) => setDoublons(d));
  };

  const ajouter = async (memeQue: string | null) => {
    setErrG(''); setEnvoi(true);
    const v = await resoudreVillage(f.villageNom, f.village, f.lieu);
    if (v.error) { setEnvoi(false); return setErrG(messageErreur(v.error)); }
    const d: Record<string, any> = { prenom: f.prenom.trim(), nom: f.nom.trim() };
    if (!estParent && f.sexe) d.sexe = f.sexe;
    if (voit) d.visibilite = voit === 'membres' && !f.decede && !accordRegistre ? 'foyer' : voit;
    if (f.naissance === 'annee' && f.annee) d.annee_naissance = f.annee;
    if (f.naissance === 'date' && f.date) d.date_naissance = f.date;
    if (v.id) d.village_id = v.id;
    if (f.decede) { d.decede = true; if (f.anneeDeces) d.annee_deces = f.anneeDeces; }
    if (demanderMineur && f.mineur !== null) d.mineur_declare = f.mineur;
    const ancre = choix.lien === 'neveu' || choix.lien === 'petit' ? choix.depuis : depuis;
    const { data, error } = await sb.rpc('ajouter_proche', { p_depuis: ancre, p_lien: lienFinal, p_donnees: d, p_avec: choix.avec ?? null });
    if (error) { setEnvoi(false); return setErrG(absente(error) ? 'Cette fonction arrive bientôt : la maison prépare la base.' : messageErreur(error)); }
    const id = data as string;
    let note: string | undefined;
    if (memeQue) {
      const r = await sb.rpc('proposer_fusion', { p_nouvelle: id, p_existante: memeQue });
      note = r.error ? `Enregistré, mais nous n’avons pas pu réunir les deux fiches : ${messageErreur(r.error)}`
        : r.data === 'fusionnee' ? 'C’était la même personne : les deux fiches n’en font plus qu’une.'
          : 'La personne qui avait ajouté l’autre fiche confirmera que c’est la même personne.';
    }
    setEnvoi(false); setCree({ id, note }); setEtape(4);
    signalerChangementFamille(); onFini?.(id);
  };

  const recommencer = () => { setF({ ...SAISIE_VIDE, nom: f.nom }); setChoix({ lien: lienImpose ?? ('' as any), depuis }); setCree(null); setDoublons(null); setErrs({}); setErrG(''); setEtape(lienImpose ? 2 : 1); };
  const nbEtapes = lienImpose ? 2 : 3;
  const numero = lienImpose ? etape - 1 : etape;

  const corps = (
    <div className="pr-ajout" ref={haut}>
      {etape < 4 && <p className="pr-etapes" aria-live="polite"><b>Étape {numero} sur {nbEtapes}</b>
        <span className="pr-barre" aria-hidden="true"><i style={{ width: `${(numero / nbEtapes) * 100}%` }} /></span></p>}

      {/* ---------- 1. Qui ? ---------- */}
      {etape === 1 && (<>
        <h3 className="pr-q">Qui ajoutez-vous{moiMeme ? '' : ` à la famille ${de(qui)}`} ?</h3>
        <div className={errs.lien ? 'fa-en-erreur' : undefined}>
          <Tuiles petites label="Qui ajoutez-vous ?" valeur={choix.lien} options={options}
            onChange={(v) => { setChoix({ lien: v, depuis: v === 'neveu' || v === 'petit' ? null : depuis, avec: null }); setErrs({}); }} />
          {errs.lien && <p className="erreur" role="alert">{errs.lien}</p>}
        </div>
        {(choix.lien === 'neveu' || choix.lien === 'petit') && (
          <div className={errs.ancre ? 'fa-en-erreur' : undefined}>
            <p className="pr-sous">{choix.lien === 'neveu' ? 'De quel frère ou de quelle sœur ?' : 'De quel enfant ?'}</p>
            <Tuiles petites label={choix.lien === 'neveu' ? 'Le frère ou la sœur' : 'L’enfant'} valeur={choix.depuis ?? ''}
              options={(choix.lien === 'neveu' ? fratrie : enfants).map((x) => ({ v: x.id, t: nomDe(x) || 'Sans nom' }))}
              onChange={(v) => { setChoix((c) => ({ ...c, depuis: v })); setErrs({}); }} />
            {errs.ancre && <p className="erreur" role="alert">{errs.ancre}</p>}
          </div>)}
        {neutreSeul && (choix.lien === 'pere' || choix.lien === 'mere') && (
          <div className="pr-info" role="status">
            <p style={{ margin: 0 }}>{beau(neutreSeul.prenom) || 'Un parent'} est déjà relié{moiMeme ? ' à vous' : ''} comme parent. Est-ce {moiMeme ? 'votre' : 'son'} {choix.lien === 'pere' ? 'père' : 'mère'} ?</p>
            <div className="pr-actions">
              <button type="button" className="btn o sm" onClick={() => { sb.rpc('preciser_sexe', { p_personne: neutreSeul.id, p_sexe: choix.lien === 'pere' ? 'M' : 'F' }).then(() => {}, () => {}); setChoix({ lien: choix.lien === 'pere' ? 'mere' : 'pere', depuis, avec: null }); setErrs({}); }}>
                Oui : j’ajoute {moiMeme ? 'mon autre parent' : 'son autre parent'}</button>
              <button type="button" className="lien" onClick={() => { sb.rpc('preciser_sexe', { p_personne: neutreSeul.id, p_sexe: choix.lien === 'pere' ? 'F' : 'M' }).then(() => {}, () => {}); setChoix((c) => ({ ...c, confirme: true })); }}>Non, c’est {moiMeme ? (choix.lien === 'pere' ? 'ma mère' : 'mon père') : (choix.lien === 'pere' ? 'sa mère' : 'son père')} : j’ajoute {moiMeme ? (choix.lien === 'pere' ? 'mon père' : 'ma mère') : (choix.lien === 'pere' ? 'son père' : 'sa mère')}</button>
            </div>
          </div>)}
        {(choix.lien === 'grand_parent' || choix.lien === 'oncle_tante') && (
          <div className={errs.avec ? 'fa-en-erreur' : undefined}>
            <p className="pr-sous">{choix.lien === 'grand_parent' ? 'Le père ou la mère de qui ?' : 'Le frère ou la sœur de qui ?'}</p>
            <Tuiles petites label="De quel côté" valeur={choix.avec ?? ''}
              options={pl.tous.map((x) => ({ v: x.id, t: `${x.sexe === 'F' ? 'Ma mère' : x.sexe === 'M' ? 'Mon père' : 'Mon parent'}${x.prenom ? ` : ${beau(x.prenom)}` : ''}` }))}
              onChange={(v) => { setChoix((c) => ({ ...c, avec: v })); setErrs({}); }} />
            {errs.avec && <p className="erreur" role="alert">{errs.avec}</p>}
          </div>)}
        {choix.lien === 'cousin' && (
          <div className={errs.avec ? 'fa-en-erreur' : undefined}>
            <p className="pr-sous">L’enfant de quel oncle ou de quelle tante ?</p>
            {oncles.length ? <Tuiles petites label="L’oncle ou la tante" valeur={choix.avec ?? ''}
              options={oncles.map((x) => ({ v: x.id, t: nomDe(x) || 'Sans nom' }))}
              onChange={(v) => { setChoix((c) => ({ ...c, avec: v })); setErrs({}); }} />
              : <p className="small" style={{ margin: 0 }}>Aucun oncle ni tante dans votre fromager pour l’instant : ajoutez d’abord le parent de ce cousin (« Un oncle ou une tante »).</p>}
            {errs.avec && <p className="erreur" role="alert">{errs.avec}</p>}
          </div>)}
        {choix.lien === 'demi_frere_soeur' && (
          <div className={errs.avec ? 'fa-en-erreur' : undefined}>
            <p className="pr-sous">Le parent en commun</p>
            <Tuiles petites label="Le parent en commun" valeur={choix.avec ?? ''}
              options={pl.tous.map((x) => ({ v: x.id, t: `${x.sexe === 'F' ? 'La mère' : x.sexe === 'M' ? 'Le père' : moiMeme ? 'Mon parent' : 'Son parent'}${x.prenom ? ` : ${beau(x.prenom)}` : ''}` }))}
              onChange={(v) => { setChoix((c) => ({ ...c, avec: v })); setErrs({}); }} />
            {errs.avec && <p className="erreur" role="alert">{errs.avec}</p>}
          </div>)}
        {choix.lien === 'enfant' && (autour?.conjoints.length ?? 0) > 0 && (<>
          <p className="pr-sous">L’autre parent (facultatif)</p>
          <Tuiles petites label="L’autre parent" valeur={choix.avec ?? ''}
            options={(autour?.conjoints ?? []).map((x) => ({ v: x.id, t: beau(x.prenom) || 'Le conjoint' }))}
            onChange={(v) => setChoix((c) => ({ ...c, avec: c.avec === v ? null : v }))} />
        </>)}
        <div className="pr-actions">
          <button type="button" className="btn" onClick={valider1}>Continuer</button>
          <button type="button" className="lien" onClick={onFermer}>Annuler</button>
        </div>
      </>)}

      {/* ---------- 2. Qui est-ce ? ---------- */}
      {etape === 2 && (<>
        <div><h3 className="pr-q">Qui est-ce ?</h3>{libLien && <p className="pr-sous-titre">{libLien.charAt(0).toUpperCase() + libLien.slice(1)}</p>}</div>
        <div className="grille2">
          <label className={`champ${errs.prenom ? ' fa-en-erreur' : ''}`}><span>Prénom</span>
            <input className="input" value={f.prenom} maxLength={80} autoComplete="off" aria-invalid={!!errs.prenom || undefined} onChange={(e) => maj('prenom', e.target.value)} />
            {errs.prenom && <small className="erreur" role="alert">{errs.prenom}</small>}</label>
          <label className="champ"><span>Nom <small className="muted">(facultatif)</small></span>
            <input className="input" value={f.nom} maxLength={80} autoComplete="off" onChange={(e) => maj('nom', e.target.value)} /></label>
        </div>
        {/* Décision du président (30/12) : « Une femme » ou « Un homme », obligatoire pour toute fiche ajoutée */}
        {!estParent && (
          <div className={`champ${errs.sexe ? ' fa-en-erreur' : ''}`}><span>Une femme ou un homme</span>
            <Tuiles petites label="Une femme ou un homme" valeur={f.sexe} onChange={(v) => maj('sexe', v)}
              options={[{ v: 'F', t: 'Une femme' }, { v: 'M', t: 'Un homme' }]} />
            {errs.sexe && <p className="erreur" role="alert">{errs.sexe}</p>}</div>)}
        <div className="champ"><span>En vie ?</span>
          <Tuiles petites label="En vie ou décédé" valeur={f.decede ? 'decede' : 'vivant'} onChange={(v) => maj('decede', v === 'decede')}
            options={[{ v: 'vivant', t: 'En vie' }, { v: 'decede', t: sexeFinal === 'F' ? 'Décédée' : sexeFinal === 'M' ? 'Décédé' : 'Décédé(e)' }]} /></div>
        {f.decede && (
          <label className={`champ${errs.anneeDeces ? ' fa-en-erreur' : ''}`}><span>Année du décès <small className="muted">(facultatif)</small></span>
            <ChoixAnnee label="Année du décès" valeur={f.anneeDeces} onChange={(v) => maj('anneeDeces', v)} min={1880} invalide={!!errs.anneeDeces} />
            {errs.anneeDeces && <small className="erreur" role="alert">{errs.anneeDeces}</small>}</label>)}
        <div className="champ"><span>Naissance <small className="muted">(facultatif)</small></span>
          <Tuiles petites label="Naissance" valeur={f.naissance} onChange={(v) => maj('naissance', v)}
            options={[{ v: 'annee', t: 'L’année' }, { v: 'date', t: 'La date exacte' }, { v: 'inconnue', t: 'Je ne sais pas' }]} />
          {f.naissance === 'annee' && <ChoixAnnee label="Année de naissance" valeur={f.annee} onChange={(v) => maj('annee', v)} min={1880} />}
          {f.naissance === 'date' && <DateTrois label="Date de naissance" valeur={f.date} onChange={(v) => maj('date', v)} anneeMin={1900} />}
        </div>
        {demanderMineur && (
          <div className={`champ${errs.mineur ? ' fa-en-erreur' : ''}`}><span>A-t-{sexeFinal === 'F' ? 'elle' : 'il'} moins de 18 ans ?</span>
            <Tuiles petites label="Moins de 18 ans ?" valeur={f.mineur === null ? '' : f.mineur ? 'oui' : 'non'} onChange={(v) => maj('mineur', v === 'oui')}
              options={[{ v: 'oui', t: 'Oui' }, { v: 'non', t: 'Non' }]} />
            {errs.mineur && <small className="erreur" role="alert">{errs.mineur}</small>}
            <small className="muted">Un mineur n’est visible que de sa famille proche, et seulement par son prénom.</small></div>)}
        <ChoixVillage valeur={f.villageNom} label="Son village (facultatif)" aide="Tapez les premières lettres, puis touchez le bon village."
          onChange={(nom, id, lieu) => setF((x) => ({ ...x, villageNom: nom, village: id, lieu }))} />
        <div className="pr-actions">
          <button type="button" className="btn" onClick={valider2}>Continuer</button>
          {!lienImpose ? <button type="button" className="lien" onClick={() => setEtape(1)}>Retour</button>
            : <button type="button" className="lien" onClick={onFermer}>Annuler</button>}
        </div>
      </>)}

      {/* ---------- 3. Vérifier ---------- */}
      {etape === 3 && (<>
        <h3 className="pr-q">Vérifiez avant d’ajouter</h3>
        <div className="pr-recap">
          <span className="pr-av" data-t={0} aria-hidden="true">{initiales(f.prenom, f.nom)}</span>
          <div>
            <b>{nomDe({ prenom: f.prenom, nom: f.nom }) || '—'}</b>
            <p>{[libLien.charAt(0).toUpperCase() + libLien.slice(1),
              f.naissance === 'annee' && f.annee ? `né${sexeFinal === 'F' ? 'e' : ''} en ${f.annee}` : f.naissance === 'date' && f.date ? `né${sexeFinal === 'F' ? 'e' : ''} le ${dateLongue(f.date)}` : '',
              f.villageNom.trim(), f.decede ? `${sexeFinal === 'F' ? 'décédée' : 'décédé'}${f.anneeDeces ? ` en ${f.anneeDeces}` : ''}` : ''].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        {/* Vague 5 (P02/P07) : « Qui voit » se choisit ici, avec ce que chaque choix rend visible et à qui */}
        <div className="champ pr-voit"><span>Qui voit sa fiche ?</span>
          <Tuiles petites label="Qui voit sa fiche ?" valeur={voit || (f.decede ? 'membres' : 'foyer')} onChange={(v) => { setVoit(v as 'foyer' | 'membres'); setAccordRegistre(false); }}
            options={[
              { v: 'foyer', t: 'Ma famille', d: 'Votre foyer et votre famille proche la voient dans le fromager (nom, dates, village). Personne d’autre.' },
              { v: 'membres', t: 'Tous les membres', d: mineurSaisi ? 'Impossible pour un mineur : il reste dans sa famille.' : 'En plus, dans le registre de la famille : son nom, ses dates, son village et sa photo, visibles de tous les membres. Jamais ses coordonnées.', off: mineurSaisi },
            ]} />
          {(voit || (f.decede ? 'membres' : 'foyer')) === 'membres' && !f.decede && !mineurSaisi && (
            <label className="coche"><input type="checkbox" checked={accordRegistre} onChange={(e) => setAccordRegistre(e.target.checked)} />
              <span>{g(sexeFinal, beau(f.prenom)).Il} est d’accord pour apparaître dans le registre de la famille. Sans cette case, la fiche reste dans votre famille.</span></label>)}
        </div>
        <ul className="pr-promesses">
          <li>{f.decede ? 'Sa mémoire entre dans le fromager de la famille.' : `${g(sexeFinal, beau(f.prenom)).Il} apparaît dans le fromager de la famille.`}</li>
          {f.decede ? <li>Aucune coordonnée n’est demandée.</li>
            : <li>Aucune coordonnée n’est demandée. {g(sexeFinal, beau(f.prenom)).SIl} s’inscrit un jour, {g(sexeFinal, beau(f.prenom)).il} retrouve sa fiche et la tient {g(sexeFinal, beau(f.prenom)).lui}-même.</li>}
          <li>Sa famille proche peut compléter. Ce qui est déjà noté ne se remplace jamais en silence.</li>
        </ul>
        {doublons === null && <p className="muted" aria-live="polite">Nous regardons s’il est déjà dans le fromager…</p>}
        {doublons && doublons.length > 0
          ? <AvisDoublon doublons={doublons} occupe={envoi} sexe={sexeFinal} choisir={(id) => ajouter(id)} />
          : doublons && (
            <div className="pr-actions">
              {voit === 'membres' && !f.decede && !mineurSaisi && !accordRegistre && <p className="small" style={{ margin: 0 }}>Case non cochée : la fiche restera dans votre famille.</p>}
              <button type="button" className="btn" disabled={envoi} onClick={() => ajouter(null)}>{envoi ? 'Un instant…' : 'Ajouter à la famille'}</button>
              <button type="button" className="lien" onClick={() => setEtape(2)}>Modifier</button>
            </div>)}
        {errG && <p className="erreur" role="alert">{errG}</p>}
      </>)}

      {/* ---------- C'est fait ---------- */}
      {etape === 4 && cree && (
        <div className="pr-fait" role="status">
          <p className="pr-fait-t"><b>C’est fait.</b> {beau(f.prenom)} est dans le fromager de la famille.</p>
          {cree.note && <p className="small">{cree.note}</p>}
          {/* La photo d'un mineur reste à ses parents (règle existante) : on ne la propose pas ici */}
          {!mineurSaisi && (
            <div className="pr-photo"><p className="pr-sous">Une photo ? (facultatif)</p>
              <ChoixPhoto personneId={cree.id} actuelle={null} quoi="sa photo" /></div>)}
          <div className="pr-actions">
            <button type="button" className="btn" onClick={onFermer}>Terminé</button>
            <button type="button" className="btn o" onClick={recommencer}>Ajouter un autre proche</button>
          </div>
        </div>)}
      {etape < 3 && errG && <p className="erreur" role="alert">{errG}</p>}
    </div>
  );
  if (!dansFeuille) return corps;
  return <Feuille titre={moiMeme ? 'Ajouter un proche' : `Ajouter à la famille ${de(qui)}`} fermer={onFermer}>{corps}</Feuille>;
}

/* =====================================================================
   LA FICHE D'UN PROCHE
   ===================================================================== */
// « vous » se conjugue : « Vous avez gardé votre version », « Mamy a gardé sa version »
const PHRASE: Record<string, (par: string, x: string, v: boolean, e: string) => string> = {
  ajout: (par, x, v, e) => `Ajouté${e} par ${par}`,
  correction: (par, x, v, e) => `Complété${e} par ${par}${x}`,
  proposition: (par, x, v) => `${par} ${v ? 'avez' : 'a'} proposé une autre version${x}`,
  gardee: (par, x, v) => `${par} ${v ? 'avez gardé votre' : 'a gardé sa'} version${x}`,
  acceptee: (par, x, v) => `${par} ${v ? 'avez' : 'a'} pris la proposition${x}`,
  tranchee: (par, x, v) => `La maison a tranché${v ? ' (vous)' : ` : ${par}`}${x}`,
  reclamation: (par, x, v, e) => v ? 'Vous avez retrouvé votre fiche : vous la tenez vous-même' : `${par} a retrouvé sa fiche et la tient ${e ? 'elle' : 'lui'}-même`,
  // la personne qui l'avait ajoutée a quitté la maison : la fiche est confiée au dernier proche qui l'a complétée
  confiee: (par, x, v) => v ? 'Confiée à vous : la personne qui l’avait ajoutée a quitté la maison' : `Confiée à ${par} : la personne qui l’avait ajoutée a quitté la maison`,
};
const qui_ = (par: string) => (par === 'vous' ? 'vous' : joli(par));

export function Historique({ lignes, sexe }: { lignes: Ligne[]; sexe?: string | null }) {
  if (!lignes.length) return null;
  return (
    <ol className="pr-histo" aria-label="Qui a rempli cette fiche">
      {lignes.map((h, i) => {
        const x = h.champs?.length && h.action !== 'ajout' ? ` (${h.champs.map((c) => LIB_CHAMP[c] ?? c).join(', ')})` : '';
        const t = (PHRASE[h.action] ?? PHRASE.correction)(qui_(h.par), x, h.par === 'vous', sexe === 'F' ? 'e' : '');
        return <li key={i}><span>{t.charAt(0).toUpperCase() + t.slice(1)}</span><small>le {dateLongue(h.le)}</small></li>;
      })}
    </ol>
  );
}

/** Un désaccord : deux versions côte à côte, et les gestes permis à qui regarde. */
export function LigneDesaccord({ d, onFait, avecNom, trancher }: { d: Desaccord; onFait: (msg: string) => void; avecNom?: boolean; trancher?: boolean }) {
  const sb = sbClient();
  const [occupe, setOccupe] = useState(false);
  const [err, setErr] = useState('');
  const repondre = async (choix: 'prendre' | 'garder' | 'retirer') => {
    setOccupe(true); setErr('');
    const { data, error } = await sb.rpc('repondre_desaccord', { p_id: d.id, p_choix: choix });
    setOccupe(false);
    if (error) return setErr(messageErreur(error));
    signalerChangementFamille();
    onFait(data === 'a_trancher' ? 'Vous gardez votre version. La fiche reste « à vérifier » : le pôle Culture ou le secrétariat tranchera.'
      : data === 'retiree' ? 'Votre proposition est retirée.'
        : choix === 'prendre' ? 'C’est corrigé avec la nouvelle version.' : 'La fiche garde sa première version.');
  };
  return (
    <div className="pr-desaccord">
      <p className="pr-d-t">{avecNom && d.personne ? <><b>{d.personne}</b> · </> : null}{d.libelle.charAt(0).toUpperCase() + d.libelle.slice(1)}</p>
      <div className="pr-versions">
        <div><small>Noté par {qui_(d.actuel_par)}</small><b>{d.actuel}</b></div>
        <div><small>Proposé par {qui_(d.propose_par)}</small><b>{d.propose}</b></div>
      </div>
      {d.statut === 'a_trancher' && !trancher && <p className="small" style={{ margin: 0 }}>La maison (pôle Culture ou secrétariat) va trancher. Vous serez prévenu.</p>}
      <div className="pr-actions serre">
        {(d.a_moi || trancher) && (<>
          <button type="button" className="btn sm" disabled={occupe} onClick={() => repondre('garder')}>{trancher ? 'Garder la première' : 'Garder la mienne'}</button>
          <button type="button" className="btn o sm" disabled={occupe} onClick={() => repondre('prendre')}>{trancher ? 'Prendre la proposition' : `Prendre celle de ${qui_(d.propose_par)}`}</button>
        </>)}
        {d.de_moi && !trancher && <button type="button" className="lien" disabled={occupe} onClick={() => repondre('retirer')}>Retirer ma proposition</button>}
      </div>
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

/** Ce que la famille sait, en lignes courtes. */
function Faits({ p }: { p: FicheProcheT }) {
  const n = p.date_naissance ? `le ${dateLongue(p.date_naissance)}` : p.annee_naissance ? `en ${p.annee_naissance}` : null;
  const lignes: [string, string | null][] = [
    ['Naissance', n ? `${p.sexe === 'F' ? 'Née' : p.sexe === 'M' ? 'Né' : 'Né(e)'} ${n}` : null],
    ['Village', p.village ?? null],
    ['En vie ?', p.decede ? `${p.sexe === 'F' ? 'Décédée' : p.sexe === 'M' ? 'Décédé' : 'Décédé(e)'}${p.annee_deces ? ` en ${p.annee_deces}` : ''}` : p.niveau === 'mineur' ? null : 'En vie'],
  ];
  const vus = lignes.filter(([, v]) => v);
  if (!vus.length) return <p className="muted" style={{ margin: 0 }}>Peu de choses encore : complétez ce que vous savez.</p>;
  return <dl className="pr-faits">{vus.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** Compléter ou corriger (fiche sans compte) : les mêmes champs que l'ajout. */
function Completer({ p, onFini, onAnnuler }: { p: FicheProcheT; onFini: (msg: string, ok: boolean) => void; onAnnuler: () => void }) {
  const sb = sbClient();
  const [f, setF] = useState({
    prenom: beau(p.prenom), nom: beau(p.nom), nomUsage: beau(p.nom_usage), sexe: (p.sexe ?? '') as '' | 'F' | 'M',
    annee: p.annee_naissance ?? null as number | null, date: p.date_naissance ?? '', naissance: p.date_naissance ? 'date' : 'annee',
    anneeDeces: p.annee_deces ?? null as number | null, villageNom: p.village ?? '', village: p.village_id ?? null as number | null, lieu: null as Lieu | null,
  });
  const [envoi, setEnvoi] = useState(false); const [err, setErr] = useState('');
  const enregistrer = async () => {
    if (!f.prenom.trim()) return setErr('Le prénom ne peut pas être vide.');
    setEnvoi(true); setErr('');
    const v = await resoudreVillage(f.villageNom, f.village, f.lieu);
    if (v.error) { setEnvoi(false); return setErr(messageErreur(v.error)); }
    // On n'envoie que ce qui a changé : rien ne bouge sans raison
    const d: Record<string, any> = {};
    const diff = (k: string, nouv: any, anc: any) => { if ((nouv ?? '') !== (anc ?? '')) d[k] = nouv ?? ''; };
    diff('prenom', f.prenom.trim(), beau(p.prenom)); diff('nom', f.nom.trim(), beau(p.nom));
    if (p.sexe === 'F' || f.sexe === 'F') diff('nom_usage', f.nomUsage.trim(), beau(p.nom_usage));
    diff('sexe', f.sexe, p.sexe ?? '');
    if (f.naissance === 'date') diff('date_naissance', f.date, p.date_naissance ?? '');
    else diff('annee_naissance', f.annee ?? '', p.annee_naissance ?? '');
    diff('village_id', v.id ?? '', p.village_id ?? '');
    if (p.decede) diff('annee_deces', f.anneeDeces ?? '', p.annee_deces ?? '');
    if (!Object.keys(d).length) { setEnvoi(false); return onFini('Rien n’a changé.', true); }
    if ('date_naissance' in d || 'annee_naissance' in d) {
      const t = confirmationMajorite(beau(p.prenom), { date: p.date_naissance, annee: p.annee_naissance },
        f.naissance === 'date' ? { date: f.date || null, annee: null } : { date: null, annee: f.annee });
      if (t && !window.confirm(t)) { setEnvoi(false); return; }
    }
    const { data, error } = await sb.rpc('completer_proche', { p_id: p.id, p_donnees: d });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    const r = data as { enregistres: string[]; en_desaccord: string[] };
    signalerChangementFamille();
    const tenus = (r.en_desaccord ?? []).map((c) => LIB_CHAMP[c] ?? c);
    onFini(tenus.length
      ? `${r.enregistres?.length ? 'Enregistré. ' : ''}Pour ${tenus.join(', ')}, une autre personne avait déjà noté autre chose : votre version lui est proposée et la fiche est « à vérifier ». Rien n’est remplacé en silence.`
      : 'C’est enregistré. Merci : le fromager est plus juste.', !tenus.length);
  };
  return (
    <div className="pr-completer">
      <div className="grille2">
        <label className="champ"><span>Prénom</span><input className="input" value={f.prenom} maxLength={80} onChange={(e) => setF({ ...f, prenom: e.target.value })} /></label>
        <label className="champ"><span>Nom</span><input className="input" value={f.nom} maxLength={80} onChange={(e) => setF({ ...f, nom: e.target.value })} /></label>
      </div>
      {f.sexe === 'F' && !p.mineur && <label className="champ"><span>Nom d’épouse <small className="muted">(facultatif)</small></span>
        <input className="input" value={f.nomUsage} maxLength={80} onChange={(e) => setF({ ...f, nomUsage: e.target.value })} /></label>}
      <div className="champ"><span>Une femme ou un homme</span>
        <Tuiles petites label="Une femme ou un homme" valeur={f.sexe} onChange={(v) => setF({ ...f, sexe: v || f.sexe })} options={[{ v: 'F', t: 'Une femme' }, { v: 'M', t: 'Un homme' }]} /></div>
      <div className="champ"><span>Naissance</span>
        <Tuiles petites label="Naissance" valeur={f.naissance} onChange={(v) => setF({ ...f, naissance: v })} options={[{ v: 'annee', t: 'L’année' }, { v: 'date', t: 'La date exacte' }]} />
        {f.naissance === 'annee' ? <ChoixAnnee label="Année de naissance" valeur={f.annee} onChange={(v) => setF({ ...f, annee: v })} min={1880} />
          : <DateTrois label="Date de naissance" valeur={f.date} onChange={(v) => setF({ ...f, date: v })} anneeMin={1900} />}
      </div>
      {p.decede && <label className="champ"><span>Année du décès</span><ChoixAnnee label="Année du décès" valeur={f.anneeDeces} onChange={(v) => setF({ ...f, anneeDeces: v })} min={1880} /></label>}
      <ChoixVillage valeur={f.villageNom} label="Son village" onChange={(nom, id, lieu) => setF({ ...f, villageNom: nom, village: id, lieu: lieu ?? null })} />
      <p className="pr-note">Ce que quelqu’un d’autre a déjà noté ne se remplace pas : votre version lui est proposée, et la fiche passe « à vérifier ».</p>
      {err && <p className="erreur" role="alert">{err}</p>}
      <div className="pr-actions">
        <button type="button" className="btn" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
        <button type="button" className="lien" onClick={onAnnuler}>Annuler</button>
      </div>
    </div>
  );
}

/** La fiche d'un proche, dans une feuille. `lien` : « Mon frère », « Neveu »… (calculé par l'écran qui l'ouvre). */
export function FicheProche({ id, lien, onFermer, onVoirFromager }: {
  id: string; lien?: string | null; onFermer: () => void; onVoirFromager?: (p: { id: string; nom: string }) => void;
}) {
  const sb = sbClient();
  const [p, setP] = useState<FicheProcheT | null>(null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<'voir' | 'completer' | { ajout: LienProche | undefined } | 'deces'>('voir');
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const [deces, setDeces] = useState({ date: '', message: '' });
  const [occupe, setOccupe] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('fiche_proche', { p: id });
    if (error) return setErr(absente(error) ? 'Cette fiche s’ouvrira dès que la maison aura préparé la base.' : messageErreur(error));
    setErr(''); setP(data as FicheProcheT);
  }, [sb, id]);
  useEffect(() => { charger(); }, [charger]);
  useChangementFamille(charger);

  const nom = p ? nomDe(p) || (p.niveau === 'mineur' ? beau(p.prenom) : 'Sans nom') : '';
  const titre = p ? nom : 'Fiche';
  if (mode !== 'voir' && typeof mode === 'object' && p)
    return <AjouterProche depuis={p.id} nomDepuis={beau(p.prenom) || nom} lien={mode.ajout} onFermer={() => { setMode('voir'); charger(); }} />;

  const signaler = async () => {
    if (!p) return;
    setOccupe(true);
    const { error } = await sb.rpc('signaler_deces', { p_personne: p.id, p_date: deces.date || null, p_message: deces.message.trim() || null });
    setOccupe(false);
    if (error) return setMsg({ t: messageErreur(error), ok: false });
    setMode('voir'); setMsg({ t: 'C’est transmis. La maison vous appelle très vite.', ok: true });
  };

  const plp = placerParents(p?.parents as Personne[] | undefined);
  const pere = plp.pere ?? (plp.complet ? plp.neutres[0] : undefined); const mere = plp.mere ?? (plp.complet ? plp.neutres[plp.pere ? 0 : 1] : undefined);
  // Vague 5 (P17-7) : écrire à un proche qui a son compte, comme depuis un contact (règles de la messagerie : mineurs, blocages)
  const ecrire = async () => {
    if (!p) return;
    setMsg(null); setOccupe(true);
    const { data, error } = await sb.rpc('ecrire_a_personne', { p_personne: p.id });
    setOccupe(false);
    if (error || !data) {
      const m = String(error?.message ?? '');
      return setMsg({ ok: false, t: /porteurs de la carte/i.test(m) ? 'La messagerie est réservée aux porteurs de la carte : votre carte doit être active pour écrire.'
        : /Charte/i.test(m) ? 'Signez d’abord la charte dans votre espace pour utiliser la messagerie.'
        : /^Conversation impossible/.test(m) ? 'La conversation n’est pas possible ici (un adulte et un mineur ne s’écrivent pas dans la messagerie, ou ce compte n’est pas actif). Écrivez plutôt à son parent, ou à la maison.' : messageErreur(error) });
    }
    onFermer();
    window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: data, avec: nom } }));
  };
  const a = (l: LienProche | undefined) => () => { setMsg(null); setMode({ ajout: l }); };
  // « Notre enfant » : l'enfant de mon conjoint, mot réservé à ses parents (fiche_proche ne le dit qu'à eux)
  const sous = p ? [p.notre_enfant ? 'Notre enfant' : null, lien, p.decede ? null : p.annee_naissance ? `${p.sexe === 'F' ? 'née' : p.sexe === 'M' ? 'né' : 'né(e)'} en ${p.annee_naissance}` : null, p.village].filter(Boolean).join(' · ') : '';
  return (
    <Feuille titre={titre} fermer={onFermer}>
      {err && <p className="erreur" role="alert">{err}</p>}
      {!p && !err && <div className="squel" style={{ height: 160 }} aria-hidden="true" />}
      {p && (
        <div className="pr-fiche">
          <div className="pr-entete">
            <span className="pr-av" data-t={0}><Avatar photo={p.photo} initiales={initiales(p.prenom, p.nom_usage || p.nom)} /></span>
            <div>
              {sous && <p className="pr-sous-titre">{sous}</p>}
              {p.niveau === 'mineur' && <span className="pr-signe mineur"><i aria-hidden="true" />Mineur : visible de sa famille seulement</span>}
            </div>
          </div>
          {msg && <p className={msg.ok ? 'succes' : 'pr-info'} role="status" aria-live="polite">{msg.t}</p>}

          {p.a_verifier && p.desaccords.length > 0 && (
            <section className="pr-verifier" aria-labelledby="pr-v-t">
              <h3 id="pr-v-t"><i aria-hidden="true" />À vérifier</h3>
              <p className="small" style={{ margin: 0 }}>Deux versions ne s’accordent pas. Rien n’a été remplacé.</p>
              {p.desaccords.map((d) => <LigneDesaccord key={d.id} d={d} trancher={p.droits.trancher && !d.a_moi && !d.de_moi}
                onFait={(t) => { setMsg({ t, ok: true }); charger(); }} />)}
            </section>)}

          {mode === 'completer' ? (
            <Completer p={p} onAnnuler={() => setMode('voir')} onFini={(t, ok) => { setMode('voir'); setMsg({ t, ok }); charger(); }} />
          ) : mode === 'deces' ? (
            <div className="pr-deces" role="group" aria-label={`Signaler le décès de ${beau(p.prenom)}`}>
              <p>Nous partageons votre peine. Dites-nous simplement ce qui s’est passé : la maison vous appelle. Vous n’avez rien d’autre à faire.</p>
              <label className="champ"><span>Date du décès (si vous la connaissez)</span>
                <input className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={deces.date} onChange={(e) => setDeces({ ...deces, date: e.target.value })} /></label>
              <label className="champ"><span>Un mot pour la maison (facultatif)</span>
                <textarea className="input" rows={3} maxLength={500} value={deces.message} onChange={(e) => setDeces({ ...deces, message: e.target.value })} /></label>
              <div className="pr-actions"><button type="button" className="btn" disabled={occupe} onClick={signaler}>Prévenir la maison</button>
                <button type="button" className="lien" onClick={() => setMode('voir')}>Annuler</button></div>
            </div>
          ) : (<>
            <Faits p={p} />
            {/* « Mes racines » (décision du président, 30/12) : pays, jamais les papiers ; visibilité au choix */}
            <Racines personneId={p.moi ? null : p.id} moi={!!p.moi} prenom={beau(p.prenom)} sexe={p.sexe} mineur={!!p.mineur || p.niveau === 'mineur'} />
            {p.compte && !p.moi && <p className="pr-note">{beau(p.prenom)} a son compte : {p.sexe === 'F' ? 'elle tient elle-même sa fiche' : p.sexe === 'M' ? 'il tient lui-même sa fiche' : `c’est ${beau(p.prenom) || 'cette personne'} qui tient sa fiche`}.</p>}
            {p.compte && !p.moi && !p.decede && (!(p.niveau === 'mineur' || p.mineur) || p.niveau === 'complet') && (
              <button type="button" className="btn pr-ecrire" disabled={occupe} onClick={ecrire}>Écrire à {beau(p.prenom) || nom}</button>)}
            {(p.droits.completer || p.droits.ajouter || onVoirFromager || p.droits.signaler_deces) && (
              <ul className="pr-gestes">
                {p.droits.completer && <li><button type="button" onClick={() => { setMsg(null); setMode('completer'); }}>
                  <Ico d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /><span>Compléter ou corriger<small>Ce que quelqu’un a déjà noté ne se remplace pas en silence.</small></span></button></li>}
                {p.droits.ajouter && <li><button type="button" onClick={a('enfant')}><Ico d="M12 5v14M5 12h14" /><span>Ajouter {p.moi ? 'mon' : 'son'} enfant</span></button></li>}
                {p.droits.ajouter && !plp.complet && <li><button type="button" onClick={a(plp.neutres.length ? undefined : !pere ? 'pere' : 'mere')}><Ico d="M12 19V9M8 12l4-4 4 4M5 5h14" />
                  <span>Ajouter {p.moi ? 'mes' : 'ses'} parents<small>{plp.neutres.length ? `Son autre parent (${beau(plp.neutres[0].prenom) || 'un parent'} est déjà relié)` : !pere && !mere ? 'Son père, puis sa mère' : !pere ? 'Son père' : 'Sa mère'}</small></span></button></li>}
                {p.droits.ajouter && <li><button type="button" onClick={a('conjoint')}><Ico d="M8 12a4 4 0 1 0 0 .1M16 12a4 4 0 1 0 0 .1" /><span>Ajouter {p.moi ? 'mon' : 'son'} conjoint</span></button></li>}
                {p.droits.ajouter && plp.aUnParent && <li><button type="button" onClick={a('frere_soeur')}><Ico d="M7 20v-6M17 20v-6M4 10h16M12 10V4" /><span>Ajouter un frère ou une sœur</span></button></li>}
                {onVoirFromager && !p.moi && <li><button type="button" onClick={() => { onFermer(); onVoirFromager({ id: p.id, nom }); }}><Ico d="M3.5 9.2C3.5 6.6 7.3 4.5 12 4.5s8.5 2.1 8.5 4.7c0 1-.9 1.6-2.4 1.6H5.9c-1.5 0-2.4-.6-2.4-1.6zM12 10.8v8" /><span>Voir son fromager</span></button></li>}
                {p.droits.signaler_deces && <li><button type="button" onClick={() => { setMsg(null); setMode('deces'); }}><Ico d="M12 4v16M7 9h10" /><span>Signaler un décès<small>La maison appelle la famille, puis l’inscrit.</small></span></button></li>}
              </ul>)}
            {p.historique.length > 0 && (<section aria-labelledby="pr-h-t"><h3 className="pr-h3" id="pr-h-t">Qui a rempli cette fiche</h3><Historique lignes={p.historique} sexe={p.sexe} /></section>)}
            {p.niveau !== 'mineur' && <MiniFromager personne={p.id} nom={nom} />}
          </>)}
        </div>)}
    </Feuille>
  );
}

function Ico({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}

/* =====================================================================
   MES DÉSACCORDS (en tête de « Ma famille »)
   ===================================================================== */
export function MesDesaccords({ onOuvrir }: { onOuvrir?: (id: string) => void }) {
  const sb = sbClient();
  const [liste, setListe] = useState<Desaccord[]>([]);
  const [msg, setMsg] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_desaccords');
    if (!error) setListe((data as Desaccord[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useChangementFamille(charger);
  if (!liste.length && !msg) return null;
  const aMoi = liste.filter((d) => d.a_moi);
  return (
    <section className="fa-section pr-mes-d" style={{ padding: 0 }} aria-labelledby="pr-md-t">
      <header><div><h2 id="pr-md-t">À vérifier dans votre famille</h2>
        <p>{aMoi.length ? 'Un proche propose une autre version de ce que vous aviez noté. Gardez la vôtre ou prenez la sienne.' : 'Vos propositions attendent une réponse.'}</p></div></header>
      {msg && <p className="succes" role="status">{msg}</p>}
      {liste.map((d) => (
        <div key={d.id} className="pr-md-ligne">
          <LigneDesaccord d={d} avecNom onFait={(t) => { setMsg(t); charger(); }} />
          {onOuvrir && d.personne_id && <button type="button" className="lien" onClick={() => onOuvrir(d.personne_id!)}>Voir la fiche</button>}
        </div>))}
    </section>
  );
}

/* =====================================================================
   CONJOINT DÉJÀ INSCRIT (retours du président, 28/12, 3 h 54)
   « Elle a dit que c'est la bonne personne : elle n'a plus rien à remplir pour son mari, et elle avance. »
   Une demande de lien (demander_rattachement), rien d'autre. Le lien reste « en attente » jusqu'à la confirmation ;
   l'inscription continue. À la confirmation, les fiches que chacun avait saisies pour l'autre sont réunies (base).
   ===================================================================== */
type Ratt = { id: string; vers?: string; relation: string; statut: string; le: string };
export function ConjointInscrit({ onVillage, onPasInscrit, onEtat, titre = 'Votre conjoint est-il déjà membre ?' }: {
  onVillage?: (village: string) => void; onPasInscrit?: (saisie: string) => void; onEtat?: (e: 'libre' | 'attente' | 'confirme') => void; titre?: string;
}) {
  const sb = sbClient();
  const [fam, setFam] = useState<Fiche | null>(null);
  const [choix, setChoix] = useState<{ cible: any; numero: string }>({ cible: null, numero: '' });
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(async () => { const { data } = await sb.rpc('ma_fiche_famille'); if (data) setFam(data as Fiche); }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useChangementFamille(charger);
  const membre = (fam?.conjoints ?? []).find((c) => c.est_membre && !c.decede);
  const attente = ((fam?.rattachements?.envoyees ?? []) as Ratt[]).find((r) => r.relation === 'conjoint' && r.statut === 'en_attente');
  const etat: 'libre' | 'attente' | 'confirme' = membre ? 'confirme' : attente ? 'attente' : 'libre';
  const avant = useRef(etat);
  useEffect(() => { onEtat?.(etat); if (avant.current === 'attente' && etat === 'confirme') signalerChangementFamille(); avant.current = etat; }, [etat]); // eslint-disable-line react-hooks/exhaustive-deps
  // Filet si le temps réel est coupé : on regarde de temps en temps tant que l'on attend
  useEffect(() => { if (etat !== 'attente') return; const t = setInterval(charger, 30000); return () => clearInterval(t); }, [etat, charger]);
  const envoyer = async () => {
    setErr('');
    if (!choix.cible && !/^DK-\d{4}-\d{3,5}$/i.test(choix.numero.trim())) return setErr('Tapez son prénom et son nom, puis touchez la bonne personne dans la liste (ou son numéro DK-…).');
    setEnvoi(true);
    const { error } = await sb.rpc('demander_rattachement', choix.cible ? { p_relation: 'conjoint', p_cible: choix.cible.id }
      : { p_relation: 'conjoint', p_numero_membre: choix.numero.trim().toUpperCase() });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    if (choix.cible?.village) onVillage?.(choix.cible.village);
    await charger();
  };
  if (!fam) return null;
  if (membre) return <p className="pr-confirme" role="status"><i aria-hidden="true" />{nomDe(membre)} a confirmé : vous êtes reliés. Votre fromager est à jour.</p>;
  if (attente) return (
    <div className="pr-conjoint">
      <p className="pr-attente" role="status"><i aria-hidden="true" />{joli(attente.vers) || 'Votre conjoint'} : en attente de sa confirmation.</p>
      <p style={{ margin: 0 }}>Vous n’avez rien d’autre à remplir pour {joli(attente.vers)?.split(' ')[0] || 'lui'}. Continuez votre inscription : dès qu’il confirme, vous êtes reliés et votre fromager se met à jour tout seul.</p>
      <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={async () => { await sb.rpc('annuler_rattachement', { p_demande: attente.id }); charger(); }}>Ce n’est pas la bonne personne : annuler</button>
    </div>);
  return (
    <div className="pr-conjoint">
      <h3>{titre}</h3>
      <p style={{ margin: 0 }} className="muted">Retrouvez-le : vous n’aurez rien à ressaisir pour lui, ses informations sont déjà dans la maison.</p>
      <ChercherProche valeur={choix} erreur={err} onChange={(v) => { setChoix(v); setErr(''); }}
        libellePasInscrit="Il n’est pas encore membre : je l’ajoute" onPasInscrit={(s) => onPasInscrit?.(s)} />
      <div className="pr-actions"><button type="button" className="btn" disabled={envoi || (!choix.cible && !choix.numero.trim())} onClick={envoyer}>{envoi ? 'Un instant…' : 'C’est mon conjoint'}</button></div>
    </div>);
}
