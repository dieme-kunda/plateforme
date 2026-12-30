'use client';
/**
 * Côté famille (lot « deuil », deuil_appels_famille) : « Ansoumana, de la maison, vous a appelé jeudi 31 décembre à 20 h 20 »,
 * « La maison a essayé de vous joindre… », « La maison vous rappelle … (heure de Paris, 20 h chez vous) », le prénom de
 * l'accompagnant, et « Prévenir le Village » avec son accord (le texte qui part est fixe et lui est montré avant).
 */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { Picto } from '@/components/espace/base';
import { msg, useLecture, type R } from './commun';
import './deuil.css';

export default function AppelsFamille({ demande }: { demande: string }) {
  const sb = createClient();
  const { data: a, indispo, charger } = useLecture<R>('deuil_appels_famille', { p_demande: demande });
  const [voir, setVoir] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  if (indispo || !a) return null;
  const appels = (a.appels as R[]) ?? [];
  const v = a.village as R | null;
  const prevenir = async () => {
    setEnvoi(true);
    const { error } = await sb.rpc('deuil_prevenir_village', { p_dossier: a.dossier_id, p_accord_oral: false });
    setEnvoi(false);
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast('Merci. Le Village est prévenu, avec votre accord.'); setVoir(false); charger();
  };
  if (!appels.length && !a.accompagnant && !(v && (v.possible || v.prevenu_le))) return null;
  return (
    <section className="carte-blanche dl-bloc dl-famille-appels" aria-labelledby="dl-fa-t">
      <h3 id="dl-fa-t">La maison et vous</h3>
      {a.accompagnant && <p><Picto n="accompagne" /> <b>{a.accompagnant}</b> vous accompagne pour ce deuil.</p>}
      {a.prochain_rappel_phrase && <p className="dl-fa-rappel"><b>{a.prochain_rappel_phrase}</b> Gardez votre téléphone près de vous.</p>}
      {appels.length > 0 && <ul className="dl-fa-liste">{appels.slice(0, 3).map((x, i) => <li key={i}>{x.phrase}.</li>)}</ul>}
      {v && v.prevenu_le && <p className="small">L’association du village{v.nom ? ` de ${v.nom}` : ''} a été prévenue, avec votre accord.</p>}
      {v && v.possible && !v.prevenu_le && (!voir ? (
        <div className="dl-fa-village">
          <p>Voulez-vous que la maison prévienne l’association du village{v.nom ? ` de ${v.nom}` : ''} ? Rien ne part sans votre accord.</p>
          <button type="button" className="btn o sm" onClick={() => setVoir(true)}>Voir ce qui sera envoyé</button>
        </div>
      ) : (
        <div className="dl-fa-village">
          <p>Le pôle Village de Diémé Kunda fait le lien avec l’association du village. Il recevra seulement : le nom du défunt s’il est noté, le village{a.accompagnant ? `, et le prénom de votre accompagnant (${a.accompagnant})` : ''} pour proposer son soutien. Jamais la cause du décès ni un détail sur la santé.</p>
          <div className="ad-barre">
            <button type="button" className="btn sm" disabled={envoi} onClick={prevenir}>Oui, prévenez le village</button>
            <button type="button" className="lien" onClick={() => setVoir(false)}>Pas maintenant</button>
          </div>
        </div>
      ))}
    </section>
  );
}
