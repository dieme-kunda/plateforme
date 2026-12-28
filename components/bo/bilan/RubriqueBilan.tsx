'use client';
// La rubrique « Bilan » (maquette 09), ouverte par #bilan : « L'aide de la maison ». Présidence, bureau et trésorerie (toute la
// maison, les euros pour voit_finances), direction d'un pôle (le sien). Tout vient de bilan_maison() : 4 chiffres, par pôle,
// « Ce qui va moins bien » avec une action par ligne, les autres chiffres, la fiabilité, et les nouveaux membres par mois
// (mois figés de impact_mois + le mois en cours). Petits nombres masqués par la base (« moins de 3 »).
// Repli : sans le socle (fonctionManquante), le tableau de bord actuel (gouvernement) ou « bientôt ».
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { bilanMaison, fonctionManquante, messageBase } from '@/lib/bo/api';
import { heures } from '@/lib/bo/lexique';
import type { BilanMaison, Masque } from '@/lib/bo/types';
import { Bientot, Icone } from '@/components/bo/commun';
import {
  aujourdhui, debutMois, finMois, autreMois, moisAnnee, nomMois, dateCourte, eurosRonds, csv, telecharger, h, pageDoc, ouvrirDocument, ecrireDocument,
} from '@/components/bo/engagement/outils';
import '@/components/bo/engagement/engagement.css';
import './bilan.css';

export const ACCROCHE = false;

const OUVERTURE = '2026-10-04';
type Periode = 'mois' | 'precedent' | 'ouverture';
type Moins = BilanMaison['moins_bien'][number];

const ICONE_MOINS: Record<Moins['genre'], [string, 'lat' | 'mil']> = {
  premiere_reponse: ['horloge', 'lat'], bloquees: ['alerte', 'lat'], sans_bilan: ['taches', 'mil'], points_en_retard: ['bulle', 'mil'], avis_negatif: ['tel', 'lat'],
};
const AIDE_MOINS: Record<Moins['genre'], string> = {
  premiere_reponse: '', bloquees: 'Une aide à leur proposer : une orientation, un appel, un relais.',
  sans_bilan: 'Leurs chiffres manquent au total.', points_en_retard: 'Des familles attendent qu’on prenne de leurs nouvelles.',
  avis_negatif: 'La direction du pôle les rappelle sous 7 jours : une occasion de réparer.',
};
/** Une action par ligne. Les adresses de la liste et de Ma journée sont celles de la coquille (B). */
function actionMoins(m: Moins): { mot: string; href: string } {
  switch (m.genre) {
    case 'premiere_reponse': return { mot: 'Voir', href: m.numero ? `#demande/${m.numero}` : '#demandes' };
    case 'bloquees': return { mot: 'Voir', href: '#demandes' };
    case 'sans_bilan': return { mot: 'Compléter', href: '#demandes/terminees' };
    case 'points_en_retard': return { mot: 'Ouvrir', href: '#journee' };
    default: return { mot: 'Voir', href: '#journee' };
  }
}

/** « 1 demande(s) terminée(s) » → « 1 demande terminée » ; « 3 … » → « 3 demandes terminées ». */
const accorder = (m: Moins) => m.texte.replace(/\(s\)/g, (m.nombre ?? 2) > 1 ? 's' : '');
const val = (m: Masque) => (m == null ? '0' : m.valeur == null ? m.texte : String(m.valeur));

function bornes(p: Periode): [string, string] {
  const j = aujourdhui();
  if (p === 'mois') return [debutMois(j), j];
  if (p === 'precedent') { const m = autreMois(debutMois(j), -1); return [m, finMois(m)]; }
  return [OUVERTURE, j];
}

