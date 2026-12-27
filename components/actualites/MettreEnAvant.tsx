'use client';
/**
 * Bouton « Mettre en avant sur l'accueil » (avec date de fin), réutilisable dans tout écran d'équipe :
 *   <MettreEnAvant objet="ressource" id={r.id} titre={r.titre} />          // L2 : « À trier », bibliothèque du pôle
 *   <MettreEnAvant objet="evenement" id={e.id} titre={e.titre} />          // L1 : Activités
 *   <MettreEnAvant objet="publication" id={a.id} titre={a.titre} />        // L5 : Communication
 * Base : mettre_sur_accueil(objet, id, jusqu_au, public) et retirer_de_l_accueil(objet, id) (lot L6) ;
 * pour une ressource ou une offre, elles passent par mettre_en_avant() du lot L2 (mêmes droits).
 * Valider n'est pas diffuser : ce bouton est un choix à part, jamais automatique.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import './actualites.css';

export type ObjetAccueil = 'publication' | 'evenement' | 'ressource' | 'offre';
const auj = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
const plus = (j: number) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + j * 864e5));

export default function MettreEnAvant({ objet, id, titre, enAvantJusquau, dateLimite, onFait, compact }: {
  objet: ObjetAccueil; id: string; titre?: string;
  /** Date de fin actuelle (AAAA-MM-JJ) si le contenu est déjà en avant */
  enAvantJusquau?: string | null;
  /** Date limite du contenu (ressource) : la mise en avant s'arrête au plus tard ce jour-là */
  dateLimite?: string | null;
  onFait?: () => void; compact?: boolean;
}) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [jusqu, setJusqu] = useState('');
  const [pub, setPub] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const bouton = useRef<HTMLButtonElement>(null);
  const feuille = useRef<HTMLDivElement>(null);
  const max = dateLimite && dateLimite < plus(90) ? dateLimite : plus(90);

  useEffect(() => {
    if (!ouvert) return;
    setJusqu(enAvantJusquau || (plus(14) < max ? plus(14) : max)); setErr('');
    feuille.current?.querySelector<HTMLElement>('input')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert]);
  const fermer = () => { setOuvert(false); setTimeout(() => bouton.current?.focus(), 0); };

  const valider = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setEnvoi(true);
    const { error } = await sb.rpc('mettre_sur_accueil', { p_objet: objet, p_id: id, p_jusqu_au: jusqu, p_public: pub });
    setEnvoi(false);
    if (error) {
      setErr(/function .* does not exist|PGRST202|Could not find the function/i.test(error.message) ? 'La mise en avant arrive avec la prochaine mise à jour de la base.' : messageErreur(error));
      return;
    }
    toast(`Sur l’accueil jusqu’au ${new Date(jusqu).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}. La Communication en fixe l’ordre.`);
    fermer(); onFait?.();
  };
  const retirer = async () => {
    setEnvoi(true);
    const { error } = await sb.rpc('retirer_de_l_accueil', { p_objet: objet, p_id: id });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('Retiré de l’accueil. Le contenu reste publié.'); onFait?.();
  };

  return (
    <>
      {enAvantJusquau ? (
        <span className="mea-etat">
          <span className="mea-badge">Sur l’accueil jusqu’au {new Date(enAvantJusquau).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</span>
          <button ref={bouton} type="button" className="lien" onClick={() => setOuvert(true)}>Changer la date</button>
          <button type="button" className="lien" disabled={envoi} onClick={retirer}>Retirer de l’accueil</button>
        </span>
      ) : (
        <button ref={bouton} type="button" className={`btn o ${compact ? 'sm' : ''} mea-btn`} onClick={() => setOuvert(true)}>Mettre en avant sur l’accueil</button>
      )}
      {ouvert && createPortal(
        <>
          <div className="mea-voile" onClick={fermer} />
          <div className="mea-feuille" role="dialog" aria-modal="true" aria-labelledby={`mea-t-${id}`} ref={feuille}>
            <form onSubmit={valider} className="mea-form">
              <h2 id={`mea-t-${id}`}>Mettre en avant sur l’accueil</h2>
              {titre && <p className="mea-titre">« {titre} »</p>}
              <p className="mea-aide">Le contenu apparaît dans « À la une », sur l’accueil du site et de l’espace membre, jusqu’à la date choisie. La Communication décide de l’ordre.</p>
              <label className="mea-champ">Jusqu’au (inclus)
                <input className="input" type="date" required min={auj()} max={max} value={jusqu} onChange={(e) => setJusqu(e.target.value)} />
              </label>
              {objet === 'ressource' && (
                <label className="mea-case"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />
                  <span>Aussi pour les visiteurs du site (sans compte). Sinon, seuls les membres la voient.</span></label>
              )}
              {objet === 'offre' && <p className="mea-aide">Une offre reste réservée aux porteurs de la carte.</p>}
              {err && <p className="erreur" role="alert">{err}</p>}
              <div className="mea-actions">
                <button type="button" className="btn o" onClick={fermer}>Annuler</button>
                <button className="btn" disabled={envoi || !jusqu}>{envoi ? 'Un instant…' : 'Mettre en avant'}</button>
              </div>
            </form>
          </div>
        </>, document.body
      )}
    </>
  );
}
