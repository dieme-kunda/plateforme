'use client';
// « Avec la famille » (maquette 01, en bas à gauche ; 02a sur téléphone) : ce qu'elle nous a dit, nos échanges (lecture),
// le bouton « Répondre » (le seul chemin pour écrire), les pièces et le coffre (hotfix-pieces), puis le « Bon à savoir » replié.
import { useState } from 'react';
import Icone from '@/components/bo/commun/Icone';
import { annulerReponseDifferee, modifierReponseDifferee } from '@/lib/bo/api';
import type { MessageProgramme, ObjetJoint } from '@/lib/bo/types';
import { ObjetsDuMessage } from '@/components/demandes/ObjetsJoints';
import { useFiche, type Message } from './contexte';
import { ditEquipe, erreur, heureMots, jourCourt } from './outils';
import PiecesFiche from './PiecesFiche';

export function Bulle({ m, prenom, familleId, objets = [] }: { m: Message; prenom: string; familleId?: string; objets?: ObjetJoint[] }) {
  const { sb } = useFiche();
  const elle = !!familleId && m.auteur_id === familleId;
  const qui = elle ? prenom : (m.auteur_nom?.split(' ')[0] || 'L’équipe');
  return (
    <li className={`fd-bulle ${elle ? 'elle' : 'nous'}`}>
      <p>{m.contenu}</p>
      {/* demandes_defauts : ce qui est parti avec le message, tel que la famille le voit */}
      <ObjetsDuMessage sb={sb} objets={objets} sombre={!elle} />
      <span className="h">{qui}, {jourCourt(m.created_at, true)}</span>
    </li>
  );
}

/** demandes_defauts : le message relu la nuit, qui part à 8 h. Visible tout de suite ; « Modifier », « Ne pas l'envoyer ». La famille ne le voit qu'à 8 h. */
function Programme({ pm }: { pm: MessageProgramme }) {
  const { sb, prenom, recharger, montrer } = useFiche();
  const [edition, setEdition] = useState(false);
  const [texte, setTexte] = useState(pm.contenu);
  const [enCours, setEnCours] = useState(false);
  const [err, setErr] = useState('');
  const enregistrer = async () => {
    setEnCours(true); setErr('');
    const r = await modifierReponseDifferee(sb, pm.id, texte);
    setEnCours(false);
    if (r.error) { setErr(erreur(r.error)); return; }
    setEdition(false); await recharger(); montrer('Message modifié. Il part toujours à 8 h.');
  };
  const retenir = async () => {
    setEnCours(true); setErr('');
    const r = await annulerReponseDifferee(sb, pm.id);
    setEnCours(false);
    if (r.error) { setErr(erreur(r.error)); return; }
    await recharger(); montrer(`Message retenu : il ne partira pas. ${prenom} ne le recevra pas.`);
  };
  return (
    <li className="fd-bulle nous fd-programme" aria-label={`Message programmé, part à ${heureMots(pm.part_le)}`}>
      <span className="fd-programme-etq"><Icone n="horloge" />Programmé · part à {heureMots(pm.part_le)}{pm.par && !pm.a_moi ? ` · relu par ${pm.par}` : ''}</span>
      {edition
        ? <textarea className="fd-texte bloc" value={texte} rows={Math.max(4, Math.ceil(texte.length / 60))} onChange={(e) => setTexte(e.target.value)} aria-label="Le message programmé" />
        : <p>{pm.contenu}</p>}
      <ObjetsDuMessage sb={sb} objets={pm.objets} sombre />
      {err && <p className="fd-programme-err" role="alert">{err}</p>}
      {pm.peut_modifier && (
        <div className="fd-programme-actions">
          {edition ? <>
            <button type="button" className="bo-btn" disabled={enCours || texte.trim().length < 10} onClick={enregistrer}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
            <button type="button" className="bo-lien" onClick={() => { setEdition(false); setTexte(pm.contenu); setErr(''); }}>Annuler</button>
          </> : <>
            <button type="button" className="bo-btn contour" disabled={enCours} onClick={() => setEdition(true)}><Icone n="crayon" />Modifier</button>
            <button type="button" className="bo-lien" disabled={enCours} onClick={retenir}>Ne pas l’envoyer</button>
          </>}
        </div>
      )}
      <span className="h">{prenom} le lira à {heureMots(pm.part_le)}. Il n’a pas encore de notification.</span>
    </li>
  );
}

