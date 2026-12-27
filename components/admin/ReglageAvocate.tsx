'use client';
/** Réglage « L'avocate de l'organisation » (pôle Juridique) : président et responsable Juridique seulement.
 *  Nom d'exercice, barreau, présentation, domaines, modalités, photo, liens, compte lié, « affiché », mise en avant sur l'accueil.
 *  Plus un compteur des demandes, sans aucun contenu (le pôle ne lit jamais ces demandes). */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import ChoixMembre from './ChoixMembre';
import { aujourdhui, Ico, messageErreur, type R } from './outils';

const PHOTO_DEFAUT = '/equipe/avocate.jpg';
const CHAMPS = ['prenom', 'nom_exercice', 'barreau', 'presentation', 'domaines', 'modalites', 'creneaux', 'transmission_contrats', 'photo_url', 'site_web', 'instagram', 'profil_id', 'affiche', 'accueil_jusqu_au'] as const;

export default function ReglageAvocate() {
  const sb = createClient();
  const [r, setR] = useState<R | null>(null);
  const [f, setF] = useState<R>({});
  const [ferme, setFerme] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [compte, setCompte] = useState<R | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('avocate_reglage_lire');
    if (error) { setFerme(true); return; }
    const x = data as R; setR(x);
    setF({ ...x, domaines: (x.domaines ?? []).join('\n') });
    setCompte(x.profil_id ? { id: x.profil_id, prenom: x.compte_nom ?? 'Compte lié', nom: '' } : null);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  if (ferme) return null;   // ni président ni responsable Juridique : rien à montrer
  if (!r) return null;

  const maj = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const enregistrer = async () => {
    const p: R = {};
    for (const k of CHAMPS) {
      const v = k === 'domaines' ? String(f.domaines ?? '').split('\n').map((x) => x.trim()).filter(Boolean)
        : k === 'profil_id' ? (compte?.id ?? null) : f[k] === '' ? null : f[k];
      const avant = k === 'domaines' ? (r.domaines ?? []) : r[k] ?? null;
      if (JSON.stringify(v ?? null) !== JSON.stringify(avant)) p[k] = v;
    }
    if (!Object.keys(p).length) { toast('Rien à changer.'); return; }
    if (p.affiche === false && !(await confirmer({ question: 'Ne plus afficher l’avocate dans l’espace membre ?', detail: 'Les familles ne verront plus son nom, et ne pourront plus lui demander de rendez-vous par l’application.', oui: 'Masquer' }))) return;
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('regler_avocate', { p });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    const x = data as R; setR(x); setF({ ...x, domaines: (x.domaines ?? []).join('\n') }); toast('Réglage enregistré.');
  };
  const deposerPhoto = async (fi: File) => {
    if (fi.size > 3e6) { toast('Photo trop lourde (3 Mo au plus).', { type: 'err' }); return; }
    const chemin = `avocate/${Date.now()}.${(fi.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const { error } = await sb.storage.from('medias').upload(chemin, fi, { upsert: false, contentType: fi.type });
    if (error) { toast('La photo n’a pas pu être déposée. Collez plutôt l’adresse d’une image.', { type: 'err' }); return; }
    maj('photo_url', sb.storage.from('medias').getPublicUrl(chemin).data.publicUrl);
  };
  const c = r.compteur ?? {};
  const fin90 = new Date(Date.now() + 90 * 86400e3).toISOString().slice(0, 10);
  return (
    <section className="panneau ad-pile" aria-labelledby="t-avocate">
      <div className="ad-titre"><h2 id="t-avocate" className="ad-h2" style={{ margin: 0 }}><Ico n="pole" /> L’avocate de l’organisation</h2>
        <span className={`pastille ${r.affiche ? 'ok' : 'att'}`}>{r.affiche ? 'Affichée dans l’espace membre' : 'Non affichée'}</span></div>
      <p className="small" style={{ margin: 0 }}>Ce que voient les familles : <b>{r.titre || '—'}</b>. Le site public n’affiche jamais son nom (« l’avocate de l’organisation »).</p>

      <div className="ad-chiffres">
        <div className="ad-chiffre"><b>{c.en_attente ?? 0}</b><span>en attente de réponse</span></div>
        <div className="ad-chiffre"><b>{c.acceptees ?? 0}</b><span>acceptées</span></div>
        <div className="ad-chiffre"><b>{c.ce_mois ?? 0}</b><span>ce mois-ci</span></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Un simple compteur : ces demandes sont couvertes par le secret professionnel. Seule l’avocate les lit.</p>

      <label className="coche"><input type="checkbox" checked={!!f.affiche} onChange={(e) => maj('affiche', e.target.checked)} />
        <span><b>Afficher l’avocate dans l’espace membre</b> (nom, photo, rendez-vous).</span></label>
      <div className="ad-form-grille" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <label className="champ"><span>Prénom affiché</span><input className="input" value={f.prenom ?? ''} maxLength={60} onChange={(e) => maj('prenom', e.target.value)} /></label>
        <label className="champ"><span>Nom d’exercice (sans « Maître »)</span><input className="input" value={f.nom_exercice ?? ''} maxLength={80} onChange={(e) => maj('nom_exercice', e.target.value)} /></label>
        <label className="champ"><span>Barreau</span><input className="input" value={f.barreau ?? ''} maxLength={80} placeholder="Paris" onChange={(e) => maj('barreau', e.target.value)} /></label>
      </div>
      <label className="champ"><span>Courte présentation</span><textarea className="input" value={f.presentation ?? ''} maxLength={600} onChange={(e) => maj('presentation', e.target.value)} /></label>
      <label className="champ"><span>Domaines (un par ligne)</span><textarea className="input" rows={4} value={f.domaines ?? ''} onChange={(e) => maj('domaines', e.target.value)} /></label>
      <div className="champ"><span>Rendez-vous</span>
        <div className="puces" role="radiogroup" aria-label="Modalités">
          {[['sur_demande', 'Sur demande'], ['creneaux', 'Des créneaux fixes']].map(([k, l]) => <button key={k} type="button" role="radio" className="puce-choix" aria-checked={f.modalites === k} onClick={() => maj('modalites', k)}>{l}</button>)}</div></div>
      {f.modalites === 'creneaux' && <label className="champ"><span>Les créneaux</span><input className="input" value={f.creneaux ?? ''} maxLength={300} placeholder="Exemple : le samedi matin, de 9 h à 12 h" onChange={(e) => maj('creneaux', e.target.value)} /></label>}
      <label className="champ"><span>Comment lui transmettre un contrat (à faire écrire par l’avocate)</span><input className="input" value={f.transmission_contrats ?? ''} maxLength={300} placeholder="Laissez vide : elle l’indique à chaque famille" onChange={(e) => maj('transmission_contrats', e.target.value)} /></label>
      <div className="ad-form-grille" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <label className="champ"><span>Site web (facultatif)</span><input className="input" type="url" value={f.site_web ?? ''} placeholder="https://…" onChange={(e) => maj('site_web', e.target.value)} /></label>
        <label className="champ"><span>Instagram (facultatif)</span><input className="input" value={f.instagram ?? ''} placeholder="@…" onChange={(e) => maj('instagram', e.target.value)} /></label>
      </div>
      <div className="champ"><span>Photo (espace membre seulement)</span>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {f.photo_url ? <img src={f.photo_url} alt="" width={72} height={72} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : <span className="muted">Aucune photo</span>}
          <label className="btn o sm">Changer la photo<input type="file" className="sr" accept="image/*" onChange={(e) => { const fi = e.target.files?.[0]; e.target.value = ''; if (fi) deposerPhoto(fi); }} /></label>
          {f.photo_url !== PHOTO_DEFAUT && <button type="button" className="lien" onClick={() => maj('photo_url', PHOTO_DEFAUT)}>Photo d’origine</button>}
          {f.photo_url && <button type="button" className="lien" onClick={() => maj('photo_url', '')}>Sans photo</button>}
        </div></div>
      <ChoixMembre valeur={compte} changer={setCompte} libelle="Compte de l’avocate dans l’application" aide="Les demandes et les notifications arrivent sur ce compte." />
      <div className="champ"><span>Mettre en avant sur l’accueil (jusqu’au…)</span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <input className="input" type="date" aria-label="Mettre en avant sur l’accueil jusqu’au" min={aujourdhui()} max={fin90} value={f.accueil_jusqu_au ?? ''} onChange={(e) => maj('accueil_jusqu_au', e.target.value)} style={{ maxWidth: 220 }} />
          {f.accueil_jusqu_au && <button type="button" className="lien" onClick={() => maj('accueil_jusqu_au', '')}>Retirer de l’accueil</button>}
        </div>
        <small>{r.accueil_actif ? 'En ce moment sur l’accueil de l’espace membre.' : '90 jours au plus. Jamais sur le site public.'}</small></div>
      {err && <p className="erreur" role="alert">{err}</p>}
      <button className="btn" style={{ justifySelf: 'start' }} disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
    </section>
  );
}
