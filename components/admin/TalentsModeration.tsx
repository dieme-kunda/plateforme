'use client';
// coups_de_main (30/12) : « Les talents de la famille » côté bureau. Même cercle que les messages signalés (présidence,
// secrétariat, direction de la Communication ; la base tranche : talents_a_moderer, talents_moderer). On voit le talent seul
// (« autre » à relire, ou talent signalé), jamais un échange : la maison ne garde aucun texte des mises en relation.
// En tête : le compteur sans nom pour le rapport d'AG (talents_compteur).
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import { TALENTS } from '@/lib/talents';
import '@/components/talents/talents.css';
import { Chargement, Vide, eur, messageErreur, type R } from './outils';

const MOTIF: Record<string, string> = { faux: 'Ce n’est pas vrai', arnaque: 'Arnaque ou vente', mineur: 'Un enfant est concerné', blessant: 'Blessant', autre: 'Autre raison' };
/** « 1 mise en relation », « 2 mises en relation » */
const pl = (n: any, un: string, plusieurs: string) => `${Number(n ?? 0)} ${Number(n ?? 0) > 1 ? plusieurs : un}`;
const absente = (e: any) => e && (e.code === 'PGRST202' || e.code === '42883');

function CarteTalent({ t, apres }: { t: R; apres: () => void }) {
  const sb = createClient();
  const [masquer, setMasquer] = useState(false);
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const decider = async (d: 'montrer' | 'masquer') => {
    if (d === 'masquer' && motif.trim().length < 5) { toast('Écrivez le motif : la personne le recevra.', { type: 'err' }); return; }
    setEnvoi(true);
    const { error } = await sb.rpc('talents_moderer', { p_talent: t.id, p_decision: d, p_motif: d === 'masquer' ? motif.trim() : null });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err', duree: 7000 }); return; }
    toast(d === 'masquer' ? 'Talent retiré de la rubrique. La personne a reçu le motif.' : 'Talent montré dans la rubrique.', { type: 'ok' });
    apres();
  };
  return (
    <li className={`ad-item ad-signalement${t.prioritaire ? ' prioritaire' : ''}`}>
      <div className="ad-item-txt">
        <b>{t.prioritaire ? 'En priorité : un enfant est concerné' : t.nb > 0 ? (t.motifs as string[]).map((m) => MOTIF[m] ?? m).join(', ') : 'Talent « autre » à relire'}</b>
        <span>{[`Proposé par ${t.qui}${t.mineur ? ' (mineur)' : ''}`, t.nb > 0 && `${t.nb} signalement${t.nb > 1 ? 's' : ''}`, `depuis le ${fmtDate(t.depuis, { day: 'numeric', month: 'long' })}`].filter(Boolean).join(' · ')}</span>
        <blockquote className="ad-motif ad-extrait">{t.libelle}{t.precision ? ` : « ${t.precision} »` : ''} · {t.maniere === 'gratuit' ? 'gratuitement' : 'contre participation'}</blockquote>
        {t.statut === 'a_verifier' && t.nb >= 3 && <span>Masqué en attendant votre décision (3 personnes l’ont signalé).</span>}
        {(t.precisions as string[])?.length ? <span>Ce qu’en disent les personnes qui signalent : {(t.precisions as string[]).map((x) => `« ${x} »`).join(' ')}</span> : null}
      </div>
      <div className="ad-item-actions ad-sig-actions">
        {masquer ? (<>
          <label className="ad-sig-motif">Motif (la personne le recevra)
            <textarea className="input" rows={2} maxLength={300} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : ce service ne peut pas être proposé ici" /></label>
          <button className="btn sm" disabled={envoi} onClick={() => decider('masquer')}>Retirer le talent</button>
          <button className="btn sm o" disabled={envoi} onClick={() => setMasquer(false)}>Revenir</button>
        </>) : (<>
          <button className="btn sm o" disabled={envoi} onClick={() => decider('montrer')}>Montrer</button>
          <button className="btn sm" disabled={envoi} onClick={() => setMasquer(true)}>Retirer…</button>
        </>)}
      </div>
    </li>
  );
}

export default function TalentsModeration() {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [cpt, setCpt] = useState<R | null>(null);
  const [refus, setRefus] = useState('');
  const charger = useCallback(async () => {
    setListe(null);
    const [l, c] = await Promise.all([sb.rpc('talents_a_moderer'), sb.rpc('talents_compteur', {})]);
    if (absente(l.error)) { setListe([]); setRefus('Cet écran arrive avec la prochaine mise à jour de la base.'); return; }
    if (l.error) { setRefus(messageErreur(l.error)); setListe([]); } else setListe((l.data as R[]) ?? []);
    if (!c.error) setCpt(c.data as R);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  return (
    <div className="ad-page" id="talents">
      <header className="ad-titre"><div><p className="lab">{TALENTS.titre}</p><h1>Talents à regarder</h1></div></header>
      <p className="small">Les talents « autre » attendent votre relecture avant d’être montrés ; un talent signalé par 3 personnes est masqué en attendant. Vous ne voyez jamais les échanges entre membres : la maison ne les garde pas.</p>
      {cpt && (
        <section className="tal-cpt" aria-label="Le compteur sans nom">
          <p className="small" style={{ margin: 0 }}>Depuis le {fmtDate(cpt.du, { day: 'numeric', month: 'long', year: 'numeric' })} · chiffres sans nom, pour le rapport d’AG</p>
          <ul>
            <li><b>{pl(cpt.membres_qui_proposent, 'membre propose', 'membres proposent')}</b> {pl(cpt.talents_proposes, 'talent', 'talents')}</li>
            <li><b>{pl(cpt.mises_en_relation, 'mise en relation', 'mises en relation')}</b> dont {pl(cpt.faites, 'faite', 'faites')}</li>
            <li><b>Dons reçus : {eur(cpt.montant_recu ?? cpt.montant_en_ligne_recu)}</b> (en ligne {eur(cpt.montant_en_ligne_recu)} · à la trésorerie {eur(cpt.montant_tresorerie_recu ?? 0)})</li>
            {Number(cpt.a_remettre_tresorerie) > 0 && <li><b>Encore à remettre à la trésorerie : {eur(cpt.a_remettre_tresorerie)}</b></li>}
          </ul>
          <p className="small muted" style={{ margin: 0 }}>Ces dons vont aux ressources générales de la maison (754 Dons), jamais au Fonds d’avenir.</p>
        </section>)}
      {refus ? <Vide titre={refus} />
        : liste === null ? <Chargement />
        : !liste.length ? <Vide titre="Aucun talent à regarder." texte="Les talents à relire et les signalements arrivent ici et dans vos notifications." />
        : <ul className="ad-liste">{liste.map((t) => <CarteTalent key={t.id} t={t} apres={charger} />)}</ul>}
    </div>
  );
}
