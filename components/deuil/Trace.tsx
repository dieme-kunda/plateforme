'use client';
/**
 * Le dossier garde la trace de tout : appels passés ou non, réponses notées, actions faites ou restantes, papiers reçus,
 * orientations vers les services, messages diffusés. Papiers conservés en sécurité, transmis à un service seulement avec
 * l'accord de la famille (passerelle vers le courrier extérieur, L13). À la clôture : la fiche « Bilan du deuil ».
 */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import { confirmer } from '@/components/Confirmer';
import { Ico } from '@/components/admin/outils';
import Pieces from '@/components/demandes/Pieces';
import CourrierDossier from '@/components/courrier/CourrierDossier';
import { eurD, GENRES_TRACE } from '@/lib/deuil';
import { msg, useLecture, type R } from './commun';

export default function Trace({ dossier, recharger }: { dossier: R; recharger: () => void }) {
  const sb = createClient();
  const { data, charger } = useLecture<R[]>('deuil_chronologie', { p_dossier: dossier.id });
  const [genre, setGenre] = useState('appel');
  const [texte, setTexte] = useState('');
  const [filtre, setFiltre] = useState('tout');
  const d = dossier.dossier as R;
  const noter = async () => {
    const { error } = await sb.rpc('deuil_noter', { p_dossier: dossier.id, p_genre: genre, p_texte: texte });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    setTexte(''); toast('Noté dans la trace.'); charger();
  };
  const accord = async (oui: boolean) => {
    const { error } = await sb.rpc('deuil_accord_papiers', { p_dossier: dossier.id, p_oui: oui });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger(); charger();
  };
  const clore = async () => {
    if (!(await confirmer({ question: 'Clore le dossier et créer le bilan du deuil ?', detail: 'Le bilan reprend les dates, les personnes jointes, les totaux des caisses et les remerciements. Vous pourrez rouvrir le dossier.', oui: 'Clore et créer le bilan' }))) return;
    const { error } = await sb.rpc('deuil_clore', { p_dossier: dossier.id });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast('Dossier clos. Le bilan du deuil est prêt.'); recharger(); charger();
  };
  const rouvrir = async () => {
    const { error } = await sb.rpc('deuil_rouvrir', { p_dossier: dossier.id });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  const lignes = ((data ?? []) as R[]).filter((l) => filtre === 'tout' || l.genre === filtre).sort((a, b) => +new Date(b.le) - +new Date(a.le));
  const restantes = ((dossier.taches as R[]) ?? []).filter((t) => !t.fait_le);
  return (
    <div className="ad-pile">
      {dossier.bilan && <Bilan b={dossier.bilan} rouvrir={rouvrir} />}
      <section className="panneau ad-pile" aria-labelledby="dl-trace-t">
        <h2 id="dl-trace-t" className="ad-h2"><Ico n="journal" /> La trace du dossier</h2>
        <p className="small">Tout ce qui s’est passé, dans l’ordre : on la relit à tout moment, elle est archivée à la fin. {restantes.length ? `${restantes.length} action${restantes.length > 1 ? 's' : ''} restent à faire.` : 'Toutes les actions sont faites.'}</p>
        <form className="dl-trace-form" onSubmit={(e) => { e.preventDefault(); noter(); }}>
          <div className="puces" role="group" aria-label="Que notez-vous ?">
            {(['appel', 'orientation', 'papier', 'note'] as const).map((g) => <button key={g} type="button" className="puce-choix" aria-pressed={genre === g} onClick={() => setGenre(g)}>{GENRES_TRACE[g]}</button>)}
          </div>
          <label className="champ"><span>{genre === 'orientation' ? 'Vers quel service, et pourquoi' : genre === 'papier' ? 'Quel papier (reçu, transmis à qui)' : genre === 'appel' ? 'Qui, et ce qui a été dit' : 'Note'}</span>
            <input className="input" value={texte} maxLength={500} onChange={(e) => setTexte(e.target.value)} />
            <AvisTexte texte={texte} equipe libre /></label>
          <button className="btn sm" disabled={texte.trim().length < 3}>Noter</button>
        </form>
        <div className="puces" role="group" aria-label="Filtrer la trace">
          {['tout', 'appel', 'reponse', 'tache', 'papier', 'orientation', 'diffusion', 'action', 'note'].map((g) => <button key={g} type="button" className="puce-choix" aria-pressed={filtre === g} onClick={() => setFiltre(g)}>{g === 'tout' ? 'Tout' : GENRES_TRACE[g]}</button>)}
        </div>
        {data === undefined ? <p className="muted">Chargement…</p> : !lignes.length ? <p className="muted">Rien pour le moment.</p> : (
          <ol className="dl-trace">
            {lignes.map((l, i) => (
              <li key={i} className={`g-${l.genre}`}>
                <span className="dl-trace-g">{GENRES_TRACE[l.genre] ?? l.genre}</span>
                <span className="dl-trace-t">{l.texte}</span>
                <small>{new Date(l.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}{l.qui ? ` · ${l.qui}` : ''}</small>
              </li>
            ))}
          </ol>
        )}
        <span className="ad-barre">
          <button type="button" className="btn o sm" onClick={() => window.print()}><Ico n="imprimer" taille={20} /> Imprimer la trace</button>
          {!d.clos_le && <button type="button" className="btn sm" onClick={clore}><Ico n="garder" taille={20} /> Clore le dossier et créer le bilan</button>}
        </span>
      </section>

      <section className="panneau ad-pile" aria-labelledby="dl-papiers-t">
        <h2 id="dl-papiers-t" className="ad-h2"><Ico n="dossier" /> Les papiers</h2>
        <p className="small">Certificat de décès, attestation d’assurance, papiers du rapatriement : ils sont gardés en sécurité dans le dossier. On les transmet à un service seulement avec l’accord de la famille.</p>
        <div className="dl-bandeau">{d.accord_papiers === true ? <><Ico n="ok" taille={20} /> La famille accepte que ses papiers soient transmis aux services utiles.</> : d.accord_papiers === false ? 'La famille ne souhaite pas que ses papiers soient transmis.' : 'La famille n’a pas encore répondu pour la transmission des papiers.'}
          <span className="ad-barre"><button type="button" className="btn o sm" onClick={() => accord(true)} disabled={d.accord_papiers === true}>Elle accepte</button><button type="button" className="btn o sm" onClick={() => accord(false)} disabled={d.accord_papiers === false}>Elle refuse</button></span></div>
        <Pieces demande={dossier.demande_id} equipe modifiable={!d.clos_le} natures={['etat_civil', 'identite', 'justificatif', 'courrier', 'autre']} vide="Aucun papier pour le moment. « Demander une pièce » prévient la famille." />
        {d.accord_papiers === true ? <CourrierDossier demande={dossier.demande_id} compact /> : <p className="muted">Le courrier vers les services s’ouvre quand la famille a donné son accord.</p>}
      </section>
    </div>
  );
}

export function Bilan({ b, rouvrir }: { b: R; rouvrir?: () => void }) {
  return (
    <section className="panneau ad-pile dl-bilan" aria-labelledby="dl-bilan-t">
      <h2 id="dl-bilan-t" className="ad-h2"><Ico n="garder" /> Bilan du deuil</h2>
      <p className="small">Créé le {new Date(b.clos_le ?? b.cree_le).toLocaleDateString('fr-FR', { dateStyle: 'long' })}{b.clos_par ? ` par ${b.clos_par}` : ''}. {b.defunt}{b.village ? `, de ${b.village}` : ''}{b.ville ? `, qui vivait à ${b.ville}` : ''}.</p>
      <dl className="dl-bilan-liste">
        <div><dt>Les dates</dt><dd>{(b.dates as R[])?.length ? <ul>{(b.dates as R[]).map((x) => <li key={x.nature}>{x.phrase}{x.presents ? ` (${x.presents} présent${x.presents > 1 ? 's' : ''} annoncé${x.presents > 1 ? 's' : ''})` : ''}</li>)}</ul> : 'Aucune date notée.'}</dd></div>
        <div><dt>Personnes jointes</dt><dd>{(b.joints as string[])?.length ? (b.joints as string[]).join(', ') : 'Aucune.'}{(b.non_joints as string[])?.length ? <><br /><small>Pas jointes : {(b.non_joints as string[]).join(', ')}</small></> : null}</dd></div>
        <div><dt>L’avis</dt><dd>{b.avis?.diffuse_le ? `Diffusé le ${new Date(b.avis.diffuse_le).toLocaleDateString('fr-FR')}${b.avis.site_public ? ', aussi sur le site public' : ''} ; validé par ${b.avis.valide_par ?? 'la famille'}${b.avis.oral ? ' (par téléphone)' : ''}.` : 'Pas diffusé.'}</dd></div>
        <div><dt>Les caisses</dt><dd>{(b.caisses as R[])?.length ? <ul>{(b.caisses as R[]).map((c) => <li key={c.libelle}>{c.libelle} : {eurD(c.entrees)} reçus, {eurD(c.sorties)} sortis</li>)}</ul> : 'Aucune.'}</dd></div>
        <div><dt>Remerciements</dt><dd>{(b.remerciements as R[])?.length ? <ul>{(b.remerciements as R[]).map((l) => <li key={l.nom}><b>{l.nom}</b> : {(l.noms as string[]).join(', ') || 'personne'}</li>)}</ul> : 'Aucune liste.'}</dd></div>
        {(b.taches_restantes as string[])?.length > 0 && <div><dt>Restait à faire</dt><dd>{(b.taches_restantes as string[]).join(' ; ')}</dd></div>}
      </dl>
      <span className="ad-barre"><button type="button" className="btn o sm" onClick={() => window.print()}><Ico n="imprimer" taille={20} /> Imprimer le bilan</button>{rouvrir && <button type="button" className="lien" onClick={rouvrir}>Rouvrir le dossier</button>}</span>
    </section>
  );
}
