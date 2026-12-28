'use client';
// Carte « X a rejoint la maison » (contrat § 3.5), partagée avec D (accueil de l'espace) : prénom (+ nom si montré),
// « famille … », « village … », et trois choix : Faire un coucou, Envoyer un message (si peut_ecrire), ou rien.
// La carte n'appelle pas la base : l'écran qui la pose passe faireCoucou / ouvrir_conversation (lib/bo/api.ts).
import { useState } from 'react';
import type { Arrivee } from '@/lib/bo/types';
import { BOUTONS } from '@/lib/bo/lexique';
import Avatar from '@/components/bo/commun/Avatar';
import Icone from '@/components/bo/commun/Icone';

export default function CarteArrivee({ arrivee: a, coucou, message }: {
  arrivee: Arrivee;
  /** « Faire un coucou » : renvoie une phrase d'erreur à afficher, ou rien si c'est fait. */
  coucou: (a: Arrivee) => Promise<string | void>;
  message?: (a: Arrivee) => void;
}) {
  const [fait, setFait] = useState(a.coucou_fait);
  const [enCours, setEnCours] = useState(false);
  const [err, setErr] = useState('');
  const nom = [a.prenom, a.nom].filter(Boolean).join(' ');
  const quand = new Date(a.arrive_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
  return (
    <article className="bo-carte bo-arrivee bord-lire" aria-label={`${nom} a rejoint la maison`}>
      <Avatar cle={a.profil_id} prenom={a.prenom} nom={a.nom} taille="m" />
      <div>
        <h3>{nom} a rejoint la maison</h3>
        <p className="bo-carte-texte">{[a.famille && `famille ${a.famille}`, a.village && `village ${a.village}`, `le ${quand}`].filter(Boolean).join(', ')}</p>
        {err && <p className="bo-carte-texte" role="alert" style={{ color: 'var(--laterite)' }}>{err}</p>}
      </div>
      <div className={`bo-carte-action${message && a.peut_ecrire ? ' deux' : ''}`}>
        {fait
          ? <span className="bo-pastille d-fait" role="status"><Icone n="coche" />Coucou envoyé</span>
          : <button type="button" className="bo-btn contour" disabled={enCours} onClick={async () => {
              setEnCours(true); setErr('');
              const e = await coucou(a);
              setEnCours(false);
              if (e) setErr(e); else setFait(true);
            }}><Icone n="coche" />{BOUTONS.coucou}</button>}
        {message && a.peut_ecrire && <button type="button" className="bo-lien" onClick={() => message(a)}>{BOUTONS.message}</button>}
      </div>
    </article>
  );
}
