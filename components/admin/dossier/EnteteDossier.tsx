'use client';
// En-tête du dossier : qui est la personne, sa carte, ses dossiers ; Écrire, Appeler, WhatsApp, Note, Encaisser selon les droits.
import { paysProbable } from '@/lib/telephone';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { STATUTS_CARTE } from '@/lib/donnees';
import { estOuverte, nomPersonne, prenomDe, type Dossier } from '@/lib/dossier';
import { Ico, telNet, useAdmin, whatsapp, telVu } from '../outils';
import Avatar from '../Avatar';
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
  const paysT = paysProbable(id);
  const wa = whatsapp(tel, paysT);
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

  const ligne = [id.numero_membre ? `Membre ${id.numero_membre}` : id.est_membre ? 'Membre' : 'Proche sans compte', id.age != null ? `${id.age} ans` : '', id.ville, id.village ? `village ${id.village}` : ''].filter(Boolean).join(', ');
  return (
    <header className="ad-do-tete">
      <div className="ad-do-id">
        <Avatar cle={id.profil_id || id.personne_id} prenom={id.prenom} nom={id.nom} taille="xl" />
        <div className="ad-fiche-id">
          <h1>{nom}</h1>
          <p>{ligne}</p>
          <div className="ad-fiche-pastilles">
            {/* Pourquoi on voit ce dossier : la famille a accepté le partage avec les pôles (et rien dans mon pôle) */}
            {id.consentement_poles === true && !dossiers.some((x) => poles.some((p) => p.id === (x as unknown as { pole_id?: string }).pole_id)) && <span className="pastille ok"><Ico n="ok" />A accepté le partage avec les pôles</span>}
            {carteLib && <span className={`pastille ${carte?.valide ? '' : 'att'}`}>{carteLib}</span>}
            {!id.est_membre && <span className="pastille">Sans compte</span>}
            {id.mineur && <span className="pastille att">Mineur</span>}
            {id.decede && <span className="pastille">Décédé(e)</span>}
            {taille > 1 && <span className="pastille">Foyer de {taille}</span>}
            {d.dossiers && <span className="pastille">{enCours} dossier{enCours > 1 ? 's' : ''} en cours, {clos} clos</span>}
          </div>
        </div>
        <div className="ad-do-actions-tete">
          {tel && <a className="btn o" href={`tel:${telNet(tel, paysT)}`}><Ico n="tel" />Appeler</a>}
          {peutEcrire && <button type="button" className="btn" disabled={envoi} onClick={ecrire}><Ico n="message" />{envoi ? 'Ouverture…' : 'Écrire'}<span className="sr"> à {prenom}</span></button>}
        </div>
      </div>
      {(wa || id.email || versNotes || (d.droits.peut_encaisser && id.profil_id) || tel) && (
        <div className="ad-do-autres">
          {tel && <span className="ad-do-tel">{telVu(tel, paysT)}</span>}
          {wa && <a className="lien-bo" href={wa} target="_blank" rel="noopener noreferrer"><Ico n="whatsapp" />WhatsApp</a>}
          {id.email && <a className="lien-bo" href={`mailto:${id.email}`}><Ico n="mail" />E-mail</a>}
          {versNotes && <button type="button" className="lien-bo" onClick={versNotes}><Ico n="crayon" />Note</button>}
          {d.droits.peut_encaisser && id.profil_id && (
            <button type="button" className="lien-bo" onClick={() => encaisser(membres.find((m) => m.id === id.profil_id) ?? { id: id.profil_id, prenom: id.prenom, nom: id.nom, numero_membre: id.numero_membre })}>
              <Ico n="caisse" />Encaisser</button>)}
        </div>)}
      {err && <p className="erreur" role="alert">{err}</p>}
    </header>
  );
}
