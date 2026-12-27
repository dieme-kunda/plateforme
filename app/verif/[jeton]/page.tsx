'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import '../../espace.css';

export default function Verif({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = use(params);
  const sb = createClient();
  const [r, setR] = useState<{ prenom: string; valide: boolean } | null | undefined>(undefined);
  useEffect(() => { sb.rpc('verifier_carte', { jeton }).then(({ data }) => setR(data?.[0] ?? null)); }, [sb, jeton]);
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 22 }}>
      <div className="panneau" style={{ width: 'min(440px,100%)', textAlign: 'center', display: 'grid', gap: 14, padding: 34 }}>
        <img src="/img/monogramme-192.webp" alt="" width={56} height={56} style={{ margin: '0 auto', borderRadius: 10 }} />
        <span className="lab">Vérification d’une carte Diémé Kunda</span>
        {r === undefined && <p className="muted">Vérification…</p>}
        {r === null && <div className="retour-scan non"><b>Carte inconnue</b>Ce QR ne correspond à aucune carte.</div>}
        {r && <div className={`retour-scan ${r.valide ? 'ok' : 'non'}`}><b>{r.valide ? 'Carte valide' : 'Carte non valide'}</b>{r.prenom}</div>}
        <Link href="/" className="btn o">Découvrir Diémé Kunda</Link>
      </div>
    </main>
  );
}
