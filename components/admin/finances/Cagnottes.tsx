'use client';
// Cagnottes de recueillement (décès) : ouverture avec un référent membre, dons sur place, sorties d'argent
// sur la règle unique du double accord (fin1) : la présidence ET la trésorière, l'accord de celui qui propose compte pour
// son rôle, personne ne donne les deux ; puis notées payées par la trésorerie. Tout est tracé.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ENVELOPPES, nomEnveloppe } from '@/lib/rubriques';
import { Chargement, Feuille, Ico, eur, messageErreur, useAdmin, type R } from '../outils';
import { dateFr } from './commun';
import ChoixMembre from '../ChoixMembre';
import { peutDecider, placeArgent, texteAttente, type Sortie } from './accords';

const sortieCagnotte = (s: R): Sortie => ({ enAttente: s.statut === 'a_valider', double: true, propose: s.demande_par, presidence: s.president_par, tresorerie: s.tresorier_par });

const MOYENS: [string, string][] = [['especes', 'Espèces'], ['cheque', 'Chèque'], ['virement', 'Virement'], ['carte_bancaire', 'Carte bancaire']];
const STATUTS: Record<string, string> = { a_valider: 'À valider', validee: 'Validée, à payer', payee: 'Payée', refusee: 'Refusée' };

export default function Cagnottes() {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [creer, setCreer] = useState(false);
  const [msg, setMsg] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.from('cagnottes').select('*').order('ouverte_le', { ascending: false });
    if (error) { setMsg(/cagnottes/.test(error.message) ? 'Les cagnottes arrivent avec la prochaine mise à jour de la base.' : messageErreur(error)); setL([]); return; }
    const etats = await Promise.all((data ?? []).map((c: R) => sb.rpc('cagnotte_etat', { p_slug: c.slug }).then(({ data: e }) => ({ ...c, etat: e }))));
    setL(etats);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  if (ouverte) return <DetailCagnotte slug={ouverte} retour={() => { setOuverte(null); charger(); }} />;
  return (
    <section className="ad-pile" aria-label="Cagnottes">
      <div className="fin-entete">
        <p className="muted" style={{ margin: 0 }}>Une cagnotte par décès. Le référent de la famille est un membre. Chaque sortie d’argent est validée par le président et le trésorier.</p>
        <button className="btn" onClick={() => setCreer(true)}><Ico n="plus" /> Ouvrir une cagnotte</button>
      </div>
      {msg && <p className="succes" role="status">{msg}</p>}
      {!l ? <Chargement /> : !l.length ? <p className="panneau muted" style={{ margin: 0 }}>Aucune cagnotte pour le moment.</p> : (
        <ul className="fin-campagnes">{l.map((c) => {
          const env: R[] = c.etat?.enveloppes ?? [];
          const recu = env.reduce((a, x) => a + Number(x.recu), 0), sorti = env.reduce((a, x) => a + Number(x.sorti), 0), engage = env.reduce((a, x) => a + Number(x.engage), 0);
          return (
            <li key={c.id}>
              <div><b>{c.titre}</b><span className="muted">{c.statut === 'close' ? 'Close' : 'Ouverte'} · ouverte le {dateFr(c.ouverte_le)} · référent {c.etat?.referent ?? '—'}{c.public ? ' · lien public' : ' · membres'}{engage > 0 ? ` · ${eur(engage)} à valider` : ''}</span></div>
              <div className="fin-campagne-somme"><b>{eur(recu)}</b><span className="muted">reçu · {eur(sorti)} sorti</span></div>
              <button className="btn o sm" onClick={() => setOuverte(c.slug)}>Ouvrir</button>
            </li>);
        })}</ul>
      )}
      {creer && <FormCagnotte fermer={() => setCreer(false)} fini={(slug) => { setCreer(false); setMsg('Cagnotte ouverte.'); setOuverte(slug); }} />}
    </section>
  );
}

