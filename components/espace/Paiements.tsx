'use client';
/** Ma carte et Mes paiements : carte, formule, cotisation, payer pour un proche, don, reçus ;
 * bandeau « carte en attente » et « Comment payer » (repris par les autres rubriques). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import CarteMembre, { type CarteInfos } from '@/components/CarteMembre';
import QR from '@/components/QR';
import { createPortal } from 'react-dom';
import { ChoixPhoto, PHOTOS_ACTIVES, usePhotos } from '@/components/famille/Photo';
import type { Fiche as FicheFamille } from '@/components/famille/commun';
import PucesFamille from '@/components/saisie/PucesFamille';
import type { ProcheMembre } from '@/components/saisie/Recherche';
import { FORMULES, OBJETS_PAIEMENT, MOYENS, FORUM_DATE, fmtDate, carteValable, finCarte } from '@/lib/donnees';
import { prixCotisantDe, useReglagesTarifs } from '@/lib/remise';
import { type Aller, auj, Picto, type R } from './base';

/** Payer pour un proche : ses proches majeurs déjà membres (fromager, liens acceptés). Fonction stable (filtre de PucesFamille). */
const adulteMembre = (x: ProcheMembre) => !x.mineur;

/* ---------------------------------------------------------------- Carte en attente : bandeau et « Comment payer » (repris par les autres rubriques) */
const TEXTE_CARTE_ATTENTE = 'Votre carte est en attente : les demandes s’ouvrent dès qu’elle est activée (30 € par an, réglés au forum ou auprès du bureau). Vous pouvez déjà découvrir chaque service.';

/** Bandeau visible AVANT le clic, partout où l'on montre les services à quelqu'un sans carte active. */
export function BandeauCarte({ aller, texte = TEXTE_CARTE_ATTENTE }: { aller: Aller; texte?: string }) {
  return (
    <div className="es-bandeau-carte" role="note">
      <Picto n="cadenas" />
      <p>{texte}</p>
      <button type="button" className="btn sm o" onClick={() => aller('paiements')}>Activer ma carte</button>
    </div>
  );
}

/** Comment payer la carte : même texte partout. */
export function CommentPayer() {
  return (
    <div className="es-payer">
      <p><b>Au forum du {FORUM_DATE.court}</b> : payez 30 € en espèces à l’accueil. Un reçu numéroté vous est remis et votre carte s’active tout de suite.</p>
      <p><b>Toute l’année</b> : réglez auprès du bureau (la trésorerie de la maison), qui vous remet un reçu et active votre carte.</p>
      <p className="muted">Le paiement en ligne ouvre bientôt.</p>
    </div>
  );
}

/* ================================================================ Ma carte */
// Rappel de renouvellement, à partir du 1er octobre, pour une carte qui expire le 31 décembre
// (la base garde la date de chaque rappel vu : preuve pour l'article 10 des statuts)
function RappelRenouvellement() {
  const sb = createClient();
  const [r, setR] = useState<R | null>(null);
  useEffect(() => { sb.rpc('mon_rappel_carte').then(({ data }) => setR((data as R) ?? null)); }, [sb]);
  if (!r) return null;
  const dernier = r.rappel === '1er_decembre';
  return (
    <div className="panneau" role="status" style={{ display: 'grid', gap: 10, borderLeft: `6px solid var(${dernier ? '--err' : '--bronze'})` }}>
      <h3>{dernier ? 'Votre carte expire le 31 décembre' : 'C’est le moment de renouveler votre carte'}</h3>
      <p style={{ margin: 0 }}>Votre carte est valable jusqu’au {fmtDate(r.fin, { dateStyle: 'long' })}. Renouvelée maintenant, elle vaut jusqu’au {fmtDate(r.nouvelle_fin, { dateStyle: 'long' })} : vous ne perdez rien en vous y prenant tôt.{dernier ? ' Après le 31 décembre, la carte n’est plus valable, il n’y a pas de délai supplémentaire.' : ''}</p>
      <PayerEnLigne objet="carte" libelle="Renouveler ma carte en ligne" />
      <p className="small muted" style={{ margin: 0 }}>Vous pouvez aussi régler en espèces ou par chèque auprès de la trésorerie.</p>
    </div>
  );
}

