'use client';
/**
 * Pièces jointes entre membres (lot L14) : photos, vidéos courtes (60 s), documents PDF ; 15 Mo par fichier.
 * Bouton « + » à gauche de la saisie : Photo ou vidéo, Prendre une photo, Document PDF ; aperçu avec légende ;
 * photos réduites sur l'appareil (1600 px, JPEG) ; miniature de la vidéo faite sur l'appareil ;
 * rangement privé « pieces_messages », liens signés de 5 minutes, réservés aux participants (règles de la base).
 * Bulles : miniature, vue plein écran avec « Télécharger » ; « Médias et documents » d'une conversation.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { duree, dureeLue, lienSigne, taille } from './messagerie';
import { Picto, type R } from './base';

export const PIECE_MAX = 15 * 1024 * 1024;
export const VIDEO_MAX_S = 60;
const IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const VIDEOS = ['video/mp4', 'video/webm', 'video/quicktime'];

export type Brouillon = { genre: 'photo' | 'video' | 'document'; fichier: Blob; type: string; ext: string; nom?: string;
  url: string; mini?: Blob | null; largeur?: number; hauteur?: number; ms?: number; taille: number };

/* ---------------------------------------------------------------- Préparer un fichier choisi */
async function reduirePhoto(f: File): Promise<{ blob: Blob; l: number; h: number }> {
  let src: CanvasImageSource; let l: number; let h: number;
  try {
    const bm = await createImageBitmap(f, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    src = bm; l = bm.width; h = bm.height;
  } catch {
    const img = new Image(); img.decoding = 'async'; img.src = URL.createObjectURL(f);
    await img.decode(); src = img; l = img.naturalWidth; h = img.naturalHeight;
  }
  const k = Math.min(1, 1600 / Math.max(l, h));
  const c = document.createElement('canvas'); c.width = Math.round(l * k); c.height = Math.round(h * k);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  const blob: Blob = await new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('photo'))), 'image/jpeg', 0.82));
  return { blob, l: c.width, h: c.height };
}
async function lireVideo(f: File): Promise<{ ms: number; l: number; h: number; mini: Blob | null }> {
  const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(f);
  await new Promise<void>((ok, ko) => { v.onloadedmetadata = () => ok(); v.onerror = () => ko(new Error('video')); });
  const ms = Math.round((Number.isFinite(v.duration) ? v.duration : 0) * 1000);
  let mini: Blob | null = null;
  try {
    v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    await new Promise<void>((ok) => { v.onseeked = () => ok(); setTimeout(ok, 2500); });
    const k = Math.min(1, 480 / Math.max(v.videoWidth || 1, v.videoHeight || 1));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round((v.videoWidth || 320) * k)); c.height = Math.max(1, Math.round((v.videoHeight || 240) * k));
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    mini = await new Promise((ok) => c.toBlob((b) => ok(b), 'image/jpeg', 0.7));
  } catch { mini = null; }
  return { ms, l: v.videoWidth, h: v.videoHeight, mini };
}
export async function preparer(f: File, genre: 'media' | 'document'): Promise<Brouillon | string> {
  if (genre === 'document' || f.type === 'application/pdf') {
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return 'Seuls les documents PDF passent. Enregistrez le document en PDF, puis réessayez.';
    if (f.size > PIECE_MAX) return `Ce document pèse ${taille(f.size)} : 15 Mo au plus.`;
    return { genre: 'document', fichier: f, type: 'application/pdf', ext: 'pdf', nom: f.name.replace(/[\\/]/g, '').slice(0, 120) || 'document.pdf', url: URL.createObjectURL(f), taille: f.size };
  }
  if (IMAGES.includes(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) {
    try {
      const { blob, l, h } = await reduirePhoto(f);
      if (blob.size > PIECE_MAX) return 'Cette photo est trop lourde, même réduite (15 Mo au plus).';
      return { genre: 'photo', fichier: blob, type: 'image/jpeg', ext: 'jpg', url: URL.createObjectURL(blob), largeur: l, hauteur: h, taille: blob.size };
    } catch { return 'Ce téléphone ne sait pas ouvrir cette photo. Choisissez-en une autre, ou faites une capture d’écran.'; }
  }
  if (VIDEOS.includes(f.type) || /\.(mp4|webm|mov)$/i.test(f.name)) {
    if (f.size > PIECE_MAX) return `Cette vidéo pèse ${taille(f.size)} : 15 Mo au plus. Raccourcissez-la dans la galerie du téléphone.`;
    try {
      const v = await lireVideo(f);
      if (v.ms > VIDEO_MAX_S * 1000 + 500) return `Cette vidéo dure ${duree(v.ms)} : 60 secondes au plus. Raccourcissez-la dans la galerie du téléphone.`;
      const type = f.type === 'video/quicktime' || /\.mov$/i.test(f.name) ? 'video/quicktime' : f.type === 'video/webm' ? 'video/webm' : 'video/mp4';
      return { genre: 'video', fichier: f, type, ext: type === 'video/quicktime' ? 'mov' : type === 'video/webm' ? 'webm' : 'mp4', url: URL.createObjectURL(f),
        mini: v.mini, largeur: v.l || undefined, hauteur: v.h || undefined, ms: v.ms, taille: f.size };
    } catch { return 'Ce téléphone ne sait pas lire cette vidéo. Choisissez-en une autre.'; }
  }
  return 'Ce type de fichier ne passe pas : photos, vidéos de 60 secondes ou documents PDF.';
}

/* ---------------------------------------------------------------- Feuille « + » (choix) */
export function MenuPieces({ fermer, choisi }: { fermer: () => void; choisi: (f: File, genre: 'media' | 'document') => void }) {
  const media = useRef<HTMLInputElement>(null), photo = useRef<HTMLInputElement>(null), doc = useRef<HTMLInputElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc); return () => { removeEventListener('keydown', esc); avant?.focus?.(); };
  }, [fermer]);
  const pris = (g: 'media' | 'document') => (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choisi(f, g); };
  return createPortal(
    <>
      <div className="msg-voile" onClick={fermer} />
      <div className="msg-feuille pj-menu" role="dialog" aria-modal="true" aria-label="Joindre" ref={ref}>
        <p className="msg-feuille-t">Joindre</p>
        <div className="pj-choix">
          <button type="button" onClick={() => media.current?.click()}><span className="pj-rond"><Picto n="photo" /></span><span><b>Photo ou vidéo</b><small>Vidéo de 60 secondes au plus</small></span></button>
          <button type="button" onClick={() => photo.current?.click()}><span className="pj-rond"><Picto n="scan" /></span><span><b>Prendre une photo</b><small>Avec l’appareil photo</small></span></button>
          <button type="button" onClick={() => doc.current?.click()}><span className="pj-rond"><Picto n="doc" /></span><span><b>Document PDF</b><small>15 Mo au plus</small></span></button>
        </div>
        <p className="pj-note">Jamais de RIB, de carte Vitale ni de mot de passe : la maison ne les fait pas circuler.</p>
        <div className="msg-feuille-actions"><button type="button" className="o" onClick={fermer}>Fermer</button></div>
        <input ref={media} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" hidden onChange={pris('media')} />
        <input ref={photo} type="file" accept="image/*" capture="environment" hidden onChange={pris('media')} />
        <input ref={doc} type="file" accept="application/pdf,.pdf" hidden onChange={pris('document')} />
      </div>
    </>, document.body);
}

