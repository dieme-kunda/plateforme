'use client';
import AgendaDeuil from '@/components/deuil/AgendaDeuil';
/** Agenda de l'espace (enveloppe de components/activites/AgendaActivites). */
import AgendaActivites from '@/components/activites/AgendaActivites';
import type { Aller, R } from './base';

/* ================================================================ Agenda : activités des pôles (components/activites/AgendaActivites.tsx) */
export function Agenda({ p, aller }: { p: R; aller: Aller }) {
  return <>{/* L5 : dates du deuil qui me concernent */}<AgendaDeuil /><AgendaActivites p={p} aller={aller} /></>;
}
