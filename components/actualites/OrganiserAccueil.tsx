'use client';
/**
 * « Organiser la une » (back-office, Activités et annonces) : le seul outil de « À la une » (décision du président, 28/12) : 3 contenus au
 * plus, chacun avec une date de fin ; ils passent en tête des Nouvelles. Les pôles proposent ce qui est à eux, la Communication, le
 * secrétariat et le gouvernement fixent l'ordre. Base : accueil_a_organiser() (accueil_fil : une ligne par contenu, places),
 * ordonner_accueil(cles), mettre_sur_accueil, retirer_de_l_accueil ; la base refuse un 4e contenu.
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
  const [d, setD] = useState<{ peut_ordonner: boolean; en_avant: EnAvant[]; candidats: Candidat[]; max?: number; places?: number } | null | 'non'>(null);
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
  // Le compteur compte toute la maison : un pôle ne voit que ses contenus dans la liste, mais la une est commune (3 places).
  const max = d.max ?? 3;
  const total = typeof d.places === 'number' ? Math.max(max - d.places, ordre.length) : ordre.length;
  const autres = total - ordre.length;

  return (
    <section className="oa" aria-labelledby="oa-t">
      <h2 id="oa-t" className="oa-titre">Organiser la une</h2>
      <p className="oa-aide">{d.peut_ordonner
        ? '« À la une » passe en tête des Nouvelles, sur le site et dans l’espace : 3 contenus au plus, chacun avec une date de fin. Les pôles proposent, vous arbitrez.'
        : 'Ce que votre pôle veut mettre à la une, avec une date de fin (3 contenus au plus pour toute la maison). La Communication en fixe l’ordre.'}</p>

      <h3 className="oa-sous">À la une maintenant · {total} sur {max}</h3>
      {!d.peut_ordonner && total > ordre.length && (
        <p className="oa-aide">{ordre.length === 0
          ? (autres === 1
            ? 'Ce contenu ne vient pas de votre pôle : il a été mis à la une par un autre pôle ou par la Communication.'
            : 'Aucun ne vient de votre pôle : ils ont été mis à la une par d’autres pôles ou par la Communication.')
          : `${ordre.length} ${ordre.length > 1 ? 'viennent' : 'vient'} de votre pôle ; ${autres === 1
            ? 'l’autre vient d’un autre pôle ou de la Communication.'
            : `les ${autres} autres viennent d’autres pôles ou de la Communication.`}`}</p>)}
      {ordre.length === 0 ? (total === 0 && <p className="oa-vide">Rien n’est mis en avant pour l’instant.</p>) : (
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

      <h3 className="oa-sous">À mettre à la une</h3>
      {d.places === 0 && <p className="oa-vide">La une est pleine : retirez un contenu, ou attendez qu’il arrive à sa date de fin.</p>}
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
