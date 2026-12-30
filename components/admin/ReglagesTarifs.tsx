'use client';
// Réglages des activités (bureau seulement) : remise des cotisants et seniors (0–90 %) et âge senior (50–80 ans).
// Écriture par la RPC regler_tarifs() (migration 20261217_reglages_remise_senior.sql) ;
// à défaut (base pas encore à jour), écriture directe dans reglages, permise aux seuls administrateurs (policy w_reglages).
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AGE_SENIOR_DEFAUT, CLE_AGE_SENIOR, CLE_REMISE, REMISE_DEFAUT, annoncerReglages, prixCotisantDe, useReglagesTarifs } from '@/lib/remise';
import { euros } from '@/components/activites/commun';
import { messageErreur, useAdmin } from './outils';

export default function ReglagesTarifs() {
  const sb = createClient();
  const { gouv } = useAdmin();
  const { pct, ageSenior } = useReglagesTarifs();
  const [remise, setRemise] = useState(String(pct));
  const [age, setAge] = useState(String(ageSenior));
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setRemise(String(pct)); }, [pct]);
  useEffect(() => { setAge(String(ageSenior)); }, [ageSenior]);

  if (!gouv) return <p className="panneau">Ces réglages sont réservés au bureau.</p>;

  const r = Number(remise.replace(',', '.')), a = Number(age);
  const erreur = !/^\d{1,2}$/.test(remise.trim()) || r < 0 || r > 90 ? 'La remise est un nombre entier entre 0 et 90.'
    : !/^\d{2}$/.test(age.trim()) || a < 50 || a > 80 ? 'L’âge senior est un nombre entre 50 et 80.' : '';
  const change = r !== pct || a !== ageSenior;

  const enregistrer = async () => {
    if (erreur || !change) return;
    setEnvoi(true); setErr(''); setMsg('');
    let { error } = await sb.rpc('regler_tarifs', { p_remise: r, p_age_senior: a });
    if (error && (error.code === 'PGRST202' || /regler_tarifs/.test(error.message ?? ''))) {
      // Base pas encore à jour : écriture directe (administrateurs seulement)
      const res = await sb.from('reglages').upsert([
        { cle: CLE_REMISE, valeur: String(r), libelle: 'Remise des cotisants et seniors à jour sur les activités (%)' },
        { cle: CLE_AGE_SENIOR, valeur: String(a), libelle: 'Âge à partir duquel la cotisation senior est proposée' },
      ]).select('cle');
      error = res.error ?? (res.data?.length ? null : { message: 'Enregistrement refusé : seul un administrateur peut modifier ce réglage tant que la base n’est pas à jour.' } as any);
    }
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    annoncerReglages({ pct: r, ageSenior: a });
    setMsg('Réglages enregistrés. Le site et les espaces affichent les nouvelles valeurs.');
  };

  return (
    <section className="ad-reglages" aria-labelledby="t-reglages">
      <h2 id="t-reglages" className="ad-h2">Remise et âge senior</h2>
      <p>Les prix des activités varient. On annonce « jusqu’à −{pct} % pour les cotisants ». Les seniors ont la même remise. Le pôle tape le prix normal : le prix cotisant/senior se calcule avec cette remise.</p>
      <div className="panneau ad-reglage-ligne">
        <label className="champ"><span>Remise des cotisants et seniors (%)</span>
          <input className="input" inputMode="numeric" value={remise} onChange={(e) => setRemise(e.target.value.replace(/[^\d]/g, '').slice(0, 2))} aria-invalid={!!erreur && erreur.startsWith('La remise')} />
          <small>Entre 0 et 90. Par défaut {REMISE_DEFAUT}. Exemple : une sortie à 20 € → {euros(prixCotisantDe(20, Number.isFinite(r) ? Math.min(90, r) : pct))} pour un cotisant.</small></label>
      </div>
      <div className="panneau ad-reglage-ligne">
        <label className="champ"><span>Âge senior (ans)</span>
          <input className="input" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value.replace(/[^\d]/g, '').slice(0, 2))} aria-invalid={!!erreur && erreur.startsWith('L’âge')} />
          <small>La cotisation senior (10 €/mois) est proposée à partir de cet âge. Par défaut {AGE_SENIOR_DEFAUT}.</small></label>
      </div>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      {msg && <p role="status" style={{ color: 'var(--ok)', fontWeight: 600 }}>{msg}</p>}
      <div><button className="btn" disabled={!!erreur || !change || envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button></div>
      <p className="small">Les prix déjà fixés pour les activités existantes ne changent pas. Chaque modification est inscrite au journal.</p>
    </section>
  );
}

