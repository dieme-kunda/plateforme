'use client';
// Dépenses : toute dépense est proposée, jamais validée d'office (fin1). Règle unique du double accord (accords.ts) :
// au profit d'une famille ou à partir du seuil, la présidence ET la trésorière ; sinon un accord, jamais celui de qui l'a saisie.
// Justificatifs (photo ou PDF) dans le dossier privé « justificatifs » ; consultation par lien signé.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { usePolesCouleurs } from '@/components/activites/commun';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, correspond, eur, exporterCsv, jourDe, messageErreur, useAdmin, vibrer, type R } from '../outils';
import { CATEGORIES, MOYENS_DEPENSE, couleurCategorie, dateFr, infoPole, libCategorie, libMoyen, lireMontant, montantCsv, saisieMontant, toutesLesLignes, useNoms } from './commun';
import { peutDecider, texteAttente, type Sortie } from './accords';

/** Lecture d'une ligne de dépense pour la règle unique (colonnes de fin1 ; une base d'avant n'a pas double_accord). */
export const sortieDe = (d: R): Sortie => ({ enAttente: !d.valide_le && !d.annule_le, double: !!d.double_accord, propose: d.saisi_par,
  presidence: d.accord_presidence ?? null, tresorerie: d.accord_tresorerie ?? null });

type Filtre = 'a_valider' | 'validees' | 'annulees' | 'toutes';
const etat = (d: R): Filtre => (d.annule_le ? 'annulees' : d.valide_le ? 'validees' : 'a_valider');
const PASTILLE: Record<string, [string, string]> = { a_valider: ['att', 'En attente d’accord'], validees: ['ok', 'Accordée'], annulees: ['err', 'Annulée'] };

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
  const { moi, finances } = useAdmin();
  const charger = useCallback(async () => {
    const { data, error } = await toutesLesLignes((de, a) => sb.from('depenses').select('*').order('date_depense', { ascending: false }).order('created_at', { ascending: false }).order('id').range(de, a));
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setListe((data as R[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const nomPar = useNoms(useMemo(() => (liste ?? []).flatMap((d) => [d.saisi_par, d.valide_par, d.accord_presidence, d.accord_tresorerie]), [liste]));
  const n = (k: Filtre) => (liste ?? []).filter((d) => k === 'toutes' || etat(d) === k).length;
  const vus = (liste ?? []).filter((d) => (filtre === 'toutes' || etat(d) === filtre) && correspond(q, d.libelle, d.fournisseur, libCategorie(d.categorie), d.reference, infoPole(poles, d.pole_id).nom));
  const total = vus.filter((d) => !d.annule_le).reduce((s, d) => s + Number(d.montant), 0);

  const valider = async (d: R) => {
    const { data, error } = await sb.rpc('decider_sortie', { p_genre: 'depense', p_id: d.id, p_accord: true });
    if (error && (error.code === 'PGRST202' || error.code === '42883')) { // base d'avant fin1
      const r = await sb.rpc('valider_depense', { p_depense: d.id });
      if (r.error) { setErr(messageErreur(r.error)); return; }
      vibrer(40); setMsg(`Dépense « ${d.libelle} » validée.`); charger(); return;
    }
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(40);
    setMsg(data === 'decide' ? `Dépense « ${d.libelle} » accordée.` : data === 'en_attente_presidence' ? `Votre accord est noté. « ${d.libelle} » attend maintenant l’accord de la présidence.`
      : `Votre accord est noté. « ${d.libelle} » attend maintenant l’accord de la trésorière.`);
    charger();
  };
  const exporter = () => exporterCsv(`depenses-dieme-kunda-${aujourdhui()}.csv`,
    ['Date', 'Libellé', 'Fournisseur', 'Catégorie', 'Pôle', 'Montant', 'Moyen', 'Référence', 'Justificatif', 'État', 'Deux accords', 'Saisie par', 'Accord présidence', 'Accord trésorerie', 'Accordée le', 'Motif d’annulation'],
    vus.map((d) => [dateFr(d.date_depense), d.libelle, d.fournisseur ?? '', libCategorie(d.categorie), infoPole(poles, d.pole_id).nom, montantCsv(d.montant), libMoyen(d.moyen),
      d.reference ?? '', d.justificatif ? 'oui' : 'non', PASTILLE[etat(d)][1], d.double_accord ? 'oui' : 'non', nomPar(d.saisi_par),
      d.accord_presidence ? nomPar(d.accord_presidence) : '', d.accord_tresorerie ? nomPar(d.accord_tresorerie) : (d.valide_par && !d.double_accord ? nomPar(d.valide_par) : ''),
      d.valide_le ? dateFr(jourDe(d.valide_le)) : '', d.motif_annulation ?? '']));

  return (
    <section className="ad-pile" aria-label="Dépenses">
      <div className="ad-barre">
        <button className="btn xl" onClick={() => { setMsg(''); setSaisie(true); }}><Ico n="ajout" /> Saisir une dépense</button>
      </div>
      <Puces label="État" valeur={filtre} changer={setFiltre}
        options={[['a_valider', 'En attente', n('a_valider')], ['validees', 'Accordées', n('validees')], ['annulees', 'Annulées', n('annulees')], ['toutes', 'Toutes', n('toutes')]]} />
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
            {vus.map((d) => {
              // Seulement les boutons que la base acceptera : accorder (règle unique), refuser (qui peut accorder),
              // annuler (trésorerie et présidence ; pas une dépense accordée à deux, ni une dépense déjà déduite d'un dépôt).
              const decide = peutDecider(sortieDe(d), moi);
              const annulable = !!finances && !d.annule_le && !d.depot_id && !(d.valide_le && d.double_accord) && (etat(d) === 'validees' || decide || d.saisi_par === moi.id);
              return <LigneDepense key={d.id} d={d} nomPar={nomPar} poles={poles} moi={moi}
                actions={<>{decide && <button className="btn sm" onClick={() => valider(d)}><Ico n="ok" /> Accorder</button>}
                  {annulable && <button className="btn o sm ad-danger-o" onClick={() => setAnnuler(d)}>{etat(d) === 'a_valider' && d.saisi_par !== moi.id ? 'Refuser' : 'Annuler'}</button>}</>} />;
            })}
          </ul>
        )}
      </>)}
      {saisie && <FeuilleDepense fermer={() => setSaisie(false)} fait={(m) => { setSaisie(false); setMsg(m); charger(); }} />}
      {annuler && <FeuilleAnnuler d={annuler} fermer={() => setAnnuler(null)} fait={() => { setMsg(`Dépense « ${annuler.libelle} » annulée.`); setAnnuler(null); charger(); }} />}
    </section>
  );
}