export function Echanges({ titre = true }: { titre?: boolean }) {
  const { fiche, messages, prenom, ouvrir, complet, ouverte } = useFiche();
  const [tout, setTout] = useState(false);
  if (!complet) return (
    <div className="fd-bloc">
      {titre && <h3 className="fd-bloc-titre">Nos échanges</h3>}
      <p className="fd-lecture"><Icone n="cadenas" />{fiche.echanges ?? 'Les échanges avec la famille sont lus seulement par le pôle qui suit.'}</p>
    </div>
  );
  const liste = messages ?? [];
  const vus = tout ? liste : liste.slice(-2);
  const programmes = fiche.programmes ?? [];
  const objets = fiche.objets ?? [];
  return (
    <div className="fd-bloc" id="fd-echanges" tabIndex={-1}>
      {titre && <h3 className="fd-bloc-titre">Nos échanges<span className="bo-meta">{liste.length} message{liste.length > 1 ? 's' : ''}{programmes.length ? `, ${programmes.length} programmé${programmes.length > 1 ? 's' : ''}` : ''}</span></h3>}
      {messages === null ? <p className="bo-meta">Chargement des échanges…</p>
        : liste.length || programmes.length ? <ul className="fd-echanges">
            {vus.map((m) => <Bulle key={m.id} m={m} prenom={prenom} familleId={fiche.personne.profil_id} objets={objets.filter((o) => o.message_id === m.id)} />)}
            {programmes.map((pm) => <Programme key={pm.id} pm={pm} />)}
          </ul>
        : <p className="bo-meta">Pas encore d’échange écrit.</p>}
      <div className="fd-rang">
        {ouverte && !programmes.length && <button type="button" className="bo-btn contour" onClick={() => ouvrir('repondre')}><Icone n="bulle" />Répondre à {prenom}</button>}
        {liste.length > 2 && <button type="button" className="bo-lien" aria-expanded={tout} onClick={() => setTout((t) => !t)}>{tout ? 'Voir seulement les derniers' : `Tous les échanges (${liste.length})`}</button>}
      </div>
    </div>
  );
}

export function CeQuElleADit() {
  const { fiche, prenom } = useFiche();
  if (!fiche.dit && !fiche.description) return null;
  return (
    <div className="fd-bloc">
      <h3 className="fd-bloc-titre">Ce que {prenom} nous a dit<span className="bo-meta">sa demande, le {jourCourt(fiche.demande.created_at).replace(/^\S+ /, '')}</span></h3>
      {fiche.dit && <p className="fd-resume">{ditEquipe(fiche.dit, prenom)}</p>}
      {fiche.description && (
        <details className="fd-replie-d"><summary><Icone n="bulle" /><span className="txt">Ses mots<small>ce que {prenom} a écrit en déposant la demande</small></span><Icone n="bas" className="chev" /></summary>
          <p className="fd-citation">« {fiche.description} »</p></details>
      )}
    </div>
  );
}

export function BonASavoir() {
  const { fiche } = useFiche();
  const items = fiche.besoins.filter((b) => b.a_savoir);
  if (!items.length) return null;
  return (
    <details className="fd-replie-d">
      <summary><Icone n="doc" /><span className="txt">Bon à savoir<small>{items.map((b) => b.libelle.toLowerCase()).slice(0, 3).join(', ')}</small></span><Icone n="bas" className="chev" /></summary>
      {items.map((b) => <div key={b.id} className="fd-savoir"><b>{b.libelle}</b><p>{b.a_savoir}</p></div>)}
    </details>
  );
}

export default function AvecFamille() {
  return (
    <section className="fd-carte fd-voie" aria-labelledby="fd-avec">
      <h2 id="fd-avec" className="fd-sec-titre">Avec la famille</h2>
      <CeQuElleADit />
      <Echanges />
      {/* hotfix-pieces : les pièces reçues et le coffre, ici et non plus seulement dans l'ancien écran */}
      <PiecesFiche />
      <BonASavoir />
    </section>
  );
}
