'use client';
// Espace membre, « Accompagner des sorties » : mon profil d'accompagnateur (permis, voiture, BAFA, secourisme,
// publics, bénévole ou rémunéré sur facture), puis les sorties qui cherchent des accompagnateurs, où je me positionne.
// RPC : mon_profil_accompagnateur, enregistrer_accompagnateur, sorties_a_accompagner, me_positionner, me_desister.
import { useCallback, useEffect, useState } from 'react';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { Champ, Puces, messageErreur, sbClient } from '@/components/famille/commun';

type Profil = { actif: boolean; permis: boolean; vehicule: boolean; places: number | null; bafa: boolean; secourisme: boolean; publics: string[]; paiement: 'benevole' | 'facture'; remarque: string | null };
type Sortie = { id: string; titre: string; debut: string; fin: string | null; lieu: string | null; pole: string | null; participants: number; mineurs: number;
  requis: number; retenus: number; volontaires: number; mon_statut: string | null; indemnite: number; net: number; frais_km: number };

export const PUBLICS_ACCOMP: [string, string][] = [['enfants', 'Enfants'], ['ados', 'Ados'], ['jeunes', 'Jeunes de 16 à 25 ans'], ['adultes', 'Adultes et familles'], ['aines', 'Aînés']];
const euros = (n: number) => `${Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
const STATUT: Record<string, string> = { volontaire: 'Vous êtes positionné : l’équipe de la sortie vous répond', retenu: 'Vous êtes retenu pour cette sortie', pas_retenu: 'Pas retenu cette fois : merci !', desiste: 'Vous vous êtes désisté' };

function FormProfil({ initial, onFini, onAnnuler }: { initial: Profil | null; onFini: () => void; onAnnuler?: () => void }) {
  const sb = sbClient();
  const [f, setF] = useState<Profil>(initial ?? { actif: true, permis: false, vehicule: false, places: null, bafa: false, secourisme: false, publics: [], paiement: 'benevole', remarque: '' });
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const maj = (k: keyof Profil, v: any) => setF((x) => ({ ...x, [k]: v }));
  const oui = (k: 'permis' | 'vehicule' | 'bafa' | 'secourisme', l: string) => (
    <label className="coche"><input type="checkbox" checked={f[k]} onChange={(e) => maj(k, e.target.checked)} /><span>{l}</span></label>);
  const enregistrer = async () => {
    setErr('');
    if (!f.publics.length) return setErr('Dites qui vous pouvez accompagner (au moins un public).');
    setEnvoi(true);
    const { error } = await sb.rpc('enregistrer_accompagnateur', { d: { ...f, places: f.vehicule && f.places != null ? f.places : null } });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    onFini();
  };
  return (
    <div className="panneau" style={{ display: 'grid', gap: 12 }}>
      <h3 style={{ margin: 0 }}>Mon profil d’accompagnateur</h3>
      <Champ label="Je peux accompagner"><Puces label="Publics" valeur={f.publics} onChange={(v) => maj('publics', v)} options={PUBLICS_ACCOMP} /></Champ>
      <div style={{ display: 'grid', gap: 6 }}>
        {oui('permis', 'J’ai le permis de conduire')}
        {oui('vehicule', 'J’ai une voiture et je peux transporter des personnes')}
        {f.vehicule && (
          <Champ label="Places libres dans la voiture" facultatif>
            <input className="input" inputMode="numeric" style={{ maxWidth: 120 }} value={f.places ?? ''} onChange={(e) => maj('places', e.target.value === '' ? null : Math.min(9, Number(e.target.value.replace(/\D/g, '')) || 0))} />
          </Champ>)}
        {oui('bafa', 'J’ai le BAFA (ou un diplôme de l’animation)')}
        {oui('secourisme', 'J’ai une formation aux premiers secours (PSC1 ou équivalent)')}
      </div>
      <Champ label="Comment je suis payé" aide="Les sorties ont un petit budget pour indemniser les accompagnateurs.">
        <div className="tuiles fa-tuiles petites" role="group" aria-label="Paiement">
          <button type="button" className="tuile" aria-pressed={f.paiement === 'benevole'} onClick={() => maj('paiement', 'benevole')}>
            <b>Bénévole</b><span>Je ne suis pas payé. Mes frais sont remboursés : la voiture au kilomètre, le reste sur justificatifs.</span></button>
          <button type="button" className="tuile" aria-pressed={f.paiement === 'facture'} onClick={() => maj('paiement', 'facture')}>
            <b>Rémunéré sur facture</b><span>30 € net la demi-journée, 60 € net la journée, plus la voiture au kilomètre. Il faut un statut d’auto-entrepreneur (numéro SIRET).</span></button>
        </div>
      </Champ>
      {f.paiement === 'facture' && <p className="fa-note" role="note"><span>Pour être payé, il faut un statut d’auto-entrepreneur : la maison ne peut pas verser d’argent sans facture. Le statut se crée gratuitement en ligne ; le pôle Entrepreneuriat peut vous aider. La facture comprend vos cotisations : vous gardez bien le montant net annoncé.</span></p>}
      <Champ label="Un mot pour l’équipe" facultatif><input className="input" maxLength={300} value={f.remarque ?? ''} onChange={(e) => maj('remarque', e.target.value)} placeholder="Ex. disponible le week-end, je parle joola" /></Champ>
      <label className="coche"><input type="checkbox" checked={f.actif} onChange={(e) => maj('actif', e.target.checked)} /><span>Me proposer les sorties (décochez pour faire une pause)</span></label>
      {err && <p className="erreur" role="alert">{err}</p>}
      <div className="fa-boutons fa-actions">
        <button className="btn" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
        {onAnnuler && <button className="btn o" disabled={envoi} onClick={onAnnuler}>Annuler</button>}
      </div>
    </div>
  );
}

function CarteSortie({ s, vehicule, recharger }: { s: Sortie; vehicule: boolean; recharger: () => Promise<void> }) {
  const sb = sbClient();
  const [ouvert, setOuvert] = useState(false);
  const [voiture, setVoiture] = useState(vehicule);
  const [mot, setMot] = useState('');
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const manque = Math.max(0, s.requis - s.retenus);
  const positionner = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('me_positionner', { p_ev: s.id, p_vehicule: voiture, p_message: mot });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setOuvert(false); await recharger();
  };
  const desister = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('me_desister', { p_ev: s.id });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    await recharger();
  };
  const actif = s.mon_statut === 'volontaire' || s.mon_statut === 'retenu';
  return (
    <article className="res-carte">
      <h4>{s.titre}</h4>
      <p className="res-org">{fmtDate(s.debut, { weekday: 'long', day: 'numeric', month: 'long' })} à {fmtHeure(s.debut)}{s.fin ? `, jusqu’à ${fmtHeure(s.fin)}` : ''}{s.lieu ? ` · ${s.lieu}` : ''}</p>
      <p className="res-meta">
        <span>{s.participants} inscrit{s.participants > 1 ? 's' : ''}{s.mineurs ? `, dont ${s.mineurs} mineur${s.mineurs > 1 ? 's' : ''}` : ''}</span>
        <span>{s.requis} accompagnateur{s.requis > 1 ? 's' : ''} nécessaire{s.requis > 1 ? 's' : ''}{manque > 0 ? ` · il en manque ${manque}` : ' · complet'}</span>
        {s.net > 0 && <span className="res-gratuit">{euros(s.net)} net pour vous (facture de {euros(s.indemnite)})</span>}
        {vehicule && s.frais_km > 0 && <span>Voiture : {euros(s.frais_km)} par km remboursés</span>}
      </p>
      {s.mon_statut && <p className={s.mon_statut === 'retenu' ? 'succes' : 'small'} style={{ margin: 0 }}>{STATUT[s.mon_statut]}</p>}
      {ouvert ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {vehicule && <label className="coche"><input type="checkbox" checked={voiture} onChange={(e) => setVoiture(e.target.checked)} /><span>Je viens avec ma voiture</span></label>}
          <label className="champ"><span>Un mot (facultatif)</span><input className="input" maxLength={300} value={mot} onChange={(e) => setMot(e.target.value)} placeholder="Ex. je peux être là dès 9 h" /></label>
          <div className="fa-boutons fa-actions">
            <button className="btn sm" disabled={envoi} onClick={positionner}>{envoi ? 'Un instant…' : 'Je me positionne'}</button>
            <button className="btn o sm" disabled={envoi} onClick={() => setOuvert(false)}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="fa-boutons fa-actions">
          {!actif && <button className="btn sm" onClick={() => setOuvert(true)}>Je veux accompagner</button>}
          {actif && <button className="btn o sm" disabled={envoi} onClick={desister}>Je me désiste</button>}
        </div>)}
      {err && <p className="erreur" role="alert">{err}</p>}
    </article>
  );
}

export default function Accompagner() {
  const sb = sbClient();
  const [profil, setProfil] = useState<Profil | null | undefined>(undefined);
  const [sorties, setSorties] = useState<Sortie[]>([]);
  const [edition, setEdition] = useState(false);
  const charger = useCallback(async () => {
    const [a, b] = await Promise.all([sb.rpc('mon_profil_accompagnateur'), sb.rpc('sorties_a_accompagner')]);
    setProfil((a.data as Profil) ?? null);
    setSorties((b.data as Sortie[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Accompagner des sorties</h2>
        <p>Les sorties de la maison ont besoin d’adultes pour encadrer les jeunes et les familles : un accompagnateur jusqu’à 10 participants, puis un de plus par tranche de 5. Indiquez ce que vous pouvez faire ; à chaque sortie, elle vous est proposée ici et vous vous positionnez vous-même.</p></div>
      {profil === undefined ? <p className="muted">Chargement…</p> : (!profil || edition) ? (
        <FormProfil initial={profil} onAnnuler={profil ? () => setEdition(false) : undefined} onFini={async () => { setEdition(false); await charger(); }} />
      ) : (<>
        <div className="panneau" style={{ display: 'grid', gap: 6 }}>
          <p style={{ margin: 0 }}><b>{profil.actif ? 'Vous êtes accompagnateur.' : 'Vous êtes en pause : aucune sortie ne vous est proposée.'}</b> {PUBLICS_ACCOMP.filter(([k]) => profil.publics.includes(k)).map(([, l]) => l.toLowerCase()).join(', ')}
            {profil.permis ? ' · permis' : ''}{profil.vehicule ? ` · voiture${profil.places ? ` (${profil.places} places)` : ''}` : ''}{profil.bafa ? ' · BAFA' : ''}{profil.secourisme ? ' · premiers secours' : ''} · {profil.paiement === 'facture' ? 'rémunéré sur facture' : 'bénévole'}</p>
          <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setEdition(true)}>Modifier</button>
        </div>
        {profil.actif && (
          <section className="es-pile" style={{ gap: 12 }} aria-labelledby="t-acc-sorties">
            <p className="es-lab" id="t-acc-sorties">Sorties qui cherchent des accompagnateurs</p>
            {!sorties.length ? <p className="muted">Aucune pour le moment. Dès qu’une sortie a besoin de monde, elle apparaît ici et sur votre accueil.</p>
              : <div className="res-grille">{sorties.map((s) => <CarteSortie key={s.id} s={s} vehicule={profil.vehicule} recharger={charger} />)}</div>}
          </section>)}
      </>)}
    </div>
  );
}
