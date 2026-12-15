'use client';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QR({ valeur, taille = 220, className, alt = 'QR code' }: { valeur: string; taille?: number; className?: string; alt?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(valeur, { margin: 1, width: taille * 2, color: { dark: '#1B283B', light: '#FFFFFF' } }).then(setSrc).catch(() => setSrc(''));
  }, [valeur, taille]);
  return src ? <img src={src} width={taille} height={taille} className={className} alt={alt} /> : <div style={{ width: taille, height: taille }} />;
}
