'use client';
/** (bureau_releve, P25) Heures de bénévolat à valider, sans montant : secrétariat, présidence, trésorerie, direction des pôles.
 *  La base (heures_a_valider, valider_heures) décide et dit qui valide quand elle refuse. Et les tuiles du secrétariat
 *  dans Ma journée (tuiles_secretariat) : heures à valider, doublons à trancher. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Chargement, messageErreur, useAdmin, type R } from './outils';

const NATURE: Record<string, string> = { bureau: 'Bureau', forum: 'Forum et événements', permanence: 'Permanence', autre: 'Autre', accompagnement: 'Accompagnement', cours: 'Cours ou atelier animé', sortie: 'Accompagnement de sortie', permanence_deces: 'Permanence (deuil)', reponse_ecrite: 'Réponse écrite' };
const duree = (m: number) => `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`;

export default function Heures() {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const [envoi, setEnvoi] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('heures_a_valider');
    if (error) { setErr(messageErreur(error)); setL([]); return; }
    setL((data as R[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const decider = async (h: R, ok: boolean) => {
    setEnvoi(h.id); setErr(''); setMsg('');
    const { error } = await sb.rpc('valider_heures', { p_ids: [h.id], p_ok: ok });
    setEnvoi('');
    if (error) return setErr(messageErreur(error));
    setMsg(`${duree(h.minutes)} de ${h.nom} : ${ok ? 'validées' : 'refusées'}.`);
    await charger();
  };
  return (
    <div className="ad-page">
      <header className="ad-titre"><div>
        <p className="lab">Bénévolat</p>
        <h1>Heures à valider</h1>
        <p className="ad-sous">Le secrétariat, la présidence, la trésorerie et la direction du pôle de la personne valident les heures déclarées. Personne ne valide ses propres heures. Les montants (valorisation, frais) restent à la trésorerie.</p>
      </div></header>
      <div aria-live="polite">{err && <p className="erreur" role="alert">{err}</p>}{msg && <p className="succes" role="status">{msg}</p>}</div>
      {!l ? <Chargement texte="Chargement des heures…" /> : !l.length ? <p className="muted">Aucune heure en attente. Merci !</p> : (
        <ul className="eq-liste" style={{ display: 'grid', gap: 8 }}>
          {l.map((h) => (
            <li key={h.id} className="panneau" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <span><b>{h.nom}</b> · {duree(h.minutes)} · {NATURE[h.nature] ?? h.nature}<br />
                <span className="small muted">{h.libelle ? `${h.libelle} · ` : ''}le {new Date(h.le).toLocaleDateString('fr-FR')} · déclaré le {new Date(h.depuis).toLocaleDateString('fr-FR')}</span></span>
              <span style={{ display: 'flex', gap: 8 }}>
                <button className="btn sm" disabled={!!envoi} onClick={() => decider(h, true)}>{envoi === h.id ? '…' : 'Valider'}</button>
                <button className="btn o sm" disabled={!!envoi} onClick={() => decider(h, false)}>Refuser</button>
              </span>
            </li>))}
        </ul>)}
    </div>
  );
}

/** Tuiles du secrétariat en tête de Ma journée : rien quand il n'y a rien à faire. */
export function TuilesSecretariat() {
  const sb = useMemo(() => createClient(), []);
  const { aller } = useAdmin();
  const [t, setT] = useState<R | null>(null);
  // Le compte des doublons est un calcul long (doublons_a_trancher) : gardé 5 minutes dans l'onglet
  useEffect(() => {
    try { const c = JSON.parse(sessionStorage.getItem('dk-tuiles-secr') ?? 'null'); if (c && Date.now() - c.t < 5 * 60e3) { setT(c.v); return; } } catch { /* rien */ }
    sb.rpc('tuiles_secretariat').then(({ data, error }) => {
      if (error) return;
      setT(data as R);
      try { sessionStorage.setItem('dk-tuiles-secr', JSON.stringify({ t: Date.now(), v: data })); } catch { /* rien */ }
    });
  }, [sb]);
  if (!t || (!Number(t.heures) && !Number(t.doublons))) return null;
  return (
    <div className="ad-chiffres" style={{ marginBottom: 12 }}>
      {Number(t.heures) > 0 && <button type="button" className="ad-chiffre" onClick={() => (aller as (v: string) => void)('heures')}><b>{t.heures}</b><span>Heures à valider</span></button>}
      {Number(t.doublons) > 0 && <button type="button" className="ad-chiffre" onClick={() => aller('membres')}><b>{t.doublons}</b><span>Doublons à trancher</span></button>}
    </div>
  );
}
