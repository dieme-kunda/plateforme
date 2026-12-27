'use client';
// Mots en joola : le pôle Culture & Patrimoine écrit les mots, leur sens et leur usage, puis les publie.
// Seuls les mots publiés apparaissent sur le site et dans l'espace des membres.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Chargement, Feuille, Ico, RIEN_ENREGISTRE, Vide, messageErreur, type R } from './outils';
import { confirmer } from '@/components/Confirmer';

export const CATEGORIES_MOTS: [string, string][] = [
  ['salutations', 'Salutations'], ['politesse', 'Politesse'], ['famille', 'Famille'],
  ['fetes', 'Fêtes et cérémonies'], ['vie_quotidienne', 'Vie quotidienne'], ['phrases', 'Phrases utiles'], ['proverbes', 'Proverbes'],
];
const VIDE: R = { mot: '', sens: '', usage: '', reponse: '', categorie: 'salutations', publie: false, ordre: 100, variante: '', source: '', statut: 'valide' };
const STATUTS: Record<string, [string, string]> = {
  propose: ['Proposé par un membre', 'att'], a_verifier: ['À vérifier', 'att'], refuse: ['Refusé', 'err'], valide: ['Brouillon', 'att'],
};

export default function MotsJoola() {
  const sb = createClient();
  const [mots, setMots] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [f, setF] = useState<R | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [errF, setErrF] = useState('');
  const [msg, setMsg] = useState('');
  const [vue, setVue] = useState<'tous' | 'attente'>('tous');

  const charger = useCallback(async () => {
    const { data, error } = await sb.from('mots_joola').select('*').order('categorie').order('ordre').order('mot');
    if (error) setErr(messageErreur(error)); else { setMots(data ?? []); setErr(''); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const enregistrer = async () => {
    if (!f) return;
    if (!f.mot?.trim()) return setErrF('Écrivez le mot en joola.');
    if (f.publie && !f.sens?.trim()) return setErrF('Pour publier, écrivez aussi le sens en français.');
    setEnvoi(true); setErrF('');
    const ligne = { mot: f.mot.trim(), sens: f.sens?.trim() || null, usage: f.usage?.trim() || null, reponse: f.reponse?.trim() || null,
      categorie: f.categorie, publie: !!f.publie, ordre: Number(f.ordre) || 100, updated_at: new Date().toISOString(),
      variante: f.variante?.trim() || null, source: f.source?.trim() || null, note_culture: f.note_culture?.trim() || null,
      statut: f.publie ? 'valide' : f.statut === 'refuse' ? 'refuse' : f.statut || 'valide' };
    // .select('id') : une modification refusée par la base (aucune ligne touchée) n'est pas prise pour un succès
    const { data, error } = f.id ? await sb.from('mots_joola').update(ligne).eq('id', f.id).select('id') : await sb.from('mots_joola').insert(ligne).select('id');
    setEnvoi(false);
    if (error) return setErrF(messageErreur(error));
    if (!data?.length) return setErrF(RIEN_ENREGISTRE);
    setMsg(`« ${ligne.mot} » est enregistré${ligne.publie ? ' et publié : il apparaît sur le site et dans l’espace des membres.' : ' en brouillon.'}`);
    setF(null); charger();
  };
  const supprimer = async () => {
    if (!f?.id) return;
    if (!(await confirmer({ question: `Supprimer définitivement « ${f.mot} » ?`, oui: 'Supprimer', danger: true }))) return;
    setEnvoi(true);
    const { data, error } = await sb.from('mots_joola').delete().eq('id', f.id).select('id');
    setEnvoi(false);
    if (error) return setErrF(messageErreur(error));
    if (!data?.length) return setErrF(RIEN_ENREGISTRE);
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
    setMsg(`« ${f.mot} » n’est pas retenu. La personne qui l’a proposé le voit dans son espace.`); setF(null); charger();
  };

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div>
          <p className="lab">Pôle Culture & Patrimoine</p>
          <h1>Mots en joola</h1>
          <p className="ad-sous">Les mots, salutations et proverbes que la maison partage. Écrivez le mot, son sens et quand on le dit : il apparaît sur le site et dans l’espace des membres dès qu’il est publié.</p>
        </div>
        <button className="btn plein" onClick={() => { setErrF(''); setMsg(''); setF({ ...VIDE }); }}><Ico n="ajout" taille={22} />Ajouter un mot</button>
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
          </div>
          {vue === 'attente' && <p className="small" style={{ margin: 0 }}>Mots proposés par les membres ou repris de lexiques publiés. Vérifiez l’orthographe et le sens avec les anciens, adaptez à notre façon de parler, puis publiez. Rien n’apparaît aux familles avant votre validation.</p>}
          {CATEGORIES_MOTS.map(([c, l]) => {
            const liste = visibles.filter((m) => m.categorie === c);
            if (!liste.length) return null;
            return (
              <section key={c} aria-label={l}>
                <h2 className="ad-h2">{l}</h2>
                <ul className="mj-liste">
                  {liste.map((m) => (
                    <li key={m.id}>
                      <button className="mj-carte" onClick={() => { setErrF(''); setMsg(''); setF({ ...m }); }}>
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

      <Feuille titre={f?.id ? `Modifier « ${f.mot} »` : 'Ajouter un mot'} ouverte={!!f} fermer={() => setF(null)}
        pied={<><p className="erreur" role="alert">{errF}</p>
          <button className="btn xl plein" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
          {f?.id && !f.publie && f.statut !== 'refuse' && (f.statut === 'propose' || f.statut === 'a_verifier') && <button className="btn o" disabled={envoi} onClick={refuser}>Ne pas retenir</button>}
          {f?.id && <button className="lien" disabled={envoi} onClick={supprimer}>Supprimer ce mot</button>}</>}>
        {f && (
          <div className="ad-pile">
            <label className="champ"><span>Le mot en joola</span>
              <input className="input" value={f.mot} onChange={(e) => setF({ ...f, mot: e.target.value })} placeholder="Ex. Kasuumay" /></label>
            <label className="champ"><span>Le sens en français</span>
              <input className="input" value={f.sens ?? ''} onChange={(e) => setF({ ...f, sens: e.target.value })} /></label>
            <label className="champ"><span>Quand le dire (facultatif)</span>
              <textarea className="input" rows={2} value={f.usage ?? ''} onChange={(e) => setF({ ...f, usage: e.target.value })} placeholder="Le matin, en arrivant chez quelqu’un…" /></label>
            <label className="champ"><span>La réponse attendue (facultatif)</span>
              <input className="input" value={f.reponse ?? ''} onChange={(e) => setF({ ...f, reponse: e.target.value })} /></label>
            <div className="grille2">
              <label className="champ"><span>Variante (facultatif)</span>
                <input className="input" value={f.variante ?? ''} onChange={(e) => setF({ ...f, variante: e.target.value })} placeholder="Fogny, Kasa, Buluf…" /></label>
              <label className="champ"><span>Source (facultatif)</span>
                <input className="input" value={f.source ?? ''} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="Un ancien, un lexique…" /></label>
            </div>
            {(f.statut === 'propose' || f.statut === 'a_verifier' || f.statut === 'refuse') && (
              <label className="champ"><span>Mot pour la personne qui l’a proposé (facultatif)</span>
                <input className="input" value={f.note_culture ?? ''} onChange={(e) => setF({ ...f, note_culture: e.target.value })} placeholder="Merci ! Chez nous on dit plutôt…" /></label>)}
            <fieldset className="ad-fs"><legend className="lab">Catégorie</legend>
              <div className="puces">
                {CATEGORIES_MOTS.map(([c, l]) => <button key={c} type="button" className="puce-choix" aria-pressed={f.categorie === c} onClick={() => setF({ ...f, categorie: c })}>{l}</button>)}
              </div>
            </fieldset>
            <button type="button" className="tuile" aria-pressed={!!f.publie} onClick={() => setF({ ...f, publie: !f.publie })}>
              <b>{f.publie ? 'Publié' : 'Brouillon'}</b><span>{f.publie ? 'Visible sur le site et dans l’espace des membres.' : 'Visible seulement par le pôle Culture et le gouvernement.'}</span></button>
          </div>
        )}
      </Feuille>
    </div>
  );
}