// Coordonnées bancaires de la maison, affichées aux membres pour le virement permanent (administrateurs seulement).
export function ReglagesBanque() {
  const sb = createClient();
  const { admin } = useAdmin();
  const [iban, setIban] = useState('');
  const [bic, setBic] = useState('');
  const [init, setInit] = useState({ iban: '', bic: '' });
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    sb.from('reglages').select('cle,valeur').in('cle', ['iban_dk', 'bic_dk']).then(({ data }) => {
      const m = Object.fromEntries((data ?? []).map((x: { cle: string; valeur: string }) => [x.cle, x.valeur ?? '']));
      setIban(m.iban_dk ?? ''); setBic(m.bic_dk ?? ''); setInit({ iban: m.iban_dk ?? '', bic: m.bic_dk ?? '' });
    });
  }, [sb]);
  const i = iban.replace(/\s+/g, '').toUpperCase(), b = bic.replace(/\s+/g, '').toUpperCase();
  const erreur = i && !/^FR\d{2}[0-9A-Z]{23}$/.test(i) ? 'Un IBAN français commence par FR et compte 27 caractères.'
    : b && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(b) ? 'Le BIC compte 8 ou 11 caractères.' : '';
  const change = i !== init.iban.replace(/\s+/g, '').toUpperCase() || b !== init.bic.replace(/\s+/g, '').toUpperCase();
  const enregistrer = async () => {
    if (erreur || !change) return;
    setEnvoi(true); setErr(''); setMsg('');
    const res = await sb.from('reglages').upsert([
      { cle: 'iban_dk', valeur: i, libelle: 'IBAN du compte de Diémé Kunda (virement permanent)' },
      { cle: 'bic_dk', valeur: b, libelle: 'BIC du compte de Diémé Kunda' },
    ]).select('cle');
    setEnvoi(false);
    if (res.error || !res.data?.length) { setErr(res.error ? messageErreur(res.error) : 'Enregistrement refusé : seul un administrateur peut modifier les coordonnées bancaires.'); return; }
    setInit({ iban: i, bic: b });
    setMsg(i ? 'Coordonnées enregistrées : les membres voient maintenant le virement permanent dans leur espace.' : 'Coordonnées retirées : le virement permanent est masqué.');
  };
  // avenir_documents (vague 8, P24-12) : le bloc n'est montré qu'aux administrateurs (règle : pas de RIB de la maison manipulé hors administration)
  if (!admin) return null;
  return (
    <section className="ad-reglages" aria-labelledby="t-banque">
      <h2 id="t-banque" className="ad-h2">Compte bancaire de la maison</h2>
      <p>Ces coordonnées s’affichent dans l’espace des membres pour qu’ils mettent en place un virement permanent. Laissez vide tant que le compte n’est pas ouvert.</p>
      <div className="panneau ad-reglage-ligne">
        <label className="champ"><span>IBAN</span>
          <input className="input" value={iban} autoComplete="off" spellCheck={false} onChange={(e) => setIban(e.target.value.toUpperCase())} placeholder="FR76 …" /></label>
        <label className="champ"><span>BIC</span>
          <input className="input" value={bic} autoComplete="off" spellCheck={false} onChange={(e) => setBic(e.target.value.toUpperCase())} /></label>
      </div>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      {msg && <p role="status" style={{ color: 'var(--ok)', fontWeight: 600 }}>{msg}</p>}
      <div><button className="btn" disabled={!!erreur || !change || envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button></div>
    </section>
  );
}

