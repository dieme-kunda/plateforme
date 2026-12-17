'use client';
// Vue HelloAsso du back-office : paiements reçus (rapprochés avec nos reçus), solde et versements, campagnes.
// Les chiffres viennent directement de HelloAsso (route serveur /api/admin/helloasso, réservée à la trésorerie).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Chargement, Ico, eur, exporterCsv } from '../outils';
import { Tuile, dateFr } from './commun';

type Paiement = {
  id: number; montant: number; date: string; etat: string; versement: string; dateVersement: string | null;
  payeur: string; email: string | null; campagne: string | null; typeCampagne: string | null;
  commande: number | null; recu: string | null; moyen: string | null;
};
type Campagne = { slug: string; type: string; titre: string; etat: string; url: string | null; debut: string | null; fin: string | null };
type Reponse = {
  actif: boolean; test?: boolean; le?: string; complet?: boolean; erreur?: string;
  paiements?: Paiement[] | null; campagnes?: Campagne[] | null;
  erreurPaiements?: string | null; erreurCampagnes?: string | null;
};
type EnLigne = { id: string; order_id: number | null; numero_recu: string | null; statut: string; montant: number; objet: string; paye_le: string | null };

const ADMIN_HA = 'https://admin.helloasso.com/dieme-kunda-dk';

const ETATS: Record<string, [string, 'ok' | 'att' | 'err' | '']> = {
  Authorized: ['Payé', 'ok'], Registered: ['Enregistré', 'ok'], Pending: ['En attente', 'att'], WaitingBankValidation: ['En attente de la banque', 'att'],
  WaitingBankWithdraw: ['En attente de la banque', 'att'], Refused: ['Refusé', 'err'], Canceled: ['Annulé', 'err'], Refunded: ['Remboursé', ''],
  Refunding: ['Remboursement en cours', 'att'], Contested: ['Contesté', 'err'], Abandoned: ['Abandonné', ''],
};
const VERSEMENTS: Record<string, [string, 'ok' | 'att' | 'err' | '']> = {
  MoneyIn: ['Chez HelloAsso, à verser', 'att'], WaitingForCashOutConfirmation: ['Versement en préparation', 'att'],
  TransferInProgress: ['Virement en cours', 'att'], Transfered: ['Versé sur le compte', 'ok'], CashedOut: ['Versé sur le compte', 'ok'],
  CantTransferReceiverFull: ['Bloqué : compte HelloAsso pas encore validé', 'err'], Refunded: ['Remboursé', ''], Refunding: ['Remboursement en cours', 'att'],
  Contested: ['Contesté', 'err'],
};
const TYPES: Record<string, string> = {
  Donation: 'Don', Membership: 'Adhésion', Event: 'Billetterie', CrowdFunding: 'Collecte', PaymentForm: 'Vente', Checkout: 'Paiement sur le site', Shop: 'Boutique',
};
const STATUT_CAMPAGNE: Record<string, string> = { Public: 'En ligne', Private: 'Privée (lien seulement)', Draft: 'Brouillon', Disabled: 'Fermée' };
const OBJETS: Record<string, string> = { carte: 'Carte de membre', cotisation_mensuelle: 'Cotisation', cotisation_senior: 'Cotisation senior', don: 'Don' };

const PAYES = ['Authorized', 'Registered'];
const A_VERSER = ['MoneyIn', 'WaitingForCashOutConfirmation', 'TransferInProgress', 'CantTransferReceiverFull'];
const VERSES = ['Transfered', 'CashedOut'];

const Pastille = ({ t }: { t: [string, string] }) => <span className={`fin-pastille ${t[1]}`}>{t[0]}</span>;

