'use client';
// tresorerie (P20-6) : pointage du relevé bancaire. La trésorière exporte le relevé en CSV depuis l'espace de la banque (rien
// n'est connecté, Qonto n'est jamais appelé), le dépose ici : les opérations sont rapprochées des comptes (référence, montant,
// date), le solde de la banque est comparé au solde comptable, les écarts sont listés. Aucun numéro de compte n'est gardé.
// RPC : importer_releve, releves_liste, releve_detail, releve_candidats, pointer_ligne_releve, depointer_ligne_releve,
//       classer_ligne_releve, supprimer_releve.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { decoderReleve, lireReleve, type Lecture } from '@/lib/releve';
import { confirmer } from '@/components/Confirmer';
import { Chargement, Feuille, Ico, Vide, eur, messageErreur, type R } from '../outils';
import { Tuile, dateFr, lireMontant } from './commun';

const GENRES: Record<string, string> = { paiement: 'Reçu', depot: 'Dépôt', depense: 'Dépense', versement_avenir: 'Prêt du Fonds', remboursement_avenir: 'Remboursement du Fonds' };
const NATURES: Record<string, string> = { versement_helloasso: 'Versement HelloAsso (passé en compta)', frais_bancaires: 'Frais bancaires (à saisir en dépense)', autre: 'Autre (expliqué)' };

