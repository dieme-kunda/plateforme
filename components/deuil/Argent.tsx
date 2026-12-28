'use client';
/**
 * Caisses du deuil, chacune avec son but, et listes par nom de famille. Tenues par la trésorerie (trésorier, adjoint,
 * présidence) : panier, enveloppes (par village ou nom de famille) et dons notés à la main avec un reçu de dépôt ;
 * remboursement ou soulagement de la famille sur décision (présidence + trésorerie). Aucun reçu fiscal ; pas de paiement
 * en ligne pour l'instant (HelloAsso en pause, branchement prévu par caisse).
 */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { copier, Feuille, Ico } from '@/components/admin/outils';
import { eurD, NATURES_ARGENT } from '@/lib/deuil';
import { msg, type R } from './commun';

export default function Argent({ dossier, recharger }: { dossier: R; recharger: () => void }) {
  const sb = createClient();
  const caisses = (dossier.caisses as R[]) ?? [];
  const treso = !!dossier.tresorerie;
  const [entree, setEntree] = useState<R | null>(null);
  const [sortie, setSortie] = useState<R | null>(null);
  const manquants = ['reception', 'rapatriement', 'voyage', 'quarante'].filter((b) => !caisses.some((c) => c.but === b));
  const ouvrir = async (b: string) => {
    const { error } = await sb.rpc('deuil_caisse_ouvrir', { p_dossier: dossier.id, p_but: b });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  // Disponible = ce que la maison a en main (l'argent remis directement à la famille n'est pas dans la caisse), moins les
  // sorties en attente de décision : exactement le « Il reste … » de deuil_noter_sortie (vérif. intégration V9 2)
  const dispo = (c: R) => Number(c.entrees) - Number(c.remis_famille ?? 0) - Number(c.sorties) - Number(c.en_attente ?? 0);
  const total = caisses.reduce((s, c) => s + dispo(c), 0);
  return (
    <div className="ad-pile">
      <section className="panneau ad-pile" aria-labelledby="dl-arg-t">
        <h2 id="dl-arg-t" className="ad-h2"><Ico n="caisse" /> Les caisses <span className="ad-compte">{eurD(total)} disponibles</span></h2>
        <p className="small">{treso ? 'Vous tenez les comptes : chaque entrée reçoit un reçu de dépôt. La famille voit les totaux ; elle voit d’où viennent les enveloppes, et le montant seulement si la personne l’accepte.' : 'Les comptes sont tenus par la trésorerie. Vous voyez les totaux, comme la famille.'} Aucun reçu fiscal n’est délivré. Paiement en ligne : pas encore (il sera branché plus tard).</p>
        <div className="dl-caisses">
          {caisses.map((c) => (
            <article key={c.id} className="dl-caisse">
              <h3>{c.libelle}</h3>
              <p className="dl-caisse-solde">{eurD(dispo(c))}</p>
              <p className="small">{eurD(c.entrees)} reçus{c.enveloppes ? ` (dont ${c.enveloppes} enveloppe${c.enveloppes > 1 ? 's' : ''})` : ''}{Number(c.remis_famille) ? `, dont ${eurD(c.remis_famille)} remis directement à la famille (pas dans la caisse)` : ''} · {eurD(c.sorties)} sortis{Number(c.en_attente) ? ` · ${eurD(c.en_attente)} en attente de décision (déjà retirés du disponible)` : ''}</p>
              {treso && <span className="dl-caisse-actions">
                <button type="button" className="btn sm" onClick={() => setEntree(c)}><Ico n="plus" taille={20} /> Noter une entrée</button>
                <button type="button" className="btn o sm" onClick={() => setSortie(c)}>Noter une sortie</button></span>}
              {treso && (c.mouvements as R[])?.length > 0 && <Mouvements c={c} fait={recharger} />}
            </article>
          ))}
        </div>
        {manquants.length > 0 && (
          <div className="ad-barre">{manquants.map((b) => <button key={b} type="button" className="btn o sm" onClick={() => ouvrir(b)}><Ico n="plus" taille={20} /> {{ reception: 'Caisse réception au foyer', rapatriement: 'Caisse rapatriement', voyage: 'Caisse voyage des accompagnants', quarante: 'Caisse des 40 jours' }[b]}</button>)}</div>
        )}
      </section>
      <Listes dossier={dossier} recharger={recharger} />
      <Feuille titre={entree ? `Noter une entrée : ${entree.libelle}` : ''} ouverte={!!entree} fermer={() => setEntree(null)}>
        {entree && <FormEntree caisse={entree} fait={() => { setEntree(null); recharger(); }} />}
      </Feuille>
      <Feuille titre={sortie ? `Noter une sortie : ${sortie.libelle}` : ''} ouverte={!!sortie} fermer={() => setSortie(null)}>
        {sortie && <FormSortie caisse={sortie} fait={() => { setSortie(null); recharger(); }} />}
      </Feuille>
    </div>
  );
}

// fin1 : règle unique du double accord. La base dit ce qu'on attend (attente) et si c'est à moi de décider
// (a_moi_de_decider) ; sur une base d'avant fin1, on retombe sur l'affichage « présidence oui / trésorerie … ».
// Vérif. fin1 : attente « une » = petite sortie sans famille, un accord d'une autre personne que celle qui l'a notée.
const QUI: Record<string, string> = { presidence: 'la présidence', tresorerie: 'la trésorière', presidence_tresorerie: 'la présidence et de la trésorière' };
function attenteDeuil(m: R): string {
  if (!m.attente) return `à décider (présidence ${m.accord_presidence ? 'oui' : '…'}, trésorerie ${m.accord_tresorerie ? 'oui' : '…'})`;
  if (m.attente === 'une') return m.propose_par_moi ? 'vous l’avez notée : en attente de l’accord d’une autre personne (trésorière ou présidence)'
    : 'en attente d’un accord (trésorière ou présidence)';
  const lui = `en attente de l’accord de ${QUI[m.attente] ?? 'l’autre partie'}`;
  if (m.propose_par_moi && m.attente !== 'presidence_tresorerie') return `votre proposition vaut l’accord de ${m.attente === 'presidence' ? 'la trésorerie' : 'la présidence'}, ${lui}`;
  return lui;
}

function Mouvements({ c, fait }: { c: R; fait: () => void }) {
  const sb = createClient();
  const decider = async (m: R, oui: boolean) => {
    let motif: string | null = null;
    if (!oui) { motif = window.prompt('Pourquoi refuser ?') ?? ''; if (!motif.trim()) return; }
    const { data, error } = await sb.rpc('deuil_decider', { p_mouvement: m.id, p_accord: oui, p_motif: motif });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast(data === 'decide' ? 'Décision prise : la sortie est accordée.' : data === 'refuse' ? 'Sortie refusée.' : (m.attente === 'presidence_tresorerie' ? 'Votre accord est noté ; il faut encore celui de l’autre partie (présidence ou trésorière).' : 'Votre accord est noté.')); fait();
  };
  const annuler = async (m: R) => {
    const motif = window.prompt('Pourquoi annuler cette ligne ? (le reçu reste dans le registre)') ?? '';
    if (!motif.trim()) return;
    const { error } = await sb.rpc('deuil_annuler_mouvement', { p_mouvement: m.id, p_motif: motif });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast('Ligne annulée.'); fait();
  };
  return (
    <details className="dl-plus">
      <summary>Le détail ({(c.mouvements as R[]).length})</summary>
      <ul className="dl-mvts">
        {(c.mouvements as R[]).map((m) => (
          <li key={m.id} className={`s-${m.statut}`}>
            <span><b>{m.sens === 'entree' ? '+' : '−'} {eurD(m.montant)}</b> {NATURES_ARGENT[m.nature] ?? m.nature}{m.nature === 'depense' && m.au_profit_famille ? ' au profit de la famille' : ''}{m.origine ? ` · ${m.origine}` : ''}</span>
            <small>{m.recu ? `${m.recu} · ` : ''}{new Date(m.le).toLocaleDateString('fr-FR')} · {m.saisi_par}{m.confie_a === 'famille' ? ' · remis à la famille' : ''}{m.accord_montrer ? ' · montant visible de la famille' : ''}
              {m.statut === 'a_decider' ? ` · ${attenteDeuil(m)}` : m.statut === 'annule' ? ` · annulé : ${m.motif_refus}` : m.statut === 'refuse' ? ` · refusé : ${m.motif_refus}` : m.statut === 'decide' ? ' · décidé' : ''}</small>
            <span className="dl-mvt-actions">
              {m.a_moi_de_decider && <><button type="button" className="btn sm" onClick={() => decider(m, true)}>Accorder</button><button type="button" className="btn o sm" onClick={() => decider(m, false)}>Refuser</button></>}
              {(m.statut === 'enregistre' || m.statut === 'a_decider') && <button type="button" className="lien" onClick={() => annuler(m)}>Annuler la ligne</button>}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function FormEntree({ caisse, fait }: { caisse: R; fait: () => void }) {
  const sb = createClient();
  const [f, setF] = useState<R>({ nature: 'enveloppe', origine: '', montant: '', moyen: 'especes', confie_a: 'maison', note: '', accord: false });
  const [recu, setRecu] = useState('');
  const [err, setErr] = useState('');
  const envoyer = async () => {
    setErr('');
    const { data, error } = await sb.rpc('deuil_noter_entree', { p_caisse: caisse.id, p_nature: f.nature, p_origine: f.origine, p_montant: Number(String(f.montant).replace(',', '.')),
      p_moyen: f.moyen, p_confie_a: f.confie_a, p_note: f.note, p_accord_montrer: f.accord });
    if (error) { setErr(msg(error)); return; }
    setRecu(String(data));
  };
  if (recu) return (
    <div className="ad-pile dl-recu" role="status">
      <p className="lab">Reçu de dépôt</p>
      <p className="dl-recu-num">{recu}</p>
      <p>{NATURES_ARGENT[f.nature]}{f.origine ? ` · ${f.origine}` : ''} : <b>{eurD(Number(String(f.montant).replace(',', '.')))}</b> ({caisse.libelle}).</p>
      <p className="small">Ce reçu atteste le dépôt pour la famille. Ce n’est pas un reçu fiscal.</p>
      <span className="ad-barre"><button type="button" className="btn o sm" onClick={async () => { if (await copier(`Diémé Kunda — reçu de dépôt ${recu}\n${NATURES_ARGENT[f.nature]}${f.origine ? ` · ${f.origine}` : ''} : ${f.montant} €\n${caisse.libelle}\nCe n’est pas un reçu fiscal.`)) toast('Reçu copié.'); }}><Ico n="copier" taille={20} /> Copier le reçu</button>
        <button type="button" className="btn sm" onClick={fait}>Terminé</button></span>
    </div>
  );
  return (
    <form className="ad-pile" onSubmit={(e) => { e.preventDefault(); envoyer(); }}>
      <div className="puces" role="group" aria-label="Nature de l’entrée">
        {(['enveloppe', 'panier', 'don'] as const).map((k) => <button key={k} type="button" className="puce-choix" aria-pressed={f.nature === k} onClick={() => setF({ ...f, nature: k })}>{NATURES_ARGENT[k]}</button>)}
      </div>
      <label className="champ"><span>{f.nature === 'enveloppe' ? 'Village ou nom de famille de l’enveloppe' : f.nature === 'panier' ? 'Repère (ex. panier du samedi soir)' : 'Donateur (facultatif)'}</span>
        <input className="input" value={f.origine} maxLength={160} required={f.nature === 'enveloppe'} onChange={(e) => setF({ ...f, origine: e.target.value })} /></label>
      <label className="champ"><span>Montant (€)</span><input className="input" inputMode="decimal" required value={f.montant} onChange={(e) => setF({ ...f, montant: e.target.value })} /></label>
      <label className="champ"><span>Moyen</span>
        <select className="input" value={f.moyen} onChange={(e) => setF({ ...f, moyen: e.target.value })}><option value="especes">Espèces</option><option value="cheque">Chèque</option><option value="virement">Virement</option><option value="autre">Autre</option></select></label>
      <div className="puces" role="group" aria-label="Où est l’argent ?">
        <button type="button" className="puce-choix" aria-pressed={f.confie_a === 'maison'} onClick={() => setF({ ...f, confie_a: 'maison' })}>Confié à la maison</button>
        <button type="button" className="puce-choix" aria-pressed={f.confie_a === 'famille'} onClick={() => setF({ ...f, confie_a: 'famille' })}>Remis à la famille</button>
      </div>
      {f.nature === 'enveloppe' && <label className="dl-bascule"><input type="checkbox" checked={f.accord} onChange={(e) => setF({ ...f, accord: e.target.checked })} /><span className="dl-bascule-txt"><span>La personne accepte que la famille voie le montant</span><small>Sinon, la famille voit seulement d’où vient l’enveloppe.</small></span></label>}
      <label className="champ"><span>Note (facultatif)</span><input className="input" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      {err && <p className="erreur" role="alert">{err}</p>}
      <button className="btn">Noter et faire le reçu</button>
    </form>
  );
}

function FormSortie({ caisse, fait }: { caisse: R; fait: () => void }) {
  const sb = createClient();
  const [f, setF] = useState<R>({ nature: 'depense', montant: '', beneficiaire: '', motif: '', famille: false });
  const [err, setErr] = useState('');
  // Intégration V9 (2), R1 : tout argent versé ou rendu à la famille demande deux accords (la base le reconnaît aussi d'après
  // le bénéficiaire). p_famille n'est envoyé que coché : une base d'avant v9_integ2_correctifs.sql ne le connaît pas.
  const famille = f.nature !== 'depense' || f.famille;
  const envoyer = async () => {
    setErr('');
    const args: R = { p_caisse: caisse.id, p_nature: f.nature, p_montant: Number(String(f.montant).replace(',', '.')), p_beneficiaire: f.beneficiaire, p_motif: f.motif };
    if (f.nature === 'depense' && f.famille) args.p_famille = true;
    const { error } = await sb.rpc('deuil_noter_sortie', args);
    if (error && args.p_famille && (error.code === 'PGRST202' || error.code === '42883')) { setErr('Pour une dépense au profit de la famille, choisissez « Remboursement à la famille » ou « Soulagement de la famille » : deux accords.'); return; }
    if (error) { setErr(msg(error)); return; }
    toast(famille ? 'Proposition notée : votre proposition vaut l’accord de votre rôle, il manque l’autre accord (présidence ou trésorière).' : 'Dépense notée : elle attend l’accord d’une autre personne (trésorière ou présidence) ; si elle va à la famille, ou à partir de 150 €, deux accords (voir le détail).'); fait();
  };
  return (
    <form className="ad-pile" onSubmit={(e) => { e.preventDefault(); envoyer(); }}>
      <div className="puces" role="group" aria-label="Nature de la sortie">
        {(['depense', 'remboursement', 'soulagement'] as const).map((k) => <button key={k} type="button" className="puce-choix" aria-pressed={f.nature === k} onClick={() => setF({ ...f, nature: k })}>{NATURES_ARGENT[k]}</button>)}
      </div>
      <p className="small">{!famille ? 'Une dépense payée à un tiers pour la caisse (courses, location…) : gardez le ticket. Elle est accordée par une autre personne que vous (trésorière ou présidence) ; à partir de 150 €, deux accords, la présidence et la trésorière.' : 'Argent versé ou rendu à la famille : sur décision, deux accords, la présidence et la trésorière. Votre proposition vaut l’accord de votre rôle ; personne ne donne les deux.'}</p>
      <label className="champ"><span>Montant (€)</span><input className="input" inputMode="decimal" required value={f.montant} onChange={(e) => setF({ ...f, montant: e.target.value })} /></label>
      <label className="champ"><span>À qui va l’argent</span><input className="input" required value={f.beneficiaire} maxLength={160} onChange={(e) => setF({ ...f, beneficiaire: e.target.value })} /></label>
      <label className="champ"><span>Pourquoi</span><input className="input" value={f.motif} maxLength={300} onChange={(e) => setF({ ...f, motif: e.target.value })} /></label>
      {f.nature === 'depense' && <label className="dl-bascule"><input type="checkbox" checked={f.famille} onChange={(e) => setF({ ...f, famille: e.target.checked })} /><span className="dl-bascule-txt"><span>Cet argent va à la famille</span><small>Une avance, un achat pour elle, de l’argent qu’on lui remet : il faut alors deux accords. Si le bénéficiaire écrit désigne la famille, la maison le demande aussi d’elle-même.</small></span></label>}
      {err && <p className="erreur" role="alert">{err}</p>}
      <button className="btn">{famille ? 'Proposer la décision' : 'Proposer la dépense'}</button>
    </form>
  );
}

/** Listes par nom de famille ou par village : pour remercier et citer dans les prières, jamais pour contrôler. */
export function Listes({ dossier, recharger, membre }: { dossier: R; recharger: () => void; membre?: boolean }) {
  const sb = createClient();
  const listes = (dossier.listes as R[]) ?? [];
  const [nom, setNom] = useState('');
  const [ajout, setAjout] = useState<Record<string, { nom: string; montant: string }>>({});
  const [remerciements, setRemerciements] = useState<R | null>(null);
  const creer = async () => {
    const { error } = await sb.rpc('deuil_liste_creer', { p_dossier: dossier.id, p_nom: nom });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    setNom(''); toast('Liste ouverte.'); recharger();
  };
  const inscrire = async (l: R) => {
    const a = ajout[l.id] ?? { nom: '', montant: '' };
    const { error } = await sb.rpc('deuil_liste_inscrire', { p_liste: l.id, p_nom: a.nom, p_montant: a.montant ? Number(a.montant.replace(',', '.')) : null });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    setAjout({ ...ajout, [l.id]: { nom: '', montant: '' } }); toast('Nom inscrit.'); recharger();
  };
  const retirer = async (n: R) => {
    if (!(await confirmer({ question: `Retirer « ${n.nom} » de la liste ?`, oui: 'Retirer' }))) return;
    const { error } = await sb.rpc('deuil_liste_retirer', { p_nom: n.id });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  const voirRemerciements = async () => {
    const { data, error } = await sb.rpc('deuil_remerciements', { p_dossier: dossier.id });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    setRemerciements(data as R);
  };
  const texteMerci = (r: R) => [`Liste de remerciements — ${r.defunt ?? ''}`, ...((r.listes as R[]) ?? []).map((l) => `\n${l.nom}\n${(l.noms as string[]).join('\n') || '(personne encore)'}`)].join('\n');
  return (
    <section className="panneau ad-pile" aria-labelledby="dl-listes-t">
      <h2 id="dl-listes-t" className="ad-h2"><Ico n="taches" /> Les listes par nom de famille</h2>
      <p className="small">Chaque village ou nom de famille a sa liste, par exemple la liste Diémé Kunda. On y inscrit son nom et, si on le veut, sa participation. Le but : que la famille puisse remercier chacun et citer les noms dans les prières. Aucun classement ; les montants ne sont vus que par la famille et la trésorerie.</p>
      {!listes.length && <p className="muted">Aucune liste ouverte pour le moment.</p>}
      {listes.map((l) => (
        <article key={l.id} className="dl-liste">
          <h3>{l.nom}</h3>
          {Array.isArray(l.noms) ? (
            l.noms.length ? <ul className="dl-liste-noms">{(l.noms as R[]).map((n) => <li key={n.id}><span>{n.nom}{n.montant != null ? <small> · {eurD(n.montant)}</small> : null}</span>{!membre && <button type="button" className="lien" onClick={() => retirer(n)} aria-label={`Retirer ${n.nom}`}>Retirer</button>}</li>)}</ul>
              : <p className="muted">Personne encore.</p>
          ) : l.moi ? <p className="dl-ok"><Ico n="ok" taille={20} /> Vous êtes inscrit{l.moi.montant != null ? ` (${eurD(l.moi.montant)}, vu seulement de la famille et de la trésorerie)` : ''}.</p> : null}
          {!membre && (
            <form className="dl-liste-ajout" onSubmit={(e) => { e.preventDefault(); inscrire(l); }}>
              <label className="champ"><span>Inscrire un nom à la main</span><input className="input" value={ajout[l.id]?.nom ?? ''} maxLength={120} onChange={(e) => setAjout({ ...ajout, [l.id]: { nom: e.target.value, montant: ajout[l.id]?.montant ?? '' } })} /></label>
              <label className="champ court"><span>Participation (facultatif)</span><input className="input" inputMode="decimal" value={ajout[l.id]?.montant ?? ''} onChange={(e) => setAjout({ ...ajout, [l.id]: { nom: ajout[l.id]?.nom ?? '', montant: e.target.value } })} /></label>
              <button className="btn o sm" disabled={(ajout[l.id]?.nom ?? '').trim().length < 2}>Inscrire</button>
            </form>
          )}
        </article>
      ))}
      {!membre && (
        <div className="ad-barre">
          <form className="dl-liste-ajout" onSubmit={(e) => { e.preventDefault(); creer(); }}>
            <label className="champ"><span>Nouvelle liste (nom de famille ou village)</span><input className="input" value={nom} maxLength={70} placeholder="Diémé Kunda" onChange={(e) => setNom(e.target.value)} /></label>
            <button className="btn o sm" disabled={nom.trim().length < 2}>Ouvrir la liste</button>
          </form>
          {listes.length > 0 && <button type="button" className="btn sm" onClick={voirRemerciements}><Ico n="imprimer" taille={20} /> Liste de remerciements</button>}
        </div>
      )}
      <Feuille titre="Liste de remerciements" ouverte={!!remerciements} fermer={() => setRemerciements(null)} large
        pied={remerciements && <span className="ad-barre"><button type="button" className="btn o" onClick={async () => { if (await copier(texteMerci(remerciements))) toast('Liste copiée.'); }}>Copier</button><button type="button" className="btn" onClick={() => window.print()}>Imprimer</button></span>}>
        {remerciements && (
          <div className="dl-merci">
            <p className="small">Pour la famille et pour les prières : les noms, sans aucun montant.</p>
            {((remerciements.listes as R[]) ?? []).map((l) => <section key={l.nom}><h4>{l.nom}</h4>{(l.noms as string[]).length ? <ul>{(l.noms as string[]).map((n, i) => <li key={i}>{n}</li>)}</ul> : <p className="muted">Personne encore.</p>}</section>)}
          </div>
        )}
      </Feuille>
    </section>
  );
}