/* ---------------------------------------------------------------- Aperçu avant envoi, avec légende */
export function ApercuPiece({ b, a, annuler, envoyer }: { b: Brouillon; a: string; annuler: () => void; envoyer: (legende: string) => void }) {
  const [legende, setLegende] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('textarea')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') annuler(); };
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc);
  }, [annuler]);
  return createPortal(
    <div className="pj-apercu" role="dialog" aria-modal="true" aria-labelledby="pj-apercu-t" ref={ref}>
      <header><button type="button" className="btn-icone" onClick={annuler} aria-label="Annuler l’envoi"><Picto n="croix" /></button>
        <h2 id="pj-apercu-t">{b.genre === 'photo' ? 'Photo' : b.genre === 'video' ? 'Vidéo' : 'Document'} pour {a}</h2></header>
      <div className="pj-apercu-corps">
        {b.genre === 'photo' && <img src={b.url} alt="Aperçu de la photo à envoyer" />}
        {b.genre === 'video' && <video src={b.url} controls playsInline aria-label={`Aperçu de la vidéo, ${dureeLue(b.ms)}`} />}
        {b.genre === 'document' && <div className="pj-doc grand"><span className="pj-doc-ic"><Picto n="doc" /></span><span><b>{b.nom}</b><small>PDF · {taille(b.taille)}</small></span></div>}
      </div>
      <form className="pj-apercu-pied" onSubmit={(e) => { e.preventDefault(); envoyer(legende); }}>
        <label className="sr" htmlFor="pj-legende">Légende (facultative)</label>
        <textarea id="pj-legende" className="input" rows={1} maxLength={1000} placeholder="Ajouter une légende" value={legende} onChange={(e) => setLegende(e.target.value)} />
        <button className="msg-envoyer" aria-label="Envoyer"><Picto n="envoyer" /></button>
      </form>
    </div>, document.body);
}

