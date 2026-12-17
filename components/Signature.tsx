'use client';
import { useEffect, useRef } from 'react';

export default function Signature({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const traits = useRef(0);
  // La fonction reçue peut changer à chaque affichage : on la garde dans une ref pour ne jamais redessiner la zone (sinon le dessin s'efface)
  const rappel = useRef(onChange);
  rappel.current = onChange;
  useEffect(() => {
    const c = ref.current!; const ctx = c.getContext('2d')!;
    const ajuste = () => { const r = c.getBoundingClientRect(); const d = window.devicePixelRatio || 1; c.width = r.width * d; c.height = r.height * d; ctx.scale(d, d); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1B283B'; };
    ajuste();
    let dessine = false;
    const pos = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const down = (e: PointerEvent) => { dessine = true; c.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); };
    const move = (e: PointerEvent) => { if (!dessine) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); traits.current++; };
    const up = () => { if (!dessine) return; dessine = false; rappel.current(traits.current > 12 ? c.toDataURL('image/png') : null); };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointerleave', up);
    return () => { c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointerleave', up); };
  }, []);
  const effacer = () => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); traits.current = 0; rappel.current(null); };
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <canvas ref={ref} className="signature" aria-label="Zone de signature : signez avec le doigt ou la souris" />
      <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={effacer}>Effacer et recommencer</button>
    </div>
  );
}
