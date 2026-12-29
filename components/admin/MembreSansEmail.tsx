'use client';
// L4 (D19) : inscrire un membre qui n'a pas d'adresse e-mail (route /api/admin/membre-aide, fermée tant que Vercel n'a pas
// INSCRIPTION_SANS_EMAIL=1 et la clé de service). Décision : après le forum ; au forum, l'accueil inscrit sur papier.
import { useEffect, useState } from 'react';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur } from '@/lib/telephone';
import { toast } from '@/components/Toast';
import { Feuille, Ico, useAdmin } from './outils';

const VIDE = { prenom: '', nom: '', telephone: '', date_naissance: '', ville: '', charte_papier: false };

export default function MembreSansEmail({ ouverte, fermer }: { ouverte: boolean; fermer: () => void }) {
  const { rechargerMembres, aller } = useAdmin();
  const [etat, setEtat] = useState<{ actif: boolean; message?: string | null } | null>(null);
  const [f, setF] = useState(VIDE);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!ouverte) return;
    setF(VIDE); setErr('');
    fetch('/api/admin/membre-aide', { cache: 'no-store' }).then((r) => r.json()).then(setEtat, () => setEtat({ actif: false, message: 'Service indisponible pour le moment.' }));
  }, [ouverte]);
  const pret = !envoi && etat?.actif && f.prenom.trim().length >= 2 && f.nom.trim().length >= 2 && !!f.date_naissance && f.charte_papier;
  const valider = async () => {
    { const et = telErreur(f.telephone); if (et) { setErr(et); return; } }
    setEnvoi(true); setErr('');
    const r = await fetch('/api/admin/membre-aide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) })
      .then(async (x) => ({ ok: x.ok, j: await x.json().catch(() => ({})) }), () => ({ ok: false, j: { erreur: 'Pas de réseau pour le moment.' } }));
    setEnvoi(false);
    if (!r.ok) { setErr(r.j.erreur ?? 'L’inscription n’a pas pu se faire.'); return; }
    toast(`${f.prenom} est inscrit(e)${r.j.numero ? ` (${r.j.numero})` : ''}. Encaissez sa carte depuis sa fiche.`, { type: 'ok', duree: 8000 });
    await rechargerMembres(); fermer();
    if (r.j.id) aller('membres', r.j.id);
  };
  const champ = (k: keyof typeof VIDE, l: string, type = 'text', aide?: string) => (
    <label className="champ"><span>{l}</span>
      <input className="input" type={type} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} disabled={!etat?.actif} />
      {aide && <small>{aide}</small>}</label>
  );
  return (
    <Feuille titre="Inscrire un membre sans e-mail" ouverte={ouverte} fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p>
        <button className="btn xl plein" disabled={!pret} onClick={valider}><Ico n="plus" /> {envoi ? 'Inscription…' : 'Inscrire'}</button></>}>
      <div className="ad-pile">
        {etat === null ? <p className="muted" role="status">Vérification…</p> : !etat.actif && <p className="ad-horsligne" role="status">{etat.message}</p>}
        <p className="small">Pour une personne sans adresse e-mail ni smartphone. Elle n’a pas à se connecter : sa carte s’imprime avec le QR. Un mineur s’inscrit par son parent.</p>
        <div className="grille2">{champ('prenom', 'Prénom')}{champ('nom', 'Nom')}</div>
        <div className="grille2">{champ('date_naissance', 'Date de naissance', 'date')}<ChampTelephone label="Téléphone" facultatif valeur={f.telephone} disabled={!etat?.actif} autoComplete="off" onChange={(v) => setF((x) => ({ ...x, telephone: v }))} /></div>
        {champ('ville', 'Ville (facultative)')}
        <label className="case"><input type="checkbox" checked={f.charte_papier} disabled={!etat?.actif} onChange={(e) => setF({ ...f, charte_papier: e.target.checked })} />
          <span>La personne a lu et signé la charte sur papier (le papier est gardé par le secrétariat).</span></label>
      </div>
    </Feuille>
  );
}
