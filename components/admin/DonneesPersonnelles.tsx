'use client';
/**
 * Back-office « Données personnelles » (intégration V8 : écrans demandés par L3 au propriétaire de app/admin/page.tsx).
 *  - Demandes sur les données : suppressions de compte (délai de 30 jours, lot L4), comptes inactifs (D17, comptes_inactifs),
 *    demandes d'accès ou de rectification (demandes_rgpd, lot L9 : affichées seulement quand la table existe).
 *  - Ménage des données (D15, D32) : ce que le ménage quotidien effacerait aujourd'hui, et ses rapports (menage_apercu).
 * Le moteur d'effacement reste effacer_compte (fiche du membre → « Sortie et fin de compte »). Lecture seule ici.
 */
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Chargement, Ico, Puces, Vide, messageErreur, nomDe, useAdmin, type R } from './outils';
import { CarteSuppression } from './DecesSignales';

type Onglet = 'demandes' | 'inactifs' | 'menage';

const LIB_MENAGE: [string, string][] = [
  ['notifications', 'Notifications lues depuis plus de 90 jours (ou de plus d’un an)'],
  ['inscriptions_contacts', 'Contacts d’urgence et remarques des inscriptions (3 mois après l’activité)'],
  ['demandes_a_vider', 'Contenu de demandes closes depuis plus de 2 ans'],
  ['messages_anciens', 'Messages de ces demandes'],
  ['journal_masque', 'Originaux du journal de plus de 3 ans'],
  ['journal_technique', 'Lignes du journal technique de plus de 13 mois'],
  ['journal_bureau', 'Lignes du journal du bureau de plus de 5 ans'],
  ['fichiers_a_effacer', 'Fichiers de pièces (6 mois après la clôture)'],
  ['ancienne_file_push', 'Ancienne file d’envoi des notifications'],
];

/** Lot L9 (registre des demandes sur les données) appliqué en base ? */
const REGISTRE_RGPD = false;

export default function DonneesPersonnelles() {
  const { gouv } = useAdmin();
  const [onglet, setOnglet] = useState<Onglet>('demandes');
  const options: [Onglet, string][] = [['demandes', 'Demandes sur les données'], ['inactifs', 'Comptes inactifs'], ...(gouv ? [['menage', 'Ménage des données'] as [Onglet, string]] : [])];
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Réglages</p><h1>Données personnelles</h1></div></header>
      <Puces label="Rubrique" options={options} valeur={onglet} changer={setOnglet} />
      {onglet === 'demandes' && <Demandes />}
      {onglet === 'inactifs' && <Inactifs />}
      {onglet === 'menage' && gouv && <Menage />}
    </div>
  );
}

function Demandes() {
  const sb = createClient();
  const { membres, aller } = useAdmin();
  const [supp, setSupp] = useState<R[] | null>(null);
  const [rgpd, setRgpd] = useState<R[] | null>(null);
  useEffect(() => {
    sb.from('demandes_suppression_compte').select('profil_id,demande_le,motif,statut').eq('statut', 'en_attente').order('demande_le')
      .then(({ data }) => setSupp((data as R[]) ?? []), () => setSupp([]));
    // Lot L9 (gouvernance) : registre des demandes d'accès, de rectification, de retrait d'un accord. Absent : rien n'est affiché.
    // V9 correctifs : la table n'existe pas encore en production (lot L9 non appliqué) ; la lire produisait une erreur
    // dans la console à chaque ouverture. Passer REGISTRE_RGPD à true quand L9 sera en base.
    if (REGISTRE_RGPD) sb.from('demandes_rgpd').select('*').order('created_at', { ascending: false }).limit(50)
      .then(({ data, error }) => setRgpd(error ? null : ((data as R[]) ?? [])), () => setRgpd(null));
  }, [sb]);
  return (
    <section className="ad-pile" aria-labelledby="t-supp">
      <h2 id="t-supp" className="ad-h2">Suppressions de compte demandées</h2>
      <p className="small">Le membre a 30 jours pour changer d’avis. Ensuite, ouvrez sa fiche : « Sortie et fin de compte », puis « Effacer le compte ». Les reçus de paiement restent (10 ans, sans autre donnée).</p>
      {supp === null ? <Chargement /> : !supp.length ? <Vide titre="Aucune demande de suppression en attente." />
        : <ul className="ad-liste">{supp.map((x) => <CarteSuppression key={x.profil_id} s={x} nom={nomDe(membres.find((m) => m.id === x.profil_id))} ouvrir={() => aller('membres', x.profil_id)} />)}</ul>}
      {rgpd && (<>
        <h2 className="ad-h2">Accès, rectification, retrait d’un accord</h2>
        {!rgpd.length ? <Vide titre="Aucune demande." /> : (
          <ul className="ad-liste">{rgpd.map((d) => (
            <li key={d.id} className="ad-item"><div className="ad-item-txt"><b>{d.type ?? 'Demande'} · {nomDe(membres.find((m) => m.id === d.profil_id))}</b>
              <span>{[d.created_at && `le ${fmtDate(d.created_at, { dateStyle: 'medium' })}`, d.statut].filter(Boolean).join(' · ')}</span></div></li>))}</ul>)}
      </>)}
    </section>
  );
}

