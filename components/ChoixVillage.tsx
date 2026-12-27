'use client';
// Champ « village » qui apprend : propose les villages déjà connus dès 2 lettres, tolère fautes et accents.
// Un village absent est accepté tel quel (hors Casamance, hors Sénégal aussi) : on demande alors « Où se trouve ce village ? »
// (Casamance · Ailleurs au Sénégal · Guinée-Bissau · Gambie · Autre pays). Il est vérifié par le bureau
// (« Listes à enrichir » → Villages), puis proposé à toutes les familles. Un village non validé n'est visible que de
// la personne qui l'a proposé (et du bureau) : la base filtre.
import { useEffect, useId, useRef, useState } from 'react';
import { chercherVillagesRpc, lieuDe, type Lieu, type Village } from '@/components/saisie/Recherche';
import ChoixPays from '@/components/saisie/ChoixPays';
import '@/components/saisie/saisie.css';

export type { Lieu };
const LIEUX: { k: string; t: string; l: Lieu | null }[] = [
  { k: 'casamance', t: 'En Casamance', l: { pays: 'Sénégal', region: 'Casamance' } },
  { k: 'senegal', t: 'Ailleurs au Sénégal', l: { pays: 'Sénégal', region: null } },
  { k: 'bissau', t: 'En Guinée-Bissau', l: { pays: 'Guinée-Bissau', region: null } },
  { k: 'gambie', t: 'En Gambie', l: { pays: 'Gambie', region: null } },
  { k: 'autre', t: 'Dans un autre pays', l: null },
];
const cle = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export default function ChoixVillage({ valeur, onChange, label = 'Village d’origine', aide }: {
  valeur: string; label?: string; aide?: string;
  /** id : village choisi dans la liste ; lieu : pays/région donnés pour un village nouveau (null tant qu'on ne sait pas) */
  onChange: (nom: string, id: number | null, lieu?: Lieu | null) => void;
}) {
  const [liste, setListe] = useState<Village[]>([]);
  const [pour, setPour] = useState('');          // saisie pour laquelle `liste` a été obtenue
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [lieuK, setLieuK] = useState('');
  const [paysAutre, setPaysAutre] = useState('');
  const idListe = useId();
  const tour = useRef(0);
  const q = (valeur || '').trim();

  useEffect(() => {
    if (q.length < 2) { setListe([]); setPour(q); return; }
    const n = ++tour.current;
    const t = setTimeout(async () => {
      try {
        const l = await chercherVillagesRpc(q, 6);
        if (n === tour.current) { setListe(l); setPour(q); setActif(-1); }
      } catch { if (n === tour.current) { setListe([]); setPour(q); } }
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const exact = liste.find((v) => cle(v.nom) === cle(valeur || ''));
  const debut = liste.filter((v) => !v.proche);
  const proches = exact ? [] : liste.filter((v) => v.proche);
  const visibles = [...debut, ...proches];
  const nouveau = q.length >= 2 && pour === q && !exact && choisi === null;

  function prendre(v: Village) { onChange(v.nom, v.id, null); setChoisi(v.id); setOuvert(false); setLieuK(''); }
  function lieu(k: string, pays = paysAutre) {
    setLieuK(k);
    const d = LIEUX.find((x) => x.k === k);
    onChange(valeur, null, k === 'autre' ? (pays.trim() ? { pays: pays.trim(), region: null } : null) : d?.l ?? null);
  }
  const option = (v: Village, i: number) => (
    <button type="button" role="option" id={`${idListe}-${i}`} aria-selected={actif === i} key={v.id} className={actif === i ? 'actif' : ''}
      onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(v)}>
      <b>{v.nom}</b>
      <span>{[v.commune, lieuDe(v), v.familles ? `${v.familles} famille${v.familles > 1 ? 's' : ''}` : null, v.valide ? null : 'en attente de vérification'].filter(Boolean).join(' · ') || 'Nom proche'}</span>
    </button>);

  return (
    <div className="champ village">
      <label htmlFor={idListe + 'i'}><span>{label}</span></label>
      <input id={idListe + 'i'} className="input" autoComplete="off" autoCorrect="off" spellCheck={false} role="combobox" aria-expanded={ouvert && visibles.length > 0}
        aria-controls={idListe} aria-autocomplete="list" placeholder="Tapez les premières lettres"
        aria-activedescendant={ouvert && actif >= 0 ? `${idListe}-${actif}` : undefined} aria-describedby={aide ? idListe + 'a' : undefined}
        value={valeur || ''}
        onChange={(e) => { onChange(e.target.value, null, null); setChoisi(null); setOuvert(true); setLieuK(''); }}
        onFocus={() => setOuvert(true)}
        onBlur={() => setTimeout(() => setOuvert(false), 150)}
        onKeyDown={(e) => {
          if (!visibles.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); setActif((a) => Math.min(a + 1, visibles.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); prendre(visibles[actif]); }
          if (e.key === 'Escape') setOuvert(false);
        }} />
      <span className="sr" aria-live="polite">{ouvert && visibles.length && choisi === null ? `${visibles.length} village${visibles.length > 1 ? 's' : ''} proposé${visibles.length > 1 ? 's' : ''}` : ''}</span>
      {ouvert && q.length >= 2 && choisi === null && visibles.length > 0 && (
        <div className="village-liste" id={idListe} role="listbox" aria-label="Villages connus">
          {debut.map((v, i) => option(v, i))}
          {proches.length > 0 && <p className="village-titre" aria-hidden="true">Vouliez-vous dire ?</p>}
          {proches.map((v, j) => option(v, debut.length + j))}
        </div>
      )}
      {nouveau && (
        <div className="sa-lieu" role="group" aria-labelledby={idListe + 'l'}>
          <p id={idListe + 'l'}><b>« {q} » n’est pas encore dans la liste.</b> Gardez-le : le bureau le vérifiera, puis il sera proposé aux autres familles. Où se trouve ce village ?</p>
          <div className="puces">
            {LIEUX.map((x) => <button key={x.k} type="button" className="puce-choix" aria-pressed={lieuK === x.k} onClick={() => lieu(lieuK === x.k ? '' : x.k)}>{x.t}</button>)}
          </div>
          {lieuK === 'autre' && (
            <ChoixPays label="Le pays du village" valeur={paysAutre} enTete={['Mali', 'Guinée', 'Mauritanie', 'Cap-Vert']}
              onChange={(p) => { setPaysAutre(p); lieu('autre', p); }} />)}
          <p className="sa-note">Facultatif : sans réponse, le bureau complétera.</p>
        </div>)}
      {aide && <small id={idListe + 'a'}>{aide}</small>}
    </div>
  );
}
