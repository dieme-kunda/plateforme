'use client';
// Activités des pôles — outils partagés : types d'activité, couleur du pôle (contraste AA), prix, dates, partage,
// photo (compression côté client) et carte « comme la verra la famille » (back-office, espace membre, site public).
import { AfficheCadre, afficheValidee } from '@/components/affiches/Affiche';
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, fmtDate, fmtHeure, heureCourte, heureLisible } from '@/lib/donnees';
import './activites.css';
import { pctEconomie } from '@/lib/remise';

export type R = Record<string, any>;
export type TypeActivite = 'evenement' | 'sortie' | 'cours' | 'atelier' | 'reunion';

// Pictogrammes au trait (aucun personnage)
const PICTOS: Record<string, string> = {
  evenement: '<path d="M4 20h16"/><path d="M6 20V9l6-5 6 5v11"/><path d="M10 20v-5h4v5"/><path d="M12 4V2"/>',
  sortie: '<path d="M3 20h18"/><path d="M5 20V10h14v10"/><path d="M3 10l9-6 9 6"/><path d="M8 13v4M12 13v4M16 13v4"/>',
  cours: '<path d="M3 6l9-3 9 3-9 3z"/><path d="M7 8v5c0 1.5 2.2 3 5 3s5-1.5 5-3V8"/><path d="M21 6v6"/>',
  atelier: '<path d="M14 4l6 6-9 9H5v-6z"/><path d="M12 6l6 6"/>',
  reunion: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M7 8V6M12 8V5M17 8V6M7 16v2M12 16v3M17 16v2"/>',
  photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  lieu: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  horloge: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  public: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  places: '<path d="M4 18v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6"/><path d="M4 14h16M6 18v2M18 18v2"/>',
  visio: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
  sac: '<path d="M6 8h12l1 12H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  cloche: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  euro: '<path d="M17 6.5A7 7 0 1 0 17 17.5"/><path d="M4 10h9M4 14h9"/>',
};
export function Picto({ n, taille = 26, className }: { n: string; taille?: number; className?: string }) {
  return <svg className={`act-picto ${className ?? ''}`} width={taille} height={taille} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: PICTOS[n] ?? '' }} />;
}

export const TYPES: [TypeActivite, string, string][] = [
  ['sortie', 'Sortie', 'Musée, visite, journée au parc…'],
  ['cours', 'Cours', 'Une ou plusieurs séances, sur place ou en ligne.'],
  ['atelier', 'Atelier', 'On apprend en faisant, en petit groupe.'],
  ['evenement', 'Événement', 'Fête, rencontre, célébration.'],
  ['reunion', 'Réunion', 'Rencontre d’information ou de travail.'],
];
export const libType = (t?: string | null) => TYPES.find(([k]) => k === t)?.[1] ?? 'Événement';

