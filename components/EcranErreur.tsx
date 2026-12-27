'use client';
/**
 * Écran « Un souci d'affichage » : jamais d'écran blanc ni de texte anglais.
 * Utilisé par app/error.tsx (dans la mise en page) et app/global-error.tsx (sans elle : styles en ligne).
 */
const URGENCE = '06 52 35 89 60';
const URGENCE_TEL = 'tel:+33652358960';

const s = {
  main: { maxWidth: 520, margin: '0 auto', padding: 'calc(9vh + env(safe-area-inset-top)) 22px 48px', textAlign: 'center' as const, display: 'grid', gap: 18,
    fontFamily: '"EB Garamond", Georgia, serif', fontSize: 20, lineHeight: 1.55, color: '#1F1F1F' },
  logo: { width: 64, height: 64, borderRadius: 14, margin: '0 auto', background: '#F8F3EF' },
  h1: { fontFamily: 'Fraunces, Georgia, serif', fontWeight: 900, fontSize: 34, lineHeight: 1.1, margin: 0, color: '#1B283B' },
  p: { margin: 0 },
  boutons: { display: 'grid', gap: 12, marginTop: 6 },
  plein: { font: '600 21px/1 "Barlow Condensed", "Arial Narrow", sans-serif', letterSpacing: '.04em', minHeight: 60, borderRadius: 999, border: '2px solid #1B283B', background: '#1B283B', color: '#F8F3EF', cursor: 'pointer', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  contour: { font: '600 20px/1 "Barlow Condensed", "Arial Narrow", sans-serif', letterSpacing: '.04em', minHeight: 56, borderRadius: 999, border: '2px solid #947352', background: 'transparent', color: '#1F1F1F', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  urgence: { marginTop: 10, padding: '14px 16px', borderRadius: 16, background: '#f4dcd8', color: '#1F1F1F', textDecoration: 'none', display: 'block', fontSize: 18 },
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
      <p style={{ ...s.p, fontSize: 17, color: '#45413c' }}>L’équipe technique est prévenue automatiquement, sans votre nom.</p>
    </main>
  );
}