function FormCagnotte({ fermer, fini }: { fermer: () => void; fini: (slug: string) => void }) {
  const sb = createClient();
  const [v, setV] = useState({ titre: '', texte: '', public: true });
  const [referent, setReferent] = useState<R | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const ok = v.titre.trim().length >= 3 && !!referent?.numero_membre;
  const enregistrer = async () => {
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('creer_cagnotte', { p_titre: v.titre.trim(), p_texte: v.texte.trim(), p_numero_referent: referent?.numero_membre ?? '', p_publication: null, p_public: v.public });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    fini(String(data));
  };
  return (
    <Feuille titre="Ouvrir une cagnotte de recueillement" ouverte large fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!ok || envoi} onClick={enregistrer}>{envoi ? 'Ouverture…' : 'Ouvrir la cagnotte'}</button></>}>
      <div className="ad-pile">
        <label className="champ"><span>Titre</span><input className="input" value={v.titre} onChange={(e) => setV({ ...v, titre: e.target.value })} maxLength={140} placeholder="Recueillement pour …" /></label>
        <label className="champ"><span>Quelques mots pour les donateurs (facultatif)</span><textarea className="input" value={v.texte} onChange={(e) => setV({ ...v, texte: e.target.value })} maxLength={3000} /></label>
        <ChoixMembre valeur={referent} changer={setReferent} libelle="Le référent de la famille (membre)"
          aide="Tapez son nom : la liste montre son numéro de carte, sa ville et son année de naissance pour ne pas se tromper de personne. Le référent reçoit les virements « courses » et « l’après » ; son RIB se donne à la trésorerie, jamais sur le site." />
        <div className="tuiles petites">
          <button type="button" className="tuile" aria-pressed={v.public} onClick={() => setV({ ...v, public: true })}><b>Lien partageable</b><span>Famille, village, amis : tout le monde peut donner avec le lien.</span></button>
          <button type="button" className="tuile" aria-pressed={!v.public} onClick={() => setV({ ...v, public: false })}><b>Membres seulement</b><span>Visible et ouverte aux seuls membres connectés.</span></button>
        </div>
      </div>
    </Feuille>
  );
}

