'use client';
/* L'arbre de ma famille : génération par génération, cartes reliées, défilement horizontal.
   Données : arbre(p_personne, p_generations, p_collateraux) — la base filtre ce que chacun voit. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FichePersonne, Personne, PICTOS, RolePersonne, datesTexte, messageErreur, neeTexte, nomComplet, sbClient } from './commun';

type Lien = { de: string; vers: string; type: 'parent' | 'conjoint'; qualite?: string | null };
type Donnees = { racine: string; generations: number; noeuds: Personne[] | null; liens: Lien[] };
type Case = { k: string; vide?: false; p: Personne } | { k: string; vide: true; role: 'pere' | 'mere' | 'enfant'; pour?: string | null; libelle: string };
type Trait = { d: string; conj?: boolean };
/** Famille d'un frère ou d'une sœur : son conjoint et ses enfants (chargée à part, repliée par défaut). */
type SousFamille = { noeuds: Personne[]; liens: Lien[]; conjoints: number; enfants: number };

const NOM_GEN = (g: number, collat: boolean) => g === 0 ? 'Ma génération' : g === 1 ? (collat ? 'Mes parents, oncles et tantes' : 'Mes parents')
  : g === 2 ? 'Mes grands-parents' : g === 3 ? 'Mes arrière-grands-parents' : g === -1 ? 'Mes enfants' : g === -2 ? 'Mes petits-enfants'
    : g > 0 ? `${g} générations au-dessus` : `${-g} générations en dessous`;