export default function RubriqueBilan({ repli }: { param?: string; repli?: ReactNode }) {
  const sb = createClient();
  const id = useId();
  const [periode, setPeriode] = useState<Periode>('mois');
  const [pole, setPole] = useState<string>('');
  const [b, setB] = useState<BilanMaison | null>(null);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'absent' | 'erreur' | 'refus'>('charge');
  const [erreur, setErreur] = useState('');
  const [poles, setPoles] = useState<{ id: string; nom: string }[]>([]);
  const [nouveaux, setNouveaux] = useState<{ mois: string; n: number; enCours?: boolean }[] | null>(null);
  const ceMoisNouveaux = useRef<number | null>(null);

  const charger = useCallback(async (p: Periode, po: string) => {
    const [du, au] = bornes(p);
    const { data, error } = await bilanMaison(sb, du, au, po || undefined);
    if (fonctionManquante(error)) { setEtat('absent'); return; }
    if (error || !data) {
      setErreur(messageBase(error));
      setEtat(/Mon engagement|Réservé/.test(error?.message ?? '') ? 'refus' : 'erreur');
      return;
    }
    if (p === 'mois' && !data.pole) ceMoisNouveaux.current = data.chiffres.nouveaux_membres;
    setB(data); setEtat('ok');
  }, [sb]);

  useEffect(() => { charger(periode, pole); }, [charger, periode, pole]);
  useEffect(() => { sb.from('poles').select('id, nom').order('nom').then(({ data }) => setPoles((data as { id: string; nom: string }[]) ?? [])); }, [sb]);

  // Nouveaux membres par mois : les mois figés (impact_mois, lisible par le bureau) et le mois en cours (bilan_maison)
  useEffect(() => {
    if (etat !== 'ok' || b?.pole || nouveaux) return;
    (async () => {
      const { data } = await sb.from('impact_mois').select('mois, valeur').eq('pole_id', 'tous').eq('indicateur', 'nouveaux_membres').order('mois');
      const lignes: { mois: string; n: number; enCours?: boolean }[] = ((data as { mois: string; valeur: number }[]) ?? []).map((r) => ({ mois: r.mois, n: Number(r.valeur) }));
      if (ceMoisNouveaux.current == null) {
        const [du, au] = bornes('mois');
        const r = await bilanMaison(sb, du, au);
        ceMoisNouveaux.current = r.data?.chiffres.nouveaux_membres ?? null;
      }
      if (ceMoisNouveaux.current != null) lignes.push({ mois: debutMois(aujourdhui()), n: ceMoisNouveaux.current, enCours: true });
      setNouveaux(lignes.slice(-12));
    })();
  }, [etat, b, nouveaux, sb]);

  if (etat === 'absent') return repli ? <>{repli}</> : <div className="ad-page"><h1 className="bo-sr">Bilan</h1><Bientot titre="Bilan" texte="Le bilan de votre pôle arrive bientôt ici." /></div>;
  if (etat === 'refus') return (
    <div className="ad-page"><h1 className="bl-h1">L’aide de la maison</h1>
      <p className="cg-info" role="status"><Icone n="cadenas" taille={20} /><span>{erreur}</span></p>
      <a className="bo-btn contour" href="#engagement">Ouvrir « Mon engagement »</a></div>);
  if (etat === 'charge' && !b) return <div className="ad-page"><h1 className="bl-h1">L’aide de la maison</h1><p className="bo-meta" role="status">Chargement du bilan…</p></div>;
  if (etat === 'erreur' && !b) return (
    <div className="ad-page"><h1 className="bl-h1">L’aide de la maison</h1><p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{erreur}</p>
      <button type="button" className="bo-btn contour" onClick={() => { setEtat('charge'); charger(periode, pole); }}>Réessayer</button></div>);
  if (!b) return null;

  const c = b.chiffres;
  const nomPole = b.pole ? (poles.find((p) => p.id === b.pole)?.nom ?? b.par_pole.find((p) => p.pole === b.pole)?.nom ?? b.pole) : null;
  const libPeriode = periode === 'mois' ? moisAnnee(b.du) : periode === 'precedent' ? moisAnnee(b.du) : 'depuis l’ouverture';
  const maxPole = Math.max(1, ...b.par_pole.map((p) => p.minutes));
  const directionSeule = !!b.pole && !pole;           // une direction de pôle : la base a choisi son pôle
  const maxNouveaux = Math.max(1, ...(nouveaux ?? []).map((n) => n.n));

  function exporterCsv() {
    const lignes: unknown[][] = [[`L’aide de la maison, ${libPeriode}${nomPole ? `, pôle ${nomPole}` : ''}`], [`Du ${dateCourte(b!.du)} au ${dateCourte(b!.au)}`], [],
      ['Indicateur', 'Valeur'],
      ['Familles orientées', val(c.familles_orientees)], ['Démarches abouties avec notre aide', c.demarches_abouties.n], ['Démarches suivies', c.demarches_abouties.sur],
      ['Familles mobilisées', val(c.familles_mobilisees)], ['Familles accompagnées', val(c.familles_accompagnees)], ['Heures d’accompagnement', heures(c.minutes)],
      ...(c.valeur != null ? [['Valeur du temps offert (€)', Math.round(c.valeur)]] : []),
      ['Bénévoles', c.benevoles], ['Demandes reçues', c.demandes_recues], ['Points de suivi', c.points_suivi], ['Guides et fiches envoyés', c.guides_envoyes],
      ['Annonces aux membres', c.annonces], ['Avis « Oui »', c.avis.content], ['Avis reçus', c.avis.total],
      ['Première réponse, médiane (heures)', c.premiere_reponse_mediane_h ?? ''], ...(c.nouveaux_membres != null ? [['Nouveaux membres', c.nouveaux_membres]] : []),
      ['Demandes terminées avec un bilan', `${b!.fiabilite.bilans} sur ${b!.fiabilite.terminees}`], [],
      ['Pôle', 'Heures', 'Familles'], ...b!.par_pole.map((p) => [p.nom, heures(p.minutes), val(p.familles)]), [],
      ['Petits nombres (moins de 3) masqués pour ne reconnaître personne. Aucun nom.']];
    telecharger(`aide-de-la-maison-${b!.du}-${b!.au}.csv`, csv(lignes));
  }

  function rapport() {
    const f = ouvrirDocument();
    const moinsTxt = b!.moins_bien.map((m) => m.genre === 'premiere_reponse' ? 'Une famille a attendu sa première réponse plus longtemps que prévu.' : accorder(m));
    ecrireDocument(f, 'L’aide de la maison', pageDoc(`
      <h1>L’aide de la maison</h1>
      <p class="sous">${h(libPeriode[0].toUpperCase() + libPeriode.slice(1))}${nomPole ? ` · pôle ${h(nomPole)}` : ''} · du ${h(dateCourte(b!.du))} au ${h(dateCourte(b!.au))}</p>
      <p>Orienter, accompagner, mobiliser : tiré de ce que l’équipe note au fil des demandes. On ne compte jamais une démarche faite à la place d’une famille : on compte celles qu’elle a menées avec notre aide.</p>
      <div class="chiffres">
        <div><b>${h(val(c.familles_orientees))}</b>familles orientées vers le bon service</div>
        <div><b>${h(c.demarches_abouties.n)} sur ${h(c.demarches_abouties.sur)}</b>démarches abouties avec notre aide</div>
        <div><b>${h(val(c.familles_mobilisees))}</b>familles mobilisées</div>
        <div><b>${h(heures(c.minutes))}</b>d’accompagnement${c.valeur != null ? `, environ ${h(eurosRonds(c.valeur))} de temps offert` : ''}</div>
      </div>
      <h2>Par pôle</h2>
      <table><thead><tr><th>Pôle</th><th class="n">Heures</th><th class="n">Familles</th></tr></thead><tbody>
      ${b!.par_pole.map((p) => `<tr><td>${h(p.nom)}</td><td class="n">${h(heures(p.minutes))}</td><td class="n">${h(val(p.familles))}</td></tr>`).join('') || '<tr><td colspan="3">Rien encore sur la période.</td></tr>'}
      </tbody></table>
      <h2>Les autres chiffres</h2>
      <ul><li>${h(c.points_suivi)} points de suivi</li><li>${h(c.guides_envoyes)} guides et fiches envoyés</li><li>${h(c.annonces)} annonces aux membres, toutes avec accord</li>
      <li>${h(c.avis.content)} familles sur ${h(c.avis.total)} disent que l’aide a servi</li>${c.nouveaux_membres != null ? `<li>${h(c.nouveaux_membres)} nouveaux membres</li>` : ''}</ul>
      <h2>Ce qu’on améliore</h2>
      ${moinsTxt.length ? `<ul>${moinsTxt.map((t) => `<li>${h(t)}</li>`).join('')}</ul>` : '<p>Rien à signaler sur la période.</p>'}
      <p class="mention">${h(b!.fiabilite.bilans)} demandes terminées sur ${h(b!.fiabilite.terminees)} ont un bilan. Sous 3, un nombre est remplacé par « moins de 3 » pour qu’on ne puisse reconnaître personne. Aucun nom.${c.valeur != null ? ' Le temps offert est compté au SMIC horaire brut ; aucun reçu fiscal.' : ''}</p>`));
  }

  return (
    <div className="ad-page bl">
      <div className="bl-tete">
        <div>
          <h1 className="bl-h1">L’aide de la maison{nomPole ? <span className="bl-pole"> · {nomPole}</span> : null}</h1>
          <p className="bo-meta">Orienter, accompagner, mobiliser : tiré de ce que l’équipe note au fil des demandes.</p>
        </div>
        <div className="bl-filtres">
          <div className="cg-pilules" role="group" aria-label="Période">
            {(['mois', 'precedent', 'ouverture'] as Periode[]).map((p) => (
              <button key={p} type="button" className="cg-pil" aria-pressed={periode === p} onClick={() => setPeriode(p)}>
                {p === 'ouverture' ? 'Depuis l’ouverture' : moisAnnee(bornes(p)[0])}</button>))}
          </div>
          {poles.length > 0 && !directionSeule && (
            <label className="bl-select"><Icone n="pole" taille={20} /><span className="bo-sr">Pôle</span>
              <select value={pole} onChange={(e) => setPole(e.target.value)}>
                <option value="">Tous les pôles</option>
                {poles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select></label>)}
        </div>
      </div>

      <div className="bl-quatre">
        <div className="bl-k"><b>{val(c.familles_orientees)}</b><p className="lib">familles orientées</p><p className="evo riz">vers le bon service, avec un point de suivi</p></div>
        <div className="bl-k"><b>{c.demarches_abouties.n} sur {c.demarches_abouties.sur}</b><p className="lib">démarches abouties avec notre aide</p><p className="evo riz">menées par les familles elles-mêmes</p></div>
        <div className="bl-k"><b>{val(c.familles_mobilisees)}</b><p className="lib">familles mobilisées</p><p className="evo bronze">présentes pour un deuil, une annonce, un mariage</p></div>
        <div className="bl-k"><b>{heures(c.minutes)}</b><p className="lib">d’accompagnement</p>
          <p className="evo bronze">{c.valeur != null ? `environ ${eurosRonds(c.valeur)} de temps offert` : `données par ${c.benevoles} ${c.benevoles > 1 ? 'bénévoles' : 'bénévole'}`}</p></div>
      </div>

      <div className="bl-deux">
        <section className="cg-carte" aria-labelledby={`${id}-po`}>
          <h2 id={`${id}-po`}>Par pôle : heures d’accompagnement</h2>
          {b.par_pole.length === 0 ? <p className="bo-meta bl-vide">Rien de noté sur la période pour l’instant.</p> : (
            <div className="bl-barres">
              {b.par_pole.map((p) => (
                <div className="bl-barre" key={p.pole}><span>{p.nom}</span><span className="piste" aria-hidden="true"><i style={{ width: `${Math.round((p.minutes / maxPole) * 100)}%` }} /></span>
                  <span className="v">{heures(p.minutes)}, {p.familles?.valeur == null ? (p.familles?.texte ?? '0') : `${p.familles.valeur} ${p.familles.valeur > 1 ? 'familles' : 'famille'}`}</span></div>))}
            </div>)}
          <p className="bo-meta" style={{ marginTop: 14 }}>Sous 3 familles, le nombre est caché pour qu’on ne puisse reconnaître personne.</p>
        </section>

        <section className="cg-carte" aria-labelledby={`${id}-mb`}>
          <h2 id={`${id}-mb`} className="bl-h2">Ce qui va moins bien {b.moins_bien.length > 0 && <span className="cg-compteur lat">{b.moins_bien.length}</span>}</h2>
          {b.moins_bien.length === 0 ? <p className="bl-rien"><Icone n="coche2" taille={22} />Rien à signaler : pas de réponse en retard, pas de famille bloquée, tous les bilans sont faits.</p> : (
            <ul className="bl-moins">
              {b.moins_bien.map((m, i) => {
                const [ic, ton] = ICONE_MOINS[m.genre] ?? ['alerte', 'lat'];
                const a = actionMoins(m);
                const detail = m.genre === 'premiere_reponse'
                  ? [m.numero, m.pole ? `pôle ${poles.find((p) => p.id === m.pole)?.nom ?? m.pole}` : '', m.suivie_par ? `Suivie par ${m.suivie_par}` : 'Personne ne la suit encore'].filter(Boolean).join(', ') + '.'
                  : AIDE_MOINS[m.genre];
                return (
                  <li key={`${m.genre}-${m.demande_id ?? i}`}>
                    <span className={`ic ${ton}`} aria-hidden="true"><Icone n={ic} taille={20} /></span>
                    <div><p className="t">{accorder(m)}</p>{detail && <p className="d">{detail}</p>}</div>
                    <a className="bo-btn contour petit" href={a.href}>{a.mot}<span className="bo-sr"> : {accorder(m)}</span></a>
                  </li>);
              })}
            </ul>)}
        </section>
      </div>

      <div className="bl-autres">
        <div><b>{c.points_suivi}</b><span>points de suivi</span></div>
        <div><b>{c.guides_envoyes}</b><span>guides et fiches envoyés</span></div>
        <div><b>{c.annonces}</b><span>annonces aux membres, toutes avec accord</span></div>
        <div><b>{c.avis.total ? `${c.avis.content} sur ${c.avis.total}` : '0'}</b><span>{c.avis.total ? 'familles disent que l’aide a servi' : 'avis de famille pour l’instant'}</span></div>
      </div>

      {!b.pole && nouveaux && nouveaux.length > 0 && (
        <section className="cg-carte bl-nouveaux" aria-labelledby={`${id}-nm`}>
          <h2 id={`${id}-nm`}>Nouveaux membres, mois par mois</h2>
          <p className="bo-meta">Les personnes qui ont signé la charte et rejoint la maison.</p>
          <ul className="bl-mois">
            {nouveaux.map((n) => (
              <li key={n.mois}>
                <span className="barre" aria-hidden="true"><i style={{ height: `${Math.max(4, Math.round((n.n / maxNouveaux) * 100))}%` }} /></span>
                <b>{n.n}</b><span className="m">{nomMois(n.mois)}{n.enCours ? <><br /><small>en cours</small></> : null}</span>
              </li>))}
          </ul>
        </section>)}

      <div className="bl-pied">
        <button type="button" className="bo-btn" onClick={rapport}><Icone n="doc" />Préparer le rapport d’AG</button>
        <a className="bo-btn contour" href="/chiffres" target="_blank" rel="noopener">Aperçu de la page publique<span className="bo-sr"> (nouvel onglet)</span></a>
        <button type="button" className="bo-btn contour" onClick={exporterCsv}><Icone n="tableau" />Chiffres pour une subvention</button>
        <p className="bo-meta">On ne compte jamais une démarche faite à la place d’une famille : on compte celles qu’elle a menées avec notre aide.
          {' '}{b.fiabilite.terminees ? `${b.fiabilite.bilans} ${b.fiabilite.bilans > 1 ? 'demandes terminées' : 'demande terminée'} sur ${b.fiabilite.terminees} ${b.fiabilite.bilans > 1 ? 'ont' : 'a'} un bilan.` : 'Aucune demande terminée sur la période.'}
          {' '}Les euros : présidence et trésorerie seulement.</p>
      </div>
    </div>
  );
}