function DetailCagnotte({ slug, retour }: { slug: string; retour: () => void }) {
  const sb = createClient();
  const { moi, tresorerie, finances } = useAdmin();
  const [e, setE] = useState<R | null>(null);
  const [sorties, setSorties] = useState<R[]>([]);
  const [dons, setDons] = useState<R[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [feuille, setFeuille] = useState<'don' | 'sortie' | 'cloture' | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('cagnotte_etat', { p_slug: slug });
    if (error) { setErr(messageErreur(error)); return; }
    setE(data as R);
    const [s, d] = await Promise.all([
      sb.from('cagnotte_sorties').select('*').eq('cagnotte_id', (data as R).id).order('demande_le', { ascending: false }),
      sb.rpc('dons_cagnotte', { p_cagnotte: (data as R).id }),
    ]);
    setSorties(s.data ?? []); setDons((d.data as R[]) ?? []);
  }, [sb, slug]);
  useEffect(() => { charger(); }, [charger]);
  const faire = async (p: PromiseLike<{ error: any; data?: any }>, ok: string) => {
    setErr(''); setMsg('');
    const { error } = await p;
    if (error) { setErr(messageErreur(error)); return false; }
    setMsg(ok); await charger(); return true;
  };
  if (!e) return <section className="ad-pile">{err ? <p className="erreur">{err}</p> : <Chargement />}<button className="btn o" onClick={retour}>Retour aux cagnottes</button></section>;
  const fonction = moi?.fonction_bureau as string | undefined;
  const lien = `${location.origin}/cagnotte/${e.slug}`;
  const env: R[] = e.enveloppes ?? [];
  // Même calcul que cloturer_cagnotte : dons (moins remboursements) moins sorties validées ou payées.
  const solde = Math.round((env.reduce((a, x) => a + Number(x.recu ?? 0), 0) - env.reduce((a, x) => a + Number(x.sorti ?? 0), 0)) * 100) / 100;
  const enAttente = sorties.filter((s) => s.statut === 'a_valider' || s.statut === 'validee').length;
  const clore = async () => {
    if (e.statut === 'close') { await faire(sb.rpc('cloturer_cagnotte', { p_cagnotte: e.id, p_ouvrir: true }), 'Cagnotte rouverte.'); return; }
    // Solde nul et aucune sortie en attente : rien à demander
    if (solde === 0 && enAttente === 0) {
      setErr(''); setMsg('');
      const { error } = await sb.rpc('cloturer_cagnotte', { p_cagnotte: e.id, p_ouvrir: false });
      if (!error) { setMsg('Cagnotte close.'); await charger(); return; }
      // la base a trouvé un solde (don sans enveloppe, par exemple) : on demande le motif
      if (!/Il reste/.test(error.message ?? '')) { setErr(messageErreur(error)); return; }
    }
    setFeuille('cloture');
  };
  return (
    <section className="ad-pile" aria-label={e.titre}>
      <div className="fin-entete">
        <button className="btn o sm" onClick={retour}>‹ Toutes les cagnottes</button>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a className="btn o sm" href={`/cagnotte/${e.slug}`} target="_blank" rel="noopener">Voir la page</a>
          <button className="btn o sm" onClick={() => navigator.clipboard?.writeText(lien).then(() => setMsg('Lien copié.'))}>Copier le lien</button>
          {finances && <button className="btn o sm" onClick={clore}>{e.statut === 'close' ? 'Rouvrir' : 'Clore la cagnotte'}</button>}
        </div>
      </div>
      <h2 className="fin-h2" style={{ marginTop: 0 }}>{e.titre}</h2>
      <p className="muted" style={{ margin: 0 }}>Référent : {e.referent}{e.referent_numero ? ` (${e.referent_numero})` : ''} · {e.statut === 'close' ? 'close' : 'ouverte'} · {e.public ? 'lien partageable' : 'membres seulement'}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}

      <div className="fin-tuiles">{ENVELOPPES.map(([k, t]) => {
        const x = env.find((y) => y.cle === k) ?? {};
        const reste = Number(x.recu ?? 0) - Number(x.sorti ?? 0) - Number(x.engage ?? 0);
        return <div key={k} className="fin-tuile"><span className="fin-tuile-lib">{t}</span><b className="fin-tuile-val">{eur(x.recu ?? 0)}</b>
          <span className="fin-tuile-det">{x.nb ?? 0} don(s) · sorti {eur(x.sorti ?? 0)}{Number(x.engage) > 0 ? ` · ${eur(x.engage)} à valider` : ''} · reste {eur(reste)}</span></div>;
      })}</div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {tresorerie && e.statut === 'ouverte' && <button className="btn" onClick={() => setFeuille('don')}><Ico n="caisse" /> Enregistrer un don sur place</button>}
        <button className="btn o" onClick={() => setFeuille('sortie')}><Ico n="rembourser" /> Demander une sortie d’argent</button>
      </div>

      <h3 className="fin-h2">Sorties d’argent</h3>
      {!placeArgent(fonction) ? <p className="small muted" style={{ margin: 0 }}>Chaque sortie demande deux accords, la présidence et la trésorière, chacune depuis son propre compte.</p> : null}
      {!sorties.length ? <p className="panneau muted" style={{ margin: 0 }}>Aucune sortie demandée.</p> : (
        <ul className="fin-campagnes">{sorties.map((s) => (
          <li key={s.id}>
            <div><b>{eur(s.montant)} · {nomEnveloppe(s.enveloppe)}</b>
              <span className="muted">{s.mode === 'facture' ? 'Paiement d’une facture' : 'Virement au référent'} à {s.beneficiaire}{s.motif ? ` · ${s.motif}` : ''} · demandée le {dateFr(s.demande_le)}</span>
              <span className="small">Présidence : {s.president_le ? `accord le ${dateFr(s.president_le)}` : 'en attente'} · Trésorerie : {s.tresorier_le ? `accord le ${dateFr(s.tresorier_le)}` : 'en attente'}{s.refus_motif ? ` · Refus : ${s.refus_motif}` : ''}{s.paye_le ? ` · payée le ${dateFr(s.paye_le)}` : ''}</span>
              {s.statut === 'a_valider' && <span className="small" role="status"><b>{texteAttente(sortieCagnotte(s), moi)}</b></span>}</div>
            <span className={`fin-pastille ${s.statut === 'payee' ? 'ok' : s.statut === 'refusee' ? 'err' : 'att'}`}>{STATUTS[s.statut] ?? s.statut}</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {peutDecider(sortieCagnotte(s), moi) && (<>
                <button className="btn sm" onClick={() => faire(sb.rpc('valider_sortie_cagnotte', { p_sortie: s.id, p_accord: true }), 'Votre accord est enregistré.')}>Accorder</button>
                <button className="btn o sm" onClick={() => { const m = prompt('Motif du refus (facultatif)') ?? ''; faire(sb.rpc('valider_sortie_cagnotte', { p_sortie: s.id, p_accord: false, p_motif: m }), 'Sortie refusée.'); }}>Refuser</button>
              </>)}
              {s.statut === 'validee' && finances && <button className="btn sm" onClick={() => faire(sb.rpc('marquer_sortie_payee', { p_sortie: s.id }), 'Sortie notée payée.')}>Noter payée</button>}
            </div>
          </li>))}
        </ul>
      )}

      <h3 className="fin-h2">Les dons</h3>
      {!dons.length ? <p className="panneau muted" style={{ margin: 0 }}>Aucun don pour le moment.</p> : (
        <div className="fin-table-defile"><table className="table">
          <thead><tr><th>Date</th><th>Donateur</th><th>Enveloppe</th><th>Moyen</th><th style={{ textAlign: 'right' }}>Montant</th><th>Reçu</th></tr></thead>
          <tbody>{dons.map((d) => <tr key={d.numero_recu}><td>{dateFr(d.le)}</td><td>{d.donateur}</td><td>{nomEnveloppe(d.enveloppe)}</td><td>{MOYENS.find(([k]) => k === d.moyen)?.[1] ?? (d.moyen === 'helloasso' ? 'En ligne' : d.moyen)}</td><td style={{ textAlign: 'right' }}><b>{eur(d.montant)}</b></td><td>{d.numero_recu}</td></tr>)}</tbody>
        </table></div>
      )}

      {feuille === 'don' && <FeuilleDon cagnotte={e} fermer={() => setFeuille(null)} faire={faire} />}
      {feuille === 'sortie' && <FeuilleSortie cagnotte={e} fermer={() => setFeuille(null)} faire={faire} />}
      {feuille === 'cloture' && <FeuilleCloture cagnotte={e} solde={solde} enAttente={enAttente} fermer={() => setFeuille(null)} faire={faire} />}
    </section>
  );
}

