'use client';
/**
 * Avis de décès (back-office) : préparé à partir des réponses (modèle, aucune IA), validé par la famille ou le capitaine
 * (dans son espace, ou par téléphone, noté avec son nom), puis diffusé aux membres (carnet, actualités, notification de deuil
 * qui passe aussi la nuit, « Je serai présent ») et, si la famille ne l'a pas décoché, sur le site public.
 */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Ico } from '@/components/admin/outils';
import { STATUTS_AVIS } from '@/lib/deuil';
import { Bascule, msg, TexteAvis, type R } from './commun';

export default function Avis({ dossier, recharger }: { dossier: R; recharger: () => void }) {
  const sb = createClient();
  const d = dossier.dossier as R;
  const a = dossier.avis as R;
  const [oral, setOral] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const statut = a.statut as string;
  const diffuse = statut === 'diffuse';
  const option = async (p: R) => {
    const { error } = await sb.rpc('deuil_avis_options', { p_dossier: dossier.id, p });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  const appel = async (fn: string, args: R, ok: string) => {
    setEnvoi(true);
    const { data, error } = await sb.rpc(fn, args);
    setEnvoi(false);
    if (error) { toast(msg(error), { type: 'err' }); return null; }
    toast(ok); recharger(); return data ?? true;
  };
  const valideurs: R[] = [dossier.auteur && { id: dossier.auteur.id, nom: `${dossier.auteur.nom} (a signalé le décès)` }, dossier.capitaine?.compte && { id: dossier.capitaine.id, nom: `${dossier.capitaine.nom} (capitaine)` }].filter(Boolean) as R[];
  const diffuser = async () => {
    if (!(await confirmer({ question: 'Diffuser l’avis maintenant ?', detail: `Tous les membres sont prévenus, même la nuit${d.site_public ? ', et l’avis paraît sur le site public' : ''}. La famille l’a validé.`, oui: 'Diffuser' }))) return;
    await appel('deuil_diffuser', { p_dossier: dossier.id }, 'Avis diffusé. Les membres sont prévenus.');
  };
  const [lib, ton] = STATUTS_AVIS[statut] ?? [statut, ''];
  return (
    <div className="ad-pile">
      <section className="panneau ad-pile" aria-labelledby="dl-avis-t">
        <h2 id="dl-avis-t" className="ad-h2"><Ico n="annonce" /> L’avis de décès <span className={`etq ${ton}`}>{lib}</span></h2>
        {statut === 'a_corriger' && a.message && <p className="dl-bandeau err"><b>La famille demande :</b> {a.message}</p>}
        {statut === 'valide' && <p className="dl-bandeau ok">Validé par {a.valide_nom}{a.oral ? ' (par téléphone)' : ''}. Vous pouvez le diffuser.</p>}
        {diffuse && <p className="dl-bandeau ok">Diffusé le {new Date(a.diffuse_le).toLocaleDateString('fr-FR', { dateStyle: 'long' })}.{a.slug && <> <a href={`/actualites/${a.slug}`} target="_blank" rel="noopener noreferrer">Voir l’avis des membres</a></>}{a.slug_site && <> · <a href={`/actualites/${a.slug_site}`} target="_blank" rel="noopener noreferrer">Voir l’avis du site public</a></>}</p>}
        <p className="small">L’avis porte toujours le nom complet du défunt, son village et la ville où il vivait. La famille choisit le reste ; elle peut tout décocher en relisant. Il porte aussi le rappel de respect et le rappel de soutien (le billet dans l’urne). Jamais de téléphone.</p>
        {!diffuse && <fieldset className="dl-options">
          <legend className="lab">Ce que la famille accepte</legend>
          <div className="puces" role="group" aria-label="Niveau d’information">
            <button type="button" className="puce-choix" aria-pressed={d.niveau_avis === 'maximum'} onClick={() => option({ niveau_avis: 'maximum' })}>Le maximum d’informations</button>
            <button type="button" className="puce-choix" aria-pressed={d.niveau_avis === 'essentiel'} onClick={() => option({ niveau_avis: 'essentiel' })}>Seulement le nom et le village</button>
          </div>
          {d.niveau_avis === 'maximum' && <>
            <Bascule coche={!!d.montrer_conjoint} changer={(v) => option({ montrer_conjoint: v })} aide={d.conjoint ? undefined : 'Notez d’abord son nom (étape 1).'}>« {d.conjoint_lien === 'epouse' ? 'Épouse' : 'Époux'} de {d.conjoint || '…'} »</Bascule>
            <Bascule coche={!!d.montrer_enfants} changer={(v) => option({ montrer_enfants: v })} aide={d.enfants ? undefined : 'Notez d’abord leurs noms (étape 1).'}>Les enfants</Bascule>
            <Bascule coche={!!d.montrer_mineurs} changer={(v) => option({ montrer_mineurs: v })} aide="Prénom seulement, et seulement si la famille le veut.">Les prénoms des enfants mineurs</Bascule>
          </>}
          <Bascule coche={!!d.site_public} changer={(v) => option({ site_public: v })} aide="Coché par défaut : ceux qui ne sont pas inscrits peuvent l’apprendre et rendre visite. Jamais de téléphone.">Publier aussi sur le site public</Bascule>
          {d.site_public && <Bascule coche={!!d.site_sans_adresse} changer={(v) => option({ site_sans_adresse: v })} aide="Sur le site, seule la ville du recueillement apparaît.">Ne pas montrer l’adresse sur le site public</Bascule>}
          <Bascule coche={d.accord_membres === true} changer={(v) => option({ accord_membres: v })}>La famille accepte l’envoi aux membres</Bascule>
          <MotFamille valeur={d.avis_mot ?? ''} enregistrer={(t) => option({ avis_mot: t })} />
        </fieldset>}
        <div className="dl-apercus">
          <div><p className="lab">Aux membres</p><TexteAvis titre={a.textes?.titre} texte={a.textes?.membres} /></div>
          <div><p className="lab">Sur le site public</p>{a.textes?.site ? <TexteAvis titre={a.textes?.titre} texte={a.textes.site} /> : <p className="muted">La famille ne souhaite pas d’avis sur le site public.</p>}</div>
        </div>
      </section>

      {!diffuse && (
        <section className="panneau ad-pile" aria-labelledby="dl-valid-t">
          <h2 id="dl-valid-t" className="ad-h2"><Ico n="ok" /> Validation par la famille</h2>
          <label className="champ"><span>Qui relit l’avis dans son espace ?</span>
            <select className="input" value={dossier.valideur?.id ?? ''} onChange={async (e) => { const { error } = await sb.rpc('deuil_regler_valideur', { p_dossier: dossier.id, p_profil: e.target.value || null }); if (error) toast(msg(error), { type: 'err' }); else recharger(); }}>
              <option value="">Personne (validation par téléphone)</option>
              {valideurs.map((v) => <option key={v.id} value={v.id}>{v.nom}</option>)}
            </select></label>
          <span className="ad-barre">
            <button type="button" className="btn" disabled={envoi || statut === 'a_valider'} onClick={() => appel('deuil_avis_soumettre', { p_dossier: dossier.id }, 'Avis envoyé à la famille pour relecture.')}><Ico n="envoyer" taille={20} /> {statut === 'a_valider' ? 'En relecture chez la famille' : 'Envoyer à la famille pour relecture'}</button>
          </span>
          <form className="dl-oral" onSubmit={(e) => { e.preventDefault(); appel('deuil_avis_valider_oral', { p_dossier: dossier.id, p_qui: oral, p_options: {} }, 'Validation par téléphone notée.').then((x) => x && setOral('')); }}>
            <label className="champ"><span>Ou : validé par téléphone par…</span><input className="input" value={oral} maxLength={120} placeholder="Nom de la personne de la famille" onChange={(e) => setOral(e.target.value)} /></label>
            <button className="btn o sm" disabled={envoi || oral.trim().length < 2}>Noter la validation</button>
          </form>
          <button type="button" className="btn xl" disabled={envoi || statut !== 'valide'} onClick={diffuser}><Ico n="annonce" /> Diffuser l’avis aux membres{d.site_public ? ' et sur le site' : ''}</button>
          {statut !== 'valide' && <p className="small">Le bouton s’active quand la famille ou le capitaine a validé.</p>}
        </section>
      )}

      {diffuse && (
        <section className="panneau ad-pile" aria-labelledby="dl-maj-t">
          <h2 id="dl-maj-t" className="ad-h2"><Ico n="relance" /> Mises à jour envoyées</h2>
          {(dossier.maj as R[])?.length ? <ul className="dl-majs">{(dossier.maj as R[]).map((m, i) => <li key={i}><small>{new Date(m.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</small> {m.texte}</li>)}</ul>
            : <p className="muted">Aucune pour le moment. Changez une date dans le calendrier : les membres sont prévenus.</p>}
          <span className="ad-barre">
            {a.slug_site && <button type="button" className="btn o sm" onClick={async () => { if (await confirmer({ question: 'Retirer l’avis du site public ?', oui: 'Retirer' })) appel('deuil_retirer_avis', { p_dossier: dossier.id, p_site_seulement: true }, 'Retiré du site public.'); }}>Retirer du site public</button>}
            <button type="button" className="lien danger" onClick={async () => { if (await confirmer({ question: 'Retirer l’avis ?', detail: 'Il disparaît des actualités et du site. Les membres déjà prévenus ne reçoivent rien de plus.', oui: 'Retirer', danger: true })) appel('deuil_retirer_avis', { p_dossier: dossier.id, p_site_seulement: false }, 'Avis retiré.'); }}>Retirer l’avis</button>
          </span>
        </section>
      )}
    </div>
  );
}

function MotFamille({ valeur, enregistrer }: { valeur: string; enregistrer: (t: string) => void }) {
  const [t, setT] = useState(valeur);
  return (
    <form className="dl-oral" onSubmit={(e) => { e.preventDefault(); enregistrer(t); }}>
      <label className="champ"><span>Une phrase de la famille (facultatif)</span><input className="input" value={t} maxLength={300} onChange={(e) => setT(e.target.value)} /></label>
      <button className="btn o sm" disabled={t === valeur}>Enregistrer</button>
    </form>
  );
}
