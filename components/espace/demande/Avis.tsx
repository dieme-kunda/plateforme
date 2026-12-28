'use client';
// L'avis de fin, en 3 boutons (maquette 08, côté famille) : « Oui, beaucoup », « Un peu », « Pas vraiment ». Stocké par
// donner_avis_demande (bilans_demande.avis). Pour un deuil, la question change (« Vous êtes-vous senti entouré ? »).
// « Pas vraiment » : la direction du pôle rappelle sous 7 jours (la base le prévoit et le dit à la famille).
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { donnerAvis, messageBase } from '@/lib/bo/api';
import type { Avis as AvisCode, EspaceDemande } from '@/lib/bo/types';
import { AVIS, RESULTATS_BILAN } from '@/lib/bo/lexique';
import { I } from './commun';

type Bilan = NonNullable<EspaceDemande['bilan']>;
const ORDRE: AvisCode[] = ['content', 'moyen', 'pas_content'];

export default function Avis({ demande, bilan, recharger }: { demande: string; bilan: Bilan; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [choix, setChoix] = useState<AvisCode | null>(bilan.avis ?? null);
  const [changer, setChanger] = useState(false);
  const [mot, setMot] = useState('');
  const [motOuvert, setMotOuvert] = useState(false);
  const [motEnvoye, setMotEnvoye] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  if (!bilan.avis && !bilan.avis_a_donner) return null;
  const libelle = (a: AvisCode) => (bilan.deuil ? AVIS[a].deuil : AVIS[a].bouton);
  const question = bilan.deuil ? 'Vous êtes-vous senti entouré ?' : 'Cette aide vous a-t-elle servi ?';
  const donner = async (a: AvisCode, m?: string) => {
    setEnvoi(true); setErr('');
    const { error } = await donnerAvis(sb, demande, a, m);
    setEnvoi(false);
    if (error) { setErr(messageBase(error)); return false; }
    setChoix(a); setChanger(false);
    await recharger();
    return true;
  };
  const poser = !choix || changer;
  return (
    <section className="ed-avis" aria-labelledby="ed-avis-q">
      <p className="ed-meta">{RESULTATS_BILAN[bilan.resultat]}.{bilan.phrase ? ` ${bilan.phrase}` : ''}</p>
      <p className="ed-avis-q" id="ed-avis-q">{question}</p>
      {poser ? (<>
        <div className="ed-pilules" role="group" aria-labelledby="ed-avis-q">
          {ORDRE.map((a) => (
            <button key={a} type="button" className="ed-pil" aria-pressed={choix === a} disabled={envoi} onClick={() => donner(a)}>
              {choix === a && <I n="coche" />}{libelle(a)}</button>))}
        </div>
        <p className="ed-meta">Votre réponse aide la maison à mieux accompagner la famille suivante.</p>
      </>) : (<>
        <p className="ed-ok" role="status"><I n="coche" /><span>Votre réponse : « {libelle(choix!)} ». Merci, elle compte.</span></p>
        {choix === 'pas_content' && <p className="ed-meta">La direction du pôle vous appelle dans la semaine pour comprendre ce qu’on aurait dû faire autrement.</p>}
        {!motOuvert && !motEnvoye && <button type="button" className="ed-lien" onClick={() => setMotOuvert(true)}>Ajouter un mot pour l’équipe</button>}
        {motOuvert && (
          <div className="ed-motif">
            <label htmlFor="ed-avis-mot">Un mot pour l’équipe <span style={{ fontWeight: 400 }}>(facultatif)</span></label>
            <textarea id="ed-avis-mot" className="ed-champ" value={mot} maxLength={600} onChange={(e) => setMot(e.target.value)} />
            <div className="ed-pilules">
              <button type="button" className="ed-btn petit" disabled={envoi || !mot.trim()}
                onClick={async () => { if (await donner(choix!, mot.trim())) { setMotOuvert(false); setMotEnvoye(true); } }}>Envoyer</button>
              <button type="button" className="ed-btn contour petit" disabled={envoi} onClick={() => setMotOuvert(false)}>Annuler</button>
            </div>
          </div>)}
        {motEnvoye && <p className="ed-ok"><I n="coche" /><span>Votre mot est parti. Merci.</span></p>}
        <button type="button" className="ed-lien" onClick={() => setChanger(true)}>Changer ma réponse</button>
      </>)}
      {err && <p className="ed-erreur" role="alert">{err}</p>}
    </section>
  );
}
