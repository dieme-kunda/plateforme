'use client';
/* Suivi de mes proches (espace membre) :
   - mes parents : je deviens leur référent, j'ajoute un frère ou une sœur, je lis les rapports des visites et démarches ;
   - mes enfants aux cours : présence à chaque séance et bilan du mois.
   Les rapports sont écrits par les intervenants et les accompagnants (EcrireRapport). */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import PucesFamille from '@/components/saisie/PucesFamille';
import type { ProcheMembre } from '@/components/saisie/Recherche';
const frereSoeurMajeur = (x: ProcheMembre) => x.lien === 'frere_soeur' && !x.mineur;
import { STATUTS_DEMANDE, TON_STATUT, fmtDate, fmtHeure } from '@/lib/donnees';
import { confirmer } from '@/components/Confirmer';

type R = Record<string, any>;

export const TYPES_RAPPORT: [string, string][] = [['visite', 'Visite'], ['courses', 'Courses'], ['demarche', 'Démarche'], ['appel', 'Appel'], ['accompagnement', 'Accompagnement'], ['autre', 'Autre']];
export const ETATS_RAPPORT: [string, string, string][] = [['bien', 'Va bien', 'ok'], ['moyen', 'Moyen', 'att'], ['inquiet', 'Inquiétant', 'err']];
const libType = (t: string) => TYPES_RAPPORT.find(([k]) => k === t)?.[1] ?? 'Rapport';
const etat = (e?: string | null) => ETATS_RAPPORT.find(([k]) => k === e);
const errTexte = (e: any) => String(e?.message ?? e ?? 'Erreur').replace(/^.*?:\s*/, '');
const prenomDe = (p: R) => (p.prenom ? p.prenom.charAt(0).toUpperCase() + p.prenom.slice(1) : 'ce proche');

export default function SuiviProches({ aller }: { aller: (k: string, extra?: R) => void }) {
  const sb = createClient();
  const [proches, setProches] = useState<R[] | null>(null);
  const [enfants, setEnfants] = useState<R[]>([]);
  const [bilans, setBilans] = useState<R[]>([]);   // activites : le bilan du mois écrit par l'intervenant
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const [{ data, error }, { data: e }, b] = await Promise.all([sb.rpc('mes_proches_suivis'), sb.rpc('suivi_enfants'), sb.rpc('mes_bilans_enfants')]);
    if (error) setErr(errTexte(error));
    setProches((data as R[]) ?? []);
    setEnfants((e as R[]) ?? []);
    setBilans(b.error ? [] : ((b.data as R[]) ?? []));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  // Les rapports affichés sont « vus » : la pastille « nouveau » disparaît à la prochaine visite
  useEffect(() => { if (proches && proches.some((p) => p.nouveaux > 0)) { const t = setTimeout(() => { sb.rpc('marquer_rapports_vus'); }, 1500); return () => clearTimeout(t); } }, [proches, sb]);

  const vivants = (proches ?? []).filter((p) => !p.decede);
  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Suivi de mes proches</h2>
        <p>Quand la maison rend visite à vos parents, fait leurs courses ou une démarche pour eux, le rapport arrive ici. Pour vos enfants, vous voyez leur présence à chaque cours et le bilan du mois écrit par la personne qui anime.</p></div>
      {err && <p className="erreur" role="alert">{err}</p>}

      <section className="es-pile" aria-labelledby="sv-parents" style={{ gap: 16 }}>
        <h3 id="sv-parents" style={{ margin: 0 }}>Mes parents</h3>
        {proches === null ? <p className="muted">…</p> : !vivants.length ? (
          <div className="es-vide"><p>Ajoutez d’abord votre père ou votre mère dans votre famille : vous pourrez ensuite devenir leur référent et recevoir les rapports.</p>
            <button className="btn" onClick={() => aller('famille')}>Ma famille</button></div>
        ) : vivants.map((p) => <CarteProche key={p.personne_id} p={p} recharger={charger} aller={aller} />)}
      </section>

      <section className="es-pile" aria-labelledby="sv-enfants" style={{ gap: 16 }}>
        <h3 id="sv-enfants" style={{ margin: 0 }}>Mes enfants aux cours</h3>
        {!enfants.length ? <p className="muted" style={{ margin: 0 }}>Quand vous inscrivez un enfant à un cours ou un atelier, sa présence à chaque séance s’affiche ici.</p>
          : <SuiviEnfants lignes={enfants} bilans={bilans} />}
      </section>
    </div>
  );
}

