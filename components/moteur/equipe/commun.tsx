'use client';
// Petits morceaux communs aux écrans de l'équipe pour le moteur : champs de la prochaine étape, mention de relecture.
import { jourOuvre, dateMots, aujourdhuiParis } from '@/lib/moteur/composer';
import type { Prochaine, Qui } from '@/lib/moteur/types';

export const RELECTURE = 'En attente de relecture de l’avocate';
export function MentionRelecture() { return <span className="relecture" data-relecture>{RELECTURE}</span>; }

/** La prochaine étape, obligatoire : ce qu'il faut faire, qui le fait (vous / nous), et pour quand. Un samedi ou un dimanche passe au lundi. */
export function ChampsProchaine({ valeur, changer, prenom }: { valeur: Partial<Prochaine>; changer: (p: Partial<Prochaine>) => void; prenom: string }) {
  const ajuste = valeur.le && jourOuvre(valeur.le) !== valeur.le ? jourOuvre(valeur.le) : null;
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }} data-prochaine>
      <legend className="mt-lab" style={{ marginBottom: 6 }}>Prochaine étape (obligatoire)</legend>
      <input className="mt-champ" placeholder="Ce qu’il faut faire" aria-label="Ce qu’il faut faire" maxLength={200} value={valeur.action ?? ''} onChange={(e) => changer({ ...valeur, action: e.target.value })} />
      <div className="mt-pilules" role="group" aria-label="Qui le fait ?">
        {([['vous', `${prenom}`], ['nous', 'Nous']] as [Qui, string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={valeur.qui === k} onClick={() => changer({ ...valeur, qui: k })}>{l}</button>)}
      </div>
      <input className="mt-champ" type="date" aria-label="Pour quand" min={aujourdhuiParis()} value={valeur.le ?? ''} onChange={(e) => changer({ ...valeur, le: e.target.value })} />
      {ajuste && <p className="mt-note">Ce jour n’est pas un jour ouvré : la date devient le {dateMots(ajuste)}.</p>}
    </fieldset>
  );
}
export const prochainePrete = (p: Partial<Prochaine>): p is Prochaine => !!(p.action?.trim() && p.qui && p.le);
export const prochaineFinale = (p: Prochaine): Prochaine => ({ action: p.action.trim(), qui: p.qui, le: jourOuvre(p.le) });
