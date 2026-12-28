'use client';
/**
 * Mini-fromager d'une fiche (V9.1) : parents, fratrie, conjoint, enfants, lisibles sans toucher.
 * La couleur dit le TYPE de lien, et chaque type se distingue aussi par son dessin :
 *   couple = double trait latérite (union passée : coupé), parent → enfant = trait nuit plein,
 *   frères et sœurs = barre commune rizière épaisse, demi-fratrie = pointillé rizière.
 * Nœuds neutres (kapok), noms complets jamais tronqués, défunt en banco avec « décédé » écrit.
 * Données : arbre(p_personne, 1, false), la même lecture que « Ouvrir tout son fromager » ; la base filtre ce que chacun voit
 * et ne renvoie jamais la qualité d'un lien d'alliance (ce lien n'est jamais montré).
 * famille_proches (28/12) : petit signe sur chaque nœud, point plein = a un compte, cercle = ajouté par la famille.
 */
import { useEffect, useMemo, useState } from 'react';
import { messageErreur, sbClient, type Personne } from './commun';

type Lien = { de: string; vers: string; type: 'parent' | 'conjoint'; qualite?: string | null };
type Donnees = { racine: string; noeuds: Personne[] | null; liens: Lien[] };
type Noeud = { p: Personne; x: number; y: number; rel: string };
type Trait = { pts: [number, number][]; c: 'parent' | 'fratrie' | 'demi' | 'couple' | 'passee' | 'foyer' };

const NW = 90, NH = 88, PAS = 120, RANG = 136, BARRE = 28;
const beau = (x?: string | null) => (x ?? '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const nomDe = (p: Personne) => [beau(p.prenom), beau(p.nom_usage || p.nom)].filter(Boolean).join(' ') || 'Sans nom';
const genre = (p: Personne, f: string, m: string, n: string) => (p.sexe === 'F' ? f : p.sexe === 'M' ? m : n);
const passee = (q?: string | null) => q === 'separes' || q === 'divorces';

/** Polyligne à angles droits, coins arrondis 6 px (bouts ronds dans le CSS). */
function chemin(pts: [number, number][]) {
  if (pts.length < 3) return `M${pts.map((q) => q.join(' ')).join('L')}`;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const r = Math.min(6, Math.hypot(x1 - x0, y1 - y0) / 2, Math.hypot(x2 - x1, y2 - y1) / 2);
    const ax = x1 - Math.sign(x1 - x0) * r, ay = y1 - Math.sign(y1 - y0) * r;
    const bx = x1 + Math.sign(x2 - x1) * r, by = y1 + Math.sign(y2 - y1) * r;
    d += `L${ax} ${ay}Q${x1} ${y1} ${bx} ${by}`;
  }
  return d + `L${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]}`;
}
/** Descendre de (x1, y1) à (x2, y2) en passant par la hauteur ym. */
const coude = (x1: number, y1: number, x2: number, y2: number, ym: number): [number, number][] =>
  Math.abs(x1 - x2) < 1 ? [[x1, y1], [x2, y2]] : [[x1, y1], [x1, ym], [x2, ym], [x2, y2]];

