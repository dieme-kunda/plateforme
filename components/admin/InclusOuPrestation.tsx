'use client';
/** Aide « Inclus ou prestation ? » du parcours juridique (back-office, lot L2b).
 *  Deux blocs distincts avec des exemples, pour orienter sans hésiter ; une réponse type pour chaque cas ;
 *  « Orienter vers l'avocate » crée la proposition de rendez-vous en un clic (la famille confirme ses disponibilités). */
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { INCLUS, PRESTATION, DOMAINES } from '@/components/avocate/commun';
import '@/components/avocate/avocate.css';
import { Ico, messageErreur } from './outils';

const TEXTE_INCLUS = (prenom: string) => `Bonjour ${prenom},\nBonne nouvelle : ce que vous demandez fait partie de l’accompagnement offert aux membres. Nous vous informons, vous conseillons, vous orientons vers le bon organisme et vous aidons dans vos démarches, gratuitement.\nNous revenons vers vous très vite avec la suite.`;

export default function InclusOuPrestation({ demande, prenom, inserer, fait }: { demande: string; prenom?: string; inserer?: (t: string) => void; fait: () => void }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [type, setType] = useState<'rdv' | 'contrat'>('rdv');
  const [domaine, setDomaine] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const orienter = async () => {
    if (!(await confirmer({ question: `Proposer un rendez-vous avec l’avocate à ${prenom || 'la famille'} ?`,
      detail: 'Un message part dans les échanges ; la famille confirme ses disponibilités dans son espace. Vous ne verrez pas la suite : elle reste entre la famille et l’avocate.', oui: 'Proposer' }))) return;
    setEnvoi(true);
    const { data, error } = await sb.rpc('orienter_vers_avocate', { p_demande: demande, p_type: type, p_domaine: type === 'rdv' ? domaine || null : null });
    setEnvoi(false);
    if (error) { toast(/function|schema cache/i.test(error.message ?? '') ? 'La passerelle vers l’avocate n’est pas encore installée.' : messageErreur(error), { type: 'err' }); return; }
    toast(`Proposition envoyée (${(data as { numero?: string })?.numero ?? 'numéro à venir'}).`); fait();
  };
  return (
    <section className="panneau ad-pile" aria-labelledby="t-inclus">
      <button type="button" className="ad-aide-bascule" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)} style={{ display: 'flex', gap: 10, alignItems: 'center', background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
        <Ico n="lampe" /><span><b id="t-inclus">Inclus ou prestation ?</b><br /><span className="small">Ce que fait le pôle gratuitement, ce qui se fait avec l’avocate</span></span>
      </button>
      {ouvert && (<>
        <div className="av-deux">
          <div className="av-bloc inclus"><p className="av-qui">Inclus pour les membres · gratuit</p>
            <ul>{INCLUS.map((x) => <li key={x}>{x}</li>)}</ul>
            {inserer && <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => inserer(TEXTE_INCLUS(prenom || ''))}>Insérer la réponse « inclus »</button>}
          </div>
          <div className="av-bloc presta"><p className="av-qui">Prestation de l’avocate · facturée par elle</p>
            <ul>{PRESTATION.map((x) => <li key={x}>{x}</li>)}</ul>
            <div className="puces" role="radiogroup" aria-label="Type">
              {([['rdv', 'Rendez-vous'], ['contrat', 'Contrat à relire']] as const).map(([k, l]) => <button key={k} type="button" role="radio" className="puce-choix" aria-checked={type === k} onClick={() => setType(k)}>{l}</button>)}</div>
            {type === 'rdv' && <select className="input" value={domaine} onChange={(e) => setDomaine(e.target.value)} aria-label="Domaine (facultatif)">
              <option value="">Domaine : la famille choisira</option>{DOMAINES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
            <button type="button" className="btn sm" style={{ justifySelf: 'start' }} disabled={envoi} onClick={orienter}>{envoi ? 'Envoi…' : 'Orienter vers l’avocate'}</button>
          </div>
        </div>
        <p className="small muted" style={{ margin: 0 }}>Les réponses types « Inclus pour les membres » et « Prestation de l’avocate » sont aussi dans « Prochaine étape ». N’écrivez aucun tarif : l’avocate présente sa convention d’honoraires à la famille.</p>
      </>)}
    </section>
  );
}
