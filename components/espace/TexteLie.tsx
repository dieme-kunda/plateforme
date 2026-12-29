'use client';
/**
 * Texte d'un message avec liens et numéros de téléphone cliquables (lot M, messagerie_defauts, audit I8).
 * Sécurité : seuls https:// et http:// (et « www. », complété en https://) deviennent des liens ; jamais javascript:,
 * data:, file: ni un lien qui cache un nom d'utilisateur (« https://banque.fr@autre.site »). Un site extérieur s'ouvre
 * dans un nouvel onglet avec rel="noopener noreferrer", et le domaine réel (punycode compris) est montré en clair :
 * « ↗ helloasso.com ». Aucune vignette d'aperçu (on n'appelle aucun site tiers). Numéros : formats français et
 * internationaux (06 12 34 56 78, +33 6…, +221 77…, 00221 77…), lien tel: fait uniquement de chiffres.
 */
import { Fragment } from 'react';
import { analyser } from '@/lib/telephone';

type Morceau = { t: 'texte'; v: string } | { t: 'lien'; v: string; href: string; domaine: string; interne: boolean } | { t: 'tel'; v: string; href: string };

const RE = /(https?:\/\/[^\s<>"'«»]+|www\.[^\s<>"'«»]+)|(\+?\d[\d .-]{7,18}\d)/gi;
const FIN = /[.,;:!?)\]}»’'"]+$/;   // ponctuation collée à la fin d'un lien : elle reste du texte

function origine(): string { return typeof window !== 'undefined' ? window.location.origin : 'https://diemekunda.com'; }

/** Lien sûr, ou null. */
export function lienSur(brut: string): { href: string; domaine: string; interne: boolean } | null {
  try {
    const u = new URL(/^www\./i.test(brut) ? `https://${brut}` : brut);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password || !u.hostname.includes('.')) return null;
    const interne = u.origin === origine();
    return { href: u.href, domaine: u.hostname.replace(/^www\./, ''), interne };
  } catch { return null; }
}

/** Numéro de téléphone plausible (9 à 15 chiffres, commence par + ou 0), ou null. */
export function telSur(brut: string): string | null {
  const chiffres = brut.replace(/\D/g, '');
  if (chiffres.length < 9 || chiffres.length > 15) return null;
  const t = brut.trim();
  // avec indicatif (+221 77…, 00221 77…) : lu pays par pays (le 0 de la Côte d'Ivoire est gardé, celui de « +33 (0)6 » retiré)
  if (t.startsWith('+') || /^00[1-9]/.test(t)) { const a = analyser(t); return a.e164 && a.etat !== 'invalide' ? a.e164 : null; }
  if (!t.startsWith('0') || chiffres.length !== 10) return null;   // 06 12 34 56 78 (France) → +33…, joignable aussi de l'étranger
  return analyser(chiffres, 'FR').e164;
}

export function decouper(texte: string): Morceau[] {
  const r: Morceau[] = [];
  let i = 0;
  for (const m of texte.matchAll(RE)) {
    let v = m[0]; const debut = m.index ?? 0;
    let fin = '';
    if (m[1]) { const f = v.match(FIN); if (f) { fin = f[0]; v = v.slice(0, -fin.length); } }
    const lien = m[1] ? lienSur(v) : null;
    const tel = !m[1] ? telSur(v) : null;
    if (!lien && !tel) continue;
    // un numéro collé à des lettres ou à d'autres chiffres (référence, IBAN, date) n'est pas un numéro
    if (tel) {
      const avant = texte[debut - 1] ?? ' ', apres = texte[debut + v.length] ?? ' ';
      if (/[\p{L}\d/]/u.test(avant) || /[\p{L}\d/]/u.test(apres)) continue;
    }
    if (debut > i) r.push({ t: 'texte', v: texte.slice(i, debut) });
    r.push(lien ? { t: 'lien', v, ...lien } : { t: 'tel', v, href: `tel:${tel}` });
    if (fin) r.push({ t: 'texte', v: fin });
    i = debut + m[0].length;
  }
  if (i < texte.length) r.push({ t: 'texte', v: texte.slice(i) });
  return r;
}

const court = (s: string) => (s.length > 64 ? `${s.slice(0, 40)}…${s.slice(-16)}` : s);

export function TexteLie({ texte }: { texte: string }) {
  return (
    <>
      {decouper(texte).map((m, k) => m.t === 'texte' ? <Fragment key={k}>{m.v}</Fragment>
        : m.t === 'tel' ? <a key={k} className="msg-lien" href={m.href}>{m.v}</a>
          : m.interne ? <a key={k} className="msg-lien" href={m.href}>{court(m.v)}</a>
            : <a key={k} className="msg-lien" href={m.href} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer"
                title={`Ouvre un autre site : ${m.domaine}`}>{court(m.v)}<span className="msg-lien-ext" aria-hidden="true"> ↗ {m.domaine}</span><span className="sr"> (ouvre un autre site : {m.domaine}, dans un nouvel onglet)</span></a>)}
    </>
  );
}
