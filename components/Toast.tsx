'use client';
/**
 * Messages brefs en bas de l'écran (« C'est enregistré. », « Envoi impossible… »).
 * Usage, depuis n'importe quel composant client :
 *   import { toast } from '@/components/Toast';
 *   toast('C’est enregistré.');
 *   toast('Envoi impossible, réessayez.', { type: 'err' });
 *   toast('Ligne retirée.', { annuler: () => remettre() });   // bouton « Annuler »
 * <Toasts /> est rendu une seule fois, dans app/layout.tsx.
 */
import { useEffect, useState } from 'react';
import './retours.css';

type Options = { type?: 'ok' | 'err'; annuler?: () => void; duree?: number };
type Message = Options & { id: number; texte: string };

let suivant = 1;
let messages: Message[] = [];
const abonnes = new Set<(m: Message[]) => void>();
const publier = () => abonnes.forEach((f) => f(messages));

export function toast(texte: string, options: Options = {}) {
  const m: Message = { id: suivant++, texte, ...options };
  messages = [...messages.slice(-2), m]; // trois au plus à l'écran
  publier();
  return m.id;
}
export function fermerToast(id: number) { messages = messages.filter((m) => m.id !== id); publier(); }

function Un({ m }: { m: Message }) {
  const [pause, setPause] = useState(false);
  useEffect(() => {
    if (pause) return;
    const t = setTimeout(() => fermerToast(m.id), m.duree ?? (m.annuler ? 6000 : 4000));
    return () => clearTimeout(t);
  }, [m, pause]);
  return (
    <div className={`dk-toast${m.type === 'err' ? ' err' : ''}`} role={m.type === 'err' ? 'alert' : 'status'}
      onFocus={() => setPause(true)} onBlur={() => setPause(false)} onPointerEnter={() => setPause(true)} onPointerLeave={() => setPause(false)}>
      <svg className="dk-toast-ic" viewBox="0 0 24 24" aria-hidden="true">{m.type === 'err'
        ? <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5M12 16h.01" /></>
        : <path d="m5 12.5 4.5 4.5L19 7.5" />}</svg>
      <p>{m.texte}</p>
      {m.annuler && <button type="button" onClick={() => { m.annuler?.(); fermerToast(m.id); }}>Annuler</button>}
      <button type="button" className="x" aria-label="Fermer le message" onClick={() => fermerToast(m.id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg></button>
    </div>
  );
}

export default function Toasts() {
  const [l, setL] = useState<Message[]>([]);
  useEffect(() => { abonnes.add(setL); setL(messages); return () => { abonnes.delete(setL); }; }, []);
  if (!l.length) return null;
  return <div className="dk-toasts" aria-live="polite">{l.map((m) => <Un key={m.id} m={m} />)}</div>;
}
