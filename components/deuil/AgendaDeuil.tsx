'use client';
/** Dans l'Agenda de l'espace : les dates du deuil qui me concernent (je serai présent, ma famille, mon accompagnement). */
import { useLecture, type R } from './commun';
import { jourFr } from '@/lib/deuil';
import './deuil.css';

export default function AgendaDeuil() {
  const { data } = useLecture<R[]>('agenda_deuil', {});
  const l = (data ?? []) as R[];
  if (!l.length) return null;
  return (
    <section className="carte-blanche dl-bloc dl-agenda" aria-labelledby="dl-ag-t">
      <h2 id="dl-ag-t" className="section-tete">Deuils : vos dates</h2>
      <ul className="dl-e-dates">
        {l.map((x) => (
          <li key={x.date_id}>
            <a className="dl-ag-lien" href={`#deuil/${x.dossier_id}`}>
              <span className="dl-ag-jour"><b>{jourFr(x.jour).split(' ').slice(1, 2)}</b><small>{jourFr(x.jour).split(' ').slice(2).join(' ')}</small></span>
              <span><b>{x.libelle}{x.defunt_nom ? ` · ${x.defunt_nom}` : ''}</b>
                <span>{[x.jour_fin && x.jour_fin > x.jour ? `jusqu’au ${jourFr(x.jour_fin)}` : '', x.heures ? `à ${x.heures}` : x.heure ? `à ${String(x.heure).replace(':00', ' h').replace(':', ' h ')}` : '', x.horaires].filter(Boolean).join(', ')}</span>
                <span>{[x.lieu, x.adresse || x.ville].filter(Boolean).join(', ')}</span>
                <small>{x.pourquoi === 'present' ? 'Vous avez dit que vous serez présent' : x.pourquoi === 'famille' ? 'Votre famille' : 'Vous accompagnez ce deuil'}</small></span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