export default function Releve() {
  const sb = createClient();
  const [liste, setListe] = useState<R[] | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [lecture, setLecture] = useState<(Lecture & { fichier: string }) | null>(null);
  const [solde, setSolde] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('releves_liste');
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setListe((data as R[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const lireFichier = async (f: File | undefined) => {
    setMsg(''); setErr('');
    if (!f) return;
    if (f.size > 3_000_000) { setErr('Fichier trop lourd : exportez un mois à la fois.'); return; }
    const l = lireReleve(decoderReleve(await f.arrayBuffer()));
    if (l.erreur) { setErr(l.erreur); setLecture(null); return; }
    setLecture({ ...l, fichier: f.name });
  };
  const importer = async () => {
    if (!lecture?.lignes.length) return;
    const s = solde.trim() ? lireMontant(solde) : null;
    if (s !== null && !Number.isFinite(s)) { setErr('Solde illisible.'); return; }
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('importer_releve', { p_fichier: lecture.fichier, p_lignes: lecture.lignes, p_solde_final: s });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    const r = data as R;
    setMsg(`Relevé importé : ${r.lignes} opération(s) du ${dateFr(r.du)} au ${dateFr(r.au)}, ${r.pointees} pointée(s) d’office${r.doublons ? `, ${r.doublons} déjà importée(s) ignorée(s)` : ''}.`);
    setLecture(null); setSolde(''); await charger(); setOuvert(r.id);
  };

  if (ouvert) return <DetailReleve id={ouvert} retour={() => { setOuvert(null); charger(); }} />;
  return (
    <section className="ad-pile" aria-label="Relevé bancaire">
      <div className="panneau ad-pile">
        <h2 className="ad-h2" style={{ margin: 0 }}>Pointer un relevé</h2>
        <p className="small" style={{ margin: 0 }}>Dans l’espace de la banque, exportez le relevé du mois au format CSV (tableur), puis déposez le fichier ici. Rien n’est connecté à la banque. Seuls la date, le libellé, le montant et la référence sont lus ; les numéros de compte sont masqués. Une opération n’est pointée d’office que si sa référence, le n° du reçu ou le nom du membre se retrouve dans le libellé, au montant exact ; sinon elle vous est proposée, à confirmer.</p>
        <label className="champ"><span>Fichier du relevé (.csv)</span>
          <input className="input" type="file" accept=".csv,.txt,text/csv" onChange={(e) => lireFichier(e.target.files?.[0])} /></label>
        {lecture && (<>
          <p style={{ margin: 0 }}><b>{lecture.lignes.length}</b> opération(s) lue(s) dans « {lecture.fichier} »{lecture.ignorees ? ` · ${lecture.ignorees} ligne(s) sans date ou sans montant ignorée(s)` : ''}.
            Entrées {eur(lecture.lignes.filter((l) => l.montant > 0).reduce((s, l) => s + l.montant, 0))}, sorties {eur(-lecture.lignes.filter((l) => l.montant < 0).reduce((s, l) => s + l.montant, 0))}.</p>
          <label className="champ"><span>Solde du compte à la fin du relevé (€, lu sur le relevé)</span>
            <input className="input" inputMode="decimal" value={solde} onChange={(e) => setSolde(e.target.value.replace(/[^\d.,-]/g, ''))} placeholder="Facultatif, mais nécessaire pour comparer les soldes" /></label>
          <button className="btn" disabled={envoi || !lecture.lignes.length} onClick={importer}>{envoi ? 'Import…' : `Importer et pointer ${lecture.lignes.length} opération(s)`}</button>
        </>)}
        {err && <p className="erreur" role="alert">{err}</p>}
        {msg && <p className="succes" role="status">{msg}</p>}
      </div>
      {!liste ? (!err && <Chargement />) : !liste.length ? <Vide titre="Aucun relevé importé." texte="Le premier relevé pointé donnera le solde de la banque face aux comptes." /> : (
        <ul className="ad-liste">
          {liste.map((r) => (
            <li key={r.id}>
              <button className="ad-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOuvert(r.id)}>
                <div className="ad-item-txt"><b>Du {dateFr(r.du)} au {dateFr(r.au)}</b>
                  <span>{r.lignes} opération(s){r.fichier ? ` · ${r.fichier}` : ''} · importé le {fmtDate(r.importe_le, { dateStyle: 'short' })} par {r.importe_par ?? '—'}</span></div>
                <div className="ad-item-droite"><span className={`pastille ${Number(r.non_pointees) ? 'att' : 'ok'}`}>{Number(r.non_pointees) ? `${r.non_pointees} à voir` : 'Tout pointé'}</span></div>
              </button>
            </li>))}
        </ul>)}
    </section>
  );
}

function DetailReleve({ id, retour }: { id: string; retour: () => void }) {
  const sb = createClient();
  const [d, setD] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [ligne, setLigne] = useState<R | null>(null);
  const [filtre, setFiltre] = useState<'a_voir' | 'toutes'>('a_voir');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('releve_detail', { p_releve: id });
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setD(data as R);
  }, [sb, id]);
  useEffect(() => { charger(); }, [charger]);
  const agir = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await sb.rpc(fn, args);
    if (error) { setErr(messageErreur(error)); return false; }
    setLigne(null); await charger(); return true;
  };
  if (!d) return err ? <p className="erreur">{err}</p> : <Chargement />;
  const s = d.soldes ?? {};
  const lignes = ((d.lignes as R[]) ?? []).filter((l) => filtre === 'toutes' || (!l.pointe_id && !l.nature));
  const csb = (d.compta_sans_banque as R[]) ?? [];
  const restant = s.ecart_restant == null ? null : Number(s.ecart_restant);
  return (
    <section className="ad-pile" aria-label="Rapprochement">
      <div className="ad-barre"><button className="btn o sm" onClick={retour}>← Les relevés</button>
        <button className="btn o sm" onClick={async () => { if (await confirmer({ question: 'Retirer ce relevé ?', detail: 'Ses pointages sont retirés aussi. Vous pourrez le réimporter.', oui: 'Retirer', non: 'Garder' }) && await agir('supprimer_releve', { p_releve: id })) retour(); }}>Retirer ce relevé</button></div>
      <h2 className="ad-h2">Relevé du {dateFr(d.releve.du)} au {dateFr(d.releve.au)}</h2>
      <div className="fin-tuiles">
        <Tuile libelle="Solde de la banque" valeur={s.banque == null ? '—' : eur(s.banque)} detail={s.banque == null ? 'Non saisi à l’import' : `Au ${dateFr(d.releve.au)}`} />
        <Tuile libelle="Solde comptable (512)" valeur={eur(s.comptable)} detail="Mêmes écritures que la Comptabilité" />
        <Tuile libelle="Sur le relevé, pas dans les comptes" valeur={eur(s.banque_sans_compta)} ton={Number(s.banque_sans_compta) ? 'att' : 'ok'} />
        <Tuile libelle="Dans les comptes, pas sur le relevé" valeur={eur(s.compta_sans_banque)} ton={Number(s.compta_sans_banque) ? 'att' : 'ok'} />
        <Tuile libelle="Écart qui reste à expliquer" valeur={restant == null ? '—' : eur(restant)} ton={restant == null ? '' : restant === 0 ? 'ok' : 'err'}
          detail={restant == null ? 'Saisissez le solde à l’import' : restant === 0 ? 'Le rapprochement tombe juste' : 'Solde d’ouverture du compte, ou opérations d’avant le relevé'} />
      </div>
      {err && <p className="erreur" role="alert">{err}</p>}
      <div className="puces" role="radiogroup" aria-label="Lignes">
        <button type="button" className="puce-choix" aria-pressed={filtre === 'a_voir'} onClick={() => setFiltre('a_voir')}>À voir</button>
        <button type="button" className="puce-choix" aria-pressed={filtre === 'toutes'} onClick={() => setFiltre('toutes')}>Toutes les lignes</button>
      </div>
      {!lignes.length ? <Vide titre="Tout est pointé ou expliqué." icone="ok" /> : (
        <div className="fin-table-defile"><table className="table">
          <thead><tr><th>Date</th><th>Libellé</th><th className="num">Montant</th><th>Dans les comptes</th><th /></tr></thead>
          <tbody>{lignes.map((l) => (
            <tr key={l.id}><td>{dateFr(l.date)}</td><td>{l.libelle}{l.reference ? <span className="small"> · {l.reference}</span> : null}</td>
              <td className={`num ${Number(l.montant) < 0 ? 'negatif' : ''}`}>{eur(l.montant)}</td>
              <td>{l.pointe_id ? <><span className="pastille ok">{l.auto ? 'Pointé d’office' : 'Pointé'}</span> <span className="small">{GENRES[l.pointe_type] ?? l.pointe_type} · {l.pointe_libelle}</span></>
                : l.nature ? <><span className="pastille">{NATURES[l.nature]}</span>{l.note ? <span className="small"> · {l.note}</span> : null}</>
                : l.propose_libelle ? <><span className="pastille att">À confirmer</span> <span className="small">Proposé : {GENRES[l.propose_type] ?? l.propose_type} · {l.propose_libelle}</span></>
                : <span className="pastille att">À voir</span>}</td>
              <td>{l.pointe_id || l.nature ? <button className="lien" onClick={() => agir('depointer_ligne_releve', { p_ligne: l.id })}>Défaire</button>
                : <div className="ad-barre">{l.propose_libelle && <button className="btn sm" onClick={() => agir('pointer_ligne_releve', { p_ligne: l.id, p_genre: l.propose_type, p_id: l.propose_id })}>Confirmer</button>}
                  <button className="btn o sm" onClick={() => setLigne(l)}>{l.propose_libelle ? 'Autre' : 'Pointer'}</button></div>}</td></tr>))}
          </tbody></table></div>)}
      <h3 className="ad-h2">Dans les comptes, pas sur le relevé ({csb.length})</h3>
      <p className="small" style={{ margin: 0 }}>Dépôts pas encore crédités, virements attendus, chèques émis pas encore débités… ou une écriture à corriger.</p>
      {csb.length > 0 && <ul className="fin-liste" style={{ margin: 0, paddingLeft: 18 }}>{csb.map((m) => <li key={`${m.genre}-${m.id}`}>{dateFr(m.date)} · {GENRES[m.genre] ?? m.genre} · {m.libelle} · <b>{eur(m.montant)}</b></li>)}</ul>}
      {ligne && <FeuillePointer l={ligne} fermer={() => setLigne(null)} agir={agir} />}
    </section>
  );
}

