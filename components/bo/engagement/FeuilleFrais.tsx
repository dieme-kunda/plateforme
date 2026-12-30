'use client';
// « Déclarer un frais » (maquette 13) : montant, pour quoi, la nature, la date et la photo du ticket. La photo va dans le seau
// existant « justificatifs », dans le dossier de la personne (<mon id>/…), comme le demande declarer_frais. Les montants ne
// sont vus que par la personne et la trésorerie (voit_finances).
import { useId, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { declarerFrais, messageBase } from '@/lib/bo/api';
import { NATURES_FRAIS } from '@/lib/bo/lexique';
import type { NatureFrais } from '@/lib/bo/types';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import { aujourdhui, lireMontant, eurosCentimes } from './outils';

const TYPES_OK = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** Une photo trop lourde ou dans un format que le seau refuse est redessinée en JPEG (1600 px au plus). */
async function preparerPhoto(f: File): Promise<Blob> {
  if (f.type === 'application/pdf') return f;
  if (TYPES_OK.includes(f.type) && f.size <= 1_500_000) return f;
  const img = await createImageBitmap(f);
  const r = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('photo'))), 'image/jpeg', 0.82));
}

/** Déposer la photo (ou le PDF) d'un ticket dans le dossier de la personne ; renvoie le chemin, ou lève une phrase à afficher. */
export async function deposerTicket(sb: ReturnType<typeof createClient>, fichier: File, le: string): Promise<string> {
  const { data: u } = await sb.auth.getUser();
  if (!u.user) throw new Error('Votre session a expiré : reconnectez-vous.');
  let corps: Blob;
  try { corps = await preparerPhoto(fichier); } catch { throw new Error('Cette photo n’a pas pu être lue. Prenez une nouvelle photo, ou choisissez un PDF.'); }
  const ext = corps.type === 'application/pdf' ? 'pdf' : corps.type === 'image/png' ? 'png' : corps.type === 'image/webp' ? 'webp' : 'jpg';
  const chemin = `${u.user.id}/frais/${le}-${Date.now().toString(36)}.${ext}`;
  const { error: eu } = await sb.storage.from('justificatifs').upload(chemin, corps, { contentType: corps.type || 'image/jpeg', upsert: false });
  // activites (P40/P77) : le bon message. Un refus de droits n'est pas un souci de réseau.
  if (eu) {
    const m = `${(eu as { message?: string }).message ?? ''} ${(eu as { statusCode?: string }).statusCode ?? ''}`;
    if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('Pas de réseau pour le moment : la photo du ticket n’est pas partie. Réessayez dans un instant.');
    if (/row-level|security|policy|403|401|unauthori[sz]ed|not allowed/i.test(m)) throw new Error('Le dépôt de la photo vous est refusé. Déclarez le frais sans la photo et remettez le ticket à la trésorerie ; signalez-le-lui.');
    if (/size|too large|413/i.test(m)) throw new Error('La photo est trop lourde. Reprenez-la de plus loin, ou choisissez un PDF plus léger.');
    throw new Error('La photo du ticket n’est pas partie. Réessayez dans un instant.');
  }
  return chemin;
}

