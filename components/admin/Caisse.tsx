'use client';
// Caisse : encaisser, registre des paiements, dépôt des espèces, clôture de caisse du jour.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { OBJETS_PAIEMENT, MOYENS, fmtDate } from '@/lib/donnees';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, correspond, eur, exporterCsv, jourDe, messageErreur, nomDe, useAdmin, type R } from './outils';

type Onglet = 'registre' | 'depot' | 'cloture';

export default function Caisse({ param }: { param?: string }) {
  const sb = createClient();
  const { encaisser, membres } = useAdmin();
  const [onglet, setOnglet] = useState<Onglet>((['registre', 'depot', 'cloture'] as Onglet[]).includes(param as Onglet) ? param as Onglet : 'registre');
  const [liste, setListe] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('paiements').select('*').order('created_at', { ascending: false }).limit(2000);
    if (error) setErr(messageErreur(error)); else { setErr(''); setListe(data ?? []); }
  }, [sb]);
  useEffect(() => { charger(); const t = setInterval(charger, 30000); return () => clearInterval(t); }, [charger]);
  useEffect(() => { if (param === 'encaisser') encaisser(null); }, [param]); // eslint-disable-line react-hooks/exhaustive-deps
  const nomPar = useCallback((id?: string) => nomDe(membres.find((m) => m.id === id)) , [membres]);

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div><p className="lab">Trésorerie</p><h1>Caisse</h1></div>
        <button className="btn xl" onClick={() => { encaisser(null); }}><Ico n="caisse" /> Encaisser</button>
      </header>
      <Puces label="Rubrique de la caisse" valeur={onglet} changer={setOnglet}
        options={[['registre', 'Registre des paiements'], ['depot', 'Dépôt des espèces'], ['cloture', 'Clôture du jour']]} />
      <p className="erreur" role="alert">{err}</p>
      {!liste ? <Chargement /> : onglet === 'registre' ? <Registre liste={liste} nomPar={nomPar} />
        : onglet === 'depot' ? <Depot liste={liste} recharger={charger} nomPar={nomPar} />
        : <Cloture liste={liste} nomPar={nomPar} />}
    </div>
  );
}

