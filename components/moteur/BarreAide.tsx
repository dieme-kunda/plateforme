// La barre d'une aide : calculée par la base seule (C4), la même pour la famille et pour l'équipe. Découpée par étape de la fiche.
// Pas de barre pour une aide minimale (pct NULL).
import type { Aide } from '@/lib/moteur/types';

export default function BarreAide({ aide, mesure = true }: { aide: Pick<Aide, 'pct' | 'pct_phrase' | 'segments'>; mesure?: boolean }) {
  if (aide.pct == null || !aide.segments?.length) return null;
  let avant = 0;
  return (
    <div className="mt-barre" data-pct={aide.pct}>
      <div className="tete"><span className="pct">{aide.pct} %</span>{aide.pct_phrase && <span className="phrase">{aide.pct_phrase}</span>}</div>
      <div className="segs" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={aide.pct} aria-label={`Avancement : ${aide.pct} %`}>
        {aide.segments.map((s) => {
          const poids = Math.max(1, s.palier - avant); avant = s.palier;
          return <span key={s.id} className="seg" style={{ flex: poids }} title={s.nom}><i style={{ width: `${Math.round(Math.max(0, Math.min(1, s.fait)) * 100)}%` }} /></span>;
        })}
      </div>
      {mesure && <p className="mesure">La barre mesure ce que nous faisons. 100 % = notre part est faite et le suivi est en place.</p>}
    </div>
  );
}
