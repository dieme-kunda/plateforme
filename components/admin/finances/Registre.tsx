'use client';
// Registre : tous les reçus (R- encaissements, A- remboursements), filtres, détail avec traçabilité complète,
// remboursement (écriture inverse, jamais d'effacement), export tableur.
// L4 (A12) : filtre par activité (événement) avec son total encaissé, remboursé, net et par moyen ; bouton « Total du forum »
// (période du jour du forum, heure de Paris) ; export « registre-<activité>-… .csv ». Remboursement : la carte ou le mois est annulé.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, OBJETS_PAIEMENT } from '@/lib/donnees';
import { usePolesCouleurs } from '@/components/activites/commun';
import { Chargement, Feuille, Ico, Puces, Vide, correspond, eur, exporterCsv, jourDe, messageErreur, useAdmin, vibrer, type R } from '../outils';
import { ChoixPeriode, MOYENS_TOUS, dateFr, eur2, infoPole, periodeDe, toutesLesLignes, libMoyen, libObjet, lireMontant, montantCsv, saisieMontant, useNoms, usePeriode } from './commun';
import type { Onglet } from './Finances';
import { remboursementsEnAttente, deciderRemboursement, fonctionManquante } from '@/lib/bo/api';
import type { RemboursementAttente } from '@/lib/bo/types';

/** bo2 : les remboursements de 150 € ou plus attendent deux accords (présidence et trésorerie), comme toute sortie d'argent. */
function RemboursementsAAccorder({ apres }: { apres: () => void }) {
  const sb = createClient();
  const [l, setL] = useState<RemboursementAttente[]>([]);
  const [msg, setMsg] = useState('');
  const [occupe, setOccupe] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await remboursementsEnAttente(sb);
    setL(error || !data ? [] : data);
    if (error && !fonctionManquante(error)) setMsg(messageErreur(error));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const decider = async (r: RemboursementAttente, accord: boolean) => {
    setOccupe(r.id); setMsg('');
    const { data, error } = await deciderRemboursement(sb, r.id, accord, accord ? undefined : 'Refusé');
    setOccupe('');
    if (error) { setMsg(messageErreur(error)); return; }
    setMsg(data === 'decide' ? `Remboursement accordé : ${eur(r.montant)} rendus. Le reçu A- est au registre, relié au reçu ${r.numero_recu}.` : data === 'refuse' ? 'Remboursement refusé.'
      : 'Votre accord est noté. Il manque celui de l’autre côté.');
    await charger(); apres();
  };
  if (!l.length && !msg) return null;
  return (
    <div className="ad-pile" role="region" aria-label="Remboursements à accorder" style={{ border: "2px solid var(--laterite, #b4532a)", borderRadius: 14, padding: 14 }}>
      <h3 className="ad-h2" style={{ margin: 0 }}>Remboursements à accorder ({l.length})</h3>
      <p className="small">À partir de 150 € rendus sur un même reçu (en une ou plusieurs fois), un remboursement demande deux accords : la présidence et la trésorerie. L’accord de qui le propose compte pour sa place.</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      <ul className="ad-liste">
        {l.map((r) => (
          <li key={r.id} className="fin-ligne rembourse" style={{ display: 'grid', gap: 6 }}>
            <span className="fin-ligne-txt"><b className="fin-num">{r.numero_recu}</b><span>{libObjet(r.objet)} · {libMoyen(r.moyen)} · proposé par {r.propose_par ?? '—'}</span><span>Motif : {r.motif}</span>
              <span>{r.accord_presidence ? 'Présidence : accord donné' : 'Présidence : en attente'} · {r.accord_tresorerie ? 'Trésorerie : accord donné' : 'Trésorerie : en attente'}</span></span>
            <b className="ad-montant negatif">− {eur(r.montant)}</b>
            {r.a_moi && <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn plein" disabled={occupe === r.id} onClick={() => decider(r, true)}>Donner mon accord</button>
              <button className="btn o" disabled={occupe === r.id} onClick={() => decider(r, false)}>Refuser</button></span>}
          </li>))}
      </ul>
    </div>
  );
}

