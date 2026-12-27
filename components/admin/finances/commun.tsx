'use client';
// Finances : outils communs — libellés, périodes, montants, noms, graphiques SVG faits main (sans dépendance).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MOYENS, OBJETS_PAIEMENT } from '@/lib/donnees';
import { aujourdhui, eur, nomDe, useAdmin, type R } from '../outils';

/* ---------------------------------------------------------------- Libellés */
export const MOYENS_TOUS: Record<string, string> = { ...MOYENS, carte_bancaire: 'Carte bancaire' };
export const libMoyen = (k?: string | null) => (k ? MOYENS_TOUS[k] ?? k : '—');
export const libObjet = (k?: string | null) => (k ? OBJETS_PAIEMENT[k] ?? k : '—');
/** Moyens proposés à l'encaissement d'une activité (ordre d'affichage). */
export const MOYENS_ENCAISSEMENT = ['especes', 'cheque', 'helloasso', 'virement', 'carte_bancaire'] as const;
export const MOYENS_DEPENSE = ['virement', 'carte_bancaire', 'cheque', 'especes', 'prelevement'] as const;

/** Catégories de dépense (clé = depenses.categorie ; picto = trait bronze). */
export const CATEGORIES: [string, string, string][] = [
  ['achats', 'Achats', 'Fournitures, petit matériel'],
  ['reception', 'Réception', 'Repas, boissons, accueil'],
  ['transport', 'Transport', 'Car, billets, carburant'],
  ['location', 'Location', 'Salle, matériel'],
  ['assurance', 'Assurance', 'Contrats, garanties'],
  ['communication', 'Communication', 'Impression, site, affiches'],
  ['honoraires', 'Honoraires', 'Comptable, avocat'],
  ['intervenants', 'Intervenants', 'Cours, animations'],
  ['frais_bancaires', 'Frais bancaires', 'Tenue de compte, HelloAsso'],
  ['aides', 'Aides versées', 'Secours, solidarité'],
  ['autre', 'Autre', 'Ce qui ne rentre nulle part'],
];
export const libCategorie = (k?: string | null) => CATEGORIES.find(([c]) => c === k)?.[1] ?? k ?? '—';

/* ---------------------------------------------------------------- Couleurs des graphiques
   Palette catégorielle validée (ordre fixe, jamais recyclée ; contrôlée daltonisme) ; « autres » en gris.
   Les pôles gardent leur propre couleur (poles.couleur). */
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const GRIS = '#9a948c';
export const C_RECETTES = '#2E6A4F'; // V9 : rizière (positif)
export const C_DEPENSES = '#A6432A'; // V9 : latérite
const ORDRE_OBJETS = ['carte', 'cotisation_mensuelle', 'cotisation_senior', 'evenement', 'service', 'don', 'cagnotte'];
/** Couleur fixe d'un objet de paiement (la couleur suit l'objet, jamais son rang). */
export const couleurObjet = (k: string) => { const i = ORDRE_OBJETS.indexOf(k); return i < 0 ? GRIS : PALETTE[i]; };
export const couleurCategorie = (k: string) => { const i = CATEGORIES.findIndex(([c]) => c === k); return i < 0 || i >= PALETTE.length ? GRIS : PALETTE[i]; };

/* ---------------------------------------------------------------- Lecture complète (au-delà des 1000 lignes par réponse de Supabase) */
/** Lit toutes les lignes par pages de 1000 (le serveur plafonne chaque réponse : sans cela, totaux et exports seraient tronqués). */
export async function toutesLesLignes<T = R>(requete: (de: number, a: number) => PromiseLike<{ data: any; error: any }>, max = 100000): Promise<{ data: T[] | null; error: any }> {
  const PAGE = 1000; const tout: T[] = [];
  for (let de = 0; de < max; de += PAGE) {
    const { data, error } = await requete(de, de + PAGE - 1);
    if (error) return { data: null, error };
    const l = (data as T[]) ?? [];
    tout.push(...l);
    if (l.length < PAGE) break;
  }
  return { data: tout, error: null };
}

