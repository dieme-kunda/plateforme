// « Bientôt » : ce qu'affiche un point d'accroche tant que son module n'est pas livré, s'il n'a pas d'écran actuel à montrer.
import type { ReactNode } from 'react';

export default function Bientot({ titre, texte, children }: { titre: string; texte?: string; children?: ReactNode }) {
  return (
    <section className="bo-bientot" aria-label={titre}>
      <h2>{titre}</h2>
      <p>{texte ?? 'Cet écran arrive bientôt. En attendant, l’écran actuel reste disponible.'}</p>
      {children}
    </section>
  );
}
