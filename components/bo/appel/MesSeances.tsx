'use client';
// activites (vague 7, P38/P39/P18/P41) : Ma journée de l'intervenant et de l'accompagnateur retenu.
// Utilisé dans Ma journée (back-office) ET dans l'espace membre (Espace bénévole → Mes missions) : un intervenant ou un
// accompagnateur sans rôle au back-office fait l'appel depuis son espace (vérification B1).
// - Carte « Faire l'appel » le jour de la séance : « Tous présents », puis on touche les absents, puis « Valider l'appel ».
//   À la validation, le parent d'un enfant absent est prévenu (sauf absence prévenue ; jamais la nuit : heures calmes),
//   et la séance de l'intervenant s'ajoute à Mon engagement (à valider).
// - La liste du jour : prénom, âge, parent et son téléphone, contact d'urgence, personne autorisée à reprendre l'enfant.
//   Elle ne s'ouvre que le jour de la séance (contrôle en base : feuille_emargement, _peut_appel).
// - « Bilans du mois » : trois lignes courtes par enfant, écrites par l'intervenant, lues par le parent (Suivi de mes proches).
// RPC : mes_seances_a_animer, mes_roles_activites, feuille_emargement, accompagnateurs_du_jour, pointer_accompagnateur,
//       valider_appel, bilans_a_ecrire, ecrire_bilan_mois. Sans ces fonctions en base : rien ne s'affiche.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { messageBase } from '@/lib/bo/api';
import { toast } from '@/components/Toast';
import CarteAction from '@/components/bo/commun/CarteAction';
import Feuille from '@/components/bo/commun/Feuille';
import { telNet, telVu } from '@/components/admin/outils';
import '@/components/bo/commun/commun.css';
import './appel.css';

export type Seance = { evenement_id: string; slug: string; titre: string; type: string; format: string; seance: string; fin: string | null;
  lieu: string | null; role: 'intervenant' | 'accompagnateur'; inscrits: number; appel_fait: boolean; aujourdhui: boolean };
type Ligne = { inscription_id: string; personne_id: string | null; nom: string; age: number | null; responsable: string | null; telephone: string | null;
  enfant: boolean; present: boolean | null; signalement: string | null; message: string | null; urgence: string | null; urgence_tel: string | null; reprise: string | null; transport_ok: boolean | null };
type Adulte = { profil_id: string; nom: string; telephone: string | null; transporte_enfants: boolean; present: boolean | null };
type Role = { evenement_id: string; role: string; statut: string | null };
type Bilan = { personne_id: string; prenom: string; age: number | null; seances: number; presents: number; absents: number;
  presence: string | null; progres: string | null; conseil: string | null; ecrit_le: string | null };