function RetourPaiement() {
  const [r, setR] = useState<{ etat: string; recu?: string } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search); const etat = q.get('paiement');
    if (etat) { setR({ etat, recu: q.get('recu') ?? undefined }); q.delete('paiement'); q.delete('recu'); history.replaceState(history.state, '', `${location.pathname}${q.toString() ? `?${q}` : ''}${location.hash}`); }
  }, []);
  if (!r) return null;
  if (r.etat === 'ok') return <p className="succes" role="status">Merci, le paiement est bien reçu{r.recu ? ` (reçu ${r.recu})` : ''}. La carte concernée est à jour.</p>;
  if (r.etat === 'echec') return <p className="erreur" role="alert">Le paiement n’a pas abouti : rien n’a été débité. Vous pouvez réessayer, ou payer au forum.</p>;
  return <p className="small" role="status">Votre paiement est en cours de vérification. Votre reçu apparaîtra ici dans quelques minutes.</p>;
}

// Paiement en ligne HelloAsso : n'apparaît que lorsque le compte HelloAsso est branché
function PayerEnLigne({ objet, libelle }: { objet: string; libelle: string }) {
  const [etat, setEtat] = useState<{ actif: boolean; test?: boolean } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { fetch('/api/paiement').then((r) => r.json()).then(setEtat).catch(() => setEtat({ actif: false })); }, []);
  if (!etat?.actif) return null;
  const payer = async () => {
    setEnvoi(true); setErr('');
    try {
      const r = await fetch('/api/paiement', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ objet }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setErr(j.erreur ?? 'Le paiement n’a pas pu s’ouvrir.'); setEnvoi(false); return; }
      location.href = j.url;
    } catch { setErr('Pas de réseau. Réessayez dans un instant.'); setEnvoi(false); }
  };
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={payer}>{envoi ? 'Ouverture du paiement…' : libelle}</button>
      <p className="small muted" style={{ margin: 0 }}>{objet === 'cotisation_par_carte'
        ? 'Paiement sécurisé par HelloAsso : vous entrez votre carte une seule fois, chez HelloAsso. Le premier mois est débité aujourd’hui, puis le même jour chaque mois jusqu’en décembre. En janvier, vous relancez la cotisation pour l’année. Chaque mois, un reçu numéroté arrive dans votre espace.'
        : 'Paiement sécurisé par HelloAsso, par carte bancaire. Votre reçu numéroté arrive dans votre espace.'}{etat.test ? ' (Mode test : aucun débit réel.)' : ''}</p>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

