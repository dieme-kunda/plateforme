'use client';
// Dépôts & clôtures : bordereau de dépôt (espèces OU chèques), historique des dépôts avec écarts, clôture de caisse du jour par personne.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, eur, exporterCsv, jourDe, messageErreur, vibrer, type R } from '../outils';
import { dateFr, libObjet, lireMontant, montantCsv, saisieMontant, toutesLesLignes, useNoms } from './commun';

type Sous = 'deposer' | 'historique' | 'cloture';

export default function Depots() {
  const [sous, setSous] = useState<Sous>('deposer');
  return (
    <section className="ad-pile" aria-label="Dépôts et clôtures">
      <Puces label="Rubrique" valeur={sous} changer={setSous} options={[['deposer', 'Préparer un dépôt'], ['historique', 'Dépôts faits'], ['cloture', 'Clôture de caisse']]} />
      {sous === 'deposer' && <ADeposer />}
      {sous === 'historique' && <Historique />}
      {sous === 'cloture' && <Cloture />}
    </section>
  );
}

/* ---------------------------------------------------------------- Préparer un dépôt */
function ADeposer() {
  const sb = createClient();
  const [moyen, setMoyen] = useState<'especes' | 'cheque'>('especes');
  const [liste, setListe] = useState<R[] | null>(null);
  const [choix, setChoix] = useState<Set<string>>(new Set());
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [feuille, setFeuille] = useState(false);
  // Sorties d'espèces à déduire de l'enveloppe : remboursements en espèces et dépenses validées payées en espèces, pas encore déduits
  const [sorties, setSorties] = useState<R[]>([]);
  const charger = useCallback(async () => {
    const [a, b, c, av] = await Promise.all([
      toutesLesLignes((de, f) => sb.from('paiements').select('*').eq('sens', 'encaissement').in('moyen', ['especes', 'cheque'])
        .is('depose_en_banque_le', null).order('created_at').order('id').range(de, f)),
      sb.from('paiements').select('*').eq('sens', 'remboursement').eq('moyen', 'especes').is('depose_en_banque_le', null).order('created_at').limit(1000),
      sb.from('depenses').select('*').eq('moyen', 'especes').is('depot_id', null).not('valide_le', 'is', null).is('annule_le', null).order('date_depense').limit(1000),
      // tresorerie (P20-1) : remboursements du prêt du Fonds d'avenir reçus en espèces ou par chèque (sans nom : quittance et dossier)
      sb.rpc('remboursements_avenir_a_deposer'),
    ]);
    if (a.error) { setErr(messageErreur(a.error)); return; }
    const remb = (av.error ? [] : ((av.data as R[]) ?? [])).map((x) => ({ id: x.id, montant: x.montant, moyen: x.moyen, created_at: `${x.date_paiement}T12:00:00`,
      payeur_nom: `Fonds d’avenir ${x.dossier ?? ''}`, numero_recu: x.quittance, encaisse_par: x.encaisse_par, _type: 'av' }));
    setErr(''); setListe([...((a.data as R[]) ?? []), ...remb]);
    // (b, c en erreur = base pas encore à jour : aucune sortie à déduire)
    setSorties([...((b.data as R[]) ?? []).map((x) => ({ ...x, _type: 'remb' })),
      ...((c.error ? [] : (c.data as R[]) ?? [])).map((x) => ({ ...x, _type: 'dep', created_at: `${x.date_depense}T12:00:00` }))]);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const duMoyen = useMemo(() => (liste ?? []).filter((x) => x.moyen === moyen), [liste, moyen]);
  // tresorerie (P20-5) : un chèque qui paie plusieurs mois = UNE ligne au bordereau (même geste d'encaissement, ou même n° de
  // chèque du même membre le même jour pour les reçus d'avant)
  const groupes = useMemo(() => {
    const m = new Map<string, R[]>();
    for (const x of duMoyen) {
      const k = moyen !== 'cheque' || x._type === 'av' ? x.id : x.lot_id ?? (x.reference ? `${x.profil_id ?? x.payeur_nom}|${x.reference}|${jourDe(x.created_at)}` : x.id);
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return [...m.values()];
  }, [duMoyen, moyen]);
  const sortiesVues = useMemo(() => (moyen === 'especes' ? sorties : []), [sorties, moyen]);
  useEffect(() => { setChoix(new Set([...duMoyen, ...sortiesVues].map((x) => x.id))); }, [duMoyen, sortiesVues]);
  const nomPar = useNoms(useMemo(() => [...(liste ?? []), ...sorties].map((x) => x.encaisse_par ?? x.saisi_par), [liste, sorties]));
  const total = (l: R[]) => Math.round(l.reduce((s, x) => s + Number(x.montant), 0) * 100) / 100;
  const sel = duMoyen.filter((x) => choix.has(x.id));
  const selSorties = sortiesVues.filter((x) => choix.has(x.id));
  const net = Math.round((total(sel) - total(selSorties)) * 100) / 100;
  const esp = (liste ?? []).filter((x) => x.moyen === 'especes'), chq = (liste ?? []).filter((x) => x.moyen === 'cheque');
  const nbCheques = (l: R[]) => new Set(l.map((x) => x._type === 'av' ? x.id : x.lot_id ?? (x.reference ? `${x.profil_id ?? x.payeur_nom}|${x.reference}|${jourDe(x.created_at)}` : x.id))).size;
  const espNet = Math.round((total(esp) - total(sorties)) * 100) / 100;
  const anc = duMoyen[0] ? Math.floor((Date.now() - +new Date(duMoyen[0].created_at)) / 864e5) : 0;
  const basculer = (id: string) => setChoix((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="ad-pile">
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      <div className="tuiles petites" role="group" aria-label="Que déposez-vous ?">
        <button type="button" className="tuile" aria-pressed={moyen === 'especes'} onClick={() => setMoyen('especes')}><b>Espèces · {eur(espNet)}</b><span>{esp.length} reçu(s) en attente{sorties.length ? ` · ${sorties.length} sortie(s) à déduire` : ''}</span></button>
        <button type="button" className="tuile" aria-pressed={moyen === 'cheque'} onClick={() => setMoyen('cheque')}><b>Chèques · {eur(total(chq))}</b><span>{nbCheques(chq)} chèque(s) en attente</span></button>
      </div>
      <p className="small">Un bordereau par moyen : les espèces et les chèques se déposent séparément.</p>
      {!liste ? (!err && <Chargement />) : !duMoyen.length ? <Vide titre={moyen === 'especes' ? 'Toutes les espèces sont déposées.' : 'Tous les chèques sont déposés.'} /> : (<>
        {anc > 7 && <p className="fin-alerte petite" role="note"><Ico n="alerte" /> <span>Le plus ancien attend depuis <b>{anc} jours</b>. Pensez à déposer rapidement.</span></p>}
        <div className="ad-barre">
          <button className="btn o sm" onClick={() => setChoix(new Set(duMoyen.map((x) => x.id)))}>Tout cocher</button>
          <button className="btn o sm" onClick={() => setChoix(new Set())}>Tout décocher</button>
        </div>
        <ul className="ad-liste">
          {groupes.map((g) => { const x = g[0]; const coche = g.every((y) => choix.has(y.id)); return (
            <li key={x.id} className="ad-item">
              <label className="coche ad-coche-item">
                <input type="checkbox" checked={coche} onChange={() => setChoix((s) => { const n = new Set(s); g.forEach((y) => (coche ? n.delete(y.id) : n.add(y.id))); return n; })} />
                <span><b>{x.payeur_nom || '—'}</b> — {x._type === 'av' ? 'Remboursement de prêt' : g.length > 1 ? `${libObjet(x.objet)} × ${g.length}` : libObjet(x.objet)}{x.reference ? ` · n° ${x.reference}` : ''}<br />
                  <span className="small">{g.map((y) => y.numero_recu).join(', ')} · {fmtDate(x.created_at, { dateStyle: 'short', timeStyle: x._type === 'av' ? undefined : 'short' })} · par {nomPar(x.encaisse_par)}</span></span>
              </label>
              <b className="ad-montant">{eur(total(g))}</b>
            </li>); })}
        </ul>
        {sortiesVues.length > 0 && (<>
          <h3 className="ad-h2">Sorties d’espèces à déduire</h3>
          <p className="small">L’argent rendu ou dépensé en espèces n’est plus dans l’enveloppe : il se déduit du dépôt.</p>
          <ul className="ad-liste">
            {sortiesVues.map((x) => (
              <li key={x.id} className="ad-item">
                <label className="coche ad-coche-item">
                  <input type="checkbox" checked={choix.has(x.id)} onChange={() => basculer(x.id)} />
                  <span><b>{x._type === 'remb' ? `Remboursement · ${x.payeur_nom || '—'}` : `Dépense · ${x.libelle}`}</b>{x._type === 'remb' && x.note ? ` — ${x.note}` : ''}<br />
                    <span className="small">{x._type === 'remb' ? `${x.numero_recu} · ${fmtDate(x.created_at, { dateStyle: 'short', timeStyle: 'short' })} · par ${nomPar(x.encaisse_par)}` : `${fmtDate(x.date_depense, { dateStyle: 'short' })}${x.fournisseur ? ` · ${x.fournisseur}` : ''} · saisie par ${nomPar(x.saisi_par)}`}</span></span>
                </label>
                <b className="ad-montant negatif">− {eur(x.montant)}</b>
              </li>
            ))}
          </ul>
        </>)}
        <button className="btn xl" disabled={!sel.length || net <= 0} onClick={() => { setMsg(''); setFeuille(true); }}><Ico n="banque" /> Préparer le bordereau de {eur(net)}</button>
        {sel.length > 0 && net <= 0 && <p className="erreur">Les sorties cochées dépassent les encaissements : rien à déposer.</p>}
      </>)}
      {feuille && <FeuilleBordereau moyen={moyen} sel={sel} nb={nbCheques(sel)} sorties={selSorties} fermer={() => setFeuille(false)} fait={(m) => { setFeuille(false); setMsg(m); charger(); }} />}
    </div>
  );
}

function FeuilleBordereau({ moyen, sel, nb, sorties, fermer, fait }: { moyen: 'especes' | 'cheque'; sel: R[]; nb: number; sorties: R[]; fermer: () => void; fait: (m: string) => void }) {
  const sb = createClient();
  const brut = Math.round(sel.reduce((s, x) => s + Number(x.montant), 0) * 100) / 100;
  const deduit = Math.round(sorties.reduce((s, x) => s + Number(x.montant), 0) * 100) / 100;
  const attendu = Math.round((brut - deduit) * 100) / 100;
  const dateMin = sel.reduce((m, x) => (jourDe(x.created_at) > m ? jourDe(x.created_at) : m), '');
  const [date, setDate] = useState(aujourdhui());
  const [compte, setCompte] = useState(attendu.toFixed(2).replace('.', ','));
  const [reference, setReference] = useState('');
  const [banque, setBanque] = useState('');
  const [note, setNote] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const c = lireMontant(compte);
  const ecart = Number.isFinite(c) ? Math.round((c - attendu) * 100) / 100 : NaN;
  const ok = !!date && (!dateMin || date >= dateMin) && attendu > 0 && Number.isFinite(c) && c >= 0 && (ecart === 0 || note.trim().length >= 3) && !envoi;
  const valider = async () => {
    if (!ok) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('enregistrer_depot', { p_ids: [...sel, ...sorties].map((x) => x.id), p_date: date, p_montant_compte: c,
      p_reference: reference.trim() || null, p_banque: banque.trim() || null, p_note: note.trim() || null });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(60);
    fait(`Dépôt enregistré : ${eur(c)} (${moyen === 'especes' ? 'espèces' : 'chèques'}) le ${fmtDate(date, { dateStyle: 'long' })}${ecart ? `, écart ${eur(ecart)}` : ', compte juste'}.`);
  };
  return (
    <Feuille titre={`Bordereau de dépôt — ${moyen === 'especes' ? 'espèces' : 'chèques'}`} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!ok} onClick={valider}>{envoi ? 'Enregistrement…' : `Confirmer le dépôt de ${Number.isFinite(c) ? eur(c) : '…'}`}</button></>}>
      <div className="ad-pile">
        <ul className="ad-detail-total">
          <li><span>{moyen === 'especes' ? `${sel.length} reçu(s) en espèces` : `${nb} chèque(s)${nb !== sel.length ? ` pour ${sel.length} reçus` : ''}`}</span><b>{eur(brut)}</b></li>
          {sorties.length > 0 && <li><span>{sorties.length} sortie(s) d’espèces déduite(s)</span><b>− {eur(deduit)}</b></li>}
          <li className="total"><span>Attendu selon le registre</span><b>{eur(attendu)}</b></li>
        </ul>
        <label className="champ"><span>Montant compté et remis à la banque (€)</span>
          <input className="input" inputMode="decimal" value={compte} onChange={(e) => setCompte(saisieMontant(e.target.value))} /></label>
        {Number.isFinite(ecart) && (ecart === 0 ? <p className="succes"><Ico n="ok" taille={22} /> Le compte est juste.</p>
          : <p className="erreur">Écart de {eur(ecart)} avec le registre. Expliquez-le dans la note : il sera passé en comptabilité.</p>)}
        <div className="grille2 fin-grille">
          <label className="champ"><span>Date du dépôt</span><input className="input" type="date" value={date} min={dateMin || undefined} max={aujourdhui()} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="champ"><span>N° du bordereau</span><input className="input" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="Facultatif" /></label>
        </div>
        <label className="champ"><span>Banque</span><input className="input" value={banque} maxLength={60} onChange={(e) => setBanque(e.target.value)} placeholder="Facultatif" /></label>
        <label className="champ"><span>Note {ecart ? '(obligatoire en cas d’écart)' : '(facultatif)'}</span><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
    </Feuille>
  );
}

/* ---------------------------------------------------------------- Historique des dépôts */
function Historique() {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    sb.from('depots').select('*').order('date_depot', { ascending: false }).order('created_at', { ascending: false }).limit(300)
      .then(({ data, error }) => { if (error) setErr(messageErreur(error)); else setListe((data as R[]) ?? []); });
  }, [sb]);
  const nomPar = useNoms(useMemo(() => (liste ?? []).map((x) => x.fait_par), [liste]));
  const ecarts = (liste ?? []).reduce((s, x) => s + Number(x.ecart), 0);
  const exporter = () => exporterCsv(`depots-dieme-kunda-${aujourdhui()}.csv`,
    ['Date', 'Moyen', 'Attendu', 'Compté', 'Écart', 'Bordereau', 'Banque', 'Note', 'Fait par'],
    (liste ?? []).map((x) => [dateFr(x.date_depot), x.moyen === 'especes' ? 'Espèces' : 'Chèques', montantCsv(x.montant_attendu), montantCsv(x.montant_compte),
      montantCsv(x.ecart), x.reference ?? '', x.banque ?? '', x.note ?? '', nomPar(x.fait_par)]));
  return (
    <div className="ad-pile">
      <p className="erreur" role="alert">{err}</p>
      {!liste ? (!err && <Chargement />) : !liste.length ? <Vide titre="Aucun dépôt enregistré." /> : (<>
        <div className="ad-barre"><p className="ad-resume" style={{ flex: 1 }}><b>{liste.length}</b> dépôt(s) · écarts cumulés <b>{eur(ecarts)}</b></p>
          <button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter (tableur)</button></div>
        <ul className="ad-liste">
          {liste.map((x) => (
            <li key={x.id} className="ad-item">
              <div className="ad-item-txt">
                <b>{fmtDate(x.date_depot, { dateStyle: 'long' })} · {x.moyen === 'especes' ? 'Espèces' : 'Chèques'}</b>
                <span>{x.reference ? `Bordereau ${x.reference}` : 'Sans n° de bordereau'}{x.banque ? ` · ${x.banque}` : ''} · par {nomPar(x.fait_par)}</span>
                {x.note && <span>Note : {x.note}</span>}
                <span>Attendu {eur(x.montant_attendu)} · compté {eur(x.montant_compte)}</span>
              </div>
              <div className="ad-item-droite">
                <b className="ad-montant">{eur(x.montant_compte)}</b>
                <span className={`pastille ${Number(x.ecart) === 0 ? 'ok' : 'err'}`}>{Number(x.ecart) === 0 ? 'Juste' : `Écart ${eur(x.ecart)}`}</span>
              </div>
            </li>
          ))}
        </ul>
      </>)}
    </div>
  );
}