function Registre({ liste, nomPar }: { liste: R[]; nomPar: (id?: string) => string }) {
  const [periode, setPeriode] = useState<'jour' | 'mois' | 'precedent' | 'tout'>('mois');
  const [moyen, setMoyen] = useState<string>('tous');
  const [q, setQ] = useState('');
  const [n, setN] = useState(60);
  const maintenant = new Date();
  const debutMois = new Date(maintenant.getFullYear(), maintenant.getMonth(), 1);
  const debutPrec = new Date(maintenant.getFullYear(), maintenant.getMonth() - 1, 1);
  const vus = liste.filter((p) => {
    const d = new Date(p.created_at);
    if (periode === 'jour' && jourDe(p.created_at) !== aujourdhui()) return false;
    if (periode === 'mois' && d < debutMois) return false;
    if (periode === 'precedent' && (d < debutPrec || d >= debutMois)) return false;
    if (moyen !== 'tous' && p.moyen !== moyen) return false;
    return correspond(q, p.numero_recu, p.payeur_nom, OBJETS_PAIEMENT[p.objet], p.note);
  });
  const total = vus.reduce((s, p) => s + Number(p.montant), 0);
  const exporter = () => exporterCsv(`paiements-dieme-kunda-${aujourdhui()}.csv`,
    ['Reçu', 'Date', 'Payeur', 'Objet', 'Montant', 'Moyen', 'Encaissé par', 'Déposé en banque le', 'Note'],
    vus.map((p) => [p.numero_recu, fmtDate(p.created_at, { dateStyle: 'short', timeStyle: 'short' }), p.payeur_nom, OBJETS_PAIEMENT[p.objet],
      Number(p.montant).toFixed(2).replace('.', ','), MOYENS[p.moyen], nomPar(p.encaisse_par), p.depose_en_banque_le ?? '', p.note ?? '']));
  return (
    <section className="ad-pile">
      <div className="ad-filtres">
        <Puces label="Période" valeur={periode} changer={setPeriode}
          options={[['jour', 'Aujourd’hui'], ['mois', 'Ce mois'], ['precedent', 'Mois dernier'], ['tout', 'Tout']]} />
        <Puces label="Moyen" valeur={moyen} changer={setMoyen}
          options={[['tous', 'Tous moyens'], ['especes', 'Espèces'], ['cheque', 'Chèque'], ['virement', 'Virement'], ['helloasso', 'HelloAsso']]} />
        <div className="ad-barre">
          <input className="input" type="search" placeholder="Reçu, nom, objet…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un paiement" />
          <button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter pour le comptable</button>
        </div>
      </div>
      <p className="ad-resume"><b>{vus.length}</b> paiement{vus.length > 1 ? 's' : ''} · <b>{eur(total)}</b></p>
      {!vus.length ? <Vide titre="Aucun paiement sur cette période." /> : (
        <ul className="ad-liste">
          {vus.slice(0, n).map((p) => (
            <li key={p.id} className="ad-item">
              <div className="ad-item-txt">
                <b>{p.payeur_nom || '—'}</b>
                <span>{OBJETS_PAIEMENT[p.objet]} · {MOYENS[p.moyen]} · {fmtDate(p.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <span>Reçu {p.numero_recu} · par {nomPar(p.encaisse_par)}</span>
              </div>
              <div className="ad-item-droite">
                <b className="ad-montant">{eur(p.montant)}</b>
                {p.moyen === 'especes' && (p.depose_en_banque_le ? <span className="pastille ok">Déposé le {fmtDate(p.depose_en_banque_le, { dateStyle: 'short' })}</span> : <span className="pastille att">À déposer</span>)}
              </div>
            </li>
          ))}
        </ul>
      )}
      {vus.length > n && <button className="btn o" onClick={() => setN(n + 100)}>Afficher plus</button>}
    </section>
  );
}

function Depot({ liste, recharger, nomPar }: { liste: R[]; recharger: () => Promise<void>; nomPar: (id?: string) => string }) {
  const sb = createClient();
  const aDeposer = useMemo(() => liste.filter((p) => p.moyen === 'especes' && !p.depose_en_banque_le), [liste]);
  const [choix, setChoix] = useState<Set<string>>(new Set());
  const [date, setDate] = useState(aujourdhui());
  const [compte, setCompte] = useState('');
  const [feuille, setFeuille] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { setChoix(new Set(aDeposer.map((p) => p.id))); }, [aDeposer]);
  const sel = aDeposer.filter((p) => choix.has(p.id));
  const total = sel.reduce((s, p) => s + Number(p.montant), 0);
  const plusAncien = aDeposer.length ? aDeposer[aDeposer.length - 1].created_at : null;
  const jours = plusAncien ? Math.floor((Date.now() - +new Date(plusAncien)) / 864e5) : 0;
  const ecart = compte.trim() ? Math.round((Number(compte.replace(',', '.')) - total) * 100) / 100 : null;
  const basculer = (id: string) => setChoix((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const valider = async () => {
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('marquer_depose', { p_ids: sel.map((p) => p.id), p_date: date });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    setFeuille(false); setMsg(`${data} paiement(s) marqué(s) comme déposé(s) le ${fmtDate(date, { dateStyle: 'long' })}.`); setCompte('');
    recharger();
  };
  return (
    <section className="ad-pile">
      <div className="ad-chiffres">
        <div className="ad-chiffre"><b>{eur(aDeposer.reduce((s, p) => s + Number(p.montant), 0))}</b><span>espèces à déposer</span></div>
        <div className="ad-chiffre"><b>{aDeposer.length}</b><span>paiements concernés</span></div>
        {plusAncien && <div className={`ad-chiffre${jours > 7 ? ' alerte' : ''}`}><b>{jours} j</b><span>depuis le plus ancien</span></div>}
      </div>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!aDeposer.length ? <Vide titre="Toutes les espèces sont déposées." texte="Rien à faire pour le moment." /> : (
        <>
          <p className="small">Cochez les paiements remis à la banque. Par défaut, tout est coché.</p>
          <ul className="ad-liste">
            {aDeposer.map((p) => (
              <li key={p.id} className="ad-item">
                <label className="coche ad-coche-item">
                  <input type="checkbox" checked={choix.has(p.id)} onChange={() => basculer(p.id)} />
                  <span><b>{p.payeur_nom}</b> — {OBJETS_PAIEMENT[p.objet]}<br />
                    <span className="small">Reçu {p.numero_recu} · {fmtDate(p.created_at, { dateStyle: 'short', timeStyle: 'short' })} · par {nomPar(p.encaisse_par)}</span></span>
                </label>
                <b className="ad-montant">{eur(p.montant)}</b>
              </li>
            ))}
          </ul>
          <button className="btn xl" disabled={!sel.length} onClick={() => setFeuille(true)}>Préparer le dépôt de {eur(total)}</button>
        </>
      )}
      <Feuille titre="Dépôt des espèces en banque" ouverte={feuille} fermer={() => setFeuille(false)}
        pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi || !date} onClick={valider}>{envoi ? 'Enregistrement…' : `Confirmer le dépôt de ${eur(total)}`}</button></>}>
        <div className="ad-pile">
          <p>Indiquez la date du dépôt et, si vous le souhaitez, le montant compté pour vérifier l’écart.</p>
          <ul className="ad-detail-total"><li><span>{sel.length} paiement(s) en espèces</span><b>{eur(total)}</b></li></ul>
          <label className="champ"><span>Date du dépôt</span><input className="input" type="date" value={date} max={aujourdhui()} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="champ"><span>Montant compté (facultatif)</span><input className="input" inputMode="decimal" value={compte} onChange={(e) => setCompte(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          {ecart !== null && !Number.isNaN(ecart) && (ecart === 0
            ? <p className="succes">Le compte est juste.</p>
            : <p className="erreur">Écart de {eur(ecart)} avec le registre. Signalez-le au bureau avant de confirmer.</p>)}
        </div>
      </Feuille>
    </section>
  );
}

function Cloture({ liste, nomPar }: { liste: R[]; nomPar: (id?: string) => string }) {
  const [jour, setJour] = useState(aujourdhui());
  const [comptes, setComptes] = useState<Record<string, string>>({});
  const du = liste.filter((p) => jourDe(p.created_at) === jour);
  const parPersonne = useMemo(() => {
    const m = new Map<string, { esp: number; nEsp: number; autres: number; nAutres: number }>();
    for (const p of du) {
      const k = p.encaisse_par ?? '—';
      const x = m.get(k) ?? { esp: 0, nEsp: 0, autres: 0, nAutres: 0 };
      if (p.moyen === 'especes') { x.esp += Number(p.montant); x.nEsp++; } else { x.autres += Number(p.montant); x.nAutres++; }
      m.set(k, x);
    }
    return [...m.entries()].sort((a, b) => b[1].esp - a[1].esp);
  }, [du]);
  const totalEsp = parPersonne.reduce((s, [, x]) => s + x.esp, 0);
  const totalAutres = parPersonne.reduce((s, [, x]) => s + x.autres, 0);
  return (
    <section className="ad-pile ad-imprimable">
      <div className="ad-barre">
        <label className="champ"><span>Jour</span><input className="input" type="date" value={jour} max={aujourdhui()} onChange={(e) => setJour(e.target.value)} /></label>
        <button className="btn o sm ad-non-imprime" onClick={() => window.print()}>Imprimer la clôture</button>
      </div>
      <div className="ad-chiffres">
        <div className="ad-chiffre"><b>{eur(totalEsp)}</b><span>espèces encaissées</span></div>
        <div className="ad-chiffre"><b>{eur(totalAutres)}</b><span>autres moyens</span></div>
        <div className="ad-chiffre"><b>{du.length}</b><span>encaissements</span></div>
      </div>
      {!parPersonne.length ? <Vide titre="Aucun encaissement ce jour-là." /> : (
        <ul className="ad-liste">
          {parPersonne.map(([id, x]) => {
            const c = comptes[id] ?? '';
            const ecart = c.trim() ? Math.round((Number(c.replace(',', '.')) - x.esp) * 100) / 100 : null;
            return (
              <li key={id} className="ad-item ad-cloture">
                <div className="ad-item-txt">
                  <b>{nomPar(id)}</b>
                  <span>{x.nEsp} en espèces{x.nAutres ? ` · ${x.nAutres} autre(s) : ${eur(x.autres)}` : ''}</span>
                </div>
                <div className="ad-item-droite">
                  <b className="ad-montant">{eur(x.esp)}</b>
                  <label className="champ ad-compte-champ"><span>Compté</span>
                    <input className="input" inputMode="decimal" value={c} onChange={(e) => setComptes({ ...comptes, [id]: e.target.value.replace(/[^\d.,]/g, '') })} /></label>
                  {ecart !== null && !Number.isNaN(ecart) && <span className={`pastille ${ecart === 0 ? 'ok' : 'err'}`}>{ecart === 0 ? 'Juste' : `Écart ${eur(ecart)}`}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="small">Comptez la caisse de chaque personne, en sa présence, avant de remettre les espèces au trésorier.</p>
    </section>
  );
}
