'use client';
// Listes à enrichir : ce que les familles ont écrit hors des listes (langues, villages, bailleurs, métiers, écoles…)
// arrive ici. Le bureau corrige l'orthographe et valide, fusionne avec une valeur existante, ou écarte.
// Une valeur validée est proposée à tous immédiatement. Le texte écrit par la personne reste tel quel dans sa fiche.
// RPC (saisie_listes_v2.sql, bureau : gouvernement + secrétariat) : liste_langues, valider_langue, fusionner_langues,
// ecarter_langue, retablir_langue, liste_valeurs, traiter_valeur, listes_a_traiter. Les villages ont leur propre écran (Villages).
// V6-corrections : « Écarter » MASQUE (réversible, rien n'est retiré des fiches) ; une langue sensible (langue des
// signes…) n'est jamais comptée ni montrée aux autres : seule la personne la voit.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { fonctionAbsente, oublierLangues } from '@/components/saisie/Recherche';
import { Chargement, Feuille, Puces, Vide, correspond, messageErreur, type R } from './outils';

type Onglet = 'langues' | 'villages' | 'autres';
const LISTES: Record<string, string> = {
  bailleur: 'Bailleurs', structure: 'Entreprises et organismes', metier: 'Métiers', ecole: 'Écoles', formation: 'Études et filières', hopital: 'Hôpitaux',
  service_exterieur: 'Services extérieurs', lieu_activite: 'Lieux d’activité', fournisseur: 'Fournisseurs', autre: 'Autres',
};

