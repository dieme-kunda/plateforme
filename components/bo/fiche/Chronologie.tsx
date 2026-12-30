'use client';
// « Ce qui s'est passé » (maquettes 01 et 02c) : la chronologie, écrite toute seule par la base (points de suivi, étapes cochées,
// messages, relais). La fiche en donne les 3 derniers faits ; « Tout voir » charge le reste, avec les filtres Tout / Avec la famille / L'équipe.
// Un rond blanc marque un échange avec la famille. Plus bas : les notes de l'équipe, que la famille ne voit pas.
import { useCallback, useEffect, useState } from 'react';
import type { Accompagnement, LigneChronologie } from '@/lib/bo/types';
import { chronologie } from '@/lib/bo/api';
import Icone from '@/components/bo/commun/Icone';
import { useFiche } from './contexte';
import { erreur, jourCourt } from './outils';

const ECHANGE = new Set(['message_envoye', 'reponse_famille', 'point', 'point_manque']);
const avecFamille = (l: LigneChronologie) => l.acteur === 'famille' || ECHANGE.has(l.type);
type Filtre = 'tout' | 'famille' | 'equipe';

/** qui_fait_quoi : les tâches de la fiche, pour lire sous « … : fait » le compte rendu et la durée d'une visite ou d'un point. */
const tachesDe = (f: { besoins: { accompagnement: Accompagnement[] }[]; hors_besoin: Accompagnement[] }) =>
  new Map(f.besoins.flatMap((b) => b.accompagnement).concat(f.hors_besoin).map((a) => [a.id, a]));
const dureeCourte = (m?: number) => (!m ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`);

export function Fil({ lignes, taches }: { lignes: LigneChronologie[]; taches?: Map<string, Accompagnement> }) {
  if (!lignes.length) return <p className="bo-meta">Rien pour l’instant.</p>;
  return (
    <ol className="fd-chrono">
      {lignes.map((l, i) => (
        <li key={`${l.le}-${i}`} className={avecFamille(l) ? 'famille' : ''}>
          <span className="q">{jourCourt(l.le, true)}{avecFamille(l) && <span className="bo-sr"> (échange avec la famille)</span>}</span>
          <span>{l.resume}{l.qui && l.acteur === 'equipe' && !l.resume.includes(l.qui) ? ` (${l.qui})` : ''}
            {(() => { const a = l.objet_id ? taches?.get(l.objet_id) : undefined;
              return a && a.etat === 'fait' && (a.compte_rendu || a.duree_min)
                ? <span className="fd-acc-cr">{[a.duree_min ? `Durée : ${dureeCourte(a.duree_min)}` : '', a.compte_rendu ? `Compte rendu : ${a.compte_rendu}` : ''].filter(Boolean).join('. ')}</span> : null; })()}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ChronoComplete({ autoCharger = false }: { autoCharger?: boolean }) {
  const { sb, id, fiche } = useFiche();
  const [tout, setTout] = useState<LigneChronologie[] | null>(null);
  const [filtre, setFiltre] = useState<Filtre>('tout');
  const [msg, setMsg] = useState('');
  const charger = useCallback(async () => {
    const r = await chronologie(sb, id, 200);
    if (r.error) setMsg(erreur(r.error)); else setTout(r.data ?? []);
  }, [sb, id]);
  useEffect(() => { if (autoCharger) void charger(); }, [autoCharger, charger, fiche]);
  const lignes = (tout ?? fiche.chronologie).filter((l) => filtre === 'tout' || (filtre === 'famille' ? avecFamille(l) : !avecFamille(l)));
  return (
    <div className="fd-chrono-tout">
      {tout && (
        <div className="fd-pilules" role="group" aria-label="Filtrer">
          {([['tout', 'Tout'], ['famille', 'Avec la famille'], ['equipe', 'L’équipe']] as [Filtre, string][]).map(([k, m]) => (
            <button key={k} type="button" className="fd-pil" aria-pressed={filtre === k} onClick={() => setFiltre(k)}>{filtre === k && <Icone n="coche" />}{m}</button>
          ))}
        </div>
      )}
      <Fil lignes={lignes} taches={tachesDe(fiche)} />
      {!tout && !autoCharger && <button type="button" className="bo-lien" onClick={charger}>Tout voir</button>}
      {msg && <p className="fd-erreur" role="alert">{msg}</p>}
      <p className="bo-meta fd-chrono-pied">Tout s’écrit ici tout seul : points de suivi, étapes cochées, messages, relais. Un rond blanc marque un échange avec la famille.</p>
    </div>
  );
}

export function Notes() {
  const { sb, id, notes, recharger, complet } = useFiche();
  const [texte, setTexte] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  if (!complet || notes === null) return null;
  const ajouter = async () => {
    if (!texte.trim()) return;
    setEnCours(true); setMsg('');
    // Note interne : `interne = true`, jamais visible de la famille (le seul chemin pour lui écrire reste « Répondre »).
    const { error } = await sb.from('demande_messages').insert({ demande_id: id, contenu: texte.trim(), interne: true });
    setEnCours(false);
    if (error) { setMsg(erreur(error, 'La note n’a pas été ajoutée. Réessayez.')); return; }
    setTexte(''); await recharger();
  };
  return (
    <details className="fd-replie-d fd-notes">
      <summary><Icone n="crayon" /><span className="txt">Notes de l’équipe ({notes.length})<small>la famille ne les voit pas</small></span><Icone n="bas" className="chev" /></summary>
      {notes.length > 0 && <ul className="fd-notes-liste">{notes.map((n) => (
        <li key={n.id}><p>{n.contenu}</p><span className="bo-meta">{n.auteur_nom?.split(' ')[0] ?? 'L’équipe'}, {jourCourt(n.created_at, true)}</span></li>
      ))}</ul>}
      <label className="fd-champ-titre" htmlFor={`note-${id}`}>Ajouter une note pour l’équipe</label>
      <textarea id={`note-${id}`} className="fd-texte" rows={2} maxLength={280} value={texte} onChange={(e) => setTexte(e.target.value)}
        placeholder="Un fait utile à l’équipe. Jamais de santé hors Solidarité, ni religion, nationalité ou titre de séjour." />
      <div className="fd-rang"><button type="button" className="bo-btn contour petit" disabled={!texte.trim() || enCours} onClick={ajouter}>{enCours ? 'Ajout…' : 'Ajouter la note'}</button>
        <span className="bo-meta">{texte.length} / 280</span></div>
      {msg && <p className="fd-erreur" role="alert">{msg}</p>}
    </details>
  );
}

export default function Chronologie() {
  const { fiche } = useFiche();
  const [tout, setTout] = useState(false);
  return (
    <section className="fd-carte fd-chrono-carte" aria-labelledby="fd-chrono-titre">
      <div className="fd-bloc-titre">
        <h2 id="fd-chrono-titre" className="fd-sec-titre petit">Ce qui s’est passé</h2>
        {!tout && <button type="button" className="bo-lien" onClick={() => setTout(true)}>Tout voir</button>}
      </div>
      {tout ? <ChronoComplete autoCharger /> : <Fil lignes={fiche.chronologie} taches={tachesDe(fiche)} />}
      <Notes />
    </section>
  );
}
