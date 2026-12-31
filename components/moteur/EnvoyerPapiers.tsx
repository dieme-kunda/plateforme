'use client';
// Envoyer un papier : on le voit avant de l'envoyer (aperçu), on dit à quoi il sert (« C'est pour : »), puis il part au coffre.
// « C'est pour : » ne propose que les lignes demandées, non reçues, en M, des aides ouvertes (§ 2.5) : une seule = déjà choisie ;
// aucune = « Autre papier » (l'accompagnante le range). La base refuse tout le reste et impose le nom d'une pièce d'identité.
import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { deposerPieceLigne } from '@/lib/moteur/api';
import type { LigneDossier, Uuid } from '@/lib/moteur/types';

const ACCEPTE = 'image/*,application/pdf';
const taille = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`);

/** Aperçu d'un fichier choisi, avant tout envoi : la photo elle-même, ou le nom du document. */
export function ApercuFichier({ fichier, retirer, nom }: { fichier: File; retirer: () => void; nom?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!fichier.type.startsWith('image/')) { setUrl(null); return; }
    const u = URL.createObjectURL(fichier); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [fichier]);
  return (
    <div className="papier" data-apercu>
      {url ? <img src={url} alt="Aperçu du papier choisi" /> : <span className="doc" aria-hidden="true">PDF</span>}
      <div style={{ display: 'grid', gap: 6 }}>
        <b style={{ overflowWrap: 'anywhere' }}>{nom ?? (fichier.type.startsWith('image/') ? 'Votre photo' : 'Votre document')}</b>
        <span className="mt-sous">{taille(fichier.size)}</span>
        <button type="button" className="btn o sm" onClick={retirer}>Retirer</button>
      </div>
    </div>
  );
}

/** Bouton qui ouvre l'appareil photo ou les fichiers du téléphone. */
export function ChoisirFichier({ choisi, libelle = 'Prendre une photo ou choisir un fichier' }: { choisi: (f: File) => void; libelle?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept={ACCEPTE} hidden data-choisir-fichier onChange={(e) => { const f = e.target.files?.[0]; if (f) choisi(f); e.target.value = ''; }} />
      <button type="button" className="btn o" onClick={() => ref.current?.click()}>{libelle}</button>
    </>
  );
}

export default function EnvoyerPapiers({ demande, lignes, choixDepart, apres, fermer }: {
  demande: Uuid; lignes: (LigneDossier & { aide_titre: string })[]; choixDepart?: string | null; apres: (message: string) => void; fermer?: () => void;
}) {
  const [f, setF] = useState<File | null>(null);
  const cleDe = (l: LigneDossier) => `${l.aide_id}|${l.ligne_id}`;
  const [pour, setPour] = useState<string>(choixDepart ?? (lignes.length === 1 ? cleDe(lignes[0]) : ''));
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const choisie = lignes.find((l) => cleDe(l) === pour) ?? null;
  const envoyer = async () => {
    if (!f) return;
    if (lignes.length > 1 && !pour) { setErr('Dites-nous à quoi sert ce papier : touchez « C’est pour ».'); return; }
    setEnvoi(true); setErr('');
    const e = await deposerPieceLigne(createClient(), demande, choisie?.aide_id ?? null, choisie?.ligne_id ?? null, f, { nomFichier: f.name, nomLigne: choisie?.nom ?? null });
    setEnvoi(false);
    if (e) { setErr(e); return; }
    setF(null);
    apres(choisie ? `Votre papier « ${choisie.nom} » est bien arrivé.` : 'Votre papier est bien arrivé. La personne qui vous accompagne le range.');
  };
  return (
    <div className="mt-apercu" data-envoyer-papiers>
      {!f ? <ChoisirFichier choisi={setF} /> : <ApercuFichier fichier={f} retirer={() => setF(null)} />}
      {f && (
        <div className="pour">
          <span className="mt-lab">C’est pour :</span>
          {lignes.length === 0 && <b>Autre papier</b>}
          {lignes.length === 1 && <b>{lignes[0].nom}</b>}
          {lignes.length > 1 && (
            <select value={pour} onChange={(e) => setPour(e.target.value)} aria-label="C’est pour">
              <option value="">Choisir…</option>
              {lignes.map((l) => <option key={cleDe(l)} value={cleDe(l)}>{l.nom}{new Set(lignes.map((x) => x.aide_id)).size > 1 ? ` (${l.aide_titre})` : ''}</option>)}
            </select>)}
          {choisie?.consigne && /\s/.test(choisie.consigne) && <p className="mt-alerte" style={{ marginTop: 8 }}>{choisie.consigne}</p>}
        </div>)}
      <p className="mt-note">Ce papier va dans votre coffre, seulement pour cette demande. Il est effacé à la fin.</p>
      {err && <p className="mt-erreur" role="alert">{err}</p>}
      <div className="mt-rangee">
        {f && <button type="button" className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer ce papier'}</button>}
        {fermer && <button type="button" className="btn o" onClick={fermer}>Fermer</button>}
      </div>
    </div>
  );
}
