'use client';
// Registre des activités (rubrique « Bilan », #registre) : demande du président (28/12, 16 h 02).
// Une ligne par activité de l'année (passées et à venir), les totaux de l'année et par pôle, l'export tableur.
// Tout vient de registre_activites() (registre_activites.sql) : présidence, bureau, trésorerie (toute la maison), direction d'un pôle (les siens).
// « Présents » = le chiffre unique du scanner et de la fiche (présents + entrées sans billet). Aucun nom. Recettes : voit_finances() seulement.
// La démo (titre « Essai… ») n'est jamais comptée : montrée avec l'étiquette « Démo », sans chiffres, seulement quand elle est en service.
// Toucher une ligne ouvre la fiche de l'activité (#registre/activite/<id>, l'écran existant de components/admin/Activites).
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fonctionManquante, messageBase } from '@/lib/bo/api';
import type { Masque } from '@/lib/bo/types';
import { Bientot, Icone } from '@/components/bo/commun';
import { dateDe, eurosCentimes } from '@/components/bo/engagement/outils';
import { exporterCsv, type Vue } from '@/components/admin/outils';
import Activites from '@/components/admin/Activites';
import '@/components/bo/engagement/engagement.css';
import './bilan.css';
import './registre.css';

type Statut = 'a_venir' | 'en_cours' | 'passee' | 'annulee';
export type LigneRegistre = {
  id: string; titre: string; type: string | null; pole_id: string | null; pole: string | null; lieu: string | null;
  debut: string; fin: string | null; jours: string[]; seances: number; demo: boolean; statut: Statut;
  inscrits: number | null; venus_inscrits: number | null; presents: number | null; sans_billet: number | null; taux: number | null;
  presences: number | null; benevoles: number | null; heures: number | null; recettes: number | null; paiements: number | null;
};
type Totaux = {
  activites: number; passees: number; a_venir: number; inscrits: number; presents: number; venus_inscrits: number; sans_billet: number;
  personnes_reconnues: number; sans_nom: number; familles: Masque; benevoles: number; heures: number | null; recettes: number | null;
  /** Taux des inscrits venus, sur les activités commencées seulement (une activité à venir n'a pas d'absents). */
  taux?: number | null; inscrits_commencees?: number;
};
type Registre = {
  annee: number; annees: number[]; pole: string | null; poles_dirige: string[] | null; voit_finances: boolean; seuil: number;
  heures_reliees: boolean; demo_en_service: boolean; lignes: LigneRegistre[]; totaux: Totaux; par_pole: ({ pole: string | null; nom: string } & Totaux)[];
};

const SANS_POLE = '-';
const MEMO = 'dk-registre';
const STATUT: Record<Statut, [string, string, string]> = {   // mot, ton (cg-etat), icône
  a_venir: ['À venir', 'mil', 'calendrier'], en_cours: ['En cours', 'riz', 'horloge'], passee: ['Passée', 'neutre', 'coche'], annulee: ['Annulée', 'lat', 'croix'],
};

const pl = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
const jourCourt = (j: string, annee = false) => dateDe(j).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', ...(annee ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const jourSeul = (j: string) => dateDe(j).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** « sam. 14 nov. » ; plusieurs séances : « 3 séances, du sam. 10 oct. au sam. 24 oct. ». */
export function datesRegistre(l: Pick<LigneRegistre, 'jours' | 'debut'>): string {
  const j = l.jours?.length ? l.jours : [l.debut.slice(0, 10)];
  if (j.length === 1) return jourCourt(j[0]);
  return `${j.length} séances, du ${jourSeul(j[0])} au ${jourSeul(j[j.length - 1])}`;
}
const val = (m: Masque | undefined) => (m == null ? '0' : m.valeur == null ? m.texte : String(m.valeur));
/** « 0 famille », « 1 famille », « moins de 3 familles », « 4 familles ». */
const familles = (m: Masque | undefined) => `${val(m)} ${m?.valeur != null && m.valeur <= 1 ? 'famille' : 'familles'}`;
const taux = (t: number | null | undefined) => (t == null ? '—' : `${t} %`);
const tauxGlobal = (t: Pick<Totaux, 'inscrits' | 'venus_inscrits' | 'taux'>) => (t.taux !== undefined ? t.taux : t.inscrits > 0 ? Math.round((100 * t.venus_inscrits) / t.inscrits) : null);
/** Tableur : une cellule de texte qui commence par = + - @ (ou une tabulation) serait lue comme une formule : on la neutralise. */
const cellule = (x: string | null | undefined) => { const v = x ?? ''; return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; };
const nombre = (n: number | null | undefined) => (n == null ? '—' : String(n));
/** Pas encore commencée ou annulée : ni taux ni équipe (ce serait un faux 0). */
const compte = (l: LigneRegistre) => !l.demo && l.statut !== 'annulee' && !(l.statut === 'a_venir' && !l.presents);