export default function Arbre() {
  const sb = sbClient();
  // Le foyer et les parents d'abord : 2 générations, sans oncles ni tantes ; on élargit à la demande.
  const [gens, setGens] = useState(2);
  const [collat, setCollat] = useState(false);
  const [sous, setSous] = useState<Record<string, SousFamille>>({});
  const [deplies, setDeplies] = useState<Set<string>>(new Set());
  const [data, setData] = useState<Donnees | null>(null);
  const [err, setErr] = useState('');
  const [chargement, setChargement] = useState(true);
  const [editeur, setEditeur] = useState<{ role: RolePersonne; initial?: Personne | null; pour?: string | null; titre: string } | null>(null);
  const [conjointsMoi, setConjointsMoi] = useState<Personne[]>([]);
  const [msg, setMsg] = useState('');
  const plan = useRef<HTMLDivElement>(null);
  const zoneEditeur = useRef<HTMLDivElement>(null);
  const [traits, setTraits] = useState<Trait[]>([]);
  const [taille, setTaille] = useState({ w: 0, h: 0 });

  const charger = useCallback(async () => {
    setChargement(true);
    const { data: d, error } = await sb.rpc('arbre', { p_personne: null, p_generations: gens, p_collateraux: collat });
    setChargement(false);
    if (error) { setErr(messageErreur(error)); setData(null); return; }
    const donnees = d as Donnees;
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
      const ls = x.liens ?? [];
      const conj = new Set(ls.filter((l) => l.type === 'conjoint' && (l.de === id || l.vers === id)).map((l) => (l.de === id ? l.vers : l.de)));
      const enf = new Set(ls.filter((l) => l.type === 'parent' && l.de === id).map((l) => l.vers));
      const garder = new Set([...conj, ...enf]);
      const noeuds = x.noeuds.filter((n) => garder.has(n.id) && n.id !== R).map((n) => ({ ...n, generation: enf.has(n.id) ? -1 : 0 }));
      const ids = new Set([id, ...noeuds.map((n) => n.id)]);
      m[id] = { noeuds, liens: ls.filter((l) => ids.has(l.de) && ids.has(l.vers) && (l.type === 'conjoint' ? (l.de === id || l.vers === id) : enf.has(l.vers))),
        conjoints: [...conj].filter((c) => c !== R).length, enfants: [...enf].filter((c) => c !== R).length };
    });
    setSous(m);
  }, [sb, gens, collat]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { if (editeur) setTimeout(() => zoneEditeur.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }, [editeur]);

  /* ---------- Vue : la famille des frères et sœurs n'apparaît que dépliée ---------- */
  const vue = useMemo<Donnees | null>(() => {
    if (!data?.noeuds) return data;
    const R = data.racine, liens = data.liens ?? [];
    const mesParents = liens.filter((l) => l.type === 'parent' && l.vers === R).map((l) => l.de);
    const freres = new Set(liens.filter((l) => l.type === 'parent' && mesParents.includes(l.de) && l.vers !== R).map((l) => l.vers));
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
    const ids = new Set(noeuds.map((n) => n.id));
    const vus = new Set<string>();
    tous = tous.filter((l) => { const k = `${l.de}|${l.vers}|${l.type}`; if (vus.has(k) || !ids.has(l.de) || !ids.has(l.vers)) return false; vus.add(k); return true; });
    return { ...data, noeuds, liens: tous };
  }, [data, sous, deplies]);

  /* ---------- Mise en rangées (génération par génération, couples côte à côte) ---------- */
  const { rangees, parentsDe, conjointsDe, liensRacine, freresSet } = useMemo(() => {
    const vide = { rangees: [] as [number, Case[]][], parentsDe: new Map<string, string[]>(), conjointsDe: new Map<string, string[]>(), liensRacine: new Map<string, string>(), freresSet: new Set<string>() };
    const data = vue;
    if (!data?.noeuds) return vide;
    const noeuds = data.noeuds;
    const parId = new Map(noeuds.map((n) => [n.id, n]));
    const parentsDe = new Map<string, string[]>(), enfantsDe = new Map<string, string[]>(), conjointsDe = new Map<string, string[]>();
    const ajoute = (m: Map<string, string[]>, k: string, v: string) => m.set(k, [...(m.get(k) ?? []), v]);
    for (const l of data.liens ?? []) {
      if (!parId.has(l.de) || !parId.has(l.vers)) continue;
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
        .sort((a, b) => (score(a)! - score(b)!) || ((a.sexe === 'M' ? 0 : 1) - (b.sexe === 'M' ? 0 : 1)))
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
    const f = (n: Personne, h: string, fe: string) => n.sexe === 'F' ? fe : n.sexe === 'M' ? h : `${h} ou ${fe}`;
    const enf = new Set(enfantsDe.get(R) ?? []);
    const pEnf = new Set([...enf].flatMap((e) => enfantsDe.get(e) ?? []));
    const gp = new Set(mesParents.flatMap((p) => parentsDe.get(p) ?? []));
    const oncles = new Set([...gp].flatMap((g) => enfantsDe.get(g) ?? []).filter((x) => !mesParents.includes(x)));
    const neveux = new Set([...freres].flatMap((s) => enfantsDe.get(s) ?? []));
    const beaux = new Set([...freres].flatMap((s) => conjointsDe.get(s) ?? []).filter((x) => x !== R));
    noeuds.forEach((n) => {
      const id = n.id;
      liensRacine.set(id, id === R ? 'Moi' : mesParents.includes(id) ? f(n, 'Mon père', 'Ma mère') : freres.has(id) ? f(n, 'Mon frère', 'Ma sœur')
        : (conjointsDe.get(R) ?? []).includes(id) ? f(n, 'Mon conjoint', 'Ma conjointe') : enf.has(id) ? f(n, 'Mon fils', 'Ma fille')
          : pEnf.has(id) ? f(n, 'Petit-fils', 'Petite-fille') : gp.has(id) ? f(n, 'Grand-père', 'Grand-mère') : oncles.has(id) ? f(n, 'Oncle', 'Tante')
            : neveux.has(id) ? f(n, 'Neveu', 'Nièce') : beaux.has(id) ? f(n, 'Beau-frère', 'Belle-sœur')
            : (n.generation ?? 0) >= 3 ? 'Aïeul' : 'Famille');
    });

    // Cases vides « + Ajouter »
    const sexeParents = mesParents.map((p) => parId.get(p)?.sexe);
    const rangees: [number, Case[]][] = [];
    const toutes = new Set([...ordre.keys(), -1, 1]);
    [...toutes].sort((a, b) => b - a).forEach((g) => {
      const cases: Case[] = (ordre.get(g) ?? []).map((p) => ({ k: p.id, p }));
      if (g === 1) {
        if (!sexeParents.includes('M')) cases.unshift({ k: 'v-pere', vide: true, role: 'pere', libelle: 'Ajouter mon père' });
        if (!sexeParents.includes('F')) cases.push({ k: 'v-mere', vide: true, role: 'mere', libelle: 'Ajouter ma mère' });
      }
      if (g === 2 && data.generations >= 2) {
        mesParents.forEach((pid) => {
          const p = parId.get(pid);
          if (!p || p.niveau !== 'complet' || p.modifiable === false || p.est_membre) return;
          const leurs = (parentsDe.get(pid) ?? []).map((x) => parId.get(x)?.sexe);
          if (leurs.length >= 2) return;
          const role = leurs.includes('M') ? 'mere' : 'pere';
          const c: Case = { k: `v-gp-${pid}`, vide: true, role, pour: pid, libelle: `Ajouter ${role === 'pere' ? 'le père' : 'la mère'} de ${p.prenom ?? 'mon parent'}` };
          if (p.sexe === 'M') cases.unshift(c); else cases.push(c);
        });
      }
      if (g === -1) cases.push({ k: 'v-enfant', vide: true, role: 'enfant', libelle: 'Ajouter un enfant' });
      if (cases.length) rangees.push([g, cases]);
    });
    return { rangees, parentsDe, conjointsDe, liensRacine, freresSet: freres };
  }, [vue]);

  /* Rangée des enfants : « neveux et nièces » quand la famille d'un frère ou d'une sœur est dépliée */
  const nomRangee = (g: number, cases: Case[]) => g === -1 && cases.some((c) => !c.vide && /^(Neveu|Nièce)$/.test(liensRacine.get(c.p.id) ?? ''))
    ? 'Mes enfants, neveux et nièces' : NOM_GEN(g, collat);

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
      t.push({ d: `M${g.x + g.w} ${y} H${d.x}`, conj: true });
    }));
    parentsDe.forEach((ps, enfant) => {
      const E = boite(enfant); if (!E) return;
      const P = ps.map(boite).filter((x): x is NonNullable<typeof x> => !!x);
      if (!P.length) return;
      const couple = P.length === 2 && Math.abs(P[0].y - P[1].y) < 4;
      const sources = couple ? [{ x: (P[0].x + P[0].w / 2 + P[1].x + P[1].w / 2) / 2, y: Math.max(P[0].y + P[0].h, P[1].y + P[1].h) }] : P.map((p) => ({ x: p.x + p.w / 2, y: p.y + p.h }));
      sources.forEach((s) => {
        const x2 = E.x + E.w / 2, y2 = E.y, m = (s.y + y2) / 2;
        t.push({ d: `M${s.x} ${s.y} C${s.x} ${m} ${x2} ${m} ${x2} ${y2}` });
      });
    });
    setTraits(t); setTaille({ w: el.scrollWidth, h: el.scrollHeight });
  }, [data, vue, parentsDe, conjointsDe]);
  useLayoutEffect(() => { mesurer(); }, [mesurer, rangees]);
  useEffect(() => {
    const el = plan.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mesurer()); ro.observe(el); return () => ro.disconnect();
  }, [mesurer]);
  // centrer la vue sur « Moi » à l'ouverture
  useEffect(() => {
    const el = plan.current; if (!el || !data) return;
    const moi = el.querySelector<HTMLElement>(`[data-id="${data.racine}"]`);
    const sc = el.parentElement; if (moi && sc) sc.scrollLeft = moi.offsetLeft - sc.clientWidth / 2 + moi.offsetWidth / 2;
  }, [data]);

  const ouvrirCase = async (c: Case) => {
    setMsg('');
    if (c.vide) {
      if (c.role === 'enfant' && !conjointsMoi.length) {
        const { data: f } = await sb.rpc('ma_fiche_famille');
        setConjointsMoi(((f as any)?.conjoints ?? []).filter((x: Personne) => x.niveau !== 'masque'));
      }
      setEditeur({ role: c.role, pour: c.pour ?? null, titre: c.libelle.replace(/^Ajouter /, '').replace(/^mon /, 'Mon ').replace(/^ma /, 'Ma ').replace(/^un /, 'Un ').replace(/^le /, 'Le ').replace(/^la /, 'La ') });
      return;
    }
    const p = c.p;
    if (p.niveau !== 'complet' || p.modifiable === false || p.est_membre || p.id === data?.racine) return;
    const g = p.generation ?? 0;
    const monEnfant = (parentsDe.get(p.id) ?? []).includes(data!.racine);
    const role: RolePersonne = (conjointsDe.get(data!.racine) ?? []).includes(p.id) ? 'conjoint' : g > 0 ? (p.sexe === 'F' ? 'mere' : 'pere') : g < 0 && monEnfant ? 'enfant' : 'fratrie';
    setEditeur({ role, initial: p, titre: liensRacine.get(p.id) ?? 'Fiche' });
  };

  if (err) return (
    <div className="panneau fa-vide">{PICTOS.racines}
      <p style={{ margin: 0 }}>{err}</p>
      <p className="small" style={{ margin: 0 }}>Votre arbre se dessine à partir de votre fiche famille. Plus vous la complétez, plus il grandit.</p>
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
      <p className="small" style={{ margin: 0 }}>Faites glisser l’arbre de côté avec le doigt. Touchez une fiche pour la compléter, ou « Voir sa famille » sous un frère ou une sœur.</p>
      {msg && <p className="succes" role="status">{msg}</p>}

      <div className="fa-arbre-scroll" aria-busy={chargement}>
        {!data ? <p className="muted" style={{ margin: 0 }}>Nous dessinons votre arbre…</p> : (
          <div className="fa-arbre-plan" ref={plan} key={`${gens}-${collat}-${vue?.noeuds?.length ?? 0}`}>
            <svg className="fa-arbre-svg" width={taille.w} height={taille.h} aria-hidden="true">
              {traits.map((t, i) => <path key={i} d={t.d} className={t.conj ? 'conj' : ''} pathLength={1} />)}
            </svg>
            {rangees.map(([g, cases]) => (
              <div className="fa-gen" key={g} role="group" aria-label={nomRangee(g, cases)}>
                <span>{nomRangee(g, cases)}</span>
                <div className="fa-gen-ligne">
                  {cases.map((c, i) => c.vide ? (
                    <button key={c.k} type="button" className="fa-noeud vide" style={{ ['--i' as any]: i }} onClick={() => ouvrirCase(c)}>{PICTOS.plus}{c.libelle}</button>
                  ) : <Noeud key={c.k} p={c.p} i={i} racine={c.p.id === data.racine} lien={liensRacine.get(c.p.id) ?? ''} onOuvrir={() => ouvrirCase(c)}
                    famille={freresSet.has(c.p.id) ? sous[c.p.id] : undefined} deplie={deplies.has(c.p.id)}
                    onDeplier={() => setDeplies((d) => { const n = new Set(d); if (n.has(c.p.id)) n.delete(c.p.id); else n.add(c.p.id); return n; })} />)}
                </div>
              </div>))}
          </div>)}
      </div>
      <div className="fa-arbre-legende" aria-hidden="true">
        <span><i />parent et enfant</span><span><i className="c" />couple</span><span>† nous a quittés</span>
      </div>
      <p className="small" style={{ margin: 0 }}>Les fiches rayées sont privées : la personne, ou son parent, n’a pas choisi de les montrer à la famille.</p>

      {editeur && (
        <div ref={zoneEditeur}>
          <FichePersonne key={`${editeur.role}-${editeur.initial?.id ?? 'n'}-${editeur.pour ?? ''}`} role={editeur.role} initial={editeur.initial} pour={editeur.pour} titre={editeur.titre}
            conjoints={conjointsMoi} aPere aMere onAnnuler={() => setEditeur(null)}
            onFini={async () => { setEditeur(null); setMsg('C’est enregistré : l’arbre grandit.'); await charger(); }} />
        </div>)}
    </div>
  );
}