// Cotisation mensuelle : par carte (échéancier HelloAsso jusqu'en décembre) ou par virement permanent depuis sa banque.
// Le site ne demande jamais le RIB des familles.
function CotisationChaqueMois({ p }: { p: R }) {
  const sb = createClient();
  const [regl, setRegl] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<R | null | undefined>(undefined);
  const [virement, setVirement] = useState<string | null>(p.virement_permanent_le ?? null);
  const [copie, setCopie] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    sb.from('reglages').select('cle,valeur').in('cle', ['iban_dk', 'bic_dk', 'tarif_cotisation', 'tarif_senior'])
      .then(({ data }) => setRegl(Object.fromEntries((data ?? []).map((x: R) => [x.cle, String(x.valeur ?? '')]))));
    sb.from('paiements_en_ligne').select('id, montant, paye_le, fin_echeancier, echeances').eq('profil_id', p.id).gt('echeances', 1).eq('statut', 'paye')
      .order('paye_le', { ascending: false }).limit(1)
      .then(({ data, error }) => setPlan(error ? null : (data?.[0] ?? null)));
  }, [sb, p.id]);
  const senior = p.formule === 'senior' || (p.formule_souhaitee === 'senior' && p.declare_senior);
  const tarif = (senior ? regl.tarif_senior : regl.tarif_cotisation) || (senior ? '10 € par mois' : '30 € par mois');
  const iban = (regl.iban_dk ?? '').replace(/\s+/g, '').toUpperCase();
  const ibanLisible = iban.replace(/(.{4})/g, '$1 ').trim();
  const planActif = plan && (!plan.fin_echeancier || plan.fin_echeancier >= auj());
  const copier = async (texte: string, quoi: string) => { try { await navigator.clipboard.writeText(texte); setCopie(quoi); setTimeout(() => setCopie(''), 2500); } catch { /* copie impossible */ } };
  const declarer = async (actif: boolean) => {
    setErr('');
    const { data, error } = await sb.rpc('declarer_virement_permanent', { p_actif: actif });
    if (error) { setErr('L’enregistrement n’a pas fonctionné. Réessayez dans un instant.'); return; }
    setVirement((data as string | null) ?? null);
  };
  return (
    <section className="panneau es-cotis" aria-labelledby="t-cotis">
      <h3 id="t-cotis">Ma cotisation chaque mois</h3>
      <p style={{ margin: 0 }}>{tarif}. Deux façons de ne plus y penser. Vous ne nous donnez jamais votre RIB.</p>
      <div className="es-cotis-choix">
        <div className="es-cotis-c">
          <b>Par carte bancaire, chaque mois</b>
          {planActif ? (
            <p className="succes" style={{ margin: 0 }}>C’est en place : votre carte est débitée chaque mois{plan.fin_echeancier ? ` jusqu’au ${fmtDate(plan.fin_echeancier, { dateStyle: 'long' })}` : ''}. Pour l’arrêter ou changer de carte, écrivez à la trésorerie.</p>
          ) : plan === undefined ? <p className="muted" style={{ margin: 0 }}>…</p> : (<>
            <p style={{ margin: 0 }}>Vous entrez votre carte une fois chez HelloAsso, et c’est réglé pour l’année.</p>
            <PayerEnLigne objet="cotisation_par_carte" libelle="Mettre en place par carte" />
          </>)}
        </div>
        <div className="es-cotis-c">
          <b>Par virement permanent</b>
          {iban ? (<>
            <p style={{ margin: 0 }}>Dans l’application de votre banque, créez un virement permanent mensuel vers le compte de la maison :</p>
            <dl className="es-rib">
              <div><dt>Bénéficiaire</dt><dd>Diémé Kunda</dd></div>
              <div><dt>IBAN</dt><dd><code>{ibanLisible}</code> <button className="lien" onClick={() => copier(iban, 'iban')}>{copie === 'iban' ? 'Copié' : 'Copier'}</button></dd></div>
              {regl.bic_dk && <div><dt>BIC</dt><dd><code>{regl.bic_dk}</code></dd></div>}
              <div><dt>Montant</dt><dd>{tarif}</dd></div>
              <div><dt>Libellé à écrire</dt><dd><code>COTIS {p.numero_membre}</code> <button className="lien" onClick={() => copier(`COTIS ${p.numero_membre}`, 'ref')}>{copie === 'ref' ? 'Copié' : 'Copier'}</button></dd></div>
            </dl>
            <p className="small muted" style={{ margin: 0 }}>Le libellé avec votre numéro de membre permet à la trésorerie de reconnaître votre virement et de vous envoyer votre reçu.</p>
            {virement
              ? <p className="small" style={{ margin: 0 }}>Vous avez indiqué l’avoir mis en place le {fmtDate(virement, { dateStyle: 'long' })}. <button className="lien" onClick={() => declarer(false)}>Je l’ai arrêté</button></p>
              : <button className="btn o" style={{ justifySelf: 'start' }} onClick={() => declarer(true)}>J’ai mis en place mon virement</button>}
          </>) : (
            <p style={{ margin: 0 }} className="muted">Disponible dès l’ouverture du compte bancaire de la maison. Les coordonnées s’afficheront ici.</p>
          )}
        </div>
      </div>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </section>
  );
}

