'use client';
// Erreur dans une page : écran à la charte, en français, avec « Réessayer » ; l'erreur est remontée sans nom (S8).
import { useEffect } from 'react';
import EcranErreur from '@/components/EcranErreur';
import { signalerErreur } from '@/lib/signalerErreur';

export default function Erreur({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { signalerErreur(error); }, [error]);
  return <EcranErreur reessayer={() => reset()} />;
}