/* ---------------------------------------------------------------- Couleur du pôle (texte blanc ≥ 4,5:1) */
const COULEURS_DEFAUT: Record<string, string> = {
  juridique: '#2E4A7D', finances: '#7A5D40', solidarite: '#A3473A', culture: '#8A6A1F',
  education: '#2F6B5A', communication: '#5B4A86', entrepreneuriat: '#9A5B2B', village: '#4E6B2F',
};
const NAVY = '#1B283B';
function rgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]; if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const hexDe = ([r, g, b]: number[]) => `#${[r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('')}`;
function luminance([r, g, b]: number[]) {
  const c = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export const contrasteBlanc = (hex: string) => { const c = rgb(hex); return c ? 1.05 / (luminance(c) + 0.05) : 1; };
/** Couleur sûre pour du texte blanc : assombrie jusqu'au contraste AA (4,5:1, marge 4,6). */
export function couleurSure(hex?: string | null): string {
  let c = rgb(hex ?? '') ?? rgb(NAVY)!;
  for (let i = 0; i < 30 && 1.05 / (luminance(c) + 0.05) < 4.6; i++) c = c.map((x) => x * 0.92) as [number, number, number];
  return hexDe(c);
}
/** Teinte claire (fond) : mélange avec la crème. */
export function teinteClaire(hex: string, part = 0.12) {
  const c = rgb(hex) ?? rgb(NAVY)!; const f = rgb('#FFFDFA')!;
  return hexDe(c.map((x, i) => x * part + f[i] * (1 - part)));
}
export const couleurDuPole = (p?: R | null, id?: string | null) => couleurSure(p?.couleur || (id ? COULEURS_DEFAUT[id] : null) || NAVY);
/** Variables CSS : --pole (texte blanc AA dessus), --pole-clair (fond doux). */
export function stylePole(couleur?: string | null): CSSProperties {
  const c = couleurSure(couleur || NAVY);
  return { ['--pole' as any]: c, ['--pole-clair' as any]: teinteClaire(c), ['--pole-trait' as any]: teinteClaire(c, 0.35) };
}

export type PoleInfo = { id: string; nom: string; couleur: string };
/** Pôles avec leur couleur (lecture publique). */
export function usePolesCouleurs() {
  const sb = createClient();
  const [l, setL] = useState<PoleInfo[]>(POLES.map((p) => ({ id: p.id, nom: p.nom, couleur: couleurSure(COULEURS_DEFAUT[p.id]) })));
  useEffect(() => {
    sb.from('poles').select('id,nom,couleur,ordre').eq('actif', true).order('ordre').then(({ data }) => {
      if (data?.length) setL((data as R[]).map((p) => ({ id: p.id, nom: p.nom, couleur: couleurDuPole(p, p.id) })));
    });
  }, [sb]);
  return l;
}
/** Nom court du pôle pour les pastilles (« Éducation & Jeunesse » → « Éducation & Jeunesse », sans le reste après une virgule). */
export const nomCourt = (nom?: string) => (nom ?? '').split(',')[0];

/* ---------------------------------------------------------------- Période d'essai
   Sur une activité « Démo », l'inscription est un essai (v9_demo_inscriptions_essai.sql) : même parcours, rien à payer,
   aucune place réelle prise, effacée par la base à la fin de la période d'essai. */
export const MENTION_ESSAI = 'Ceci est un essai : rien à payer, l’inscription sera effacée à la fin de la période d’essai.';

/* ---------------------------------------------------------------- Prix */
export const euros = (n: number) => `${Number(n).toFixed(Number(n) % 1 ? 2 : 0).replace('.', ',')} €`;
/** Prix d'une activité : plein (carte), réduit (cotisant) ; null = entrée libre. Même règle que inscrire_activite(). */
export function prixDe(e: R, cotisant: boolean) {
  if (e.prix_carte == null || e.prix_carte === '') return null;
  const plein = Number(e.prix_carte);
  const reduit = e.prix_cotisant != null && e.prix_cotisant !== '' ? Number(e.prix_cotisant) : plein;
  return { plein, reduit, mien: cotisant ? reduit : plein };
}

/* ---------------------------------------------------------------- Dates */
export const seancesDe = (e: R): string[] => (Array.isArray(e.seances) ? e.seances.filter((s: any) => typeof s === 'string' && s) : []);
/** Toutes les dates de l'activité (début + séances), triées. */
export function datesDe(e: R): string[] {
  const l = [e.debut, ...seancesDe(e)].filter(Boolean) as string[];
  return Array.from(new Set(l)).sort((a, b) => +new Date(a) - +new Date(b));
}
/** Dernier moment de l'activité (pour classer « à venir » / « passées »). */
export function finDe(e: R): number {
  const d = datesDe(e);
  const dernier = d.length ? +new Date(d[d.length - 1]) : 0;
  return Math.max(dernier, e.fin ? +new Date(e.fin) : 0);
}
export const aVenir = (e: R) => finDe(e) >= Date.now() - 12 * 3600e3;
/** Prochaine date à venir (cours en plusieurs séances). */
export function prochaineDate(e: R): string {
  const d = datesDe(e); const lim = Date.now() - 3 * 3600e3;
  return d.find((x) => +new Date(x) >= lim) ?? d[d.length - 1] ?? e.debut;
}
export const dateLongue = (iso: string) => `${fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })} à ${heureCourte(iso)}`;
/** Pour les membres : « dimanche 17 janvier à 12 h (heure de Paris) » ; avec chezVous, « · 11 h chez vous » hors de l'heure de Paris. */
export const dateLongueParis = (iso: string, chezVous = false) => `${fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })} à ${heureLisible(iso, chezVous)}`;
/** Pour WhatsApp (lu aussi au pays) : « … à 20 h, heure de Paris (19 h à Dakar) ». */
export const dateLongueWa = (iso: string) => {
  const paris = heureCourte(iso), dakar = heureCourte(iso, 'Africa/Dakar');
  return `${fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })} à ${paris}, heure de Paris${dakar !== paris ? ` (${dakar} à Dakar)` : ''}`;
};
/** Vrai une fois l'écran monté sur le téléphone : évite d'afficher « chez vous » au rendu serveur (fuseau du serveur). */
export function useChezVous() { const [m, setM] = useState(false); useEffect(() => setM(true), []); return m; }
export const dateCourte = (iso: string) => fmtDate(iso, { weekday: 'short', day: 'numeric', month: 'short' });

/* « datetime-local » ↔ ISO, TOUJOURS en heure de Paris, quel que soit le fuseau du téléphone (diaspora B1).
   Un responsable à Dakar ou à Toronto qui tape « 20:00 » enregistre 20 h à Paris, nuits de changement d'heure comprises. */
const FP = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const decalageParis = (d: Date) => {
  const p = Object.fromEntries(FP.formatToParts(d).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(d.getTime() / 1000) * 1000;
};
export const versLocal = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(+d)) return '';
  return new Date(d.getTime() + decalageParis(d)).toISOString().slice(0, 16);
};
export const versIso = (local?: string | null) => {
  if (!local) return null;
  const brut = Date.parse(`${local.slice(0, 16)}:00Z`); if (isNaN(brut)) return null;
  let t = brut - decalageParis(new Date(brut)); t = brut - decalageParis(new Date(t));
  return new Date(t).toISOString();
};
/** Même heure (de Paris), n jours plus tard, sur la valeur d'un champ « datetime-local ». */
export const localPlusJours = (local: string, n: number) => {
  const [j, h = '00:00'] = local.split('T'); const d = new Date(`${j}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n);
  return `${d.toISOString().slice(0, 10)}T${h.slice(0, 5)}`;
};

export function publicDe(e: R): string {
  const ages = e.age_min != null && e.age_max != null ? `de ${e.age_min} à ${e.age_max} ans`
    : e.age_min != null ? `à partir de ${e.age_min} ans` : e.age_max != null ? `jusqu’à ${e.age_max} ans` : '';
  return [e.public_cible, ages].filter(Boolean).join(', ');
}

/* ---------------------------------------------------------------- Partage */
const origine = () => 'https://diemekunda.com';
/** Lien d'invitation : ouvre l'agenda de l'espace sur l'activité (passe par la connexion si besoin). */
export const lienInvitation = (e: R) => `${origine()}/activites/${encodeURIComponent(e.slug ?? '')}`;
export function texteWhatsApp(e: R, pole?: string) {
  const px = prixDe(e, false);
  const prix = px ? (px.reduit < px.plein ? `${euros(px.plein)} (cotisants et seniors : ${euros(px.reduit)}, −${pctEconomie(px.plein, px.reduit)} %)` : euros(px.plein)) : (e.tarif || 'Entrée libre');
  const d = datesDe(e);
  return [
    `*${e.titre}*`,
    pole ? `Pôle ${pole}` : '',
    e.accroche || '',
    '',
    d.length > 1 ? `${d.length} séances, la première le ${dateLongueWa(d[0])}` : e.debut ? `Le ${dateLongueWa(e.debut)}` : '',
    (e.en_ligne || e.lien_visio) && !e.lieu ? 'En ligne' : [e.lieu, e.adresse].filter(Boolean).join(', '),
    publicDe(e) ? `Pour : ${publicDe(e)}` : '',
    `Prix : ${prix}`,
    e.capacite ? `${e.capacite} places` : '',
    '',
    `Inscription en un toucher depuis votre espace : ${lienInvitation(e)}`,
    '',
    '— Diémé Kunda',
  ].filter((l, i, t) => l !== '' || (t[i - 1] ?? '') !== '').join('\n');
}
export const lienWhatsApp = (texte: string) => `https://wa.me/?text=${encodeURIComponent(texte)}`;

/* ---------------------------------------------------------------- Photo : compression côté client puis dépôt dans « medias » */
export async function preparerPhoto(f: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error('Choisissez une photo (JPEG, PNG ou WebP).');
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Photo illisible.')); i.src = url; });
    const max = 1600;
    if (img.naturalWidth <= max && f.size <= 4.5 * 1024 * 1024) return f;
    const k = Math.min(1, max / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.84));
    if (!b) throw new Error('Impossible de préparer la photo.');
    if (b.size > 5 * 1024 * 1024) throw new Error('La photo reste trop lourde (5 Mo au plus).');
    return b;
  } finally { URL.revokeObjectURL(url); }
}
export async function deposerPhoto(f: File, pole?: string | null): Promise<string> {
  const sb = createClient();
  const blob = await preparerPhoto(f);
  const type = blob.type || f.type;
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const chemin = `${pole || 'gouvernement'}/${id}.${ext}`;
  const { error } = await sb.storage.from('medias').upload(chemin, blob, { contentType: type, upsert: false, cacheControl: '31536000' });
  if (error) throw new Error(/row-level|policy|unauthorized|403/i.test(error.message) ? 'Vous n’avez pas le droit de déposer une photo ici.' : error.message);
  return sb.storage.from('medias').getPublicUrl(chemin).data.publicUrl;
}

