'use client';
/** Planning des bénévoles par événement (bureau_releve, P76).
 *  - Espace bénévole : « Mes créneaux » (poste, horaire, fiche de poste dès l'affectation, équipe, canal) et « Postes à pourvoir »
 *    (« Je prends ce créneau », avec un récapitulatif avant de confirmer).
 *  - Back-office (#planning/<événement>) : l'organisation prépare les postes et créneaux, affecte, désigne le responsable d'équipe,
 *    et imprime la liste du jour.
 *  La base décide de tout (planning_benevoles, prendre_creneau, affecter_benevole…) et dit pourquoi elle refuse. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { messageErreur } from '@/components/famille/commun';
import { fmtDate } from '@/lib/donnees';
import { confirmer } from '@/components/Confirmer';
import './planning.css';

type R = Record<string, any>;
const jour = (d?: string) => (d ? fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }) : '');
const absente = (e: any) => e?.code === 'PGRST202' || e?.code === '42883';
const lienCanal = (id?: string | null) => (id ? `/espace#messages/${encodeURIComponent(id)}` : null);

/* ======================================================================= Espace bénévole */
export function MesCreneaux({ changement }: { changement?: number }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [quitte, setQuitte] = useState<string | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_creneaux');
    if (error) { setL([]); if (!absente(error)) setErr(messageErreur(error)); return; }
    setL((data as R[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger, changement]);
  const quitter = async (c: R) => {
    setErr('');
    const { error } = await sb.rpc('quitter_creneau', { p_creneau: c.creneau_id });
    setQuitte(null);
    if (error) return setErr(messageErreur(error));
    await charger();
  };
  if (!l || !l.length) return err ? <p className="erreur" role="alert">{err}</p> : null;
  return (
    <section className="panneau es-lignee pl-mes" aria-labelledby="t-mes-creneaux">
      <span className="es-lab" style={{ margin: 0 }} id="t-mes-creneaux">Mes postes</span>
      {l.map((c) => (
        <article key={c.creneau_id} className="pl-fiche">
          <p className="pl-fiche-tete"><b>{c.poste}</b> · {c.horaire}</p>
          <p className="small" style={{ margin: 0 }}>{c.evenement}, {jour(c.debut)}{c.lieu ? ` · ${c.lieu}` : ''}</p>
          {c.avec?.length > 0 && <p style={{ margin: 0 }}>Avec {c.avec.join(', ')}.</p>}
          {c.chef && <p style={{ margin: 0 }}>Chef de poste : <b>{c.chef}</b>.</p>}
          <details open>
            <summary className="lab">Ma fiche de poste</summary>
            {c.rendez_vous && <p style={{ margin: '6px 0 0' }}><b>Rendez-vous :</b> {c.rendez_vous}, un quart d’heure avant.</p>}
            {c.consignes ? <p style={{ margin: '6px 0 0', whiteSpace: 'pre-line' }}>{c.consignes}</p> : <p className="muted" style={{ margin: '6px 0 0' }}>Les consignes arrivent ici dès que l’organisation les écrit.</p>}
            <p className="small muted" style={{ margin: '6px 0 0' }}>La veille, vous recevez un rappel avec votre poste et votre horaire.</p>
          </details>
          <div className="pl-actions">
            {lienCanal(c.canal_id) && <a className="btn o sm" href={lienCanal(c.canal_id)!}>Écrire à l’équipe</a>}
            {quitte === c.creneau_id
              ? <><span className="small">Vous libérez ce créneau : l’organisation sera prévenue.</span>
                  <button className="btn sm" onClick={() => quitter(c)}>Oui, je ne peux plus venir</button>
                  <button className="lien" onClick={() => setQuitte(null)}>Garder mon poste</button></>
              : <button className="lien" onClick={() => setQuitte(c.creneau_id)}>Je ne peux plus venir</button>}
          </div>
        </article>
      ))}
      {err && <p className="erreur" role="alert">{err}</p>}
    </section>
  );
}

/** Les événements qui cherchent des bénévoles, et leurs créneaux libres. */
export function PostesAPourvoir({ fait }: { fait?: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [evs, setEvs] = useState<R[] | null>(null);
  const [ouvert, setOuvert] = useState<string>('');
  useEffect(() => {
    sb.rpc('evenements_a_staffer').then(({ data }) => {
      const l = (data as R[]) ?? [];
      setEvs(l);
      if (l.length === 1) setOuvert(l[0].id);
    });
  }, [sb]);
  if (!evs || !evs.length) return null;
  return (
    <section className="panneau es-lignee" aria-labelledby="t-postes">
      <span className="es-lab" style={{ margin: 0 }} id="t-postes">Postes à pourvoir</span>
      <p style={{ margin: 0 }}>Choisissez un poste et un horaire : votre fiche de poste s’affiche aussitôt, et l’équipe vous retrouve dans son canal.</p>
      {evs.map((e) => (
        <div key={e.id} className="pl-ev">
          <button type="button" className="pl-ev-tete" aria-expanded={ouvert === e.id} onClick={() => setOuvert(ouvert === e.id ? '' : e.id)}>
            <b>{e.titre}</b><span>{jour(e.debut)} · {Math.max(0, e.places - e.pris)} place{e.places - e.pris > 1 ? 's' : ''} libre{e.places - e.pris > 1 ? 's' : ''}</span>
          </button>
          {ouvert === e.id && <PlanningBenevole ev={e.id} fait={fait} />}
        </div>
      ))}
    </section>
  );
}

function PlanningBenevole({ ev, fait }: { ev: string; fait?: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [pl, setPl] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [choix, setChoix] = useState<{ poste: R; c: R } | null>(null);
  const [ok, setOk] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('planning_benevoles', { p_ev: ev });
    if (error) return setErr(messageErreur(error));
    setPl(data as R);
  }, [sb, ev]);
  useEffect(() => { charger(); }, [charger]);
  const prendre = async () => {
    if (!choix) return;
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('prendre_creneau', { p_creneau: choix.c.id });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    setOk(`C’est noté : ${(data as R)?.poste} · ${(data as R)?.horaire}. Votre fiche de poste est en haut de cette page.`);
    setChoix(null);
    await charger(); fait?.();
  };
  if (!pl) return err ? <p className="erreur" role="alert">{err}</p> : <p className="muted">Chargement du planning…</p>;
  return (
    <div className="pl-postes">
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {(pl.postes as R[]).map((o) => (
        <div key={o.id} className="pl-poste">
          <p style={{ margin: 0 }}><b>{o.libelle}</b>{o.chef ? <span className="muted"> · chef de poste {o.chef}</span> : null}</p>
          {!o.prise_libre && <p className="small muted" style={{ margin: 0 }}>Poste confié par l’organisation : proposez-vous dans le canal de l’équipe.</p>}
          <ul className="pl-creneaux">
            {(o.creneaux as R[]).map((c) => {
              const libres = c.places - c.pris;
              return (
                <li key={c.id} className={c.moi ? 'moi' : libres <= 0 ? 'complet' : ''}>
                  <span><b>{c.horaire}</b> <span className="small">{c.moi ? 'Votre créneau' : libres > 0 ? `${libres} place${libres > 1 ? 's' : ''}` : 'Complet'}</span></span>
                  {c.moi && c.equipe?.length > 0 && <span className="small">avec {(c.equipe as R[]).map((x) => x.nom).join(', ')}</span>}
                  {!c.moi && libres > 0 && o.prise_libre && <button className="btn sm" onClick={() => { setOk(''); setErr(''); setChoix({ poste: o, c }); }}>Je prends ce créneau</button>}
                </li>);
            })}
          </ul>
        </div>
      ))}
      {choix && (
        <div className="pl-confirmer" role="dialog" aria-labelledby="t-pl-conf">
          <p id="t-pl-conf" style={{ margin: 0 }}><b>{choix.poste.libelle}</b> · {choix.c.horaire}, {jour(choix.c.debut)}</p>
          {choix.poste.rendez_vous && <p className="small" style={{ margin: 0 }}>Rendez-vous : {choix.poste.rendez_vous}.</p>}
          <p className="small" style={{ margin: 0 }}>Vous vous engagez à être là. Si vous ne pouvez plus venir, libérez le créneau depuis cette page : l’équipe sera prévenue.</p>
          <div className="pl-actions">
            <button className="btn" disabled={envoi} onClick={prendre}>{envoi ? 'Enregistrement…' : 'Je confirme'}</button>
            <button className="lien" onClick={() => setChoix(null)}>Annuler</button>
          </div>
        </div>
      )}
      {err && <p className="erreur" role="alert">{err}</p>}
    </div>
  );
}

/* ======================================================================= Back-office : l'organisation */
export function PlanningOrganisation({ evDepart }: { evDepart?: string }) {
  const sb = useMemo(() => createClient(), []);
  const [evs, setEvs] = useState<R[]>([]);
  const [ev, setEv] = useState(evDepart ?? '');
  const [pl, setPl] = useState<R | null>(null);
  const [dispo, setDispo] = useState<R[]>([]);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const [affecter, setAffecter] = useState<R | null>(null); // créneau
  const [q, setQ] = useState('');
  const [jourJ, setJourJ] = useState<R[] | null>(null);
  const [nouveau, setNouveau] = useState<R | null>(null);   // poste en édition
  const [creneau, setCreneau] = useState<R | null>(null);   // { poste, debut, fin, places }

  useEffect(() => {
    sb.from('evenements').select('id,titre,debut,fin,public').eq('statut', 'publie').gte('debut', new Date(Date.now() - 86400e3).toISOString())
      .order('debut').limit(30).then(({ data }) => {
        const l = (data as R[]) ?? [];
        setEvs(l);
        if (!ev && l.length) setEv((l.find((e) => /forum/i.test(e.titre)) ?? l.find((e) => e.public) ?? l[0]).id);
      });
  }, [sb]); // eslint-disable-line react-hooks/exhaustive-deps
  const charger = useCallback(async () => {
    if (!ev) return;
    const [{ data, error }, d] = await Promise.all([sb.rpc('planning_benevoles', { p_ev: ev }), sb.rpc('benevoles_disponibles', { p_ev: ev })]);
    if (error) { setErr(messageErreur(error)); setPl(null); return; }
    setErr(''); setPl(data as R); setDispo((d.data as R[]) ?? []);
  }, [sb, ev]);
  useEffect(() => { setPl(null); setJourJ(null); charger(); }, [charger]);
  const faire = async (p: PromiseLike<{ error: any; data?: any }>, ok: string) => {
    setErr(''); setMsg('');
    const { error } = await p;
    if (error) { setErr(messageErreur(error)); return false; }
    setMsg(ok); await charger(); return true;
  };
  const evActuel = evs.find((e) => e.id === ev);
  const dateEv = evActuel ? new Date(evActuel.debut) : null;
  const versIso = (hhmm: string) => {
    if (!dateEv) return '';
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date(dateEv); d.setHours(h, m, 0, 0); return d.toISOString();
  };
  const candidats = dispo.filter((p) => !q.trim() || `${p.nom} ${p.ville ?? ''} ${p.numero ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);

  return (
    <div className="ad-page pl-orga">
      <header className="ad-titre"><div>
        <p className="lab">L’équipe des événements</p>
        <h1>Planning des bénévoles</h1>
        <p className="ad-sous">Postes, créneaux et fiches de poste. Les bénévoles choisissent leur créneau depuis leur espace ; vous pouvez aussi affecter quelqu’un. Chaque personne affectée est prévenue, rejoint le canal de l’équipe et reçoit un rappel la veille.</p>
      </div></header>
      <label className="champ" style={{ maxWidth: 520 }}><span>Événement</span>
        <select className="input" value={ev} onChange={(e) => setEv(e.target.value)}>
          {evs.map((e) => <option key={e.id} value={e.id}>{e.titre} · {jour(e.debut)}</option>)}
        </select></label>
      <div aria-live="polite">{err && <p className="erreur" role="alert">{err}</p>}{msg && <p className="succes" role="status">{msg}</p>}</div>
      {pl && (
        <>
          <div className="pl-actions">
            {pl.canal_id && <a className="btn o sm" href={lienCanal(pl.canal_id)!}>Canal de l’équipe</a>}
            <button className="btn o sm" onClick={async () => { const { data, error } = await sb.rpc('liste_du_jour_benevoles', { p_ev: ev }); if (error) setErr(messageErreur(error)); else setJourJ(data as R[]); }}>Liste du jour</button>
            <button className="btn o sm" onClick={() => setNouveau({ libelle: '', consignes: '', rendez_vous: '', prise_libre: true })}>Ajouter un poste</button>
            <label className="pl-resp small">Responsable de l’équipe :{' '}
              <select className="input" value="" onChange={async (e) => { const p = dispo.find((x) => x.id === e.target.value); if (p && await confirmer({ question: `${p.nom} coordonne l’équipe des bénévoles ?`, detail: 'Planning, affectations et liste du jour. La personne sera prévenue.', oui: 'Désigner' })) faire(sb.rpc('designer_responsable_equipe', { p_ev: ev, p_profil: p.id }), `${p.nom} coordonne l’équipe.`); }}>
                <option value="">{pl.responsable ?? 'À désigner'}</option>{dispo.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select></label>
          </div>
          {(pl.postes as R[]).length === 0 && <p className="muted">Aucun poste pour cet événement. Ajoutez-en un (accueil, scan, restauration…).</p>}
          <div className="pl-grille">
            {(pl.postes as R[]).map((o) => {
              const total = (o.creneaux as R[]).reduce((s, c) => s + c.places, 0), pris = (o.creneaux as R[]).reduce((s, c) => s + c.pris, 0);
              return (
                <article key={o.id} className="panneau pl-poste-orga">
                  <header><h3 style={{ margin: 0 }}>{o.libelle}</h3><span className={`pastille ${pris >= total ? 'ok' : 'att'}`}>{pris}/{total}</span></header>
                  {o.chef && <p className="small" style={{ margin: 0 }}>Chef de poste : {o.chef}</p>}
                  {!o.prise_libre && <p className="small muted" style={{ margin: 0 }}>Affectation par l’organisation seulement.</p>}
                  <ul className="pl-creneaux">
                    {(o.creneaux as R[]).map((c) => (
                      <li key={c.id}>
                        <span><b>{c.horaire}</b> <span className="small">{c.pris}/{c.places}</span></span>
                        <span className="pl-noms">{(c.equipe as R[]).map((x) => (
                          <span key={x.id} className="pl-nom">{x.nom}<button className="eq-x" aria-label={`Retirer ${x.nom}`}
                            onClick={async () => { if (await confirmer({ question: `Retirer ${x.nom} de « ${o.libelle} · ${c.horaire} » ?`, detail: 'La personne sera prévenue.', oui: 'Retirer', danger: true })) faire(sb.rpc('retirer_affectation', { p_creneau: c.id, p_profil: x.id }), `${x.nom} est retiré·e du créneau.`); }}>×</button></span>))}</span>
                        <span className="pl-actions">
                          {c.pris < c.places && <button className="btn sm" onClick={() => { setQ(''); setAffecter({ ...c, poste: o.libelle }); }}>Affecter</button>}
                          <button className="lien" onClick={() => faire(sb.rpc('modifier_places_creneau', { p_creneau: c.id, p_places: c.places + 1 }), 'Une place de plus.')}>+1 place</button>
                          {c.pris === 0 && <button className="lien" onClick={() => faire(sb.rpc('supprimer_creneau_benevole', { p_creneau: c.id }), 'Créneau supprimé.')}>Supprimer</button>}
                        </span>
                      </li>))}
                  </ul>
                  <div className="pl-actions">
                    <button className="lien" onClick={() => setCreneau({ poste: o, debut: '11:30', fin: '14:30', places: 2 })}>Ajouter un créneau</button>
                    <button className="lien" onClick={() => setNouveau({ id: o.id, libelle: o.libelle, consignes: o.consignes ?? '', rendez_vous: o.rendez_vous ?? '', prise_libre: o.prise_libre, chef: o.chef_id ?? '' })}>Fiche de poste</button>
                  </div>
                </article>);
            })}
          </div>
        </>
      )}

      {affecter && (
        <div className="pl-feuille" role="dialog" aria-labelledby="t-aff">
          <h2 id="t-aff" className="ad-h2">Affecter : {affecter.poste} · {affecter.horaire}</h2>
          <label className="champ"><span>Chercher un bénévole</span><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Prénom, nom, ville" /></label>
          <ul className="eq-choix">
            {candidats.map((p) => (
              <li key={p.id}><button onClick={async () => { if (await faire(sb.rpc('affecter_benevole', { p_creneau: affecter.id, p_profil: p.id }), `${p.nom} est affecté·e : ${affecter.poste} · ${affecter.horaire}. La personne est prévenue.`)) setAffecter(null); }}>
                <span className="eq-nom"><b>{p.nom}</b><em>{[p.benevole ? 'Bénévole' : 'Membre d’un pôle', p.ville, p.creneaux ? `${p.creneaux} créneau(x) déjà` : null, (p.dispos ?? []).length ? `dispo : ${(p.dispos as string[]).join(', ').replace(/_/g, ' ')}` : null].filter(Boolean).join(' · ')}</em></span>
              </button></li>))}
            {!candidats.length && <li className="muted">Personne ne correspond.</li>}
          </ul>
          <button className="btn o" onClick={() => setAffecter(null)}>Fermer</button>
        </div>
      )}

      {nouveau && (
        <div className="pl-feuille" role="dialog" aria-labelledby="t-poste">
          <h2 id="t-poste" className="ad-h2">{nouveau.id ? 'Fiche de poste' : 'Nouveau poste'}</h2>
          <label className="champ"><span>Intitulé</span><input className="input" value={nouveau.libelle} maxLength={80} onChange={(e) => setNouveau({ ...nouveau, libelle: e.target.value })} /></label>
          <label className="champ"><span>Rendez-vous (où se présenter)</span><input className="input" value={nouveau.rendez_vous} maxLength={200} onChange={(e) => setNouveau({ ...nouveau, rendez_vous: e.target.value })} /></label>
          <label className="champ"><span>Consignes (visibles dès l’affectation)</span><textarea className="input" rows={5} maxLength={2000} value={nouveau.consignes} onChange={(e) => setNouveau({ ...nouveau, consignes: e.target.value })} /></label>
          <label className="champ"><span>Chef de poste</span>
            <select className="input" value={nouveau.chef ?? ''} onChange={(e) => setNouveau({ ...nouveau, chef: e.target.value })}>
              <option value="">Aucun</option>{dispo.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select></label>
          <label className="case"><input type="checkbox" checked={!!nouveau.prise_libre} onChange={(e) => setNouveau({ ...nouveau, prise_libre: e.target.checked })} /><span>Les bénévoles peuvent prendre ce poste eux-mêmes</span></label>
          <div className="pl-actions">
            <button className="btn" disabled={(nouveau.libelle ?? '').trim().length < 2} onClick={async () => {
              if (await faire(sb.rpc('enregistrer_poste_benevole', { p_ev: ev, p_id: nouveau.id ?? null, p_libelle: nouveau.libelle, p_consignes: nouveau.consignes, p_rendez_vous: nouveau.rendez_vous, p_chef: nouveau.chef || null, p_prise_libre: !!nouveau.prise_libre }), 'Poste enregistré.')) setNouveau(null);
            }}>Enregistrer</button>
            <button className="lien" onClick={() => setNouveau(null)}>Annuler</button>
          </div>
        </div>
      )}

      {creneau && (
        <div className="pl-feuille" role="dialog" aria-labelledby="t-cr">
          <h2 id="t-cr" className="ad-h2">Nouveau créneau : {creneau.poste.libelle}</h2>
          <div className="pl-actions">
            <label className="champ"><span>Début</span><input className="input" type="time" value={creneau.debut} onChange={(e) => setCreneau({ ...creneau, debut: e.target.value })} /></label>
            <label className="champ"><span>Fin</span><input className="input" type="time" value={creneau.fin} onChange={(e) => setCreneau({ ...creneau, fin: e.target.value })} /></label>
            <label className="champ"><span>Places</span><input className="input" type="number" min={1} max={50} value={creneau.places} onChange={(e) => setCreneau({ ...creneau, places: Number(e.target.value) })} /></label>
          </div>
          <div className="pl-actions">
            <button className="btn" onClick={async () => { if (await faire(sb.rpc('ajouter_creneau_benevole', { p_poste: creneau.poste.id, p_debut: versIso(creneau.debut), p_fin: versIso(creneau.fin), p_places: creneau.places }), 'Créneau ajouté.')) setCreneau(null); }}>Ajouter</button>
            <button className="lien" onClick={() => setCreneau(null)}>Annuler</button>
          </div>
        </div>
      )}

      {jourJ && (
        <section className="panneau pl-jour" aria-labelledby="t-jour">
          <h2 id="t-jour" className="ad-h2">Liste du jour · {evActuel?.titre}</h2>
          <table className="table">
            <thead><tr><th>Horaire</th><th>Poste</th><th>Bénévoles</th></tr></thead>
            <tbody>{jourJ.map((x, i) => (
              <tr key={i}><td>{x.horaire}</td><td>{x.poste}{x.chef ? ` (chef : ${x.chef})` : ''}</td>
                <td>{(x.personnes as R[]).length ? (x.personnes as R[]).map((p, j) => <span key={j} className="pl-jour-p">{p.nom}{p.telephone ? <> · <a href={`tel:${p.telephone}`}>{p.telephone}</a></> : null}</span>) : <span className="muted">à pourvoir ({x.places})</span>}</td></tr>))}
            </tbody>
          </table>
          <div className="pl-actions ad-non-imprime"><button className="btn o sm" onClick={() => window.print()}>Imprimer</button><button className="lien" onClick={() => setJourJ(null)}>Fermer</button></div>
        </section>
      )}
    </div>
  );
}