function LigneDepense({ d, nomPar, poles, actions, moi }: { d: R; nomPar: (id?: string | null) => string; poles: { id: string; nom: string; couleur: string }[]; actions?: ReactNode; moi?: R }) {
  const attente = texteAttente(sortieDe(d), moi ?? {});
  const [cls, lib] = PASTILLE[etat(d)];
  const pl = infoPole(poles, d.pole_id);
  return (
    <li className={`ad-item fin-depense${d.annule_le ? ' annulee' : ''}`}>
      <span className="fin-cat" style={{ background: couleurCategorie(d.categorie) }} aria-hidden="true" />
      <div className="ad-item-txt">
        <b>{d.libelle}</b>
        <span>{fmtDate(d.date_depense, { dateStyle: 'medium' })} · {libCategorie(d.categorie)}{d.fournisseur ? ` · ${d.fournisseur}` : ''} · {libMoyen(d.moyen)}{d.reference ? ` · réf. ${d.reference}` : ''}</span>
        <span>{d.pole_id ? <span className="fin-pole"><i style={{ background: pl.couleur }} aria-hidden="true" />{pl.nom}</span> : 'Sans pôle'} · saisie par {nomPar(d.saisi_par)}
          {d.accord_presidence ? ` · accord de la présidence : ${nomPar(d.accord_presidence)}` : ''}{d.accord_tresorerie ? ` · accord de la trésorerie : ${nomPar(d.accord_tresorerie)}` : ''}
          {d.valide_par && !d.accord_presidence && !d.accord_tresorerie ? ` · accordée par ${nomPar(d.valide_par)}` : ''}</span>
        {(d.double_accord || d.au_profit_famille) && <span className="small">{d.au_profit_famille ? 'Au profit d’une famille : deux accords, la présidence et la trésorière.' : 'Deux accords : la présidence et la trésorière.'}</span>}
        {attente && <span className="fin-motif" role="status">{attente}</span>}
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
  const [famille, setFamille] = useState(false);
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
    const args: R = { p_date: date, p_montant: m, p_categorie: categorie, p_libelle: libelle.trim(),
      p_fournisseur: fournisseur.trim() || null, p_pole: poleId || null, p_moyen: moyen, p_reference: reference.trim() || null, p_justificatif: chemin, p_evenement: null };
    if (famille) args.p_famille = true; // envoyé seulement coché : une base d'avant fin1 ne le connaît pas
    let { data, error } = await sb.rpc('ajouter_depense', args);
    if (error && famille && (error.code === 'PGRST202' || error.code === '42883')) { delete args.p_famille; ({ data, error } = await sb.rpc('ajouter_depense', args)); }
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    vibrer(60);
    // La dépense n'est jamais validée d'office : on relit sa ligne pour dire ce qu'elle attend.
    const { data: ligne } = await sb.from('depenses').select('*').eq('id', data as string).maybeSingle();
    const t = ligne ? texteAttente(sortieDe(ligne as R), moi) : '';
    fait(`Dépense de ${eur(m)} proposée.${t ? ` ${t}` : ''}`);
  };
  return (
    <Feuille titre="Proposer une dépense" ouverte fermer={fermer} large
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!ok} onClick={valider}>{envoi ? 'Enregistrement…' : `Proposer ${Number.isFinite(m) && m > 0 ? eur(m) : ''}`}</button></>}>
      <div className="ad-pile">
        <p className="small">Une dépense n’est jamais validée par la personne qui la saisit. Petite dépense : un accord de la trésorière ou de la présidence. Au profit d’une famille, ou à partir de 150 € : deux accords, la présidence et la trésorière (votre proposition vaut l’accord de votre rôle). Joignez la facture ou le ticket : sans justificatif, pas de remboursement.</p>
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
        <label className="dl-bascule"><input type="checkbox" checked={famille || categorie === 'aides'} disabled={categorie === 'aides'} onChange={(e) => setFamille(e.target.checked)} />
          <span className="dl-bascule-txt"><span>Cet argent va à une famille</span><small>Une aide, un achat pour elle, de l’argent qu’on lui remet : il faut alors deux accords, quel que soit le montant.</small></span></label>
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
// fin1 : finances_pole() — les lignes ordinaires du pôle (libellé, montant, état, pièce), jamais de nom de fournisseur ni de
// qui a saisi ; les aides et dépenses au profit d'une famille seulement en total. Le gouvernement : les totaux seulement.
// Repli (base d'avant fin1) : la lecture directe de la table, comme avant.
const ATTENTE_POLE: Record<string, string> = { une: 'En attente d’un accord', presidence: 'En attente de la présidence', tresorerie: 'En attente de la trésorière',
  presidence_tresorerie: 'En attente de la présidence et de la trésorière' };