function Noeud({ p, i, racine, lien, onOuvrir, famille, deplie, onDeplier }: {
  p: Personne; i: number; racine: boolean; lien: string; onOuvrir: () => void;
  famille?: SousFamille; deplie?: boolean; onDeplier?: () => void;
}) {
  const masque = p.niveau === 'masque' || p.masque;
  const cliquable = !racine && p.niveau === 'complet' && p.modifiable !== false && !p.est_membre;
  const cls = `fa-noeud ${racine ? 'racine' : ''} ${p.decede ? 'defunt' : ''} ${masque ? 'masque' : ''}`;
  const nee = !masque && p.niveau !== 'mineur' ? neeTexte(p) : '';
  const contenu = (<>
    <span className="fa-lien">{lien}</span>
    <b>{masque ? 'Fiche privée' : p.niveau === 'mineur' ? p.prenom : nomComplet(p) || '—'}</b>
    {nee && <span className="fa-nee">{nee}</span>}
    {!masque && <span className="fa-dates">{[datesTexte(p), p.village].filter(Boolean).join(' · ')}</span>}
    {p.est_membre && !racine && <span className="pastille ok">Membre</span>}
  </>);
  const total = famille ? famille.conjoints + famille.enfants : 0;
  if (famille && total > 0 && onDeplier) {
    const compteur = [famille.conjoints ? (famille.conjoints > 1 ? `${famille.conjoints} conjoints` : '1 conjoint') : '',
      famille.enfants ? `${famille.enfants} enfant${famille.enfants > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    return (
      <div className={cls} data-id={p.id} style={{ ['--i' as any]: i }}>
        {contenu}
        {cliquable && <button type="button" className="lien fa-modifier" onClick={onOuvrir} aria-label={`Compléter la fiche de ${nomComplet(p)}`}>Compléter sa fiche</button>}
        <button type="button" className="fa-deplier" aria-expanded={!!deplie} onClick={onDeplier}>
          {deplie ? 'Replier sa famille' : `Voir sa famille · ${compteur}`}</button>
      </div>);
  }
  return cliquable
    ? <button type="button" className={cls} data-id={p.id} style={{ ['--i' as any]: i }} onClick={onOuvrir} aria-label={`${lien} : ${nomComplet(p)}. Modifier la fiche`}>{contenu}</button>
    : <div className={cls} data-id={p.id} style={{ ['--i' as any]: i }}>{contenu}</div>;
}
