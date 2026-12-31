// Carte d'orientation (par exemple PA0) : elle explique où s'adresser. Aucune question, aucun papier, aucune demande ouverte.
import TexteSur from './TexteSur';
import type { FicheFamille } from '@/lib/moteur/types';
import { hrefSur } from '@/lib/moteur/texteSur';

export default function CarteOrientation({ fiche, retour }: { fiche: FicheFamille; retour: () => void }) {
  return (
    <div className="mt" data-orientation={fiche.cle}>
      <button type="button" className="mt-retour" onClick={retour}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Retour</button>
      {fiche.titre && <h2 className="mt-titre">{fiche.titre}</h2>}
      {(fiche.carte ?? []).map((b, i) => (
        <div key={i} className="mt-carte">
          {b.titre && <h3>{b.titre}</h3>}
          {b.texte && <TexteSur texte={b.texte} />}
          {!!b.lignes?.length && <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>{b.lignes.map((l, j) => <li key={j}><TexteSur texte={l} comme="span" /></li>)}</ul>}
        </div>))}
      <div className="mt-rangee">
        {(fiche.boutons ?? []).map((b, i) => {
          if (b.tel) return <a key={i} className="btn" href={`tel:${b.tel.replace(/[^\d+]/g, '')}`}>{b.texte}</a>;
          const h = b.lien ? hrefSur(b.lien) : null;
          return h ? <a key={i} className="btn o" href={h} target="_blank" rel="noopener noreferrer">{b.texte}</a> : null;
        })}
      </div>
      <p className="mt-note">Rien n’est envoyé et rien n’est enregistré : cette page vous dit seulement où vous adresser.</p>
    </div>
  );
}