// Payer pour un proche (père, mère, oncle, tante…) : on le retrouve avec le numéro et le nom écrits sur sa carte.
// Il reçoit le reçu et la carte à son nom ; le payeur garde la trace de ce qu'il a réglé.
function PayerPourUnProche({ p }: { p: R }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [numero, setNumero] = useState('');
  const [nom, setNom] = useState('');
  const [proche, setProche] = useState<R | null>(null);
  const [actif, setActif] = useState<{ actif: boolean; test?: boolean } | null>(null);
  const [envoi, setEnvoi] = useState('');
  const [err, setErr] = useState('');
  const [faits, setFaits] = useState<R[]>([]);
  useEffect(() => {
    fetch('/api/paiement').then((r) => r.json()).then(setActif).catch(() => setActif({ actif: false }));
    sb.from('paiements_en_ligne').select('id, objet, montant, echeances, numero_recu, pour_libelle, paye_le').eq('payeur_id', p.id).eq('statut', 'paye')
      .order('paye_le', { ascending: false }).limit(20).then(({ data }) => setFaits(data ?? []));
  }, [sb, p.id]);
  const chercher = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setProche(null);
    if (!numero.trim() || !nom.trim()) { setErr('Indiquez son numéro de membre et son nom de famille, tels qu’écrits sur sa carte.'); return; }
    setEnvoi('chercher');
    const { data, error } = await sb.rpc('trouver_proche', { p_numero: numero.trim(), p_nom: nom.trim() });
    setEnvoi('');
    // Messages écrits pour les familles : exception (limite d'essais, ancienne version) ou { erreur } (personne non trouvée)
    if (error) { setErr(error.code === 'P0001' ? error.message : 'La recherche n’a pas fonctionné. Réessayez dans un instant.'); return; }
    const d = (data ?? null) as R | null;
    if (!d || typeof d.erreur === 'string' || !d.prenom) { setErr(d?.erreur ?? 'La recherche n’a pas fonctionné. Réessayez dans un instant.'); return; }
    if (d.numero) setNumero(String(d.numero));   // numéro tapé court (« 61 ») : on affiche le numéro complet
    setProche(d);
  };
  const payer = async (pour: 'carte' | 'cotisation_mensuelle', echeances = 1) => {
    setErr(''); setEnvoi(`${pour}-${echeances}`);
    try {
      const r = await fetch('/api/paiement', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objet: 'pour_proche', numero: numero.trim(), nom: nom.trim(), pour, echeances }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setErr(j.erreur ?? 'Le paiement n’a pas pu s’ouvrir.'); setEnvoi(''); return; }
      location.href = j.url;
    } catch { setErr('Pas de réseau. Réessayez dans un instant.'); setEnvoi(''); }
  };
  const eurs = (n: any) => `${Number(n ?? 0).toLocaleString('fr-FR')} €`;
  const qui = proche ? `${proche.prenom}${proche.initiale ? ` ${proche.initiale}.` : ''}` : '';
  // Ce que la base renvoie dépend du lien de famille : un proche lié voit ce qui est à régler (carte, cotisation), sans date ;
  // quelqu'un d'autre voit seulement « carte à régler ». Les champs absents ne s'affichent pas.
  const lie = proche?.lien !== false;
  const carteARegler = !!proche && (proche.carte_a_regler ?? !proche.carte_valide) === true;
  const cotisPossible = !!proche && lie && (proche.cotisation_possible ?? proche.carte_valide) === true && proche.tarif_cotisation != null;
  const cotisARegler = !!proche && (proche.cotisation_a_regler ?? !(proche.cotisation_jusquau && proche.cotisation_jusquau >= auj())) === true;
  const bloque = !!proche && lie && (proche.suspendue === true || proche.charte === false);
  const etatProche = !proche ? '' : proche.suspendue === true ? 'Carte suspendue : voir avec le bureau.'
    : proche.charte === false ? 'N’a pas encore signé la charte : l’accueil peut l’aider.'
    : !lie ? (carteARegler ? 'Sa carte est à régler.' : 'Rien à régler en ligne pour sa carte. Pour une question, voyez la trésorerie.')
    : `${carteARegler ? (cotisPossible ? 'Carte à renouveler.' : 'Carte à régler.') : 'Carte réglée.'}${cotisPossible ? (cotisARegler ? ' Cotisation à régler.' : ' Cotisation à jour.') : ''}`;
  return (
    <section className="panneau es-proche" aria-labelledby="t-proche">
      <h3 id="t-proche">Payer pour un proche</h3>
      <p style={{ margin: 0 }}>Réglez la carte d’un membre de la famille (un oncle, une tante, un neveu…), ou la cotisation d’un proche de votre foyer, de votre conjoint, de vos parents, enfants, frères et sœurs ou grands-parents. Le reçu et la carte sont à son nom.</p>
      {!ouvert ? <button className="btn o" style={{ justifySelf: 'start' }} onClick={() => setOuvert(true)}>Payer pour un proche</button> : (<>
        <PucesFamille titre="Mes proches déjà membres : une touche remplit son numéro et son nom" choisi={null} filtre={adulteMembre}
          onChoisir={(x) => { setNumero(x.numero_membre); setNom(x.nom ?? ''); setProche(null); setErr(''); }} />
        <form className="es-proche-f" onSubmit={chercher} noValidate>
          <label className="champ"><span>Son numéro de membre</span>
            <input className="input" value={numero} onChange={(e) => { setNumero(e.target.value.toUpperCase()); setProche(null); }} placeholder="DK-2026-0012" autoCapitalize="characters" autoComplete="off" /></label>
          <label className="champ"><span>Son nom de famille</span>
            <input className="input" value={nom} onChange={(e) => { setNom(e.target.value); setProche(null); }} autoComplete="off" /></label>
          <button className="btn" disabled={envoi === 'chercher'}>{envoi === 'chercher' ? 'Recherche…' : 'Retrouver'}</button>
        </form>
        <p className="small muted" style={{ margin: 0 }}>Le numéro est écrit sur sa carte. Votre proche n’a pas encore de compte ? L’accueil peut l’inscrire avec vous, au forum ou auprès du bureau : il reçoit son numéro, puis vous payez ici.</p>
        {proche && (
          <div className="es-proche-r" role="status">
            <b>{qui}</b>
            <span>{etatProche}</span>
            {!lie && <p className="small muted" style={{ margin: 0 }}>Sa cotisation se règle en ligne seulement par un proche de sa famille (même foyer, conjoint, parent, enfant, frère ou sœur, grand-parent), ou auprès de la trésorerie.</p>}
            {!actif?.actif ? <p className="small muted" style={{ margin: 0 }}>Le paiement en ligne n’est pas encore ouvert : réglez au forum ou auprès de la trésorerie, en donnant son numéro.</p>
              : !bloque && (carteARegler || cotisPossible) && (
              <div className="es-proche-b">
                {carteARegler && proche.tarif_carte != null && <button className="btn" disabled={!!envoi} onClick={() => payer('carte')}>{envoi === 'carte-1' ? 'Ouverture…' : `Payer sa carte (${eurs(proche.tarif_carte)}, valable jusqu’au 31/12/${finCarte().slice(0, 4)})`}</button>}
                {cotisPossible && <button className="btn" disabled={!!envoi} onClick={() => payer('cotisation_mensuelle')}>{envoi === 'cotisation_mensuelle-1' ? 'Ouverture…' : `Payer un mois de cotisation (${eurs(proche.tarif_cotisation)})`}</button>}
                {cotisPossible && !proche.plan_actif && <button className="btn o" disabled={!!envoi} onClick={() => payer('cotisation_mensuelle', 12)}>{envoi === 'cotisation_mensuelle-12' ? 'Ouverture…' : `Sa cotisation chaque mois sur ma carte (${eurs(proche.tarif_cotisation)} par mois, jusqu’en décembre)`}</button>}
                {cotisPossible && proche.plan_actif === true && <p className="small" style={{ margin: 0 }}>Sa cotisation par carte est déjà en place.</p>}
                <p className="small muted" style={{ margin: 0 }}>Paiement sécurisé par HelloAsso, avec votre carte bancaire.{actif.test ? ' (Mode test : aucun débit réel.)' : ''}</p>
              </div>)}
          </div>
        )}
        {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      </>)}
      {faits.length > 0 && (
        <div className="es-proche-h">
          <span className="es-lab">Ce que j’ai payé pour mes proches</span>
          {faits.map((f) => <p key={f.id} style={{ margin: 0 }}>{f.pour_libelle} · {f.objet === 'carte' ? 'carte' : f.echeances > 1 ? 'cotisation chaque mois' : 'cotisation'} · {eurs(f.montant)}{f.echeances > 1 ? '/mois' : ''}{f.numero_recu ? ` · reçu ${f.numero_recu}` : ''} · {fmtDate(f.paye_le, { dateStyle: 'medium' })}</p>)}
        </div>
      )}
    </section>
  );
}