export default function HelloAsso() {
  const sb = createClient();
  const [r, setR] = useState<Reponse | null>(null);
  const [site, setSite] = useState<EnLigne[]>([]);
  const [err, setErr] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'site' | 'campagnes' | 'a_verser'>('tous');

  const charger = useCallback(async () => {
    setErr(''); setR(null);
    try {
      const [rep, s] = await Promise.all([
        fetch('/api/admin/helloasso', { cache: 'no-store' }).then(async (x) => ({ ok: x.ok, j: await x.json() })),
        sb.from('paiements_en_ligne').select('id, order_id, numero_recu, statut, montant, objet, paye_le').order('created_at', { ascending: false }).limit(1000),
      ]);
      if (!rep.ok) { setErr(rep.j?.erreur ?? 'La vue HelloAsso ne répond pas.'); return; }
      setR(rep.j as Reponse);
      setSite((s.data as EnLigne[]) ?? []);
    } catch { setErr('Pas de réseau pour le moment. Réessayez dans un instant.'); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const parCommande = useMemo(() => new Map(site.filter((x) => x.order_id).map((x) => [Number(x.order_id), x])), [site]);
  const paiements = r?.paiements ?? [];

  const chiffres = useMemo(() => {
    const payes = paiements.filter((p) => PAYES.includes(p.etat));
    const somme = (l: Paiement[]) => l.reduce((a, p) => a + p.montant, 0);
    const aVerser = payes.filter((p) => A_VERSER.includes(p.versement));
    const verses = payes.filter((p) => VERSES.includes(p.versement));
    const bloques = payes.filter((p) => p.versement === 'CantTransferReceiverFull');
    const dernier = verses.map((p) => p.dateVersement).filter(Boolean).sort().pop() ?? null;
    const mois = new Date().toISOString().slice(0, 7);
    return {
      recu: somme(payes), nb: payes.length, aVerser: somme(aVerser), nbAVerser: aVerser.length, verse: somme(verses), dernier,
      bloque: somme(bloques), mois: somme(payes.filter((p) => p.date?.slice(0, 7) === mois)),
      siteMois: somme(payes.filter((p) => p.date?.slice(0, 7) === mois && p.commande && parCommande.has(p.commande))),
    };
  }, [paiements, parCommande]);

  // Paiements du site payés chez nous mais absents chez HelloAsso (seulement si la liste HelloAsso est complète)
  const manquants = useMemo(() => {
    if (!r?.paiements || !r.complet) return [];
    const ids = new Set(paiements.map((p) => p.commande).filter(Boolean));
    return site.filter((x) => x.statut === 'paye' && x.order_id && !ids.has(Number(x.order_id)));
  }, [r, paiements, site]);
  const anomalies = site.filter((x) => x.statut === 'anomalie');

  const visibles = paiements.filter((p) => {
    const duSite = !!(p.commande && parCommande.has(p.commande));
    if (filtre === 'site') return duSite;
    if (filtre === 'campagnes') return !duSite;
    if (filtre === 'a_verser') return PAYES.includes(p.etat) && A_VERSER.includes(p.versement);
    return true;
  });

  const exporter = () => exporterCsv(`helloasso-paiements-${new Date().toISOString().slice(0, 10)}.csv`,
    ['Date', 'Payeur', 'E-mail', 'Campagne', 'Type', 'Montant', 'État', 'Versement', 'Date du versement', 'Notre reçu', 'Commande HelloAsso'],
    visibles.map((p) => [dateFr(p.date), p.payeur, p.email ?? '', p.campagne ?? '', TYPES[p.typeCampagne ?? ''] ?? p.typeCampagne ?? '', String(p.montant).replace('.', ','),
      ETATS[p.etat]?.[0] ?? p.etat, VERSEMENTS[p.versement]?.[0] ?? p.versement, dateFr(p.dateVersement), (p.commande && parCommande.get(p.commande)?.numero_recu) || '', String(p.commande ?? '')]));

  if (err) return (
    <section className="ad-pile" aria-label="HelloAsso">
      <p className="erreur" role="alert">{err}</p>
      <button className="btn o" style={{ justifySelf: 'start' }} onClick={charger}>Réessayer</button>
    </section>
  );
  if (!r) return <Chargement texte="Lecture des comptes HelloAsso…" />;
  if (!r.actif) return (
    <section className="ad-pile panneau" aria-label="HelloAsso">
      <h2>HelloAsso n’est pas encore relié</h2>
      <p>Les clés HelloAsso ne sont pas posées sur le site. Une fois posées, cette page montre les paiements reçus, l’argent à verser et les campagnes.</p>
    </section>
  );

  const bloque = chiffres.bloque > 0 || paiements.some((p) => p.versement === 'CantTransferReceiverFull');
  return (
    <section className="ad-pile fin-ha" aria-label="HelloAsso">
      <div className="fin-entete">
        <p className="muted" style={{ margin: 0 }}>Chiffres lus chez HelloAsso le {r.le ? new Date(r.le).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : ''}{r.test ? ' · environnement de test' : ''}.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn o sm" onClick={charger}>Actualiser</button>
          <a className="btn o sm" href={ADMIN_HA} target="_blank" rel="noreferrer">Ouvrir HelloAsso</a>
        </div>
      </div>

      {(bloque || r.erreurPaiements) && (
        <div className="fin-alerte" role="status">
          <Ico n="alerte" />
          <div>
            <b>{bloque ? 'Des paiements attendent : HelloAsso ne peut pas encore verser l’argent.' : 'HelloAsso ne donne pas encore les paiements.'}</b>
            <span>Tant que le RIB n’est pas ajouté et que HelloAsso n’a pas validé l’organisation, les paiements en ligne restent bloqués. Ajoutez le RIB dans HelloAsso (Mon compte → Versements).</span>
            <a className="btn o sm" href={ADMIN_HA} target="_blank" rel="noreferrer">Ajouter le RIB</a>
          </div>
        </div>
      )}
      {(anomalies.length > 0 || manquants.length > 0) && (
        <div className="fin-alerte" role="alert">
          <Ico n="alerte" />
          <div>
            <b>À vérifier : {anomalies.length + manquants.length} paiement{anomalies.length + manquants.length > 1 ? 's' : ''} du site</b>
            <span>{anomalies.length > 0 && `${anomalies.length} paiement(s) dont le montant ne correspond pas. `}{manquants.length > 0 && `${manquants.length} reçu(s) émis chez nous qu’HelloAsso ne montre pas (${manquants.slice(0, 4).map((m) => m.numero_recu).join(', ')}).`}</span>
          </div>
        </div>
      )}

      <h2 className="fin-h2">Le solde et les versements</h2>
      <div className="fin-tuiles">
        <Tuile libelle="Reçu en ligne" valeur={eur(chiffres.recu)} detail={`${chiffres.nb} paiement${chiffres.nb > 1 ? 's' : ''}${r.complet ? '' : ' (les 500 plus récents)'}`} />
        <Tuile libelle="Chez HelloAsso, à verser" valeur={eur(chiffres.aVerser)} ton={chiffres.aVerser > 0 ? 'att' : ''} detail={bloque ? 'Bloqué tant que le RIB n’est pas validé' : 'Versé automatiquement sur le compte bancaire'} onClick={() => setFiltre('a_verser')} />
        <Tuile libelle="Déjà versé sur le compte" valeur={eur(chiffres.verse)} ton={chiffres.verse > 0 ? 'ok' : ''} detail={chiffres.dernier ? `Dernier versement le ${dateFr(chiffres.dernier)}` : 'Aucun versement pour le moment'} />
        <Tuile libelle="Ce mois-ci" valeur={eur(chiffres.mois)} detail={`Dont ${eur(chiffres.siteMois)} payés depuis le site`} />
      </div>

      <h2 className="fin-h2">Les paiements reçus</h2>
      <div className="fin-entete">
        <div className="fin-filtres" role="group" aria-label="Filtrer les paiements">
          {([['tous', 'Tous'], ['site', 'Payés sur le site'], ['campagnes', 'Campagnes HelloAsso'], ['a_verser', 'À verser']] as const).map(([k, l]) => (
            <button key={k} className={`btn sm ${filtre === k ? '' : 'o'}`} aria-pressed={filtre === k} onClick={() => setFiltre(k)}>{l}</button>))}
        </div>
        {visibles.length > 0 && <button className="btn o sm" onClick={exporter}>Exporter (tableur)</button>}
      </div>
      {r.erreurPaiements ? <p className="muted">{r.erreurPaiements}</p> : visibles.length === 0 ? (
        <p className="panneau muted" style={{ margin: 0 }}>{paiements.length === 0 ? 'Aucun paiement reçu sur HelloAsso pour le moment.' : 'Aucun paiement dans ce filtre.'}</p>
      ) : (
        <div className="fin-table-defile">
          <table className="table">
            <thead><tr><th>Date</th><th>Payé par</th><th>Pour</th><th style={{ textAlign: 'right' }}>Montant</th><th>État</th><th>Versement</th><th>Notre reçu</th></tr></thead>
            <tbody>{visibles.map((p) => {
              const nous = p.commande ? parCommande.get(p.commande) : undefined;
              return (
                <tr key={p.id}>
                  <td>{dateFr(p.date)}</td>
                  <td>{p.payeur}</td>
                  <td>{nous ? OBJETS[nous.objet] ?? nous.objet : p.campagne ?? '—'}<br /><small className="muted">{nous ? 'Payé sur le site' : TYPES[p.typeCampagne ?? ''] ?? p.typeCampagne ?? ''}</small></td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}><b>{eur(p.montant)}</b></td>
                  <td><Pastille t={ETATS[p.etat] ?? [p.etat, '']} /></td>
                  <td><Pastille t={VERSEMENTS[p.versement] ?? [p.versement, '']} />{p.dateVersement && <><br /><small className="muted">le {dateFr(p.dateVersement)}</small></>}</td>
                  <td>{nous?.numero_recu ? <b>{nous.numero_recu}</b> : nous ? <span className="muted">en cours</span> : <span className="muted">reçu HelloAsso</span>}
                    {p.recu && <><br /><a className="lien" href={p.recu} target="_blank" rel="noreferrer">Attestation</a></>}</td>
                </tr>);
            })}</tbody>
          </table>
        </div>
      )}

      <h2 className="fin-h2">Les campagnes HelloAsso</h2>
      {r.erreurCampagnes ? <p className="muted">{r.erreurCampagnes}</p> : !r.campagnes?.length ? (
        <p className="panneau muted" style={{ margin: 0 }}>Aucune campagne pour le moment. Les paiements du site (carte, cotisation, don) n’ont pas besoin de campagne. Pour une collecte (cagnotte, voyage, événement payant), créez-la dans HelloAsso : elle apparaîtra ici.</p>
      ) : (
        <ul className="fin-campagnes">{r.campagnes.map((c) => {
          const systeme = c.type === 'Checkout'; // canal technique des paiements faits sur le site
          const lignes = paiements.filter((p) => PAYES.includes(p.etat) && (systeme ? p.typeCampagne === 'Checkout' : p.campagne === c.titre));
          return (
            <li key={`${c.type}-${c.slug}`}>
              <div><b>{systeme ? 'Paiements faits sur le site (carte, cotisation, don)' : c.titre}</b><span className="muted">{systeme ? 'Créé automatiquement par HelloAsso pour le site' : `${TYPES[c.type] ?? c.type} · ${STATUT_CAMPAGNE[c.etat] ?? c.etat}`}{c.fin ? ` · jusqu’au ${dateFr(c.fin)}` : ''}</span></div>
              <div className="fin-campagne-somme"><b>{eur(lignes.reduce((a, p) => a + p.montant, 0))}</b><span className="muted">{lignes.length} paiement{lignes.length > 1 ? 's' : ''}</span></div>
              {c.url && !systeme && <a className="btn o sm" href={c.url} target="_blank" rel="noreferrer">Voir la page</a>}
            </li>);
        })}</ul>
      )}
    </section>
  );
}
