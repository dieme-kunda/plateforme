'use client';
/** Calendrier du deuil (back-office) : chaque date alimente l'avis et l'agenda des membres concernés ; après la diffusion,
 *  un changement envoie une mise à jour (dans les 48 heures : elle passe aussi la nuit). */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { Ico } from '@/components/admin/outils';
import { NATURES, quandFr } from '@/lib/deuil';
import { msg, type R } from './commun';

export default function Calendrier({ dossier, recharger }: { dossier: R; recharger: () => void }) {
  const inh = dossier.dossier?.inhumation as string | null;
  const dates = (dossier.dates as R[]) ?? [];
  const natures = NATURES.filter(([k]) => !(k === 'inhumation' && inh === 'pays') && !((k === 'depart_corps' || k === 'arrivee_pays') && inh === 'ici'));
  const diffuse = dossier.avis?.statut === 'diffuse';
  return (
    <section className="ad-pile" aria-labelledby="dl-cal-t">
      <h2 id="dl-cal-t" className="ad-h2"><Ico n="calendrier" /> Calendrier du deuil</h2>
      <p className="small">{diffuse ? 'L’avis est diffusé : un changement de date ou de lieu envoie une mise à jour aux membres. Dans les 48 heures, elle passe aussi la nuit.' : 'Ces dates remplissent l’avis. Elles iront dans l’agenda de la famille, de l’équipe et de ceux qui diront « Je serai présent ».'}</p>
      <div className="dl-dates">
        {natures.map(([k, l]) => <CarteDate key={k} nature={k} libelle={l} x={dates.find((d) => d.nature === k) ?? {}} dossier={dossier.id} fait={recharger} />)}
      </div>
    </section>
  );
}

function CarteDate({ nature, libelle, x, dossier, fait }: { nature: string; libelle: string; x: R; dossier: string; fait: () => void }) {
  const sb = createClient();
  const init = { jour: x.jour ?? '', jour_fin: x.jour_fin ?? '', heure: x.heure ?? '', horaires: x.horaires ?? '', lieu: x.lieu ?? '', adresse: x.adresse ?? '', ville: x.ville ?? '' };
  const [f, setF] = useState<R>(init);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const change = JSON.stringify(f) !== JSON.stringify(init);
  const id = `dl-d-${nature}`;
  const enregistrer = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('deuil_modifier_date', { p_dossier: dossier, p_nature: nature, p: f });
    setEnvoi(false);
    if (error) { setErr(msg(error)); return; }
    toast(`${libelle} : enregistré.`); fait();
  };
  const champ = (k: string, l: string, type = 'text', large = false) => (
    <label className={`champ${large ? ' large' : ''}`}><span>{l}</span>
      <input className="input" type={type} value={type === 'time' ? String(f[k]).slice(0, 5) : f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} maxLength={200} /></label>
  );
  return (
    <form className="panneau dl-date" aria-labelledby={id} onSubmit={(e) => { e.preventDefault(); enregistrer(); }}>
      <h3 id={id} className="dl-date-t">{libelle}</h3>
      <p className="small dl-date-resume">{x.jour ? <><b>{quandFr(x)}</b>{x.lieu ? ` · ${x.lieu}` : ''}{x.presents ? ` · ${x.presents} présent${x.presents > 1 ? 's' : ''} annoncé${x.presents > 1 ? 's' : ''}` : ''}</> : x.lieu ? <>Proposé : <b>{x.lieu}</b>, date à fixer</> : 'Pas encore fixé.'}</p>
      <div className="dl-date-champs">
        {champ('lieu', nature === 'recueillement' ? 'Lieu (maison ou salle)' : nature === 'quarante' ? 'Salle ou foyer' : 'Lieu', 'text', true)}
        {champ('adresse', 'Adresse', 'text', true)}
        {champ('ville', 'Ville')}
        {champ('jour', nature === 'recueillement' ? 'À partir du' : 'Jour', 'date')}
        {nature === 'recueillement' && champ('jour_fin', 'Jusqu’au', 'date')}
        {nature !== 'recueillement' && champ('heure', 'Heure', 'time')}
        {champ('horaires', nature === 'recueillement' ? 'Horaires (ex. chaque soir dès 18 h)' : 'Précision', 'text', true)}
      </div>
      {err && <p className="erreur" role="alert">{err}</p>}
      <button className="btn sm" disabled={!change || envoi}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
    </form>
  );
}