// Don au fonds d'avenir, en ligne (HelloAsso). Montant libre de 1 € à 5 000 €.
function FaireUnDon() {
  const [actif, setActif] = useState<{ actif: boolean; test?: boolean } | null>(null);
  const [montant, setMontant] = useState('20');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { fetch('/api/paiement').then((r) => r.json()).then(setActif).catch(() => setActif({ actif: false })); }, []);
  if (!actif?.actif) return null;
  const m = Number(montant.replace(',', '.'));
  const donner = async () => {
    if (!(m >= 1 && m <= 5000)) { setErr('Indiquez un don entre 1 € et 5 000 €.'); return; }
    setEnvoi(true); setErr('');
    try {
      const r = await fetch('/api/paiement', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ objet: 'don', montant: m }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setErr(j.erreur ?? 'Le don n’a pas pu s’ouvrir.'); setEnvoi(false); return; }
      location.href = j.url;
    } catch { setErr('Pas de réseau. Réessayez dans un instant.'); setEnvoi(false); }
  };
  return (
    <section id="don" className="panneau es-don" aria-labelledby="t-don">
      <h3 id="t-don">Faire un don au fonds d’avenir</h3>
      <p style={{ margin: 0 }}>Il aide les jeunes de la famille : permis, formation, projet. Les aides sont attribuées sur dossier par la commission.</p>
      <div className="es-don-choix" role="group" aria-label="Montant du don">
        {['10', '20', '50', '100'].map((v) => <button key={v} type="button" className={`btn sm ${montant === v ? '' : 'o'}`} aria-pressed={montant === v} onClick={() => setMontant(v)}>{v} €</button>)}
        <label className="es-don-autre"><span className="sr">Autre montant</span><input className="input" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d,.]/g, '').slice(0, 7))} aria-label="Montant en euros" /> €</label>
      </div>
      <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={donner}>{envoi ? 'Ouverture…' : `Donner ${Number.isFinite(m) && m > 0 ? `${m.toLocaleString('fr-FR')} €` : ''}`}</button>
      <p className="small muted" style={{ margin: 0 }}>Paiement sécurisé par HelloAsso. Votre reçu arrive dans votre espace.{actif.test ? ' (Mode test : aucun débit réel.)' : ''}</p>
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </section>
  );
}

