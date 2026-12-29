'use client';
// Ce que cherche le jeune (ou l'adulte) : type, métier, ville, dates, secteurs, CV et lettre de motivation.
// Tout est facultatif sauf le type ; les fichiers partent après l'envoi de la demande, dans son dossier privé.
import { useEffect, useState } from 'react';
import { ChampSuggestions, chercherMetiersEmploi, chercherVilles } from '@/components/saisie/Suggestions';
import { chargerRefs, type RefCompetence } from '@/components/famille/commun';
import { ACCEPTE_PIECES, TYPES_RECHERCHE, tailleFichier } from './commun';
import './emploi.css';

export type Recherche = {
  type: string; metier: string; romes: string; ville: string; insee: string; departement: string;
  debut: string; fin: string; secteurs: string[]; cv: File | null; lettre: File | null; aideCv: boolean;
};
export const rechercheVide = (type = 'emploi'): Recherche => ({ type, metier: '', romes: '', ville: '', insee: '', departement: '', debut: '', fin: '', secteurs: [], cv: null, lettre: null, aideCv: false });

/** Ce qui est enregistré dans la demande (sans les fichiers). */
export const rechercheEnBase = (r: Recherche) => ({
  type: r.type, metier: r.metier.trim() || null, romes: r.romes || null, ville: r.ville.trim() || null, insee: r.insee || null,
  departement: r.departement || null, debut: r.debut || null, fin: r.fin || null, aide_cv: r.aideCv || null,
});

export default function BlocRecherche({ r, changer, prenom }: { r: Recherche; changer: (r: Recherche) => void; prenom?: string }) {
  const [comp, setComp] = useState<RefCompetence[]>([]);
  useEffect(() => { let vif = true; chargerRefs().then((x) => vif && setComp(x.competences.filter((c) => c.code !== 'langue_joola'))).catch(() => {}); return () => { vif = false; }; }, []);
  const qui = prenom ? `${prenom} cherche` : 'Je cherche';
  const fichier = (cle: 'cv' | 'lettre', libelle: string) => (
    <div className="em-fichier">
      <span className="em-fichier-lib">{libelle}</span>
      {r[cle] ? (
        <span className="em-fichier-choisi"><b>{r[cle]!.name}</b><small>{tailleFichier(r[cle]!.size)}</small>
          <button type="button" className="lien" onClick={() => changer({ ...r, [cle]: null })}>Retirer</button></span>
      ) : (
        <label className="btn o sm em-fichier-btn">Choisir le fichier
          <input type="file" accept={ACCEPTE_PIECES} className="sr" onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f) changer({ ...r, [cle]: f }); e.target.value = ''; }} /></label>
      )}
    </div>
  );
  return (
    <section className="em-bloc" aria-labelledby="em-bloc-t">
      <h3 id="em-bloc-t">{qui}…</h3>
      <div className="tuiles petites em-types" role="radiogroup" aria-label="Type de recherche">
        {TYPES_RECHERCHE.map(([k, l, d]) => (
          <button key={k} type="button" role="radio" className="tuile" aria-checked={r.type === k} onClick={() => changer({ ...r, type: k })}><b>{l}</b><span>{d}</span></button>))}
      </div>
      <div className="em-deux">
        <div className="champ"><label htmlFor="em-metier">Métier ou domaine visé</label>
          <ChampSuggestions id="em-metier" valeur={r.metier} chercher={chercherMetiersEmploi} maxLength={140}
            placeholder={r.type === 'stage_observation' ? 'Ex. : vétérinaire, informatique, BTP… ou « peu importe »' : 'Ex. : électricien, aide-soignant, commerce…'}
            onChange={(v) => changer({ ...r, metier: v, romes: v === r.metier ? r.romes : '' })}
            onChoisir={(s) => changer({ ...r, metier: s.valeur, romes: s.donnees?.romes ?? '' })} />
          <small>Commencez à écrire, la liste des métiers s’affiche.</small></div>
        <div className="champ"><label htmlFor="em-ville">Autour de quelle ville ?</label>
          <ChampSuggestions id="em-ville" valeur={r.ville} chercher={chercherVilles} maxLength={80} placeholder="Ville ou code postal"
            onChange={(v) => changer({ ...r, ville: v, ...(v !== r.ville ? { insee: '', departement: '' } : {}) })}
            onChoisir={(s) => changer({ ...r, ville: s.valeur, insee: s.donnees?.insee ?? '', departement: s.donnees?.departement ?? '' })} /></div>
      </div>
      <div className="em-deux">
        <label className="champ"><span>À partir du (facultatif)</span><input className="input" type="date" value={r.debut} onChange={(e) => changer({ ...r, debut: e.target.value })} /></label>
        <label className="champ"><span>Jusqu’au (facultatif)</span><input className="input" type="date" value={r.fin} min={r.debut || undefined} onChange={(e) => changer({ ...r, fin: e.target.value })} /></label>
      </div>
      {comp.length > 0 && (
        <div className="champ"><span>Secteurs qui l’intéressent (facultatif)</span>
          <div className="puces">{comp.map((c) => (
            <button key={c.code} type="button" className="puce-choix" aria-pressed={r.secteurs.includes(c.code)}
              onClick={() => changer({ ...r, secteurs: r.secteurs.includes(c.code) ? r.secteurs.filter((x) => x !== c.code) : [...r.secteurs, c.code] })}>{c.libelle}</button>))}</div>
          <small>Les membres de la famille qui travaillent dans ces secteurs pourront être sollicités par le pôle.</small></div>
      )}
      <div className="champ"><span>CV et lettre de motivation (facultatif)</span>
        <div className="em-fichiers">{fichier('cv', 'CV')}{fichier('lettre', 'Lettre de motivation')}</div>
        <small>PDF, Word ou photo, 10 Mo au plus. Seuls vous et la personne du pôle qui suit la demande les voyez ; ils ne partent chez un employeur qu’avec votre accord.</small>
        <button type="button" className="tuile em-aide-cv" aria-pressed={r.aideCv} onClick={() => changer({ ...r, aideCv: !r.aideCv })}>
          <b>{r.cv ? 'Faire relire le CV par la maison' : 'Pas encore de CV ? La maison aide à le faire'}</b><span>Un membre du pôle vous aide pour le CV et la lettre.</span></button>
      </div>
    </section>
  );
}
