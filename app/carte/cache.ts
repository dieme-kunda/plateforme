// Mise en cache locale de la carte (fonctionne sans réseau) et service worker.
// Utilisé par /carte et par l'espace membre.

export type BilletCache = { slug: string; titre: string; debut: string; lieu?: string | null; code: string };
export type CarteCache = {
  prenom?: string | null; nom?: string | null; numero?: string | null;
  formule?: string | null; statut?: string | null; valide_jusquau?: string | null; jeton?: string | null;
  /** « Diémé Kunda · Assempoul Badji » (ma_lignee), écrit par l'espace. */
  lignee?: string | null;
  billets?: BilletCache[]; maj?: string;
};

const CLE = 'dk-carte';

export function lireCarte(): CarteCache | null {
  try {
    const t = localStorage.getItem(CLE);
    return t ? (JSON.parse(t) as CarteCache) : null;
  } catch { return null; }
}

export function ecrireCarte(c: CarteCache) {
  try {
    const avant = lireCarte() ?? {};
    localStorage.setItem(CLE, JSON.stringify({ ...avant, ...c, maj: new Date().toISOString() }));
  } catch { /* stockage indisponible (navigation privée) : tant pis */ }
}

export function effacerCarte() {
  try { localStorage.removeItem(CLE); } catch { /* rien */ }
}

/** Carte depuis une ligne de la table profils. */
export function carteDepuisProfil(p: Record<string, any>): CarteCache {
  return {
    prenom: p.prenom, nom: p.nom, numero: p.numero_membre, formule: p.formule,
    statut: p.statut, valide_jusquau: p.carte_valide_jusquau, jeton: p.carte_jeton,
  };
}

/** Enregistre le service worker qui garde /carte disponible hors ligne. */
export function enregistrerSW() {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production') return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* sans conséquence */ });
  } catch { /* rien */ }
}

/** Fichier .ics (ajout au calendrier) généré côté client. */
export function telechargerIcs(ev: { slug: string; titre: string; debut: string; fin?: string | null; lieu?: string | null; adresse?: string | null; description?: string | null }) {
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const echap = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const debut = new Date(ev.debut);
  const fin = ev.fin ? new Date(ev.fin) : new Date(debut.getTime() + 2 * 3600e3);
  const lignes = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dieme Kunda//Agenda//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${ev.slug}@dieme-kunda`,
    `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(debut)}`,
    `DTEND:${f(fin)}`,
    `SUMMARY:${echap(ev.titre)}`,
    ev.lieu || ev.adresse ? `LOCATION:${echap([ev.lieu, ev.adresse].filter(Boolean).join(', '))}` : '',
    ev.description ? `DESCRIPTION:${echap(ev.description)}` : '',
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:${echap(ev.titre)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean);
  const blob = new Blob([lignes.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${ev.slug}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