function EtatLigne({ l }: { l: LigneRegistre }) {
  if (l.demo) return <span className="etq-demo">Démo</span>;
  const [mot, ton, ic] = STATUT[l.statut] ?? STATUT.passee;
  return <span className={`cg-etat ${ton}`}><Icone n={ic} taille={16} />{mot}</span>;
}

/** Présents : le chiffre, « dont N sans billet », et pour plusieurs séances le cumul des journées. */
function Presents({ l, mot }: { l: LigneRegistre; mot?: boolean }) {
  if (l.demo || l.presents == null) return <>—</>;
  if (l.statut === 'a_venir' && !l.presents) return <span className="rg-attente">{mot ? 'présents : pas encore' : 'pas encore'}</span>;
  return (
    <><b>{l.presents}</b>{mot ? ` présent${l.presents > 1 ? 's' : ''}` : null}
      {(l.sans_billet ?? 0) > 0 && <small> dont {l.sans_billet} sans billet</small>}
      {l.seances > 1 && l.presences != null && <small> · {pl(l.presences, 'présence', 'présences')} en tout</small>}</>);
}

export default function RegistreActivites({ param }: { param?: string }) {
  const [vue, ...reste] = (param ?? '').split('/');
  // La fiche de l'activité, telle qu'elle existe déjà ; « Toutes les activités » ramène au registre (#registre/activite)
  if (vue === 'activite' && reste[0]) {
    return <div className="ad-page"><Activites vue={'registre' as Vue} prefixe="activite" sous={reste.join('/')} /></div>;
  }
  return <Registre />;
}

