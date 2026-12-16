'use client';
// Dépenses : les pôles proposent (non validées), la trésorerie saisit (validée d'office), valide ou annule avec motif.
// Justificatifs (photo ou PDF) dans le dossier privé « justificatifs » ; consultation par lien signé.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { usePolesCouleurs } from '@/components/activites/commun';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, correspond, eur, exporterCsv, jourDe, messageErreur, useAdmin, vibrer, type R } from '../outils';
import { CATEGORIES, MOYENS_DEPENSE, couleurCategorie, dateFr, infoPole, libCategorie, libMoyen, lireMontant, montantCsv, saisieMontant, toutesLesLignes, useNoms } from './commun';

type Filtre = 'a_valider' | 'validees' | 'annulees' | 'toutes';
const etat = (d: R): Filtre => (d.annule_le ? 'annulees' : d.valide_le ? 'validees' : 'a_valider');
const PASTILLE: Record<string, [string, string]> = { a_valider: ['att', 'À valider'], validees: ['ok', 'Validée'], annulees: ['err', 'Annulée'] };

/** Ouvre un justificatif par lien signé (5 minutes). */
export async function ouvrirJustificatif(chemin: string) {
  const sb = createClient();
  const fen = window.open('', '_blank');
  const { data, error } = await sb.storage.from('justificatifs').createSignedUrl(chemin, 300);
  if (error || !data?.signedUrl) { fen?.close(); alert('Le justificatif n’a pas pu être ouvert. Vérifiez vos droits ou la connexion.'); return; }
  if (fen) fen.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

/* ---------------------------------------------------------------- Trésorerie */
export default function Depenses({ filtre: f0 }: { filtre?: string }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [liste, setListe] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [filtre, setFiltre] = useState<Filtre>((['a_valider', 'validees', 'annulees', 'toutes'] as Filtre[]).includes(f0 as Filtre) ? f0 as Filtre : 'toutes');
  const [q, setQ] = useState('');
  const [saisie, setSaisie] = useState(false);
  const [annuler, setAnnuler] = useState<R | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await toutesLesLignes((de, a) => sb.from('depenses').select('*').order('date_depense', { ascending: false }).order('created_at', { ascending: false }).order('id').range(de, a));
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setListe((data as R[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const nomPar = useNoms(useMemo(() => (liste ?? []).flatMap((d) => [d.saisi_par, d.valide_par]), [liste]));
  const n = (k: Filtre) => (liste ?? []).filter((d) => k === 'toutes' || etat(d) === k).length;
  const vus = (liste ?? []).filter((d) => (filtre === 'toutes' || etat(d) === filtre) && correspond(q, d.libelle, d.fournisseur, libCategorie(d.categorie), d.reference, infoPole(poles, d.pole_id).nom));
  const total = vus.filter((d) => !d.annule_le).reduce((s, d) => s + Number(d.montant), 0);

  const valider = async (d: R) => {
    const { error } = await sb.rpc('valider_depense', { p_depense: d.id });
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(40); setMsg(`Dépense « ${d.libelle} » validée.`); charger();
  };
  const exporter = () => exporterCsv(`depenses-dieme-kunda-${aujourdhui()}.csv`,
    ['Date', 'Libellé', 'Fournisseur', 'Catégorie', 'Pôle', 'Montant', 'Moyen', 'Référence', 'Justificatif', 'État', 'Saisie par', 'Validée par', 'Validée le', 'Motif d’annulation'],
    vus.map((d) => [dateFr(d.date_depense), d.libelle, d.fournisseur ?? '', libCategorie(d.categorie), infoPole(poles, d.pole_id).nom, montantCsv(d.montant), libMoyen(d.moyen),
      d.reference ?? '', d.justificatif ? 'oui' : 'non', PASTILLE[etat(d)][1], nomPar(d.saisi_par), d.valide_par ? nomPar(d.valide_par) : '', d.valide_le ? dateFr(jourDe(d.valide_le)) : '', d.motif_annulation ?? '']));

  return (
    <section className="ad-pile" aria-label="Dépenses">
      <div className="ad-barre">
        <button className="btn xl" onClick={() => { setMsg(''); setSaisie(true); }}><Ico n="ajout" /> Saisir une dépense</button>
      </div>
      <Puces label="État" valeur={filtre} changer={setFiltre}
        options={[['a_valider', 'À valider', n('a_valider')], ['validees', 'Validées', n('validees')], ['annulees', 'Annulées', n('annulees')], ['toutes', 'Toutes', n('toutes')]]} />
      <div className="ad-barre">
        <input className="input" type="search" placeholder="Libellé, fournisseur, pôle…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher une dépense" />
        <button className="btn o sm" onClick={exporter} disabled={!vus.length}><Ico n="export" /> Exporter (tableur)</button>
      </div>
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!liste ? (!err && <Chargement />) : (<>
        <p className="ad-resume"><b>{vus.length}</b> dépense{vus.length > 1 ? 's' : ''} · <b>{eur(total)}</b>{filtre === 'toutes' ? ' (hors annulées)' : ''}</p>
        {!vus.length ? <Vide titre={filtre === 'a_valider' ? 'Aucune dépense en attente.' : 'Aucune dépense.'} /> : (
          <ul className="ad-liste">
            {vus.map((d) => <LigneDepense key={d.id} d={d} nomPar={nomPar} poles={poles}
              actions={etat(d) === 'a_valider' ? <><button className="btn sm" onClick={() => valider(d)}><Ico n="ok" /> Valider</button><button className="btn o sm ad-danger-o" onClick={() => setAnnuler(d)}>Annuler</button></>
                : etat(d) === 'validees' && !d.depot_id ? <button className="btn o sm ad-danger-o" onClick={() => setAnnuler(d)}>Annuler</button> : null} />)}
          </ul>
        )}
      </>)}
      {saisie && <FeuilleDepense fermer={() => setSaisie(false)} fait={(m) => { setSaisie(false); setMsg(m); charger(); }} />}
      {annuler && <FeuilleAnnuler d={annuler} fermer={() => setAnnuler(null)} fait={() => { setMsg(`Dépense « ${annuler.libelle} » annulée.`); setAnnuler(null); charger(); }} />}
    </section>
  );
}

function LigneDepense({ d, nomPar, poles, actions }: { d: R; nomPar: (id?: string | null) => string; poles: { id: string; nom: string; couleur: string }[]; actions?: ReactNode }) {
  const [cls, lib] = PASTILLE[etat(d)];
  const pl = infoPole(poles, d.pole_id);
  return (
    <li className={`ad-item fin-depense${d.annule_le ? ' annulee' : ''}`}>
      <span className="fin-cat" style={{ background: couleurCategorie(d.categorie) }} aria-hidden="true" />
      <div className="ad-item-txt">
        <b>{d.libelle}</b>
        <span>{fmtDate(d.date_depense, { dateStyle: 'medium' })} · {libCategorie(d.categorie)}{d.fournisseur ? ` · ${d.fournisseur}` : ''} · {libMoyen(d.moyen)}{d.reference ? ` · réf. ${d.reference}` : ''}</span>
        <span>{d.pole_id ? <span className="fin-pole"><i style={{ background: pl.couleur }} aria-hidden="true" />{pl.nom}</span> : 'Sans pôle'} · saisie par {nomPar(d.saisi_par)}{d.valide_par ? ` · validée par ${nomPar(d.valide_par)}` : ''}</span>
        {d.motif_annulation && <span className="fin-motif">Motif d’annulation : {d.motif_annulation}</span>}
      </div>
      <div className="ad-item-droite">
        <b className="ad-montant">{eur(d.montant)}</b>
        <span className={`pastille ${cls}`}>{lib}</span>
        {d.justificatif ? <button className="btn o sm" onClick={() => ouvrirJustificatif(d.justificatif)}><Ico n="piece" /> Justificatif</button> : <span className="pastille att">Sans justificatif</span>}
        {actions}
      </div>
    </li>
  );
}

function FeuilleAnnuler({ d, fermer, fait }: { d: R; fermer: () => void; fait: () => void }) {
  const sb = createClient();
  const [motif, setMotif] = useState('');
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const go = async () => {
    setEnvoi(true);
    const { error } = await sb.rpc('annuler_depense', { p_depense: d.id, p_motif: motif.trim() });
    setEnvoi(false);
    if (error) setErr(messageErreur(error)); else fait();
  };
  return (
    <Feuille titre="Annuler la dépense" ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein danger" disabled={motif.trim().length < 3 || envoi} onClick={go}>{envoi ? 'Enregistrement…' : 'Annuler la dépense'}</button></>}>
      <p>« {d.libelle} » · {eur(d.montant)}. La dépense reste visible, marquée « Annulée », et sort des comptes.</p>
      <label className="champ"><span>Motif (obligatoire)</span><input className="input" value={motif} maxLength={200} onChange={(e) => setMotif(e.target.value)} placeholder="Par exemple : doublon, achat remboursé par le fournisseur" /></label>
    </Feuille>
  );
}

/* ---------------------------------------------------------------- Saisie / proposition d'une dépense */
export function FeuilleDepense({ pole, fermer, fait }: { pole?: string; fermer: () => void; fait: (m: string) => void }) {
  const sb = createClient();
  const { moi, tresorerie } = useAdmin();
  const poles = usePolesCouleurs();
  const [date, setDate] = useState(aujourdhui());
  const [montant, setMontant] = useState('');
  const [categorie, setCategorie] = useState('');
  const [libelle, setLibelle] = useState('');
  const [fournisseur, setFournisseur] = useState('');
  const [poleId, setPoleId] = useState(pole ?? '');
  const [moyen, setMoyen] = useState<string>('virement');
  const [reference, setReference] = useState('');
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const m = lireMontant(montant);
  const ok = Number.isFinite(m) && m > 0 && !!categorie && libelle.trim().length >= 2 && !!date && (tresorerie || !!poleId) && !envoi;
  const valider = async () => {
    if (!ok) return;
    if (fichier && fichier.size > 10 * 1024 * 1024) { setErr('Le justificatif dépasse 10 Mo. Prenez une photo moins lourde.'); return; }
    setEnvoi(true); setErr('');
    let chemin: string | null = null;
    if (fichier) {
      const ext = (fichier.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
      chemin = `${moi.id}/${date}-${Date.now()}.${ext}`;
      const up = await sb.storage.from('justificatifs').upload(chemin, fichier, { contentType: fichier.type || undefined, upsert: false });
      if (up.error) { setEnvoi(false); setErr(`Le justificatif n’a pas pu être envoyé : ${messageErreur(up.error)}`); return; }
    }
    const { error } = await sb.rpc('ajouter_depense', { p_date: date, p_montant: m, p_categorie: categorie, p_libelle: libelle.trim(),
      p_fournisseur: fournisseur.trim() || null, p_pole: poleId || null, p_moyen: moyen, p_reference: reference.trim() || null, p_justificatif: chemin, p_evenement: null });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(60);
    fait(tresorerie ? `Dépense de ${eur(m)} enregistrée et validée.` : `Dépense de ${eur(m)} proposée : la trésorerie la validera.`);
  };
  return (
    <Feuille titre={tresorerie ? 'Saisir une dépense' : 'Proposer une dépense'} ouverte fermer={fermer} large
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!ok} onClick={valider}>{envoi ? 'Enregistrement…' : tresorerie ? `Enregistrer ${Number.isFinite(m) && m > 0 ? eur(m) : ''}` : `Proposer ${Number.isFinite(m) && m > 0 ? eur(m) : ''}`}</button></>}>
      <div className="ad-pile">
        {!tresorerie && <p className="small">Votre proposition sera relue et validée par la trésorerie. Joignez la facture ou le ticket : sans justificatif, pas de remboursement.</p>}
        <div className="grille2 fin-grille">
          <label className="champ"><span>Montant (€)</span><input className="input fin-gros" inputMode="decimal" value={montant} onChange={(e) => setMontant(saisieMontant(e.target.value))} placeholder="0,00" /></label>
          <label className="champ"><span>Date de la dépense</span><input className="input" type="date" value={date} max={aujourdhui()} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <fieldset className="ad-fs"><legend className="lab">Catégorie</legend>
          <div className="tuiles petites">
            {CATEGORIES.map(([k, l, s]) => (
              <button key={k} type="button" className="tuile fin-tuile-cat" aria-pressed={categorie === k} onClick={() => setCategorie(k)}>
                <i style={{ background: couleurCategorie(k) }} aria-hidden="true" /><b>{l}</b><span>{s}</span></button>
            ))}
          </div>
        </fieldset>
        <label className="champ"><span>Libellé</span><input className="input" value={libelle} maxLength={200} onChange={(e) => setLibelle(e.target.value)} placeholder="Par exemple : location du car pour la sortie" /></label>
        <div className="grille2 fin-grille">
          <label className="champ"><span>Fournisseur</span><input className="input" value={fournisseur} maxLength={120} onChange={(e) => setFournisseur(e.target.value)} placeholder="Facultatif" /></label>
          <label className="champ"><span>Pôle</span>
            <select className="input" value={poleId} disabled={!!pole} onChange={(e) => setPoleId(e.target.value)}>
              {tresorerie && <option value="">Sans pôle (bureau)</option>}
              {!tresorerie && !poleId && <option value="">Choisir…</option>}
              {poles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select></label>
        </div>
        <fieldset className="ad-fs"><legend className="lab">Payé par</legend>
          <div className="puces">{MOYENS_DEPENSE.map((k) => <button key={k} type="button" className="puce-choix" aria-pressed={moyen === k} onClick={() => setMoyen(k)}>{libMoyen(k)}</button>)}</div>
        </fieldset>
        <label className="champ"><span>Référence (n° de facture, de chèque…)</span><input className="input" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="Facultatif" /></label>
        <label className="champ fin-fichier"><span>Justificatif (photo ou PDF, 10 Mo au plus)</span>
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFichier(e.target.files?.[0] ?? null)} />
          <small>{fichier ? `${fichier.name} · ${Math.ceil(fichier.size / 1024)} Ko` : 'Sur téléphone, vous pouvez prendre la photo directement.'}</small>
        </label>
      </div>
    </Feuille>
  );
}

/* ---------------------------------------------------------------- Dépenses d'un pôle (responsable, adjoint) */
export function DepensesPole({ pole }: { pole: string }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [liste, setListe] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [saisie, setSaisie] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('depenses').select('*').eq('pole_id', pole).order('date_depense', { ascending: false }).limit(300);
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setListe((data as R[]) ?? []);
  }, [sb, pole]);
  useEffect(() => { charger(); }, [charger]);
  const nomPar = useNoms(useMemo(() => (liste ?? []).flatMap((d) => [d.saisi_par, d.valide_par]), [liste]));
  const annee = aujourdhui().slice(0, 4);
  const validees = (liste ?? []).filter((d) => d.valide_le && !d.annule_le && String(d.date_depense).startsWith(annee));
  const attente = (liste ?? []).filter((d) => !d.valide_le && !d.annule_le);
  return (
    <section className="ad-pile" aria-labelledby="t-pole-dep">
      <div className="ad-titre"><h2 id="t-pole-dep" className="ad-h2" style={{ margin: 0 }}>Les dépenses du pôle</h2>
        <button className="btn o sm" onClick={() => { setMsg(''); setSaisie(true); }}><Ico n="ajout" /> Proposer une dépense</button></div>
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!liste ? (!err && <Chargement />) : (<>
        <div className="ad-chiffres">
          <div className="ad-chiffre"><b>{eur(validees.reduce((s, d) => s + Number(d.montant), 0))}</b><span>validées en {annee}</span></div>
          <div className={`ad-chiffre${attente.length ? ' alerte' : ''}`}><b>{attente.length}</b><span>en attente de validation</span></div>
        </div>
        {!liste.length ? <p className="muted">Aucune dépense pour le moment.</p> : (
          <ul className="ad-liste">{liste.slice(0, 30).map((d) => <LigneDepense key={d.id} d={d} nomPar={nomPar} poles={poles} />)}</ul>
        )}
      </>)}
      {saisie && <FeuilleDepense pole={pole} fermer={() => setSaisie(false)} fait={(m) => { setSaisie(false); setMsg(m); charger(); }} />}
    </section>
  );
}
