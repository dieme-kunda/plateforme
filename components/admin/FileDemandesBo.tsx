'use client';
// File des demandes par liste_demandes_bo() : numéro DOS-, personne, objet, statut, référent, et « Dossier » d'un appui.
// Sert à qui n'a pas l'écran de traitement (secrétariat : résumé pour réorienter ; présidence sans rôle technique).
// La base donne le niveau de lecture de chaque ligne ; une ligne de santé reste « Accompagnement confidentiel », sans nom.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { STATUTS_DEMANDE, fmtDate } from '@/lib/donnees';
import { erreurDossier, paramDossier } from '@/lib/dossier';
import { Chargement, Ico, Puces, Vide, useAdmin, type R } from './outils';

type Etat = 'ouvertes' | 'terminees' | 'toutes';

/** `param` : #demandes/<id> (lien d'une notification) ouvre le dossier de la personne sur cette demande.
 *  `repli` : écran affiché tant que la base n'a pas liste_demandes_bo (avant la mise à jour). */
export default function FileDemandesBo({ param, repli }: { param?: string; repli?: (demande?: string) => ReactNode }) {
  const sb = createClient();
  const { aller } = useAdmin();
  const [etat, setEtat] = useState<Etat>('ouvertes');
  const [pole, setPole] = useState('');
  const [lignes, setLignes] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [absente, setAbsente] = useState(false);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('liste_demandes_bo', { p_pole: null, p_etat: etat });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') setAbsente(true);
      setErr(erreurDossier(error, 'La liste n’a pas pu être chargée.')); setLignes([]); return;
    }
    setErr(''); setLignes((data as R[]) ?? []);
  }, [sb, etat]);
  // Lien direct vers une demande : on ouvre le dossier de la personne, la demande mise en avant
  const traiter = param?.startsWith('traiter/') ? param.slice(8) : undefined; // demande que je traite comme référent (écran de traitement)
  useEffect(() => {
    if (!param || traiter || !lignes) return;
    const l = lignes.find((x) => x.id === param);
    const cible = l && l.niveau !== 'confidentiel' ? paramDossier({ personne: l.personne_id, demande: l.id }) : null;
    if (cible) aller('dossier', cible);
    else if (etat !== 'toutes' && !l) setEtat('toutes');
  }, [param, traiter, lignes, aller, etat]);
  if (traiter && repli) return <>{repli(traiter)}</>;
  if (absente && repli) return <>{repli()}</>;
  useEffect(() => { setLignes(null); charger(); }, [charger]);
  const poles = useMemo(() => [...new Map((lignes ?? []).filter((l) => l.pole_id).map((l) => [l.pole_id, l.pole ?? l.pole_id])).entries()], [lignes]);
  const vues = (lignes ?? []).filter((l) => !pole || l.pole_id === pole);

  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Accompagnement</p><h1>Demandes</h1></div></header>
      <p className="ad-resume">Chaque demande est un dossier numéroté. Le contenu et les échanges restent au pôle qui la traite ; vous voyez ce que vos droits permettent.</p>
      <Puces label="État" valeur={etat} changer={setEtat} options={[['ouvertes', 'En cours'], ['terminees', 'Terminées'], ['toutes', 'Toutes']]} />
      {poles.length > 1 && (
        <label className="champ" style={{ maxWidth: 360 }}><span>Pôle</span>
          <select className="input" value={pole} onChange={(e) => setPole(e.target.value)}>
            <option value="">Tous les pôles</option>{poles.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>)}
      {err && <p className="erreur" role="alert">{err}</p>}
      {!lignes ? <Chargement /> : !vues.length ? (!err && <Vide titre="Aucune demande." texte="Rien dans cette liste pour le moment." />) : (
        <ul className="ad-liste">
          {vues.map((l) => {
            const conf = l.niveau === 'confidentiel';
            const cible = !conf ? paramDossier({ personne: l.personne_id, demande: l.id }) : null;
            return (
              <li key={l.id} className="ad-item">
                <div className="ad-item-txt">
                  <span className="ad-cd-haut">
                    {l.numero && <span className="ad-do-num">{l.numero}</span>}
                    <span className="pastille">{STATUTS_DEMANDE[l.statut] ?? l.statut}</span>
                    {l.urgente && <span className="pastille err">Urgent</span>}
                    {l.en_retard && <span className="pastille err">En retard</span>}
                    {conf && <span className="pastille"><Ico n="cadenas" taille={18} /> Confidentiel</span>}
                  </span>
                  <b>{conf ? 'Accompagnement confidentiel' : (l.personne || 'Sans nom')}</b>
                  <span>{[conf ? '' : (l.objet || l.service), l.pole, fmtDate(l.created_at, { dateStyle: 'medium' })].filter(Boolean).join(' · ')}</span>
                  {!conf && <span className="small">{[l.referent ? `Référent : ${l.referent}` : 'Sans référent', l.par_un_proche && l.auteur ? `demandé par ${l.auteur}` : ''].filter(Boolean).join(' · ')}</span>}
                </div>
                {cible && <div className="ad-item-actions"><button className="btn o sm" onClick={() => aller('dossier', cible)}><Ico n="dossier" taille={22} /> Dossier{l.autres_dossiers ? ` (${l.autres_dossiers + 1})` : ''}</button></div>}
              </li>);
          })}
        </ul>)}
    </div>
  );
}