const heure = (d: string) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).replace(':', ' h ');
const jour = (d: string) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
const moisDe = (decalage = 0) => { const n = new Date(); const d = new Date(n.getFullYear(), n.getMonth() + decalage, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
const nomMois = (m: string) => new Date(`${m}T12:00:00`).toLocaleDateString('fr-FR', { month: 'long' });

/** Les séances des 7 prochains jours (intervenant ou accompagnateur retenu) et les activités que j'anime. */
export function useMesSeances() {
  const [seances, setSeances] = useState<Seance[]>([]);
  const [animees, setAnimees] = useState<{ id: string; titre: string }[]>([]);
  const charger = useCallback(async () => {
    const sb = createClient();
    const [a, b] = await Promise.all([sb.rpc('mes_seances_a_animer'), sb.rpc('mes_roles_activites')]);
    const l = a.error ? [] : ((a.data as Seance[]) ?? []);
    setSeances(l);
    const roles = b.error ? [] : ((b.data as Role[]) ?? []).filter((r) => r.role === 'intervenant');
    const titres = new Map(l.map((s) => [s.evenement_id, s.titre]));
    if (roles.some((r) => !titres.has(r.evenement_id))) {
      const { data } = await sb.from('evenements').select('id,titre').in('id', roles.map((r) => r.evenement_id));
      ((data as { id: string; titre: string }[]) ?? []).forEach((e) => titres.set(e.id, e.titre));
    }
    setAnimees(roles.map((r) => ({ id: r.evenement_id, titre: titres.get(r.evenement_id) ?? 'Activité' })));
  }, []);
  useEffect(() => { charger().catch(() => undefined); }, [charger]);
  return { seances, animees, recharger: charger };
}

/** Les cartes du jour (une par séance), pour Ma journée. */
export function CartesSeances({ seances, depart, recharger }: { seances: Seance[]; depart: number; recharger: () => void }) {
  const [ouverte, setOuverte] = useState<Seance | null>(null);
  const duJour = seances.filter((s) => s.aujourdhui);
  if (!duJour.length) return null;
  return (
    <section className="bo-j-groupe" aria-labelledby="bo-j-appel">
      <h2 id="bo-j-appel" className="bo-j-groupe-t">Vos séances aujourd’hui <span className="bo-j-compte neutre">{duJour.length}</span>
        <small>l’appel, puis les parents sont prévenus des absences</small></h2>
      <div className="bo-j-cartes">
        {duJour.map((s, i) => (
          <CarteAction key={`${s.evenement_id}-${s.seance}`} type="rdv" motType={s.role === 'intervenant' ? 'Vous animez' : 'Vous accompagnez'} numero={depart + i + 1}
            precision={[heure(s.seance), s.lieu].filter(Boolean).join(', ')}
            titre={s.appel_fait ? `Appel fait : ${s.titre}` : `Faire l’appel : ${s.titre}`}
            texte={s.appel_fait ? 'Vous pouvez encore le corriger aujourd’hui.' : `${s.inscrits} inscrit${s.inscrits > 1 ? 's' : ''}. Touchez « Tous présents », puis les absents.`}
            action={{ mot: s.appel_fait ? 'Revoir l’appel' : 'Faire l’appel', icone: 'coche', principale: !s.appel_fait, onClick: () => setOuverte(s) }} />))}
      </div>
      <FeuilleAppel s={ouverte} fermer={() => setOuverte(null)} apres={recharger} />
    </section>
  );
}

/** « Plus tard » : les prochaines séances, et les bilans du mois des activités que j'anime. */
export function EncartSeances({ seances, animees }: { seances: Seance[]; animees: { id: string; titre: string }[] }) {
  const [bilan, setBilan] = useState<{ id: string; titre: string } | null>(null);
  const aVenir = seances.filter((s) => !s.aujourdhui).slice(0, 4);
  if (!aVenir.length && !animees.length) return null;
  return (
    <section className="bo-j-encart ap-encart" aria-labelledby="bo-j-seances">
      <h2 id="bo-j-seances">Vos séances</h2>
      {aVenir.length > 0 && <ul className="ap-prochaines">{aVenir.map((s) => (
        <li key={`${s.evenement_id}-${s.seance}`}><b>{s.titre}</b><span>{jour(s.seance)}, {heure(s.seance)}{s.role === 'accompagnateur' ? ' · vous accompagnez' : ''}</span></li>))}
      </ul>}
      {aVenir.length > 0 && <p className="bo-meta">La liste des enfants et les contacts s’ouvrent le jour de la séance.</p>}
      {animees.map((a) => (
        <button key={a.id} type="button" className="bo-btn contour ap-bilan-btn" onClick={() => setBilan(a)}>Bilans de {nomMois(moisDe())} : {a.titre}</button>))}
      <FeuilleBilans activite={bilan} fermer={() => setBilan(null)} />
    </section>
  );
}

export function FeuilleAppel({ s, fermer, apres }: { s: Seance | null; fermer: () => void; apres: () => void }) {
  const [l, setL] = useState<Ligne[] | null>(null);
  const [adultes, setAdultes] = useState<Adulte[]>([]);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    if (!s) { setL(null); setAdultes([]); setErr(''); return; }
    const sb = createClient();
    sb.rpc('feuille_emargement', { p_evenement: s.evenement_id, p_seance: s.seance }).then(({ data, error }) => {
      if (error) { setErr(messageBase(error)); setL([]); return; }
      setL((data as Ligne[]) ?? []);
    });
    sb.rpc('accompagnateurs_du_jour', { p_ev: s.evenement_id, p_seance: s.seance }).then(({ data, error }) => setAdultes(error ? [] : ((data as Adulte[]) ?? [])));
  }, [s]);
  if (!s) return null;
  const liste = l ?? [];
  const cle = (x: Ligne) => `${x.inscription_id}-${x.personne_id ?? 'i'}`;
  const poser = (x: Ligne, present: boolean | null) => setL((a) => (a ?? []).map((y) => (cle(y) === cle(x) ? { ...y, present } : y)));
  const tousPresents = () => setL((a) => (a ?? []).map((y) => (y.present == null ? { ...y, present: y.signalement === 'absence' ? false : true } : y)));
  const reste = liste.filter((x) => x.present == null).length;
  const presents = liste.filter((x) => x.present === true).length;
  const pointer = async (a: Adulte, present: boolean) => {
    setAdultes((z) => z.map((y) => (y.profil_id === a.profil_id ? { ...y, present } : y)));
    const { error } = await createClient().rpc('pointer_accompagnateur', { p_ev: s.evenement_id, p_seance: s.seance, p_profil: a.profil_id, p_present: present });
    if (error) setErr(messageBase(error));
  };
  const valider = async () => {
    if (reste > 0) { setErr(`Il reste ${reste} personne${reste > 1 ? 's' : ''} à cocher. Touchez « Tous présents » puis les absents.`); return; }
    setErr(''); setEnvoi(true);
    const lignes = liste.map((x) => ({ inscription_id: x.inscription_id, personne_id: x.personne_id, present: x.present }));
    const { data, error } = await createClient().rpc('valider_appel', { p_ev: s.evenement_id, p_seance: s.seance, p_lignes: lignes });
    setEnvoi(false);
    if (error) { setErr(messageBase(error)); return; }
    const r = (data ?? {}) as { presents?: number; absents?: number; parents_prevenus?: number };
    toast(`Appel enregistré : ${r.presents ?? 0} présent${(r.presents ?? 0) > 1 ? 's' : ''}, ${r.absents ?? 0} absent${(r.absents ?? 0) > 1 ? 's' : ''}.`
      + ((r.parents_prevenus ?? 0) > 0 ? ` ${r.parents_prevenus} famille${(r.parents_prevenus ?? 0) > 1 ? 's' : ''} prévenue${(r.parents_prevenus ?? 0) > 1 ? 's' : ''} de l’absence.` : ''));
    fermer(); apres();
  };
  return (
    <Feuille titre={`Appel : ${s.titre}`} sousTitre={`${jour(s.seance)}, ${heure(s.seance)}${s.lieu ? ` · ${s.lieu}` : ''}`} ouverte={!!s} fermer={fermer} large
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Fermer</button>,
        <button key="v" type="button" className="bo-btn" disabled={envoi || l === null || !liste.length} onClick={valider}>{envoi ? 'Un instant…' : 'Valider l’appel'}</button>]}>
      {l === null ? <p className="bo-meta" role="status">Chargement de la liste…</p> : !liste.length ? <p className="bo-meta">{err || 'Personne n’est inscrit à cette séance.'}</p> : (<>
        <div className="ap-tete">
          <p><b>{presents}</b> présent{presents > 1 ? 's' : ''} sur {liste.length}{reste ? ` · ${reste} à cocher` : ''}</p>
          {reste > 0 && <button type="button" className="bo-btn" onClick={tousPresents}>Tous présents</button>}
        </div>
        <p className="bo-meta">À la validation, le parent d’un enfant absent est prévenu (sauf s’il vous a prévenu). Ces contacts ne servent que pour cette séance.</p>
        <ul className="ap-liste">{liste.map((x) => (
          <li key={cle(x)} className={x.present === true ? 'present' : x.present === false ? 'absent' : ''}>
            <div className="ap-qui">
              <b>{x.nom}{x.age != null ? `, ${x.age} ans` : ''}</b>
              {(x.responsable || x.telephone) && <span>{x.responsable ? `Parent : ${x.responsable}` : 'Téléphone'}{x.telephone && <> · <a href={`tel:${telNet(x.telephone)}`}>{telVu(x.telephone)}</a></>}</span>}
              {x.reprise && <span>Peut reprendre l’enfant : {x.reprise}</span>}
              {(x.urgence || x.urgence_tel) && <span>Urgence : {x.urgence ?? ''}{x.urgence_tel && <> · <a href={`tel:${telNet(x.urgence_tel)}`}>{telVu(x.urgence_tel)}</a></>}</span>}
              {x.enfant && s.type === 'sortie' && <span>{x.transport_ok ? 'Voiture d’un accompagnateur : accord du parent' : 'Pas d’accord du parent pour la voiture'}</span>}
              {x.signalement && <span className="ap-signal">{x.signalement === 'retard' ? 'A prévenu : en retard' : 'A prévenu : absent'}{x.message ? ` · « ${x.message} »` : ''}</span>}
            </div>
            <div className="ap-boutons" role="group" aria-label={`Présence de ${x.nom}`}>
              <button type="button" className={`bo-btn petit${x.present === true ? '' : ' contour'}`} aria-pressed={x.present === true} onClick={() => poser(x, x.present === true ? null : true)}>Présent</button>
              <button type="button" className={`bo-btn petit${x.present === false ? '' : ' contour'}`} aria-pressed={x.present === false} onClick={() => poser(x, x.present === false ? null : false)}>Absent</button>
            </div>
          </li>))}
        </ul>
      </>)}
      {adultes.length > 0 && (
        <section className="ap-adultes" aria-label="Accompagnateurs">
          <h3>Accompagnateurs ({adultes.filter((a) => a.present).length} présent{adultes.filter((a) => a.present).length > 1 ? 's' : ''} sur {adultes.length})</h3>
          <ul className="ap-liste">{adultes.map((a) => (
            <li key={a.profil_id} className={a.present ? 'present' : ''}>
              <div className="ap-qui"><b>{a.nom}</b><span>{a.transporte_enfants ? 'Transporte des enfants' : 'Sans transport d’enfants'}{a.telephone && <> · <a href={`tel:${telNet(a.telephone)}`}>{telVu(a.telephone)}</a></>}</span></div>
              <div className="ap-boutons"><button type="button" className={`bo-btn petit${a.present ? '' : ' contour'}`} aria-pressed={!!a.present} onClick={() => pointer(a, !a.present)}>Présent</button></div>
            </li>))}
          </ul>
        </section>)}
      {err && liste.length > 0 && <p className="cg-erreur" role="alert">{err}</p>}
    </Feuille>
  );
}