export function MaCarte({ p, aller, lignee }: { p: R; aller: Aller; lignee?: string | null }) {
  // La carte seule, prête à être montrée : format carte bancaire, métal nuit et bronze (retour du format paysage, président 28/12).
  // Le reste est dans « Mes paiements ».
  const sb = createClient();
  const valide = carteValable(p);
  // La photo vient du profil (ma fiche de personne, même rangement que l'avatar) ; sans photo : les initiales
  const [moiP, setMoiP] = useState<{ id: string; photo?: string | null } | null>(null);
  const chargerMoi = useCallback(() => { sb.rpc('ma_fiche_famille').then(({ data }) => { const m = (data as FicheFamille | null)?.moi; if (m) setMoiP({ id: m.id, photo: m.photo }); }); }, [sb]);
  useEffect(() => { chargerMoi(); }, [chargerMoi]);
  const url = usePhotos([moiP?.photo])(moiP?.photo);
  const [photoOuverte, setPhotoOuverte] = useState(false);
  const [presenter, setPresenter] = useState(false);
  const c: CarteInfos = { prenom: p.prenom, nom: p.nom, numero: p.numero_membre, formule: p.formule, statut: p.statut, valide_jusquau: p.carte_valide_jusquau,
    jeton: p.carte_jeton, lignee, id: moiP?.id ?? p.id, photoUrl: url, foyer: [p.nom, p.ville].filter(Boolean).join(', ') || null };
  return (
    <div className="es-carte-seule">
      <h2 className="sr-only">Ma carte</h2>
      <CarteMembre c={c} onPresenter={valide && p.carte_jeton ? () => setPresenter(true) : undefined} />
      <div className="actions-carte">
        {valide && p.carte_jeton
          ? <button type="button" className="btn" onClick={() => setPresenter(true)}><Picto n="qr" />Présenter ma carte</button>
          : <button type="button" className="btn" onClick={() => aller('paiements')}>Activer ma carte</button>}
        {PHOTOS_ACTIVES && moiP && <button type="button" className="btn o" aria-expanded={photoOuverte} onClick={() => setPhotoOuverte(!photoOuverte)}><Picto n="photo" />{moiP.photo ? 'Changer ma photo' : 'Ajouter ma photo'}</button>}
      </div>
      {PHOTOS_ACTIVES && moiP && photoOuverte && (
        <div className="panneau es-carte-photo"><ChoixPhoto personneId={moiP.id} actuelle={moiP.photo} onFini={() => { chargerMoi(); setPhotoOuverte(false); }} /></div>)}
      {PHOTOS_ACTIVES && moiP && !moiP.photo && !photoOuverte && (
        <p className="es-carte-note">Avec votre photo, la personne qui vérifie votre carte à l’entrée vous reconnaît d’un coup d’œil.</p>)}
      <p className="note-discrete"><Picto n="cadenas" /><span>Votre photo vient de votre profil. Elle n’est montrée qu’à vous et, à l’entrée, à la personne qui vérifie votre carte. <a className="lien" href="/carte">Votre carte et vos billets, même sans réseau</a></span></p>
      {valide
        ? <button type="button" className="lien" onClick={() => aller('paiements')}>Ma cotisation et mes reçus</button>
        : <button type="button" className="lien" onClick={() => aller('paiements')}>Comment activer ma carte</button>}
      {presenter && <CartePresenter c={c} fermer={() => setPresenter(false)} />}
    </div>
  );
}

/** « Présenter ma carte » : plein écran nuit pour l'entrée. En haut la carte (photo, nom, numéro), en dessous le grand QR
 *  sur son panneau blanc, lisible au scan ; l'écran reste allumé si le téléphone le permet. */