function FeuillePointer({ l, fermer, agir }: { l: R; fermer: () => void; agir: (fn: string, a: Record<string, unknown>) => Promise<boolean> }) {
  const sb = createClient();
  const [c, setC] = useState<R[] | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { sb.rpc('releve_candidats', { p_ligne: l.id }).then(({ data }) => setC((data as R[]) ?? [])); }, [sb, l.id]);
  const memes = (c ?? []).filter((x) => x.meme_montant);
  return (
    <Feuille titre={`Pointer : ${eur(l.montant)} le ${dateFr(l.date)}`} ouverte fermer={fermer}>
      <div className="ad-pile">
        <p style={{ margin: 0 }}>{l.libelle}</p>
        <h3 className="ad-h2">Même montant dans les comptes</h3>
        {!c ? <Chargement /> : !memes.length ? <p className="muted">Rien au même montant, pas encore pointé. Saisissez l’opération qui manque (dépense, reçu) puis revenez, ou classez la ligne ci-dessous.</p> : (
          <ul className="ad-liste">{memes.map((m) => (
            <li key={`${m.genre}-${m.id}`} className="ad-item"><div className="ad-item-txt"><b>{GENRES[m.genre] ?? m.genre} · {m.libelle}</b><span>{dateFr(m.date)}{m.reference ? ` · réf. ${m.reference}` : ''}</span></div>
              <button className="btn sm" onClick={() => agir('pointer_ligne_releve', { p_ligne: l.id, p_genre: m.genre, p_id: m.id })}>C’est elle</button></li>))}</ul>)}
        <h3 className="ad-h2">Pas de contrepartie</h3>
        <label className="champ"><span>Explication (obligatoire pour « Autre »)</span><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="ad-barre">
          {Number(l.montant) > 0 && <button className="btn o sm" onClick={() => agir('classer_ligne_releve', { p_ligne: l.id, p_nature: 'versement_helloasso', p_note: note || null })}><Ico n="nuage" taille={18} /> Versement HelloAsso</button>}
          {Number(l.montant) < 0 && <button className="btn o sm" onClick={() => agir('classer_ligne_releve', { p_ligne: l.id, p_nature: 'frais_bancaires', p_note: note || null })}>Frais bancaires</button>}
          <button className="btn o sm" disabled={note.trim().length < 5} onClick={() => agir('classer_ligne_releve', { p_ligne: l.id, p_nature: 'autre', p_note: note })}>Autre</button>
        </div>
        <p className="small" style={{ margin: 0 }}>Un versement HelloAsso classé passe en comptabilité (banque / HelloAsso). Des frais bancaires se saisissent en dépense (catégorie « Frais bancaires »), puis se pointent ici.</p>
      </div>
    </Feuille>
  );
}
