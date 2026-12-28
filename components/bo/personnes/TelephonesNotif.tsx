'use client';
// « Qui reçoit les notifications » (rubrique Personnes, #telephones) : décision du président du 28/12 (18 h 09), point 4.
// Pour la présidence, le secrétariat et la direction du pôle Communication (la base tranche : notifications_telephones()).
// Le nombre d'adultes dont au moins un appareil reçoit les notifications, puis la liste nominative de ceux à relancer
// (prénom, nom, numéro de membre, dernière relance). Jamais de détail d'appareil, jamais d'adresse. Les mineurs ne sont pas
// listés : leurs parents s'en occupent. « Relancer » passe par relancer_notifications() : une notification « Activez les
// notifications sur votre téléphone » (cloche + e-mail sans texte), heures calmes, plafond et désinscription respectés,
// une relance par personne tous les 7 jours.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fonctionManquante, messageBase } from '@/lib/bo/api';
import { Avatar, Bientot, EnTetePage } from '@/components/bo/commun';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import './telephones.css';

type Personne = { id: string; prenom: string | null; nom: string | null; numero_membre: string | null; inscrit_le: string | null;
  relance_le: string | null; par_email: boolean; relancable: boolean; moi?: boolean };
type Etat = { adultes: number; avec_appareil: number; sans_appareil: number; a_relancer: Personne[]; regles: string };

const date = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
const pl = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

export default function TelephonesNotif() {
  const sb = useMemo(() => createClient(), []);
  const [e, setE] = useState<Etat | null>(null);
  const [err, setErr] = useState('');
  const [absente, setAbsente] = useState(false);
  const [envoi, setEnvoi] = useState<string | null>(null);

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('notifications_telephones');
    if (error) { if (fonctionManquante(error)) setAbsente(true); else setErr(messageBase(error)); return; }
    setErr(''); setE(data as Etat);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const relancer = async (ids: string[] | null, qui: string) => {
    if (ids === null && !(await confirmer({ question: `Relancer ${qui} ?`, detail: 'Elles recevront « Activez les notifications sur votre téléphone », dans leur cloche et par e-mail si elles l’acceptent. Rien ne part entre 21 h et 8 h.', oui: 'Relancer', non: 'Annuler' }))) return;
    setEnvoi(ids?.[0] ?? 'tous');
    const { data, error } = await sb.rpc('relancer_notifications', { p_profils: ids });
    setEnvoi(null);
    if (error) { toast(messageBase(error), { type: 'err' }); return; }
    const n = Number((data as { relancees?: number })?.relancees ?? 0);
    toast(n ? `${pl(n, 'relance envoyée', 'relances envoyées')}. Elles partent tout de suite, ou à 8 h si c’est la nuit.` : 'Personne à relancer pour le moment (une relance tous les 7 jours au plus).');
    charger();
  };

  if (absente) return <Bientot titre="Qui reçoit les notifications" texte="Cet écran arrive avec la prochaine mise à jour de la base." />;
  if (err) return <p className="erreur" role="alert">{err}</p>;
  if (!e) return <p className="muted" role="status">Chargement…</p>;

  const pct = e.adultes ? Math.round((100 * e.avec_appareil) / e.adultes) : 0;
  const relancables = e.a_relancer.filter((p) => p.relancable);
  return (
    <div className="tn">
      <EnTetePage id="tn-titre" titre="Qui reçoit les notifications"
        texte="Une personne sans notification voit tout dans sa cloche, mais son téléphone ne sonne pas. Relancez-la : on lui explique comment faire en une minute." />

      <section className="tn-chiffre" aria-label="Où on en est">
        <p className="tn-grand"><b>{e.avec_appareil}</b> sur {e.adultes}</p>
        <p>{e.avec_appareil > 1 ? 'adultes reçoivent' : 'adulte reçoit'} les notifications sur au moins un appareil.</p>
        <div className="tn-barre" role="img" aria-label={`${pct} %`}><span style={{ width: `${pct}%` }} /></div>
        <p className="tn-petit">{pl(e.sans_appareil, 'adulte n’a', 'adultes n’ont')} encore rien activé. Les mineurs ne sont pas comptés : leurs parents s’en occupent.</p>
      </section>

      <section aria-labelledby="tn-liste">
        <div className="tn-liste-tete">
          <h2 id="tn-liste">À relancer <span className="tn-compte">{e.a_relancer.length}</span></h2>
          {relancables.length > 1 && (
            <button type="button" className="btn" disabled={!!envoi} onClick={() => relancer(null, pl(relancables.length, 'personne', 'personnes'))}>
              {envoi === 'tous' ? 'Envoi…' : `Relancer les ${relancables.length}`}</button>)}
        </div>
        {e.a_relancer.length === 0 ? <p className="tn-vide">Tout le monde reçoit les notifications. Bravo.</p> : (
          <ul className="tn-liste">
            {e.a_relancer.map((p) => (
              <li key={p.id}>
                <Avatar cle={p.id} prenom={p.prenom} nom={p.nom} taille="m" />
                <span className="tn-qui">
                  <b>{[p.prenom, p.nom].filter(Boolean).join(' ') || 'Membre'}</b>
                  <small>{[p.numero_membre, p.relance_le ? `Relancé le ${date(p.relance_le)}` : 'Jamais relancé',
                    !p.par_email && 'Cloche seulement (pas d’e-mail)'].filter(Boolean).join(' · ')}</small>
                </span>
                {p.moi ? <span className="tn-moi">C’est vous : ouvrez votre espace sur votre téléphone.</span> : (
                  <button type="button" className="btn o tn-bouton" disabled={!p.relancable || !!envoi} onClick={() => relancer([p.id], '')}
                    aria-label={`${p.relancable ? 'Relancer' : 'Relancé'} ${p.prenom ?? ''} ${p.nom ?? ''}`.trim()}>
                    {envoi === p.id ? 'Envoi…' : p.relancable ? 'Relancer' : 'Relancé'}</button>)}
              </li>))}
          </ul>)}
        <p className="tn-regles">{e.regles}</p>
      </section>
    </div>
  );
}
