'use client';
// Comptabilité : journal en partie double (export tableur pour le comptable), contrôle Débit = Crédit,
// grand livre par compte, plan comptable modifiable par la trésorerie.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Chargement, Ico, Puces, Vide, exporterCsv, messageErreur, type R } from '../outils';
import { ChoixPeriode, controleJournal, dateFr, eur2, libCategorie, libMoyen, libObjet, montantCsv, toutesLesLignes, usePeriode, type Ecriture } from './commun';
import { Exercices } from './Exercice';

type Sous = 'journal' | 'grandlivre' | 'plan';
const JOURNAUX: Record<string, string> = { CA: 'Caisse', BQ: 'Banque', HA: 'HelloAsso', OD: 'Opérations diverses' };

export default function Comptabilite() {
  const sb = createClient();
  const [sous, setSous] = useState<Sous>('journal');
  const [p, setP] = usePeriode('annee');
  const [lignes, setLignes] = useState<Ecriture[] | null>(null);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await toutesLesLignes<Ecriture>((de, a) => sb.rpc('export_comptable', { p_debut: p.debut, p_fin: p.fin }).range(de, a));
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setLignes(((data as Ecriture[]) ?? []).map((l) => ({ ...l, debit: Number(l.debit), credit: Number(l.credit) })));
  }, [sb, p.debut, p.fin]);
  useEffect(() => { if (sous !== 'plan') { setLignes(null); charger(); } }, [charger, sous]);
  const ctrl = useMemo(() => (lignes ? controleJournal(lignes) : null), [lignes]);

  return (
    <section className="ad-pile" aria-label="Comptabilité">
      <Puces label="Rubrique" valeur={sous} changer={setSous} options={[['journal', 'Journal et export'], ['grandlivre', 'Grand livre'], ['plan', 'Plan comptable']]} />
      {sous === 'journal' && <Exercices />}
      {sous === 'plan' ? <PlanComptable /> : (<>
        <div className="fin-entete"><ChoixPeriode p={p} changer={setP} /><button className="btn o sm" onClick={charger}>Actualiser</button></div>
        <p className="erreur" role="alert">{err}</p>
        {!lignes || !ctrl ? (!err && <Chargement texte="Préparation du journal…" />) : (<>
          <Controle ctrl={ctrl} />
          {sous === 'journal' ? <Journal lignes={lignes} debut={p.debut} fin={p.fin} equilibre={ctrl.equilibre} /> : <GrandLivre lignes={lignes} debut={p.debut} fin={p.fin} />}
        </>)}
      </>)}
    </section>
  );
}

function Controle({ ctrl }: { ctrl: ReturnType<typeof controleJournal> }) {
  return (
    <div className={`fin-controle ${ctrl.equilibre ? 'ok' : 'err'}`} role={ctrl.equilibre ? 'status' : 'alert'}>
      <div className="fin-controle-col"><span>Total débit</span><b>{eur2(ctrl.debit)}</b></div>
      <div className="fin-controle-signe" aria-hidden="true">{ctrl.equilibre ? '=' : '≠'}</div>
      <div className="fin-controle-col"><span>Total crédit</span><b>{eur2(ctrl.credit)}</b></div>
      <div className="fin-controle-verdict">
        <Ico n={ctrl.equilibre ? 'ok' : 'alerte'} taille={30} />
        <span>{ctrl.equilibre ? `Équilibré : chaque pièce est juste (${ctrl.n} lignes).`
          : <>Pas équilibré{ctrl.ecart ? ` (écart ${eur2(ctrl.ecart)})` : ''}.{ctrl.sansCompte.length ? ` ${ctrl.sansCompte.length} ligne(s) sans compte : complétez le plan comptable.` : ''}{ctrl.piecesKo.length ? ` Pièce(s) à vérifier : ${ctrl.piecesKo.slice(0, 6).join(', ')}.` : ''} N’envoyez pas cet export au comptable avant correction.</>}</span>
      </div>
    </div>
  );
}

const ENTETES = ['Journal', 'Date', 'Pièce', 'Compte', 'Libellé du compte', 'Libellé', 'Débit', 'Crédit', 'Analytique (pôle)', 'Tiers'];
const ligneCsv = (l: Ecriture) => [l.journal, dateFr(l.date_ecriture), l.piece, l.compte ?? '', l.libelle_compte ?? '', l.libelle, l.debit ? montantCsv(l.debit) : '', l.credit ? montantCsv(l.credit) : '', l.analytique ?? '', l.tiers ?? ''];

