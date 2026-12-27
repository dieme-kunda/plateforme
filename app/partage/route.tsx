// Aperçu de partage aux couleurs de Diémé Kunda (V9 correctifs, demande du président 27/12, 22 h 32) : quand une actualité
// ou une activité PUBLIQUE n'a pas de vraie photo, l'image de partage (WhatsApp, réseaux) est générée par le code :
// fond nuit, monogramme DK, titre en Fraunces, pôle et date. Typographique : ni photo, ni illustration.
// /partage?a=<slug d'actualité> ou /partage?e=<slug d'activité>. Jamais un contenu de démonstration (« Essai · »),
// jamais un contenu réservé aux membres : la lecture se fait sans session (lecturePublique, droits du visiteur).
import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { lecturePublique } from '@/lib/lecturePublique';
import { POLES } from '@/lib/donnees';

export const runtime = 'nodejs';
// (vérif V9) La route lit la requête : elle est dynamique, `revalidate` n'y fait rien. Le cache est donc réglé par
// l'en-tête : une heure au CDN (au lieu de l'« immutable, 1 an » par défaut de next/og), pour qu'un titre modifié ou un
// contenu retiré du public ne reste pas servi pendant des mois.
const CACHE = 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400';
const SLUG = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,159}$/u;

const essai = (t?: string | null) => /^\s*essai([^\p{L}]|$)/iu.test(t ?? '');
const dossier = path.join(process.cwd(), 'public', 'polices', 'og');

export async function GET(req: Request) {
  const u = new URL(req.url);
  const a = u.searchParams.get('a'); const e = u.searchParams.get('e');
  // Coût et abus bornés : une seule forme d'adresse (?a= ou ?e=, slug valide). Tout le reste, et tout contenu introuvable,
  // non public ou de démonstration, renvoie vers l'image fixe de la maison (aucune image générée pour un identifiant deviné).
  const generique = () => new Response(null, { status: 307, headers: { Location: new URL('/img/partage-maison-1200x630.jpg', u).toString(), 'Cache-Control': CACHE } });
  const cle = a ?? e;
  if (!cle || (a && e) || !SLUG.test(cle) || [...u.searchParams.keys()].length !== 1) return generique();
  let trouve = false;
  let titre = 'Diémé Kunda'; let pole: string | null = null; let date: string | null = null; let genre = 'Organisation familiale';
  try {
    const sb = lecturePublique();
    if (a) {
      const { data } = await sb.from('publications').select('titre,pole_id,publie_le').eq('slug', a).eq('publie', true).eq('public', true).maybeSingle();
      if (data && !essai(data.titre)) { trouve = true; titre = data.titre; pole = data.pole_id; genre = 'Actualité'; date = data.publie_le ? new Date(data.publie_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }) : null; }
    } else if (e) {
      const { data } = await sb.from('evenements').select('titre,pole_id,debut,lieu').eq('slug', e).eq('statut', 'publie').eq('public', true).maybeSingle();
      if (data && !essai(data.titre)) { trouve = true; titre = data.titre; pole = data.pole_id; genre = 'Activité'; date = [data.debut ? new Date(data.debut).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }) : null, data.lieu].filter(Boolean).join(' · ') || null; }
    }
  } catch { /* base injoignable : visuel générique de la maison */ }
  if (!trouve) return generique();
  const nomPole = pole ? (POLES.find((p) => p.id === pole)?.nom ?? '').split(/ & |, /)[0] : '';
  const [fraunces, atk7, atk4, mono] = await Promise.all([
    readFile(path.join(dossier, 'fraunces-650.ttf')), readFile(path.join(dossier, 'atkinson-700.ttf')), readFile(path.join(dossier, 'atkinson-400.ttf')), readFile(path.join(dossier, 'monogramme.png')),
  ]);
  const t = titre.length > 110 ? `${titre.slice(0, 107)}…` : titre;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#1B283B', color: '#F3EADF', fontFamily: 'Atkinson' }}>
        <div style={{ width: 18, height: '100%', background: '#A9824F', display: 'flex' }} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '64px 72px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
            <img src={`data:image/png;base64,${mono.toString('base64')}`} width={90} height={80} style={{ borderRadius: 18, background: '#F3EADF', padding: 6 }} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontFamily: 'Fraunces', fontSize: 40 }}>Diémé Kunda</span>
              <span style={{ fontSize: 26, color: '#D8C3A5', fontWeight: 700 }}>{[genre, nomPole && `Pôle ${nomPole}`].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
          <div style={{ display: 'flex', fontFamily: 'Fraunces', fontSize: t.length > 60 ? 58 : 72, lineHeight: 1.08, maxWidth: 1000 }}>{t}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', fontSize: 28 }}>
            <span style={{ color: '#D8C3A5', fontWeight: 700 }}>{date ?? ''}</span>
            <span style={{ color: '#F3EADF' }}>diemekunda.com</span>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { 'Cache-Control': CACHE }, fonts: [{ name: 'Fraunces', data: fraunces, weight: 600, style: 'normal' }, { name: 'Atkinson', data: atk7, weight: 700, style: 'normal' }, { name: 'Atkinson', data: atk4, weight: 400, style: 'normal' }] },
  );
}
