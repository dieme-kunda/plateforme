'use client';
/* Photos de profil : rangées dans le stockage privé « photos » (photos/<personne>/<horodatage>.jpg),
   lues par liens signés. La base décide qui les voit (photo_visible) et qui les change (gere_personne). */
import { useEffect, useRef, useState } from 'react';
import { sbClient, messageErreur } from './commun';

/** S'allume quand la base a son rangement « photos » (migration photos.sql). */
export const PHOTOS_ACTIVES = true;

const cache = new Map<string, { url: string; expire: number }>();
const enAttente = new Map<string, Promise<void>>();

/** Liens signés (1 h) pour une liste de chemins, avec un petit cache commun à toute la page. */
export function usePhotos(chemins: (string | null | undefined)[]) {
  const sb = sbClient();
  const cle = [...new Set(chemins.filter(Boolean) as string[])].sort().join('|');
  const [, maj] = useState(0);
  useEffect(() => {
    const manquants = cle ? cle.split('|').filter((c) => !cache.has(c) || cache.get(c)!.expire < Date.now()) : [];
    if (!manquants.length) return;
    const lot = manquants.join('|');
    if (!enAttente.has(lot)) enAttente.set(lot, sb.storage.from('photos').createSignedUrls(manquants, 3600).then(({ data }) => {
      (data ?? []).forEach((d) => { if (d.signedUrl && d.path) cache.set(d.path, { url: d.signedUrl, expire: Date.now() + 3300e3 }); });
    }).finally(() => enAttente.delete(lot)));
    let vivant = true;
    enAttente.get(lot)?.then(() => { if (vivant) maj((n) => n + 1); });
    return () => { vivant = false; };
  }, [sb, cle]);
  return (c?: string | null) => (c ? cache.get(c)?.url ?? null : null);
}

/** Rond avec la photo, ou les initiales s'il n'y en a pas. */
export function Avatar({ photo, initiales, className, alt = '' }: { photo?: string | null; initiales: string; className?: string; alt?: string }) {
  const url = usePhotos([photo])(photo);
  return <span className={className} aria-hidden={alt ? undefined : true}>{url ? <img src={url} alt={alt} loading="lazy" decoding="async" /> : initiales}</span>;
}

/** Réduit une photo du téléphone (souvent 4 Mo) à 640 px en JPEG avant l'envoi. */
async function reduire(f: File): Promise<Blob> {
  const img = await createImageBitmap(f).catch(() => null);
  if (!img) throw new Error('Cette image ne peut pas être lue. Essayez une photo au format JPEG ou PNG.');
  const cote = 640, k = Math.min(1, cote / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('Image impossible à préparer.'))), 'image/jpeg', 0.85));
}

/** Ajouter, changer ou retirer la photo d'une personne (soi-même, un proche géré). */
export function ChoixPhoto({ personneId, actuelle, mineur, quoi = 'ma photo', onFini }: {
  personneId: string; actuelle?: string | null; mineur?: boolean; quoi?: string; onFini?: (chemin: string | null) => void;
}) {
  const sb = sbClient();
  const entree = useRef<HTMLInputElement>(null);
  const [accord, setAccord] = useState(false);
  // P43-7 : un seul parent relié à l'enfant : il peut dire qu'il exerce seul l'autorité parentale (au lieu de cocher une phrase fausse)
  const [seulParent, setSeulParent] = useState(false);
  const [autorite, setAutorite] = useState<'deux' | 'seul'>('deux');
  useEffect(() => {
    if (!mineur) return;
    let vif = true;
    sb.rpc('fiche_proche', { p: personneId }).then(({ data }) => { if (vif) setSeulParent(((data as { parents?: unknown[] } | null)?.parents ?? []).length < 2); }, () => {});
    return () => { vif = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mineur, personneId]);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  if (!PHOTOS_ACTIVES) return null;
  const choisir = () => { setErr(''); setOk(''); if (mineur && !accord) { setErr(seulParent ? 'Cochez d’abord l’une des deux cases : l’accord de l’autre parent, ou l’autorité parentale exercée seul.' : 'Cochez d’abord la case sur l’accord des deux parents.'); return; } entree.current?.click(); };
  const envoyer = async (f?: File | null) => {
    if (!f) return;
    setEnvoi(true); setErr(''); setOk('');
    try {
      const blob = await reduire(f);
      const chemin = `${personneId}/${Date.now()}.jpg`;
      const { error: e1 } = await sb.storage.from('photos').upload(chemin, blob, { contentType: 'image/jpeg', upsert: false });
      if (e1) throw e1;
      const { error: e2 } = await sb.rpc('definir_photo', { p_personne: personneId, p_chemin: chemin, p_accord_parents: !!mineur && accord });
      if (e2) { await sb.storage.from('photos').remove([chemin]); throw e2; }
      if (actuelle) sb.storage.from('photos').remove([actuelle]);
      setOk('Photo enregistrée.'); onFini?.(chemin);
    } catch (e: any) { setErr(e?.message ? messageErreur(e) : 'La photo n’a pas pu être enregistrée.'); }
    setEnvoi(false);
    if (entree.current) entree.current.value = '';
  };
  const retirer = async () => {
    setEnvoi(true); setErr(''); setOk('');
    const { error } = await sb.rpc('definir_photo', { p_personne: personneId, p_chemin: null, p_accord_parents: false });
    if (error) setErr(messageErreur(error));
    else { if (actuelle) sb.storage.from('photos').remove([actuelle]); setOk('Photo retirée.'); onFini?.(null); }
    setEnvoi(false);
  };
  return (
    <div className="photo-choix">
      {mineur && (
        <label className="coche"><input type="checkbox" checked={accord && autorite !== 'seul'} onChange={(e) => { setAccord(e.target.checked); setAutorite('deux'); }} />
          <span>L’autre parent est d’accord, et l’enfant est associé à ce choix selon son âge (loi du 19 février 2024). La photo d’un enfant n’est visible que de sa famille.</span></label>)}
      {mineur && seulParent && (
        <label className="coche"><input type="checkbox" checked={accord && autorite === 'seul'} onChange={(e) => { setAccord(e.target.checked); setAutorite('seul'); }} />
          <span>J’exerce seul(e) l’autorité parentale, et l’enfant est associé à ce choix selon son âge.</span></label>)}
      <div className="fa-boutons">
        <button type="button" className="btn o sm" disabled={envoi} onClick={choisir}>{envoi ? 'Envoi…' : actuelle ? `Changer ${quoi.replace(/^une /, 'la ')}` : `Ajouter ${quoi}`}</button>
        {actuelle && <button type="button" className="lien" disabled={envoi} onClick={retirer}>Retirer la photo</button>}
      </div>
      <input ref={entree} type="file" accept="image/*" hidden onChange={(e) => envoyer(e.target.files?.[0])} />
      {ok && <p className="succes" role="status" style={{ margin: 0 }}>{ok}</p>}
      {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}