/* ---------------------------------------------------------------- Montants */
export const cents = (n: any) => Math.round(Number(n ?? 0) * 100);
/** Montant pour le tableur : virgule décimale, deux chiffres, sans espace (Excel français). */
export const montantCsv = (n: any) => (Math.round(Number(n ?? 0) * 100) / 100).toFixed(2).replace('.', ',');
export const lireMontant = (s: string) => { const n = Number(String(s).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
export const saisieMontant = (s: string) => s.replace(/[^\d.,]/g, '');
export const eur2 = (n: any) => `${Number(n ?? 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`;
export const pct = (x: number, total: number) => (total > 0 ? `${Math.round((x / total) * 1000) / 10} %`.replace('.', ',') : '—');
export const dateFr = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/* ---------------------------------------------------------------- Périodes */
export type CleP = 'mois' | 'mois_prec' | 'trimestre' | 'annee' | 'annee_prec' | 'perso';
export type Periode = { cle: CleP; debut: string; fin: string };
const iso = (a: number, m: number, j: number) => new Date(Date.UTC(a, m, j)).toISOString().slice(0, 10);
export function periodeDe(cle: CleP, debut?: string, fin?: string): Periode {
  const [a, m] = aujourdhui().split('-').map(Number); const mm = m - 1;
  switch (cle) {
    case 'mois': return { cle, debut: iso(a, mm, 1), fin: iso(a, mm + 1, 0) };
    case 'mois_prec': return { cle, debut: iso(a, mm - 1, 1), fin: iso(a, mm, 0) };
    case 'trimestre': { const t = Math.floor(mm / 3) * 3; return { cle, debut: iso(a, t, 1), fin: iso(a, t + 3, 0) }; }
    case 'annee': { const e = exerciceDe(aujourdhui()); return { cle, debut: e.debut, fin: e.fin }; }
    case 'annee_prec': { const e = exerciceDe(exerciceDe(aujourdhui()).debut, -1); return { cle, debut: e.debut, fin: e.fin }; }
    default: return { cle: 'perso', debut: debut ?? iso(a, 0, 1), fin: fin ?? aujourdhui() };
  }
}
/* Exercice comptable : clos au 31 décembre ; l'exercice 1 va du 4 octobre 2026 au 31 décembre 2027. */
const DEBUT_EX1 = '2026-10-04', FIN_EX1 = '2027-12-31';
export type Exercice = { libelle: string; debut: string; fin: string; premier: boolean };
/** L'exercice qui contient la date ; `decalage = -1` donne le précédent. */
export function exerciceDe(jour: string, decalage = 0): Exercice {
  let a = Number(jour.slice(0, 4));
  const ex = (an: number): Exercice => an <= 2027
    ? { libelle: 'Exercice 1 (2026-2027)', debut: DEBUT_EX1, fin: FIN_EX1, premier: true }
    : { libelle: `Exercice ${an}`, debut: `${an}-01-01`, fin: `${an}-12-31`, premier: false };
  if (jour <= FIN_EX1) a = 2027;
  if (decalage < 0) a = a <= 2027 ? 2027 : a - 1;
  return ex(a);
}
export const libPeriode = (p: Periode) => `du ${dateFr(p.debut)} au ${dateFr(p.fin)}`;
/** Période partagée entre les onglets (gardée pendant la session). */
let periodeMemo: Periode | null = null;
export function usePeriode(defaut: CleP = 'mois', partage = true) {
  const [p, setP] = useState<Periode>(() => (partage && periodeMemo) || periodeDe(defaut));
  useEffect(() => { if (partage) periodeMemo = p; }, [p, partage]);
  return [p, setP] as const;
}

export function ChoixPeriode({ p, changer, sansMois }: { p: Periode; changer: (p: Periode) => void; sansMois?: boolean }) {
  const options: [CleP, string][] = [
    ...(sansMois ? [] : [['mois', 'Ce mois'], ['mois_prec', 'Mois dernier']] as [CleP, string][]),
    ['trimestre', 'Ce trimestre'], ['annee', exerciceDe(aujourdhui()).premier ? 'Exercice 1' : `Exercice ${exerciceDe(aujourdhui()).fin.slice(0, 4)}`],
    // l'exercice précédent n'existe qu'à partir de 2028
    ...(exerciceDe(aujourdhui()).premier ? [] : [['annee_prec', exerciceDe(exerciceDe(aujourdhui()).debut, -1).premier ? 'Exercice 1' : `Exercice ${exerciceDe(exerciceDe(aujourdhui()).debut, -1).fin.slice(0, 4)}`]] as [CleP, string][]),
    ['perso', 'Personnalisée'],
  ];
  return (
    <div className="fin-periode">
      <div className="puces" role="group" aria-label="Période">
        {options.map(([k, l]) => (
          <button key={k} type="button" className="puce-choix" aria-pressed={p.cle === k} onClick={() => changer(periodeDe(k, p.debut, p.fin))}>{l}</button>
        ))}
      </div>
      {p.cle === 'perso' ? (
        <div className="fin-dates">
          <label className="champ"><span>Du</span><input className="input" type="date" value={p.debut} max={p.fin} onChange={(e) => e.target.value && changer({ ...p, debut: e.target.value })} /></label>
          <label className="champ"><span>Au</span><input className="input" type="date" value={p.fin} min={p.debut} onChange={(e) => e.target.value && changer({ ...p, fin: e.target.value })} /></label>
        </div>
      ) : <p className="small fin-periode-txt">Période {libPeriode(p)}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Noms des personnes (qui a encaissé, saisi…) */
export function useNoms(ids: (string | null | undefined)[]) {
  const sb = createClient();
  const { membres } = useAdmin();
  const [extra, setExtra] = useState<Record<string, string>>({});
  const manquants = useMemo(() => {
    const connus = new Set(membres.map((m) => m.id));
    return [...new Set(ids.filter(Boolean) as string[])].filter((i) => !connus.has(i) && !(i in extra)).sort();
  }, [ids, membres, extra]);
  const cle = manquants.join(',');
  useEffect(() => {
    if (!manquants.length) return;
    // V5 (I5) : noms_profils() (prénom, nom seulement) ; la table profils n'est plus lisible pour les autres comptes
    sb.rpc('noms_profils', { p_ids: manquants.slice(0, 200) }).then(({ data }) => {
      const n: Record<string, string> = {};
      for (const i of manquants) n[i] = '';
      for (const p of (data as R[]) ?? []) n[p.id] = nomDe(p);
      setExtra((x) => ({ ...x, ...n }));
    });
  }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps
  return (id?: string | null) => {
    if (!id) return '—';
    const m = membres.find((x) => x.id === id);
    return m ? nomDe(m) : extra[id] || 'Membre de l’équipe';
  };
}

/* ---------------------------------------------------------------- Graphiques */
export type Part = { cle: string; libelle: string; valeur: number; couleur: string };

/** Regroupe au-delà de 7 parts dans « Autres » (jamais une couleur générée). */
function plier(parts: Part[], max = 7): Part[] {
  let p = parts.filter((x) => x.valeur > 0).sort((a, b) => b.valeur - a.valeur);
  // Plusieurs parts sans couleur propre (gris) : une seule part « Autres », jamais deux gris indiscernables
  const gris = p.filter((x) => x.couleur === GRIS);
  if (gris.length > 1) p = [...p.filter((x) => x.couleur !== GRIS), { cle: '_autres', libelle: 'Autres', valeur: gris.reduce((s, x) => s + x.valeur, 0), couleur: GRIS }];
  const autres = p.find((x) => x.cle === '_autres');
  const colores = p.filter((x) => x.cle !== '_autres');
  if (p.length <= max) return [...colores, ...(autres ? [autres] : [])];
  const garde = colores.slice(0, max - 1);
  const reste = p.filter((x) => !garde.includes(x)).reduce((s, x) => s + x.valeur, 0);
  return [...garde, { cle: '_autres', libelle: 'Autres', valeur: reste, couleur: GRIS }];
}
/** Maximum « rond » d'une échelle (1, 2, 2,5, 5 × 10ⁿ) : graduations lisibles. */
export function maxRond(v: number) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

/** Anneau (donut) : arcs avec un filet de 2 px, total au centre, légende chiffrée à côté, détail au survol ou au toucher. */
export function Donut({ titre, parts, vide = 'Rien sur cette période.', centre = 'au total' }: { titre: string; parts: Part[]; vide?: string; centre?: string }) {
  const p = plier(parts);
  const total = p.reduce((s, x) => s + x.valeur, 0);
  const [actif, setActif] = useState<string | null>(null);
  const R0 = 70, EP = 26, C = 2 * Math.PI * R0;
  const ecart = p.length > 1 ? 2 : 0;
  let cumul = 0;
  const sel = p.find((x) => x.cle === actif);
  return (
    <figure className="fin-graph fin-donut">
      <figcaption className="fin-graph-titre">{titre}</figcaption>
      {!total ? <p className="muted">{vide}</p> : (
        <div className="fin-donut-corps">
          <div className="fin-donut-svg">
            <svg viewBox="0 0 180 180" role="img" aria-label={`${titre} : ${p.map((x) => `${x.libelle} ${eur(x.valeur)}`).join(', ')}`}>
              <circle cx="90" cy="90" r={R0} fill="none" stroke="var(--creme2, #efe6da)" strokeWidth={EP} />
              {p.map((x) => {
                const long = (x.valeur / total) * C;
                const debut = cumul; cumul += long;
                return (
                  <circle key={x.cle} cx="90" cy="90" r={R0} fill="none" stroke={x.couleur} strokeWidth={actif === x.cle ? EP + 8 : EP}
                    strokeDasharray={`${Math.max(0, long - ecart)} ${C}`} strokeDashoffset={-debut} transform="rotate(-90 90 90)"
                    opacity={actif && actif !== x.cle ? 0.45 : 1} className="fin-arc"
                    onMouseEnter={() => setActif(x.cle)} onMouseLeave={() => setActif(null)} onClick={() => setActif(actif === x.cle ? null : x.cle)}>
                    <title>{`${x.libelle} : ${eur(x.valeur)} (${pct(x.valeur, total)})`}</title>
                  </circle>
                );
              })}
            </svg>
            <div className="fin-donut-centre" aria-hidden="true">
              <b>{eur(sel ? sel.valeur : total)}</b>
              <span>{sel ? `${sel.libelle} · ${pct(sel.valeur, total)}` : centre}</span>
            </div>
          </div>
          <ul className="fin-legende">
            {p.map((x) => (
              <li key={x.cle}>
                <button type="button" aria-pressed={actif === x.cle} onClick={() => setActif(actif === x.cle ? null : x.cle)}
                  onMouseEnter={() => setActif(x.cle)} onMouseLeave={() => setActif(null)}>
                  <i style={{ background: x.couleur }} aria-hidden="true" />
                  <span>{x.libelle}</span>
                  <b>{eur(x.valeur)}</b>
                  <em>{pct(x.valeur, total)}</em>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const libMois = (m: string, long = false) => {
  const [a, n] = m.split('-').map(Number);
  return long ? new Date(Date.UTC(a, n - 1, 15)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : MOIS_COURTS[n - 1];
};

/** Barres groupées recettes / dépenses par mois (une seule échelle), détail au survol ou au toucher, tableau des chiffres. */
export function BarresMois({ titre, mois }: { titre: string; mois: R[] }) {
  const [actif, setActif] = useState<string | null>(null);
  const max = maxRond(Math.max(0, ...mois.map((m) => Math.max(Number(m.recettes), Number(m.depenses), 0))));
  const sel = mois.find((m) => m.mois === actif);
  const annees = new Set(mois.map((m) => m.mois.slice(0, 4))).size > 1;
  return (
    <figure className="fin-graph fin-barres">
      <figcaption className="fin-graph-titre">{titre}</figcaption>
      <ul className="fin-legende ligne" aria-hidden="true">
        <li><span className="fin-leg-simple"><i style={{ background: C_RECETTES }} />Recettes nettes</span></li>
        <li><span className="fin-leg-simple"><i style={{ background: C_DEPENSES }} />Dépenses</span></li>
      </ul>
      <p className="fin-barres-detail" aria-live="polite">
        {sel ? <><b>{libMois(sel.mois, true)}</b> · recettes {eur(sel.recettes)} · dépenses {eur(sel.depenses)} · résultat <b>{eur(Number(sel.recettes) - Number(sel.depenses))}</b></>
          : <span className="muted">Touchez un mois pour voir le détail.</span>}
      </p>
      <div className="fin-barres-zone">
        <div className="fin-barres-echelle" aria-hidden="true"><span>{eur(max)}</span><span>{eur(max / 2)}</span><span>0 €</span></div>
        <div className="fin-barres-defile">
          <div className="fin-barres-grille" style={{ ['--n' as any]: Math.max(1, mois.length) }}>
            {mois.map((m) => (
              <button key={m.mois} type="button" className="fin-barres-col" aria-pressed={actif === m.mois}
                aria-label={`${libMois(m.mois, true)} : recettes ${eur(m.recettes)}, dépenses ${eur(m.depenses)}`}
                onMouseEnter={() => setActif(m.mois)} onFocus={() => setActif(m.mois)} onClick={() => setActif(actif === m.mois ? null : m.mois)}>
                <span className="fin-barres-paire">
                  <span className="fin-barre" style={{ height: `${(Math.max(0, Number(m.recettes)) / max) * 100}%`, background: C_RECETTES }} />
                  <span className="fin-barre" style={{ height: `${(Math.max(0, Number(m.depenses)) / max) * 100}%`, background: C_DEPENSES }} />
                </span>
                <span className="fin-barres-lib">{libMois(m.mois)}{annees ? ` ${m.mois.slice(2, 4)}` : ''}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <details className="fin-details">
        <summary>Voir les chiffres</summary>
        <div className="fin-table-defile">
          <table className="table">
            <thead><tr><th>Mois</th><th className="num">Recettes nettes</th><th className="num">Dépenses</th><th className="num">Résultat</th></tr></thead>
            <tbody>{mois.map((m) => <tr key={m.mois}><td>{libMois(m.mois, true)}</td><td className="num">{eur2(m.recettes)}</td><td className="num">{eur2(m.depenses)}</td><td className="num">{eur2(Number(m.recettes) - Number(m.depenses))}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Barre horizontale simple (part d'un total), pour les comptes de résultat. */
export function BarreH({ libelle, valeur, max, couleur, droite }: { libelle: ReactNode; valeur: number; max: number; couleur: string; droite?: ReactNode }) {
  return (
    <li className="fin-barreh">
      <span className="fin-barreh-lib">{libelle}</span>
      <span className="fin-barreh-piste"><span style={{ width: `${max > 0 ? Math.max(1.5, (Math.max(0, valeur) / max) * 100) : 0}%`, background: couleur }} /></span>
      <b>{droite ?? eur(valeur)}</b>
    </li>
  );
}

/** Tuile chiffre (grande, lisible en projection). */
export function Tuile({ libelle, valeur, detail, ton, onClick }: { libelle: string; valeur: ReactNode; detail?: ReactNode; ton?: 'ok' | 'att' | 'err' | ''; onClick?: () => void }) {
  const corps = <><span className="fin-tuile-lib">{libelle}</span><b className="fin-tuile-val">{valeur}</b>{detail && <span className="fin-tuile-det">{detail}</span>}</>;
  return onClick
    ? <button type="button" className={`fin-tuile ${ton ?? ''}`} onClick={onClick}>{corps}</button>
    : <div className={`fin-tuile ${ton ?? ''}`}>{corps}</div>;
}

/* ---------------------------------------------------------------- Contrôle du journal (partie double) */
export type Ecriture = { journal: string; date_ecriture: string; piece: string; compte: string | null; libelle_compte: string | null; libelle: string; debit: number; credit: number; analytique: string | null; tiers: string | null };
/** Débit = Crédit (au centime), pièces déséquilibrées, lignes sans compte. */
export function controleJournal(lignes: Ecriture[]) {
  let d = 0, c = 0;
  const parPiece = new Map<string, number>();
  const sansCompte: Ecriture[] = [];
  for (const l of lignes) {
    d += cents(l.debit); c += cents(l.credit);
    parPiece.set(l.piece, (parPiece.get(l.piece) ?? 0) + cents(l.debit) - cents(l.credit));
    if (!l.compte) sansCompte.push(l);
  }
  const piecesKo = [...parPiece.entries()].filter(([, v]) => v !== 0).map(([k]) => k);
  return { debit: d / 100, credit: c / 100, equilibre: d === c && !piecesKo.length && !sansCompte.length, ecart: (d - c) / 100, piecesKo, sansCompte, n: lignes.length };
}

/** Nom et couleur d'un pôle (clé « sans_pole » ou vide → gris). */
export function infoPole(poles: { id: string; nom: string; couleur: string }[], id?: string | null) {
  if (!id || id === 'sans_pole') return { nom: 'Sans pôle', couleur: GRIS };
  if (id === 'bureau') return { nom: 'Bureau', couleur: '#1B283B' };
  const p = poles.find((x) => x.id === id);
  return { nom: p ? p.nom.replace(/^Pôle\s+/i, '') : id, couleur: p?.couleur ?? GRIS };
}