export default function Listes() {
  const sb = createClient();
  const [onglet, setOnglet] = useState<Onglet>('langues');
  const [compte, setCompte] = useState<{ langues: number; villages: number; autres: number | null } | null>(null);
  const [absent, setAbsent] = useState(false);
  const chargerCompte = useCallback(async () => {
    const { data, error } = await sb.rpc('listes_a_traiter');
    if (error) { if (fonctionAbsente(error)) setAbsent(true); return; }
    setCompte((data as any) ?? null);
  }, [sb]);
  useEffect(() => { chargerCompte(); }, [chargerCompte]);

  if (absent) return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Réglages</p><h1>Listes à enrichir</h1></div></header>
      <Vide titre="Cet écran attend la mise à jour de la base." texte="Les listes qui apprennent (langues, bailleurs, métiers…) arrivent avec la migration saisie_listes_v2.sql. Les villages se valident déjà dans l’écran Villages." />
      <a className="btn o" href="#villages">Ouvrir les villages</a>
    </div>
  );
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Réglages</p><h1>Listes à enrichir</h1></div></header>
      <p className="muted">Ce que les familles ont écrit hors des listes. Corrigez l’orthographe et validez, fusionnez avec une valeur qui existe déjà, ou écartez. Une valeur validée est proposée à tous tout de suite ; le texte de la personne ne change pas dans sa fiche.</p>
      {/* communication (30/12) : le pôle Culture trie les langues et les villages ; les autres listes restent au bureau (autres = null) */}
      <Puces label="Liste" valeur={onglet} changer={setOnglet}
        options={([['langues', 'Langues', compte?.langues], ['villages', 'Villages', compte?.villages], ['autres', 'Bailleurs, métiers, écoles…', compte?.autres ?? undefined]] as [Onglet, string, number?][])
          .filter(([k]) => k !== 'autres' || !(compte && compte.autres === null))} />
      {onglet === 'langues' && <Langues apres={chargerCompte} />}
      {onglet === 'villages' && (
        <div className="panneau ad-pile">
          <p style={{ margin: 0 }}>{compte?.villages ? `${compte.villages} village${compte.villages > 1 ? 's' : ''} à valider.` : 'Aucun village en attente.'} Les villages se vérifient dans leur écran : orthographe, commune, pays et région, fusion des doublons (les familles suivent).</p>
          <a className="btn" style={{ justifySelf: 'start' }} href="#villages">Ouvrir les villages</a>
        </div>)}
      {onglet === 'autres' && compte?.autres !== null && <Valeurs apres={chargerCompte} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Langues */
function Langues({ apres }: { apres: () => void }) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [voir, setVoir] = useState<'att' | 'toutes'>('att');
  const [action, setAction] = useState<{ t: 'valider' | 'fusionner' | 'ecarter'; x: R } | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('liste_langues');
    if (error) { setErr(messageErreur(error)); setL([]); } else { setErr(''); setL((data as R[]) ?? []); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const fini = (m: string) => { setMsg(m); setAction(null); oublierLangues(); charger(); apres(); };
  const meres = useMemo(() => (l ?? []).filter((x) => x.valide && !x.parent && x.code !== 'autre'), [l]);
  const nom = (c?: string | null) => (l ?? []).find((x) => x.code === c)?.libelle ?? c ?? '';
  const att = (l ?? []).filter((x) => !x.valide && !x.ecartee).length;
  const vus = (l ?? []).filter((x) => (voir === 'toutes' || (!x.valide && !x.ecartee)) && correspond(q, x.libelle, x.code, ...(x.alias ?? [])));
  const retablir = async (x: R) => {
    const { error } = await sb.rpc('retablir_langue', { p_code: x.code });
    if (error) setErr(messageErreur(error)); else fini(`« ${x.libelle} » est rétablie : elle redevient une proposition à vérifier.`);
  };
  return (
    <section className="ad-pile" aria-label="Langues">
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      <div className="sa-ligne">
        <Puces label="Afficher" valeur={voir} changer={setVoir} options={[['att', 'À vérifier', att], ['toutes', 'Toutes', l?.length]]} />
        <input className="input" type="search" style={{ maxWidth: 320 }} placeholder="Chercher une langue…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher une langue" />
      </div>
      {!l ? <Chargement /> : !vus.length ? <Vide titre={voir === 'att' ? 'Aucune langue à vérifier.' : 'Aucune langue ici.'} /> : (
        <ul className="ad-liste">
          {vus.map((x) => (
            <li key={x.code} className="ad-item ad-annonce">
              <div className="ad-item-txt">
                <b>{x.libelle}</b>
                <span className="ad-lm-tags">
                  <em className={x.valide ? 'ok' : 'att'}>{x.valide ? 'Validée' : x.ecartee ? 'Écartée (masquée)' : 'À vérifier'}</em>
                  {x.sensible ? <em>Confidentielle : vue de la personne seule</em> : <em>{x.membres ?? 0} membre{(x.membres ?? 0) > 1 ? 's' : ''}</em>}
                  {!x.valide && <em>proposée {x.nb ?? 1} fois</em>}
                  {x.parent && <em>forme du {nom(x.parent)}</em>}
                </span>
                {x.alias?.length > 0 && <span>Aussi écrit : {x.alias.join(', ')}</span>}
                {!x.valide && <span>{x.cree_le ? `Le ${fmtDate(x.cree_le, { dateStyle: 'medium' })}` : ''}{x.propose_par_nom ? ` · par ${x.propose_par_nom}` : ''}</span>}
              </div>
              {x.code !== 'autre' && (
                <div className="ad-item-actions">
                  <button className={`btn sm${x.valide ? ' o' : ''}`} onClick={() => setAction({ t: 'valider', x })}>{x.valide ? 'Corriger' : 'Valider'}</button>
                  <button className="btn o sm" onClick={() => setAction({ t: 'fusionner', x })}>Fusionner avec…</button>
                  {!x.valide && (x.ecartee
                    ? <button className="btn o sm" onClick={() => retablir(x)}>Rétablir</button>
                    : <button className="btn o sm" onClick={() => setAction({ t: 'ecarter', x })}>Écarter</button>)}
                </div>)}
            </li>))}
        </ul>)}
      {action?.t === 'valider' && <FeuilleValiderLangue x={action.x} meres={meres} fermer={() => setAction(null)} fini={fini} />}
      {action?.t === 'fusionner' && (
        <FeuilleFusionner titre={`Fusionner « ${action.x.libelle} »`} x={action.x} cle="code" libelle="libelle"
          autres={(l ?? []).filter((y) => y.code !== action.x.code && y.code !== 'autre')} fermer={() => setAction(null)}
          explication={(g) => `« ${action.x.libelle} » disparaît : ses ${action.x.membres ?? 0} membre(s) passent à « ${g.libelle} », et l’écriture reste connue comme alias.`}
          go={async (g) => { const { error } = await sb.rpc('fusionner_langues', { p_garder: g.code, p_retirer: action.x.code }); if (error) throw error; fini(`« ${action.x.libelle} » a rejoint « ${g.libelle} ».`); }} />)}
      {action?.t === 'ecarter' && (
        <FeuilleEcarter titre={`Écarter « ${action.x.libelle} »`} fermer={() => setAction(null)}
          texte={`Ce n’est pas une langue (ou c’est une erreur) : elle n’est plus proposée et personne d’autre ne la voit. Rien n’est retiré des fiches : ${action.x.sensible ? 'les personnes' : `les ${action.x.membres ?? 0} personne(s)`} qui l’avaient cochée la gardent chez elles et sont prévenues. Vous pourrez la rétablir.`}
          go={async () => { const { error } = await sb.rpc('ecarter_langue', { p_code: action.x.code }); if (error) throw error; fini(`« ${action.x.libelle} » est écartée.`); }} />)}
    </section>
  );
}

function FeuilleValiderLangue({ x, meres, fermer, fini }: { x: R; meres: R[]; fermer: () => void; fini: (m: string) => void }) {
  const sb = createClient();
  const [libelle, setLibelle] = useState<string>(x.libelle ?? '');
  const [parent, setParent] = useState<string>(x.parent ?? '');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('valider_langue', { p_code: x.code, p_libelle: libelle.trim() !== x.libelle ? libelle.trim() : null, p_parent: parent });
    setEnvoi(false);
    if (error) setErr(messageErreur(error)); else fini(`« ${libelle.trim()} » est validée : elle est proposée à tous.`);
  };
  return (
    <Feuille titre={x.valide ? 'Corriger la langue' : 'Valider la langue'} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi || libelle.trim().length < 2} onClick={go}>{envoi ? 'Enregistrement…' : 'Valider cette langue'}</button></>}>
      <div className="ad-pile">
        <label className="champ"><span>Nom de la langue</span><input className="input" value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={60} />
          <small>Si vous corrigez l’orthographe (« lingalla » → « Lingala »), l’ancienne écriture reste connue pour la recherche.</small></label>
        <label className="champ"><span>C’est une forme de… (facultatif)</span>
          <select className="input" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">Aucune : c’est une langue à part</option>
            {meres.filter((m) => m.code !== x.code).map((m) => <option key={m.code} value={m.code}>{m.libelle}</option>)}
          </select>
          <small>Par exemple un parler joola (fogny, kasa…) : « Joola ». Le répertoire « parle joola » le comptera.</small></label>
      </div>
    </Feuille>
  );
}