type Faire = (p: PromiseLike<{ error: any; data?: any }>, ok: string) => Promise<boolean>;

// Clôture d'une cagnotte qui a encore de l'argent ou une sortie en attente : motif obligatoire (10 caractères au moins), écrit au journal.
function FeuilleCloture({ cagnotte, solde, enAttente, fermer, faire }: { cagnotte: R; solde: number; enAttente: number; fermer: () => void; faire: Faire }) {
  const sb = createClient();
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const ok = motif.trim().length >= 10;
  const valider = async () => {
    setEnvoi(true);
    const fait = await faire(sb.rpc('cloturer_cagnotte', { p_cagnotte: cagnotte.id, p_ouvrir: false, p_motif: motif.trim() }), 'Cagnotte close. Le motif est écrit au journal.');
    setEnvoi(false);
    if (fait) fermer();
  };
  return (
    <Feuille titre="Clore la cagnotte" ouverte fermer={fermer}
      pied={<button className="btn xl plein" disabled={!ok || envoi} onClick={valider}>{envoi ? 'Clôture…' : 'Clore la cagnotte'}</button>}>
      <div className="ad-pile">
        {solde !== 0 && <p style={{ margin: 0 }}>Il reste <b>{eur(solde)}</b> dans cette cagnotte.</p>}
        {enAttente > 0 && <p className="erreur" style={{ margin: 0 }}>{enAttente} sortie{enAttente > 1 ? 's' : ''} d’argent à valider ou à payer : traitez-la{enAttente > 1 ? 's' : ''} d’abord, la clôture sera refusée sinon.</p>}
        <label className="champ"><span>Que devient cet argent ? (motif obligatoire, 10 caractères au moins)</span>
          <textarea className="input" value={motif} onChange={(x) => setMotif(x.target.value)} maxLength={500} placeholder="Ex. : solde remis à la famille par virement le …" />
          <small>{motif.trim().length < 10 ? `${10 - motif.trim().length} caractère(s) de plus` : 'Le motif sera écrit au journal.'}</small></label>
      </div>
    </Feuille>
  );
}

