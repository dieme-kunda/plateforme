'use client';
// L4 (cas limites C1) : décès signalés par la famille, confirmés par le bureau ou la direction Solidarité.
// Confirmer = declarer_deces_membre : la fiche passe « décédé(e) » (privée au foyer), et pour un membre : carte, relances,
// notifications et répertoire arrêtés, pôles et rôles retirés, dossiers confiés, inscriptions à venir non payées annulées.
// « Signalement erroné » = ecarter_signalement_deces. Écran #deces (lien de la notification) et cartes pour « À traiter » (L2a).
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Chargement, Ico, Vide, messageErreur, useAdmin, type R } from './outils';

const absente = (e: any) => e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01');

/** Liste des décès à confirmer (deces_a_confirmer) ; null tant que la base ne l'a pas. */
export function useDecesAConfirmer(actif = true) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [indispo, setIndispo] = useState(false);
  const charger = useCallback(async () => {
    if (!actif) return;
    const { data, error } = await sb.rpc('deces_a_confirmer');
    if (absente(error)) { setIndispo(true); setL([]); return; }
    setL(error ? [] : ((data as R[]) ?? []));
  }, [sb, actif]);
  useEffect(() => { charger(); }, [charger]);
  return { liste: l, indispo, charger };
}

/** Résumé du retour de declarer_deces_membre, en phrases. */
export function resumeDeces(r: R): string {
  const d = r?.dossiers ?? {};
  return [
    r?.membre ? 'Carte, rappels, notifications et répertoire arrêtés ; rôles et pôles retirés.' : 'La fiche est marquée décédée (privée au foyer).',
    r?.inscriptions_annulees ? `${r.inscriptions_annulees} inscription(s) à venir annulée(s).` : '',
    d.dossiers ? `${d.dossiers} dossier(s) confié(s) à la direction du pôle.` : '',
    r?.demandes_signalees ? `Une note prévient l’équipe sur ${r.demandes_signalees} demande(s) en cours.` : '',
    r?.enfants_a_rattacher ? `${r.enfants_a_rattacher} enfant(s) mineur(s) à rattacher à un autre parent (fiche du membre).` : '',
  ].filter(Boolean).join(' ');
}

/** Une ligne « Décès signalé » : Confirmer ou Signalement erroné. Réutilisable dans « À traiter ». */
export function CarteDeces({ d, apres }: { d: R; apres: () => void }) {
  const sb = createClient();
  const [envoi, setEnvoi] = useState(false);
  const confirmerDeces = async () => {
    const ok = await confirmer({
      question: `Confirmer le décès de ${d.nom ?? 'cette personne'} ?`,
      detail: d.profil_id
        ? 'Ce membre ne recevra plus rien (carte, rappels, notifications) et sort du répertoire. Ses rôles et pôles lui sont retirés, ses dossiers sont confiés, ses inscriptions à venir non payées sont annulées. Ses enfants mineurs gardent leur carte. Avez-vous appelé la famille ?'
        : 'La fiche passe « décédé(e) », visible du seul foyer. Avez-vous appelé la famille ?',
      oui: 'Oui, confirmer', non: 'Revenir',
    });
    if (!ok) return;
    setEnvoi(true);
    const { data, error } = await sb.rpc('declarer_deces_membre', { p_personne: d.personne_id, p_date: d.date_deces ?? null, p_garder_prive: true });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(resumeDeces(data as R), { type: 'ok', duree: 9000 });
    apres();
  };
  const ecarter = async () => {
    const ok = await confirmer({ question: 'Ce signalement est-il erroné ?', detail: 'Rien ne change sur la fiche. Le signalement est gardé, marqué « erroné ».', oui: 'Oui, erroné', non: 'Revenir', danger: true });
    if (!ok) return;
    setEnvoi(true);
    const { error } = await sb.rpc('ecarter_signalement_deces', { p_id: d.id, p_note: null });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('Signalement écarté.', { type: 'ok' });
    apres();
  };
  return (
    <li className="ad-item ad-deces">
      <div className="ad-item-txt">
        <b>Décès signalé : {d.nom ?? 'fiche protégée'}{d.profil_id ? ' (membre)' : ''}</b>
        <span>{[d.signale_par && `Signalé par ${d.signale_par}`, fmtDate(d.le, { dateStyle: 'medium' }), d.date_deces && `décès le ${fmtDate(d.date_deces, { dateStyle: 'long' })}`].filter(Boolean).join(' · ')}</span>
        {d.message && <span className="ad-motif">« {d.message} »</span>}
      </div>
      <div className="ad-item-actions">
        <button className="btn sm" disabled={envoi} onClick={confirmerDeces}>Confirmer</button>
        <button className="btn sm o" disabled={envoi} onClick={ecarter}>Signalement erroné</button>
      </div>
    </li>
  );
}

/** Une ligne « Suppression de compte demandée » (demandes_suppression_compte), qui ouvre la fiche du membre. */
export function CarteSuppression({ s, nom, ouvrir }: { s: R; nom: string; ouvrir: () => void }) {
  const jours = Math.max(0, 30 - Math.floor((Date.now() - +new Date(s.demande_le)) / 864e5));
  return (
    <li className="ad-item">
      <div className="ad-item-txt"><b>Suppression de compte demandée : {nom}</b>
        <span>{[`le ${fmtDate(s.demande_le, { dateStyle: 'medium' })}`, jours ? `délai : encore ${jours} jour(s)` : 'délai de 30 jours écoulé', s.motif && `« ${s.motif} »`].filter(Boolean).join(' · ')}</span></div>
      <button className="btn sm o" onClick={ouvrir}>Ouvrir la fiche</button>
    </li>
  );
}

export default function DecesSignales() {
  const { liste, indispo, charger } = useDecesAConfirmer();
  const { aller } = useAdmin();
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Personnes</p><h1>Décès signalés</h1></div></header>
      <p className="small">Une famille signale ; la maison appelle, puis confirme. Pour déclarer vous-même le décès d’un membre, ouvrez sa fiche (Registre et fiches → Sortie et fin de compte).</p>
      {indispo ? <Vide titre="Cet écran arrive avec la prochaine mise à jour de la base." />
        : liste === null ? <Chargement />
        : !liste.length ? <Vide titre="Aucun décès à confirmer." texte="Les signalements des familles arrivent ici et dans vos notifications." />
        : <ul className="ad-liste">{liste.map((d) => <CarteDeces key={d.id} d={d} apres={charger} />)}</ul>}
      <button className="btn o sm" onClick={() => aller('membres')}><Ico n="carnet" /> Registre et fiches</button>
    </div>
  );
}