/* ---------------------------------------------------------------- Bailleurs, métiers, écoles… (ref_valeurs) */
function Valeurs({ apres }: { apres: () => void }) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [liste, setListe] = useState<string>('toutes');
  const [voir, setVoir] = useState<'att' | 'toutes'>('att');
  const [q, setQ] = useState('');
  const [action, setAction] = useState<{ t: 'valider' | 'fusionner' | 'ecarter'; x: R } | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('liste_valeurs', { p_liste: null });
    if (error) { setErr(messageErreur(error)); setL([]); } else { setErr(''); setL((data as R[]) ?? []); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const fini = (m: string) => { setMsg(m); setAction(null); charger(); apres(); };
  const presentes = [...new Set((l ?? []).map((x) => x.liste as string))];
  const vus = (l ?? []).filter((x) => (liste === 'toutes' || x.liste === liste) && (voir === 'toutes' || (!x.valide && !x.ecartee)) && correspond(q, x.libelle, x.detail, ...(x.alias ?? [])));
  const traiter = async (id: number, a: string, extra: R = {}) => { const { error } = await sb.rpc('traiter_valeur', { p_id: id, p_action: a, ...extra }); if (error) throw error; };
  return (
    <section className="ad-pile" aria-label="Autres listes">
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      <Puces label="Liste" valeur={liste} changer={setListe} options={[['toutes', 'Toutes', (l ?? []).filter((x) => !x.valide && !x.ecartee).length],
        ...presentes.map((k) => [k, LISTES[k] ?? k, (l ?? []).filter((x) => x.liste === k && !x.valide && !x.ecartee).length] as [string, string, number])]} />
      <div className="sa-ligne">
        <Puces label="Afficher" valeur={voir} changer={setVoir} options={[['att', 'À vérifier'], ['toutes', 'Toutes']]} />
        <input className="input" type="search" style={{ maxWidth: 320 }} placeholder="Chercher…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher dans les listes" />
      </div>
      {!l ? <Chargement /> : !vus.length ? <Vide titre={voir === 'att' ? 'Rien à vérifier ici.' : 'Aucune valeur ici.'} /> : (
        <ul className="ad-liste">
          {vus.map((x) => (
            <li key={x.id} className="ad-item ad-annonce">
              <div className="ad-item-txt">
                <b>{x.libelle}{x.detail ? <span className="muted"> · {x.detail}</span> : null}</b>
                <span className="ad-lm-tags">
                  <em className={x.valide ? 'ok' : 'att'}>{x.valide ? 'Validée' : x.ecartee ? 'Écartée (masquée)' : 'À vérifier'}</em>
                  <em>{LISTES[x.liste] ?? x.liste}</em>
                  <em>écrite {x.nb ?? 1} fois</em>
                </span>
                {x.alias?.length > 0 && <span>Aussi écrit : {x.alias.join(', ')}</span>}
                {!x.valide && <span>{x.cree_le ? `Le ${fmtDate(x.cree_le, { dateStyle: 'medium' })}` : ''}{x.propose_par_nom ? ` · par ${x.propose_par_nom}` : ''}</span>}
              </div>
              <div className="ad-item-actions">
                <button className={`btn sm${x.valide ? ' o' : ''}`} onClick={() => setAction({ t: 'valider', x })}>{x.valide ? 'Corriger' : 'Valider'}</button>
                <button className="btn o sm" onClick={() => setAction({ t: 'fusionner', x })}>Fusionner avec…</button>
                {!x.valide && (x.ecartee
                  ? <button className="btn o sm" onClick={async () => { try { await traiter(x.id, 'retablir'); fini(`« ${x.libelle} » est rétablie.`); } catch (e) { setErr(messageErreur(e)); } }}>Rétablir</button>
                  : <button className="btn o sm" onClick={() => setAction({ t: 'ecarter', x })}>Écarter</button>)}
              </div>
            </li>))}
        </ul>)}
      {action?.t === 'valider' && (
        <FeuilleTexte titre={action.x.valide ? 'Corriger' : 'Valider'} valeur={action.x.libelle} label="Orthographe à garder" fermer={() => setAction(null)}
          aide="L’écriture d’origine reste connue pour la recherche."
          go={async (t) => { await traiter(action.x.id, 'valider', { p_libelle: t !== action.x.libelle ? t : null }); fini(`« ${t} » est validée : proposée à tous.`); }} />)}
      {action?.t === 'fusionner' && (
        <FeuilleFusionner titre={`Fusionner « ${action.x.libelle} »`} x={action.x} cle="id" libelle="libelle"
          autres={(l ?? []).filter((y) => y.id !== action.x.id && y.liste === action.x.liste)} fermer={() => setAction(null)}
          explication={(g) => `« ${action.x.libelle} » disparaît de la liste et devient une autre écriture de « ${g.libelle} ».`}
          go={async (g) => { await traiter(action.x.id, 'fusionner', { p_garder: g.id }); fini(`« ${action.x.libelle} » a rejoint « ${g.libelle} ».`); }} />)}
      {action?.t === 'ecarter' && (
        <FeuilleEcarter titre={`Écarter « ${action.x.libelle} »`} fermer={() => setAction(null)}
          texte="La valeur n’est plus proposée (elle est masquée, pas supprimée : vous pourrez la rétablir). Le texte reste tel quel dans la fiche ou la demande de la personne."
          go={async () => { await traiter(action.x.id, 'ecarter'); fini(`« ${action.x.libelle} » est écartée.`); }} />)}
    </section>
  );
}

