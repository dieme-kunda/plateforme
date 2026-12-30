'use client';
// Mots en joola : le pôle Culture & Patrimoine écrit les mots, leur sens et leur usage, puis les publie.
// Seuls les mots publiés apparaissent sur le site et dans l'espace des membres.
// Communication et Culture (30/12, constats P31) : « Valider et publier » à côté de « Ne pas retenir » ; la modification passe par
// modifier_mot_joola (seuls les champs touchés sont écrits, un champ changé entre-temps par un autre est refusé) ; le texte
// d'origine du membre reste visible (« Reprendre son texte », lu dans l'historique) ; l'historique (qui, quand, avant / après) ; « Mot pour la personne »
// seulement si un membre a proposé le mot ; supprimer, et publier / retirer / supprimer plusieurs mots, réservés à la direction
// du pôle, avec confirmation. Base sans communication.sql : l'ancien enregistrement direct.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Chargement, Feuille, Ico, RIEN_ENREGISTRE, Vide, messageErreur, type R } from './outils';
import { confirmer } from '@/components/Confirmer';
import './motsJoola.css';

export const CATEGORIES_MOTS: [string, string][] = [
  ['salutations', 'Salutations'], ['politesse', 'Politesse'], ['famille', 'Famille'],
  ['fetes', 'Fêtes et cérémonies'], ['vie_quotidienne', 'Vie quotidienne'], ['phrases', 'Phrases utiles'], ['proverbes', 'Proverbes'],
];
const VIDE: R = { mot: '', sens: '', usage: '', reponse: '', categorie: 'salutations', publie: false, ordre: 100, variante: '', source: '', statut: 'valide' };
const STATUTS: Record<string, [string, string]> = {
  propose: ['Proposé par un membre', 'att'], a_verifier: ['À vérifier', 'att'], refuse: ['Refusé', 'err'], valide: ['Brouillon', 'att'],
};
const CHAMPS = ['mot', 'sens', 'usage', 'reponse', 'categorie', 'publie', 'ordre', 'variante', 'source', 'note_culture', 'statut'] as const;
const LIB_CHAMP: Record<string, string> = { mot: 'Mot', sens: 'Sens', usage: 'Quand le dire', reponse: 'Réponse', categorie: 'Catégorie', publie: 'Publication',
  ordre: 'Ordre', variante: 'Variante', source: 'Source', note_culture: 'Mot pour la personne', statut: 'État' };
const absente = (e: { code?: string } | null) => !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01');
/** Les valeurs comparables d'un mot (texte vide = null), pour p_avant / p_apres. */
const valeurs = (m: R) => Object.fromEntries(CHAMPS.map((k) => {
  const v = m[k];
  if (k === 'publie') return [k, !!v];
  if (k === 'ordre') return [k, Number(v) || 100];
  return [k, typeof v === 'string' ? (v.trim() || null) : v ?? null];
}));
const montrerValeur = (k: string, v: unknown) => v === null || v === undefined || v === '' ? '(vide)' : k === 'publie' ? (v ? 'publié' : 'brouillon')
  : k === 'categorie' ? (CATEGORIES_MOTS.find(([c]) => c === v)?.[1] ?? String(v)) : k === 'statut' ? (STATUTS[String(v)]?.[0] ?? String(v)) : `« ${String(v)} »`;