export default function FeuilleFrais({ ouverte, fermer, fait }: { ouverte: boolean; fermer: () => void; fait: (texte: string) => void }) {
  const sb = createClient();
  const id = useId();
  const [montant, setMontant] = useState('');
  const [libelle, setLibelle] = useState('');
  const [nature, setNature] = useState<NatureFrais>('transport');
  const [le, setLe] = useState(aujourdhui());
  const [fichier, setFichier] = useState<File | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const champFichier = useRef<HTMLInputElement>(null);

  const remettre = () => { setMontant(''); setLibelle(''); setNature('transport'); setLe(aujourdhui()); setFichier(null); setErreur(''); };

  async function envoyer() {
    const m = lireMontant(montant);
    if (m == null) { setErreur('Indiquez le montant, par exemple 4,60.'); return; }
    if (libelle.trim().length < 2) { setErreur('Dites en quelques mots à quoi a servi cet argent.'); return; }
    setErreur(''); setEnvoi(true);
    try {
      let chemin: string | undefined;
      if (fichier) {
        try { chemin = await deposerTicket(sb, fichier, le); }
        catch (e) { setErreur(`${(e as Error).message} Vous pouvez aussi déclarer le frais sans la photo, et la joindre ensuite.`); return; }
      }
      const { error } = await declarerFrais(sb, { montant: m, libelle: libelle.trim(), le, justificatif: chemin, nature });
      if (error) { setErreur(messageBase(error)); return; }
      fait(`Frais déclaré : ${eurosCentimes(m)}. La trésorerie est prévenue.`);
      remettre(); fermer();
    } finally { setEnvoi(false); }
  }

  return (
    <Feuille titre="Déclarer un frais" sousTitre="Ce que vous avez payé pour la maison." ouverte={ouverte} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" onClick={envoyer} disabled={envoi}>{envoi ? 'Envoi…' : 'Déclarer le frais'}</button>]}>
      <div className="cg-form">
        <label className="cg-champ" htmlFor={`${id}-m`}>
          <span className="cg-lab">Montant</span>
          <span className="cg-euro"><input id={`${id}-m`} inputMode="decimal" autoComplete="off" placeholder="4,60" value={montant}
            onChange={(e) => setMontant(e.target.value)} aria-describedby={`${id}-m-aide`} /><span aria-hidden="true">€</span></span>
          <span className="bo-meta" id={`${id}-m-aide`}>En euros, jusqu’à 2 000 €.</span>
        </label>
        <label className="cg-champ" htmlFor={`${id}-l`}>
          <span className="cg-lab">Pour quoi ?</span>
          <input id={`${id}-l`} maxLength={120} placeholder="Tickets de métro, permanence" value={libelle} onChange={(e) => setLibelle(e.target.value)} />
        </label>
        <fieldset className="cg-champ">
          <legend className="cg-lab">C’est…</legend>
          <div className="cg-pilules">
            {(Object.keys(NATURES_FRAIS) as NatureFrais[]).map((n) => (
              <button key={n} type="button" className="cg-pil" aria-pressed={nature === n} onClick={() => setNature(n)}>
                {nature === n && <Icone n="coche" taille={18} />}{NATURES_FRAIS[n]}
              </button>))}
          </div>
        </fieldset>
        <label className="cg-champ" htmlFor={`${id}-d`}>
          <span className="cg-lab">Payé le</span>
          <input id={`${id}-d`} type="date" value={le} max={aujourdhui()} min="2026-10-04" onChange={(e) => setLe(e.target.value || aujourdhui())} />
        </label>
        <div className="cg-champ">
          <span className="cg-lab" id={`${id}-p`}>Photo du ticket</span>
          <input ref={champFichier} id={`${id}-f`} className="bo-sr" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment"
            aria-labelledby={`${id}-p`} onChange={(e) => setFichier(e.target.files?.[0] ?? null)} />
          {fichier
            ? <p className="cg-fichier"><Icone n="photo" /><span>{fichier.name}</span>
                <button type="button" className="bo-lien" onClick={() => { setFichier(null); if (champFichier.current) champFichier.current.value = ''; }}>Retirer</button></p>
            : <button type="button" className="bo-btn contour large" onClick={() => champFichier.current?.click()}><Icone n="photo" />Prendre le ticket en photo</button>}
          <p className="cg-prive"><Icone n="cadenas" taille={18} /><span>Une photo du ticket suffit. Seuls vous et la trésorerie voyez ces montants. Sans ticket, la trésorerie vous le demandera avant de rembourser.</span></p>
        </div>
        {erreur && <p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{erreur}</p>}
      </div>
    </Feuille>
  );
}