function FeuilleDon({ cagnotte, fermer, faire }: { cagnotte: R; fermer: () => void; faire: Faire }) {
  const sb = createClient();
  const [v, setV] = useState({ enveloppe: 'courses', montant: '', moyen: 'especes', donateur: '' });
  const m = Number(v.montant.replace(',', '.'));
  const ok = m > 0 && v.donateur.trim().length >= 2;
  return (
    <Feuille titre="Don remis sur place" ouverte fermer={fermer}
      pied={<button className="btn xl plein" disabled={!ok} onClick={async () => { if (await faire(sb.rpc('encaisser_cagnotte', { p_cagnotte: cagnotte.id, p_enveloppe: v.enveloppe, p_montant: m, p_moyen: v.moyen, p_donateur: v.donateur.trim() }), 'Don enregistré, avec son reçu.')) fermer(); }}>Enregistrer le don</button>}>
      <div className="ad-pile">
        <fieldset className="ad-fs"><legend className="lab">Enveloppe</legend><div className="puces">{ENVELOPPES.map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={v.enveloppe === k} onClick={() => setV({ ...v, enveloppe: k })}>{t}</button>)}</div></fieldset>
        <label className="champ"><span>Montant (€)</span><input className="input" inputMode="decimal" value={v.montant} onChange={(e) => setV({ ...v, montant: e.target.value.replace(/[^\d,.]/g, '') })} /></label>
        <fieldset className="ad-fs"><legend className="lab">Moyen</legend><div className="puces">{MOYENS.map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={v.moyen === k} onClick={() => setV({ ...v, moyen: k })}>{t}</button>)}</div></fieldset>
        <label className="champ"><span>Nom du donateur (ou du village, de la famille)</span><input className="input" value={v.donateur} onChange={(e) => setV({ ...v, donateur: e.target.value })} /></label>
      </div>
    </Feuille>
  );
}

function FeuilleSortie({ cagnotte, fermer, faire }: { cagnotte: R; fermer: () => void; faire: Faire }) {
  const sb = createClient();
  const { moi } = useAdmin();
  const [v, setV] = useState({ enveloppe: 'obseques', montant: '', mode: 'facture', beneficiaire: '', motif: '' });
  const m = Number(v.montant.replace(',', '.'));
  const ok = m > 0 && (v.mode === 'virement_referent' || v.beneficiaire.trim().length >= 2);
  return (
    <Feuille titre="Demander une sortie d’argent" ouverte fermer={fermer}
      pied={<button className="btn xl plein" disabled={!ok} onClick={async () => { if (await faire(sb.rpc('demander_sortie_cagnotte', { p_cagnotte: cagnotte.id, p_enveloppe: v.enveloppe, p_montant: m, p_mode: v.mode, p_beneficiaire: v.beneficiaire.trim(), p_motif: v.motif.trim() }), placeArgent(moi?.fonction_bureau) ? 'Demande enregistrée : votre proposition vaut l’accord de votre rôle ; il manque l’autre accord.' : 'Demande enregistrée : elle attend l’accord de la présidence et de la trésorière.')) fermer(); }}>Envoyer pour validation</button>}>
      <div className="ad-pile">
        <fieldset className="ad-fs"><legend className="lab">Enveloppe</legend><div className="puces">{ENVELOPPES.map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={v.enveloppe === k} onClick={() => setV({ ...v, enveloppe: k })}>{t}</button>)}</div></fieldset>
        <label className="champ"><span>Montant (€)</span><input className="input" inputMode="decimal" value={v.montant} onChange={(e) => setV({ ...v, montant: e.target.value.replace(/[^\d,.]/g, '') })} /></label>
        <fieldset className="ad-fs"><legend className="lab">Comment</legend><div className="tuiles petites">
          <button type="button" className="tuile" aria-pressed={v.mode === 'facture'} onClick={() => setV({ ...v, mode: 'facture' })}><b>Payer une facture</b><span>Pompes funèbres, billets, transport : la maison paie directement.</span></button>
          <button type="button" className="tuile" aria-pressed={v.mode === 'virement_referent'} onClick={() => setV({ ...v, mode: 'virement_referent' })}><b>Virer au référent</b><span>Pour les courses et l’après. RIB transmis à la trésorerie.</span></button>
        </div></fieldset>
        {v.mode === 'facture' && <label className="champ"><span>À qui (entreprise ou personne)</span><input className="input" value={v.beneficiaire} onChange={(e) => setV({ ...v, beneficiaire: e.target.value })} /></label>}
        <label className="champ"><span>Motif (facultatif)</span><input className="input" value={v.motif} onChange={(e) => setV({ ...v, motif: e.target.value })} maxLength={500} placeholder="Facture n°…, billets du …" /></label>
        <p className="small muted" style={{ margin: 0 }}>La sortie ne peut pas dépasser ce qui reste dans l’enveloppe. Elle part seulement après la validation du président et du trésorier.</p>
      </div>
    </Feuille>
  );
}
