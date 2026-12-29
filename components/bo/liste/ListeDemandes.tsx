'use client';
// La liste des demandes (maquette 05 ; 03-ARCHITECTURE § 3) : une seule liste, rangée par « C'est à qui » et par ce qu'il y a à
// faire, dans l'ordre que donne la base (liste_demandes) : urgent, points de suivi du jour, familles bloquées, familles qui ont
// avancé, à nous d'agir, plus tard, à prendre (terminées : dans leur vue). En haut, 3 tuiles (points du jour, familles qui ont
// avancé, familles bloquées) qui ne gardent que leur groupe ; puis les vues À moi · Mon pôle · À prendre · Toutes (bureau) et
// « Filtres » (pôle, motif, c'est à qui, en retard, terminées). Chaque ligne : qui, quoi, c'est à qui, la barre d'avancement de
// ses démarches, la prochaine chose et UN bouton. Le reste de la ligne ouvre la fiche (#demande/DOS-…).
// Adresses : #demandes (vue par défaut : À moi ; Toutes pour le bureau), #demandes/<vue>. Les choix sont gardés sur l'appareil.
// Sans le socle en base (fonctionManquante) : l'écran actuel (repli) reste.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { listeDemandes, fonctionManquante, messageBase } from '@/lib/bo/api';
import type { FiltresListe, GroupeDemandes, GroupeListe, ListeDemandes as TListe, VueListe } from '@/lib/bo/types';
import { VUES } from '@/lib/bo/lexique';
import { POLES, SERVICES } from '@/lib/donnees';
import { useAdmin } from '@/components/admin/outils';
import { EVT_NOTIF } from '@/components/Notifications';
import EnTetePage from '@/components/bo/commun/EnTetePage';
import Icone from '@/components/bo/commun/Icone';
import LigneDemandeBo from './LigneDemande';
import FeuilleFiltres, { libellesFiltres, type Choix } from './FeuilleFiltres';
import { useActionLigne } from './useActionLigne';
import './liste.css';

export const ACCROCHE = false;

const VUES_OK: VueListe[] = ['a_moi', 'mon_pole', 'a_prendre', 'toutes', 'terminees'];
/** Les 3 tuiles de la maquette : le groupe qu'elles gardent, leur pictogramme et leur couleur. */
const TUILES: { cle: GroupeListe; titre: string; court: string; aide: string; icone: string; ton: string }[] = [
  { cle: 'points_du_jour', titre: 'Points de suivi à faire aujourd’hui', court: 'Points du jour', aide: '« Où en êtes-vous ? »', icone: 'tel', ton: 't-appel' },
  { cle: 'ont_avance', titre: 'Familles qui ont avancé', court: 'Ont avancé', aide: 'depuis le dernier point', icone: 'coche2', ton: 't-lire' },
  { cle: 'bloquees', titre: 'Familles bloquées', court: 'Bloquées', aide: 'une aide à donner', icone: 'alerte', ton: 't-urgence' },
];
const COMPTEUR_GROUPE: Partial<Record<GroupeListe, string>> = { urgent: 'lat', sans_referent: 'lat', bloquees: 'lat', plus_tard: 'neutre', a_prendre: 'neutre', terminees: 'neutre', a_nous: 'neutre' };

const cleStockage = (id: string) => `dk-bo-liste-${id}`;
function lireChoix(id: string): Choix | null {
  try { const c = JSON.parse(localStorage.getItem(cleStockage(id)) || 'null'); return c && typeof c === 'object' ? c : null; } catch { return null; }
}