const decaler = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export default function Registre({ recu, vers }: { recu?: string; vers: (o: Onglet, s?: string) => void }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [p, setP] = usePeriode('mois');
  const [liste, setListe] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [objet, setObjet] = useState('tous');
  const [moyen, setMoyen] = useState('tous');
  const [pole, setPole] = useState('tous');
  const [sens, setSens] = useState<'tous' | 'encaissement' | 'remboursement'>('tous');
  const [q, setQ] = useState('');
  const [n, setN] = useState(80);
  const [activite, setActivite] = useState('tous');
  const [evs, setEvs] = useState<Record<string, R>>({});

  const charger = useCallback(async () => {
    // Fenêtre élargie d'un jour (fuseau de Paris), puis filtre exact sur le jour local
    const { data, error } = await toutesLesLignes((de, a) => sb.from('paiements').select('*')
      .gte('created_at', decaler(p.debut, -1)).lt('created_at', decaler(p.fin, 2))
      .order('created_at', { ascending: false }).order('id').range(de, a));
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setListe(((data as R[]) ?? []).filter((x) => { const j = jourDe(x.created_at); return j >= p.debut && j <= p.fin; }));
  }, [sb, p.debut, p.fin]);
  useEffect(() => { setListe(null); charger(); }, [charger]);

  // Activités présentes dans la période (titres lus dans evenements)
  const idsEv = useMemo(() => Array.from(new Set((liste ?? []).map((x) => x.evenement_id).filter(Boolean))) as string[], [liste]);
  useEffect(() => {
    const manquants = idsEv.filter((i) => !evs[i]);
    if (!manquants.length) return;
    sb.from('evenements').select('id,titre,slug,debut').in('id', manquants)
      .then(({ data }) => setEvs((e) => ({ ...e, ...Object.fromEntries(((data as R[]) ?? []).map((v) => [v.id, v])) })));
  }, [sb, idsEv, evs]);
  // « Total du forum » : la dernière activité dont l'adresse commence par « forum », sur son jour (heure de Paris)
  const totalForum = async () => {
    const { data } = await sb.from('evenements').select('id,titre,slug,debut').ilike('slug', 'forum%').order('debut', { ascending: false }).limit(1);
    const ev = (data as R[] | null)?.[0];
    if (!ev) { setErr('Aucune activité « forum » trouvée.'); return; }
    const jour = jourDe(ev.debut);
    setEvs((e) => ({ ...e, [ev.id]: ev })); setActivite(ev.id); setP(periodeDe('perso', jour, jour));
  };
  const evChoisi = activite !== 'tous' ? evs[activite] : null;

  const nomPar = useNoms(useMemo(() => (liste ?? []).map((x) => x.encaisse_par), [liste]));
  const vus = (liste ?? []).filter((x) => (activite === 'tous' || x.evenement_id === activite) && (objet === 'tous' || x.objet === objet) && (moyen === 'tous' || x.moyen === moyen)
    && (pole === 'tous' || (pole === 'sans_pole' ? !x.pole_id : x.pole_id === pole)) && (sens === 'tous' || x.sens === sens)
    && correspond(q, x.numero_recu, x.payeur_nom, OBJETS_PAIEMENT[x.objet], x.note, x.reference));
  const signe = (x: R) => (x.sens === 'remboursement' ? -1 : 1) * Number(x.montant);
  const net = vus.reduce((s, x) => s + signe(x), 0);
  const enc = vus.filter((x) => x.sens !== 'remboursement').reduce((s, x) => s + Number(x.montant), 0);
  const remb = vus.filter((x) => x.sens === 'remboursement').reduce((s, x) => s + Number(x.montant), 0);

  const parMoyen = Object.entries(vus.reduce<Record<string, number>>((a, x) => { a[x.moyen] = (a[x.moyen] ?? 0) + signe(x); return a; }, {}));
  const slugAct = evChoisi ? String(evChoisi.slug || evChoisi.titre || 'activite').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : 'dieme-kunda';
  const exporter = () => exporterCsv(`registre-${slugAct}-${p.debut}-${p.fin}.csv`,
    ['Reçu', 'Date', 'Heure', 'Sens', 'Payeur', 'Objet', 'Pôle', 'Montant', 'Montant signé', 'Moyen', 'Référence', 'Note / motif', 'Reçu d’origine', 'Encaissé par', 'Déposé en banque le'],
    vus.map((x) => [x.numero_recu, fmtDate(x.created_at, { dateStyle: 'short' }), fmtDate(x.created_at, { timeStyle: 'short' }),
      x.sens === 'remboursement' ? 'Remboursement' : 'Encaissement', x.payeur_nom ?? '', libObjet(x.objet), infoPole(poles, x.pole_id).nom,
      montantCsv(x.montant), montantCsv(signe(x)), libMoyen(x.moyen), x.reference ?? '', x.note ?? '',
      x.sens === 'remboursement' ? x.reference ?? '' : '', nomPar(x.encaisse_par), dateFr(x.depose_en_banque_le)]));

  return (
    <section className="ad-pile" aria-label="Registre des reçus">
      <RemboursementsAAccorder apres={charger} />
      <div className="fin-entete">
        <ChoixPeriode p={p} changer={setP} />
        <button className="btn o sm" onClick={charger}>Actualiser</button>
        <button className="btn o sm" onClick={totalForum}><Ico n="scan" /> Total du forum</button>
      </div>
      <div className="ad-filtres">
        <Puces label="Sens" valeur={sens} changer={setSens} options={[['tous', 'Tout'], ['encaissement', 'Encaissements (R-)'], ['remboursement', 'Remboursements (A-)']]} />
        <div className="fin-selects">
          <label className="champ"><span>Objet</span>
            <select className="input" value={objet} onChange={(e) => setObjet(e.target.value)}>
              <option value="tous">Tous les objets</option>
              {Object.entries(OBJETS_PAIEMENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          <label className="champ"><span>Moyen</span>
            <select className="input" value={moyen} onChange={(e) => setMoyen(e.target.value)}>
              <option value="tous">Tous les moyens</option>
              {Object.entries(MOYENS_TOUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          <label className="champ"><span>Activité</span>
            <select className="input" value={activite} onChange={(e) => setActivite(e.target.value)}>
              <option value="tous">Toutes les activités</option>
              {activite !== 'tous' && !idsEv.includes(activite) && <option value={activite}>{evChoisi?.titre ?? 'Activité choisie'}</option>}
              {idsEv.map((i) => <option key={i} value={i}>{evs[i] ? `${evs[i].titre} · ${fmtDate(evs[i].debut, { dateStyle: 'short' })}` : 'Activité…'}</option>)}
            </select></label>
          <label className="champ"><span>Pôle</span>
            <select className="input" value={pole} onChange={(e) => setPole(e.target.value)}>
              <option value="tous">Tous les pôles</option>
              {poles.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
              <option value="sans_pole">Sans pôle (dons)</option>
            </select></label>
        </div>
        <div className="ad-barre">
          <input className="input" type="search" placeholder="Reçu, nom, objet, référence…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un reçu" />
          <button className="btn o sm" onClick={exporter} disabled={!vus.length}><Ico n="export" /> Exporter (tableur)</button>
        </div>
      </div>
      <p className="erreur" role="alert">{err}</p>
      {!liste ? (!err && <Chargement />) : (<>
        {evChoisi && (
          <div className="panneau fin-total-activite" role="status">
            <h3 className="ad-h2" style={{ margin: 0 }}>{evChoisi.titre} · {fmtDate(evChoisi.debut, { dateStyle: 'long' })}</h3>
            <p style={{ margin: 0 }}>Encaissé <b>{eur(enc)}</b>{remb > 0 && <> · remboursé <b>{eur(remb)}</b></>} · net <b>{eur(net)}</b> · {vus.length} reçu{vus.length > 1 ? 's' : ''}</p>
            {parMoyen.length > 0 && <p className="small" style={{ margin: 0 }}>{parMoyen.map(([k, v]) => `${libMoyen(k)} : ${eur(v)}`).join(' · ')}</p>}
          </div>)}
        <p className="ad-resume"><b>{vus.length}</b> reçu{vus.length > 1 ? 's' : ''} · encaissé <b>{eur(enc)}</b>{remb > 0 && <> · remboursé <b>{eur(remb)}</b></>} · net <b>{eur(net)}</b></p>
        {!vus.length ? <Vide titre="Aucun reçu ne correspond." texte="Changez la période ou les filtres." /> : (
          <ul className="ad-liste">
            {vus.slice(0, n).map((x) => {
              const a = x.sens === 'remboursement';
              const pl = infoPole(poles, x.pole_id);
              return (
                <li key={x.id}>
                  <button className={`fin-ligne${a ? ' rembourse' : ''}`} onClick={() => vers('registre', x.id)}>
                    <span className="fin-ligne-txt">
                      <b>{x.payeur_nom || '—'}</b>
                      <span>{a ? 'Remboursement · ' : ''}{libObjet(x.objet)}{x.note && x.objet === 'evenement' ? ` · ${x.note}` : ''} · {libMoyen(x.moyen)}</span>
                      <span><span className="fin-num">{x.numero_recu}</span> · {fmtDate(x.created_at, { dateStyle: 'medium', timeStyle: 'short' })} · par {nomPar(x.encaisse_par)}</span>
                    </span>
                    <span className="fin-ligne-droite">
                      <b className={`ad-montant${a ? ' negatif' : ''}`}>{a ? '− ' : ''}{eur(x.montant)}</b>
                      {x.pole_id && <span className="fin-pole"><i style={{ background: pl.couleur }} aria-hidden="true" />{pl.nom}</span>}
                      {!a && ['especes', 'cheque'].includes(x.moyen) && (x.depose_en_banque_le
                        ? <span className="pastille ok">Déposé</span> : <span className="pastille att">À déposer</span>)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {vus.length > n && <button className="btn o" onClick={() => setN(n + 200)}>Afficher plus</button>}
      </>)}
      {recu && <DetailRecu id={recu} fermer={() => vers('registre')} ouvrir={(id) => vers('registre', id)} apres={charger} />}
    </section>
  );
}

/* ---------------------------------------------------------------- Détail d'un reçu (traçabilité) */
function DetailRecu({ id, fermer, ouvrir, apres }: { id: string; fermer: () => void; ouvrir: (id: string) => void; apres: () => void }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [x, setX] = useState<R | null>(null);
  const [liens, setLiens] = useState<{ ev?: R | null; ins?: R | null; depot?: R | null; rembs: R[]; origine?: R | null }>({ rembs: [] });
  const [err, setErr] = useState('');
  const [remb, setRemb] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('paiements').select('*').eq('id', id).maybeSingle();
    if (error || !data) { setErr(error ? messageErreur(error) : 'Reçu introuvable.'); return; }
    const pmt = data as R; setX(pmt);
    const [ev, ins, dep, rembs, ori] = await Promise.all([
      pmt.evenement_id ? sb.from('evenements').select('id,titre,debut,pole_id').eq('id', pmt.evenement_id).maybeSingle() : Promise.resolve({ data: null }),
      pmt.inscription_id ? sb.from('inscriptions').select('id,nom,nb_personnes,prix_applique,paye_le,paye_note,created_at').eq('id', pmt.inscription_id).maybeSingle() : Promise.resolve({ data: null }),
      pmt.depot_id ? sb.from('depots').select('*').eq('id', pmt.depot_id).maybeSingle() : Promise.resolve({ data: null }),
      sb.from('paiements').select('*').eq('origine_id', pmt.id).order('created_at'),
      pmt.origine_id ? sb.from('paiements').select('*').eq('id', pmt.origine_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    setLiens({ ev: ev.data as R | null, ins: ins.data as R | null, depot: dep.data as R | null, rembs: (rembs.data as R[]) ?? [], origine: ori.data as R | null });
  }, [sb, id]);
  useEffect(() => { setX(null); charger(); }, [charger]);
  const ids = useMemo(() => [x?.encaisse_par, liens.depot?.fait_par, ...liens.rembs.map((r) => r.encaisse_par)], [x, liens]);
  const nomPar = useNoms(ids);

  const a = x?.sens === 'remboursement';
  const deja = liens.rembs.reduce((s, r) => s + Number(r.montant), 0);
  const reste = x ? Math.round((Number(x.montant) - deja) * 100) / 100 : 0;
  const pl = infoPole(poles, x?.pole_id);

  return (<>
    <Feuille titre={x ? `Reçu ${x.numero_recu}` : 'Reçu'} ouverte={!remb} fermer={fermer} large
      pied={x && !a && reste > 0 ? <button className="btn xl plein o ad-danger-o" onClick={() => setRemb(true)}><Ico n="rembourser" /> Rembourser</button> : undefined}>
      <p className="erreur" role="alert">{err}</p>
      {!x ? (!err && <Chargement />) : (
        <div className="ad-pile">
          <div className={`fin-recu-tete${a ? ' rembourse' : ''}`}>
            <span className="fin-num grand">{x.numero_recu}</span>
            <b className="fin-recu-montant">{a ? '− ' : ''}{eur2(x.montant)}</b>
            <span>{a ? 'Remboursement' : 'Encaissement'} · {libObjet(x.objet)} · {libMoyen(x.moyen)}</span>
          </div>
          <dl className="fin-dl">
            <div><dt>Payeur</dt><dd>{x.payeur_nom || '—'}</dd></div>
            <div><dt>Date et heure</dt><dd>{fmtDate(x.created_at, { dateStyle: 'full', timeStyle: 'short' })}</dd></div>
            <div><dt>{a ? 'Remboursé par' : 'Encaissé par'}</dt><dd>{nomPar(x.encaisse_par)}</dd></div>
            <div><dt>Pôle</dt><dd>{x.pole_id ? pl.nom : 'Sans pôle'}</dd></div>
            {x.reference && <div><dt>{a ? 'Reçu d’origine' : 'Référence'}</dt><dd>{x.reference}</dd></div>}
            {x.note && <div><dt>{a ? 'Motif' : 'Note'}</dt><dd>{x.note}</dd></div>}
            {liens.ev && <div><dt>Activité</dt><dd>{liens.ev.titre} · {fmtDate(liens.ev.debut, { dateStyle: 'medium' })}</dd></div>}
            {liens.ins && <div><dt>Inscription</dt><dd>{liens.ins.nom} · {liens.ins.nb_personnes || 1} personne(s){liens.ins.prix_applique != null ? ` · ${eur(liens.ins.prix_applique)} par personne` : ''}{liens.ins.paye_note ? ` · ${liens.ins.paye_note}` : ''}</dd></div>}
            {!a && ['especes', 'cheque'].includes(x.moyen) && (
              <div><dt>Dépôt en banque</dt><dd>{liens.depot
                ? <>Déposé le {fmtDate(liens.depot.date_depot, { dateStyle: 'medium' })}{liens.depot.reference ? ` · bordereau ${liens.depot.reference}` : ''}{liens.depot.banque ? ` · ${liens.depot.banque}` : ''} · par {nomPar(liens.depot.fait_par)}{Number(liens.depot.ecart) !== 0 ? ` · écart du dépôt ${eur(liens.depot.ecart)}` : ''}</>
                : x.depose_en_banque_le ? `Déposé le ${fmtDate(x.depose_en_banque_le, { dateStyle: 'medium' })} (sans bordereau)` : <span className="pastille att">Pas encore déposé</span>}</dd></div>
            )}
            {!a && !['especes', 'cheque'].includes(x.moyen) && <div><dt>Banque</dt><dd>Arrive directement sur le compte ({libMoyen(x.moyen)})</dd></div>}
          </dl>
          {liens.origine && (
            <div className="panneau ad-pile">
              <h3 className="ad-h2" style={{ margin: 0 }}>Reçu remboursé</h3>
              <button className="fin-ligne" onClick={() => ouvrir(liens.origine!.id)}>
                <span className="fin-ligne-txt"><b>{liens.origine.numero_recu}</b><span>{libObjet(liens.origine.objet)} · {fmtDate(liens.origine.created_at, { dateStyle: 'medium' })}</span></span>
                <b className="ad-montant">{eur(liens.origine.montant)}</b>
              </button>
            </div>
          )}
          {!a && (
            <div className="panneau ad-pile">
              <h3 className="ad-h2" style={{ margin: 0 }}>Remboursements</h3>
              {!liens.rembs.length ? <p className="muted" style={{ margin: 0 }}>Aucun remboursement sur ce reçu.</p> : (
                <ul className="ad-liste">
                  {liens.rembs.map((r) => (
                    <li key={r.id}><button className="fin-ligne rembourse" onClick={() => ouvrir(r.id)}>
                      <span className="fin-ligne-txt"><b className="fin-num">{r.numero_recu}</b><span>{fmtDate(r.created_at, { dateStyle: 'medium', timeStyle: 'short' })} · par {nomPar(r.encaisse_par)}</span><span>Motif : {r.note}</span></span>
                      <b className="ad-montant negatif">− {eur(r.montant)}</b>
                    </button></li>
                  ))}
                </ul>
              )}
              {deja > 0 && <p style={{ margin: 0 }}>Reste remboursable : <b>{eur(reste)}</b></p>}
            </div>
          )}
          <p className="small">Un reçu ne s’efface jamais. Une erreur se corrige par un remboursement (reçu A-) avec son motif.</p>
        </div>
      )}
    </Feuille>
    {x && remb && <FeuilleRembourser paiement={x} reste={reste} fermer={() => setRemb(false)} fait={() => { setRemb(false); charger(); apres(); }} />}
  </>);
}

/* ---------------------------------------------------------------- Rembourser (motif obligatoire, montant partiel possible) */
export function FeuilleRembourser({ paiement, reste, fermer, fait }: { paiement: R; reste: number; fermer: () => void; fait: (numero: string) => void }) {
  const sb = createClient();
  const { moi } = useAdmin();
  const [motif, setMotif] = useState('');
  const [partiel, setPartiel] = useState(false);
  const [montant, setMontant] = useState('');
  const [moyen, setMoyen] = useState<string>(paiement.moyen);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [numero, setNumero] = useState('');
  const [attente, setAttente] = useState(false);
  const m = partiel ? lireMontant(montant) : reste;
  const ok = motif.trim().length >= 3 && Number.isFinite(m) && m > 0 && m <= reste + 1e-9 && !envoi;
  const valider = async () => {
    if (!ok) return;
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('rembourser', { p_paiement: paiement.id, p_motif: motif.trim(), p_montant: partiel ? m : null, p_moyen: moyen });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(60);
    // bo2 : à partir de 150 €, la base garde la demande pour un second accord (« attente:<id> »)
    if (String(data).startsWith('attente:')) { setAttente(true); setNumero('attente'); return; }
    setNumero(String(data));
  };
  if (attente) return (
    <Feuille titre="Remboursement proposé" ouverte fermer={() => fait('')} pied={<button className="btn xl plein" onClick={() => fait('')}>Terminé</button>}>
      <div className="ad-fait"><Ico n="ok" taille={44} /><b>{eur(m)} à rendre à {paiement.payeur_nom || 'la personne'}</b>
        <p>À partir de 150 € rendus sur ce reçu, il faut deux accords : la présidence et la trésorerie. {moi.fonction_bureau ? 'Votre accord compte pour votre place. ' : ''}L’autre côté est prévenu ; le reçu A- est créé au second accord.</p>
        <p className="small">La demande attend en tête du registre, dans « Remboursements à accorder ».</p></div>
    </Feuille>
  );
  if (numero) return (
    <Feuille titre="Remboursement enregistré" ouverte fermer={() => fait(numero)} pied={<button className="btn xl plein" onClick={() => fait(numero)}>Terminé</button>}>
      <div className="ad-fait"><Ico n="ok" taille={44} /><b>Reçu {numero}</b><p>{eur(m)} rendus à {paiement.payeur_nom || 'la personne'} ({libMoyen(moyen)}), par {moi.prenom ?? ''} {moi.nom ?? ''}.</p>
        <p className="small">Le reçu {paiement.numero_recu} reste au registre ; le remboursement apparaît à côté, avec son motif.</p>
        {m >= reste - 1e-9 && ['carte', 'cotisation_mensuelle', 'cotisation_senior'].includes(paiement.objet) && (
          <p className="small"><b>{paiement.objet === 'carte' ? 'La carte correspondante est annulée' : 'Le mois de cotisation correspondant est retiré'}</b> (remboursement total).</p>)}</div>
    </Feuille>
  );
  return (
    <Feuille titre={`Rembourser ${paiement.numero_recu}`} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein danger" disabled={!ok} onClick={valider}>{envoi ? 'Enregistrement…' : `Rembourser ${Number.isFinite(m) && m > 0 ? eur(m) : ''}`}</button></>}>
      <div className="ad-pile">
        <p>{paiement.payeur_nom || '—'} · {libObjet(paiement.objet)} · payé {eur(paiement.montant)} {reste < Number(paiement.montant) ? `· reste remboursable ${eur(reste)}` : ''}</p>
        <label className="champ"><span>Motif (obligatoire)</span>
          <input className="input" value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={200} placeholder="Par exemple : activité annulée, erreur de montant" /></label>
        <div className="puces" role="group" aria-label="Montant">
          <button type="button" className="puce-choix" aria-pressed={!partiel} onClick={() => setPartiel(false)}>Tout ({eur(reste)})</button>
          <button type="button" className="puce-choix" aria-pressed={partiel} onClick={() => setPartiel(true)}>Une partie</button>
        </div>
        {partiel && <label className="champ"><span>Montant à rendre (€)</span>
          <input className="input" inputMode="decimal" value={montant} onChange={(e) => setMontant(saisieMontant(e.target.value))} placeholder={`Au plus ${eur(reste)}`} aria-invalid={partiel && montant !== '' && !(m > 0 && m <= reste)} /></label>}
        <fieldset className="ad-fs"><legend className="lab">Rendu par</legend>
          <div className="puces">{['especes', 'cheque', 'virement', 'carte_bancaire', 'helloasso'].map((k) => (
            <button key={k} type="button" className="puce-choix" aria-pressed={moyen === k} onClick={() => setMoyen(k)}>{libMoyen(k)}</button>))}</div>
        </fieldset>
        <p className="small">Rien n’est effacé : un reçu A- est créé, relié au reçu {paiement.numero_recu}.{paiement.inscription_id ? ' Si tout est rendu, l’inscription repasse « à payer ».' : ''}</p>
      </div>
    </Feuille>
  );
}

