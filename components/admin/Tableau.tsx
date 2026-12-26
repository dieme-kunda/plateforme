'use client';
// Tableau de bord : « À traiter » (mes_a_traiter) en tête, actions rapides, « à surveiller », chiffres de la maison.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Ico, etatCarte, eur, useAdmin, type R } from './outils';
import AffichesAValider from '@/components/affiches/AffichesAValider';
import BlocATraiter, { useATraiter } from './ATraiter';

export default function Tableau() {
  const sb = createClient();
  const { moi, aller, encaisser, inscrire, membres } = useAdmin();
  const [s, setS] = useState<R | null>(null);
  const [demandes, setDemandes] = useState<R[]>([]);
  const [reprendre, setReprendre] = useState<number | null>(null);
  const [villages, setVillages] = useState<number | null>(null);
  const [plusVieuxEsp, setPlusVieuxEsp] = useState<string | null>(null);
  const [tout, setTout] = useState(false);
  const [errStats, setErrStats] = useState('');
  // Si mes_a_traiter ne répond pas, les demandes et les villages restent signalés ici comme avant
  const { erreur: errAT, lignes: lignesAT } = useATraiter();
  const repli = errAT && !lignesAT;
  useEffect(() => {
    sb.rpc('stats_gouvernement').then(({ data, error }) => { if (error) setErrStats('Les chiffres n’ont pas pu être chargés. Vérifiez la connexion, puis rechargez la page.'); else setS(data as R); });
    sb.rpc('suivi_demandes').then(({ data }) => setDemandes((data as R[]) ?? []));
    sb.rpc('fiches_a_reprendre').then(({ data, error }) => setReprendre(error ? null : ((data as R[]) ?? []).filter((f) => !f.parents_saisis || !f.foyer_saisi).length));
    sb.rpc('liste_villages').then(({ data, error }) => setVillages(error ? null : ((data as R[]) ?? []).filter((v) => !v.valide).length));
    sb.from('paiements').select('created_at').eq('moyen', 'especes').eq('sens', 'encaissement').is('depose_en_banque_le', null).order('created_at').limit(1)
      .then(({ data }) => setPlusVieuxEsp(data?.[0]?.created_at ?? null));
  }, [sb]);

  const urgentes = demandes.filter((d) => d.urgente && ['nouvelle', 'prise_en_charge'].includes(d.statut));
  const nouvelles = demandes.filter((d) => d.statut === 'nouvelle' && !d.urgente);
  const dans30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const echeance = membres.filter((m) => etatCarte(m).cle === 'active' && m.carte_valide_jusquau && m.carte_valide_jusquau <= dans30).length;
  const joursEsp = plusVieuxEsp ? Math.floor((Date.now() - +new Date(plusVieuxEsp)) / 864e5) : 0;
  const heure = new Date().getHours();

  const aTraiter: { ton: 'err' | 'att' | ''; texte: string; bouton: string; faire: () => void }[] = [];
  if (repli) for (const d of urgentes) aTraiter.push({ ton: 'err', texte: `Urgent · ${d.service} · ${fmtDate(d.created_at, { dateStyle: 'short', timeStyle: 'short' })}`, bouton: 'Ouvrir', faire: () => aller('demandes', d.id) });
  if (repli && nouvelles.length) aTraiter.push({ ton: 'att', texte: `${nouvelles.length} nouvelle${nouvelles.length > 1 ? 's' : ''} demande${nouvelles.length > 1 ? 's' : ''} à prendre en charge`, bouton: 'Voir', faire: () => aller('demandes') });
  if (s && Number(s.especes_a_deposer) > 0) aTraiter.push({ ton: joursEsp > 7 ? 'err' : 'att', texte: `${eur(s.especes_a_deposer)} d’espèces à déposer${joursEsp ? ` (depuis ${joursEsp} jour${joursEsp > 1 ? 's' : ''})` : ''}`, bouton: 'Préparer le dépôt', faire: () => aller('finances', 'depots') });
  if (echeance) aTraiter.push({ ton: '', texte: `${echeance} carte${echeance > 1 ? 's' : ''} arrive${echeance > 1 ? 'nt' : ''} à échéance dans 30 jours`, bouton: 'Voir', faire: () => aller('membres') });
  if (repli && villages) aTraiter.push({ ton: '', texte: `${villages} village${villages > 1 ? 's' : ''} proposé${villages > 1 ? 's' : ''} à valider`, bouton: 'Valider', faire: () => aller('villages') });
  if (reprendre) aTraiter.push({ ton: '', texte: `${reprendre} fiche${reprendre > 1 ? 's' : ''} famille à reprendre avec le membre`, bouton: 'Voir', faire: () => aller('membres', 'reprendre') });
  if (s && s.sans_carte > 0) aTraiter.push({ ton: '', texte: `${s.sans_carte} membre${s.sans_carte > 1 ? 's' : ''} sans carte`, bouton: 'Voir', faire: () => aller('membres') });

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div>
          <p className="lab">{fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{heure < 18 ? 'Bonjour' : 'Bonsoir'} {moi.prenom ?? ''}</h1>
        </div>
      </header>

      <BlocATraiter siErreur="rien" />

      <AffichesAValider ouvrir={(id) => aller('communication', `activites/${id}`)} />

      <section aria-labelledby="t-actions">
        <h2 id="t-actions" className="ad-h2">Actions rapides</h2>
        <div className="ad-actions">
          <button className="ad-action principale" onClick={() => aller('forum')}><Ico n="scan" taille={40} /><b>Scanner l’entrée</b><span>Accueil plein écran</span></button>
          <button className="ad-action" onClick={() => encaisser(null)}><Ico n="caisse" taille={40} /><b>Encaisser une carte</b><span>Reçu en 2 gestes</span></button>
          <button className="ad-action" onClick={() => inscrire()}><Ico n="ajout" taille={40} /><b>Inscrire quelqu’un</b><span>À un événement, sur place</span></button>
          <button className="ad-action" onClick={() => aller('communication', 'annonce-nouvelle')}><Ico n="annonce" taille={40} /><b>Nouvelle annonce</b><span>Site, espace, WhatsApp</span></button>
          <button className="ad-action" onClick={() => aller('communication', 'activites/nouvelle')}><Ico n="agenda" taille={40} /><b>Nouvelle activité</b><span>Photo, places, billets</span></button>
        </div>
      </section>

      <section aria-labelledby="t-traiter">
        <h2 id="t-traiter" className="ad-h2">{repli ? 'À traiter maintenant' : 'À surveiller'} {aTraiter.length > 0 && <span className="ad-compte">{aTraiter.length}</span>}</h2>
        {!aTraiter.length ? <p className="muted">{s ? 'Rien à signaler. Tout est à jour.' : errStats ? '—' : 'Chargement…'}</p> : (
          <ul className="ad-a-traiter">
            {aTraiter.map((a, i) => (
              <li key={i} className={a.ton}>
                <span className="ad-point" aria-hidden="true" />
                <span className="ad-at-txt">{a.texte}</span>
                <button className="btn sm o" onClick={a.faire}>{a.bouton}</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="t-chiffres">
        <h2 id="t-chiffres" className="ad-h2">La maison en chiffres</h2>
        {!s ? (errStats ? <p className="erreur" role="alert">{errStats}</p> : <p className="muted">Chargement…</p>) : (
          <>
            <div className="ad-chiffres grands">
              <button className="ad-chiffre" onClick={() => aller('membres')}><b>{s.inscrits}</b><span>membres inscrits</span></button>
              <button className="ad-chiffre" onClick={() => aller('membres')}><b>{s.cartes_valides}</b><span>cartes valides</span></button>
              <button className="ad-chiffre" onClick={() => aller('membres')}><b>{Number(s.cotisants) + Number(s.seniors)}</b><span>cotisants (dont {s.seniors} seniors)</span></button>
              <button className="ad-chiffre" onClick={() => aller('finances', 'registre')}><b>{eur(s.encaisse_mois)}</b><span>encaissé ce mois</span></button>
            </div>
            <button className="lien" aria-expanded={tout} onClick={() => setTout(!tout)}>{tout ? 'Masquer les autres indicateurs' : 'Voir tous les indicateurs'}</button>
            {tout && (
              <div className="ad-chiffres">
                <button className="ad-chiffre" onClick={() => aller('membres')}><b>{s.sans_carte}</b><span>sans carte</span></button>
                <button className="ad-chiffre" onClick={() => aller('demandes')}><b>{s.demandes_ouvertes}</b><span>demandes ouvertes</span></button>
                <button className="ad-chiffre" onClick={() => aller('demandes')}><b>{s.demandes_nouvelles}</b><span>nouvelles demandes</span></button>
                <button className="ad-chiffre" onClick={() => aller('communication', 'evenements')}><b>{s.inscrits_evenements}</b><span>inscrits aux événements</span></button>
                <button className="ad-chiffre" onClick={() => aller('finances', 'depots')}><b>{eur(s.especes_a_deposer)}</b><span>espèces à déposer</span></button>
                <div className="ad-chiffre"><b>{s.messages_7j}</b><span>messages (7 jours)</span></div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
