'use client';
// Notes internes sur la personne (« appelé la maman, rappeler mardi ») : par pôle, ou du bureau (secrétariat).
// Lecture : notes_personne filtrée par la base. Écriture : ajouter_note_personne(). Une note de santé ne s'écrit qu'au pôle Solidarité.
import { useState } from 'react';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate } from '@/lib/donnees';
import { erreurDossier, type NotePersonne } from '@/lib/dossier';
import { Ico, useAdmin } from '../outils';

const nomPole = (id?: string | null) => (id ? POLES.find((p) => p.id === id)?.nom ?? id : 'Bureau');

export default function NotesPersonne({ personneId, notes, peutNoter, recharger }: { personneId: string; notes: NotePersonne[]; peutNoter?: boolean; recharger: () => Promise<void> }) {
  const sb = createClient();
  const { poles, registre } = useAdmin();
  const choix: [string, string][] = [
    ...poles.filter((p) => p.fonction !== 'jeune_releve').map((p) => [p.id, p.nom || nomPole(p.id)] as [string, string]),
    ...(registre ? [['', 'Bureau (secrétariat)'] as [string, string]] : []),
  ];
  const [pole, setPole] = useState(choix[0]?.[0] ?? '');
  const [texte, setTexte] = useState('');
  const [sensible, setSensible] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');

  const ajouter = async () => {
    setErr(''); setOk(''); setEnvoi(true);
    const { error } = await sb.rpc('ajouter_note_personne', { p_personne: personneId, p_texte: texte.trim(), p_pole: pole || null, p_demande: null, p_sensible: pole === 'solidarite' && sensible });
    setEnvoi(false);
    if (error) { setErr(erreurDossier(error, 'La note n’a pas pu être enregistrée.')); return; }
    setTexte(''); setSensible(false); setOk('Note ajoutée.');
    await recharger();
  };

  return (
    <div className="ad-pile">
      {peutNoter && choix.length > 0 && (
        <section className="panneau ad-pile" aria-labelledby="t-do-note">
          <h2 id="t-do-note" className="ad-h2">Ajouter une note</h2>
          <p className="small" style={{ margin: 0 }}>Visible par votre pôle seulement (ou par le bureau pour une note du secrétariat). La famille ne la voit pas.</p>
          {choix.length > 1 && (
            <label className="champ"><span>Note de</span>
              <select className="input" value={pole} onChange={(e) => { setPole(e.target.value); setSensible(false); }}>
                {choix.map(([k, l]) => <option key={k || 'bureau'} value={k}>{l}</option>)}
              </select></label>)}
          <label className="champ"><span>Note</span>
            <textarea className="input" value={texte} maxLength={2000} onChange={(e) => setTexte(e.target.value)} placeholder="Par exemple : appelé sa fille, rappeler mardi après 18 h." />
            <AvisTexte texte={texte} equipe libre /></label>
          {pole === 'solidarite' && (
            <label className="ad-coche"><input type="checkbox" checked={sensible} onChange={(e) => setSensible(e.target.checked)} /> Note de santé (lue seulement par la direction du pôle Solidarité)</label>)}
          <button className="btn" disabled={envoi || texte.trim().length < 2} onClick={ajouter}>{envoi ? 'Enregistrement…' : 'Ajouter la note'}</button>
          {ok && <p className="succes" role="status">{ok}</p>}
          {err && <p className="erreur" role="alert">{err}</p>}
        </section>)}
      <section className="ad-pile" aria-labelledby="t-do-notes">
        <h2 id="t-do-notes" className="ad-h2">Notes <span className="ad-compte">{notes.length}</span></h2>
        {!notes.length ? <p className="muted">Aucune note pour le moment.</p> : (
          <ul className="ad-liste">
            {notes.map((n) => (
              <li key={n.id} className="ad-item ad-do-note">
                <div className="ad-item-txt">
                  <span className="small">{[nomPole(n.pole_id), n.auteur, fmtDate(n.le, { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')}</span>
                  <p className="ad-texte">{n.texte}</p>
                </div>
                {n.sensible && <span className="pastille"><Ico n="cadenas" taille={18} /> Santé</span>}
              </li>))}
          </ul>)}
      </section>
    </div>
  );
}
