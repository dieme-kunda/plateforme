// Barre latérale (ordinateur) : les rubriques visibles, la rubrique ouverte marquée aria-current, les compteurs lus en entier.
import Icone from '@/components/bo/commun/Icone';
import type { CleRubrique, DefRubrique } from './rubriques';

export default function BarreRubriques({ rubriques, active, ouvrir, comptes = {} }: {
  rubriques: DefRubrique[]; active?: CleRubrique; ouvrir: (r: CleRubrique) => void; comptes?: Partial<Record<CleRubrique, number>>;
}) {
  return (
    <nav aria-label="Rubriques">
      <ul>
        {rubriques.map((r) => (
          <li key={r.cle}>
            <button type="button" className="nav-bo" aria-current={active === r.cle ? 'page' : undefined} onClick={() => ouvrir(r.cle)}>
              <Icone n={r.icone} />{r.mot}
              {!!comptes[r.cle] && <span className="ad-compte">{comptes[r.cle]}<span className="sr"> à faire</span></span>}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
