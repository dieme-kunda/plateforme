'use client';
// Fiche d'une sortie (équipe) : accompagnateurs nécessaires, volontaires qui se sont positionnés, choix, coût prévu.
// RPC : accompagnement_sortie, decider_accompagnateur.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { PUBLICS_ACCOMP } from '@/components/accompagnement/Accompagner';
import { messageErreur, telNet, type R, telVu } from './outils';

const euros = (n: any) => `${Number(n ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
const STATUTS: Record<string, string> = { volontaire: 'Volontaire', retenu: 'Retenu', pas_retenu: 'Pas retenu', desiste: 'Désisté' };

export default function AccompagnementSortie({ id, gere }: { id: string; gere: boolean }) {
  const sb = createClient();
  const [a, setA] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('accompagnement_sortie', { p_ev: id });
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setA(data as R);
  }, [sb, id]);
  useEffect(() => { charger(); }, [charger]);
  const fixerKm = async (profil: string, km: string) => {
    const n = km.trim() === '' ? null : Number(km.replace(/\D/g, ''));
    const { error } = await sb.rpc('fixer_km_accompagnateur', { p_ev: id, p_profil: profil, p_km: n });
    if (error) return setErr(messageErreur(error));
    await charger();
  };
  const decider = async (profil: string, statut: string) => {
    setErr('');
    const { error } = await sb.rpc('decider_accompagnateur', { p_ev: id, p_profil: profil, p_statut: statut });
    if (error) return setErr(messageErreur(error));
    await charger();
  };
  if (!a) return err ? <p className="erreur" role="alert">{err}</p> : null;
  const liste = (a.liste as R[]) ?? [];
  const retenus = liste.filter((x) => x.statut === 'retenu').length;
  const manque = Math.max(0, Number(a.requis) - retenus);
  return (
    <section className="ad-pile" aria-labelledby="t-accomp">
      <h2 id="t-accomp" className="ad-h2">Accompagnateurs</h2>
      <div className="ad-chiffres grands">
        <div className={`ad-chiffre${manque > 0 ? ' alerte' : ''}`}><b>{retenus} / {a.requis}</b><span>retenus sur nécessaires</span></div>
        <div className="ad-chiffre"><b>{liste.filter((x) => x.statut === 'volontaire').length}</b><span>volontaires en attente</span></div>
        <div className="ad-chiffre"><b>{euros(a.cout_prevu)}</b><span>coût prévu : {euros(a.cout_indemnites)} d’indemnités ({a.demi_journee ? 'demi-journée' : 'journée'}, {euros(a.net)} net, soit {euros(a.indemnite)} facturés par rémunéré) et {euros(a.cout_frais)} de voiture</span></div>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {a.participants} inscrit{a.participants > 1 ? 's' : ''}{a.moins6 + a.mineurs6 > 0 ? `, dont ${a.moins6 + a.mineurs6} mineur${a.moins6 + a.mineurs6 > 1 ? 's' : ''}${a.moins6 ? ` (${a.moins6} de moins de 6 ans)` : ''}` : ''}.
        {' '}Règle : 1 accompagnateur jusqu’à 10 participants, puis 1 de plus par tranche de 5 ; avec des mineurs, jamais moins d’1 adulte pour 8 enfants de moins de 6 ans et 1 pour 12 de 6 ans et plus.
        {a.requis_si_complet ? ` Si la sortie est complète (${a.capacite} places) : ${a.requis_si_complet} accompagnateurs.` : ''}
        {' '}{a.disponibles} accompagnateur{a.disponibles > 1 ? 's' : ''} inscrit{a.disponibles > 1 ? 's' : ''} dans la maison voi{a.disponibles > 1 ? 'en' : ''}t cette sortie dans leur espace tant qu’il en manque.
      </p>
      {err && <p className="erreur" role="alert">{err}</p>}
      {!liste.length ? <p className="muted">Personne ne s’est encore positionné.</p> : (
        <ul className="ad-liste">
          {liste.map((x) => (
            <li key={x.profil_id} className="ad-item">
              <div className="ad-item-txt">
                <b>{x.nom}{x.age != null ? `, ${x.age} ans` : ''} <span className={`pastille ${x.statut === 'retenu' ? 'ok' : x.statut === 'volontaire' ? 'att' : ''}`}>{STATUTS[x.statut] ?? x.statut}</span></b>
                <span>{PUBLICS_ACCOMP.filter(([k]) => (x.publics ?? []).includes(k)).map(([, l]) => l.toLowerCase()).join(', ') || 'publics non précisés'}
                  {x.permis ? ' · permis' : ''}{x.avec_vehicule ? ` · vient en voiture${x.places ? ` (${x.places} places)` : ''}` : x.vehicule ? ' · a une voiture' : ''}{x.bafa ? ' · BAFA' : ''}{x.secourisme ? ' · premiers secours' : ''}
                  {' · '}{x.paiement === 'facture' ? `rémunéré : ${euros(a.net)} net` : 'bénévole (frais remboursés)'}</span>
                {x.message && <span>« {x.message} »</span>}
                {x.remarque && <span>Profil : {x.remarque}</span>}
                {x.telephone && <span><a href={`tel:${telNet(x.telephone)}`}>{telVu(x.telephone)}</a></span>}
                {x.statut === 'retenu' && x.avec_vehicule && (
                  <label className="champ" style={{ maxWidth: 260 }}><span>Kilomètres aller-retour ({euros(a.frais_km)} par km)</span>
                    <input className="input" inputMode="numeric" defaultValue={x.km ?? ''} disabled={!gere}
                      onBlur={(ev) => { if (String(x.km ?? '') !== ev.target.value.trim()) fixerKm(x.profil_id, ev.target.value); }} />
                    {x.km != null && <small>Frais de voiture : {euros(Math.round(x.km * Number(a.frais_km) * 100) / 100)}</small>}</label>)}
              </div>
              {gere && x.statut !== 'desiste' && (
                <div className="ad-item-actions">
                  {x.statut !== 'retenu' && <button className="btn sm" onClick={() => decider(x.profil_id, 'retenu')}>Retenir</button>}
                  {x.statut !== 'pas_retenu' && <button className="btn o sm" onClick={() => decider(x.profil_id, 'pas_retenu')}>Pas cette fois</button>}
                </div>)}
            </li>))}
        </ul>)}
    </section>
  );
}
