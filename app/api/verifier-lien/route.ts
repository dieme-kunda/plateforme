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

/** IPv4 publique ? (liste de refus des plages spéciales, RFC 6890) */
function ipv4Publique(ip: string): boolean {
  const o = ip.split('.').map(Number);
  if (o.length !== 4 || o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b, c] = o;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;   // « ce réseau », privé, boucle locale, multicast et réservé
  if (a === 100 && b >= 64 && b <= 127) return false;                // CGNAT
  if (a === 169 && b === 254) return false;                          // lien local, métadonnées
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;    // IETF, documentation
  if (a === 192 && b === 88 && c === 99) return false;               // relais 6to4
  if (a === 198 && (b === 18 || b === 19)) return false;             // tests de performance
  if (a === 198 && b === 51 && c === 100) return false;              // documentation
  if (a === 203 && b === 0 && c === 113) return false;               // documentation
  return true;
}

/** IPv6 développée en 8 groupes de 16 bits (accepte « :: » et une IPv4 en fin d'adresse), sinon null. */
function groupesIPv6(ip: string): number[] | null {
  let x = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const v4 = x.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const o = v4[2].split('.').map(Number);
    if (o.some((n) => n > 255)) return null;
    x = `${v4[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const moities = x.split('::');
  if (moities.length > 2) return null;
  const lire = (t: string) => (t ? t.split(':').map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN)) : []);
  const g = lire(moities[0]); const d = moities.length === 2 ? lire(moities[1]) : [];
  const manque = 8 - g.length - d.length;
  if (moities.length === 2 ? manque < 1 : manque !== 0) return null;
  const tout = [...g, ...Array(moities.length === 2 ? manque : 0).fill(0), ...d];
  return tout.length === 8 && tout.every((n) => Number.isInteger(n)) ? tout : null;
}

/** Adresse IP publique (IPv4 ou IPv6) ?
 *  IPv6 : seulement l'unicast global (2000::/3), hors documentation, Teredo et ORCHID ; une IPv4 « mappée » (::ffff:a.b.c.d,
 *  que l'analyseur d'URL réécrit en ::ffff:7f00:1) ou 6to4 (2002::/16) est jugée sur son IPv4. Tout le reste est refusé
 *  (boucle locale, ::/96, NAT64, ULA fc00::/7, lien local fe80::/10, site local fec0::/10, multicast). */
function ipPublique(ip: string): boolean {
  if (net.isIPv4(ip)) return ipv4Publique(ip);
  if (!net.isIPv6(ip)) return false;
  const g = groupesIPv6(ip);
  if (!g) return false;
  const v4 = (h: number, l: number) => `${h >> 8}.${h & 255}.${l >> 8}.${l & 255}`;
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return ipv4Publique(v4(g[6], g[7]));   // ::ffff:0:0/96
  if (g[0] === 0x2002) return ipv4Publique(v4(g[1], g[2]));                                          // 6to4
  if ((g[0] & 0xe000) !== 0x2000) return false;                                                      // hors 2000::/3
  if (g[0] === 0x2001 && (g[1] === 0x0db8 || g[1] === 0 || (g[1] & 0xfff0) === 0x0010 || (g[1] & 0xfff0) === 0x0020)) return false; // doc, Teredo, ORCHID
  if (g[0] === 0x3fff && g[1] < 0x1000) return false;                                                // documentation (3fff::/20)
  return true;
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
    // `timeout` ne mesure que l'inactivité du socket : un serveur qui envoie ses en-têtes au compte-gouttes le contournerait.
    // Ce minuteur borne la durée TOTALE de chaque requête.
    const minuteur = setTimeout(() => r.destroy(Object.assign(new Error('délai'), { code: 'DELAI' })), DELAI);
    r.on('timeout', () => { r.destroy(Object.assign(new Error('délai'), { code: 'DELAI' })); });
    r.on('error', (e) => { clearTimeout(minuteur); ko(e); });
    r.on('response', () => clearTimeout(minuteur));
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
  const limite = Date.now() + 15000;   // budget total de la vérification, toutes redirections comprises
  try {
    for (let saut = 0; saut <= 5; saut++) {
      if (Date.now() > limite) return reponse({ etat: 'injoignable', message: 'Le site ne répond pas (délai dépassé).' });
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