export function calculerPlan(d: Donnees) {
  const R = d.racine, liens = d.liens ?? [];
  const tous = new Map((d.noeuds ?? []).filter((n) => n.niveau !== 'masque' && !n.masque).map((n) => [n.id, n]));
  const centre = tous.get(R);
  if (!centre) return null;
  const parentsDe = (id: string) => liens.filter((l) => l.type === 'parent' && l.vers === id && tous.has(l.de)).map((l) => l.de);
  const conjointsDe = (id: string) => liens.filter((l) => l.type === 'conjoint' && (l.de === id || l.vers === id)).map((l) => ({ id: l.de === id ? l.vers : l.de, q: l.qualite })).filter((c) => tous.has(c.id));
  const parents = parentsDe(R).slice(0, 2);
  const freres = [...new Set(liens.filter((l) => l.type === 'parent' && parents.includes(l.de) && l.vers !== R && tous.has(l.vers)).map((l) => l.vers))];
  const pleins = freres.filter((f) => parents.length < 2 || parents.every((pa) => parentsDe(f).includes(pa)));
  const demis = freres.filter((f) => !pleins.includes(f));
  const conj = conjointsDe(R).filter((c) => !parents.includes(c.id)).slice(0, 2);
  const enfants = [...new Set(liens.filter((l) => l.type === 'parent' && l.de === R && tous.has(l.vers)).map((l) => l.vers))];
  const noeuds: Noeud[] = []; const traits: Trait[] = []; const jonctions: [number, number][] = [];
  const pose = (id: string, x: number, y: number, rel: string) => { const p = tous.get(id)!; noeuds.push({ p, x, y, rel: p.decede ? `${rel}, ${genre(p, 'décédée', 'décédé', 'décédé')}` : rel }); };
  const relFratrie = (id: string, demi: boolean) => { const p = tous.get(id)!; return demi ? genre(p, 'Demi-sœur', 'Demi-frère', 'Demi-frère ou demi-sœur') : genre(p, 'Sœur', 'Frère', 'Frère ou sœur'); };
  const relConj = (c: { id: string; q?: string | null }) => { const p = tous.get(c.id)!; return passee(c.q) ? genre(p, 'Ancienne conjointe', 'Ancien conjoint', 'Ancien conjoint') : genre(p, 'Épouse', 'Époux', 'Conjoint'); };
  const mid = (x: number) => x + NW / 2;
  const couple = (xg: number, y: number, q?: string | null) => {
    const c = passee(q) ? 'passee' : 'couple';
    traits.push({ pts: [[xg + NW, y + 41], [xg + PAS, y + 41]], c }, { pts: [[xg + NW, y + 47], [xg + PAS, y + 47]], c });
  };

  // Rangée du milieu : [frères et sœurs] [2e conjoint] PERSONNE [conjoint] [demi-fratrie]
  const y1 = parents.length ? RANG : 0;
  const rang1: [string, string][] = pleins.map((f): [string, string] => [f, relFratrie(f, false)]);
  if (conj[1]) rang1.push([conj[1].id, relConj(conj[1])]);
  const iC = rang1.length; rang1.push([R, genre(centre, 'Elle', 'Lui', 'Cette personne')]);
  if (conj[0]) rang1.push([conj[0].id, relConj(conj[0])]);
  const iDemi = rang1.length;
  demis.forEach((f) => rang1.push([f, relFratrie(f, true)]));
  rang1.forEach(([id, rel], i) => pose(id, i * PAS, y1, rel));
  const xC = iC * PAS;
  if (conj[0]) couple(xC, y1, conj[0].q);
  if (conj[1]) couple(xC - PAS, y1, conj[1].q);
  // Demi-fratrie : pointillé seulement entre deux nœuds voisins (aucun trait ne traverse un nœud)
  if (demis.length && iDemi === iC + 1) traits.push({ pts: [[xC + NW + 8, y1 + 44], [iDemi * PAS - 8, y1 + 44]], c: 'demi' });

  // Rangée du haut : les parents, centrés au-dessus de la fratrie
  if (parents.length) {
    const xs = [...pleins.map((_, i) => i * PAS), xC];
    const cf = (Math.min(...xs) + Math.max(...xs)) / 2 + NW / 2;
    const yB = y1 - BARRE;
    if (parents.length === 2) {
      const [pa, pb] = [...parents].sort((a, b) => (tous.get(a)?.sexe === 'M' ? -1 : 1) - (tous.get(b)?.sexe === 'M' ? -1 : 1));
      const xa = cf - 15 - NW, xb = cf + 15;
      pose(pa, xa, 0, genre(tous.get(pa)!, 'Mère', 'Père', 'Parent')); pose(pb, xb, 0, genre(tous.get(pb)!, 'Mère', 'Père', 'Parent'));
      couple(xa, 0, liens.find((l) => l.type === 'conjoint' && [l.de, l.vers].includes(pa) && [l.de, l.vers].includes(pb))?.qualite);
      traits.push({ pts: [[cf, 47], [cf, yB]], c: 'parent' });
    } else {
      pose(parents[0], cf - NW / 2, 0, genre(tous.get(parents[0])!, 'Mère', 'Père', 'Parent'));
      traits.push({ pts: [[cf, NH], [cf, yB]], c: 'parent' });
    }
    if (xs.length > 1) {
      traits.push({ pts: [[mid(Math.min(...xs)), yB], [mid(Math.max(...xs)), yB]], c: 'fratrie' });
      xs.forEach((x) => traits.push({ pts: [[mid(x), yB], [mid(x), y1]], c: 'parent' }));
      jonctions.push([cf, yB]);
    } else traits.push({ pts: [[cf, yB], [cf, y1]], c: 'parent' });
    // Demi-frère, demi-sœur : le trait descend de son parent présent
    demis.forEach((f, k) => {
      const pa = parentsDe(f).find((x) => parents.includes(x)); const np = noeuds.find((n) => n.p.id === pa);
      if (np) traits.push({ pts: coude(mid(np.x), NH, mid((iDemi + k) * PAS), y1, yB - 12), c: 'parent' });
    });
  }

  // Rangée du bas : les enfants, sous le couple (ou sous la personne seule)
  if (enfants.length) {
    const y2 = y1 + RANG, yB = y2 - BARRE;
    const avecConj = !!conj[0] && enfants.every((e) => parentsDe(e).includes(conj[0].id));
    const depart = avecConj ? xC + NW + 15 : mid(xC);
    const x0 = depart - (enfants.length * NW + (enfants.length - 1) * (PAS - NW)) / 2;
    enfants.forEach((e, i) => pose(e, x0 + i * PAS, y2, genre(tous.get(e)!, 'Fille', 'Fils', 'Enfant')));
    const cx = enfants.map((_, i) => x0 + i * PAS + NW / 2);
    const haut = avecConj ? y1 + 47 : y1 + NH;
    // Notre enfant (enfant du conjoint, retours du 28/12) : même place, fil pointillé de la couleur du couple, sans libellé
    const foyer = (e: string) => liens.some((l) => l.type === 'parent' && l.de === R && l.vers === e && (l.qualite === 'conjoint' || l.qualite === 'alliance'));
    if (enfants.length > 1) {
      traits.push({ pts: [[depart, haut], [depart, yB]], c: 'parent' }, { pts: [[cx[0], yB], [cx[cx.length - 1], yB]], c: 'fratrie' });
      cx.forEach((x, i) => traits.push({ pts: [[x, yB], [x, y2]], c: foyer(enfants[i]) ? 'foyer' : 'parent' }));
      jonctions.push([depart, yB]);
    } else traits.push({ pts: coude(depart, haut, cx[0], y2, yB), c: foyer(enfants[0]) ? 'foyer' : 'parent' });
  }
  // Recadrer : tout en coordonnées positives
  const minX = Math.min(...noeuds.map((n) => n.x));
  noeuds.forEach((n) => { n.x -= minX; });
  traits.forEach((t) => { t.pts = t.pts.map(([x, y]) => [x - minX, y]); });
  jonctions.forEach((j) => { j[0] -= minX; });
  const w = Math.max(...noeuds.map((n) => n.x)) + NW, h = Math.max(...noeuds.map((n) => n.y)) + NH;
  return { noeuds, traits, jonctions, w, h, parents, pleins, demis, conj, enfants, centre };
}