export function FeuilleBilans({ activite, fermer }: { activite: { id: string; titre: string } | null; fermer: () => void }) {
  const [mois, setMois] = useState(moisDe());
  const [l, setL] = useState<Bilan[] | null>(null);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    if (!activite) return;
    const { data, error } = await createClient().rpc('bilans_a_ecrire', { p_ev: activite.id, p_mois: mois });
    if (error) { setErr(messageBase(error)); setL([]); return; }
    setErr(''); setL((data as Bilan[]) ?? []);
  }, [activite, mois]);
  useEffect(() => { setL(null); charger(); }, [charger]);
  if (!activite) return null;
  return (
    <Feuille titre={`Bilans de ${nomMois(mois)}`} sousTitre={activite.titre} ouverte={!!activite} fermer={fermer} large
      pied={<button type="button" className="bo-btn contour" onClick={fermer}>Fermer</button>}>
      <div className="ap-mois" role="group" aria-label="Mois">
        {[0, -1].map((d) => <button key={d} type="button" className={`bo-btn petit${mois === moisDe(d) ? '' : ' contour'}`} aria-pressed={mois === moisDe(d)} onClick={() => setMois(moisDe(d))}>{nomMois(moisDe(d))}</button>)}
      </div>
      <p className="bo-meta">Trois lignes courtes par enfant, écrites par vous. Le parent les lit dans « Suivi de mes proches ».</p>
      {err && <p className="cg-erreur" role="alert">{err}</p>}
      {l === null ? <p className="bo-meta" role="status">Chargement…</p> : !l.length ? <p className="bo-meta">Aucun enfant inscrit.</p>
        : l.map((b) => <UnBilan key={`${b.personne_id}-${mois}`} activite={activite.id} mois={mois} b={b} fait={charger} />)}
    </Feuille>
  );
}

