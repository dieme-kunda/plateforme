'use client';
// Langues parlées : 8 tuiles fréquentes + recherche dans la liste large (alias : diola, peul, mandingue…) + saisie libre
// d'une langue absente (proposer_langue : vérifiée par le bureau dans « Listes à enrichir »). Sous Joola : « Quel parler ? ».
// Repli si la base n'a pas encore la liste large : recherche locale dans ref_langues ; une langue absente part en « Autre langue ».
import { useEffect, useId, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ChampSuggestions, type Suggestion } from './Suggestions';
import { chargerLangues, chercherLangues, fonctionAbsente, oublierLangues, sansAccent, type Langue } from './Recherche';
import './saisie.css';

export const LANGUES_FREQUENTES = ['joola', 'francais', 'wolof', 'mandinka', 'pulaar', 'creole', 'anglais', 'portugais'];

export default function ChoixLangues({ valeur, onChange, titreAutre = 'Une autre langue ?' }: {
  valeur: string[]; onChange: (codes: string[]) => void; titreAutre?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const [langues, setLangues] = useState<Langue[]>([]);
  const [noms, setNoms] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [trouves, setTrouves] = useState<Suggestion[] | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState('');
  const vif = useRef(true);
  useEffect(() => { vif.current = true; chargerLangues().then((l) => vif.current && setLangues(l)); return () => { vif.current = false; }; }, []);

  const nom = (c: string) => noms[c] ?? langues.find((l) => l.code === c)?.libelle ?? (c === 'autre' ? 'Autre langue' : c.replace(/^x_/, ''));
  const enAttente = (c: string) => langues.find((l) => l.code === c)?.valide === false || (c.startsWith('x_') && !langues.some((l) => l.code === c && l.valide !== false));
  const frequentes = LANGUES_FREQUENTES.filter((c) => !langues.length || langues.some((l) => l.code === c));
  const parlers = langues.filter((l) => l.parent === 'joola' && l.valide !== false);
  const autres = valeur.filter((c) => !frequentes.includes(c) && !parlers.some((p) => p.code === c));
  const basculer = (c: string) => onChange(valeur.includes(c) ? valeur.filter((x) => x !== c) : [...valeur, c]);
  const ajouter = (c: string, libelle?: string) => {
    if (libelle) setNoms((n) => ({ ...n, [c]: libelle }));
    if (!valeur.includes(c)) onChange([...valeur, c]);
    setQ(''); setTrouves(null);
    setMsg(`${libelle ?? nom(c)} ajoutée.`);
  };
  const saisie = q.trim();
  const exact = trouves?.find((s) => sansAccent(s.titre) === sansAccent(saisie) || sansAccent(s.titre).startsWith(`${sansAccent(saisie)} (`));

  const chercher = async (x: string) => { const r = await chercherLangues(x); if (vif.current) setTrouves(r); return r; };
  const proposer = async () => {
    if (saisie.length < 2) return;
    setEnvoi(true); setMsg('');
    const { data, error } = await createClient().rpc('proposer_langue', { p_libelle: saisie });
    setEnvoi(false);
    if (!error && data) {
      const d = data as { code: string; libelle: string; valide: boolean; nouvelle: boolean };
      oublierLangues();
      ajouter(d.code, d.libelle);
      setMsg(d.nouvelle ? `« ${d.libelle} » est ajoutée à votre fiche. Le bureau la vérifie, puis elle sera proposée à tous.` : `« ${d.libelle} » est ajoutée.`);
      return;
    }
    if (fonctionAbsente(error)) { ajouter('autre', 'Autre langue'); setMsg(`Nous avons coché « Autre langue ». Précisez « ${saisie} » dans vos précisions si vous le souhaitez.`); return; }
    setMsg(String(error?.message ?? 'La langue n’a pas pu être ajoutée.'));
  };

  return (
    <div className="sa-bloc">
      <div className="tuiles fa-tuiles petites" role="group" aria-label="Langues les plus parlées dans la maison">
        {frequentes.map((c) => (
          <button key={c} type="button" className="tuile" aria-pressed={valeur.includes(c)} onClick={() => basculer(c)}><b>{nom(c)}</b></button>))}
      </div>
      {valeur.includes('joola') && parlers.length > 0 && (
        <div className="sa-bloc">
          <p className="sa-sous" id={`${uid}-p`}>Quel parler joola ? (facultatif)</p>
          <div className="puces" role="group" aria-labelledby={`${uid}-p`}>
            {parlers.map((p) => <button key={p.code} type="button" className="puce-choix" aria-pressed={valeur.includes(p.code)} onClick={() => basculer(p.code)}>{p.libelle.replace(/^Joola\s+/i, '')}</button>)}
          </div>
        </div>)}
      {autres.length > 0 && (
        <ul className="sa-choisis" aria-label="Autres langues choisies">
          {autres.map((c) => (
            <li key={c} className={enAttente(c) ? 'att' : ''}>
              {nom(c)}{enAttente(c) && <span className="sr"> (en attente de vérification)</span>}
              <button type="button" aria-label={`Retirer ${nom(c)}`} onClick={() => basculer(c)}>×</button>
            </li>))}
        </ul>)}
      <div className="champ">
        <label htmlFor={`${uid}-q`}><span>{titreAutre}</span></label>
        <ChampSuggestions id={`${uid}-q`} valeur={q} onChange={(v) => { setQ(v); setMsg(''); if (v.trim().length < 2) setTrouves(null); }}
          chercher={chercher} min={2} placeholder="Tapez-la : lingala, soninké, arabe…" decrit={`${uid}-a`}
          onChoisir={(s) => { if (s.donnees?.code) ajouter(s.donnees.code, s.titre); }} />
        <small id={`${uid}-a`}>Choisissez-la dans la liste. Absente ? Touchez « Ajouter » : le bureau la vérifiera.</small>
      </div>
      {saisie.length >= 2 && trouves !== null && !exact && (
        <button type="button" className="btn o sm sa-ajouter" disabled={envoi} onClick={proposer}>{envoi ? 'Ajout…' : `Ajouter « ${saisie} »`}</button>)}
      <p className="sa-note" role="status" aria-live="polite">{msg}</p>
    </div>
  );
}
