'use client';
// Tableau de bord du président (V9.1) : quatre chiffres avec leur phrase, demandes ouvertes par pôle (dans les délais / en retard),
// « Ce qui attend la présidence » (3 lignes, une action chacune), actions rapides. « À traiter » est l'accueil (rubrique à part).
// Mêmes lectures qu'avant (stats_gouvernement, suivi_demandes, fiches_a_reprendre, liste_villages, espèces non déposées).
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { FORUM_DATE, POLES, fmtDate, joursAvant } from '@/lib/donnees';
import { Ico, etatCarte, eur, useAdmin, type R } from './outils';
import AffichesAValider from '@/components/affiches/AffichesAValider';
import { useATraiter } from './ATraiter';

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

  const aTraiter: { ton: 'err' | 'att' | ''; texte: string; bouton: string; faire: () => void; icone?: string }[] = [];
  if (repli) for (const d of urgentes) aTraiter.push({ ton: 'err', texte: `Urgent · ${d.service} · ${fmtDate(d.created_at, { dateStyle: 'short', timeStyle: 'short' })}`, bouton: 'Ouvrir', faire: () => aller('demandes', d.id) });
  if (repli && nouvelles.length) aTraiter.push({ ton: 'att', texte: `${nouvelles.length} nouvelle${nouvelles.length > 1 ? 's' : ''} demande${nouvelles.length > 1 ? 's' : ''} à prendre en charge`, bouton: 'Voir', faire: () => aller('demandes') });
  if (s && Number(s.especes_a_deposer) > 0) aTraiter.push({ ton: joursEsp > 7 ? 'err' : 'att', texte: `${eur(s.especes_a_deposer)} d’espèces à déposer${joursEsp ? ` (depuis ${joursEsp} jour${joursEsp > 1 ? 's' : ''})` : ''}`, bouton: 'Préparer le dépôt', faire: () => aller('finances', 'depots') });
  if (echeance) aTraiter.push({ ton: '', texte: `${echeance} carte${echeance > 1 ? 's' : ''} arrive${echeance > 1 ? 'nt' : ''} à échéance dans 30 jours`, bouton: 'Voir', faire: () => aller('membres') });
  if (repli && villages) aTraiter.push({ ton: '', texte: `${villages} village${villages > 1 ? 's' : ''} proposé${villages > 1 ? 's' : ''} à valider`, bouton: 'Valider', faire: () => aller('villages') });
  if (reprendre) aTraiter.push({ ton: '', texte: `${reprendre} fiche${reprendre > 1 ? 's' : ''} famille à reprendre avec le membre`, bouton: 'Voir', faire: () => aller('membres', 'reprendre') });
  if (s && s.sans_carte > 0) aTraiter.push({ ton: '', texte: `${s.sans_carte} membre${s.sans_carte > 1 ? 's' : ''} sans carte`, bouton: 'Voir', faire: () => aller('membres') });

  // Demandes ouvertes par pôle : suivi_demandes (ouvertes) ; « en retard » : les dossiers en retard de « À traiter »
  const nomPole = (id?: string | null) => POLES.find((p) => p.id === id)?.nom ?? id ?? '';
  const court = (n: string) => n.split(/ & |, /)[0].trim();
  const ouvertes = demandes.filter((d) => !['resolue', 'close'].includes(d.statut));
  const retards = new Map<string, number>();
  (lignesAT ?? []).filter((l) => l.en_retard && l.pole_id).forEach((l) => { const n = nomPole(l.pole_id); retards.set(n, (retards.get(n) ?? 0) + 1); });
  const comptes = new Map<string, number>();
  ouvertes.forEach((d) => { const k = String(d.pole || 'Sans pôle'); comptes.set(k, (comptes.get(k) ?? 0) + 1); });
  const rang = (n: string) => { const i = POLES.findIndex((p) => p.nom === n); return i < 0 ? 99 : i; };
  const parPole = [...comptes.entries()].map(([pole, n]) => ({ pole, n, retard: Math.min(n, retards.get(pole) ?? 0) })).sort((a, b) => rang(a.pole) - rang(b.pole));
  const maxPole = Math.max(1, ...parPole.map((p) => p.n));
  const nbRetard = (lignesAT ?? []).filter((l) => l.en_retard).length;
  const jForum = joursAvant(FORUM_DATE.debut);
  const [toutVoir, setToutVoir] = [tout, setTout];
  const presidence = aTraiter.slice(0, 3);

  return (
    <div className="ad-page tb">
      <header className="ad-titre">
        <div>
          <h1>{heure < 18 ? 'Bonjour' : 'Bonsoir'}{moi.prenom ? `, ${moi.prenom}` : ''}</h1>
          <p>{(() => { const j = fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }); return j.charAt(0).toUpperCase() + j.slice(1); })()}.{jForum > 0 ? ` Le forum des familles a lieu dans ${jForum} jour${jForum > 1 ? 's' : ''}.` : jForum === 0 ? ' Le forum des familles a lieu aujourd’hui.' : ''}</p>
        </div>
      </header>

      <section aria-labelledby="t-chiffres" className="ad-pile">
        <h2 id="t-chiffres" className="sr">La maison en chiffres</h2>
        {!s ? (errStats ? <p className="erreur" role="alert">{errStats}</p> : <div className="kpis" role="status" aria-label="Chargement des chiffres">{[0, 1, 2, 3].map((i) => <div key={i} className="kpi sq"><i className="sq-l1" /><i className="sq-l2" /></div>)}</div>) : (
          <>
            <div className="kpis">
              <button type="button" className="kpi" onClick={() => aller('membres')}><b>{s.inscrits}</b><span>membres inscrits</span>
                <small className={s.sans_carte > 0 ? '' : 'ok'}>{s.sans_carte > 0 ? `dont ${s.sans_carte} sans carte` : 'tous ont leur carte'}</small></button>
              <button type="button" className="kpi" onClick={() => aller('membres')}><b>{s.cartes_valides}</b><span>cartes valables</span>
                <small>{echeance ? `${echeance} arrive${echeance > 1 ? 'nt' : ''} à échéance dans 30 jours` : `${Number(s.cotisants) + Number(s.seniors)} cotisant${Number(s.cotisants) + Number(s.seniors) > 1 ? 's' : ''}, dont ${s.seniors} senior${s.seniors > 1 ? 's' : ''}`}</small></button>
              <button type="button" className="kpi" onClick={() => aller('demandes')}><b>{s.demandes_ouvertes}</b><span>demandes ouvertes</span>
                <small className={nbRetard ? 'err' : s.demandes_nouvelles ? '' : 'ok'}>{nbRetard ? `${nbRetard} en retard` : s.demandes_nouvelles ? `${s.demandes_nouvelles} nouvelle${s.demandes_nouvelles > 1 ? 's' : ''} à prendre` : 'toutes dans les délais'}</small></button>
              <button type="button" className="kpi" onClick={() => aller('finances', 'registre')}><b>{eur(s.encaisse_mois)}</b><span>encaissé ce mois</span>
                <small className={Number(s.especes_a_deposer) > 0 && joursEsp > 7 ? 'err' : ''}>{Number(s.especes_a_deposer) > 0 ? `${eur(s.especes_a_deposer)} d’espèces à déposer` : 'aucune espèce en attente'}</small></button>
            </div>
            <button type="button" className="lien-bo" style={{ justifySelf: 'start' }} aria-expanded={toutVoir} onClick={() => setToutVoir(!toutVoir)}>{toutVoir ? 'Masquer les autres indicateurs' : 'Voir tous les indicateurs'}</button>
            {toutVoir && (
              <div className="kpis petits">
                <button type="button" className="kpi" onClick={() => aller('membres')}><b>{Number(s.cotisants) + Number(s.seniors)}</b><span>cotisants</span><small>dont {s.seniors} senior{s.seniors > 1 ? 's' : ''}</small></button>
                <button type="button" className="kpi" onClick={() => aller('demandes')}><b>{s.demandes_nouvelles}</b><span>nouvelles demandes</span></button>
                <button type="button" className="kpi" onClick={() => aller('communication', 'evenements')}><b>{s.inscrits_evenements}</b><span>inscrits aux événements</span></button>
                <div className="kpi"><b>{s.messages_7j}</b><span>messages (7 jours)</span></div>
              </div>)}
          </>)}
      </section>

      <div className="tb-deux">
        <section aria-labelledby="t-par-pole" className="carte-bo">
          <h2 id="t-par-pole" className="ad-h2">Demandes ouvertes par pôle</h2>
          {!parPole.length ? <p className="muted">{demandes.length ? 'Aucune demande ouverte.' : 'Les demandes ouvertes apparaîtront ici, pôle par pôle.'}</p> : <>
            <p className="legende-bo" aria-hidden="true"><span><i className="ok" />Dans les délais</span><span><i className="err" />En retard</span></p>
            <ul className="barres">
              {parPole.map((p) => (
                <li key={p.pole}>
                  <span>{court(p.pole)}</span>
                  <span className="piste" aria-hidden="true">
                    {p.n - p.retard > 0 && <i className="ok" style={{ width: `${((p.n - p.retard) / maxPole) * 100}%` }} />}
                    {p.retard > 0 && <i className="err" style={{ width: `${(p.retard / maxPole) * 100}%` }} />}
                  </span>
                  <span className="chiffre">{p.n}{p.retard > 0 && <em> dont {p.retard}</em>}<span className="sr"> demande{p.n > 1 ? 's' : ''} ouverte{p.n > 1 ? 's' : ''}{p.retard > 0 ? `, dont ${p.retard} en retard` : ''}</span></span>
                </li>))}
            </ul></>}
        </section>

        <section aria-labelledby="t-traiter" className="carte-bo">
          <h2 id="t-traiter" className="ad-h2">{repli ? 'À traiter maintenant' : 'Ce qui attend la présidence'} {aTraiter.length > 0 && <span className="ad-compte">{aTraiter.length}</span>}</h2>
          {!aTraiter.length ? <p className="muted">{s ? 'Rien n’attend la présidence. Tout est à jour.' : errStats ? 'Les chiffres n’ont pas pu être lus.' : ''}</p> : (
            <ul className="rangees presidence">
              {(toutVoir ? aTraiter : presidence).map((a, i) => (
                <li key={i} className={`rangee ${a.ton}`}>
                  <span className={`tb-pic ${a.ton}`} aria-hidden="true"><Ico n={a.ton === 'err' ? 'alerte' : /espèces|dépôt/.test(a.texte) ? 'caisse' : /carte/.test(a.texte) ? 'carnet' : /village/.test(a.texte) ? 'case' : 'dossier'} taille={22} /></span>
                  <span className="rangee-txt"><b>{a.texte}</b></span>
                  <span className="rangee-act"><button type="button" className={`btn petit${i === 0 ? '' : ' contour'}`} onClick={a.faire}>{a.bouton}</button></span>
                </li>))}
            </ul>)}
          {aTraiter.length > 3 && !toutVoir && <button type="button" className="lien-bo" onClick={() => setToutVoir(true)}>Voir les {aTraiter.length - 3} autres</button>}
        </section>
      </div>

      <AffichesAValider ouvrir={(id) => aller('communication', `activites/${id}`)} />

      <section aria-labelledby="t-actions" className="ad-pile">
        <h2 id="t-actions" className="ad-h2">Actions rapides</h2>
        <div className="actions-rapides">
          <button type="button" className="ar principale" onClick={() => aller('forum')}><span className="ar-rond"><Ico n="scan" /></span><b>Accueil et scan</b><span>Billets et cartes, pour toutes les activités</span></button>
          <button type="button" className="ar" onClick={() => encaisser(null)}><span className="ar-rond"><Ico n="caisse" /></span><b>Encaisser une carte</b><span>Reçu en 2 gestes</span></button>
          <button type="button" className="ar" onClick={() => inscrire()}><span className="ar-rond"><Ico n="ajout-personne" /></span><b>Inscrire quelqu’un</b><span>À un événement, sur place</span></button>
          <button type="button" className="ar" onClick={() => aller('communication', 'annonce-nouvelle')}><span className="ar-rond"><Ico n="annonce" /></span><b>Nouvelle annonce</b><span>Site, espace, WhatsApp</span></button>
          <button type="button" className="ar" onClick={() => aller('communication', 'activites/nouvelle')}><span className="ar-rond"><Ico n="calendrier" /></span><b>Nouvelle activité</b><span>Photo, places, billets</span></button>
        </div>
      </section>
    </div>
  );
}
