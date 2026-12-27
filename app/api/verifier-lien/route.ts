// Vérifier un lien avant de publier (V9 correctifs, 27/12) : HEAD puis GET si besoin, délai court, redirections suivies
// une à une (5 au plus). Réservé aux comptes de l'équipe (mes_acces().equipe ou gouvernement).
// Anti-SSRF : seulement http et https, ports 80 et 443, aucun identifiant dans l'adresse, et CHAQUE adresse IP résolue
// (à chaque saut, au moment même de la connexion, via `lookup`) doit être publique : jamais localhost, réseau privé,
// lien local, plage réservée ni adresse de métadonnées.
import { NextResponse } from 'next/server';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { createClient } from '@/lib/supabase/server';
import type { ResultatLien } from '@/lib/liens';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DELAI = 6000;
const reponse = (r: ResultatLien, status = 200) => NextResponse.json(r, { status, headers: { 'Cache-Control': 'no-store' } });

/** Adresse IP publique (IPv4 ou IPv6) ? */
function ipPublique(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;       // CGNAT
    if (a === 169 && b === 254) return false;                  // lien local, métadonnées
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || (b === 0 && ip.startsWith('192.0.0.')) || (b === 0 && ip.startsWith('192.0.2.')))) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    const m = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return ipPublique(m[1]);
    if (x === '::' || x === '::1') return false;
    if (/^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || x.startsWith('2001:db8') || x.startsWith('64:ff9b')) return false;
    return true;
  }
  return false;
}

function verifierAdresse(brut: string): URL | string {
  let u: URL;
  try { u = new URL(brut.trim()); } catch { return 'Ce n’est pas une adresse web.'; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Seules les adresses http:// et https:// se vérifient.';
  if (u.username || u.password) return 'Une adresse avec identifiant n’est pas vérifiée.';
  if (u.port && !['80', '443'].includes(u.port)) return 'Seuls les ports web habituels (80, 443) sont vérifiés.';
  const h = u.hostname.replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !net.isIP(h)) return 'Cette adresse n’est pas publique.';
  if (net.isIP(h) && !ipPublique(h)) return 'Cette adresse n’est pas publique.';
  return u;
}

/** Résolution contrôlée : refuse toute adresse non publique (empêche aussi le « DNS rebinding »). */
const lookupSur: net.LookupFunction = (hote, options, cb) => {
  dns.lookup(hote, { all: true }, (err, adresses) => {
    if (err) return (cb as any)(err);
    const liste = (adresses as dns.LookupAddress[]) ?? [];
    const pub = liste.filter((a) => ipPublique(a.address));
    if (!pub.length || pub.length !== liste.length) return (cb as any)(Object.assign(new Error('adresse non publique'), { code: 'NON_PUBLIC' }));
    if ((options as any)?.all) return (cb as any)(null, pub);
    return (cb as any)(null, pub[0].address, pub[0].family);
  });
};

function requete(u: URL, methode: 'HEAD' | 'GET'): Promise<{ code: number; lieu?: string }> {
  return new Promise((ok, ko) => {
    const mod = u.protocol === 'https:' ? https : http;
    const r = mod.request(u, { method: methode, lookup: lookupSur, timeout: DELAI, headers: { 'User-Agent': 'DiemeKunda-VerifLien/1.0', Accept: 'text/html,*/*' } }, (res) => {
      ok({ code: res.statusCode ?? 0, lieu: typeof res.headers.location === 'string' ? res.headers.location : undefined });
      res.destroy();
    });
    r.on('timeout', () => { r.destroy(Object.assign(new Error('délai'), { code: 'DELAI' })); });
    r.on('error', ko);
    r.end();
  });
}

export async function POST(req: Request) {
  const sb = await createClient();
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return reponse({ etat: 'refuse', message: 'Reconnectez-vous, puis réessayez.' }, 401);
  const { data: acces } = await sb.rpc('mes_acces');
  const a = (acces ?? {}) as { equipe?: boolean; gouvernement?: boolean; admin?: boolean };
  if (!a.equipe && !a.gouvernement && !a.admin) return reponse({ etat: 'refuse', message: 'Réservé à l’équipe.' }, 403);

  const { lien } = (await req.json().catch(() => ({}))) as { lien?: string };
  if (!lien || lien.length > 2000) return reponse({ etat: 'refuse', message: 'Adresse manquante.' }, 400);
  let cible = verifierAdresse(lien);
  if (typeof cible === 'string') return reponse({ etat: 'refuse', message: cible });
  const depart = cible.toString();
  try {
    for (let saut = 0; saut <= 5; saut++) {
      let r = await requete(cible, 'HEAD');
      if (r.code === 405 || r.code === 403 || r.code === 501 || r.code === 0) r = await requete(cible, 'GET');
      if (r.code >= 300 && r.code < 400 && r.lieu) {
        const suivante = verifierAdresse(new URL(r.lieu, cible).toString());
        if (typeof suivante === 'string') return reponse({ etat: 'refuse', message: `Le lien redirige vers une adresse non vérifiable (${suivante})` });
        cible = suivante;
        continue;
      }
      const finale = cible.toString();
      const change = finale.replace(/\/$/, '') !== depart.replace(/\/$/, '');
      if (r.code >= 200 && r.code < 300) return reponse(change
        ? { etat: 'redirige', code: r.code, adresse: finale, message: `Le lien fonctionne, mais il mène à une autre adresse : ${finale}` }
        : { etat: 'ok', code: r.code, adresse: finale, message: 'Le lien fonctionne.' });
      return reponse({ etat: 'erreur', code: r.code, adresse: finale, message: r.code === 404 || r.code === 410 ? `Page introuvable (erreur ${r.code}) : le lien est mort.` : `Le site répond par une erreur (${r.code}).` });
    }
    return reponse({ etat: 'erreur', message: 'Trop de redirections : le lien tourne en rond.' });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'NON_PUBLIC') return reponse({ etat: 'refuse', message: 'Cette adresse n’est pas publique : elle n’est pas vérifiée.' });
    return reponse({ etat: 'injoignable', message: code === 'DELAI' ? 'Le site ne répond pas (délai dépassé).' : code === 'ENOTFOUND' ? 'Ce site n’existe pas (nom introuvable).' : 'Le site ne répond pas.' });
  }
}
