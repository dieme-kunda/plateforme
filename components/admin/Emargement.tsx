'use client';
// Feuille d'émargement : une séance, toutes les personnes (inscrits, accompagnants, enfants), présent / absent.
// Pour la visio comme sur place : le prof fait l'appel ; le scan des billets coche aussi la présence.
// Les retards et absences signalés par les inscrits apparaissent ici.
import { telCsv } from '@/lib/telephone';
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { datesDe, dateLongue, type R } from '@/components/activites/commun';
import { aujourdhui, exporterCsv, messageErreur, telNet, whatsapp, Chargement, telVu } from './outils';

export default function Emargement({ e }: { e: R }) {
  const sb = createClient();
  const dates = datesDe(e);
  const auj = new Date().toISOString().slice(0, 10);
  const defaut = dates.find((d) => d.slice(0, 10) >= auj) ?? dates[dates.length - 1] ?? '';
  const [seance, setSeance] = useState(defaut);
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    if (!seance) return;
    const { data, error } = await sb.rpc('feuille_emargement', { p_evenement: e.id, p_seance: seance });
    if (error) { setErr(messageErreur(error)); setL([]); return; }
    setErr(''); setL((data as R[]) ?? []);
  }, [sb, e.id, seance]);
  useEffect(() => { setL(null); charger(); }, [charger]);
  const marquer = async (x: R, present: boolean | null) => {
    setL((a) => (a ?? []).map((y) => (y.inscription_id === x.inscription_id && y.personne_id === x.personne_id ? { ...y, present } : y)));
    const { error } = await sb.rpc('marquer_presence', { p_evenement: e.id, p_seance: seance, p_inscription: x.inscription_id, p_personne: x.personne_id, p_present: present });
    if (error) { setErr(messageErreur(error)); charger(); }
  };
  const tous = async (present: boolean) => { for (const x of (l ?? []).filter((y) => y.present == null)) await marquer(x, present); };
  const liste = l ?? [];
  const presents = liste.filter((x) => x.present === true).length, absents = liste.filter((x) => x.present === false).length;
  const exporter = () => exporterCsv(`emargement-${e.slug}-${seance.slice(0, 10)}.csv`, ['Nom', 'Âge', 'Responsable', 'Téléphone', 'Présence', 'Signalé', 'Message'],
    liste.map((x) => [x.nom, x.age ?? '', x.responsable ?? '', telCsv(x.telephone), x.present === true ? 'présent' : x.present === false ? 'absent' : '', x.signalement === 'retard' ? 'retard' : x.signalement === 'absence' ? 'excusé' : '', x.message ?? '']));
  return (
    <section className="ad-pile em" aria-labelledby="t-em">
      <div className="ad-titre"><h2 id="t-em" className="ad-h2" style={{ margin: 0 }}>Feuille d’émargement</h2>
        <div className="act-actions">
          {liste.length > 0 && <button className="btn o sm" onClick={exporter}>Exporter (tableur)</button>}
          {liste.length > 0 && <button className="btn o sm" onClick={() => window.print()}>Imprimer</button>}
        </div></div>
      {dates.length > 1 && (
        <label className="champ"><span>Séance</span>
          <select className="input" value={seance} onChange={(x) => setSeance(x.target.value)} style={{ maxWidth: 360 }}>
            {dates.map((d) => <option key={d} value={d}>{dateLongue(d)}</option>)}</select></label>
      )}
      <p className="small muted" style={{ margin: 0 }}>{e.format === 'visio' ? 'Cours en visio : cochez les présents pendant l’appel.' : 'Sur place : scannez les billets (la présence se coche seule) ou cochez à la main. Les enfants n’ont pas de billet : cochez leur nom.'}</p>
      {err && <p className="erreur" role="alert">{err}</p>}
      {l === null ? <Chargement texte="Chargement de la liste" /> : !liste.length ? <p className="panneau muted" style={{ margin: 0 }}>Personne n’est inscrit pour le moment.</p> : (<>
        <p style={{ margin: 0 }}><b>{presents}</b> présent{presents > 1 ? 's' : ''} · <b>{absents}</b> absent{absents > 1 ? 's' : ''} · {liste.length - presents - absents} à cocher sur {liste.length}
          {liste.some((x) => x.present == null) && <> · <button className="lien" onClick={() => tous(false)}>Marquer les autres absents</button></>}</p>
        <ul className="em-liste">{liste.map((x) => {
          const wa = whatsapp(x.telephone);
          return (
            <li key={`${x.inscription_id}-${x.personne_id ?? 'i'}`} className={x.present === true ? 'present' : x.present === false ? 'absent' : ''}>
              <div className="em-qui">
                <b>{x.nom}{x.age != null ? ` · ${x.age} ans` : ''}</b>
                <span>{x.responsable ? `Parent : ${x.responsable}` : ''}{x.telephone ? <>{x.responsable ? ' · ' : ''}<a href={`tel:${telNet(x.telephone)}`}>{telVu(x.telephone)}</a>{wa && <> · <a href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a></>}</> : ''}</span>
                {x.signalement && <span className={`fin-pastille ${x.signalement === 'retard' ? 'att' : 'err'}`}>{x.signalement === 'retard' ? 'A prévenu : en retard' : 'A prévenu : absent'}{x.message ? ` · « ${x.message} »` : ''}</span>}
                {Number(x.prix ?? 0) > 0 && !x.paye && <span className="small muted">Pas encore payé</span>}
              </div>
              <div className="em-boutons" role="group" aria-label={`Présence de ${x.nom}`}>
                <button type="button" className={`btn sm ${x.present === true ? '' : 'o'}`} aria-pressed={x.present === true} onClick={() => marquer(x, x.present === true ? null : true)}>Présent</button>
                <button type="button" className={`btn sm ${x.present === false ? '' : 'o'}`} aria-pressed={x.present === false} onClick={() => marquer(x, x.present === false ? null : false)}>Absent</button>
              </div>
            </li>);
        })}</ul>
      </>)}
    </section>
  );
}