function Registre() {
  const sb = useMemo(() => createClient(), []);
  const id = useId();
  const memo = useMemo(() => { try { return JSON.parse(sessionStorage.getItem(MEMO) ?? '{}') as { annee?: number; pole?: string }; } catch { return {}; } }, []);
  const [annee, setAnnee] = useState<number | null>(memo.annee ?? null);
  const [pole, setPole] = useState<string>(memo.pole ?? '');
  const [r, setR] = useState<Registre | null>(null);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'absent' | 'erreur' | 'refus'>('charge');
  const [erreur, setErreur] = useState('');
  const [poles, setPoles] = useState<{ id: string; nom: string }[]>([]);

  const charger = useCallback(async (a: number | null, po: string) => {
    setEtat((e) => (e === 'ok' ? 'ok' : 'charge'));
    const { data, error } = await sb.rpc('registre_activites', { p_annee: a, p_pole: po || null });
    if (fonctionManquante(error)) { setEtat('absent'); return; }
    if (error || !data) {
      setErreur(messageBase(error));
      setEtat(/Mon engagement|Réservé/.test(error?.message ?? '') ? 'refus' : 'erreur');
      return;
    }
    setR(data as Registre); setEtat('ok');
  }, [sb]);
  useEffect(() => { charger(annee, pole); }, [charger, annee, pole]);
  useEffect(() => { try { sessionStorage.setItem(MEMO, JSON.stringify({ annee, pole })); } catch { /* rien */ } }, [annee, pole]);
  useEffect(() => { sb.from('poles').select('id, nom').order('ordre').then(({ data }) => setPoles((data as { id: string; nom: string }[]) ?? [])); }, [sb]);

  if (etat === 'absent') return <div className="ad-page"><h1 className="bo-sr">Registre des activités</h1><Bientot titre="Registre des activités" texte="Le registre de toutes les activités arrive bientôt ici." /></div>;
  if (etat === 'refus') return (
    <div className="ad-page"><h1 className="bl-h1">Registre des activités</h1>
      <p className="cg-info" role="status"><Icone n="cadenas" taille={20} /><span>{erreur}</span></p>
      <a className="bo-btn contour" href="#engagement">Ouvrir « Mon engagement »</a></div>);
  if (etat === 'charge' && !r) return <div className="ad-page"><h1 className="bl-h1">Registre des activités</h1><p className="bo-meta" role="status">Chargement du registre…</p></div>;
  if (etat === 'erreur' && !r) return (
    <div className="ad-page"><h1 className="bl-h1">Registre des activités</h1><p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{erreur}</p>
      <button type="button" className="bo-btn contour" onClick={() => charger(annee, pole)}>Réessayer</button></div>);
  if (!r) return null;

  const t = r.totaux;
  const fin = r.voit_finances;
  const annees = r.annees.length ? r.annees : [r.annee];
  const choixPoles = r.poles_dirige ? poles.filter((p) => r.poles_dirige!.includes(p.id)) : poles;
  const montrerPoles = r.poles_dirige ? choixPoles.length > 1 : poles.length > 0;
  const nomPole = r.pole ? (r.pole === SANS_POLE ? 'Le gouvernement' : poles.find((p) => p.id === r.pole)?.nom ?? r.pole) : null;
  const tg = tauxGlobal(t);
  const maxPole = Math.max(1, ...r.par_pole.map((p) => p.presents));
  const reelles = r.lignes.filter((l) => !l.demo);
  const href = (l: LigneRegistre) => `#registre/activite/${l.id}`;

  function exporter() {
    const entetes = ['Date(s)', 'Activité', 'Pôle', 'Lieu', 'Statut', 'Séances', 'Inscrits (personnes)', 'Présents', 'Dont sans billet', 'Taux de présence des inscrits (%)',
      'Présences, toutes séances', 'Équipe à l’accueil', 'Heures données', ...(fin ? ['Recettes (€)'] : [])];
    const ligne = (l: LigneRegistre) => [datesRegistre(l), cellule(l.titre), cellule(l.pole ?? 'Le gouvernement'), cellule(l.lieu), STATUT[l.statut]?.[0] ?? '', l.seances,
      nombre(l.inscrits), l.presents ?? '', l.sans_billet ?? '', l.taux ?? '', l.seances > 1 ? (l.presences ?? '') : '', l.benevoles ?? '',
      r!.heures_reliees ? (l.heures ?? '') : 'pas encore reliées', ...(fin ? [l.recettes ?? ''] : [])];
    const total = (nom: string, x: Totaux) => [`${x.activites} activités`, cellule(nom), '', '', '', '', x.inscrits, x.presents, x.sans_billet, tauxGlobal(x) ?? '', '', x.benevoles,
      r!.heures_reliees ? (x.heures ?? '') : 'pas encore reliées', ...(fin ? [x.recettes ?? ''] : [])];
    exporterCsv(`registre-activites-${r!.annee}${r!.pole ? `-${r!.pole === SANS_POLE ? 'sans-pole' : r!.pole}` : ''}.csv`, entetes, [
      ...reelles.map(ligne), [],
      total(`Total ${r!.annee}${nomPole ? `, ${nomPole}` : ''}`, t),
      ...r!.par_pole.map((p) => total(`Pôle ${p.nom}`, p)), [],
      [`Personnes distinctes reconnues : ${t.personnes_reconnues} ; présences sans nom (visiteurs, accompagnants sans fiche, entrées sans billet) : ${t.sans_nom} ; familles (foyers) : ${val(t.familles)}.`],
      ['Présents = le chiffre du scanner et de la fiche (présents + entrées sans billet). Plusieurs séances : les personnes venues au moins une fois. Annulées et brouillons ne comptent pas ; la démo jamais. Aucun nom.'],
      ...(r!.heures_reliees ? [] : [['Heures données : pas encore reliées aux activités (Mon engagement les note par nature).']]),
    ]);
  }

  return (
    <div className="ad-page bl rg">
      <div className="bl-tete">
        <div>
          <h1 className="bl-h1">Registre des activités{nomPole ? <span className="bl-pole"> · {nomPole}</span> : null}</h1>
          <p className="bo-meta">Toutes les activités de l’année, ce qu’elles ont réuni, sans ouvrir les fiches une par une. Les présents sont ceux du scanner et de l’émargement.</p>
        </div>
        <div className="bl-filtres">
          <div className="cg-pilules" role="group" aria-label="Année">
            {annees.map((a) => <button key={a} type="button" className="cg-pil" aria-pressed={r.annee === a} onClick={() => setAnnee(a)}>{a}</button>)}
          </div>
          {montrerPoles && (
            <label className="bl-select"><Icone n="pole" taille={20} /><span className="bo-sr">Pôle</span>
              <select value={pole} onChange={(e) => setPole(e.target.value)}>
                <option value="">{r.poles_dirige ? 'Mes pôles' : 'Tous les pôles'}</option>
                {choixPoles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
                {!r.poles_dirige && <option value={SANS_POLE}>Le gouvernement (sans pôle)</option>}
              </select></label>)}
        </div>
      </div>

      <div className="bl-quatre">
        <div className="bl-k"><b>{t.activites}</b><p className="lib">{t.activites > 1 ? 'activités' : 'activité'} en {r.annee}</p>
          <p className="evo bronze">{t.passees} passée{t.passees > 1 ? 's' : ''} ou en cours, {t.a_venir} à venir</p></div>
        <div className="bl-k"><b>{t.presents}</b><p className="lib">{t.presents > 1 ? 'présents' : 'présent'}</p>
          <p className="evo riz">{t.sans_billet > 0 ? `dont ${t.sans_billet} sans billet` : 'tous avec un billet ou sur la feuille'}</p></div>
        <div className="bl-k"><b>{t.personnes_reconnues}</b><p className="lib">{t.personnes_reconnues > 1 ? 'personnes différentes' : 'personne reconnue'}</p>
          <p className="evo riz">{t.sans_nom > 0 ? `et ${pl(t.sans_nom, 'présence sans nom', 'présences sans nom')}` : 'toutes reconnues'}</p></div>
        <div className="bl-k"><b>{val(t.familles)}</b><p className="lib">familles</p><p className="evo bronze">foyers de l’arbre, sous 3 le nombre est caché</p></div>
      </div>

      <div className="bl-autres">
        <div><b>{t.inscrits}</b><span>personnes inscrites</span></div>
        <div><b>{tg == null ? '—' : `${tg} %`}</b><span>des inscrits sont venus (activités passées ou en cours)</span></div>
        <div><b>{t.benevoles}</b><span>{t.benevoles > 1 ? 'personnes de l’équipe' : 'personne de l’équipe'} à l’accueil et à l’émargement</span></div>
        <div><b>{r.heures_reliees && t.heures != null ? t.heures : '—'}</b><span>{r.heures_reliees ? 'heures données' : 'heures données : pas encore reliées aux activités'}</span></div>
      </div>
      {fin && t.recettes != null && (
        <p className="rg-recettes"><Icone n="caisse" taille={20} /><span><b>{eurosCentimes(t.recettes)}</b> de recettes rattachées aux activités (billets et caisse, remboursements déduits). Visible de la présidence et de la trésorerie seulement.</span></p>)}

      {r.par_pole.length > 0 && (
        <section className="cg-carte rg-poles" aria-labelledby={`${id}-po`}>
          <h2 id={`${id}-po`}>Par pôle</h2>
          <ul className="bl-barres rg-poles-l">
            {r.par_pole.map((p) => (
              <li className="bl-barre" key={p.pole ?? SANS_POLE}>
                <span>{p.nom}</span>
                <span className="piste" aria-hidden="true"><i style={{ width: `${Math.round((p.presents / maxPole) * 100)}%` }} /></span>
                <span className="v">{pl(p.presents, 'présent', 'présents')}</span>
                <span className="rg-detail">{pl(p.activites, 'activité', 'activités')} · {pl(p.personnes_reconnues, 'personne', 'personnes')} · {familles(p.familles)}
                  {' '}· équipe {p.benevoles}{fin && p.recettes != null ? ` · ${eurosCentimes(p.recettes)}` : ''}</span>
              </li>))}
          </ul>
        </section>)}

      <section className="rg-liste" aria-labelledby={`${id}-li`}>
        <div className="rg-liste-tete">
          <div>
            <h2 id={`${id}-li`} className="bl-h2">Les activités de {r.annee} <span className="cg-compteur">{t.activites}</span></h2>
            {r.lignes.length > t.activites && <p className="bo-meta rg-note">{[r.lignes.some((l) => l.statut === 'annulee' && !l.demo) ? 'Les activités annulées' : '', r.lignes.some((l) => l.demo) ? 'la démo' : '']
              .filter(Boolean).join(' et ').replace(/^l/, 'L')} : {r.lignes.filter((l) => l.demo || l.statut === 'annulee').length > 1 ? 'montrées' : 'montrée'} sans être comptée{r.lignes.filter((l) => l.demo || l.statut === 'annulee').length > 1 ? 's' : ''}.</p>}
          </div>
          <button type="button" className="bo-btn contour petit" onClick={exporter} disabled={!reelles.length}><Icone n="tableau" />Exporter (tableur)</button>
        </div>
        {r.lignes.length === 0 ? <p className="bo-meta bl-vide">Aucune activité en {r.annee}{nomPole ? ` pour ${nomPole}` : ''}.</p> : (<>
          {/* Ordinateur : un tableau */}
          <div className="rg-table-zone">
            <table className="rg-table">
              <caption className="bo-sr">Activités de {r.annee} : toucher une ligne ouvre sa fiche</caption>
              <thead><tr>
                <th scope="col">Date</th><th scope="col">Activité</th><th scope="col">Pôle</th>
                <th scope="col" className="n">Inscrits</th><th scope="col" className="n">Présents</th><th scope="col" className="n">Taux</th>
                <th scope="col" className="n">Équipe</th><th scope="col" className="n">Heures</th>{fin && <th scope="col" className="n">Recettes</th>}
              </tr></thead>
              <tbody>
                {r.lignes.map((l) => (
                  <tr key={l.id} className={l.demo ? 'demo' : l.statut === 'annulee' ? 'annulee' : undefined} onClick={() => { location.hash = href(l).slice(1); }}>
                    <td className="d">{datesRegistre(l)}</td>
                    <td><a className="rg-titre" href={href(l)} onClick={(e) => e.stopPropagation()}>{l.titre}</a>
                      <span className="rg-sous"><EtatLigne l={l} />{l.lieu ? <span>{l.lieu}</span> : null}</span></td>
                    <td>{l.pole ?? 'Le gouvernement'}</td>
                    <td className="n">{nombre(l.inscrits)}</td>
                    <td className="n rg-pres"><Presents l={l} /></td>
                    <td className="n">{compte(l) ? taux(l.taux) : '—'}</td>
                    <td className="n">{compte(l) ? nombre(l.benevoles) : '—'}</td>
                    <td className="n">{r.heures_reliees ? nombre(l.heures) : '—'}</td>
                    {fin && <td className="n">{l.recettes == null ? '—' : eurosCentimes(l.recettes)}</td>}
                  </tr>))}
              </tbody>
            </table>
          </div>
          {/* Téléphone : une carte par activité */}
          <ul className="rg-cartes">
            {r.lignes.map((l) => (
              <li key={l.id}>
                <a className={`rg-carte${l.demo ? ' demo' : ''}${l.statut === 'annulee' ? ' annulee' : ''}`} href={href(l)}>
                  <span className="rg-carte-haut"><span className="d">{datesRegistre(l)}</span><EtatLigne l={l} /></span>
                  <b className="rg-titre">{l.titre}</b>
                  <span className="rg-sous">{[l.pole ?? 'Le gouvernement', l.lieu].filter(Boolean).join(' · ')}</span>
                  {!l.demo && (
                    <span className="rg-chiffres">
                      <span><b>{nombre(l.inscrits)}</b> inscrits</span>
                      {l.statut !== 'annulee' && <span className="rg-pres"><Presents l={l} mot /></span>}
                      {compte(l) && <span><b>{taux(l.taux)}</b> des inscrits venus</span>}
                      {compte(l) && <span>équipe à l’accueil <b>{nombre(l.benevoles)}</b></span>}
                      {fin && l.recettes != null && <span><b>{eurosCentimes(l.recettes)}</b></span>}
                    </span>)}
                  {l.demo && <span className="rg-sous">Démo : jamais comptée dans les chiffres.</span>}
                  <Icone n="chevron" taille={20} className="rg-chev" />
                </a>
              </li>))}
          </ul>
        </>)}
      </section>

      <div className="bl-pied">
        <p className="bo-meta">« Présents » : le même chiffre que le scanner et la fiche (personnes pointées ou sur la feuille d’émargement, plus les entrées sans billet).
          {' '}Plusieurs séances : les personnes venues au moins une fois. Le taux compte les inscrits venus. Les activités annulées et les brouillons ne comptent pas{r.demo_en_service ? ', la démo jamais' : ''}.
          {' '}« Équipe » : les personnes qui ont fait l’accueil ou l’émargement.{!r.heures_reliees ? ' Les heures données ne sont pas encore reliées aux activités : « Mon engagement » les note par nature (forum, permanence…).' : ''}
          {' '}Aucun nom ici : la liste des présents est dans la fiche, pour qui organise l’activité et pour le bureau.{fin ? ' Les euros : présidence et trésorerie seulement.' : ''}</p>
      </div>
    </div>
  );
}