/** Phrase pour le lecteur d'écran et la lecture en liste (aînés). */
function phrases(pl: NonNullable<ReturnType<typeof calculerPlan>>) {
  const n = (id: string) => pl.noeuds.find((x) => x.p.id === id);
  const lis = (ids: string[]) => ids.map((id) => { const x = n(id); return x ? `${nomDe(x.p)} (${x.rel.toLowerCase()}${x.p.niveau === 'mineur' ? '' : x.p.est_membre ? ', a un compte' : ', ajouté par la famille'})` : ''; }).filter(Boolean);
  const out: string[] = [];
  if (pl.parents.length) out.push(`Parents : ${lis(pl.parents).join(' et ')}.`);
  if (pl.pleins.length) out.push(`Frères et sœurs : ${lis(pl.pleins).join(', ')}.`);
  if (pl.demis.length) out.push(`Demi-frères et demi-sœurs : ${lis(pl.demis).join(', ')}.`);
  if (pl.conj.length) out.push(`Couple : ${lis(pl.conj.map((c) => c.id)).join(', ')}.`);
  if (pl.enfants.length) out.push(`Enfants : ${lis(pl.enfants).join(', ')}.`);
  return out;
}

const ECHANTILLON: Record<Exclude<Trait['c'], 'foyer'>, [string, string, React.ReactNode]> = {
  couple: ['Couple', 'double trait', <><line x1="2" y1="4" x2="38" y2="4" className="f-couple" /><line x1="2" y1="10" x2="38" y2="10" className="f-couple" /></>],
  passee: ['Union passée', 'double trait coupé', <><line x1="2" y1="4" x2="38" y2="4" className="f-couple passee" /><line x1="2" y1="10" x2="38" y2="10" className="f-couple passee" /></>],
  parent: ['Parent et enfant', 'trait fin, foncé', <line x1="2" y1="7" x2="38" y2="7" className="f-parent" />],
  fratrie: ['Frères et sœurs', 'barre commune, épaisse', <line x1="3" y1="7" x2="37" y2="7" className="f-fratrie" />],
  demi: ['Demi-frère, demi-sœur', 'pointillé : un parent en commun', <line x1="3" y1="7" x2="37" y2="7" className="f-demi" />],
};

