'use client';
/** Accueil de l'espace : un deuil qui me concerne (avis à relire, tâches de capitaine) ou un avis de décès récent (7 jours). */
import { Picto, type Aller } from '@/components/espace/base';
import { useLecture, type R } from './commun';
import './deuil.css';

export default function DeuilAccueil({ aller }: { aller: Aller }) {
  const { data } = useLecture<R[]>('deuils_espace', {});
  const l = ((data ?? []) as R[]).filter((x) => x.role !== 'membre' || (x.diffuse_le && Date.now() - +new Date(x.diffuse_le) < 7 * 864e5)).slice(0, 2);
  if (!l.length) return null;
  const ouvrir = (id: string) => { history.pushState(null, '', `#deuil/${id}`); dispatchEvent(new HashChangeEvent('hashchange')); };
  return (
    <section className="dl-accueil" aria-label="Deuil">
      {l.map((x) => (
        <button key={x.id} type="button" className="carte-blanche dl-avis-carte" onClick={() => ouvrir(x.id)}>
          <span className="dl-avis-lab">{x.a_relire ? 'L’avis est prêt : relisez-le' : x.role === 'capitaine' ? 'Vous êtes le capitaine : vos tâches' : x.role === 'famille' ? 'Le deuil de votre famille' : 'Avis de décès'}</span>
          <b>{x.defunt_nom || 'Le deuil de votre famille'}</b>
          <span>{x.role === 'membre' ? (x.resume || x.defunt_village || 'Dites à la famille si vous serez présent.') : 'La maison est avec vous.'}</span>
          <Picto n="chevron" className="dl-chev" />
        </button>
      ))}
      <button type="button" className="lien" onClick={() => aller('deuil')}>Tous les avis de deuil</button>
    </section>
  );
}
