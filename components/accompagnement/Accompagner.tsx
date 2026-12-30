'use client';
// Espace membre, « Accompagner des sorties » : mon profil d'accompagnateur (permis, voiture, BAFA, secourisme,
// publics, bénévole ou rémunéré sur facture), puis les sorties qui cherchent des accompagnateurs, où je me positionne.
// RPC : mon_profil_accompagnateur, enregistrer_accompagnateur, sorties_a_accompagner, me_positionner, me_desister.
// activites (P41, P18) : « je viens en voiture » ≠ « je transporte des enfants » (assurance déclarée : declarer_assurance_vehicule) ;
// désistement confirmé (prioritaire pour l'équipe quand on est retenu) ; une fois retenu : rendez-vous, contact, km et frais
// (mes_roles_activites) ; « Mes sorties » séparées des « Sorties qui cherchent des accompagnateurs » ; heures écrites « 10 h ».
import { useCallback, useEffect, useState } from 'react';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { Champ, Puces, messageErreur, sbClient } from '@/components/famille/commun';

type Profil = { actif: boolean; permis: boolean; vehicule: boolean; places: number | null; bafa: boolean; secourisme: boolean; publics: string[]; paiement: 'benevole' | 'facture'; remarque: string | null; assurance_declaree_le?: string | null };
type Role = { evenement_id: string; role: string; statut: string | null; rendez_vous: string | null; organisateur: string | null; organisateur_tel: string | null;
  km: number | null; frais: number | null; frais_statut: string | null; transporte_enfants: boolean };
const hFr = (d: string) => fmtHeure(d).replace(/^(\d{1,2}):00$/, '$1 h').replace(/^(\d{1,2}):(\d{2})$/, '$1 h $2');
const FRAIS: Record<string, string> = { en_attente: 'à valider par la trésorerie', ticket_demande: 'à valider par la trésorerie', valide: 'validé, remboursement à venir', rembourse: 'remboursé', refuse: 'pas retenu' };
type Sortie = { id: string; titre: string; debut: string; fin: string | null; lieu: string | null; pole: string | null; participants: number; mineurs: number;
  requis: number; retenus: number; volontaires: number; mon_statut: string | null; indemnite: number; net: number; frais_km: number };

