'use client';
// activites (P40, P41, P38) : « Mes missions » dans l'Espace bénévole. Ce que je fais pour la maison, en un seul endroit :
// les sorties que j'accompagne (feuille de route), les activités que j'anime (l'appel du jour, les bilans du mois), mes heures et mes frais.
// Les postes du forum ont leur propre bloc (« Mes postes », planning des bénévoles) : pas de doublon ici.
// Vocabulaire : « accompagnateur » pour les sorties ; « Mes heures et mes frais » pour ce que le back-office appelle Mon engagement.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import type { Acces } from './base';
import { FeuilleAppel, FeuilleBilans, useMesSeances, type Seance } from '@/components/bo/appel/MesSeances';

type Role = { evenement_id: string; role: string; statut: string | null; rendez_vous: string | null; organisateur: string | null };
type Ev = { id: string; titre: string; debut: string };

type Heure = { libelle: string; minutes: number; statut: string };
type Frais = { libelle: string; montant: number; statut: string };
const ETAT_HEURE: Record<string, string> = { a_valider: 'à valider', valide: 'validées', compte: 'comptées', refuse: 'refusées' };
const ETAT_FRAIS: Record<string, string> = { en_attente: 'à valider', ticket_demande: 'ticket demandé', valide: 'validé', rembourse: 'remboursé', refuse: 'refusé' };