/* ---------------------------------------------------------------- Dans la bulle */
function useLien(bucket: string, chemin?: string | null, local?: string | null) {
  const [u, setU] = useState<string | null>(local ?? null);
  useEffect(() => { if (local || !chemin) return; let v = true; lienSigne(bucket, chemin).then((x) => { if (v) setU(x); }); return () => { v = false; }; }, [bucket, chemin, local]);
  return u;
}
export function PieceBulle({ m, ouvrir }: { m: R; ouvrir: (m: R) => void }) {
  const g = m.piece_genre as string;
  const mini = useLien('pieces_messages', g === 'photo' ? m.piece_chemin : g === 'video' ? m.piece_mini : null, g === 'photo' ? m._local : m._localMini);
  const ratio = m.piece_largeur && m.piece_hauteur ? Math.max(0.56, Math.min(1.6, m.piece_largeur / m.piece_hauteur)) : 4 / 3;
  if (g === 'document') {
    return (
      <button type="button" className="pj-doc" onClick={() => ouvrir(m)} aria-label={`Ouvrir le document ${m.piece_nom}, ${taille(m.piece_taille)}`}>
        <span className="pj-doc-ic" aria-hidden="true"><Picto n="doc" /></span>
        <span><b>{m.piece_nom}</b><small>PDF · {taille(m.piece_taille)}</small></span>
      </button>);
  }
  return (
    <button type="button" className={`pj-media ${g}`} style={{ aspectRatio: String(ratio) }} onClick={() => ouvrir(m)}
      aria-label={g === 'photo' ? `Voir la photo en grand${m.piece_legende ? ` : ${m.piece_legende}` : ''}` : `Regarder la vidéo, ${dureeLue(m.piece_duree_ms)}`}>
      {mini ? <img src={mini} alt="" loading="lazy" /> : <span className="pj-media-vide" aria-hidden="true"><Picto n={g === 'photo' ? 'photo' : 'lire'} /></span>}
      {g === 'video' && <span className="pj-video-badge" aria-hidden="true"><Picto n="lire" />{duree(m.piece_duree_ms)}</span>}
    </button>);
}

/* ---------------------------------------------------------------- Vue plein écran, avec « Télécharger » */
export function VuePiece({ m, fermer, auteur }: { m: R; fermer: () => void; auteur: string }) {
  const g = m.piece_genre as string;
  const [u, setU] = useState<string | null>(m._local ?? null);
  const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const nomFichier = g === 'document' ? (m.piece_nom || 'document.pdf') : `diemekunda-${String(m.created_at).slice(0, 10)}.${String(m.piece_chemin || '').split('.').pop() || 'jpg'}`;
  useEffect(() => { if (m._local || !m.piece_chemin) return; lienSigne('pieces_messages', m.piece_chemin).then((x) => (x ? setU(x) : setErr('Ce fichier n’est plus disponible.'))); }, [m]);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc); return () => { removeEventListener('keydown', esc); avant?.focus?.(); };
  }, [fermer]);
  const telecharger = async () => {
    const x = m.piece_chemin ? await lienSigne('pieces_messages', m.piece_chemin, nomFichier) : u;
    if (!x) { setErr('Ce fichier n’est plus disponible.'); return; }
    const a = document.createElement('a'); a.href = x; a.download = nomFichier; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  };
  return createPortal(
    <div className="pj-vue" role="dialog" aria-modal="true" aria-label={g === 'photo' ? 'Photo' : g === 'video' ? 'Vidéo' : 'Document'} ref={ref}>
      <header>
        <button type="button" className="btn-icone" onClick={fermer} aria-label="Fermer"><Picto n="croix" /></button>
        <span className="pj-vue-t"><b>{auteur}</b><small>{fmtDate(m.created_at, { day: 'numeric', month: 'long' })}</small></span>
        <button type="button" className="btn-icone" onClick={telecharger} aria-label="Télécharger"><Picto n="partager" style={{ transform: 'rotate(180deg)' }} /></button>
      </header>
      <div className="pj-vue-corps">
        {err ? <p className="pj-vue-err" role="alert">{err}</p> : !u ? <p className="pj-vue-err">Ouverture…</p>
          : g === 'photo' ? <img src={u} alt={m.piece_legende ? `Photo : ${m.piece_legende}` : `Photo envoyée par ${auteur}`} />
            : g === 'video' ? <video src={u} controls autoPlay playsInline />
              : <div className="pj-vue-doc"><span className="pj-doc grand"><span className="pj-doc-ic"><Picto n="doc" /></span><span><b>{m.piece_nom}</b><small>PDF · {taille(m.piece_taille)}</small></span></span>
                  <a className="btn" href={u} target="_blank" rel="noopener noreferrer">Ouvrir le document</a></div>}
      </div>
      {m.piece_legende && <p className="pj-vue-legende">{m.piece_legende}</p>}
    </div>, document.body);
}