function CartePresenter({ c, fermer }: { c: CarteInfos; fermer: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    const debord = document.body.style.overflow; document.body.style.overflow = 'hidden';
    // Garder l'écran allumé pendant le contrôle (si le téléphone le permet)
    let verrou: any = null;
    (navigator as any).wakeLock?.request?.('screen').then((v: any) => { verrou = v; }).catch(() => {});
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = debord; verrou?.release?.().catch?.(() => {}); avant?.focus?.(); };
  }, [fermer]);
  const nom = [c.prenom, c.nom].filter(Boolean).join(' ');
  const annee = c.valide_jusquau ? c.valide_jusquau.slice(0, 4) : '';
  // Portail : la rubrique animée (transform) ne doit pas servir de cadre au plein écran
  return createPortal(
    <div className="pres" role="dialog" aria-modal="true" aria-label={`Carte de ${nom}, à présenter`} ref={ref}>
      <div className="pres-haut"><button type="button" className="pres-fermer" onClick={fermer}><Picto n="retour" />Ma carte</button></div>
      <div className="pres-corps">
        <div className="pres-carte"><CarteMembre c={c} sansQr /></div>
        {c.jeton && <span className="pres-qr"><QR valeur={`https://diemekunda.com/verif/${c.jeton}`} taille={300} alt="Code QR de vérification de la carte" /></span>}
        {annee && <span className="valide"><Picto n="coche" />Carte valable en {annee}</span>}
        <p className="aide">Montrez cet écran à la personne de l’accueil&nbsp;: elle scanne le code.</p>
      </div>
    </div>, document.body);
}

