'use client';
// Ajouter ou modifier une ressource (organisme, aide, sortie, formation…).
// Équipe du pôle : publiée tout de suite. Membre : proposée, le pôle valide.
import { useState } from 'react';
import { POLES } from '@/lib/donnees';
import { Champ, Puces, messageErreur, sbClient } from '@/components/famille/commun';
import { CIBLES, ZONES, type Ressource } from './commun';
import { ChampAdresse } from '@/components/saisie/Suggestions';

export default function FormRessource({ initial, pole, equipe, onFini, onAnnuler }: {
  initial?: Ressource | null; pole?: string; equipe?: boolean;
  onFini: (note: string) => void; onAnnuler: () => void;
}) {
  const sb = sbClient();
  const [f, setF] = useState({
    pole_id: initial?.pole_id ?? pole ?? '', titre: initial?.titre ?? '', organisme: initial?.organisme ?? '', description: initial?.description ?? '',
    lien: initial?.lien ?? '', lieu: initial?.lieu ?? '', zone: initial?.zone ?? '', cibles: (initial?.cibles ?? []) as string[],
    age_min: initial?.age_min != null ? String(initial.age_min) : '', age_max: initial?.age_max != null ? String(initial.age_max) : '',
    gratuit: initial?.gratuit ?? null as boolean | null, date_limite: initial?.date_limite ?? '',
  });
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const maj = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));

  const enregistrer = async () => {
    setErr('');
    if (!f.pole_id) return setErr('Choisissez le pôle concerné.');
    if (f.titre.trim().length < 2) return setErr('Donnez un nom à cette ressource.');
    if (f.lien && !/^https?:\/\//i.test(f.lien.trim())) return setErr('Le lien doit commencer par https://');
    if (equipe && !f.cibles.length) return setErr('Dites à qui elle s’adresse (au moins un public), ou choisissez « Tout le monde ».');
    setEnvoi(true);
    const d = { ...f, gratuit: f.gratuit, cibles: f.cibles };
    const r = initial ? await sb.rpc('modifier_ressource', { p_id: initial.id, d }) : await sb.rpc('proposer_ressource', { d });
    setEnvoi(false);
    if (r.error) return setErr(messageErreur(r.error));
    onFini(initial ? 'Ressource mise à jour.' : equipe ? 'Ressource ajoutée : les familles concernées la voient dès maintenant.' : 'Merci ! Le pôle concerné la vérifie avant de la proposer aux familles.');
  };

  return (
    <div className="panneau res-form" style={{ display: 'grid', gap: 12 }}>
      <h3 style={{ margin: 0 }}>{initial ? 'Modifier la ressource' : equipe ? 'Ajouter une ressource' : 'Proposer une bonne adresse'}</h3>
      {!pole && (
        <Champ label="Pour quel pôle ?">
          <Puces multiple={false} label="Pôle" valeur={f.pole_id} onChange={(v) => maj('pole_id', v)}
            options={POLES.filter((p) => !['communication', 'finances'].includes(p.id)).map((p) => [p.id, p.nom])} />
        </Champ>)}
      <Champ label="Nom"><input className="input" value={f.titre} maxLength={140} onChange={(e) => maj('titre', e.target.value)} placeholder="Ex. formations gratuites au numérique" /></Champ>
      <div className="grille2">
        <Champ label="Qui le propose" facultatif><input className="input" value={f.organisme} maxLength={120} onChange={(e) => maj('organisme', e.target.value)} placeholder="Organisme, ville, association" /></Champ>
        <Champ label="Lien du site" facultatif><input className="input" type="url" inputMode="url" value={f.lien} onChange={(e) => maj('lien', e.target.value)} placeholder="https://…" /></Champ>
      </div>
      <Champ label="Ce qu’on y trouve" facultatif aide="Deux phrases simples suffisent.">
        <textarea className="input" rows={3} maxLength={600} value={f.description} onChange={(e) => maj('description', e.target.value)} />
      </Champ>
      {equipe && (<>
        <Champ label="Pour qui ?" aide="La ressource apparaît seulement dans l’espace des familles concernées.">
          <Puces label="Public" valeur={f.cibles} onChange={(v) => maj('cibles', v)} options={CIBLES} />
        </Champ>
        <div className="grille2">
          <Champ label="Âge minimum" facultatif><input className="input" inputMode="numeric" value={f.age_min} onChange={(e) => maj('age_min', e.target.value.replace(/\D/g, '').slice(0, 3))} /></Champ>
          <Champ label="Âge maximum" facultatif><input className="input" inputMode="numeric" value={f.age_max} onChange={(e) => maj('age_max', e.target.value.replace(/\D/g, '').slice(0, 3))} /></Champ>
        </div>
      </>)}
      <div className="grille2">
        <Champ label="Adresse" facultatif><ChampAdresse label="Adresse" valeur={f.lieu} maxLength={160} onChange={(v) => maj('lieu', v)} placeholder="Tapez le début de l’adresse, ou « En ligne »" /></Champ>
        <Champ label="Où" facultatif>
          <select className="input" value={f.zone} onChange={(e) => maj('zone', e.target.value)}>
            <option value="">—</option>{ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </Champ>
      </div>
      <div className="grille2">
        <Champ label="Gratuit ?" facultatif>
          <Puces multiple={false} label="Gratuit" valeur={f.gratuit === null ? '' : f.gratuit ? 'oui' : 'non'}
            onChange={(v) => maj('gratuit', v === '' ? null : v === 'oui')} options={[['oui', 'Gratuit'], ['non', 'Payant']]} />
        </Champ>
        <Champ label="Date limite d’inscription" facultatif><input className="input" type="date" value={f.date_limite ?? ''} onChange={(e) => maj('date_limite', e.target.value)} /></Champ>
      </div>
      {err && <p className="erreur" role="alert">{err}</p>}
      <div className="fa-boutons fa-actions">
        <button className="btn" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : initial ? 'Enregistrer' : equipe ? 'Ajouter' : 'Proposer'}</button>
        <button className="btn o" disabled={envoi} onClick={onAnnuler}>Annuler</button>
      </div>
    </div>
  );
}