function Journal({ lignes, debut, fin, equilibre }: { lignes: Ecriture[]; debut: string; fin: string; equilibre: boolean }) {
  const [jl, setJl] = useState('tous');
  const [n, setN] = useState(150);
  const vus = lignes.filter((l) => jl === 'tous' || l.journal === jl);
  const presents = [...new Set(lignes.map((l) => l.journal))];
  const exporter = () => exporterCsv(`journal-comptable-dieme-kunda-${debut}-${fin}.csv`, ENTETES, lignes.map(ligneCsv));
  return (
    <div className="ad-pile">
      <div className="ad-barre">
        <button className="btn xl" onClick={exporter} disabled={!lignes.length}><Ico n="export" /> Exporter le journal (tableur)</button>
      </div>
      <p className="small">Fichier tableur (CSV, point-virgule, virgule décimale, UTF-8) : il s’ouvre directement dans Excel ou LibreOffice. {equilibre ? '' : 'Attention : le contrôle ci-dessus signale un déséquilibre.'}</p>
      {!lignes.length ? <Vide titre="Aucune écriture sur cette période." /> : (<>
        <Puces label="Journal" valeur={jl} changer={setJl} options={[['tous', 'Tous les journaux'], ...presents.map((k) => [k, `${k} · ${JOURNAUX[k] ?? k}`] as [string, string])]} />
        <div className="fin-table-defile">
          <table className="table fin-journal">
            <thead><tr><th>Jl</th><th>Date</th><th>Pièce</th><th>Compte</th><th>Libellé</th><th className="num">Débit</th><th className="num">Crédit</th></tr></thead>
            <tbody>
              {vus.slice(0, n).map((l, i) => (
                <tr key={i} className={!l.compte ? 'ko' : ''}>
                  <td>{l.journal}</td><td>{dateFr(l.date_ecriture)}</td><td className="fin-num">{l.piece}</td>
                  <td><b>{l.compte ?? '—'}</b><br /><span className="small">{l.libelle_compte ?? 'Compte manquant'}</span></td>
                  <td>{l.libelle}{l.analytique ? <span className="small"> · {l.analytique}</span> : null}</td>
                  <td className="num">{l.debit ? eur2(l.debit) : ''}</td><td className="num">{l.credit ? eur2(l.credit) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {vus.length > n && <button className="btn o" onClick={() => setN(n + 500)}>Afficher plus ({vus.length - n} lignes)</button>}
      </>)}
    </div>
  );
}

function GrandLivre({ lignes, debut, fin }: { lignes: Ecriture[]; debut: string; fin: string }) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  const comptes = useMemo(() => {
    const m = new Map<string, { compte: string; libelle: string; debit: number; credit: number; l: Ecriture[] }>();
    for (const l of lignes) {
      const k = l.compte ?? '—';
      const c = m.get(k) ?? { compte: k, libelle: l.libelle_compte ?? 'Compte manquant', debit: 0, credit: 0, l: [] };
      c.debit += l.debit; c.credit += l.credit; c.l.push(l); m.set(k, c);
    }
    return [...m.values()].sort((a, b) => a.compte.localeCompare(b.compte));
  }, [lignes]);
  const exporter = () => {
    const rows: any[][] = [];
    for (const c of comptes) {
      let solde = 0;
      for (const l of c.l) { solde += l.debit - l.credit; rows.push([c.compte, c.libelle, dateFr(l.date_ecriture), l.journal, l.piece, l.libelle, l.debit ? montantCsv(l.debit) : '', l.credit ? montantCsv(l.credit) : '', montantCsv(solde)]); }
      rows.push([c.compte, `Total ${c.libelle}`, '', '', '', '', montantCsv(c.debit), montantCsv(c.credit), montantCsv(c.debit - c.credit)]);
    }
    exporterCsv(`grand-livre-dieme-kunda-${debut}-${fin}.csv`, ['Compte', 'Libellé du compte', 'Date', 'Journal', 'Pièce', 'Libellé', 'Débit', 'Crédit', 'Solde progressif'], rows);
  };
  if (!lignes.length) return <Vide titre="Aucune écriture sur cette période." />;
  return (
    <div className="ad-pile">
      <div className="ad-barre"><button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter le grand livre (tableur)</button></div>
      <div className="fin-table-defile">
        <table className="table fin-gl">
          <thead><tr><th>Compte</th><th className="num">Débit</th><th className="num">Crédit</th><th className="num">Solde</th></tr></thead>
          <tbody>
            {comptes.map((c) => {
              const solde = Math.round((c.debit - c.credit) * 100) / 100;
              return (
                <Fragment key={c.compte}>
                  <tr className="fin-gl-compte">
                    <td><button className="fin-gl-ouvrir" aria-expanded={ouvert === c.compte} onClick={() => setOuvert(ouvert === c.compte ? null : c.compte)}>
                      <Ico n="suite" taille={20} /><b>{c.compte}</b> {c.libelle} <span className="small">({c.l.length})</span></button></td>
                    <td className="num">{eur2(c.debit)}</td><td className="num">{eur2(c.credit)}</td>
                    <td className="num"><b>{eur2(Math.abs(solde))}</b> <span className="small">{solde > 0 ? 'débiteur' : solde < 0 ? 'créditeur' : 'soldé'}</span></td>
                  </tr>
                  {ouvert === c.compte && c.l.map((l, i) => (
                    <tr key={i} className="fin-gl-ligne"><td>{dateFr(l.date_ecriture)} · {l.journal} · <span className="fin-num">{l.piece}</span> · {l.libelle}</td>
                      <td className="num">{l.debit ? eur2(l.debit) : ''}</td><td className="num">{l.credit ? eur2(l.credit) : ''}</td><td /></tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Plan comptable */
const libCle = (cle: string) => {
  const [t, k] = cle.split(':');
  if (t === 'produit') return `Recette · ${libObjet(k)}`;
  if (t === 'tresorerie') return k === 'banque' ? 'Trésorerie · Banque (dépôts)' : `Trésorerie · ${libMoyen(k)}`;
  if (t === 'charge') return `Dépense · ${libCategorie(k)}`;
  return cle;
};

function PlanComptable() {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [modifs, setModifs] = useState<Record<string, R>>({});
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('plan_comptable').select('*').order('cle');
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setListe((data as R[]) ?? []); setModifs({});
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const ordre = (c: string) => (c.startsWith('produit') ? 0 : c.startsWith('charge') ? 1 : 2);
  const tri = [...(liste ?? [])].sort((a, b) => ordre(a.cle) - ordre(b.cle) || a.cle.localeCompare(b.cle));
  const val = (r: R, k: string) => (modifs[r.cle]?.[k] ?? r[k] ?? '') as string;
  const ch = (r: R, k: string, v: string) => setModifs((m) => ({ ...m, [r.cle]: { ...(m[r.cle] ?? {}), [k]: v } }));
  const invalides = Object.entries(modifs).filter(([, v]) => (v.compte !== undefined && !/^[0-9]{3,8}$/.test(v.compte)) || (v.libelle !== undefined && !String(v.libelle).trim()));
  const enregistrer = async () => {
    setEnvoi(true); setErr(''); setMsg('');
    for (const [cle, v] of Object.entries(modifs)) {
      const champs: R = {};
      if (v.compte !== undefined) champs.compte = v.compte.trim();
      if (v.libelle !== undefined) champs.libelle = String(v.libelle).trim();
      if (v.journal !== undefined) champs.journal = v.journal || null;
      const { data, error } = await sb.from('plan_comptable').update(champs).eq('cle', cle).select('cle');
      if (error || !data?.length) { setEnvoi(false); setErr(`${libCle(cle)} : ${error ? messageErreur(error) : 'rien n’a été enregistré (droits de trésorerie requis).'}`); return; }
    }
    setEnvoi(false); setMsg(`Plan comptable enregistré le ${new Date().toLocaleDateString('fr-FR')} (${Object.keys(modifs).length} ligne(s)).`); charger();
  };
  return (
    <div className="ad-pile">
      <div className="fin-alerte petite" role="note"><Ico n="alerte" />
        <span><b>À modifier avec le comptable.</b> Le plan comptable s’applique à tout le journal, y compris aux périodes passées déjà exportées. Un compte faux déséquilibre les exports. Notez chaque changement.</span></div>
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!liste ? (!err && <Chargement />) : (
        <div className="fin-table-defile">
          <table className="table fin-plan">
            <thead><tr><th>Utilisé pour</th><th>N° de compte</th><th>Libellé du compte</th><th>Journal</th></tr></thead>
            <tbody>{tri.map((r) => {
              const bad = !/^[0-9]{3,8}$/.test(val(r, 'compte'));
              return (
                <tr key={r.cle} className={modifs[r.cle] ? 'modifie' : ''}>
                  <td><b>{libCle(r.cle)}</b></td>
                  <td><input className="input fin-compte" inputMode="numeric" value={val(r, 'compte')} aria-invalid={bad} aria-label={`Compte : ${libCle(r.cle)}`} onChange={(e) => ch(r, 'compte', e.target.value.replace(/\D/g, '').slice(0, 8))} /></td>
                  <td><input className="input" value={val(r, 'libelle')} aria-label={`Libellé : ${libCle(r.cle)}`} onChange={(e) => ch(r, 'libelle', e.target.value)} /></td>
                  <td>{r.cle.startsWith('tresorerie') ? (
                    <select className="input" value={val(r, 'journal')} aria-label={`Journal : ${libCle(r.cle)}`} onChange={(e) => ch(r, 'journal', e.target.value)}>
                      <option value="">—</option>{Object.entries(JOURNAUX).map(([k, l]) => <option key={k} value={k}>{k} · {l}</option>)}
                    </select>) : <span className="small">Selon le moyen</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {Object.keys(modifs).length > 0 && (
        <div className="fin-barre-collante">
          {invalides.length > 0 && <p className="erreur">Un numéro de compte a de 3 à 8 chiffres, et chaque libellé est rempli.</p>}
          <button className="btn o sm" onClick={() => setModifs({})}>Annuler les changements</button>
          <button className="btn xl" disabled={envoi || invalides.length > 0} onClick={enregistrer}>{envoi ? 'Enregistrement…' : `Enregistrer ${Object.keys(modifs).length} changement(s)`}</button>
        </div>
      )}
      <p className="small">Les comptes de produits commencent par 7, les charges par 6, la trésorerie par 5 ; HelloAsso est suivi en 467 jusqu’au versement. Les écarts de dépôt passent en 658000 / 758000.</p>
    </div>
  );
}