export default function MotsJoola({ param }: { param?: string }) {
  const sb = createClient();
  const [mots, setMots] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [f, setF] = useState<R | null>(null);
  const [avant, setAvant] = useState<R | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [errF, setErrF] = useState('');
  const [msg, setMsg] = useState('');
  const [vue, setVue] = useState<'tous' | 'attente'>(param === 'attente' ? 'attente' : 'tous');
  const [direction, setDirection] = useState(false);
  const [choix, setChoix] = useState<Set<string> | null>(null);   // mode « plusieurs mots » (direction du pôle)
  const [histo, setHisto] = useState<R[] | null>(null);
  const [voirHisto, setVoirHisto] = useState(false);

  const charger = useCallback(async () => {
    const { data, error } = await sb.from('mots_joola').select('*').order('categorie').order('ordre').order('mot');
    if (error) setErr(messageErreur(error)); else { setMots(data ?? []); setErr(''); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { if (param === 'attente') setVue('attente'); }, [param]);
  // Direction du pôle (responsable, adjoint, présidence) ; base sans le lot : l'ancien droit (tout le pôle)
  useEffect(() => { sb.rpc('_culture_direction').then(({ data, error }) => setDirection(error ? absente(error) : !!data)); }, [sb]);

  const ouvrir = (m: R) => {
    setErrF(''); setMsg(''); setF({ ...m }); setAvant({ ...m }); setHisto(null); setVoirHisto(false);
    if (m.id) sb.from('mots_joola_historique').select('action,champs,par_nom,le').eq('mot_id', m.id).order('le', { ascending: false }).limit(30)
      .then(({ data, error }) => setHisto(error ? [] : ((data as R[]) ?? [])));
  };

  const enregistrer = async (publier?: boolean) => {
    if (!f) return;
    const g = publier === undefined ? f : { ...f, publie: publier };
    if (!g.mot?.trim()) return setErrF('Écrivez le mot en joola.');
    if (g.publie && !g.sens?.trim()) return setErrF('Pour publier, écrivez aussi le sens en français.');
    setEnvoi(true); setErrF('');
    const statut = g.publie ? 'valide' : g.statut === 'refuse' ? 'refuse' : g.statut || 'valide';
    if (g.id && avant) {
      const { data, error } = await sb.rpc('modifier_mot_joola', { p_id: g.id, p_avant: valeurs(avant), p_apres: valeurs({ ...g, statut }) });
      if (!absente(error)) {
        setEnvoi(false);
        if (error) return setErrF(messageErreur(error));
        const pub = !!(data as R)?.publie;
        setMsg(`« ${g.mot.trim()} » est enregistré${pub ? ' et publié : il apparaît sur le site et dans l’espace des membres.' : ' en brouillon.'}${g.publie && g.propose_par ? ' La personne qui l’a proposé est prévenue.' : ''}`);
        setF(null); charger(); return;
      }
    }
    const ligne = { mot: g.mot.trim(), sens: g.sens?.trim() || null, usage: g.usage?.trim() || null, reponse: g.reponse?.trim() || null,
      categorie: g.categorie, publie: !!g.publie, ordre: Number(g.ordre) || 100, updated_at: new Date().toISOString(),
      variante: g.variante?.trim() || null, source: g.source?.trim() || null, note_culture: g.note_culture?.trim() || null, statut };
    // .select('id') : une modification refusée par la base (aucune ligne touchée) n'est pas prise pour un succès
    const { data, error } = g.id ? await sb.from('mots_joola').update(ligne).eq('id', g.id).select('id') : await sb.from('mots_joola').insert(ligne).select('id');
    setEnvoi(false);
    if (error) return setErrF(messageErreur(error));
    if (!data?.length) return setErrF(RIEN_ENREGISTRE);
    setMsg(`« ${ligne.mot} » est enregistré${ligne.publie ? ' et publié : il apparaît sur le site et dans l’espace des membres.' : ' en brouillon.'}`);
    setF(null); charger();
  };
  const supprimer = async () => {
    if (!f?.id) return;
    if (!(await confirmer({ question: `Supprimer définitivement « ${f.mot} » ?`, detail: 'Le mot disparaît du lexique ; l’historique garde sa trace.', oui: 'Supprimer', danger: true }))) return;
    setEnvoi(true);
    const { data, error } = await sb.from('mots_joola').delete().eq('id', f.id).select('id');
    setEnvoi(false);
    if (error) return setErrF(messageErreur(error));
    if (!data?.length) return setErrF('Seule la direction du pôle Culture supprime un mot. Retirez-le plutôt : il repasse en brouillon.');
    setMsg(`« ${f.mot} » est supprimé.`);
    setF(null); charger();
  };

  const publies = (mots ?? []).filter((m) => m.publie).length;
  const enAttente = (mots ?? []).filter((m) => !m.publie && (m.statut === 'propose' || m.statut === 'a_verifier'));
  const visibles = vue === 'attente' ? enAttente : (mots ?? []);
  const refuser = async () => {
    if (!f?.id) return;
    setEnvoi(true);
    const { data, error } = await sb.from('mots_joola').update({ statut: 'refuse', publie: false, note_culture: f.note_culture?.trim() || null }).eq('id', f.id).select('id');
    setEnvoi(false);
    if (error) return setErrF(messageErreur(error));
    if (!data?.length) return setErrF(RIEN_ENREGISTRE);
    setMsg(f.propose_par ? `« ${f.mot} » n’est pas retenu. La personne qui l’a proposé le voit dans son espace, avec votre mot.` : `« ${f.mot} » n’est pas retenu : il ne sera pas publié.`);
    setF(null); charger();
  };

  // Plusieurs mots à la fois : direction du pôle, avec confirmation
  const choisis = useMemo(() => (mots ?? []).filter((m) => choix?.has(m.id)), [mots, choix]);
  const enMasse = async (action: 'publier' | 'retirer' | 'supprimer') => {
    if (!choisis.length) return;
    const n = choisis.length; const noms = choisis.slice(0, 8).map((m) => m.mot).join(', ') + (n > 8 ? '…' : '');
    const q = action === 'publier' ? `Publier ${n} mot${n > 1 ? 's' : ''} ?` : action === 'retirer' ? `Retirer ${n} mot${n > 1 ? 's' : ''} du lexique publié ?` : `Supprimer définitivement ${n} mot${n > 1 ? 's' : ''} ?`;
    const d = action === 'publier' ? `${noms}. Ils apparaissent sur le site et dans l’espace des membres. Un mot sans sens n’est pas publié.`
      : action === 'retirer' ? `${noms}. Ils repassent en brouillon : personne ne les voit plus, rien n’est perdu.` : `${noms}. Sans retour ; l’historique garde leur trace.`;
    if (!(await confirmer({ question: q, detail: d, oui: action === 'publier' ? 'Publier' : action === 'retirer' ? 'Retirer' : 'Supprimer', danger: action === 'supprimer' }))) return;
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('mots_joola_en_masse', { p_ids: choisis.map((m) => m.id), p_action: action });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    const r = (data ?? {}) as R;
    setMsg(`${r.n ?? 0} mot${(r.n ?? 0) > 1 ? 's' : ''} ${action === 'publier' ? 'publié' : action === 'retirer' ? 'retiré' : 'supprimé'}${(r.n ?? 0) > 1 ? 's' : ''}.${r.sans_sens ? ` ${r.sans_sens} sans sens en français : pas publié${r.sans_sens > 1 ? 's' : ''}.` : ''}`);
    setChoix(null); charger();
  };
  const basculer = (id: string) => setChoix((c) => { const n = new Set(c ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // Le texte d'origine du membre : l'entrée « création » de l'historique (lisible du pôle Culture seulement)
  const creation = histo?.find((h) => h.action === 'creation' && h.champs?.proposition);
  const prop = (creation ? { ...creation.champs, le: creation.le } : null) as R | null;
  const attente = !!f?.id && !f.publie && f.statut !== 'refuse' && (f.statut === 'propose' || f.statut === 'a_verifier');
  const Origine = ({ k }: { k: string }) => prop && prop[k] && String(prop[k]).trim() !== String(f?.[k] ?? '').trim() ? (
    <p className="mj-origine"><span>Texte proposé par le membre : « {String(prop[k])} »</span>
      <button type="button" className="lien" onClick={() => setF({ ...f!, [k]: prop[k] })}>Reprendre son texte</button></p>) : null;

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div>
          <p className="lab">Pôle Culture & Patrimoine</p>
          <h1>Mots en joola</h1>
          <p className="ad-sous">Les mots, salutations et proverbes que la maison partage. Écrivez le mot, son sens et quand on le dit : il apparaît sur le site et dans l’espace des membres dès qu’il est publié. Une seule orthographe : « Kasuumay ».</p>
        </div>
        <button className="btn plein" onClick={() => ouvrir({ ...VIDE })}><Ico n="ajout" taille={22} />Ajouter un mot</button>
      </header>
      <div className="eq-messages" aria-live="polite">
        {err && <p className="erreur" role="alert">{err}</p>}
        {msg && <p className="succes" role="status">{msg}</p>}
      </div>
      {!mots ? <Chargement /> : !mots.length ? <Vide titre="Aucun mot pour l’instant." texte="Commencez par les salutations : ce sont les premiers mots que les enfants apprennent." /> : (
        <>
          <p className="muted">{publies} mot{publies > 1 ? 's' : ''} publié{publies > 1 ? 's' : ''} sur {mots.length}.</p>
          <div className="puces" role="group" aria-label="Afficher">
            <button type="button" className="puce-choix" aria-pressed={vue === 'tous'} onClick={() => setVue('tous')}>Tous les mots</button>
            <button type="button" className="puce-choix" aria-pressed={vue === 'attente'} onClick={() => setVue('attente')}>À vérifier ({enAttente.length})</button>
            {direction && <button type="button" className="puce-choix" aria-pressed={!!choix} onClick={() => setChoix((c) => (c ? null : new Set()))}>{choix ? 'Fin du choix' : 'Choisir plusieurs mots'}</button>}
          </div>
          {choix && (
            <div className="mj-masse" role="region" aria-label="Plusieurs mots">
              <span><b>{choisis.length}</b> mot{choisis.length > 1 ? 's' : ''} choisi{choisis.length > 1 ? 's' : ''}</span>
              <button type="button" className="btn sm" disabled={envoi || !choisis.length} onClick={() => enMasse('publier')}>Publier</button>
              <button type="button" className="btn o sm" disabled={envoi || !choisis.length} onClick={() => enMasse('retirer')}>Retirer</button>
              <button type="button" className="lien" disabled={envoi || !choisis.length} onClick={() => enMasse('supprimer')}>Supprimer</button>
            </div>)}
          {vue === 'attente' && <p className="small" style={{ margin: 0 }}>Mots proposés par les membres ou repris de lexiques publiés. Vérifiez l’orthographe et le sens avec les anciens, adaptez à notre façon de parler, puis publiez. Rien n’apparaît aux familles avant votre validation.</p>}
          {CATEGORIES_MOTS.map(([c, l]) => {
            const liste = visibles.filter((m) => m.categorie === c);
            if (!liste.length) return null;
            return (
              <section key={c} aria-label={l}>
                <h2 className="ad-h2">{l}</h2>
                <ul className="mj-liste">
                  {liste.map((m) => (
                    <li key={m.id} className={choix ? 'mj-choix' : undefined}>
                      {choix && <input type="checkbox" className="mj-case" aria-label={`Choisir « ${m.mot} »`} checked={choix.has(m.id)} onChange={() => basculer(m.id)} />}
                      <button className="mj-carte" onClick={() => (choix ? basculer(m.id) : ouvrir(m))}>
                        <span className="mj-mot">{m.mot}</span>
                        <span className="mj-sens">{m.sens || <em className="muted">Sens à écrire</em>}</span>
                        <span className={`pastille ${m.publie ? 'ok' : (STATUTS[m.statut]?.[1] ?? 'att')}`}>{m.publie ? 'Publié' : (STATUTS[m.statut]?.[0] ?? 'Brouillon')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}

      <Feuille titre={f?.id ? `Modifier « ${avant?.mot ?? f.mot} »` : 'Ajouter un mot'} ouverte={!!f} fermer={() => setF(null)}
        pied={<><p className="erreur" role="alert">{errF}</p>
          {attente
            ? <button className="btn xl plein" disabled={envoi} onClick={() => enregistrer(true)}>{envoi ? 'Enregistrement…' : 'Valider et publier'}</button>
            : <button className="btn xl plein" disabled={envoi} onClick={() => enregistrer()}>{envoi ? 'Enregistrement…' : f?.publie && !avant?.publie ? 'Enregistrer et publier' : 'Enregistrer'}</button>}
          {attente && <button className="btn o" disabled={envoi} onClick={() => enregistrer()}>Garder en brouillon</button>}
          {attente && <button className="btn o" disabled={envoi} onClick={refuser}>Ne pas retenir</button>}
          {f?.id && avant?.publie && <button className="btn o" disabled={envoi} onClick={() => enregistrer(false)}>Retirer du lexique publié</button>}
          {f?.id && direction && <button className="lien" disabled={envoi} onClick={supprimer}>Supprimer ce mot</button>}</>}>
        {f && (
          <div className="ad-pile">
            {f.propose_par && prop && <p className="mj-origine"><span>Proposé par un membre{prop.le ? ` le ${new Date(String(prop.le)).toLocaleDateString('fr-FR', { dateStyle: 'long' })}` : ''}. Son texte reste gardé : vous pouvez le reprendre à tout moment.</span></p>}
            <label className="champ"><span>Le mot en joola</span>
              <input className="input" value={f.mot} onChange={(e) => setF({ ...f, mot: e.target.value })} placeholder="Ex. Kasuumay" /></label>
            <Origine k="mot" />
            <label className="champ"><span>Le sens en français</span>
              <input className="input" value={f.sens ?? ''} onChange={(e) => setF({ ...f, sens: e.target.value })} /></label>
            <Origine k="sens" />
            <label className="champ"><span>Quand le dire (facultatif)</span>
              <textarea className="input" rows={2} value={f.usage ?? ''} onChange={(e) => setF({ ...f, usage: e.target.value })} placeholder="Le matin, en arrivant chez quelqu’un…" /></label>
            <Origine k="usage" />
            <label className="champ"><span>La réponse attendue (facultatif)</span>
              <input className="input" value={f.reponse ?? ''} onChange={(e) => setF({ ...f, reponse: e.target.value })} /></label>
            <Origine k="reponse" />
            <div className="grille2">
              <label className="champ"><span>Variante (facultatif)</span>
                <input className="input" value={f.variante ?? ''} onChange={(e) => setF({ ...f, variante: e.target.value })} placeholder="Fogny, Kasa, Buluf…" /></label>
              <label className="champ"><span>Source : qui a vérifié, avec quel ancien (facultatif)</span>
                <input className="input" value={f.source ?? ''} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="Vérifié avec Tonton…, un lexique…" /></label>
            </div>
            {f.propose_par && (f.statut === 'propose' || f.statut === 'a_verifier' || f.statut === 'refuse') && (
              <label className="champ"><span>Mot pour la personne qui l’a proposé (facultatif)</span>
                <input className="input" value={f.note_culture ?? ''} onChange={(e) => setF({ ...f, note_culture: e.target.value })} placeholder="Merci ! Chez nous on dit plutôt…" /></label>)}
            {!f.propose_par && attente && <p className="small" style={{ margin: 0 }}>Repris d’un lexique : personne à prévenir.</p>}
            <fieldset className="ad-fs"><legend className="lab">Catégorie</legend>
              <div className="puces">
                {CATEGORIES_MOTS.map(([c, l]) => <button key={c} type="button" className="puce-choix" aria-pressed={f.categorie === c} onClick={() => setF({ ...f, categorie: c })}>{l}</button>)}
              </div>
            </fieldset>
            {!attente && (
              <button type="button" className="tuile" aria-pressed={!!f.publie} onClick={() => setF({ ...f, publie: !f.publie })}>
                <b>{f.publie ? 'Publié' : 'Brouillon'}</b><span>{f.publie ? 'Visible sur le site et dans l’espace des membres.' : 'Visible seulement par le pôle Culture et le gouvernement.'}</span></button>)}
            {f.id && histo && histo.length > 0 && (
              <div className="mj-histo">
                <button type="button" className="lien" aria-expanded={voirHisto} onClick={() => setVoirHisto((v) => !v)}>{voirHisto ? 'Masquer l’historique' : `Historique (${histo.length})`}</button>
                {voirHisto && (
                  <ol>
                    {histo.map((h, i) => (
                      <li key={i}>
                        <b>{h.par_nom || 'La maison'}</b>, le {new Date(h.le).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })} :{' '}
                        {h.action === 'creation' ? 'a ajouté le mot' : h.action === 'suppression' ? 'a supprimé le mot'
                          : Object.entries((h.champs ?? {}) as Record<string, { avant: unknown; apres: unknown }>).map(([k, v]) =>
                            `${LIB_CHAMP[k] ?? k} : ${montrerValeur(k, v.avant)} → ${montrerValeur(k, v.apres)}`).join(' ; ')}
                      </li>))}
                  </ol>)}
              </div>)}
          </div>
        )}
      </Feuille>
    </div>
  );
}
