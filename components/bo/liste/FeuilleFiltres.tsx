'use client';
// « Filtres » de la liste (03-ARCHITECTURE § 3.2) : pôle, motif (le service de la demande), c'est à qui, en retard seulement,
// et les terminées. La base filtre (liste_demandes, p_filtres) ; l'écran ne fait que transmettre. « Courrier à trier » mène
// à son écran (directions de pôle).
import { useEffect, useState } from 'react';
import type { CestA, FiltresListe, VueListe } from '@/lib/bo/types';
import { C_EST_A } from '@/lib/bo/lexique';
import { POLES, SERVICES } from '@/lib/donnees';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';

export type Choix = { vue: VueListe; filtres: FiltresListe };

const CESTA: CestA[] = ['nous', 'famille', 'pole', 'organisme'];
const MOT_CESTA: Record<CestA, string> = { nous: 'C’est à nous', famille: 'On attend la famille', pole: 'On attend un autre pôle', organisme: 'On attend un organisme' };

/** Les filtres actifs en mots (pilules Nuit avec une croix). */
export function libellesFiltres(f: FiltresListe): { cle: keyof FiltresListe; mot: string }[] {
  const r: { cle: keyof FiltresListe; mot: string }[] = [];
  if (f.pole) r.push({ cle: 'pole', mot: `Pôle ${(POLES.find((p) => p.id === f.pole)?.nom ?? f.pole).split(/ & |, /)[0]}` });
  if (f.service_id) r.push({ cle: 'service_id', mot: SERVICES.find((s) => s.id === f.service_id)?.nom ?? f.service_id });
  if (f.c_est_a) r.push({ cle: 'c_est_a', mot: MOT_CESTA[f.c_est_a] ?? C_EST_A[f.c_est_a].equipe });
  if (f.en_retard) r.push({ cle: 'en_retard', mot: 'En retard' });
  return r;
}

export default function FeuilleFiltres({ ouverte, fermer, choix, appliquer, poles, services, bureau, courrier }: {
  ouverte: boolean; fermer: () => void; choix: Choix; appliquer: (c: Choix) => void; bureau: boolean;
  poles: { id: string; nom: string }[]; services: { id: string; nom: string }[]; courrier?: () => void;
}) {
  const [f, setF] = useState<FiltresListe>(choix.filtres);
  const [terminees, setTerminees] = useState(choix.vue === 'terminees');
  useEffect(() => { if (ouverte) { setF(choix.filtres); setTerminees(choix.vue === 'terminees'); } }, [ouverte, choix]);
  const pose = <K extends keyof FiltresListe>(k: K, v: FiltresListe[K] | undefined) => setF((x) => { const y = { ...x }; if (v === undefined || v === '' || v === false) delete y[k]; else y[k] = v; return y; });
  const valider = () => appliquer({ vue: terminees ? 'terminees' : choix.vue === 'terminees' ? (bureau ? 'toutes' : 'a_moi') : choix.vue, filtres: f });
  return (
    <Feuille titre="Filtres" sousTitre="Gardés sur cet appareil d’une visite à l’autre." ouverte={ouverte} fermer={fermer}
      pied={[<button key="t" type="button" className="bo-btn contour" onClick={() => { setF({}); setTerminees(false); }}>Tout retirer</button>,
        <button key="v" type="button" className="bo-btn" onClick={valider}>Voir les demandes</button>]}>
      <div className="bo-l-filtres-corps">
        {poles.length > 1 && (
          <div className="bo-l-champ">
            <label htmlFor="bo-l-f-pole">Pôle</label>
            <select id="bo-l-f-pole" value={f.pole ?? ''} onChange={(e) => pose('pole', e.target.value || undefined)}>
              <option value="">Tous {bureau ? 'les pôles' : 'mes pôles'}</option>
              {poles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
          </div>)}
        <div className="bo-l-champ">
          <label htmlFor="bo-l-f-motif">Motif</label>
          <select id="bo-l-f-motif" value={f.service_id ?? ''} onChange={(e) => pose('service_id', e.target.value || undefined)}>
            <option value="">Tous les motifs</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
          </select>
        </div>
        <fieldset className="bo-l-champ">
          <legend>C’est à qui</legend>
          <div className="bo-l-pilules">
            <button type="button" className="bo-l-vue" aria-pressed={!f.c_est_a} onClick={() => pose('c_est_a', undefined)}>Tout le monde</button>
            {CESTA.map((c) => <button key={c} type="button" className="bo-l-vue" aria-pressed={f.c_est_a === c} onClick={() => pose('c_est_a', c)}>{MOT_CESTA[c]}</button>)}
          </div>
        </fieldset>
        <label className="bo-l-case">
          <input type="checkbox" checked={!!f.en_retard} onChange={(e) => pose('en_retard', e.target.checked || undefined)} />
          <span><b>En retard seulement</b><small>Un point ou une tâche dont la date est passée.</small></span>
        </label>
        <label className="bo-l-case">
          <input type="checkbox" checked={terminees} onChange={(e) => setTerminees(e.target.checked)} />
          <span><b>Terminées</b><small>Réglées ou fermées depuis 90 jours, avec leur bilan.</small></span>
        </label>
        {courrier && <button type="button" className="bo-maison-lien" onClick={courrier}><Icone n="bulle" /><span>Courrier à trier</span><Icone n="chevron" className="chev" /></button>}
      </div>
    </Feuille>
  );
}