export default function ListeDemandes({ param, repli }: { param?: string; repli: ReactNode }) {
  const { moi, gouv, secretariat, direction, poles, aller } = useAdmin();
  const bureau = !!(gouv || secretariat || direction);
  const vueParam = VUES_OK.includes(param as VueListe) ? (param as VueListe) : undefined;
  const [choix, setChoix] = useState<Choix>(() => ({ vue: bureau ? 'toutes' : 'a_moi', filtres: {} }));
  const [pret, setPret] = useState(false);
  useEffect(() => { // choix gardés d'une visite à l'autre ; l'adresse #demandes/<vue> l'emporte
    const c = lireChoix(moi.id);
    setChoix((x) => ({ vue: vueParam ?? c?.vue ?? x.vue, filtres: c?.filtres ?? {} }));
    setPret(true);
  }, [moi.id, vueParam]);
  useEffect(() => { if (pret) try { localStorage.setItem(cleStockage(moi.id), JSON.stringify(choix)); } catch { /* stockage fermé */ } }, [choix, pret, moi.id]);

  const [l, setL] = useState<TListe | null>(null);
  const [erreur, setErreur] = useState('');
  const [manque, setManque] = useState(false);
  const [tuile, setTuile] = useState<GroupeListe | null>(null);
  const [filtresOuverts, setFiltresOuverts] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await listeDemandes(createClient(), choix.vue, choix.filtres);
    // Sans le socle, ou si la base répond que la liste n'est pas pour cette personne : l'écran actuel reste
    if (error) { if (fonctionManquante(error) || (error.code === 'P0001' && !l)) setManque(true); else setErreur(messageBase(error, 'La liste n’a pas pu être chargée.')); return; }
    setErreur(''); setL(data);
  }, [choix]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pret) charger(); }, [pret, charger]);
  useEffect(() => {
    const f = () => { if (pret) charger(); };
    const vis = () => { if (document.visibilityState === 'visible') f(); };
    window.addEventListener(EVT_NOTIF, f); document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener(EVT_NOTIF, f); document.removeEventListener('visibilitychange', vis); };
  }, [pret, charger]);
  const { agir, enCours } = useActionLigne(charger);

  const groupe = (k: GroupeListe) => l?.groupes.find((g) => g.cle === k);
  const groupes: GroupeDemandes[] = useMemo(() => (l?.groupes ?? []).filter((g) => !tuile || g.cle === tuile), [l, tuile]);
  const actifs = libellesFiltres(choix.filtres);
  const nomPole = (id?: string) => POLES.find((p) => p.id === id)?.nom ?? id ?? '';
  const changerVue = (v: VueListe) => { setTuile(null); setChoix((c) => ({ ...c, vue: v })); if (param) history.replaceState(null, '', '#demandes'); };
  const retirer = (k: keyof FiltresListe) => setChoix((c) => { const f = { ...c.filtres }; delete f[k]; return { ...c, filtres: f }; });

  if (manque) return <>{repli}</>;

  const vues: { v: VueListe; n: number | null }[] = [
    { v: 'a_moi', n: l?.compteurs.a_moi ?? null }, { v: 'mon_pole', n: l?.compteurs.mon_pole ?? null }, { v: 'a_prendre', n: l?.compteurs.a_prendre ?? null },
    ...(bureau || l?.compteurs.toutes != null ? [{ v: 'toutes' as VueListe, n: l?.compteurs.toutes ?? null }] : []),
  ];
  const monPole = poles.length === 1 ? poles[0].nom : '';
  const vide = l && !groupes.some((g) => g.lignes.length);
  const phraseFiltre = [tuile && TUILES.find((t) => t.cle === tuile)?.titre.toLowerCase(), ...actifs.map((a) => a.mot.toLowerCase())].filter(Boolean).join(', ');

  return (
    <div className="bo-liste">
      <EnTetePage titre={choix.vue === 'terminees' ? 'Demandes terminées' : 'Demandes'}
        texte={choix.vue === 'terminees' ? 'Réglées ou fermées depuis 90 jours. Chacune garde son bilan.'
          : 'La famille fait ses démarches ; on voit où elle en est. Les réglées et fermées sont dans « Terminées ».'}
        retour={choix.vue === 'terminees' ? { mot: 'Demandes en cours', onClick: () => changerVue(bureau ? 'toutes' : 'a_moi') } : undefined} />

      {choix.vue !== 'terminees' && (
        <div className="bo-l-tuiles" role="group" aria-label="Ce qui demande une action aujourd’hui">
          {TUILES.map((t) => {
            const nb = groupe(t.cle)?.nombre ?? 0;
            return (
              <button key={t.cle} type="button" className="bo-l-tuile" aria-pressed={tuile === t.cle} disabled={!l}
                onClick={() => setTuile((x) => (x === t.cle ? null : t.cle))}>
                <span className={`bo-l-tuile-ic ${t.ton}`} aria-hidden="true"><Icone n={t.icone} /></span>
                <span className="txt"><b><span className="long">{t.titre}</span><span className="court" aria-hidden="true">{t.court}</span></b><small>{t.aide}</small></span>
                <span className="nb">{l ? nb : '…'}</span>
              </button>);
          })}
        </div>)}

      <div className="bo-l-barre">
        {choix.vue !== 'terminees' && (
          <div className="bo-l-vues" role="group" aria-label="Quelles demandes">
            {vues.map(({ v, n }) => (
              <button key={v} type="button" className="bo-l-vue" aria-pressed={choix.vue === v} onClick={() => changerVue(v)}>
                {VUES[v]}{n != null && <span className="nb">{n}</span>}
              </button>))}
          </div>)}
        <button type="button" className="bo-btn contour petit bo-l-filtres" aria-haspopup="dialog" onClick={() => setFiltresOuverts(true)}>
          <Icone n="reglages" />Filtres{actifs.length > 0 && <span className="nb">{actifs.length}</span>}
        </button>
      </div>
      {(actifs.length > 0 || tuile) && (
        <ul className="bo-l-actifs" aria-label="Filtres actifs">
          {tuile && <li><button type="button" className="bo-l-actif" onClick={() => setTuile(null)}>{TUILES.find((t) => t.cle === tuile)?.titre}<Icone n="croix" /><span className="bo-sr">: retirer</span></button></li>}
          {actifs.map((a) => <li key={a.cle}><button type="button" className="bo-l-actif" onClick={() => retirer(a.cle)}>{a.mot}<Icone n="croix" /><span className="bo-sr">: retirer</span></button></li>)}
        </ul>)}

      {erreur && <p className="bo-l-erreur" role="alert">{erreur} <button type="button" className="bo-lien" onClick={charger}>Réessayer</button></p>}
      {!l && !erreur && <div className="bo-l-sq" role="status" aria-label="Chargement des demandes"><i /><i /><i /></div>}

      {l && (
        <div className="bo-l-tableau">
          <div className="bo-l-cols" aria-hidden="true"><span>Personne et demande</span><span>C’est à qui, ses démarches</span><span>Prochaine chose</span><span /></div>
          {vide ? (
            <div className="bo-l-vide">
              <p><b>{phraseFiltre ? `Aucune demande pour : ${phraseFiltre}.` : choix.vue === 'a_moi' ? 'Aucune demande à vous pour le moment.' : 'Aucune demande ici.'}</b></p>
              {choix.vue === 'a_moi' && !phraseFiltre && <p>Les demandes que vous suivez arrivent ici. Celles de votre pôle sont dans « Mon pôle ».</p>}
              <div className="bo-l-vide-actions">
                {tuile && <button type="button" className="bo-btn contour petit" onClick={() => setTuile(null)}>Voir tous les groupes</button>}
                {actifs.map((a) => <button key={a.cle} type="button" className="bo-btn contour petit" onClick={() => retirer(a.cle)}>Retirer « {a.mot} »</button>)}
                {choix.vue === 'a_moi' && !phraseFiltre && <button type="button" className="bo-btn contour petit" onClick={() => changerVue('mon_pole')}>Voir mon pôle</button>}
              </div>
            </div>
          ) : groupes.filter((g) => g.lignes.length).map((g) => (
            <section key={g.cle} className="bo-l-groupe" aria-labelledby={`bo-l-${g.cle}`}>
              <header className="bo-l-groupe-t">
                <h2 id={`bo-l-${g.cle}`}>{g.titre}</h2>
                <span className={`bo-j-compte ${COMPTEUR_GROUPE[g.cle] ?? ''}`}>{g.nombre}<span className="bo-sr"> {g.nombre > 1 ? 'demandes' : 'demande'}</span></span>
                <p>{g.aide}</p>
              </header>
              <ul className="bo-l-lignes">
                {g.lignes.map((x) => <LigneDemandeBo key={x.demande_id} l={x} moi={moi.id} montrerPole={choix.vue !== 'mon_pole' || poles.length > 1}
                  agir={agir} enCours={enCours === x.demande_id} />)}
              </ul>
            </section>
          ))}
          <footer className="bo-l-pied">
            <span>{choix.vue === 'terminees'
              ? `${groupes.reduce((n, g) => n + g.lignes.length, 0)} demandes terminées depuis 90 jours.`
              : `${l.resume.ouvertes} ${l.resume.ouvertes > 1 ? 'demandes ouvertes' : 'demande ouverte'}${choix.vue === 'mon_pole' && monPole ? ` dans le pôle ${monPole}` : choix.filtres.pole ? ` dans le pôle ${nomPole(choix.filtres.pole)}` : ''}, ${l.resume.bloquees} ${l.resume.bloquees > 1 ? 'familles bloquées' : 'famille bloquée'}, ${l.resume.en_retard} en retard.`}</span>
            {choix.vue !== 'terminees' && <button type="button" className="bo-lien" onClick={() => changerVue('terminees')}>Voir les terminées</button>}
          </footer>
        </div>)}

      <FeuilleFiltres ouverte={filtresOuverts} fermer={() => setFiltresOuverts(false)} choix={choix} bureau={bureau}
        poles={bureau ? POLES.map((p) => ({ id: p.id, nom: p.nom })) : poles.map((p) => ({ id: p.id, nom: p.nom }))} services={SERVICES.map((s) => ({ id: s.id, nom: s.nom }))}
        appliquer={(c) => { setTuile(null); setChoix(c); setFiltresOuverts(false); }} courrier={poles.some((p) => p.fonction === 'responsable' || p.fonction === 'adjoint')
          ? () => { setFiltresOuverts(false); aller('courrier'); } : undefined} />
    </div>
  );
}

