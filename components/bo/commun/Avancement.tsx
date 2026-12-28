// Barre d'avancement des démarches de la famille (maquette 05 : « 2 faites sur 16 »). Un carré par démarche, dans l'ordre :
// fait (rizière), en cours (mil), bloqué (latérite, plus haut), plus tard (contour), à faire (banco). La phrase dit tout :
// la couleur n'est jamais seule. Pour les lecteurs d'écran, la barre est un seul libellé.
import type { EtatDemarche } from '@/lib/bo/types';

export type Compte = { fait: number; en_cours?: number; bloque?: number; plus_tard?: number; total: number };

const ORDRE: EtatDemarche[] = ['fait', 'en_cours', 'bloque', 'plus_tard', 'a_faire'];

export function compter(etats: EtatDemarche[]): Compte {
  const c = { fait: 0, en_cours: 0, bloque: 0, plus_tard: 0, total: etats.length };
  for (const e of etats) if (e !== 'a_faire') c[e]++;
  return c;
}

export function phraseAvancement(c: Compte) {
  const f = `${c.fait} ${c.fait > 1 ? 'faites' : 'faite'} sur ${c.total}`;
  const reste = [c.en_cours ? `${c.en_cours} en cours` : '', c.bloque ? `${c.bloque} ${c.bloque > 1 ? 'bloquées' : 'bloquée'}` : ''].filter(Boolean);
  return reste.length ? `${f}, ${reste.join(', ')}` : f;
}

/** `etats` (liste des états, dans l'ordre) ou `compte` ({fait, en_cours, bloque, total}). `texte` remplace la phrase (« 2 faites sur 16 » de la base). */
export default function Avancement({ etats, compte, texte, max = 20 }: { etats?: EtatDemarche[]; compte?: Compte; texte?: string; max?: number }) {
  const c = compte ?? compter(etats ?? []);
  const carres: EtatDemarche[] = etats
    ? [...etats].sort((a, b) => ORDRE.indexOf(a) - ORDRE.indexOf(b))
    : ORDRE.flatMap((e) => Array(Math.max(0, e === 'a_faire' ? c.total - c.fait - (c.en_cours ?? 0) - (c.bloque ?? 0) - (c.plus_tard ?? 0) : (c[e as keyof Compte] as number) ?? 0)).fill(e));
  const phrase = texte ?? phraseAvancement(c);
  if (!c.total) return null;
  return (
    <span className="bo-prog">
      {c.total <= max && <span className={`bo-prog-barre${c.total > 10 ? ' serre' : ''}`} aria-hidden="true">{carres.map((e, i) => <i key={i} className={e} />)}</span>}
      <span>{phrase.split(/(\d+ bloquées?)/).map((m, i) => (/bloqu/.test(m) ? <b key={i} className="bloq">{m}</b> : m))}</span>
    </span>
  );
}
