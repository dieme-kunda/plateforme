'use client';
/* Mise à jour automatique : quand une nouvelle version est en ligne, l'application ouverte sur le téléphone
   se recharge dès qu'on y revient (ou propose un bouton si on est en train de s'en servir). */
import { useEffect, useState } from 'react';

const ICI = process.env.NEXT_PUBLIC_VERSION ?? '';

export default function MiseAJour() {
  const [nouvelle, setNouvelle] = useState(false);
  useEffect(() => {
    if (!ICI) return;
    let fini = false;
    const verifier = async (recharger: boolean) => {
      try {
        const r = await fetch('/api/version', { cache: 'no-store' });
        const { version } = await r.json();
        if (fini || !version || version === ICI) return;
        // On ne recharge jamais au milieu d'une saisie
        const saisie = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
        if (recharger && !saisie) location.reload(); else setNouvelle(true);
      } catch { /* hors ligne : on réessaiera */ }
    };
    const auRetour = () => { if (document.visibilityState === 'visible') verifier(true); };
    document.addEventListener('visibilitychange', auRetour);
    const minuteur = setInterval(() => verifier(false), 5 * 60e3);
    verifier(false);
    return () => { fini = true; document.removeEventListener('visibilitychange', auRetour); clearInterval(minuteur); };
  }, []);
  if (!nouvelle) return null;
  return (
    <div className="maj" role="status">
      <span>Une nouvelle version de l’application est prête.</span>
      <button type="button" className="btn sm cr" onClick={() => location.reload()}>Mettre à jour</button>
    </div>
  );
}
