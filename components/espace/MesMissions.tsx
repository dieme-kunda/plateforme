'use client';
// activites (P40, P41, P38) : « Mes missions » dans l'Espace bénévole. Ce que je fais pour la maison, en un seul endroit :
// les sorties que j'accompagne (feuille de route), les activités que j'anime (l'appel dans Ma journée), mes heures et mes frais.
// Les postes du forum ont leur propre bloc (« Mes postes », planning des bénévoles) : pas de doublon ici.
// Vocabulaire : « accompagnateur » pour les sorties ; « Mes heures et mes frais » pour ce que le back-office appelle Mon engagement.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import type { Acces } from './base';

type Role = { evenement_id: string; role: string; statut: string | null; rendez_vous: string | null; organisateur: string | null };
type Ev = { id: string; titre: string; debut: string };

export default function MesMissions({ acces }: { acces: Acces | null }) {
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [evs, setEvs] = useState<Record<string, Ev>>({});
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
      {sorties.length > 0 && (
        <ul className="es-a-faire">{sorties.map((r) => (
          <li key={r.evenement_id}><b>{evs[r.evenement_id].titre}</b>
            <span>{fmtDate(evs[r.evenement_id].debut, { weekday: 'long', day: 'numeric', month: 'long' })} · {r.statut === 'retenu' ? `vous accompagnez${r.rendez_vous ? ` · rendez-vous : ${r.rendez_vous}` : ''}` : 'proposé, l’équipe vous répond'}</span></li>))}
        </ul>)}
      {(animees.length > 0 || acces?.intervenant) && (
        <p style={{ margin: 0 }}>{animees.length
          ? <>Vous animez {animees.map((r) => evs[r.evenement_id]?.titre).filter(Boolean).join(', ') || 'une activité'}. Le jour de chaque séance, l’appel vous attend dans « Ma journée » ; vous y écrivez aussi le bilan du mois de chaque enfant.</>
          : <>Intervenant : quand l’organisatrice d’une activité vous désigne, ses séances et l’appel arrivent dans « Ma journée ».</>}</p>)}
      <div className="es-actions">
        <a className="btn" href="#accompagner">{sorties.length ? 'Ma feuille de route des sorties' : 'Accompagner des sorties'}</a>
        {(animees.length > 0 || acces?.intervenant) && <a className="btn o" href="/admin">Ma journée (l’appel)</a>}
        <a className="btn o" href="/admin#engagement">Mes heures et mes frais</a>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Accompagnateur : vous encadrez une sortie (permis, voiture, BAFA dans votre profil). Vos heures et vos frais (voiture au kilomètre, tickets) se déclarent et se suivent dans « Mes heures et mes frais ».</p>
    </section>
  );
}
