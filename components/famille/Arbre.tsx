'use client';
/* L'arbre de ma famille : génération par génération, cartes reliées, défilement horizontal.
   Données : arbre(p_personne, p_generations, p_collateraux) — la base filtre ce que chacun voit.
   famille_proches (28/12) : toucher une personne ouvre sa fiche (FicheProche : qui l'a remplie, compléter, ajouter autour) ;
   une case « + Ajouter » ouvre l'ajout en 3 étapes (AjouterProche).
   Vérification du 28/12 (« plus de différences ») : aucun signe « a un compte » / « ajouté par la famille » sur les cartes ;
   qui a rempli la fiche reste dans son historique, lu par la famille. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Personne, PICTOS, datesTexte, decedeTexte, messageErreur, nomComplet, sbClient } from './commun';
import { AjouterProche, FicheProche, type LienProche } from './Proches';
import { useChangementFamille } from './Doublons';
import { Avatar } from './Photo';

type Lien = { de: string; vers: string; type: 'parent' | 'conjoint'; qualite?: string | null };
type Donnees = { racine: string; generations: number; noeuds: Personne[] | null; liens: Lien[] };
type Case = { k: string; vide?: false; p: Personne } | { k: string; vide: true; role: 'pere' | 'mere' | 'enfant' | 'parent'; pour?: string | null; libelle: string };
/** « john » → « John », « badji » → « BADJI » (l'affichage seulement). */
const beauPrenom = (x?: string | null) => (x ?? '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
// P17-9 : « votre nom de naissance reste votre nom » : le fromager écrit le nom de naissance, le nom d'usage en second (« épouse Diémé »)
const beauNom = (p: Partial<Personne>) => [beauPrenom(p.prenom), (p.nom || p.nom_usage || '').toUpperCase().replace(/\s*\/\s*/g, ' / ')].filter(Boolean).join(' ');
const usageTexte = (p: Partial<Personne>) => p.nom && p.nom_usage && p.nom.trim().toLowerCase() !== p.nom_usage.trim().toLowerCase()
  ? `${p.sexe === 'M' ? 'époux' : 'épouse'} ${beauPrenom(p.nom_usage)}` : '';
type Trait = { d: string; conj?: boolean; c?: string; foyer?: boolean };
/** Retours du 28/12 : l'enfant de mon conjoint (lien « conjoint », virtuel, ou « alliance ») est NOTRE enfant.
 *  Il apparaît toujours, avec un fil pointillé de la couleur du couple ; aucun libellé d'alliance. */
const estFoyer = (l: { type: string; qualite?: string | null }) => l.type === 'parent' && (l.qualite === 'conjoint' || l.qualite === 'alliance');
const passee = (q?: string | null) => q === 'separes' || q === 'divorces';
/** Vague 5 (P17-1) : polygamie. Le lien virtuel « conjoint » vers l'enfant d'une COÉPOUSE est faux : cet enfant n'est pas le mien.
 *  On le retire (la base ne l'envoie plus, fromager.sql ; ceci protège d'une base pas encore à jour). L'enfant reste rattaché
 *  à ses vrais parents ; l'enfant de mon conjoint né d'une union passée reste « notre enfant » (décision du 28/12). */
function sansCoepouse(liens: Lien[]): Lien[] {
  const naissance = (l: Lien) => l.type === 'parent' && !estFoyer(l);
  const union = (a: string, b: string) => liens.some((l) => l.type === 'conjoint' && !passee(l.qualite) && ((l.de === a && l.vers === b) || (l.de === b && l.vers === a)));
  return liens.filter((l) => {
    if (!(l.type === 'parent' && l.qualite === 'conjoint')) return true;
    const parents = liens.filter((x) => naissance(x) && x.vers === l.vers).map((x) => x.de);
    // l'enfant a un parent (mon conjoint) ET un autre parent, lui aussi en union avec mon conjoint : enfant d'une coépouse
    return !parents.some((c) => union(c, l.de) && parents.some((o) => o !== c && o !== l.de && union(o, c)));
  });
}
/** Couleurs des couples : une par union, aux couleurs du site. */
const COULEURS = ['#1B283B', '#55663A', '#A0573C', '#6B4C7A', '#2F6F7A', '#8A6A2E', '#3E5C8A'];
const MON_COUPLE = '#947352';
const cleCouple = (a: string, b?: string) => (b ? [a, b].sort().join('|') : a);
/** Famille d'un frère ou d'une sœur : son conjoint et ses enfants (chargée à part, repliée par défaut). */
type SousFamille = { noeuds: Personne[]; liens: Lien[]; conjoints: number; enfants: number };

const NOM_GEN = (g: number, collat: boolean) => g === 0 ? 'Ma génération' : g === 1 ? (collat ? 'Mes parents, oncles et tantes' : 'Mes parents')
  : g === 2 ? 'Mes grands-parents' : g === 3 ? 'Mes arrière-grands-parents' : g === -1 ? 'Mes enfants' : g === -2 ? 'Mes petits-enfants'
    : g > 0 ? `${g} générations au-dessus` : `${-g} générations en dessous`;

/** `depart` : ouvrir sur une autre personne. `ancre` (back-office) : « Revenir » ramène à cette personne, jamais au fromager de qui regarde.
 *  `onMembre` : un membre inscrit du fromager devient cliquable (« Voir sa fiche ») : fiche du répertoire dans l'espace, dossier dans le back-office. */
export default function Arbre({ depart, ancre, onMembre, vueEquipe }: { depart?: { id: string; nom: string } | null; ancre?: boolean; onMembre?: (p: Personne, nom: string) => void; vueEquipe?: boolean } = {}) {
  const sb = sbClient();
  // Le foyer et les parents d'abord : 2 générations, sans oncles ni tantes ; on élargit à la demande.
  const [gens, setGens] = useState(2);
  const [collat, setCollat] = useState(false);
  const [sous, setSous] = useState<Record<string, SousFamille>>({});
  const [deplies, setDeplies] = useState<Set<string>>(new Set());
  const [data, setData] = useState<Donnees | null>(null);
  const [err, setErr] = useState('');
  const [chargement, setChargement] = useState(true);
  const [fiche, setFiche] = useState<{ id: string; lien: string } | null>(null);
  const [ajout, setAjout] = useState<{ depuis: string | null; lien?: LienProche; nom?: string } | null>(null);
  const [msg, setMsg] = useState('');
  const plan = useRef<HTMLDivElement>(null);
  const [traits, setTraits] = useState<Trait[]>([]);
  const [taille, setTaille] = useState({ w: 0, h: 0 });
  // « Tout voir » : l'arbre entier tient dans la largeur de l'écran ; toucher une fiche l'agrandit
  const [toutVoir, setToutVoir] = useState(true);
  const [largeur, setLargeur] = useState(0);
  const [viser, setViser] = useState<string | null>(null);
  const cadre = useRef<HTMLDivElement>(null);
  const tape = useRef<ReturnType<typeof setTimeout> | null>(null);
  const laisser = useRef(false);
  useEffect(() => () => { if (tape.current) clearTimeout(tape.current); }, []);
  // Voir l'arbre d'une autre personne (frère, épouse, enfant…) ; null = le mien
  const [centre, setCentre] = useState<{ id: string; nom: string } | null>(depart ?? null);
  // Qui regarde : toucher sa propre carte dans le fromager d'un autre (son épouse…) ramène à son fromager (retour du 28/12)
  const moi = useRef<string | null>(null);
  useEffect(() => { if (!moi.current) sb.rpc('ma_personne').then(({ data: id }) => { if (!moi.current && typeof id === 'string') moi.current = id; }); }, [sb]);

  const charger = useCallback(async () => {
    setChargement(true);
    const { data: d, error } = await sb.rpc('arbre', { p_personne: centre?.id ?? null, p_generations: gens, p_collateraux: collat });
    setChargement(false);
    if (error) { setErr(messageErreur(error)); setData(null); return; }
    const donnees = d as Donnees;
    if (!centre) moi.current = donnees.racine;
    setErr(''); setData(donnees);
    // Fratrie : on prépare en arrière-plan la famille de chacun (pour le compteur « 3 enfants »)
    const R = donnees.racine, liens = donnees.liens ?? [];
    const mesParents = liens.filter((l) => l.type === 'parent' && l.vers === R).map((l) => l.de);
    const freres = [...new Set(liens.filter((l) => l.type === 'parent' && mesParents.includes(l.de) && l.vers !== R).map((l) => l.vers))];
    const visibles = freres.filter((id) => { const n = donnees.noeuds?.find((x) => x.id === id); return n && n.niveau !== 'masque' && !n.masque && n.niveau !== 'mineur'; });
    const res = await Promise.all(visibles.map(async (id) => {
      const { data: x, error: e } = await sb.rpc('arbre', { p_personne: id, p_generations: 1, p_collateraux: false });
      return [id, e ? null : (x as Donnees)] as const;
    }));
    const m: Record<string, SousFamille> = {};
    res.forEach(([id, x]) => {
      if (!x?.noeuds) return;
      const ls = sansCoepouse(x.liens ?? []);
      const conj = new Set(ls.filter((l) => l.type === 'conjoint' && !passee(l.qualite) && (l.de === id || l.vers === id)).map((l) => (l.de === id ? l.vers : l.de)));
      const enf = new Set(ls.filter((l) => l.type === 'parent' && l.de === id).map((l) => l.vers));
      const garder = new Set([...conj, ...enf]);
      const noeuds = x.noeuds.filter((n) => garder.has(n.id) && n.id !== R).map((n) => ({ ...n, generation: enf.has(n.id) ? -1 : 0 }));
      const ids = new Set([id, ...noeuds.map((n) => n.id)]);
      m[id] = { noeuds, liens: ls.filter((l) => ids.has(l.de) && ids.has(l.vers) && (l.type === 'conjoint' ? (l.de === id || l.vers === id) : enf.has(l.vers))),
        conjoints: [...conj].filter((c) => c !== R).length, enfants: [...enf].filter((c) => c !== R).length };
    });
    setSous(m);
  }, [sb, gens, collat, centre]);
  useEffect(() => { charger(); }, [charger]);
  useChangementFamille(charger);

  /* ---------- Vue : la famille des frères et sœurs n'apparaît que dépliée ---------- */
  const vue = useMemo<Donnees | null>(() => {
    if (!data?.noeuds) return data;
    const R = data.racine, liens = sansCoepouse(data.liens ?? []);
    const mesParents = liens.filter((l) => l.type === 'parent' && l.vers === R && !estFoyer(l)).map((l) => l.de);
    const freres = new Set(liens.filter((l) => l.type === 'parent' && !estFoyer(l) && mesParents.includes(l.de) && l.vers !== R).map((l) => l.vers));
    const mesConj = new Set(liens.filter((l) => l.type === 'conjoint' && (l.de === R || l.vers === R)).map((l) => (l.de === R ? l.vers : l.de)));
    // conjoint d'un frère ou d'une sœur (et de personne d'autre de l'arbre) : replié tant que la famille n'est pas ouverte
    const replies = new Set<string>();
    data.noeuds.forEach((n) => {
      if (n.id === R || freres.has(n.id) || mesConj.has(n.id) || mesParents.includes(n.id) || (n.generation ?? 0) !== 0) return;
      const partenaires = liens.filter((l) => l.type === 'conjoint' && (l.de === n.id || l.vers === n.id)).map((l) => (l.de === n.id ? l.vers : l.de));
      const aEnfantsIci = liens.some((l) => l.type === 'parent' && l.de === n.id);
      if (partenaires.length && partenaires.every((x) => freres.has(x) && !deplies.has(x)) && !aEnfantsIci) replies.add(n.id);
    });
    let noeuds = data.noeuds.filter((n) => !replies.has(n.id));
    let tous = [...liens];
    deplies.forEach((id) => {
      const sf = sous[id]; if (!sf) return;
      const deja = new Set(noeuds.map((n) => n.id));
      noeuds = [...noeuds, ...sf.noeuds.filter((n) => !deja.has(n.id))];
      tous = [...tous, ...sf.liens];
    });
    /* Retours du 28/12 (11 h 57) : le fromager ne montre que NOTRE famille. La famille d'une personne entrée par le mariage
       (ses parents, ses frères et sœurs, ses grands-parents…) ne s'affiche que quand on la touche : son fromager à elle.
       On garde : le même sang que la personne au centre (ses ancêtres et tout ce qui en descend), les conjoints de ce sang,
       les enfants de ces conjoints (nos enfants, même d'une autre union), et l'autre parent d'un enfant du sang (« Mère de Hawa »). */
    const enfantsDe = new Map<string, string[]>();
    tous.forEach((l) => { if (l.type === 'parent') enfantsDe.set(l.de, [...(enfantsDe.get(l.de) ?? []), l.vers]); });
    const ancetres = new Set<string>([R]); const pile = [R];
    while (pile.length) { const x = pile.pop()!;
      tous.forEach((l) => { if (l.type === 'parent' && l.vers === x && !estFoyer(l) && !ancetres.has(l.de)) { ancetres.add(l.de); pile.push(l.de); } }); }
    // sang réel (liens de naissance seulement) : c'est lui qui garde « l'autre parent » d'un demi-frère ; l'ex d'un conjoint reste chez lui
    const reel = new Set<string>(ancetres); const pileR = [...ancetres];
    while (pileR.length) { const x = pileR.pop()!;
      tous.forEach((l) => { if (l.type === 'parent' && l.de === x && !estFoyer(l) && !reel.has(l.vers)) { reel.add(l.vers); pileR.push(l.vers); } }); }
    // sang au sens large : aussi nos enfants d'une autre union et leurs descendants
    const sang = new Set<string>(ancetres); const pile2 = [...ancetres];
    while (pile2.length) { const x = pile2.pop()!; (enfantsDe.get(x) ?? []).forEach((e) => { if (!sang.has(e)) { sang.add(e); pile2.push(e); } }); }
    const garder = new Set<string>(sang);
    tous.forEach((l) => { if (l.type === 'conjoint') { if (sang.has(l.de)) garder.add(l.vers); if (sang.has(l.vers)) garder.add(l.de); } });
    [...garder].filter((x) => !sang.has(x)).forEach((c) => (enfantsDe.get(c) ?? []).forEach((e) => garder.add(e)));
    reel.forEach((x) => tous.forEach((l) => { if (l.type === 'parent' && l.vers === x && !estFoyer(l)) garder.add(l.de); }));
    noeuds = noeuds.filter((n) => garder.has(n.id));
    const ids = new Set(noeuds.map((n) => n.id));
    const vus = new Set<string>();
    tous = tous.filter((l) => { const k = `${l.de}|${l.vers}|${l.type}`; if (vus.has(k) || !ids.has(l.de) || !ids.has(l.vers)) return false; vus.add(k); return true; });
    return { ...data, noeuds, liens: tous };
  }, [data, sous, deplies]);

  /* ---------- Mise en rangées (génération par génération, couples côte à côte) ---------- */
  const brut = data;   // avant le filtre « notre famille » : pour nommer les deux parents d'un enfant (« Enfant de Famara et Diarra »)
  const { rangees, parentsDe, conjointsDe, liensRacine, freresSet, couleur, bande, teinte, couples, foyerDe, sang } = useMemo(() => {
    const vide = { rangees: [] as [number, Case[]][], parentsDe: new Map<string, string[]>(), conjointsDe: new Map<string, string[]>(), liensRacine: new Map<string, string>(), freresSet: new Set<string>(), couleur: new Map<string, string>(), bande: new Map<string, string>(), teinte: new Map<string, string>(), couples: [] as { cle: string; noms: string; c: string }[], foyerDe: new Map<string, string[]>(), sang: new Set<string>() };
    const data = vue;
    if (!data?.noeuds) return vide;
    const noeuds = data.noeuds;
    const parId = new Map(noeuds.map((n) => [n.id, n]));
    const parentsDe = new Map<string, string[]>(), enfantsDe = new Map<string, string[]>(), conjointsDe = new Map<string, string[]>();
    const ajoute = (m: Map<string, string[]>, k: string, v: string) => m.set(k, [...(m.get(k) ?? []), v]);
    const foyerDe = new Map<string, string[]>();   // enfant → le conjoint de son parent (notre enfant)
    for (const l of data.liens ?? []) {
      if (!parId.has(l.de) || !parId.has(l.vers)) continue;
      if (estFoyer(l)) { ajoute(foyerDe, l.vers, l.de); continue; }
      if (l.type === 'parent') { ajoute(parentsDe, l.vers, l.de); ajoute(enfantsDe, l.de, l.vers); }
      else { ajoute(conjointsDe, l.de, l.vers); ajoute(conjointsDe, l.vers, l.de); }
    }
    const R = data.racine;
    const mesParents = parentsDe.get(R) ?? [];
    const freres = new Set(mesParents.flatMap((p) => enfantsDe.get(p) ?? []).filter((x) => x !== R));
    const parGen = new Map<number, Personne[]>();
    noeuds.forEach((n) => { const g = n.generation ?? 0; parGen.set(g, [...(parGen.get(g) ?? []), n]); });
    const annee = (n: Personne) => n.annee_naissance ?? (n.date_naissance ? +n.date_naissance.slice(0, 4) : undefined);
    const pos = new Map<string, number>();
    const ordonner = (liste: Personne[], score: (n: Personne) => number | undefined) => {
      const res: Personne[] = []; const pris = new Set<string>();
      const ici = new Set(liste.map((n) => n.id));
      const poser = (n: Personne) => {
        if (pris.has(n.id)) return; pris.add(n.id); res.push(n);
        for (const c of conjointsDe.get(n.id) ?? []) { const cn = parId.get(c); if (cn && ici.has(c) && !pris.has(c) && score(cn) === undefined) poser(cn); }
      };
      liste.filter((n) => score(n) !== undefined)
        .sort((a, b) => (score(a)! - score(b)!) || ((annee(a) ?? 9999) - (annee(b) ?? 9999)) || ((a.sexe === 'M' ? 0 : 1) - (b.sexe === 'M' ? 0 : 1)))
        .forEach(poser);
      liste.forEach(poser);
      res.forEach((n, i) => pos.set(n.id, i));
      return res;
    };
    const moyenne = (ids: string[]) => { const v = ids.map((i) => pos.get(i)).filter((x): x is number => x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined; };
    const ordre = new Map<number, Personne[]>();
    const anneeR = annee(parId.get(R)!) ?? 0;
    ordre.set(0, ordonner(parGen.get(0) ?? [], (n) => n.id === R ? anneeR + 0.01 : freres.has(n.id) ? (annee(n) ?? anneeR - 0.5) : undefined));
    const gs = [...parGen.keys()];
    for (let g = 1; g <= Math.max(0, ...gs); g++) {
      const liste = parGen.get(g) ?? [];
      const base = (n: Personne) => moyenne(enfantsDe.get(n.id) ?? []);
      const scores = new Map(liste.map((n) => [n.id, base(n)]));
      const vals = [...scores.values()].filter((x): x is number => x !== undefined);
      const milieu = vals.length ? (Math.min(...vals) + Math.max(...vals)) / 2 : 0;
      liste.forEach((n) => {
        if (scores.get(n.id) !== undefined) return;
        const frere = (parentsDe.get(n.id) ?? []).flatMap((p) => enfantsDe.get(p) ?? []).find((x) => x !== n.id && scores.get(x) !== undefined);
        if (frere) { const s = scores.get(frere)!; scores.set(n.id, s <= milieu ? s - 0.5 : s + 0.5); }
      });
      ordre.set(g, ordonner(liste, (n) => scores.get(n.id)));
    }
    for (let g = -1; g >= Math.min(0, ...gs); g--) ordre.set(g, ordonner(parGen.get(g) ?? [], (n) => moyenne(parentsDe.get(n.id) ?? [])));

    // Relation de chaque carte avec moi
    const liensRacine = new Map<string, string>();
    // Vague 5 (P17-2, P27-7) : sexe non renseigné = mot neutre (« Mon parent », « Mon enfant »), jamais « Mon père ou Ma mère »
    const f = (n: Personne, h: string, fe: string, neutre?: string) => n.sexe === 'F' ? fe : n.sexe === 'M' ? h : (neutre ?? `${h} ou ${fe.charAt(0).toLowerCase()}${fe.slice(1)}`);
    const enf = new Set([...(enfantsDe.get(R) ?? []), ...[...foyerDe].filter(([, ps]) => ps.includes(R)).map(([e]) => e)]);
    const pEnf = new Set([...enf].flatMap((e) => enfantsDe.get(e) ?? []));
    const gp = new Set(mesParents.flatMap((p) => parentsDe.get(p) ?? []));
    const oncles = new Set([...gp].flatMap((g) => enfantsDe.get(g) ?? []).filter((x) => !mesParents.includes(x)));
    const neveux = new Set([...freres].flatMap((s) => enfantsDe.get(s) ?? []));
    // Vague 5 (P02/P07) : l'enfant d'un oncle ou d'une tante
    const cousins = new Set([...oncles].flatMap((o) => enfantsDe.get(o) ?? []).filter((x) => x !== R && !freres.has(x)));
    const beaux = new Set([...freres].flatMap((s) => conjointsDe.get(s) ?? []).filter((x) => x !== R));
    // Le conjoint de mon enfant : « Belle-fille » / « Gendre » (avant : « Famille »)
    const beauxEnfants = new Set([...enf].flatMap((e) => conjointsDe.get(e) ?? []).filter((x) => x !== R && !enf.has(x)));
    // Retours du 28/12 : la famille de mon conjoint (beaux-parents, beaux-frères et belles-sœurs)
    const mesConjoints = conjointsDe.get(R) ?? [];
    const beauxParents = new Set(mesConjoints.flatMap((c) => parentsDe.get(c) ?? []));
    const beauxFreres = new Set([...beauxParents].flatMap((b) => enfantsDe.get(b) ?? []).filter((x) => !mesConjoints.includes(x)));
    // L'autre parent d'un demi-frère ou d'une demi-sœur : « Mère de Hawa »
    const autresParents = new Map<string, string[]>();
    [...freres].forEach((s) => (parentsDe.get(s) ?? []).filter((p) => p !== R && !mesParents.includes(p)).forEach((p) => {
      autresParents.set(p, [...(autresParents.get(p) ?? []), beauPrenom(parId.get(s)?.prenom) || '…']);
    }));
    const deQui = (l: string[]) => l.length > 2 ? `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}` : l.join(' et ');
    // Union passée (séparés, divorcés) : « Ancien conjoint », jamais « Mon conjoint » (P13-2)
    const qualiteCouple = new Map<string, string | null | undefined>();
    (data.liens ?? []).forEach((l) => { if (l.type === 'conjoint') qualiteCouple.set(cleCouple(l.de, l.vers), l.qualite); });
    const exDe = (a: string, b: string) => passee(qualiteCouple.get(cleCouple(a, b)));
    // Demi-frère, demi-sœur : moins de parents en commun que les miens ; on dit par qui (« Demi-sœur (par Famara) »), comme la liste
    const parQui = (sid: string) => (parentsDe.get(sid) ?? []).filter((p) => mesParents.includes(p)).map((p) => beauPrenom(parId.get(p)?.prenom)).filter(Boolean);
    const estDemi = (sid: string) => mesParents.length > 0 && parQui(sid).length < mesParents.length;
    // Enfant de mon conjoint qui n'est pas le mien (enfant d'une coépouse) : « Enfant de Famara et Diarra », rattaché à ses vrais parents
    const tousNoms = new Map((brut?.noeuds ?? data.noeuds ?? []).map((n) => [n.id, n]));
    const parentsBruts = (cid: string) => (brut?.liens ?? data.liens ?? []).filter((l) => l.type === 'parent' && !estFoyer(l) && l.vers === cid).map((l) => beauPrenom(tousNoms.get(l.de)?.prenom)).filter(Boolean);
    const enfantDuConjoint = (cid: string) => !enf.has(cid) && (parentsDe.get(cid) ?? []).some((p) => (conjointsDe.get(R) ?? []).includes(p));
    noeuds.forEach((n) => {
      const id = n.id;
      liensRacine.set(id, id === R ? 'Moi' : mesParents.includes(id) ? f(n, 'Mon père', 'Ma mère', 'Mon parent')
        : freres.has(id) ? (estDemi(id) ? `${f(n, 'Demi-frère', 'Demi-sœur', 'Demi-frère ou demi-sœur')} (par ${deQui(parQui(id))})` : f(n, 'Mon frère', 'Ma sœur'))
        : (conjointsDe.get(R) ?? []).includes(id) ? (exDe(R, id) ? f(n, 'Ancien conjoint', 'Ancienne conjointe', 'Union passée') : f(n, 'Mon conjoint', 'Ma conjointe'))
          : enf.has(id) ? f(n, 'Mon fils', 'Ma fille', 'Mon enfant')
          : enfantDuConjoint(id) ? `Enfant de ${deQui(parentsBruts(id))}`
          : pEnf.has(id) ? f(n, 'Petit-fils', 'Petite-fille', 'Petit-enfant') : gp.has(id) ? f(n, 'Grand-père', 'Grand-mère', 'Grand-parent') : oncles.has(id) ? f(n, 'Oncle', 'Tante')
            : neveux.has(id) ? f(n, 'Neveu', 'Nièce') : cousins.has(id) ? f(n, 'Cousin', 'Cousine') : beaux.has(id) || beauxFreres.has(id) ? f(n, 'Beau-frère', 'Belle-sœur')
            : beauxEnfants.has(id) ? f(n, 'Gendre', 'Belle-fille', 'Conjoint de mon enfant')
            : beauxParents.has(id) ? f(n, 'Beau-père', 'Belle-mère', 'Beau-parent')
            : autresParents.has(id) ? f(n, `Père de ${deQui(autresParents.get(id)!)}`, `Mère de ${deQui(autresParents.get(id)!)}`, `Parent de ${deQui(autresParents.get(id)!)}`)
            : (n.generation ?? 0) >= 3 ? 'Aïeul' : 'Famille');
    });

    // Cases vides « + Ajouter »
    const sexeParents = mesParents.map((p) => parId.get(p)?.sexe);
    const rangees: [number, Case[]][] = [];
    const toutes = new Set([...ordre.keys(), -1, 1]);
    [...toutes].sort((a, b) => b - a).forEach((g) => {
      const cases: Case[] = (ordre.get(g) ?? []).map((p) => ({ k: p.id, p }));
      if (g === 1 && mesParents.length < 2) {
        // Vague 5 (P17-2) : deux parents reliés = rien à ajouter, même sans sexe ; un seul parent sans sexe = « mon autre parent »
        if (mesParents.length === 1 && !sexeParents[0]) cases.push({ k: 'v-parent', vide: true, role: 'parent', libelle: 'Ajouter mon autre parent' });
        else {
          if (!sexeParents.includes('M')) cases.unshift({ k: 'v-pere', vide: true, role: 'pere', libelle: 'Ajouter mon père' });
          if (!sexeParents.includes('F')) cases.push({ k: 'v-mere', vide: true, role: 'mere', libelle: 'Ajouter ma mère' });
        }
      }
      if (g === 2 && data.generations >= 2) {
        mesParents.forEach((pid) => {
          const p = parId.get(pid);
          if (!p || p.niveau !== 'complet' || p.modifiable === false || p.est_membre) return;
          const leurs = (parentsDe.get(pid) ?? []).map((x) => parId.get(x)?.sexe);
          if (leurs.length >= 2 || (leurs.length === 1 && !leurs[0])) return;
          const role = leurs.includes('M') ? 'mere' : 'pere';
          const c: Case = { k: `v-gp-${pid}`, vide: true, role, pour: pid, libelle: `Ajouter ${role === 'pere' ? 'le père' : 'la mère'} de ${p.prenom ?? 'mon parent'}` };
          if (p.sexe === 'M') cases.unshift(c); else cases.push(c);
        });
      }
      if (g === -1) cases.push({ k: 'v-enfant', vide: true, role: 'enfant', libelle: 'Ajouter un enfant' });
      if (cases.length) rangees.push([g, cases]);
    });
    // Couleurs : chaque couple (ou parent seul) a la sienne ; mon couple est en bronze
    const couleur = new Map<string, string>();
    const unions: { cle: string; g: number; ids: string[] }[] = [];
    const vu = new Set<string>();
    const ajouterUnion = (ids: string[]) => {
      const cle = cleCouple(ids[0], ids[1]); if (vu.has(cle)) return; vu.add(cle);
      const g = Math.max(...ids.map((i) => parId.get(i)?.generation ?? 0));
      unions.push({ cle, g, ids });
    };
    conjointsDe.forEach((cs, a) => cs.forEach((b) => ajouterUnion([a, b])));
    parentsDe.forEach((ps) => ajouterUnion(ps.slice(0, 2)));
    unions.sort((a, b) => (b.g - a.g) || ((pos.get(a.ids[0]) ?? 0) - (pos.get(b.ids[0]) ?? 0)));
    let k = 0;
    unions.forEach((u) => {
      if (u.ids.includes(R) && u.ids.length === 2) couleur.set(u.cle, MON_COUPLE);
      else couleur.set(u.cle, COULEURS[k++ % COULEURS.length]);
    });
    const bande = new Map<string, string>(), teinte = new Map<string, string>();
    noeuds.forEach((n) => {
      const ps = parentsDe.get(n.id) ?? [];
      if (ps.length) bande.set(n.id, couleur.get(cleCouple(ps[0], ps[1]))!);
      const cs = conjointsDe.get(n.id) ?? [];
      if (cs.length === 1) teinte.set(n.id, couleur.get(cleCouple(n.id, cs[0]))!);
      else if (!cs.length && ps.length) teinte.set(n.id, couleur.get(cleCouple(ps[0], ps[1]))!);
      if (!ps.length && cs.length === 1) bande.set(n.id, couleur.get(cleCouple(n.id, cs[0]))!);
    });
    const prenom = (id: string) => beauPrenom(parId.get(id)?.prenom) || '…';
    const couples = unions.filter((u) => u.ids.length === 2 || [...parentsDe.values()].some((ps) => ps.length === 1 && ps[0] === u.ids[0]))
      .map((u) => ({ cle: u.cle, noms: u.ids.length === 2
        ? (u.ids.every((i) => prenom(i) === '…') ? 'Un couple (fiches privées)' : `${prenom(u.ids[0])} et ${prenom(u.ids[1])}${passee(qualiteCouple.get(u.cle)) ? ' (union passée)' : ''}`)
        : `Enfants de ${prenom(u.ids[0])}`, c: couleur.get(u.cle)! }));
    // Même sang que la personne au centre : ses ancêtres et tout ce qui descend d'eux
    const ancetres = new Set<string>([R]); const pile = [R];
    while (pile.length) { const x = pile.pop()!; (parentsDe.get(x) ?? []).forEach((p) => { if (!ancetres.has(p)) { ancetres.add(p); pile.push(p); } }); }
    const sang = new Set<string>(ancetres); const pile2 = [...ancetres];
    while (pile2.length) { const x = pile2.pop()!; (enfantsDe.get(x) ?? []).forEach((e) => { if (!sang.has(e)) { sang.add(e); pile2.push(e); } }); }
    return { rangees, parentsDe, conjointsDe, liensRacine, freresSet: freres, couleur, bande, teinte, couples, foyerDe, sang };
  }, [vue, brut]);

  /* Rangée des enfants : « neveux et nièces » quand la famille d'un frère ou d'une sœur est dépliée */
  // Sur l'arbre d'une autre personne : « Son père », « Ses enfants »…
  // « Mon conjoint ou Ma conjointe » → « Son conjoint ou Sa conjointe » (chaque possessif, pas seulement le premier)
  const sien = (t: string) => (centre ? t.replace(/^Moi$/, centre.nom).replace(/\b(M|m)on /g, (_, m) => (m === 'M' ? 'Son ' : 'son ')).replace(/\b(M|m)a /g, (_, m) => (m === 'M' ? 'Sa ' : 'sa ')).replace(/\b(M|m)es /g, (_, m) => (m === 'M' ? 'Ses ' : 'ses ')) : t);
  const nomRangee = (g: number, cases: Case[]) => sien(nomRangee0(g, cases));
  const nomRangee0 = (g: number, cases: Case[]) => g === -1 && cases.some((c) => !c.vide && /^(Neveu|Nièce)$/.test(liensRacine.get(c.p.id) ?? ''))
    ? 'Mes enfants, neveux et nièces'
    // enfants d'une coépouse (vague 5, P17-1) : ils sont dans la rangée, mais ce ne sont pas « mes » enfants
    : g === -1 && cases.some((c) => !c.vide && /^Enfant de /.test(liensRacine.get(c.p.id) ?? '')) ? 'Mes enfants et ceux de mon conjoint' : NOM_GEN(g, collat);

  /* ---------- Traits entre les cartes (mesurés après rendu) ---------- */
  const mesurer = useCallback(() => {
    const el = plan.current; if (!el || !data) return;
    const boite = (id: string) => { const n = el.querySelector<HTMLElement>(`[data-id="${id}"]`); return n ? { x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight } : null; };
    const t: Trait[] = [];
    const faits = new Set<string>();
    conjointsDe.forEach((cs, a) => cs.forEach((b) => {
      const cle = [a, b].sort().join('|'); if (faits.has(cle)) return; faits.add(cle);
      const A = boite(a), B = boite(b); if (!A || !B || Math.abs(A.y - B.y) > 4) return;
      const [g, d] = A.x < B.x ? [A, B] : [B, A];
      const y = g.y + Math.min(g.h, d.h) / 2;
      t.push({ d: `M${g.x + g.w} ${y} H${d.x}`, conj: true, c: couleur.get(cleCouple(a, b)) });
    }));
    parentsDe.forEach((ps, enfant) => {
      const E = boite(enfant); if (!E) return;
      const P = ps.map(boite).filter((x): x is NonNullable<typeof x> => !!x);
      if (!P.length) return;
      const couple = P.length === 2 && Math.abs(P[0].y - P[1].y) < 4;
      const sources = couple ? [{ x: (P[0].x + P[0].w / 2 + P[1].x + P[1].w / 2) / 2, y: Math.max(P[0].y + P[0].h, P[1].y + P[1].h) }] : P.map((p) => ({ x: p.x + p.w / 2, y: p.y + p.h }));
      sources.forEach((s) => {
        const x2 = E.x + E.w / 2, y2 = E.y, m = (s.y + y2) / 2;
        t.push({ d: `M${s.x} ${s.y} C${s.x} ${m} ${x2} ${m} ${x2} ${y2}`, c: couleur.get(cleCouple(ps[0], ps[1])) });
      });
    });
    // Notre enfant : fil pointillé, de la couleur du couple (le parent et son conjoint), depuis le conjoint
    foyerDe.forEach((ps, enfant) => {
      const E = boite(enfant); if (!E) return;
      ps.forEach((p) => {
        const P = boite(p); if (!P) return;
        const parent = (parentsDe.get(enfant) ?? []).find((x) => (conjointsDe.get(p) ?? []).includes(x));
        const s = { x: P.x + P.w / 2, y: P.y + P.h }, x2 = E.x + E.w / 2, y2 = E.y, m = (s.y + y2) / 2;
        t.push({ d: `M${s.x} ${s.y} C${s.x} ${m} ${x2} ${m} ${x2} ${y2}`, foyer: true, c: parent ? couleur.get(cleCouple(p, parent)) : MON_COUPLE });
      });
    });
    setTraits(t); setTaille({ w: el.scrollWidth, h: el.scrollHeight });
  }, [data, vue, parentsDe, conjointsDe, couleur, foyerDe]);
  useLayoutEffect(() => { mesurer(); }, [mesurer, rangees]);
  useEffect(() => {
    const el = plan.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mesurer()); ro.observe(el); return () => ro.disconnect();
  }, [mesurer]);
  // centrer la vue sur « Moi » à l'ouverture
  useEffect(() => {
    const el = plan.current; if (!el || !data || toutVoir) return;
    const cible = el.querySelector<HTMLElement>(`[data-id="${viser ?? data.racine}"]`);
    const sc = cadre.current; if (cible && sc) sc.scrollLeft = cible.offsetLeft - sc.clientWidth / 2 + cible.offsetWidth / 2;
    if (viser && cible) cible.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  }, [data, toutVoir, viser]);
  useEffect(() => {
    const sc = cadre.current; if (!sc || typeof ResizeObserver === 'undefined') return;
    const utile = () => { const cs = getComputedStyle(sc); return sc.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0'); };
    const ro = new ResizeObserver(() => setLargeur(utile())); ro.observe(sc); setLargeur(utile()); return () => ro.disconnect();
  }, []);
  const echelle = toutVoir && taille.w > 0 && largeur > 0 ? Math.min(1, (largeur - 2) / taille.w) : 1;
  const reduit = echelle < 0.98;

  // Dans le fromager d'un autre (son épouse…, aussi depuis le répertoire), sa propre carte ramène à son fromager ; jamais en back-office
  const estMoi = (id: string) => !!centre && !vueEquipe && !!moi.current && id === moi.current;
  const versMoi = () => { setDeplies(new Set()); setViser(null); setToutVoir(true); setCentre(null); };

  const ouvrirCase = (c: Case) => {
    setMsg('');
    if (vueEquipe) return;
    if (c.vide) {
      // « Ajouter mon père », « Ajouter le père de … », « Ajouter un enfant » : l'ajout court, en 3 étapes au plus
      setAjout({ depuis: c.pour ?? centre?.id ?? null, lien: c.role === 'parent' ? undefined : c.role, nom: c.pour ? undefined : centre?.nom });
      return;
    }
    const p = c.p;
    if (p.niveau === 'masque' || p.masque || (p.id === data?.racine && !centre)) return;
    if (estMoi(p.id)) { versMoi(); return; }
    // Entré(e) dans la famille par le mariage (conjoint d'une personne du fromager, sans parents ici) : son arbre à lui, à elle
    if (p.id !== data?.racine && !sang.has(p.id) && (conjointsDe.get(p.id) ?? []).some((c) => sang.has(c)) && p.niveau !== 'mineur') {
      setDeplies(new Set()); setViser(null); setToutVoir(true); setCentre({ id: p.id, nom: beauNom(p) || 'cette personne' });
      return;
    }
    setFiche({ id: p.id, lien: sien(liensRacine.get(p.id) ?? '') });
  };

  // Vue de l'équipe (dossier d'une personne) : le texte s'adresse à l'équipe, pas à la famille, et rien à réessayer
  if (err && vueEquipe) return (
    <div className="panneau fa-vide">{PICTOS.racines}
      <p style={{ margin: 0 }}>La famille n’a pas rendu ce fromager visible, ou il n’est pas encore rempli.</p>
    </div>);
  if (err) return (
    <div className="panneau fa-vide">{PICTOS.racines}
      <p style={{ margin: 0 }}>{err}</p>
      <p className="small" style={{ margin: 0 }}>Votre fromager se dessine à partir de votre fiche famille. Plus vous la complétez, plus il grandit.</p>
      <button className="btn o sm" onClick={charger}>Réessayer</button>
    </div>);

  return (
    <div className="fa-arbre">
      <div className="fa-arbre-outils">
        <div className="puces" role="group" aria-label="Nombre de générations">
          {[2, 3, 4].map((n) => <button key={n} type="button" className="puce-choix" aria-pressed={gens === n} onClick={() => setGens(n)}>{n} générations</button>)}
        </div>
        <button type="button" className="puce-choix" aria-pressed={collat} onClick={() => setCollat(!collat)}>Oncles et tantes</button>
      </div>
      <div className="fa-arbre-outils">
        <div className="puces" role="group" aria-label="Affichage">
          <button type="button" className="puce-choix" aria-pressed={toutVoir} onClick={() => { setViser(null); setToutVoir(true); }}>Tout voir</button>
          <button type="button" className="puce-choix" aria-pressed={!toutVoir} onClick={() => setToutVoir(false)}>Agrandir</button>
        </div>
        {centre && !(ancre && depart) && <button type="button" className="btn o sm" onClick={() => { setCentre(null); setDeplies(new Set()); }}>Revenir à mon fromager</button>}
        {ancre && depart && centre?.id !== depart.id && <button type="button" className="btn o sm" onClick={() => { setCentre(depart); setDeplies(new Set()); }}>Revenir à {depart.nom}</button>}
      </div>
      {centre ? <p className="fa-arbre-centre">Vous regardez le fromager de <b>{centre.nom}</b>.</p>
        : ancre && depart && <p className="fa-arbre-centre">Vous regardez <b>votre fromager</b>.</p>}
      <p className="small" style={{ margin: 0 }}>{toutVoir && reduit ? 'Tout le fromager tient dans l’écran. Touchez un nom pour ouvrir sa fiche (une personne entrée par le mariage : son propre fromager) ; pour lire en grand : « Agrandir », deux touchers rapides, ou écartez deux doigts.' : 'Faites glisser le fromager de côté avec le doigt. Touchez une personne pour ouvrir sa fiche (qui l’a remplie, compléter, ajouter son enfant…) ; une personne entrée par le mariage ouvre son propre fromager. « Voir son fromager » ouvre sa famille.'}</p>
      {msg && <p className="succes" role="status">{msg}</p>}

      {/* Vague 5 (décision du président : « Tout voir » par défaut ; P27-3, P13-4, P17-8) : le bouton « Agrandir » est posé sur le
          fromager, bien visible ; toucher un nom ouvre sa fiche (« Voir son fromager » d'un seul toucher) ; deux touchers
          rapprochés agrandissent autour de la personne touchée. */}
      <div className="fa-arbre-cadre">
      {data && reduit && <button type="button" className="fa-agrandir" onClick={() => { setViser(data.racine); setToutVoir(false); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 20 20M10.5 7.5v6M7.5 10.5h6" /></svg>Agrandir</button>}
      {data && !toutVoir && <button type="button" className="fa-agrandir" onClick={() => { setViser(null); setToutVoir(true); }}>Tout voir</button>}
      <div className={`fa-arbre-scroll${reduit ? ' reduit' : ''}`} ref={cadre} aria-busy={chargement}>
        {!data ? <p className="muted" style={{ margin: 0 }}>Nous dessinons votre fromager…</p> : (
          <div style={reduit ? { width: taille.w * echelle, height: taille.h * echelle } : undefined}
            onClickCapture={(e) => {
              if (!reduit || laisser.current) return;
              const el = e.target as HTMLElement;
              const id = el.closest('[data-id]')?.getAttribute('data-id') ?? null;
              e.preventDefault(); e.stopPropagation();
              // 2e toucher rapproché : agrandir autour de la personne
              if (tape.current) { clearTimeout(tape.current); tape.current = null; setViser(id); setToutVoir(false); return; }
              // 1er toucher : en « Tout voir », n'importe où sur une carte ouvre SA FICHE (vérification M4 : le bas de carte ne déplie plus
              // la famille par erreur) ; hors carte, le bouton touché. Juste après le délai du double toucher.
              const carte = el.closest<HTMLElement>('[data-id]');
              const bouton = (carte?.querySelector<HTMLButtonElement>('.fa-noeud-ouvrir, .fa-modifier') ?? el.closest('button')) as HTMLButtonElement | null;
              tape.current = setTimeout(() => { tape.current = null; if (bouton && bouton.isConnected) { laisser.current = true; bouton.click(); laisser.current = false; } }, 260);
            }}>
          <div className="fa-arbre-plan" ref={plan} key={`${gens}-${collat}-${centre?.id ?? ''}-${vue?.noeuds?.length ?? 0}`}
            style={reduit ? { transform: `scale(${echelle})`, transformOrigin: '0 0', minWidth: 0 } : undefined}>
            <svg className="fa-arbre-svg" width={taille.w} height={taille.h} aria-hidden="true">
              {traits.map((t, i) => <path key={i} d={t.d} className={t.conj ? 'conj' : t.foyer ? 'foyer' : ''} style={t.c ? { stroke: t.c } : undefined} pathLength={1} />)}
            </svg>
            {rangees.map(([g, cases]) => (
              <div className="fa-gen" key={g} role="group" aria-label={nomRangee(g, cases)}>
                <span>{nomRangee(g, cases)}</span>
                <div className="fa-gen-ligne">
                  {cases.filter((c) => !centre || !c.vide).map((c, i) => c.vide ? (
                    <button key={c.k} type="button" className="fa-noeud vide" style={{ ['--i' as any]: i }} onClick={() => ouvrirCase(c)}>{PICTOS.plus}{c.libelle}</button>
                  ) : <Noeud key={c.k} p={c.p} i={i} racine={c.p.id === data.racine} lien={sien(liensRacine.get(c.p.id) ?? '')} onOuvrir={() => ouvrirCase(c)}
                    ouvrable={!vueEquipe && !(c.p.niveau === 'masque' || c.p.masque) && (c.p.id !== data.racine || !!centre)}
                    famille={freresSet.has(c.p.id) ? sous[c.p.id] : undefined} deplie={deplies.has(c.p.id)}
                    onDeplier={() => setDeplies((d) => { const n = new Set(d); if (n.has(c.p.id)) n.delete(c.p.id); else n.add(c.p.id); return n; })}
                    bande={bande.get(c.p.id)} teinte={teinte.get(c.p.id)}
                    onFiche={onMembre && c.p.est_membre && c.p.id !== data.racine && c.p.niveau !== 'masque' && !c.p.masque ? () => onMembre(c.p, beauNom(c.p) || 'ce membre') : undefined}
                    onVoirArbre={c.p.id === data.racine || c.p.niveau === 'masque' || c.p.masque ? undefined : () => { if (estMoi(c.p.id)) { versMoi(); return; } setDeplies(new Set()); setViser(null); setToutVoir(true); setCentre({ id: c.p.id, nom: beauNom(c.p) || 'cette personne' }); }} />)}
                </div>
              </div>))}
          </div>
          </div>)}
      </div>
      </div>
      <div className="fa-arbre-legende" aria-hidden="true">
        {couples.map((u) => <span key={u.cle}><i className="c" style={{ borderColor: u.c }} />{u.noms}</span>)}
      </div>
      <p className="small" style={{ margin: 0 }}>Chaque couple a sa couleur. Le bandeau en haut d’une fiche dit de quel couple la personne est née : des demi-frères et demi-sœurs n’ont pas la même. Un foyer (le couple et ses enfants) partage la même teinte.</p>
      <p className="small" style={{ margin: 0 }}>Les fiches rayées sont privées : la personne, ou son parent, n’a pas choisi de les montrer à la famille.</p>

      {fiche && <FicheProche id={fiche.id} lien={fiche.lien} onFermer={() => { setFiche(null); charger(); }}
        onVoirFromager={(x) => { setDeplies(new Set()); setViser(null); setToutVoir(true); setCentre(x); }} />}
      {ajout && <AjouterProche depuis={ajout.depuis} nomDepuis={ajout.nom} lien={ajout.lien}
        onFini={() => { setMsg('C’est enregistré : le fromager grandit.'); }} onFermer={() => { setAjout(null); charger(); }} />}
    </div>
  );
}

function Noeud({ p, i, racine, lien, onOuvrir, ouvrable, famille, deplie, onDeplier, bande, teinte, onVoirArbre, onFiche }: {
  p: Personne; i: number; racine: boolean; lien: string; onOuvrir: () => void; ouvrable?: boolean;
  famille?: SousFamille; deplie?: boolean; onDeplier?: () => void;
  bande?: string; teinte?: string; onVoirArbre?: () => void; onFiche?: () => void;
}) {
  const couleurs = { ['--i' as any]: i, ...(bande ? { ['--bande' as any]: bande } : {}), ...(teinte ? { ['--teinte' as any]: teinte } : {}) };
  const voir = (onVoirArbre || onFiche) ? (<>
    {onFiche && !ouvrable && <button type="button" className="lien fa-voir-arbre" onClick={(e) => { e.stopPropagation(); onFiche(); }} aria-label={`Voir la fiche de ${nomComplet(p)}`}>Voir sa fiche</button>}
    {onVoirArbre && <button type="button" className="lien fa-voir-arbre" onClick={(e) => { e.stopPropagation(); onVoirArbre(); }}>Voir son fromager</button>}
  </>) : null;
  const masque = p.niveau === 'masque' || p.masque;
  const cliquable = !!ouvrable;
  const cls = `fa-noeud ${racine ? 'racine' : ''} ${p.decede ? 'defunt' : ''} ${masque ? 'masque' : ''}`;
  const nee = !masque && p.niveau !== 'mineur' ? usageTexte(p) : '';
  const contenu = (<>
    {!masque && p.niveau !== 'mineur' && p.photo && <Avatar className="fa-noeud-av" photo={p.photo} initiales="" />}
    <span className="fa-lien">{lien}</span>
    <b>{masque ? 'Fiche privée' : p.niveau === 'mineur' ? beauPrenom(p.prenom) : beauNom(p) || '—'}</b>
    {nee && <span className="fa-nee">{nee}</span>}
    {p.decede && !masque && <span className="fa-nee fa-decede">{decedeTexte(p)}</span>}
    {!masque && <span className="fa-dates">{[datesTexte(p), p.village].filter(Boolean).join(' · ')}</span>}
  </>);
  const total = famille ? famille.conjoints + famille.enfants : 0;
  if (famille && total > 0 && onDeplier) {
    const compteur = [famille.conjoints ? (famille.conjoints > 1 ? `${famille.conjoints} conjoints` : '1 conjoint') : '',
      famille.enfants ? `${famille.enfants} enfant${famille.enfants > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    return (
      <div className={cls} data-id={p.id} style={couleurs}>
        {contenu}
        {cliquable && <button type="button" className="lien fa-modifier" onClick={onOuvrir} aria-label={`Ouvrir la fiche de ${nomComplet(p)}`}>Voir sa fiche</button>}
        <button type="button" className="fa-deplier" aria-expanded={!!deplie} onClick={onDeplier}>
          {deplie ? 'Replier sa famille' : `Voir sa famille · ${compteur}`}</button>
        {voir}
      </div>);
  }
  return cliquable
    ? <div className={cls} data-id={p.id} style={couleurs}>
        <button type="button" className="fa-noeud-ouvrir" onClick={onOuvrir} aria-label={`${lien} : ${nomComplet(p) || p.prenom || ''}. Ouvrir sa fiche`}>{contenu}</button>
        {voir}
      </div>
    : <div className={cls} data-id={p.id} style={couleurs}>{contenu}{voir}</div>;
}