function UnBilan({ activite, mois, b, fait }: { activite: string; mois: string; b: Bilan; fait: () => void }) {
  const auto = b.seances ? `${b.presents} présence${b.presents > 1 ? 's' : ''} sur ${b.seances} séance${b.seances > 1 ? 's' : ''}` : '';
  const [presence, setPresence] = useState(b.presence ?? auto);
  const [progres, setProgres] = useState(b.progres ?? '');
  const [conseil, setConseil] = useState(b.conseil ?? '');
  const [etat, setEtat] = useState('');
  const enregistrer = async () => {
    setEtat('…');
    const { error } = await createClient().rpc('ecrire_bilan_mois', { p_ev: activite, p_personne: b.personne_id, p_mois: mois,
      p_presence: presence, p_progres: progres, p_conseil: conseil });
    if (error) { setEtat(messageBase(error)); return; }
    setEtat(b.ecrit_le ? 'Bilan mis à jour.' : 'Bilan envoyé au parent.'); fait();
  };
  return (
    <fieldset className="ap-bilan">
      <legend><b>{b.prenom}</b>{b.age != null ? `, ${b.age} ans` : ''}{b.ecrit_le ? ' · écrit' : ''}</legend>
      <label className="champ"><span>Présence</span><input className="input" maxLength={200} value={presence} onChange={(e) => setPresence(e.target.value)} /></label>
      <label className="champ"><span>Progrès</span><input className="input" maxLength={300} value={progres} onChange={(e) => setProgres(e.target.value)} placeholder="Ex. les fractions vont mieux" /></label>
      <label className="champ"><span>Conseil pour la maison</span><input className="input" maxLength={300} value={conseil} onChange={(e) => setConseil(e.target.value)} placeholder="Ex. revoir les tables de 7" /></label>
      <div className="ap-bilan-pied"><button type="button" className="bo-btn petit" onClick={enregistrer}>{b.ecrit_le ? 'Mettre à jour' : 'Envoyer au parent'}</button>{etat && <span role="status">{etat}</span>}</div>
    </fieldset>
  );
}