function CarteProche({ p, recharger, aller }: { p: R; recharger: () => void; aller: (k: string, extra?: R) => void }) {
  const sb = createClient();
  const [rapports, setRapports] = useState<R[] | null>(null);
  const [ajout, setAjout] = useState(false);
  const [num, setNum] = useState(''); const [nom, setNom] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [tout, setTout] = useState(false);
  const [demandes, setDemandes] = useState<R[]>([]);
  useEffect(() => {
    if (!p.referent) { setRapports([]); return; }
    sb.from('demandes').select('id,objet,statut,created_at').eq('pour_personne_id', p.personne_id).order('created_at', { ascending: false }).limit(10)
      .then(({ data }) => setDemandes(data ?? []));
    sb.from('rapports_suivi').select('id,type,etat,fait,pas_fait,prochaine_le,texte,auteur_nom,created_at').eq('personne_id', p.personne_id)
      .order('created_at', { ascending: false }).limit(50).then(({ data }) => setRapports(data ?? []));
  }, [sb, p.personne_id, p.referent]);
  const faire = async (f: () => PromiseLike<{ error: any; data?: any }>, ok: string | ((d: any) => string)) => {
    setEnvoi(true); setErr(''); setMsg('');
    const { error, data } = await f();
    setEnvoi(false);
    if (error) { setErr(errTexte(error)); return false; }
    setMsg(typeof ok === 'function' ? ok(data) : ok); recharger(); return true;
  };
  const autres = (p.referents ?? []).filter((r: R) => !r.moi);
  const pr = prenomDe(p);
  const vus = tout ? rapports ?? [] : (rapports ?? []).slice(0, 4);
  return (
    <article className="panneau es-lignee" style={{ gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <h4 style={{ margin: 0, fontSize: 24 }}>{pr} {p.nom ?? ''}</h4>
        {p.nouveaux > 0 && <span className="pastille att">{p.nouveaux} nouveau{p.nouveaux > 1 ? 'x' : ''} rapport{p.nouveaux > 1 ? 's' : ''}</span>}
      </div>
      <p style={{ margin: 0 }}>{p.referents?.length
        ? <>Référent{p.referents.length > 1 ? 's' : ''} : <b>{p.referents.map((r: R) => (r.moi ? 'vous' : r.nom)).join(', ')}</b>. Les rapports {p.referents.length > 1 ? 'leur' : 'lui'} sont envoyés.</>
        : <>Personne ne suit encore {pr}. Le référent est celui ou celle qu’on prévient et qui reçoit les rapports.</>}</p>

      {!p.referent ? (
        <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi}
          onClick={() => faire(() => sb.rpc('devenir_referent', { p_personne: p.personne_id }), `Vous êtes maintenant référent de ${pr}.`)}>
          {envoi ? '…' : `Devenir référent de ${pr}`}</button>
      ) : (
        <>
          <div className="es-actions" style={{ flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => aller('demandes', { nouvelle: true, pour: p.personne_id })}>Faire une demande pour {pr}</button>
            <button className="btn o" onClick={() => { setAjout(!ajout); setErr(''); setMsg(''); }}>Ajouter un frère ou une sœur</button>
          </div>
          {ajout && (
            <form className="es-pile" style={{ gap: 10 }} onSubmit={async (e) => { e.preventDefault(); if (await faire(() => sb.rpc('ajouter_referent', { p_personne: p.personne_id, p_numero: num.trim(), p_nom: nom.trim() }), (d) => `${d} reçoit maintenant les rapports de ${pr}.`)) { setAjout(false); setNum(''); setNom(''); } }}>
              <p className="small" style={{ margin: 0 }}>Cette personne doit être membre. Le numéro est écrit sur sa carte.</p>
              <PucesFamille titre="Vos frères et sœurs déjà membres : une touche remplit le numéro et le nom" filtre={frereSoeurMajeur}
                onChoisir={(x) => { setNum(x.numero_membre); setNom(`${x.prenom ?? ''} ${x.nom ?? ''}`.trim()); }} />
              <label className="champ"><span>Son numéro de carte</span><input className="input" value={num} onChange={(e) => setNum(e.target.value.toUpperCase())} placeholder="DK-2026-0002" autoCapitalize="characters" autoComplete="off" /></label>
              <label className="champ"><span>Son nom (prénom et nom)</span><input className="input" value={nom} onChange={(e) => setNom(e.target.value)} autoComplete="off" /></label>
              <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi || num.trim().length < 6 || nom.trim().length < 2}>Ajouter</button>
            </form>
          )}

          {demandes.length > 0 && (<>
            <span className="es-lab" style={{ margin: '6px 0 0' }}>Les demandes pour {pr}</span>
            <ul className="sv-seances">{demandes.map((d) => (
              <li key={d.id}><span>{d.objet} · {fmtDate(d.created_at, { day: 'numeric', month: 'short' })}</span><span className={`pastille ${TON_STATUT[d.statut] ?? ''}`}>{STATUTS_DEMANDE[d.statut] ?? d.statut}</span></li>))}</ul>
          </>)}
          <span className="es-lab" style={{ margin: '6px 0 0' }}>Les rapports</span>
          {rapports === null ? <p className="muted" style={{ margin: 0 }}>…</p> : !rapports.length ? (
            <p className="muted" style={{ margin: 0 }}>Aucun rapport pour l’instant. Après chaque visite, courses ou démarche, la personne de la maison écrit ici ce qui a été fait.</p>
          ) : (
            <ol className="sv-rapports">
              {vus.map((r) => {
                const e = etat(r.etat);
                return (
                  <li key={r.id}>
                    <div className="sv-r-tete"><b>{libType(r.type)}</b><span>{fmtDate(r.created_at, { day: 'numeric', month: 'long' })} à {fmtHeure(r.created_at)}{r.auteur_nom ? ` · ${r.auteur_nom}` : ''}</span>
                      {e && <span className={`pastille ${e[2]}`}>{e[1]}</span>}</div>
                    {r.fait && <p><span className="sv-r-lab">Fait</span>{r.fait}</p>}
                    {r.pas_fait && <p><span className="sv-r-lab">Pas pu être fait</span>{r.pas_fait}</p>}
                    {r.texte && <p><span className="sv-r-lab">Le mot de la visite</span>{r.texte}</p>}
                    {r.prochaine_le && <p><span className="sv-r-lab">Prochaine fois</span>{fmtDate(r.prochaine_le, { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
                  </li>
                );
              })}
            </ol>
          )}
          {(rapports?.length ?? 0) > 4 && <button className="lien" style={{ justifySelf: 'start' }} onClick={() => setTout(!tout)}>{tout ? 'Voir moins' : `Voir les ${rapports!.length} rapports`}</button>}
          {autres.length === 0 && <p className="small muted" style={{ margin: 0 }}>Vous êtes seul référent. Un frère ou une sœur membre peut vous rejoindre.</p>}
          <button className="lien" style={{ justifySelf: 'start' }} disabled={envoi}
            onClick={async () => { if (await confirmer({ question: `Ne plus recevoir les rapports de ${pr} ?`, oui: 'Ne plus suivre' })) faire(() => sb.rpc('retirer_referent', { p_personne: p.personne_id, p_profil: (p.referents ?? []).find((r: R) => r.moi)?.id }), `Vous ne suivez plus ${pr}.`); }}>
            Ne plus être référent</button>
        </>
      )}
      {msg && <p className="succes" role="status" style={{ margin: 0 }}>{msg}</p>}
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </article>
  );
}

const MOIS_LONG = (iso: string) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date(iso));

function SuiviEnfants({ lignes, bilans }: { lignes: R[]; bilans: R[] }) {
  // Regroupe par enfant puis par activité
  const groupes = useMemo(() => {
    const m = new Map<string, { enfant: string; acts: Map<string, { titre: string; slug: string; format: string; seances: R[] }> }>();
    lignes.forEach((l) => {
      const k = l.personne_id;
      if (!m.has(k)) m.set(k, { enfant: l.enfant, acts: new Map() });
      const g = m.get(k)!;
      if (!g.acts.has(l.evenement_id)) g.acts.set(l.evenement_id, { titre: l.titre, slug: l.slug, format: l.format, seances: [] });
      g.acts.get(l.evenement_id)!.seances.push(l);
    });
    return [...m.values()];
  }, [lignes]);
  const maintenant = Date.now();
  return (
    <>
      {groupes.map((g) => (
        <article key={g.enfant} className="panneau es-lignee" style={{ gap: 14 }}>
          <h4 style={{ margin: 0, fontSize: 24 }}>{g.enfant}</h4>
          {[...g.acts.values()].map((a) => {
            const passees = a.seances.filter((s) => +new Date(s.seance) < maintenant);
            const mois = new Map<string, { n: number; pres: number; abs: number }>();
            passees.forEach((s) => { const k = MOIS_LONG(s.seance); const x = mois.get(k) ?? { n: 0, pres: 0, abs: 0 }; x.n++; if (s.present === true) x.pres++; if (s.present === false) x.abs++; mois.set(k, x); });
            return (
              <div key={a.slug} className="es-pile" style={{ gap: 10 }}>
                <a href={`/activites/${encodeURIComponent(a.slug)}`} style={{ fontWeight: 600 }}>{a.titre}</a>
                {bilans.filter((b) => b.evenement_id === a.seances[0]?.evenement_id && b.personne_id === a.seances[0]?.personne_id).slice(0, 2).map((b) => (
                  <div key={`${b.evenement_id}-${b.mois}`} className="panneau" style={{ display: 'grid', gap: 4 }}>
                    <b>Bilan de {new Date(`${b.mois}T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}{b.auteur ? `, par ${b.auteur}` : ''}</b>
                    {b.presence && <span><b>Présence :</b> {b.presence}</span>}
                    {b.progres && <span><b>Progrès :</b> {b.progres}</span>}
                    {b.conseil && <span><b>Conseil :</b> {b.conseil}</span>}
                  </div>))}
                {mois.size > 0 && (
                  <ul className="sv-bilan">{[...mois.entries()].reverse().map(([k, x]) => (
                    <li key={k}><b>{k.charAt(0).toUpperCase() + k.slice(1)}</b><span>{x.n} séance{x.n > 1 ? 's' : ''} · {x.pres} présent{x.pres > 1 ? 's' : ''}{x.abs ? ` · ${x.abs} absence${x.abs > 1 ? 's' : ''}` : ''}{x.n - x.pres - x.abs > 0 ? ` · ${x.n - x.pres - x.abs} non cochée${x.n - x.pres - x.abs > 1 ? 's' : ''}` : ''}</span></li>))}</ul>
                )}
                <ul className="sv-seances">
                  {a.seances.map((s) => {
                    const futur = +new Date(s.seance) > maintenant;
                    const [txt, ton] = futur ? ['À venir', ''] : s.present === true ? ['Présent', 'ok'] : s.present === false ? ['Absent', 'err'] : ['Pas encore cochée', 'att'];
                    return (
                      <li key={s.seance}><span>{fmtDate(s.seance, { weekday: 'short', day: 'numeric', month: 'short' })} · {fmtHeure(s.seance)}</span>
                        <span className={`pastille ${ton}`}>{txt}{s.signalement && !futur ? ` · ${s.signalement === 'retard' ? 'retard prévenu' : 'absence prévenue'}` : ''}</span></li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </article>
      ))}
    </>
  );
}