export const PUBLICS_ACCOMP: [string, string][] = [['enfants', 'Enfants'], ['ados', 'Ados'], ['jeunes', 'Jeunes de 16 à 25 ans'], ['adultes', 'Adultes et familles'], ['aines', 'Aînés']];
const euros = (n: number) => `${Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
const STATUT: Record<string, string> = { volontaire: 'Vous êtes positionné : l’équipe de la sortie vous répond', retenu: 'Vous êtes retenu pour cette sortie', pas_retenu: 'Pas retenu cette fois : merci !', desiste: 'Vous vous êtes désisté' };

function FormProfil({ initial, onFini, onAnnuler }: { initial: Profil | null; onFini: () => void; onAnnuler?: () => void }) {
  const sb = sbClient();
  const [f, setF] = useState<Profil>(initial ?? { actif: true, permis: false, vehicule: false, places: null, bafa: false, secourisme: false, publics: [], paiement: 'benevole', remarque: '' });
  const [assurance, setAssurance] = useState(!!initial?.assurance_declaree_le);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const maj = (k: keyof Profil, v: any) => setF((x) => ({ ...x, [k]: v }));
  const oui = (k: 'permis' | 'vehicule' | 'bafa' | 'secourisme', l: string) => (
    <label className="coche"><input type="checkbox" checked={f[k]} onChange={(e) => maj(k, e.target.checked)} /><span>{l}</span></label>);
  const enregistrer = async () => {
    setErr('');
    if (!f.publics.length) return setErr('Dites qui vous pouvez accompagner (au moins un public).');
    setEnvoi(true);
    const { assurance_declaree_le: _a, ...d } = f;
    const { error } = await sb.rpc('enregistrer_accompagnateur', { d: { ...d, places: f.vehicule && f.places != null ? f.places : null } });
    if (error) { setEnvoi(false); return setErr(messageErreur(error)); }
    if (assurance !== !!initial?.assurance_declaree_le) {
      const { error: e2 } = await sb.rpc('declarer_assurance_vehicule', { p_oui: f.vehicule && assurance });
      if (e2) { setEnvoi(false); return setErr(messageErreur(e2)); }
    }
    setEnvoi(false);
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
        {f.vehicule && (
          <label className="coche"><input type="checkbox" checked={assurance} onChange={(e) => setAssurance(e.target.checked)} />
            <span>Mon assurance auto couvre les passagers que je transporte, enfants compris (je l’atteste sur l’honneur). Sans cette case, vous venez en voiture sans transporter d’enfants.</span></label>)}
        {oui('bafa', 'J’ai le BAFA (ou un diplôme de l’animation)')}
        {oui('secourisme', 'J’ai une formation aux premiers secours (PSC1 ou équivalent)')}
      </div>
      <Champ label="Comment je suis payé" aide="Les sorties ont un petit budget pour indemniser les accompagnateurs.">
        <div className="tuiles fa-tuiles petites" role="group" aria-label="Paiement">
          <button type="button" className="tuile" aria-pressed={f.paiement === 'benevole'} onClick={() => maj('paiement', 'benevole')}>
            <b>Bénévole</b><span>Je ne suis pas payé. Mes frais sont remboursés : la voiture au kilomètre, le reste sur justificatifs.</span></button>
          <button type="button" className="tuile" aria-pressed={f.paiement === 'facture'} onClick={() => maj('paiement', 'facture')}>
            <b>En mission</b><span>Le taux horaire, les frais et la façon d’être payé vous sont précisés dans votre engagement, avant toute mission.</span></button>
        </div>
      </Champ>
      {f.paiement === 'facture' && <p className="fa-note" role="note"><span>Le bureau vous contacte pour votre engagement : il précise le taux horaire, les frais remboursés et la façon d’être payé (le chèque emploi associatif est envisagé, sous réserve de validation). Aucune mission n’est rémunérée sans cet engagement signé.</span></p>}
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

function CarteSortie({ s, vehicule, assurance, role, recharger }: { s: Sortie; vehicule: boolean; assurance: boolean; role?: Role; recharger: () => Promise<void> }) {
  const sb = sbClient();
  const [ouvert, setOuvert] = useState(false);
  const [voiture, setVoiture] = useState(vehicule);
  const [transport, setTransport] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [mot, setMot] = useState('');
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const manque = Math.max(0, s.requis - s.retenus);
  const positionner = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('me_positionner', { p_ev: s.id, p_vehicule: voiture, p_message: mot, p_transporte: voiture && transport });
    setEnvoi(false);
    if (error) return setErr(messageErreur(error));
    setOuvert(false); await recharger();
  };
  const desister = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('me_desister', { p_ev: s.id });
    setEnvoi(false); setConfirmer(false);
    if (error) return setErr(messageErreur(error));
    await recharger();
  };
  const actif = s.mon_statut === 'volontaire' || s.mon_statut === 'retenu';
  return (
    <article className="res-carte">
      <h4>{s.titre}</h4>
      <p className="res-org">{fmtDate(s.debut, { weekday: 'long', day: 'numeric', month: 'long' })} à {hFr(s.debut)}{s.fin ? `, jusqu’à ${hFr(s.fin)}` : ''}{s.lieu ? ` · ${s.lieu}` : ''}</p>
      <p className="res-meta">
        <span>{s.participants} inscrit{s.participants > 1 ? 's' : ''}{s.mineurs ? `, dont ${s.mineurs} mineur${s.mineurs > 1 ? 's' : ''}` : ''}</span>
        <span>{s.retenus} retenu{s.retenus > 1 ? 's' : ''} pour {s.requis} nécessaire{s.requis > 1 ? 's' : ''}{manque > 0 ? ` · il en manque ${manque}` : ' · encadrement complet'}</span>
        {s.net > 0 && <span className="res-gratuit">Mission : conditions de votre engagement</span>}
        {vehicule && s.frais_km > 0 && <span>Voiture : {euros(s.frais_km)} par km remboursés</span>}
      </p>
      {s.mon_statut && <p className={s.mon_statut === 'retenu' ? 'succes' : 'small'} style={{ margin: 0 }}>{STATUT[s.mon_statut]}</p>}
      {s.mon_statut === 'retenu' && role && (
        <ul className="es-a-faire">
          <li><b>Rendez-vous</b><span>{role.rendez_vous || 'L’équipe vous précise le rendez-vous.'}</span></li>
          <li><b>Contact</b><span>{role.organisateur ?? 'L’équipe de la sortie'}{role.organisateur_tel ? <> · <a href={`tel:${role.organisateur_tel.replace(/\s/g, '')}`}>{role.organisateur_tel}</a></> : ''}</span></li>
          <li><b>Voiture</b><span>{role.transporte_enfants ? 'Vous transportez des enfants (seulement ceux dont le parent a donné son accord : liste le jour même, dans Mes missions).' : 'Vous ne transportez pas d’enfants.'}{role.km ? ` ${role.km} km retenus` : ''}{role.frais ? `, ${euros(role.frais)} ${FRAIS[role.frais_statut ?? ''] ?? ''}` : ''}</span></li>
          <li><b>Le jour même</b><span>La liste des participants et les contacts d’urgence s’ouvrent dans votre espace : Moi, Espace bénévole, Mes missions. Vous n’avez rien à payer : vous accompagnez, vous n’êtes pas inscrit.</span></li>
        </ul>)}
      {ouvert ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {vehicule && <label className="coche"><input type="checkbox" checked={voiture} onChange={(e) => setVoiture(e.target.checked)} /><span>Je viens avec ma voiture</span></label>}
          {vehicule && voiture && (assurance
            ? <label className="coche"><input type="checkbox" checked={transport} onChange={(e) => setTransport(e.target.checked)} /><span>Je peux transporter des enfants (seulement ceux dont le parent a donné son accord)</span></label>
            : <p className="small muted" style={{ margin: 0 }}>Pour transporter des enfants, cochez d’abord l’assurance dans votre profil (« Modifier »).</p>)}
          <label className="champ"><span>Un mot (facultatif)</span><input className="input" maxLength={300} value={mot} onChange={(e) => setMot(e.target.value)} placeholder="Ex. je peux être là dès 9 h" /></label>
          <div className="fa-boutons fa-actions">
            <button className="btn sm" disabled={envoi} onClick={positionner}>{envoi ? 'Un instant…' : 'Je me positionne'}</button>
            <button className="btn o sm" disabled={envoi} onClick={() => setOuvert(false)}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="fa-boutons fa-actions">
          {!actif && <button className="btn sm" onClick={() => setOuvert(true)}>Je veux accompagner</button>}
          {actif && !confirmer && <button className="btn o sm" disabled={envoi} onClick={() => setConfirmer(true)}>Je me désiste</button>}
        </div>)}
      {confirmer && (
        <div className="panneau" role="alertdialog" aria-label="Confirmer le désistement" style={{ display: 'grid', gap: 8 }}>
          <p style={{ margin: 0 }}>{s.mon_statut === 'retenu' ? 'Vous êtes retenu : l’équipe compte sur vous. Elle sera prévenue tout de suite et cherchera quelqu’un d’autre.' : 'L’équipe sera prévenue.'} Vous désister ?</p>
          <div className="fa-boutons fa-actions">
            <button className="btn sm" disabled={envoi} onClick={desister}>{envoi ? 'Un instant…' : 'Oui, je me désiste'}</button>
            <button className="btn o sm" disabled={envoi} onClick={() => setConfirmer(false)}>Non, je reste</button>
          </div>
        </div>)}
      {err && <p className="erreur" role="alert">{err}</p>}
    </article>
  );
}

export default function Accompagner() {
  const sb = sbClient();
  const [profil, setProfil] = useState<Profil | null | undefined>(undefined);
  const [sorties, setSorties] = useState<Sortie[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [edition, setEdition] = useState(false);
  const charger = useCallback(async () => {
    const [a, b, c] = await Promise.all([sb.rpc('mon_profil_accompagnateur'), sb.rpc('sorties_a_accompagner'), sb.rpc('mes_roles_activites')]);
    setProfil((a.data as Profil) ?? null);
    setSorties((b.data as Sortie[]) ?? []);
    setRoles(c.error ? [] : ((c.data as Role[]) ?? []).filter((r) => r.role === 'accompagnateur'));
  }, [sb]);
  const miennes = sorties.filter((s) => s.mon_statut === 'retenu' || s.mon_statut === 'volontaire');
  const autres = sorties.filter((s) => !miennes.includes(s));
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
            {profil.permis ? ' · permis' : ''}{profil.vehicule ? ` · voiture${profil.places ? ` (${profil.places} places)` : ''}` : ''}{profil.bafa ? ' · BAFA' : ''}{profil.secourisme ? ' · premiers secours' : ''} · {profil.paiement === 'facture' ? 'en mission' : 'bénévole'}</p>
          <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => setEdition(true)}>Modifier</button>
        </div>
        {miennes.length > 0 && (
          <section className="es-pile" style={{ gap: 12 }} aria-labelledby="t-acc-miennes">
            <p className="es-lab" id="t-acc-miennes">Mes sorties</p>
            <div className="res-grille">{miennes.map((s) => <CarteSortie key={s.id} s={s} vehicule={profil.vehicule} assurance={!!profil.assurance_declaree_le} role={roles.find((r) => r.evenement_id === s.id)} recharger={charger} />)}</div>
          </section>)}
        {profil.actif && (
          <section className="es-pile" style={{ gap: 12 }} aria-labelledby="t-acc-sorties">
            <p className="es-lab" id="t-acc-sorties">Sorties qui cherchent des accompagnateurs</p>
            {!autres.length ? <p className="muted">Aucune pour le moment. Dès qu’une sortie a besoin de monde, elle apparaît ici et sur votre accueil.</p>
              : <div className="res-grille">{autres.map((s) => <CarteSortie key={s.id} s={s} vehicule={profil.vehicule} assurance={!!profil.assurance_declaree_le} recharger={charger} />)}</div>}
          </section>)}
      </>)}
    </div>
  );
}