/* ================================================================ Mes paiements : formule, ce qui reste à régler, relevé */
export function MesPaiements({ p, aller }: { p: R; aller: Aller }) {
  const sb = createClient();
  const [recus, setRecus] = useState<R[] | null>(null);
  const [aRegler, setARegler] = useState<R[]>([]);
  useEffect(() => {
    sb.from('paiements').select('id,numero_recu,objet,montant,moyen,sens,note,created_at').eq('profil_id', p.id).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setRecus(data ?? []));
    // Activités où je suis inscrit, payantes et pas encore réglées
    sb.from('inscriptions').select('code,nb_personnes,prix_applique,paye_le,annulee_le,pointe_le, evenements(slug,titre,debut,statut,lien_paiement)').eq('profil_id', p.id).is('annulee_le', null).is('paye_le', null).gt('prix_applique', 0)
      .then(({ data }) => setARegler(((data ?? []) as R[]).map((i): R => ({ ...i, ev: Array.isArray(i.evenements) ? i.evenements[0] : i.evenements }))
        .filter((i) => i.ev && i.ev.statut !== 'annule' && i.ev.statut !== 'brouillon' && (+new Date(i.ev.debut) > Date.now() - 12 * 3600e3 || !!i.pointe_le)).sort((x, y) => +new Date(x.ev.debut) - +new Date(y.ev.debut))));
  }, [sb, p.id]);
  const valide = carteValable(p);
  const cotisant = ['cotisant', 'senior'].includes(p.formule);
  const souhaite = ['cotisant', 'senior'].includes(p.formule_souhaitee);
  const cotisAJour = cotisant && !!p.cotisation_a_jour_jusquau && p.cotisation_a_jour_jusquau >= auj();
  const { pct, ageSenior } = useReglagesTarifs();
  const eur = (n: number) => `${Number(n).toFixed(2).replace('.', ',').replace(',00', '')} €`;
  // Relevé groupé par mois, comme un relevé de carte bancaire
  const parMois: [string, R[]][] = [];
  (recus ?? []).forEach((r) => {
    const m = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', month: 'long', year: 'numeric' }).format(new Date(r.created_at));
    const g = parMois.find(([k]) => k === m); if (g) g[1].push(r); else parMois.push([m, [r]]);
  });
  return (
    <div className="es-pile">
      <RetourPaiement />
      <div className="es-titre"><h2>Mes paiements</h2><p>Votre formule, ce qui reste à régler et tous vos reçus.</p></div>

      <section className={`es-statut${valide ? ' ok' : ''}`} aria-label="Ma formule">
        <div className="es-statut-tete">
          <span className="es-statut-lab">Ma formule</span>
          <b>{FORMULES[valide ? p.formule : p.formule_souhaitee] ?? FORMULES.carte_seule}</b>
        </div>
        <ul className="es-statut-lignes">
          <li><span>Carte</span><b>{valide && p.carte_valide_jusquau ? `Active jusqu’au ${fmtDate(p.carte_valide_jusquau, { dateStyle: 'long' })}` : 'À activer'}</b></li>
          {(cotisant || souhaite) && <li><span>Cotisation</span><b>{cotisAJour ? `Réglée jusqu’au ${fmtDate(p.cotisation_a_jour_jusquau, { dateStyle: 'long' })}` : cotisant ? 'À régler : prix réduits en pause' : 'Pas encore commencée'}</b></li>}
          <li><span>Mes prix</span><b>{cotisAJour ? `Jusqu’à −${pct} % sur les activités` : 'Prix normal'}</b></li>
        </ul>
      </section>

      {valide && <RappelRenouvellement />}

      {!valide && (
        <section className="panneau es-action" aria-labelledby="t-activer">
          <h3 id="t-activer">Activer ma carte · 30 €</h3>
          <p style={{ margin: 0 }}>Elle ouvre les services et vaut jusqu’au 31 décembre {finCarte().slice(0, 4)}. Au forum du {FORUM_DATE.court}, payez en espèces à l’accueil : la carte s’active tout de suite, avec un reçu.</p>
          <PayerEnLigne objet="carte" libelle="Payer ma carte en ligne" />
        </section>
      )}
      {valide && cotisant && !cotisAJour && (
        <section className="panneau es-action" aria-labelledby="t-cotis-regler">
          <h3 id="t-cotis-regler">Régler ma cotisation</h3>
          <p style={{ margin: 0 }}>Réglez-la en ligne, au forum ou auprès de la trésorerie : vos prix réduits reviennent aussitôt.</p>
          <PayerEnLigne objet={p.formule === 'senior' ? 'cotisation_senior' : 'cotisation_mensuelle'} libelle="Payer ma cotisation en ligne" />
        </section>
      )}

      {aRegler.length > 0 && (
        <section aria-labelledby="t-aregler">
          <p className="es-lab" id="t-aregler">À régler</p>
          <ul className="es-releve">
            {aRegler.map((i) => (
              <li key={i.code} className="att">
                <span className="es-releve-txt"><b>{i.ev.titre}</b><small>{fmtDate(i.ev.debut, { dateStyle: 'long' })}{i.nb_personnes > 1 ? ` · ${i.nb_personnes} personnes` : ''}</small></span>
                <span className="es-releve-mt">{eur(Number(i.prix_applique) * (i.nb_personnes || 1))}
                  {i.ev.lien_paiement ? <a className="btn sm" href={i.ev.lien_paiement} target="_blank" rel="noopener noreferrer">Payer</a> : <small>{+new Date(i.ev.debut) > Date.now() ? 'sur place' : 'auprès de la trésorerie'}</small>}</span>
              </li>))}
          </ul>
        </section>
      )}

      {!cotisant && (
        <section className="es-pourquoi" aria-labelledby="t-pourquoi">
          <div>
            <p className="es-pourquoi-chiffre">−{pct} %</p>
            <h3 id="t-pourquoi">Avec la cotisation</h3>
            <p>30 € par mois, facultative : jusqu’à −{pct} % sur les sorties, les cours et les ateliers, pour vous et vos enfants mineurs. Seniors (à partir de {ageSenior} ans) : 10 € par mois, même remise. Une sortie à 20 € vous revient à {eur(prixCotisantDe(20, pct))}.</p>
            <p className="small">La cotisation ne donne pas droit à une aide du fonds : chaque aide est décidée sur dossier.</p>
            {!souhaite && <a className="btn o" href="/bienvenue?etape=participation">Je veux cotiser</a>}
          </div>
        </section>
      )}
      {valide && (cotisant || souhaite) && <CotisationChaqueMois p={p} />}

      <section aria-labelledby="t-releve">
        <p className="es-lab" id="t-releve">Mon relevé</p>
        {recus === null ? <p className="muted">…</p> : !recus.length ? (
          <div className="es-vide"><p>Aucun paiement pour l’instant. Chaque paiement vous donne un reçu numéroté, qui s’affiche ici.</p></div>
        ) : parMois.map(([m, lignes]) => (
          <div key={m} className="es-releve-mois">
            <h3>{m}</h3>
            <ul className="es-releve">
              {lignes.map((x) => (
                <li key={x.id} className={x.sens === 'remboursement' ? 'remb' : undefined}>
                  <span className="es-releve-jour">{fmtDate(x.created_at, { day: 'numeric' })}</span>
                  <span className="es-releve-txt"><b>{x.sens === 'remboursement' ? 'Remboursement · ' : ''}{OBJETS_PAIEMENT[x.objet] ?? x.objet}</b>
                    <small>Reçu {x.numero_recu} · {MOYENS[x.moyen] ?? x.moyen}{x.sens === 'remboursement' && x.note ? ` · ${x.note}` : ''}</small></span>
                  <span className="es-releve-mt">{x.sens === 'remboursement' ? '+ ' : ''}{eur(Number(x.montant))}</span>
                </li>))}
            </ul>
          </div>))}
      </section>

      {p.charte_signee_le && <PayerPourUnProche p={p} />}
      <FaireUnDon />
      <div className="es-info"><span>Avantages chez les partenaires</span><b>Bientôt</b><p>Les commerces et partenaires de la maison arrivent : vous présenterez simplement votre carte.</p></div>
      {!valide && <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => aller('carte')}>Voir ma carte</button>}
    </div>
  );
}
