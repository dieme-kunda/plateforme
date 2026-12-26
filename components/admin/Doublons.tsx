'use client';
// Fiches en double dans l'arbre : le bureau tranche (propositions sans réponse depuis 15 jours,
// et fiches presque pareilles trouvées dans tout l'arbre).
// RPC : doublons_a_trancher, repondre_fusion, fusionner_personnes, ecarter_doublon.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { joli } from '@/components/famille/Doublons';
import { messageErreur } from './outils';

type D = { proposition: string | null; fiche_a: string; nom_a: string | null; annee_a: number | null; ajoute_a: string | null;
  fiche_b: string; nom_b: string | null; annee_b: number | null; ajoute_b: string | null };

export default function DoublonsArbre() {
  const sb = createClient();
  const [liste, setListe] = useState<D[]>([]);
  const [occupe, setOccupe] = useState('');
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('doublons_a_trancher');
    if (!error) setListe((data as D[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const cle = (d: D) => `${d.fiche_a}|${d.fiche_b}`;
  const reunir = async (d: D) => {
    setOccupe(cle(d)); setMsg(null);
    let r = d.proposition ? await sb.rpc('repondre_fusion', { p_id: d.proposition, p_accepte: true })
      : await sb.rpc('fusionner_personnes', { p_garder: d.fiche_a, p_absorber: d.fiche_b });
    // la fiche d'un membre est toujours celle que l'on garde
    if (r.error && !d.proposition && /membre/.test(r.error.message ?? '')) r = await sb.rpc('fusionner_personnes', { p_garder: d.fiche_b, p_absorber: d.fiche_a });
    setOccupe('');
    if (r.error) return setMsg({ t: messageErreur(r.error), ok: false });
    setMsg({ t: `${d.nom_a ?? 'Les deux fiches'} : une seule fiche, avec les liens des deux.`, ok: true }); await charger();
  };
  const ecarter = async (d: D) => {
    setOccupe(cle(d)); setMsg(null);
    const r = d.proposition ? await sb.rpc('repondre_fusion', { p_id: d.proposition, p_accepte: false })
      : await sb.rpc('ecarter_doublon', { p_a: d.fiche_a, p_b: d.fiche_b });
    setOccupe('');
    if (r.error) return setMsg({ t: messageErreur(r.error), ok: false });
    setMsg({ t: 'C’est noté : ce sont deux personnes différentes.', ok: true }); await charger();
  };

  if (!liste.length && !msg) return null;
  const nee = (a: number | null) => (a ? ` (${a})` : '');
  return (
    <section className="panneau" style={{ display: 'grid', gap: 12 }} aria-labelledby="ad-doublons-t">
      <div><h2 id="ad-doublons-t" style={{ margin: 0 }}>Fiches en double dans le fromager <span className="ad-titre-n">{liste.length}</span></h2>
        <p className="small" style={{ margin: '4px 0 0' }}>Même prénom, même nom, années proches. Réunir garde les liens des deux fiches (parents, enfants, frères et sœurs).</p></div>
      {msg && <p className={msg.ok ? 'succes' : 'erreur'} role="status">{msg.t}</p>}
      {liste.map((d) => (
        <div key={cle(d)} className="fa-demande">
          <p><b>{d.nom_a}</b>{nee(d.annee_a)}, ajouté par {joli(d.ajoute_a) || '?'} · <b>{d.nom_b}</b>{nee(d.annee_b)}, ajouté par {joli(d.ajoute_b) || '?'}</p>
          {d.proposition && <p className="small">Proposé il y a plus de 15 jours, sans réponse.</p>}
          <div className="fa-boutons fa-actions">
            <button className="btn sm" disabled={!!occupe} onClick={() => reunir(d)}>{occupe === cle(d) ? 'Un instant…' : 'C’est la même personne : réunir'}</button>
            <button className="btn o sm" disabled={!!occupe} onClick={() => ecarter(d)}>Ce sont deux personnes</button>
          </div>
        </div>))}
    </section>
  );
}
