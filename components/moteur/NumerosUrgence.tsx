// Les numéros utiles, visibles sans carte, avant les pôles (§ 4). Ils viennent du catalogue ; sans eux, le bloc d'urgence existant.
import { Urgence } from '@/components/espace/commun';
import type { NumeroUtile } from '@/lib/moteur/types';

export default function NumerosUrgence({ numeros }: { numeros?: NumeroUtile[] | null }) {
  if (!numeros?.length) return <Urgence compact />;
  return (
    <div className="mt-numeros" aria-label="Numéros utiles">
      {numeros.map((n) => (
        <a key={n.numero} href={`tel:${(n.tel ?? n.numero).replace(/[^\d+]/g, '')}`}><b>{n.numero}</b><span>{n.texte}</span></a>))}
    </div>
  );
}