/* ---------------------------------------------------------------- Feuilles communes */
function FeuilleTexte({ titre, valeur, label, aide, fermer, go }: { titre: string; valeur: string; label: string; aide?: string; fermer: () => void; go: (t: string) => Promise<void> }) {
  const [t, setT] = useState(valeur);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  return (
    <Feuille titre={titre} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi || t.trim().length < 2}
        onClick={async () => { setEnvoi(true); setErr(''); try { await go(t.trim()); } catch (e) { setErr(messageErreur(e)); } setEnvoi(false); }}>{envoi ? 'Enregistrement…' : 'Valider'}</button></>}>
      <label className="champ"><span>{label}</span><input className="input" value={t} onChange={(e) => setT(e.target.value)} maxLength={160} />{aide && <small>{aide}</small>}</label>
    </Feuille>
  );
}

function FeuilleFusionner({ titre, x, autres, cle, libelle, explication, fermer, go }: {
  titre: string; x: R; autres: R[]; cle: string; libelle: string; explication: (g: R) => string; fermer: () => void; go: (g: R) => Promise<void>;
}) {
  const tri = [...autres].sort((a, b) => Number(b.valide) - Number(a.valide) || String(a[libelle]).localeCompare(String(b[libelle]), 'fr'));
  const [q, setQ] = useState('');
  const [garder, setGarder] = useState<string>('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const vus = tri.filter((y) => correspond(q, y[libelle], ...(y.alias ?? []))).slice(0, 40);
  const cible = tri.find((y) => String(y[cle]) === garder);
  return (
    <Feuille titre={titre} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={!cible || envoi}
        onClick={async () => { if (!cible) return; setEnvoi(true); setErr(''); try { await go(cible); } catch (e) { setErr(messageErreur(e)); } setEnvoi(false); }}>{envoi ? 'Fusion…' : 'Fusionner'}</button></>}>
      <div className="ad-pile">
        <label className="champ"><span>Garder… (tapez pour chercher)</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Par exemple : ${tri[0]?.[libelle] ?? ''}`} /></label>
        <div className="puces" role="radiogroup" aria-label="Valeur à garder">
          {vus.map((y) => <button key={y[cle]} type="button" role="radio" aria-checked={String(y[cle]) === garder} className="puce-choix" aria-pressed={String(y[cle]) === garder}
            onClick={() => setGarder(String(y[cle]))}>{y[libelle]}{y.valide ? '' : ' (à vérifier)'}</button>)}
        </div>
        {cible && <div className="panneau"><p style={{ margin: 0 }}>{explication(cible)} Ce geste ne se défait pas.</p></div>}
        <p className="small" style={{ margin: 0 }}>« {x[libelle]} » sera fusionnée.</p>
      </div>
    </Feuille>
  );
}

function FeuilleEcarter({ titre, texte, fermer, go }: { titre: string; texte: string; fermer: () => void; go: () => Promise<void> }) {
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  return (
    <Feuille titre={titre} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein danger" disabled={envoi}
        onClick={async () => { setEnvoi(true); setErr(''); try { await go(); } catch (e) { setErr(messageErreur(e)); } setEnvoi(false); }}>{envoi ? 'Un instant…' : 'Écarter'}</button></>}>
      <p style={{ margin: 0 }}>{texte}</p>
    </Feuille>
  );
}
