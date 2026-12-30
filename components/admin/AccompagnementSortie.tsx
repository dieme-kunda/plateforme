'use client';
// Fiche d'une sortie (équipe) : accompagnateurs nécessaires, volontaires qui se sont positionnés, choix, coût prévu.
// RPC : accompagnement_sortie, decider_accompagnateur.
// activites (P18, P41) : bénévoles disponibles et « Solliciter », « Écrire aux accompagnateurs », alerte quand il en manque,
// transport d'enfants (assurance déclarée, accord des parents), frais de voiture envoyés à la trésorerie.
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
  const [ok, setOk] = useState('');
  const [mot, setMot] = useState('');
  const [ecrire, setEcrire] = useState(false);
  const [dispoOuvert, setDispoOuvert] = useState(false);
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
  const solliciter = async (ids: string[] | null) => {
    setErr(''); setOk('');
    const { data, error } = await sb.rpc('solliciter_accompagnateurs', { p_ev: id, p_profils: ids });
    if (error) return setErr(messageErreur(error));
    setOk(Number(data) > 0 ? `${data} accompagnateur${Number(data) > 1 ? 's' : ''} sollicité${Number(data) > 1 ? 's' : ''} : la sortie apparaît dans leur espace, avec une notification.` : 'Tous les disponibles ont déjà été sollicités.');
    await charger();
  };
  const envoyerMot = async () => {
    setErr(''); setOk('');
    const { data, error } = await sb.rpc('ecrire_accompagnateurs', { p_ev: id, p_texte: mot });
    if (error) return setErr(messageErreur(error));
    setMot(''); setEcrire(false); setOk(`Message envoyé à ${data ?? 0} accompagnateur${Number(data) > 1 ? 's' : ''}.`);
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
        {manque > 0 ? ` ${a.disponibles} accompagnateur${a.disponibles > 1 ? 's' : ''} inscrit${a.disponibles > 1 ? 's' : ''} dans la maison voi${a.disponibles > 1 ? 'en' : ''}t cette sortie dans leur espace tant qu’il en manque.` : ' L’encadrement est complet.'}
      </p>
      {manque > 0 && <p className="erreur" role="alert" style={{ margin: 0 }}>Il manque {manque} accompagnateur{manque > 1 ? 's' : ''} pour {a.participants} inscrit{a.participants > 1 ? 's' : ''}. Sollicitez les disponibles ci-dessous.</p>}
      {Number(a.enfants_sans_accord_transport ?? 0) > 0 && <p className="small" style={{ margin: 0 }}>{a.enfants_sans_accord_transport} enfant{a.enfants_sans_accord_transport > 1 ? 's' : ''} sans accord du parent pour la voiture d’un accompagnateur : prévoir un autre transport (car, transports en commun, parent).</p>}
      {gere && (
        <div className="act-actions">
          {manque > 0 && <button className="btn sm" onClick={() => solliciter(null)}>Solliciter les disponibles</button>}
          <button className="btn o sm" aria-expanded={dispoOuvert} onClick={() => setDispoOuvert((o) => !o)}>Bénévoles disponibles ({((a.disponibles_liste as R[]) ?? []).length})</button>
          {liste.some((x) => x.statut === 'retenu' || x.statut === 'volontaire') && <button className="btn o sm" aria-expanded={ecrire} onClick={() => setEcrire((o) => !o)}>Écrire aux accompagnateurs</button>}
        </div>)}
      {gere && ecrire && (
        <div className="panneau" style={{ display: 'grid', gap: 8 }}>
          <label className="champ"><span>Message aux accompagnateurs retenus et volontaires</span>
            <textarea className="input" rows={3} maxLength={300} value={mot} onChange={(x) => setMot(x.target.value)} placeholder="Ex. rendez-vous 9 h 15 devant la gare, gilet jaune fourni" /></label>
          <div className="act-actions"><button className="btn sm" disabled={mot.trim().length < 2} onClick={envoyerMot}>Envoyer</button><button className="btn o sm" onClick={() => setEcrire(false)}>Annuler</button></div>
        </div>)}
      {gere && dispoOuvert && (
        !((a.disponibles_liste as R[]) ?? []).length ? <p className="muted" style={{ margin: 0 }}>Aucun autre bénévole n’a de profil d’accompagnateur actif.</p> : (
        <ul className="ad-liste">{((a.disponibles_liste as R[]) ?? []).map((d) => (
          <li key={d.profil_id} className="ad-item">
            <div className="ad-item-txt"><b>{d.nom}</b>
              <span>{PUBLICS_ACCOMP.filter(([k]) => (d.publics ?? []).includes(k)).map(([, l]) => l.toLowerCase()).join(', ') || 'publics non précisés'}{d.permis ? ' · permis' : ''}{d.vehicule ? ` · voiture${d.places ? ` (${d.places} places)` : ''}` : ''}{d.bafa ? ' · BAFA' : ''}{d.secourisme ? ' · premiers secours' : ''}</span></div>
            <div className="ad-item-actions">{d.sollicite ? <span className="pastille">Sollicité</span> : <button className="btn sm" onClick={() => solliciter([d.profil_id])}>Solliciter</button>}</div>
          </li>))}
        </ul>))}
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      {!liste.length ? <p className="muted">Personne ne s’est encore positionné.</p> : (
        <ul className="ad-liste">
          {liste.map((x) => (
            <li key={x.profil_id} className="ad-item">
              <div className="ad-item-txt">
                <b>{x.nom}{x.age != null ? `, ${x.age} ans` : ''} <span className={`pastille ${x.statut === 'retenu' ? 'ok' : x.statut === 'volontaire' ? 'att' : ''}`}>{STATUTS[x.statut] ?? x.statut}</span></b>
                <span>{PUBLICS_ACCOMP.filter(([k]) => (x.publics ?? []).includes(k)).map(([, l]) => l.toLowerCase()).join(', ') || 'publics non précisés'}
                  {x.permis ? ' · permis' : ''}{x.avec_vehicule ? ` · vient en voiture${x.places ? ` (${x.places} places)` : ''}${x.transporte_enfants ? ', transporte des enfants (assurance déclarée)' : ', sans enfants à bord'}` : x.vehicule ? ' · a une voiture' : ''}{x.bafa ? ' · BAFA' : ''}{x.secourisme ? ' · premiers secours' : ''}
                  {' · '}{x.paiement === 'facture' ? `rémunéré : ${euros(a.net)} net` : 'bénévole (frais remboursés)'}</span>
                {x.message && <span>« {x.message} »</span>}
                {x.remarque && <span>Profil : {x.remarque}</span>}
                {x.telephone && <span><a href={`tel:${telNet(x.telephone)}`}>{telVu(x.telephone)}</a></span>}
                {x.statut === 'retenu' && x.avec_vehicule && (
                  <label className="champ" style={{ maxWidth: 260 }}><span>Kilomètres aller-retour ({euros(a.frais_km)} par km)</span>
                    <input className="input" inputMode="numeric" defaultValue={x.km ?? ''} disabled={!gere}
                      onBlur={(ev) => { if (String(x.km ?? '') !== ev.target.value.trim()) fixerKm(x.profil_id, ev.target.value); }} />
                    {x.km != null && <small>Frais de voiture : {euros(Math.round(x.km * Number(a.frais_km) * 100) / 100)}{x.frais_statut ? ` · envoyé à la trésorerie (${x.frais_statut === 'en_attente' ? 'à valider' : x.frais_statut === 'valide' ? 'validé' : x.frais_statut === 'rembourse' ? 'remboursé' : x.frais_statut})` : ''}</small>}</label>)}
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
