'use client';
// En-tête du dossier : qui est la personne, sa carte, ses dossiers ; Écrire, Appeler, WhatsApp, Note, Encaisser selon les droits.
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { STATUTS_CARTE } from '@/lib/donnees';
import { estOuverte, nomPersonne, prenomDe, type Dossier } from '@/lib/dossier';
import { Ico, initiales, telNet, useAdmin, whatsapp } from '../outils';
import { ouvrirConversation } from './ecrire';

export default function EnteteDossier({ d, versNotes }: { d: Dossier; versNotes?: () => void }) {
  const sb = createClient();
  const { moi, encaisser, membres, poles } = useAdmin();
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const id = d.identite;
  const nom = nomPersonne(id);
  const prenom = prenomDe(id) || nom;
  const dossiers = d.dossiers ?? [];
  const enCours = dossiers.filter((x) => estOuverte(x.statut)).length;
  const clos = dossiers.length - enCours;
  const taille = Math.max(0, ...(d.foyers ?? []).map((f) => f.membres.length + 1));
  const tel = id.telephone ?? '';
  const wa = whatsapp(tel);
  const carte = id.carte;
  const carteLib = carte ? (carte.valide ? STATUTS_CARTE.active : STATUTS_CARTE[carte.statut === 'active' ? 'expiree' : carte.statut ?? 'sans_carte'] ?? 'Pas encore de carte') : null;
  const peutEcrire = !!id.profil_id && id.profil_id !== moi.id && !id.decede;

  const ecrire = async () => {
    if (!id.profil_id) return;
    setErr(''); setEnvoi(true);
    const r = await ouvrirConversation(sb, id.profil_id);
    setEnvoi(false);
    if (!r.ok) setErr(r.erreur);
  };

  return (
    <header className="ad-do-tete panneau">
      <div className="ad-fiche-tete">
        <span className="ad-init xl" aria-hidden="true">{initiales(id)}</span>
        <div className="ad-fiche-id">
          <h1>{nom}</h1>
          <p>{[id.numero_membre, id.age != null ? `${id.age} ans` : '', id.ville, id.village ? `village ${id.village}` : ''].filter(Boolean).join(' · ') || (id.est_membre ? 'Membre' : 'Proche sans compte')}</p>
          <div className="ad-fiche-pastilles">
            {carteLib && <span className={`pastille ${carte?.valide ? 'ok' : 'att'}`}>{carteLib}</span>}
            {!id.est_membre && <span className="pastille">Sans compte</span>}
            {id.mineur && <span className="pastille att">Mineur</span>}
            {id.decede && <span className="pastille">Décédé(e)</span>}
            {taille > 1 && <span className="pastille">Foyer de {taille}</span>}
            {d.dossiers && <span className="pastille">{enCours} dossier{enCours > 1 ? 's' : ''} en cours · {clos} clos</span>}
            {/* Pourquoi on voit ce dossier : la famille a accepté le partage avec les pôles (et rien dans mon pôle) */}
            {id.consentement_poles === true && !dossiers.some((x) => poles.some((p) => p.id === (x as unknown as { pole_id?: string }).pole_id)) && <span className="pastille ok">A accepté le partage avec les pôles</span>}
          </div>
        </div>
      </div>
      <div className="ad-fiche-actions">
        {peutEcrire && <button className="btn sm" disabled={envoi} onClick={ecrire}><Ico n="message" /> {envoi ? 'Ouverture…' : `Écrire à ${prenom}`}</button>}
        {tel && <a className="btn o sm" href={`tel:${telNet(tel)}`}><Ico n="tel" /> Appeler</a>}
        {wa && <a className="btn o sm" href={wa} target="_blank" rel="noopener noreferrer"><Ico n="whatsapp" /> WhatsApp</a>}
        {id.email && <a className="btn o sm" href={`mailto:${id.email}`}><Ico n="mail" /> E-mail</a>}
        {versNotes && <button className="btn o sm" onClick={versNotes}><Ico n="crayon" /> Note</button>}
        {d.droits.peut_encaisser && id.profil_id && (
          <button className="btn o sm" onClick={() => encaisser(membres.find((m) => m.id === id.profil_id) ?? { id: id.profil_id, prenom: id.prenom, nom: id.nom, numero_membre: id.numero_membre })}>
            <Ico n="caisse" /> Encaisser</button>)}
      </div>
      {tel && <p className="small ad-do-tel">{tel}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
    </header>
  );
}
