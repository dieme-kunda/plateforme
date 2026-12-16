'use client';
// Réglages des activités (bureau seulement) : remise des cotisants et seniors (0–90 %) et âge senior (50–80 ans).
// Écriture par la RPC regler_tarifs() (migration 20261217_reglages_remise_senior.sql) ;
// à défaut (base pas encore à jour), écriture directe dans reglages, permise aux seuls administrateurs (policy w_reglages).
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AGE_SENIOR_DEFAUT, CLE_AGE_SENIOR, CLE_REMISE, REMISE_DEFAUT, annoncerReglages, prixCotisantDe, useReglagesTarifs } from '@/lib/remise';
import { euros } from '@/components/activites/commun';
import { messageErreur, useAdmin } from './outils';

export default function ReglagesTarifs() {
  const sb = createClient();
  const { gouv } = useAdmin();
  const { pct, ageSenior } = useReglagesTarifs();
  const [remise, setRemise] = useState(String(pct));
  const [age, setAge] = useState(String(ageSenior));
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setRemise(String(pct)); }, [pct]);
  useEffect(() => { setAge(String(ageSenior)); }, [ageSenior]);

  if (!gouv) return <p className="panneau">Ces réglages sont réservés au bureau.</p>;

  const r = Number(remise.replace(',', '.')), a = Number(age);
  const erreur = !/^\d{1,2}$/.test(remise.trim()) || r < 0 || r > 90 ? 'La remise est un nombre entier entre 0 et 90.'
    : !/^\d{2}$/.test(age.trim()) || a < 50 || a > 80 ? 'L’âge senior est un nombre entre 50 et 80.' : '';
  const change = r !== pct || a !== ageSenior;

  const enregistrer = async () => {
    if (erreur || !change) return;
    setEnvoi(true); setErr(''); setMsg('');
    let { error } = await sb.rpc('regler_tarifs', { p_remise: r, p_age_senior: a });
    if (error && (error.code === 'PGRST202' || /regler_tarifs/.test(error.message ?? ''))) {
      // Base pas encore à jour : écriture directe (administrateurs seulement)
      const res = await sb.from('reglages').upsert([
        { cle: CLE_REMISE, valeur: String(r), libelle: 'Remise des cotisants et seniors à jour sur les activités (%)' },
        { cle: CLE_AGE_SENIOR, valeur: String(a), libelle: 'Âge à partir duquel la cotisation senior est proposée' },
      ]).select('cle');
      error = res.error ?? (res.data?.length ? null : { message: 'Enregistrement refusé : seul un administrateur peut modifier ce réglage tant que la base n’est pas à jour.' } as any);
    }
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    annoncerReglages({ pct: r, ageSenior: a });
    setMsg('Réglages enregistrés. Le site et les espaces affichent les nouvelles valeurs.');
  };

  return (
    <section className="ad-reglages" aria-labelledby="t-reglages">
      <h2 id="t-reglages" className="ad-h2">Remise et âge senior</h2>
      <p>Les prix des activités varient. On annonce « jusqu’à −{pct} % pour les cotisants ». Les seniors ont la même remise. Le pôle tape le prix normal : le prix cotisant/senior se calcule avec cette remise.</p>
      <div className="panneau ad-reglage-ligne">
        <label className="champ"><span>Remise des cotisants et seniors (%)</span>
          <input className="input" inputMode="numeric" value={remise} onChange={(e) => setRemise(e.target.value.replace(/[^\d]/g, '').slice(0, 2))} aria-invalid={!!erreur && erreur.startsWith('La remise')} />
          <small>Entre 0 et 90. Par défaut {REMISE_DEFAUT}. Exemple : une sortie à 20 € → {euros(prixCotisantDe(20, Number.isFinite(r) ? Math.min(90, r) : pct))} pour un cotisant.</small></label>
      </div>
      <div className="panneau ad-reglage-ligne">
        <label className="champ"><span>Âge senior (ans)</span>
          <input className="input" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value.replace(/[^\d]/g, '').slice(0, 2))} aria-invalid={!!erreur && erreur.startsWith('L’âge')} />
          <small>La cotisation senior (10 €/mois) est proposée à partir de cet âge. Par défaut {AGE_SENIOR_DEFAUT}.</small></label>
      </div>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      {msg && <p role="status" style={{ color: 'var(--ok)', fontWeight: 600 }}>{msg}</p>}
      <div><button className="btn" disabled={!!erreur || !change || envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button></div>
      <p className="small">Les prix déjà fixés pour les activités existantes ne changent pas. Chaque modification est inscrite au journal.</p>
    </section>
  );
}