// Accompagnateurs des sorties : règle du nombre d'accompagnateurs et indemnités (sur facture)
const CLES_ACCOMP: [string, string, string][] = [
  ['accomp_seuil', 'Participants couverts par le premier accompagnateur', 'Ex. 10 : jusqu’à 10 participants, un seul accompagnateur'],
  ['accomp_palier', 'Un accompagnateur de plus par tranche de', 'Ex. 5 : 11 à 15 participants, 2 ; 16 à 20, 3'],
  ['accomp_net_jour', 'Net gardé par l’accompagnateur, journée (€)', 'Ce que la personne touche vraiment'],
  ['accomp_net_demi', 'Net gardé par l’accompagnateur, demi-journée de moins de 4 h (€)', ''],
  ['accomp_taux_charges', 'Cotisations d’auto-entrepreneur ajoutées à la facture (%)', 'Prestations de services BNC : 25,6 % + 0,2 % de formation'],
  ['accomp_frais_km', 'Frais de voiture par kilomètre (€)', 'Barème fiscal, 5 CV jusqu’à 5 000 km : 0,636 €'],
];
export function ReglagesAccompagnement() {
  const sb = createClient();
  const [v, setV] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    sb.from('reglages').select('cle,valeur').in('cle', CLES_ACCOMP.map(([k]) => k)).then(({ data }) =>
      setV(Object.fromEntries((data ?? []).map((x: { cle: string; valeur: string }) => [x.cle, x.valeur ?? '']))));
  }, [sb]);
  const enregistrer = async () => {
    setErr(''); setMsg('');
    if (CLES_ACCOMP.some(([k]) => !/^\d+([.,]\d{1,3})?$/.test((v[k] ?? '').trim()))) return setErr('Indiquez des nombres.');
    setEnvoi(true);
    const res = await sb.from('reglages').upsert(CLES_ACCOMP.map(([cle, libelle]) => ({ cle, valeur: (v[cle] ?? '').trim().replace(',', '.'), libelle: `Accompagnateurs : ${libelle}` }))).select('cle');
    setEnvoi(false);
    if (res.error || !res.data?.length) return setErr(res.error ? messageErreur(res.error) : 'Enregistrement refusé : réservé au bureau.');
    setMsg('Réglages des accompagnateurs enregistrés.');
  };
  return (
    <section className="ad-reglages" aria-labelledby="t-accomp-regl">
      <h2 id="t-accomp-regl" className="ad-h2">Accompagnateurs des sorties</h2>
      <p>Le nombre d’accompagnateurs se calcule seul pour chaque sortie. Avec des mineurs, on ne descend jamais sous 1 adulte pour 8 enfants de moins de 6 ans et 1 pour 12 de 6 ans et plus. On raisonne en net pour motiver les accompagnateurs : la maison paie le net plus les cotisations de l’auto-entrepreneur (avec 25,8 % : 80,86 € facturés pour 60 € net, 40,43 € pour 30 € net). Les frais de voiture s’ajoutent au kilomètre, pour les bénévoles comme pour les rémunérés.</p>
      <div className="panneau ad-reglage-ligne" style={{ flexWrap: 'wrap' }}>
        {CLES_ACCOMP.map(([k, l, a]) => (
          <label key={k} className="champ" style={{ minWidth: 200 }}><span>{l}</span>
            <input className="input" inputMode="decimal" value={v[k] ?? ''} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} />
            {a && <small>{a}</small>}</label>))}
      </div>
      {err && <p className="erreur" role="alert">{err}</p>}
      {msg && <p role="status" style={{ color: 'var(--ok)', fontWeight: 600 }}>{msg}</p>}
      <div><button className="btn" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button></div>
    </section>
  );
}