export default function MesMissions({ acces, backOffice = true }: { acces: Acces | null; backOffice?: boolean }) {
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [evs, setEvs] = useState<Record<string, Ev>>({});
  // B1 : l'appel du jour et les bilans se font ICI (pas besoin d'un rôle au back-office)
  const { seances, animees: aBilans, recharger } = useMesSeances();
  const [appel, setAppel] = useState<Seance | null>(null);
  const [bilan, setBilan] = useState<{ id: string; titre: string } | null>(null);
  const duJour = seances.filter((x) => x.aujourdhui);
  const heure = (d: string) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).replace(':', ' h ');
  // B1 : sans accès au back-office, mes heures et mes frais se lisent ici (mon_engagement : chacun ne voit que les siens)
  const [eng, setEng] = useState<{ heures: Heure[]; frais: Frais[] } | null>(null);
  useEffect(() => {
    if (backOffice) return;
    createClient().rpc('mon_engagement', { p_mois: null }).then(({ data, error }) => {
      if (error || !data) return;
      const d = data as { pointage?: Heure[]; frais?: Frais[] };
      setEng({ heures: (d.pointage ?? []).slice(0, 6), frais: (d.frais ?? []).slice(0, 4) });
    }, () => {});
  }, [backOffice]);
  useEffect(() => {
    const sb = createClient();
    sb.rpc('mes_roles_activites').then(async ({ data, error }) => {
      const l = error ? [] : ((data as Role[]) ?? []).filter((r) => r.role === 'intervenant' || r.statut === 'retenu' || r.statut === 'volontaire');
      setRoles(l);
      if (!l.length) return;
      const { data: e } = await sb.from('evenements').select('id,titre,debut').in('id', l.map((r) => r.evenement_id));
      setEvs(Object.fromEntries(((e as Ev[]) ?? []).map((x) => [x.id, x])));
    }, () => setRoles([]));
  }, []);
  const sorties = (roles ?? []).filter((r) => r.role === 'accompagnateur' && evs[r.evenement_id] && +new Date(evs[r.evenement_id].debut) > Date.now() - 864e5);
  const animees = (roles ?? []).filter((r) => r.role === 'intervenant');
  return (
    <section className="panneau es-lignee" aria-labelledby="t-missions">
      <span className="es-lab" id="t-missions" style={{ margin: 0 }}>Mes missions</span>
      {duJour.map((x) => (
        <div key={`${x.evenement_id}-${x.seance}`} className="panneau" style={{ display: 'grid', gap: 8, borderColor: 'var(--bronze)' }}>
          <b>Aujourd’hui {heure(x.seance)} · {x.titre}</b>
          <span className="small">{x.appel_fait ? 'Appel fait : vous pouvez le corriger aujourd’hui.' : `${x.inscrits} inscrit${x.inscrits > 1 ? 's' : ''}. Touchez « Tous présents », puis les absents.`}</span>
          <button type="button" className="btn" style={{ justifySelf: 'start' }} onClick={() => setAppel(x)}>{x.appel_fait ? 'Revoir l’appel' : 'Faire l’appel'}</button>
        </div>))}
      {seances.filter((x) => !x.aujourdhui).length > 0 && (
        <p className="small" style={{ margin: 0 }}>Prochaines séances : {seances.filter((x) => !x.aujourdhui).slice(0, 3).map((x) => `${x.titre}, ${new Date(x.seance).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })} ${heure(x.seance)}`).join(' ; ')}. La liste et les contacts s’ouvrent le jour même.</p>)}
      {sorties.length > 0 && (
        <ul className="es-a-faire">{sorties.map((r) => (
          <li key={r.evenement_id}><b>{evs[r.evenement_id].titre}</b>
            <span>{fmtDate(evs[r.evenement_id].debut, { weekday: 'long', day: 'numeric', month: 'long' })} · {r.statut === 'retenu' ? `vous accompagnez${r.rendez_vous ? ` · rendez-vous : ${r.rendez_vous}` : ''}` : 'proposé, l’équipe vous répond'}</span></li>))}
        </ul>)}
      {(animees.length > 0 || acces?.intervenant) && (
        <p style={{ margin: 0 }}>{animees.length
          ? <>Vous animez {animees.map((r) => evs[r.evenement_id]?.titre).filter(Boolean).join(', ') || 'une activité'}. Le jour de chaque séance, l’appel apparaît ici, en haut de « Mes missions ».</>
          : <>Intervenant : quand l’organisatrice d’une activité vous désigne, ses séances et l’appel apparaissent ici.</>}</p>)}
      {aBilans.length > 0 && <div className="es-actions">{aBilans.map((x) => <button key={x.id} type="button" className="btn o" onClick={() => setBilan(x)}>Bilans du mois : {x.titre}</button>)}</div>}
      <div className="es-actions">
        <a className="btn" href="#accompagner">{sorties.length ? 'Ma feuille de route des sorties' : 'Accompagner des sorties'}</a>
        {backOffice && <a className="btn o" href="/admin#engagement">Mes heures et mes frais</a>}
      </div>
      {!backOffice && eng && (eng.heures.length > 0 || eng.frais.length > 0) && (
        <ul className="es-a-faire" aria-label="Mes heures et mes frais">
          {eng.heures.map((h, i) => <li key={`h${i}`}><b>{h.libelle}</b><span className="muted">{Math.round(h.minutes / 6) / 10} h · {ETAT_HEURE[h.statut] ?? h.statut}</span></li>)}
          {eng.frais.map((f, i) => <li key={`f${i}`}><b>{f.libelle}</b><span className="muted">{Number(f.montant).toFixed(2).replace('.', ',')} € · {ETAT_FRAIS[f.statut] ?? f.statut}</span></li>)}
        </ul>)}
      {!backOffice && <p className="small muted" style={{ margin: 0 }}>Vos séances s’ajoutent toutes seules à vos heures quand vous faites l’appel ; la voiture au kilomètre est fixée par l’organisatrice de la sortie. Un ticket (parking, péage) : donnez-le à l’organisatrice.</p>}
      <p className="small muted" style={{ margin: 0 }}>Accompagnateur : vous encadrez une sortie (permis, voiture, BAFA dans votre profil). Vos heures et vos frais (voiture au kilomètre, tickets) se déclarent et se suivent dans « Mes heures et mes frais ».</p>
      <FeuilleAppel s={appel} fermer={() => setAppel(null)} apres={recharger} />
      <FeuilleBilans activite={bilan} fermer={() => setBilan(null)} />
    </section>
  );
}
