'use client';
/**
 * « Organiser l'accueil » : pour les pôles (ce qu'ils peuvent pousser), la Communication, le secrétariat et le gouvernement
 * (l'ordre de « À la une »). Base : accueil_a_organiser(), ordonner_accueil(cles), mettre_sur_accueil, retirer_de_l_accueil.
 * Monté dans l'espace (rubrique Actualités) ; le back-office peut le monter tel quel (note pour L4).
 */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import { nomCourt, usePolesCouleurs } from '@/components/activites/commun';
import MettreEnAvant, { type ObjetAccueil } from './MettreEnAvant';
import './actualites.css';

type EnAvant = { cle: string; objet: ObjetAccueil; id: string; titre: string; pole_id?: string; fin?: string; ordre?: number | null; public?: boolean; peut_retirer?: boolean };
type Candidat = { objet: ObjetAccueil; id: string; titre: string; pole_id?: string; quand?: string };
const NOM: Record<ObjetAccueil, string> = { publication: 'Annonce', evenement: 'Activité', ressource: 'Bon plan', offre: 'Offre' };
const jour = (t?: string) => (t ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(new Date(t).getTime() - 1000)) : undefined);

export default function OrganiserAccueil() {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [d, setD] = useState<{ peut_ordonner: boolean; en_avant: EnAvant[]; candidats: Candidat[] } | null | 'non'>(null);
  const [ordre, setOrdre] = useState<EnAvant[]>([]);
  const [change, setChange] = useState(false);
  const [voirTout, setVoirTout] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('accueil_a_organiser');
    if (error || !data) { setD('non'); return; }
    setD(data as any); setOrdre((data as any).en_avant ?? []); setChange(false);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  if (d === null || d === 'non') return null;

  const bouger = (k: number, sens: -1 | 1) => {
    const j = k + sens; if (j < 0 || j >= ordre.length) return;
    const l = [...ordre]; [l[k], l[j]] = [l[j], l[k]]; setOrdre(l); setChange(true);
  };
  const enregistrer = async () => {
    const { error } = await sb.rpc('ordonner_accueil', { p_cles: ordre.map((x) => x.cle) });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('Ordre de l’accueil enregistré.'); charger();
  };
  const nomPole = (id?: string) => { const p = poles.find((x) => x.id === id); return p ? nomCourt(p.nom) : ''; };
  const candidats = voirTout ? d.candidats : d.candidats.slice(0, 6);

  return (
    <section className="oa" aria-labelledby="oa-t">
      <h2 id="oa-t" className="oa-titre">Organiser l’accueil</h2>
      <p className="oa-aide">{d.peut_ordonner
        ? 'Vous fixez l’ordre de « À la une » sur le site et dans l’espace. Les pôles proposent, vous arbitrez.'
        : 'Ce que votre pôle veut pousser sur l’accueil, avec une date de fin. La Communication en fixe l’ordre.'}</p>

      <h3 className="oa-sous">Sur l’accueil maintenant{ordre.length ? ` · ${ordre.length}` : ''}</h3>
      {ordre.length === 0 ? <p className="oa-vide">Rien n’est mis en avant pour l’instant.</p> : (
        <ol className="oa-liste">
          {ordre.map((x, k) => (
            <li key={x.cle} className="oa-ligne">
              <span className="oa-rang" aria-hidden="true">{k + 1}</span>
              <span className="oa-txt"><b>{x.titre}</b>
                <small>{NOM[x.objet]}{nomPole(x.pole_id) ? ` · ${nomPole(x.pole_id)}` : ''}{x.fin && !x.peut_retirer ? ` · jusqu’au ${new Date(jour(x.fin)!).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : ''}{x.public === false ? ' · membres' : ''}</small></span>
              {d.peut_ordonner && (
                <span className="oa-fleches">
                  <button type="button" onClick={() => bouger(k, -1)} disabled={k === 0} aria-label={`Monter « ${x.titre} »`}>↑</button>
                  <button type="button" onClick={() => bouger(k, 1)} disabled={k === ordre.length - 1} aria-label={`Descendre « ${x.titre} »`}>↓</button>
                </span>)}
              {x.peut_retirer && <MettreEnAvant objet={x.objet} id={x.id} titre={x.titre} enAvantJusquau={jour(x.fin)} onFait={charger} compact />}
            </li>))}
        </ol>
      )}
      {d.peut_ordonner && change && (
        <div className="oa-enreg"><button type="button" className="btn" onClick={enregistrer}>Enregistrer l’ordre</button>
          <button type="button" className="btn o" onClick={() => { setOrdre(d.en_avant); setChange(false); }}>Annuler</button></div>)}

      <h3 className="oa-sous">À pousser</h3>
      {d.candidats.length === 0 ? <p className="oa-vide">Aucun contenu publié ou validé à pousser.</p> : (
        <ul className="oa-liste">
          {candidats.map((c) => (
            <li key={`${c.objet}:${c.id}`} className="oa-ligne">
              <span className="oa-txt"><b>{c.titre}</b><small>{NOM[c.objet]}{nomPole(c.pole_id) ? ` · ${nomPole(c.pole_id)}` : ''}</small></span>
              <MettreEnAvant objet={c.objet} id={c.id} titre={c.titre} onFait={charger} compact />
            </li>))}
        </ul>
      )}
      {d.candidats.length > 6 && <button type="button" className="lien" onClick={() => setVoirTout(!voirTout)}>{voirTout ? 'Réduire' : `Voir les ${d.candidats.length} contenus`}</button>}
    </section>
  );
}