/* ---------------------------------------------------------------- Carte d'activité (vue famille) */
export function CarteActivite({ e, pole, cotisant, children, compacte, id, statut, restantes }: {
  e: R; pole?: PoleInfo | null; cotisant?: boolean; children?: ReactNode; compacte?: boolean; id?: string; statut?: ReactNode;
  /** places_restantes() : nombre, null (sans limite) ou undefined (pas encore connu) */
  restantes?: number | null;
}) {
  const coul = pole?.couleur ?? couleurSure(NAVY);
  const d = datesDe(e);
  const px = prixDe(e, !!cotisant);
  const pub = publicDe(e);
  const annulee = e.statut === 'annule';
  const enLigne = !!(e.en_ligne || e.lien_visio) && !e.lieu;
  return (
    <article className={`act-carte${compacte ? ' compacte' : ''}${annulee ? ' annulee' : ''}`} style={stylePole(coul)} id={id}>
      <div className="act-carte-visuel">
        {afficheValidee(e) ? <AfficheCadre e={e as any} /> : e.photo_url ? <img src={e.photo_url} alt="" loading="lazy" /> : <div className="act-carte-sans"><Picto n={e.type || 'evenement'} taille={64} /></div>}
        <div className="act-carte-pastilles">
          {pole && <span className="act-pastille-pole">{nomCourt(pole.nom)}</span>}
          <span className="act-pastille-type"><Picto n={e.type || 'evenement'} taille={20} />{libType(e.type)}</span>
          {e.format && e.format !== 'sur_place' && <span className="act-pastille-type">{e.format === 'visio' ? 'En visio' : 'Sur place + visio'}</span>}
        </div>
        {statut}
      </div>
      <div className="act-carte-corps">
        <p className="act-carte-quand"><Picto n="horloge" taille={22} />
          {d.length ? (d.length > 1 ? `${d.length} séances · dès le ${dateLongue(d[0])}` : `${dateLongue(d[0])}${e.fin ? ` – ${heureCourte(e.fin)}` : ''} (heure de Paris)`) : 'Date à préciser'}</p>
        {e.demo && <span className="etq-demo">Démo</span>}
        <h3>{e.titre || 'Titre de l’activité'}</h3>
        {annulee && <p className="act-annulee-msg">Cette activité est annulée.</p>}
        {e.accroche && <p className="act-carte-accroche">{e.accroche}</p>}
        {!compacte && e.description && <p className="act-carte-desc">{e.description}</p>}
        {d.length > 1 && !compacte && (
          <ul className="act-seances" aria-label="Les séances">{d.map((x) => <li key={x}>{dateCourte(x)} · {fmtHeure(x)}</li>)}</ul>
        )}
        <ul className="act-infos">
          {(e.lieu || e.adresse || enLigne) && <li><Picto n={enLigne ? 'visio' : 'lieu'} taille={22} /><span>{enLigne ? 'En ligne (le lien est donné aux inscrits)' : [e.lieu, e.adresse].filter(Boolean).join(', ')}</span></li>}
          {pub && <li><Picto n="public" taille={22} /><span>Pour : {pub}</span></li>}
          {/* Une démo : ni le vrai prix ni « réservé aux porteurs de la carte » (l'essai est ouvert aux membres, sans rien payer) */}
          {e.capacite && !e.demo ? <li className={restantes === 0 ? 'act-complet' : undefined}><Picto n="places" taille={22} /><span>{textePlaces(e, restantes)}{e.reserve_porteurs ? ' · réservé aux porteurs de la carte' : ''}</span></li>
            : e.reserve_porteurs && !e.demo ? <li><Picto n="places" taille={22} /><span>Réservé aux porteurs de la carte</span></li> : null}
        </ul>
        <div className="act-prix">
          {e.demo ? <span className="pastille att">Essai : rien à payer</span> : px ? (<>
            <b>{euros(px.mien)}</b>
            {cotisant && px.reduit < px.plein && <><s>{euros(px.plein)}</s><span className="pastille ok">Prix cotisant ou senior</span></>}
            {!cotisant && px.reduit < px.plein && <span className="muted">Cotisant ou senior : {euros(px.reduit)}</span>}
          </>) : <b>{e.tarif || 'Entrée libre'}</b>}
        </div>
        {children}
      </div>
    </article>
  );
}

