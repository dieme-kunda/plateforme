'use client';
/**
 * Écran « Un souci d'affichage » : jamais d'écran blanc ni de texte anglais.
 * Utilisé par app/error.tsx (dans la mise en page) et app/global-error.tsx (sans elle : styles en ligne).
 */
const URGENCE = '06 52 35 89 60';
const URGENCE_TEL = 'tel:+33652358960';

const s = {
  main: { maxWidth: 520, margin: '0 auto', padding: 'calc(9vh + env(safe-area-inset-top)) 22px 48px', textAlign: 'center' as const, display: 'grid', gap: 18,
    fontFamily: '"Atkinson Next", "Atkinson Hyperlegible", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', fontSize: 17, lineHeight: 1.5, color: '#1E2633', background: '#FAF7F2' },
  logo: { width: 64, height: 64, borderRadius: 14, margin: '0 auto', background: '#F8F3EF' },
  h1: { fontFamily: 'Fraunces, "Iowan Old Style", Georgia, serif', fontWeight: 700, fontVariationSettings: '"SOFT" 60', fontSize: 29, lineHeight: 1.1, margin: 0, color: '#1B283B' },
  p: { margin: 0 },
  boutons: { display: 'grid', gap: 12, marginTop: 6 },
  plein: { font: 'inherit', fontWeight: 700, fontSize: 17, minHeight: 52, borderRadius: 999, border: '2px solid #1B283B', background: '#1B283B', color: '#F3EADF', cursor: 'pointer', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  contour: { fontWeight: 700, fontSize: 17, minHeight: 52, borderRadius: 999, border: '1.5px solid #CDBFAC', background: '#FFFFFF', color: '#1B283B', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  urgence: { marginTop: 10, padding: '14px 16px', borderRadius: 16, background: '#F6E1D9', color: '#1E2633', textDecoration: 'none', display: 'block', fontSize: 17 },
};

export default function EcranErreur({ reessayer }: { reessayer: () => void }) {
  return (
    <main style={s.main}>
      <img src="/img/monogramme-96.webp" alt="" width={64} height={64} style={s.logo} />
      <h1 style={s.h1}>Un souci d’affichage</h1>
      <p style={s.p}>Rien n’est perdu : ce que vous aviez enregistré est gardé. Touchez « Réessayer ». Si cela recommence, fermez puis rouvrez l’application.</p>
      <div style={s.boutons}>
        <button type="button" style={s.plein} onClick={reessayer}>Réessayer</button>
        <a style={s.contour} href="/espace">Revenir à mon espace</a>
        <a style={s.contour} href="/">Retour à l’accueil du site</a>
      </div>
      <a style={s.urgence} href={URGENCE_TEL}><b>Décès, hospitalisation</b> : appelez la maison au {URGENCE}, de jour comme de nuit.</a>
      <p style={{ ...s.p, fontSize: 15, color: '#5A606B' }}>L’équipe technique est prévenue automatiquement, sans votre nom.</p>
    </main>
  );
}