function Inactifs() {
  const sb = createClient();
  const { aller } = useAdmin();
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    sb.rpc('comptes_inactifs', { p_mois: 33 }).then(({ data, error }) => { if (error) { setErr(messageErreur(error)); setL([]); } else setL((data as R[]) ?? []); });
  }, [sb]);
  return (
    <section className="ad-pile" aria-labelledby="t-inactifs">
      <h2 id="t-inactifs" className="ad-h2">Comptes sans connexion depuis 33 mois</h2>
      <p className="small">Décision D17 : un avertissement à 33 mois, l’anonymisation à 36 mois, seulement si rien ne la bloque (carte valable, dossier suivi, prêt). L’anonymisation automatique n’est pas encore planifiée : c’est la présidence qui la déclenche.</p>
      {err && <p className="erreur" role="alert">{err}</p>}
      {l === null ? <Chargement /> : !l.length ? <Vide titre="Aucun compte inactif." /> : (
        <ul className="ad-liste">{l.map((x) => (
          <li key={x.profil_id} className="ad-item">
            <div className="ad-item-txt"><b>{x.numero_membre ?? 'Membre'}</b>
              <span>{[x.derniere_connexion ? `dernière connexion le ${fmtDate(x.derniere_connexion, { dateStyle: 'medium' })}` : 'jamais connecté',
                x.prevenu_le ? `prévenu le ${fmtDate(x.prevenu_le, { dateStyle: 'medium' })}` : 'pas encore prévenu', x.blocage ? `gardé : ${x.blocage}` : ''].filter(Boolean).join(' · ')}</span></div>
            <button className="btn sm o" onClick={() => aller('membres', x.profil_id)}>Ouvrir la fiche</button>
          </li>))}</ul>)}
    </section>
  );
}

function Menage() {
  const sb = createClient();
  const [a, setA] = useState<R | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { sb.rpc('menage_apercu').then(({ data, error }) => { if (error) setErr(messageErreur(error)); else setA(data as R); }); }, [sb]);
  if (err) return <p className="erreur" role="alert">{err}</p>;
  if (!a) return <Chargement />;
  const m = (a.maintenant ?? {}) as R;
  return (
    <section className="ad-pile" aria-labelledby="t-menage">
      <h2 id="t-menage" className="ad-h2">Ménage des données</h2>
      <p className="small">{a.mode === 'reel'
        ? 'Le ménage efface chaque nuit ce qui a dépassé sa durée de conservation (D15).'
        : 'Mode essai (D32) : chaque nuit, le ménage compte seulement, sans rien effacer. Après un mois d’essai, la présidence passe en mode réel.'}</p>
      <h3 className="lab">Ce qui serait effacé aujourd’hui</h3>
      <ul className="ad-liste">{LIB_MENAGE.map(([k, lib]) => (
        <li key={k} className="ad-item"><div className="ad-item-txt"><b>{Number(m[k] ?? 0)}</b><span>{lib}</span></div></li>))}</ul>
      <h3 className="lab">Rapports des dernières nuits</h3>
      {!(a.rapports ?? []).length ? <Vide titre="Aucun rapport pour le moment." texte="Le premier arrive après la première nuit." />
        : <ul className="ad-liste">{(a.rapports as R[]).slice(0, 10).map((r, i) => (
          <li key={i} className="ad-item"><div className="ad-item-txt"><b><Ico n="journal" taille={18} /> {fmtDate(r.le, { dateStyle: 'medium' })} · {r.mode === 'reel' ? 'effacé' : 'compté (essai)'}</b>
            <span>{LIB_MENAGE.map(([k]) => Number(r.resultat?.[k] ?? 0)).reduce((x, y) => x + y, 0)} élément(s)</span></div></li>))}</ul>}
    </section>
  );
}