export default function MiniFromager({ personne, nom, ouvrirTout }: { personne: string; nom: string; ouvrirTout?: () => void }) {
  const sb = sbClient();
  const [d, setD] = useState<Donnees | null>(null);
  const [err, setErr] = useState('');
  const [liste, setListe] = useState(false);
  useEffect(() => {
    let vivant = true;
    sb.rpc('arbre', { p_personne: personne, p_generations: 1, p_collateraux: false }).then(({ data, error }) => {
      if (!vivant) return;
      if (error) setErr(messageErreur(error)); else setD(data as Donnees);
    });
    return () => { vivant = false; };
  }, [sb, personne]);
  const pl = useMemo(() => (d ? calculerPlan(d) : null), [d]);
  if (err) return <p className="muted">{err}</p>;
  if (!d) return <div className="mf-carte"><div className="squel" style={{ height: 220 }} aria-hidden="true" /></div>;
  if (!pl || pl.noeuds.length < 2) return null;
  const types = (['couple', 'passee', 'parent', 'fratrie', 'demi'] as Exclude<Trait['c'], 'foyer'>[]).filter((c) => pl.traits.some((t) => t.c === c));
  const signes = pl.noeuds.filter((n) => n.p.niveau !== 'mineur' && typeof n.p.est_membre === 'boolean');
  const texte = phrases(pl);
  const premier = nom.split(' ')[0];
  return (
    <section className="mf" aria-labelledby="mf-t">
      <h2 className="es-lab" id="mf-t">Sa famille dans le fromager</h2>
      <div className="mf-carte">
        <div className="mf-defil" tabIndex={0} aria-label="Dessin du fromager (fait défiler de côté s’il dépasse)">
          <div className="mf-plan" style={{ width: pl.w, height: pl.h }} role="img" aria-label={`Famille de ${nom}. ${texte.join(' ')}`}>
            <svg className="mf-fils" width={pl.w} height={pl.h} viewBox={`0 0 ${pl.w} ${pl.h}`} aria-hidden="true">
              {pl.traits.map((t, k) => <path key={k} d={chemin(t.pts)} className={t.c === 'passee' ? 'f-couple passee' : `f-${t.c}`} />)}
              {pl.jonctions.map(([x, y], k) => <circle key={`j${k}`} cx={x} cy={y} r={4} className="f-noeud" />)}
            </svg>
            {pl.noeuds.map((n) => (
              <div key={n.p.id} className={`mf-n${n.p.id === pl.centre.id ? ' centre' : ''}${n.p.decede ? ' defunt' : ''}`} style={{ left: n.x, top: n.y }}>
                {n.p.niveau !== 'mineur' && typeof n.p.est_membre === 'boolean' && <i className={`mf-signe ${n.p.est_membre ? 'compte' : 'famille'}`} aria-hidden="true" />}
                <b>{nomDe(n.p)}</b><span>{n.rel}</span>
              </div>))}
          </div>
        </div>
        <ul className="mf-legende" aria-label="Légende des fils">
          {types.map((c) => <li key={c}><svg viewBox="0 0 40 14" aria-hidden="true">{ECHANTILLON[c][2]}</svg><span>{ECHANTILLON[c][0]} <small>{ECHANTILLON[c][1]}</small></span></li>)}
          {signes.some((n) => n.p.est_membre) && <li><i className="mf-l-signe compte" aria-hidden="true" /><span>A un compte <small>point plein : tient sa fiche</small></span></li>}
          {signes.some((n) => !n.p.est_membre) && <li><i className="mf-l-signe famille" aria-hidden="true" /><span>Ajouté par la famille <small>cercle : sa famille proche la complète</small></span></li>}
        </ul>
      </div>
      {ouvrirTout && <button type="button" className="btn o plein" onClick={ouvrirTout}><svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 9.2C3.5 6.6 7.3 4.5 12 4.5s8.5 2.1 8.5 4.7c0 1-.9 1.6-2.4 1.6H5.9c-1.5 0-2.4-.6-2.4-1.6z" /><path d="M12 10.8v7" /><path d="M8.8 10.8 12 13.6l3.2-2.8" /><path d="M12 17.8c-1.6 1.6-3.6 2.6-6.5 3.2M12 17.8c1.6 1.6 3.6 2.6 6.5 3.2M12 17.8V21" /></svg>Ouvrir tout son fromager</button>}
      <button type="button" className="lien mf-liste-b" aria-expanded={liste} onClick={() => setListe(!liste)}>{liste ? 'Masquer la liste' : `Lire la famille de ${premier} en liste`}</button>
      {liste && <ul className="mf-texte">{texte.map((t) => <li key={t}>{t}</li>)}</ul>}
    </section>
  );
}