/* ---------------------------------------------------------------- Clôture de caisse (par personne, espèces) */
function Cloture() {
  const sb = createClient();
  const [jour, setJour] = useState(aujourdhui());
  const [pmts, setPmts] = useState<R[] | null>(null);
  const [clos, setClos] = useState<R[]>([]);
  const [err, setErr] = useState('');
  const [comptes, setComptes] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [res, setRes] = useState<Record<string, R>>({});
  // tresorerie : remboursements du prêt du Fonds d'avenir reçus en espèces ce jour-là (comptés dans l'attendu, comme la base)
  const [prets, setPrets] = useState<R[]>([]);
  const charger = useCallback(async () => {
    sb.rpc('remboursements_avenir_du_jour', { p_jour: jour }).then(({ data, error }) => setPrets(error ? [] : ((data as R[]) ?? [])));
    const lendemain = new Date(`${jour}T12:00:00Z`); lendemain.setUTCDate(lendemain.getUTCDate() + 2);
    const veille = new Date(`${jour}T12:00:00Z`); veille.setUTCDate(veille.getUTCDate() - 1);
    const [a, b] = await Promise.all([
      sb.from('paiements').select('*').gte('created_at', veille.toISOString().slice(0, 10)).lt('created_at', lendemain.toISOString().slice(0, 10)).limit(3000),
      sb.from('clotures').select('*').order('created_at', { ascending: false }).limit(200),
    ]);
    if (a.error) { setErr(messageErreur(a.error)); return; }
    setErr(''); setPmts(((a.data as R[]) ?? []).filter((x) => jourDe(x.created_at) === jour)); setClos((b.data as R[]) ?? []);
  }, [sb, jour]);
  useEffect(() => { setPmts(null); setRes({}); charger(); }, [charger]);

  const parPersonne = useMemo(() => {
    const m = new Map<string, { esp: number; n: number; autres: number; nA: number }>();
    for (const x of pmts ?? []) {
      const k = x.encaisse_par ?? '—'; const v = m.get(k) ?? { esp: 0, n: 0, autres: 0, nA: 0 };
      const s = (x.sens === 'remboursement' ? -1 : 1) * Number(x.montant);
      if (x.moyen === 'especes') { v.esp += s; v.n++; } else { v.autres += s; v.nA++; }
      m.set(k, v);
    }
    for (const x of prets) {
      const k = x.encaisse_par ?? '—'; const v = m.get(k) ?? { esp: 0, n: 0, autres: 0, nA: 0 };
      v.esp += Number(x.montant); v.n += Number(x.nb); m.set(k, v);
    }
    return [...m.entries()].sort((a, b) => b[1].esp - a[1].esp);
  }, [pmts, prets]);
  const nomPar = useNoms(useMemo(() => [...parPersonne.map(([k]) => k), ...clos.map((c) => c.personne_id), ...clos.map((c) => c.faite_par)], [parPersonne, clos]));
  const dejaClos = (k: string) => clos.filter((c) => c.jour === jour && c.personne_id === k);

  const cloturer = async (k: string) => {
    const c = lireMontant(comptes[k] ?? '');
    if (!Number.isFinite(c)) return;
    setEnvoi(k); setErr('');
    const { data, error } = await sb.rpc('cloturer_caisse', { p_compte: c, p_jour: jour, p_personne: k === '—' ? null : k, p_note: (notes[k] ?? '').trim() || null });
    setEnvoi(null);
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(60); setRes((r) => ({ ...r, [k]: data as R })); charger();
  };

  return (
    <div className="ad-pile">
      <div className="ad-barre">
        <label className="champ"><span>Jour</span><input className="input" type="date" value={jour} max={aujourdhui()} onChange={(e) => e.target.value && setJour(e.target.value)} /></label>
      </div>
      <p className="small">Comptez les espèces de chaque personne, en sa présence, puis clôturez. L’écart est enregistré et suivi au tableau de bord.</p>
      <p className="erreur" role="alert">{err}</p>
      {!pmts ? (!err && <Chargement />) : !parPersonne.length ? <Vide titre="Aucun encaissement ce jour-là." /> : (
        <ul className="ad-liste">
          {parPersonne.map(([k, v]) => {
            const c = comptes[k] ?? ''; const cn = lireMontant(c);
            const ecart = c.trim() && Number.isFinite(cn) ? Math.round((cn - v.esp) * 100) / 100 : null;
            const fait = res[k]; const avant = dejaClos(k);
            return (
              <li key={k} className="ad-item fin-cloture">
                <div className="ad-item-txt">
                  <b>{k === '—' ? 'Sans nom' : nomPar(k)}</b>
                  <span>{v.n} opération(s) en espèces · attendu <b>{eur(v.esp)}</b></span>
                  {v.nA > 0 && <span>{v.nA} autre(s) moyen(s) : {eur(v.autres)} (non comptés en caisse)</span>}
                  {avant.length > 0 && <span className="pastille">Déjà clôturé {avant.length} fois ce jour (dernier écart {eur(avant[0].ecart)})</span>}
                </div>
                <div className="fin-cloture-saisie">
                  <label className="champ"><span>Compté (€)</span>
                    <input className="input" inputMode="decimal" value={c} onChange={(e) => setComptes({ ...comptes, [k]: saisieMontant(e.target.value) })} /></label>
                  <label className="champ"><span>Note</span>
                    <input className="input" value={notes[k] ?? ''} maxLength={300} onChange={(e) => setNotes({ ...notes, [k]: e.target.value })} placeholder="Facultatif" /></label>
                  {ecart !== null && <span className={`pastille ${ecart === 0 ? 'ok' : 'err'}`}>{ecart === 0 ? 'Juste' : `Écart ${eur(ecart)}`}</span>}
                  <button className="btn sm" disabled={!c.trim() || !Number.isFinite(cn) || envoi === k} onClick={() => cloturer(k)}>{envoi === k ? 'Clôture…' : 'Clôturer'}</button>
                </div>
                {fait && <p className={Number(fait.ecart) === 0 ? 'succes' : 'erreur'} role="status">Clôture enregistrée : attendu {eur(fait.attendu)}, compté {eur(fait.compte)}, écart {eur(fait.ecart)}.</p>}
              </li>
            );
          })}
        </ul>
      )}
      {clos.length > 0 && (
        <section className="ad-pile" aria-labelledby="t-clos">
          <h2 id="t-clos" className="ad-h2">Dernières clôtures</h2>
          <div className="fin-table-defile">
            <table className="table">
              <thead><tr><th>Jour</th><th>Personne</th><th className="num">Attendu</th><th className="num">Compté</th><th className="num">Écart</th><th>Clôturé par</th></tr></thead>
              <tbody>{clos.slice(0, 40).map((c) => (
                <tr key={c.id}><td>{dateFr(c.jour)}</td><td>{nomPar(c.personne_id)}</td><td className="num">{eur(c.attendu)}</td><td className="num">{eur(c.compte)}</td>
                  <td className="num"><span className={`pastille ${Number(c.ecart) === 0 ? 'ok' : 'err'}`}>{eur(c.ecart)}</span></td><td>{nomPar(c.faite_par)}{c.note ? ` · ${c.note}` : ''}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
