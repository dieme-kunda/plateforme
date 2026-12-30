'use client';
/* Fiches en double dans l'arbre.
   - DejaDansLArbre : « Est-ce bien vous ? » quand un proche a déjà ajouté le membre à la main.
   - PropositionsFusion : « Est-ce la même personne ? » quand quelqu'un a ajouté une fiche presque pareille à la vôtre.
   - AvisDoublon : prévient, au moment d'ajouter quelqu'un, qu'une fiche presque pareille existe déjà.
   RPC : fiches_qui_me_ressemblent, c_est_moi, pas_moi, mes_propositions_fusion, repondre_fusion, doublons_probables.
   famille_proches (28/12) : fiches_a_reclamer (les mêmes fiches, avec leur village, « même village » en premier) ;
   repli sur fiches_qui_me_ressemblent tant que la base n'a pas famille_proches.sql. */
import { useCallback, useEffect, useState } from 'react';
import { messageErreur, sbClient } from './commun';

/** Prénoms tapés en minuscules : « john DIEME » devient « John DIEME ». */
export const joli = (t?: string | null) => (t ?? '').replace(/(^|[\s'-])(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
/** « né » / « née » ; null = sexe inconnu → « né(e) ». */
const nee = (annee?: number | null, femme?: boolean | null) => (annee ? `, ${femme === null ? 'né(e)' : femme ? 'née' : 'né'} en ${annee}` : '');

/** Prévient l'arbre et la page famille qu'une fiche a été réunie. */
export const signalerChangementFamille = () => { try { window.dispatchEvent(new Event('dk-famille-change')); } catch { /* rien */ } };
export function useChangementFamille(f: () => void) {
  useEffect(() => { window.addEventListener('dk-famille-change', f); return () => window.removeEventListener('dk-famille-change', f); }, [f]);
}

type Ressemble = { id: string; nom: string | null; annee: number | null; ajoute_par: string | null; comme: string | null; village?: string | null; meme_village?: boolean; en_attente?: boolean; attend?: string | null; foyer?: string | null };

export function DejaDansLArbre({ onRelie }: { onRelie?: () => void }) {
  const sb = sbClient();
  const [liste, setListe] = useState<Ressemble[]>([]);
  const [occupe, setOccupe] = useState('');
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const charger = useCallback(async () => {
    let { data, error } = await sb.rpc('fiches_a_reclamer');
    if (error && /Could not find the function|PGRST202|42883/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) ({ data, error } = await sb.rpc('fiches_qui_me_ressemblent'));
    if (!error) setListe((data as Ressemble[]) ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useChangementFamille(charger);   // l'autre confirme : la ligne « en attente » disparaît d'elle-même (temps réel ou retour sur l'écran)
  // Filet si le temps réel est coupé (vérification du 28/12 : « Oui, c'est moi » attend toujours une confirmation)
  const attend = liste.some((r) => r.en_attente);
  useEffect(() => { if (!attend) return; const t = setInterval(charger, 30000); return () => clearInterval(t); }, [attend, charger]);

  const repondre = async (r: Ressemble, oui: boolean) => {
    setOccupe(r.id); setMsg(null);
    const { data, error } = oui ? await sb.rpc('c_est_moi', { p_fiche: r.id }) : await sb.rpc('pas_moi', { p_fiche: r.id });
    setOccupe('');
    if (error) return setMsg({ t: messageErreur(error), ok: false });
    // La carte disparaît tout de suite (retours du président, 3 h 54) : plus de « Oui, c'est moi » qui reste affiché
    setListe((l) => oui && data === 'proposee' ? l.map((x) => x.id === r.id ? { ...x, en_attente: true, attend: joli(r.ajoute_par) } : x) : l.filter((x) => x.id !== r.id));
    // L4 (usurpation) : une fiche tenue par un autre membre (foyer, suivi, besoin noté) n'est reliée qu'avec son accord
    const proposee = oui && data === 'proposee';
    setMsg({ t: proposee ? 'C’est noté. Vous pouvez continuer : la personne qui a ajouté cette fiche confirme, et votre fromager se met à jour tout seul.'
      : oui ? 'C’est fait : vous êtes relié au fromager de votre famille. Vos parents, vos frères et vos sœurs apparaissent dans votre fromager.' : 'C’est noté : nous ne vous la proposerons plus.', ok: true });
    await charger();
    if (oui && !proposee) { signalerChangementFamille(); onRelie?.(); }
  };

  const aRepondre = liste.filter((r) => !r.en_attente);
  const enAttente = liste.filter((r) => r.en_attente);
  if (!liste.length && !msg) return null;
  return (
    <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-deja">
      {aRepondre.length > 0 && <header><div><h2 id="fa-t-deja">Vous êtes peut-être déjà dans le fromager</h2>
        <p>Un proche vous a déjà ajouté à sa famille. Si c’est bien vous, la fiche devient la vôtre : vous seul la modifiez désormais, vos enfants déjà ajoutés restent rattachés, et ceux qui l’avaient remplie sont prévenus. Rien n’est relié sans votre « Oui », puis la confirmation de la personne qui tient la fiche : vous pouvez continuer pendant ce temps.</p></div></header>}
      {msg && <p className={msg.ok ? 'succes' : 'erreur'} role="status" aria-live="polite">{msg.t}</p>}
      {enAttente.map((r) => (
        <p className="pr-attente" key={r.id} role="status"><i aria-hidden="true" />« {r.nom} » : en attente de la confirmation de {joli(r.attend) || 'la personne qui l’a ajoutée'}. Vous pouvez continuer.</p>))}
      {aRepondre.map((r) => (
        <div className="fa-demande" key={r.id}>
          <p><b>{joli(r.ajoute_par) || 'Un membre'}</b> a ajouté {r.comme ? <>« <b>{r.nom}</b>{nee(r.annee)} » comme {r.comme}</> : <>« <b>{r.nom}</b>{nee(r.annee)} » à sa famille</>}{r.village ? <>, village de <b>{r.village}</b>{r.meme_village ? ' (le vôtre)' : ''}</> : null}.</p>
          <p className="small">Est-ce bien vous ? Une année de naissance un peu différente n’empêche pas : on se trompe souvent.</p>
          {r.foyer && <p className="small">Si c’est vous, vous rejoindrez le foyer de <b>{joli(r.foyer)}</b>.</p>}
          <div className="fa-boutons fa-actions">
            <button className="btn sm" disabled={!!occupe} onClick={() => repondre(r, true)}>{occupe === r.id ? 'Un instant…' : 'Oui, c’est moi'}</button>
            <button className="btn o sm" disabled={!!occupe} onClick={() => repondre(r, false)}>Non, ce n’est pas moi</button>
          </div>
        </div>))}
    </section>
  );
}

type Proposition = { id: string; sens: 'recue' | 'envoyee'; nouvelle: string | null; existante: string | null; annee_nouvelle: number | null; annee_existante: number | null; par: string | null; statut: string };

export function PropositionsFusion({ onChange }: { onChange?: () => void }) {
  const sb = sbClient();
  const [liste, setListe] = useState<Proposition[]>([]);
  const [occupe, setOccupe] = useState('');
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('mes_propositions_fusion');
    if (!error) setListe(((data as Proposition[]) ?? []).filter((p) => p.statut === 'en_attente'));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useChangementFamille(charger);

  const repondre = async (p: Proposition, oui: boolean) => {
    setOccupe(p.id); setMsg(null);
    const { error } = await sb.rpc('repondre_fusion', { p_id: p.id, p_accepte: oui });
    setOccupe('');
    if (error) return setMsg({ t: messageErreur(error), ok: false });
    setMsg({ t: oui ? 'Les deux fiches n’en font plus qu’une : les liens de chacun sont gardés.' : 'C’est noté : ce sont deux personnes différentes.', ok: true });
    await charger();
    if (oui) { signalerChangementFamille(); onChange?.(); }
  };

  const recues = liste.filter((p) => p.sens === 'recue');
  const envoyees = liste.filter((p) => p.sens === 'envoyee');
  if (!liste.length && !msg) return null;
  return (
    <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-fusion">
      <header><div><h2 id="fa-t-fusion">Une même personne, deux fiches{'\u00a0'}?</h2>
        <p>Quand deux proches ajoutent la même personne, on réunit les deux fiches pour que le fromager reste juste.</p></div></header>
      {msg && <p className={msg.ok ? 'succes' : 'erreur'} role="status" aria-live="polite">{msg.t}</p>}
      {recues.map((p) => (
        <div className="fa-demande" key={p.id}>
          <p><b>{joli(p.par) || 'Un membre'}</b> a ajouté « <b>{p.nouvelle}</b>{nee(p.annee_nouvelle)} ». Il pense que c’est la même personne que votre « <b>{p.existante}</b>{nee(p.annee_existante)} ».</p>
          <div className="fa-boutons fa-actions">
            <button className="btn sm" disabled={!!occupe} onClick={() => repondre(p, true)}>{occupe === p.id ? 'Un instant…' : 'Oui, c’est la même personne'}</button>
            <button className="btn o sm" disabled={!!occupe} onClick={() => repondre(p, false)}>Non, ce sont deux personnes</button>
          </div>
        </div>))}
      {envoyees.map((p) => (
        <p className="small" key={p.id} style={{ margin: 0 }}>
          En attente : {joli(p.par) || 'la personne qui l’a ajoutée'} doit confirmer que « {p.nouvelle} » est bien la même personne que sa fiche. Sans réponse sous 15 jours, le bureau tranchera.
        </p>))}
    </section>
  );
}

export type Doublon = { id: string; nom: string | null; annee: number | null; ajoute_par: string | null; comme: string | null; membre: boolean; a_moi: boolean };

/** Cherche les fiches presque pareilles avant d'en ajouter une. */
export async function chercherDoublons(prenom: string, nom: string, annee: number | null): Promise<Doublon[]> {
  if (!prenom.trim() || !nom.trim()) return [];
  const { data, error } = await sbClient().rpc('doublons_probables', { p_prenom: prenom, p_nom: nom, p_annee: annee });
  return error ? [] : ((data as Doublon[]) ?? []);
}

/** Avis affiché dans la fiche avant d'enregistrer. `choisir(id)` : même personne ; `choisir(null)` : quelqu'un d'autre. */
export function AvisDoublon({ doublons, choisir, occupe, sexe }: { doublons: Doublon[]; choisir: (id: string | null) => void; occupe?: boolean; sexe?: string | null }) {
  // Le sexe saisi dans la fiche en cours (c'est la même personne si on la choisit) : « née » pour une femme
  const femme = sexe === 'F' ? true : sexe === 'M' ? false : null;
  const e = femme ? 'e' : '';
  return (
    <div className="fa-demande fa-doublon" role="alertdialog" aria-labelledby="fa-doublon-t">
      <p id="fa-doublon-t"><b>Une fiche presque pareille existe déjà.</b></p>
      {doublons.map((d) => (
        <div key={d.id} style={{ display: 'grid', gap: 8 }}>
          <p>« <b>{d.nom}</b>{nee(d.annee, femme)} »{d.membre ? ', membre de la maison' : d.a_moi && !d.ajoute_par ? ', déjà dans votre famille' : d.ajoute_par ? `, ajouté${e}${d.comme ? ` comme ${d.comme}` : ''} par ${joli(d.ajoute_par)}` : ''}.</p>
          <button className="btn sm" style={{ justifySelf: 'start' }} disabled={occupe} onClick={() => choisir(d.id)}>
            {d.membre ? `C’est ce membre : ${femme === true ? 'elle' : femme === false ? 'il' : 'la personne'} confirmera depuis son espace` : 'C’est la même personne'}</button>
        </div>))}
      <p className="small">Une année un peu différente n’empêche pas : on se trompe souvent. {doublons.some((d) => !d.a_moi && !d.membre) ? 'Si c’est la même personne, celui qui l’a ajoutée confirmera depuis son espace.' : ''}</p>
      <button className="btn o sm" style={{ justifySelf: 'start' }} disabled={occupe} onClick={() => choisir(null)}>Non, c’est quelqu’un d’autre</button>
    </div>
  );
}
