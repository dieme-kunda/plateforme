'use client';
// Les personnes qui viennent avec l'inscrit : prénom, nom, téléphone, lien avec la maison (base de contacts).
import { LIENS_MAISON } from '@/lib/rubriques';

export type Personne = { prenom: string; nom: string; telephone: string; lien: string; age?: string; personne_id?: string };
export const personneVide = (): Personne => ({ prenom: '', nom: '', telephone: '', lien: '', age: '' });
export type Enfant = { id: string; prenom: string; nom: string | null; age: number | null; classe: string | null };

export function ChoixLien({ valeur, changer, id }: { valeur: string; changer: (v: string) => void; id: string }) {
  return (
    <label className="champ" htmlFor={id}><span>Lien avec la maison</span>
      <select id={id} className="input" value={valeur} onChange={(e) => changer(e.target.value)}>
        <option value="">Choisir…</option>
        {LIENS_MAISON.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
    </label>
  );
}

export default function Accompagnants({ liste, changer, max = 19, enfants = [], avecAge = false, libelle = 'Personne' }: {
  liste: Personne[]; changer: (l: Personne[]) => void; max?: number; enfants?: Enfant[]; avecAge?: boolean; libelle?: string;
}) {
  const maj = (k: number, champ: keyof Personne, v: string) => changer(liste.map((p, i) => (i === k ? { ...p, [champ]: v } : p)));
  return (
    <div className="acc-liste">
      {liste.map((p, k) => (
        <fieldset key={k} className="acc-personne">
          <legend>{libelle} {k + 1}</legend>
          <label className="champ"><span>Prénom</span><input className="input" value={p.prenom} onChange={(e) => maj(k, 'prenom', e.target.value)} autoComplete="off" /></label>
          <label className="champ"><span>Nom</span><input className="input" value={p.nom} onChange={(e) => maj(k, 'nom', e.target.value)} autoComplete="off" /></label>
          {avecAge && <label className="champ"><span>Âge</span><input className="input" inputMode="numeric" value={p.age ?? ''} onChange={(e) => maj(k, 'age', e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>}
          <label className="champ"><span>Téléphone (facultatif)</span><input className="input" type="tel" value={p.telephone} onChange={(e) => maj(k, 'telephone', e.target.value)} autoComplete="off" /></label>
          <ChoixLien id={`lien-${k}`} valeur={p.lien} changer={(v) => maj(k, 'lien', v)} />
          <button type="button" className="lien" onClick={() => changer(liste.filter((_, i) => i !== k))}>Retirer cette personne</button>
        </fieldset>
      ))}
      {enfants.filter((x) => !liste.some((p) => p.personne_id === x.id)).length > 0 && liste.length < max && (
        <div className="acc-enfants"><span className="small">Mes enfants :</span>
          {enfants.filter((x) => !liste.some((p) => p.personne_id === x.id)).map((x) => (
            <button key={x.id} type="button" className="btn o sm" onClick={() => changer([...liste, { prenom: x.prenom, nom: x.nom ?? '', telephone: '', lien: 'dieme', age: x.age != null ? String(x.age) : '', personne_id: x.id }])}>
              + {x.prenom}{x.age != null ? ` (${x.age} ans)` : ''}</button>))}
        </div>
      )}
      {liste.length < max && <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => changer([...liste, personneVide()])}>+ Ajouter une personne</button>}
    </div>
  );
}

/** Format envoyé à la base (personnes avec au moins un prénom). */
export const pourLaBase = (l: Personne[]) => l.filter((p) => p.prenom.trim()).map((p) => ({ prenom: p.prenom.trim(), nom: p.nom.trim(), telephone: p.telephone.trim(), lien: p.lien, age: p.age ?? '', personne_id: p.personne_id ?? null }));