/** « X places restantes » / « Complet » (places_restantes en base ; à défaut, la capacité). */
export function textePlaces(e: R, restantes?: number | null): string {
  if (!e.capacite) return '';
  if (restantes === undefined || restantes === null) return `${e.capacite} places`;
  if (restantes <= 0) return 'Complet';
  return `${restantes} place${restantes > 1 ? 's' : ''} restante${restantes > 1 ? 's' : ''} sur ${e.capacite}`;
}
/** Places restantes des activités à capacité limitée (rpc places_restantes, lisible de tous). */
export function usePlacesRestantes(evs: R[] | null | undefined) {
  const sb = createClient();
  const [m, setM] = useState<Record<string, number | null>>({});
  const ids = (evs ?? []).filter((e) => e.capacite).map((e) => e.id as string);
  const cle = ids.join(',');
  const recharger = useCallback(async () => {
    if (!cle) return;
    const r = await Promise.all(cle.split(',').map(async (id) => {
      const { data, error } = await sb.rpc('places_restantes', { p_evenement: id });
      return [id, error || data === undefined ? undefined : (data as number | null)] as const;
    }));
    setM((x) => { const n = { ...x }; r.forEach(([id, v]) => { if (v !== undefined) n[id] = v; }); return n; });
  }, [sb, cle]);
  useEffect(() => { recharger(); }, [recharger]);
  return [m, recharger] as const;
}
/** Lien visio et infos pratiques : réservés aux organisateurs et aux inscrits (rpc infos_activite, null sinon). */
export async function infosActivite(id: string): Promise<{ infos_participants: string | null; lien_visio: string | null } | null> {
  const { data, error } = await createClient().rpc('infos_activite', { p_evenement: id });
  if (error || !data) return null;
  const d = (Array.isArray(data) ? data[0] : data) as R | null;
  return d ? { infos_participants: d.infos_participants ?? null, lien_visio: d.lien_visio ?? null } : null;
}

/** Colonnes lisibles d'un événement (le lien visio et les infos pratiques passent par infos_activite) */
export const COLS_EV = 'id,slug,titre,accroche,description,lieu,adresse,debut,fin,capacite,tarif,prix_carte,prix_cotisant,reserve_porteurs,public,inscriptions_ouvertes,created_at,pole_id,type,statut,photo_url,lien_paiement,rendez_vous,a_apporter,seances,public_cible,age_min,age_max,organisateur_id,cree_par,updated_at,en_ligne,a_la_une,format,affiche,affiche_statut';
