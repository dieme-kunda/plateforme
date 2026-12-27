'use client';
// Page publique ouverte depuis le lien d'un e-mail : rien ne se passe à l'ouverture (les antivirus ouvrent les liens),
// seulement quand la personne touche un bouton.
import { useState } from 'react';
import Link from 'next/link';

const CATEGORIES: Record<string, string> = {
  demandes: 'Mes demandes et mon compte', famille: 'Famille', messages: 'Messages', activites: 'Activités',
  engagement: 'Mon engagement bénévole', annonces: 'Annonces de la maison', equipe: 'Mon pôle et le bureau',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Desabonnement({ jeton, categorie }: { jeton: string | null; categorie: string | null }) {
  const [envoi, setEnvoi] = useState(false);
  const [reponse, setReponse] = useState('');
  const [erreur, setErreur] = useState('');
  const valide = !!jeton && UUID.test(jeton);
  const cat = categorie && CATEGORIES[categorie] ? categorie : null;

  const desabonner = async (c: string | null) => {
    setEnvoi(true); setErreur('');
    try {
      const r = await fetch('/api/desabonner', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ j: jeton, c }) });
      const t = await r.text();
      if (!r.ok) setErreur(t || 'La désinscription n’a pas pu se faire. Réessayez dans un instant.'); else setReponse(t);
    } catch { setErreur('Pas de réseau pour le moment. Réessayez dans un instant.'); }
    setEnvoi(false);
  };

  return (
    <main className="w legal" style={{ maxWidth: 620, padding: '48px 20px 80px', display: 'grid', gap: 18 }}>
      <p><Link className="lien" href="/">← Retour au site</Link></p>
      <h1>Les e-mails de Diémé Kunda</h1>
      {!valide ? (
        <p>Ce lien n’est pas complet. Vous pouvez régler vos e-mails dans votre espace : <Link className="lien" href="/espace#moi/notifications">Moi › Notifications et e-mails</Link>.</p>
      ) : reponse ? (
        <div role="status" style={{ display: 'grid', gap: 14 }}>
          <p className="succes" style={{ fontSize: 20 }}>{reponse}</p>
          <p>Vous pouvez changer d’avis à tout moment dans votre espace : <Link className="lien" href="/espace#moi/notifications">Moi › Notifications et e-mails</Link>.</p>
        </div>
      ) : (
        <>
          <p style={{ fontSize: 20 }}>Vous ne voulez plus recevoir certains e-mails ? Choisissez ci-dessous. Les notifications restent visibles dans la cloche de votre espace, et les deuils et urgences continuent d’arriver sur votre téléphone si vous l’avez activé.</p>
          {erreur && <p className="erreur" role="alert">{erreur}</p>}
          <div style={{ display: 'grid', gap: 12 }}>
            {cat && <button type="button" className="btn xl" disabled={envoi} onClick={() => desabonner(cat)}>Seulement les e-mails « {CATEGORIES[cat]} »</button>}
            <button type="button" className={`btn xl${cat ? ' o' : ''}`} disabled={envoi} onClick={() => desabonner(null)}>Ne plus recevoir aucun e-mail</button>
          </div>
          <p className="muted">Les codes de connexion (quand vous vous connectez par e-mail) continuent d’arriver : ils ne sont envoyés que lorsque vous les demandez.</p>
        </>
      )}
    </main>
  );
}