/* ---------------------------------------------------------------- « Médias et documents » d'une conversation */
export function MediasConversation({ canal, nom, fermer, ouvrir }: { canal: string; nom: string; fermer: () => void; ouvrir: (m: R) => void }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null>(null);
  const [onglet, setOnglet] = useState<'medias' | 'documents'>('medias');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sb.from('messages').select('*').eq('canal_id', canal).in('piece_genre', ['photo', 'video', 'document']).is('piece_retire_le', null)
      .order('created_at', { ascending: false }).limit(200).then(({ data }) => setL((data as R[]) ?? []));
  }, [sb, canal]);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc); return () => { removeEventListener('keydown', esc); avant?.focus?.(); };
  }, [fermer]);
  const medias = (l ?? []).filter((m) => m.piece_genre !== 'document');
  const docs = (l ?? []).filter((m) => m.piece_genre === 'document');
  return createPortal(
    <div className="pj-galerie" role="dialog" aria-modal="true" aria-labelledby="pj-gal-t" ref={ref}>
      <header><button type="button" className="msg-retour" onClick={fermer} aria-label="Revenir à la conversation"><Picto n="retour" /></button>
        <span className="pj-gal-t"><h2 id="pj-gal-t">Médias et documents</h2><small>{nom}</small></span></header>
      <div className="filtres pj-onglets" role="group" aria-label="Afficher">
        <button type="button" className="filtre" aria-pressed={onglet === 'medias'} onClick={() => setOnglet('medias')}>Photos et vidéos{medias.length ? ` (${medias.length})` : ''}</button>
        <button type="button" className="filtre" aria-pressed={onglet === 'documents'} onClick={() => setOnglet('documents')}>Documents{docs.length ? ` (${docs.length})` : ''}</button>
      </div>
      {l === null ? <p className="muted pj-gal-vide">Chargement…</p>
        : onglet === 'medias' ? (medias.length ? (
          <ul className="pj-grille">{medias.map((m) => <li key={m.id}><Vignette m={m} ouvrir={ouvrir} /></li>)}</ul>
        ) : <p className="pj-gal-vide">Aucune photo ni vidéo dans cette conversation.</p>)
          : docs.length ? (
            <ul className="pj-docs">{docs.map((m) => <li key={m.id}><button type="button" className="pj-doc" onClick={() => ouvrir(m)}>
              <span className="pj-doc-ic" aria-hidden="true"><Picto n="doc" /></span><span><b>{m.piece_nom}</b><small>{taille(m.piece_taille)} · {fmtDate(m.created_at, { day: 'numeric', month: 'short' })} · {m.auteur_nom}</small></span></button></li>)}</ul>
          ) : <p className="pj-gal-vide">Aucun document dans cette conversation.</p>}
    </div>, document.body);
}
function Vignette({ m, ouvrir }: { m: R; ouvrir: (m: R) => void }) {
  const u = useLien('pieces_messages', m.piece_genre === 'photo' ? m.piece_chemin : m.piece_mini);
  return (
    <button type="button" className="pj-vignette" onClick={() => ouvrir(m)}
      aria-label={`${m.piece_genre === 'photo' ? 'Photo' : `Vidéo, ${dureeLue(m.piece_duree_ms)}`} de ${m.auteur_nom || 'un membre'}, ${fmtDate(m.created_at, { day: 'numeric', month: 'long' })}`}>
      {u ? <img src={u} alt="" loading="lazy" /> : <span className="pj-media-vide" aria-hidden="true"><Picto n={m.piece_genre === 'photo' ? 'photo' : 'lire'} /></span>}
      {m.piece_genre === 'video' && <span className="pj-video-badge" aria-hidden="true"><Picto n="lire" />{duree(m.piece_duree_ms)}</span>}
    </button>);
}
