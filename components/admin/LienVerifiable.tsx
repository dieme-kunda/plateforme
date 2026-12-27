'use client';
// Un lien tel qu'il est ENREGISTRÉ (V9 correctifs, 27/12) : adresse exacte visible (domaine en gras), « Ouvrir le lien »
// dans un nouvel onglet, « Vérifier le lien » (route /api/verifier-lien : fonctionne, redirige, ne répond pas).
// Un lien « général » (accueil d'un site, ex. https://www.caf.fr) est signalé : c'était la cause du « ça m'envoie sur la CAF ».
import { useState } from 'react';
import { domaineDe, lienGeneral, lienValide, type ResultatLien } from '@/lib/liens';
import { Ico } from './outils';
import './tri.css';

export default function LienVerifiable({ lien, libelle = 'Lien enregistré', compact }: { lien?: string | null; libelle?: string; compact?: boolean }) {
  const [res, setRes] = useState<ResultatLien | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const u = lienValide(lien);
  if (!lien?.trim()) return <p className="lv-vide"><Ico n="alerte" taille={18} />Aucun lien enregistré.</p>;
  const dom = domaineDe(lien);
  const verifier = async () => {
    setEnvoi(true); setRes(null);
    try {
      const r = await fetch('/api/verifier-lien', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lien }) });
      setRes((await r.json()) as ResultatLien);
    } catch { setRes({ etat: 'injoignable', message: 'La vérification n’a pas pu se faire. Vérifiez la connexion.' }); }
    setEnvoi(false);
  };
  const debut = u ? lien.trim().slice(0, lien.trim().indexOf(u.hostname)) : '';
  const fin = u ? lien.trim().slice(debut.length + u.hostname.length) : lien;
  return (
    <div className={`lv${compact ? ' compact' : ''}`}>
      {!compact && <span className="lv-lab">{libelle}</span>}
      <p className="lv-adresse" title={lien}>{u ? <>{debut}<b>{u.hostname}</b>{fin}</> : lien}</p>
      {u && lienGeneral(lien) && <p className="lv-alerte"><Ico n="alerte" taille={18} />Accueil du site {dom}, pas la page précise : à vérifier.</p>}
      {!compact && u && (
        <span className="lv-actions">
          <a className="btn o sm" href={u.toString()} target="_blank" rel="noopener noreferrer"><Ico n="export" taille={20} />Ouvrir le lien<span className="sr"> ({dom}, nouvel onglet)</span></a>
          <button type="button" className="btn o sm" disabled={envoi} onClick={verifier}><Ico n="ok" taille={20} />{envoi ? 'Vérification…' : 'Vérifier le lien'}</button>
        </span>)}
      {res && <p className={`lv-res ${res.etat}`} role="status">{res.message}</p>}
    </div>
  );
}