export function DepensesPole({ pole }: { pole: string }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [res, setRes] = useState<R | null>(null);
  const [liste, setListe] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [saisie, setSaisie] = useState(false);
  const charger = useCallback(async () => {
    const r = await sb.rpc('finances_pole', { p_pole: pole });
    if (!r.error) { setErr(''); setRes(r.data as R); setListe(null); return; }
    if (r.error.code !== 'PGRST202' && r.error.code !== '42883') { setErr(messageErreur(r.error)); return; }
    const { data, error } = await sb.from('depenses').select('*').eq('pole_id', pole).order('date_depense', { ascending: false }).limit(300);
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setRes(null); setListe((data as R[]) ?? []);
  }, [sb, pole]);
  useEffect(() => { charger(); }, [charger]);
  const nomPar = useNoms(useMemo(() => (liste ?? []).flatMap((d) => [d.saisi_par, d.valide_par]), [liste]));
  const annee = aujourdhui().slice(0, 4);
  const lignes: R[] | null = res ? (res.lignes ?? null) : null;
  const accordees = res ? Number(res.accordees ?? 0) : (liste ?? []).filter((d) => d.valide_le && !d.annule_le && String(d.date_depense).startsWith(annee)).reduce((s, d) => s + Number(d.montant), 0);
  const attente = res ? Number(res.en_attente ?? 0) : (liste ?? []).filter((d) => !d.valide_le && !d.annule_le).length;
  const aides = res?.aides_familles as R | undefined;
  return (
    <section className="ad-pile" aria-labelledby="t-pole-dep">
      <div className="ad-titre"><h2 id="t-pole-dep" className="ad-h2" style={{ margin: 0 }}>Les dépenses du pôle</h2>
        <button className="btn o sm" onClick={() => { setMsg(''); setSaisie(true); }}><Ico n="ajout" /> Proposer une dépense</button></div>
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!res && !liste ? (!err && <Chargement />) : (<>
        <div className="ad-chiffres">
          <div className="ad-chiffre"><b>{eur(accordees)}</b><span>accordées en {res?.annee ?? annee}</span></div>
          <div className={`ad-chiffre${attente ? ' alerte' : ''}`}><b>{attente}</b><span>en attente d’accord</span></div>
          {res && <div className="ad-chiffre"><b>{eur(res.recettes_activites ?? 0)}</b><span>recettes des activités</span></div>}
        </div>
        {aides && Number(aides.total) > 0 && <p className="small">Aides aux familles : {aides.masque ? 'moins de 3 lignes' : `${aides.nb} ligne${Number(aides.nb) > 1 ? 's' : ''}`}, {eur(aides.total)} au total (sans nom, ni montant par famille).</p>}
        {res && <p className="small muted">Au-delà de {eur(res.seuil_double_accord ?? 150)}, ou au profit d’une famille, une dépense demande deux accords : la présidence et la trésorière.</p>}
        {res ? (lignes === null ? <p className="muted">Le détail des lignes est réservé à la direction du pôle, à la trésorière et à la présidence.</p>
          : !lignes.length ? <p className="muted">Aucune dépense pour le moment.</p> : (
          <ul className="ad-liste">{lignes.slice(0, 30).map((d) => {
            const [cls, lib] = d.etat === 'annulee' ? PASTILLE.annulees : d.etat === 'accordee' ? PASTILLE.validees : PASTILLE.a_valider;
            return (
              <li key={d.id} className={`ad-item fin-depense${d.etat === 'annulee' ? ' annulee' : ''}`}>
                <span className="fin-cat" style={{ background: couleurCategorie(d.categorie) }} aria-hidden="true" />
                <div className="ad-item-txt"><b>{d.libelle}</b>
                  <span>{fmtDate(d.date, { dateStyle: 'medium' })} · {libCategorie(d.categorie)}{d.de_moi ? ' · proposée par vous' : ''}</span>
                  {d.attente && <span className="fin-motif">{ATTENTE_POLE[d.attente] ?? 'En attente d’accord'}</span>}</div>
                <div className="ad-item-droite"><b className="ad-montant">{eur(d.montant)}</b><span className={`pastille ${cls}`}>{lib}</span>
                  <span className={`pastille ${d.justificatif ? 'ok' : 'att'}`}>{d.justificatif ? 'Pièce jointe' : 'Sans justificatif'}</span></div>
              </li>);
          })}</ul>
        )) : (!liste!.length ? <p className="muted">Aucune dépense pour le moment.</p> : (
          <ul className="ad-liste">{liste!.slice(0, 30).map((d) => <LigneDepense key={d.id} d={d} nomPar={nomPar} poles={poles} />)}</ul>
        ))}
      </>)}
      {saisie && <FeuilleDepense pole={pole} fermer={() => setSaisie(false)} fait={(m) => { setSaisie(false); setMsg(m); charger(); }} />}
    </section>
  );
}
