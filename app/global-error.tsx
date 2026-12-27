'use client';
// Erreur dans la mise en page elle-même : la page entière est remplacée (d'où <html> et <body>, styles en ligne).
import { useEffect } from 'react';
import EcranErreur from '@/components/EcranErreur';
import { signalerErreur } from '@/lib/signalerErreur';

export default function ErreurGlobale({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { signalerErreur(error); }, [error]);
  return (
    <html lang="fr">
      <head><title>Un souci d’affichage — Diémé Kunda</title><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /></head>
      <body style={{ margin: 0, background: '#F8F3EF' }}>
        {/* reset() ne suffit pas toujours quand la mise en page a planté : on recharge la page */}
        <EcranErreur reessayer={() => { try { reset(); } finally { setTimeout(() => location.reload(), 50); } }} />
      </body>
    </html>
  );
}
