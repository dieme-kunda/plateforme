'use client';
// Les feuilles de Ma journée : la permanence décès (appeler la famille, noter l'appel), la réponse à un relais reçu
// (« Pas possible » avec une raison, ou la réponse quand c'est fait), les nouveaux inscrits à accueillir.
// Rien de nouveau en base : permanence_deces_contact / permanence_noter_appel (L5), repondre_relais_pole (socle),
// marquer_accueilli (L4). Le relais se traite ici : le pôle qui reçoit ne voit que ce qu'il faut pour aider.
import { paysProbable } from '@/lib/telephone';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { repondreRelais, messageBase, fonctionManquante } from '@/lib/bo/api';
import type { ElementJournee } from '@/lib/bo/types';
import type { LigneATraiter } from '@/components/admin/ATraiter';
import { rafraichirATraiter } from '@/components/admin/ATraiter';
import { telNet, whatsapp, useAdmin, type R, telVu } from '@/components/admin/outils';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import Avatar from '@/components/bo/commun/Avatar';
import { useBandeau } from '@/components/bo/commun/Bandeau';

/** Permanence décès : le numéro de la famille, puis « Famille jointe » ou « Pas de réponse ». */
export function FeuillePermanence({ ligne, fermer }: { ligne: LigneATraiter | null; fermer: () => void }) {
  const sb = createClient();
  const { montrer } = useBandeau();
  const [c, setC] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const demande = ligne?.demande_id ?? null;
  useEffect(() => {
    setC(null); setErr('');
    if (!demande) return;
    sb.rpc('permanence_deces_contact', { p_demande: demande }).then(({ data, error }) => {
      if (error) setErr(messageBase(error, 'Le numéro n’a pas pu être lu.')); else setC(data as R);
    });
  }, [demande]); // eslint-disable-line react-hooks/exhaustive-deps
  const noter = async (joint: boolean) => {
    if (!demande) return;
    setEnvoi(true);
    const { error } = await sb.rpc('permanence_noter_appel', { p_demande: demande, p_joint: joint, p_note: null });
    setEnvoi(false);
    if (error) { setErr(messageBase(error)); return; }
    montrer(joint ? 'Appel noté : le pôle Solidarité est prévenu.' : 'Noté : vous rappellerez la famille.');
    rafraichirATraiter();
    fermer();
  };
  const tel = c?.telephone as string | null | undefined;
  return (
    <Feuille titre="Permanence décès" sousTitre={c ? [c.nom || c.prenom || 'La famille', c.numero].filter(Boolean).join(', ') : undefined}
      ouverte={!!ligne} fermer={fermer}
      pied={c ? [<button key="n" type="button" className="bo-btn contour" disabled={envoi} onClick={() => noter(false)}>Pas de réponse</button>,
        <button key="o" type="button" className="bo-btn" disabled={envoi} onClick={() => noter(true)}>Famille jointe</button>] : undefined}>
      <div className="bo-j-feuille">
        {err && <p className="bo-j-erreur" role="alert">{err}</p>}
        {!c && !err && <p className="bo-meta" role="status">Lecture du numéro…</p>}
        {c && (tel ? <>
          <a className="bo-btn large" href={`tel:${telNet(tel, paysProbable(c))}`}><Icone n="tel" />Appeler le {telVu(tel, paysProbable(c))}</a>
          {whatsapp(tel, paysProbable(c)) && <a className="bo-btn contour large" href={whatsapp(tel, paysProbable(c))!} target="_blank" rel="noopener noreferrer"><Icone n="bulle" />WhatsApp</a>}
        </> : <p>Pas de numéro dans la fiche : voyez avec la direction Solidarité.</p>)}
        <p className="bo-meta">Vous ne lisez pas la demande : la direction Solidarité la suit. Votre appel lui est signalé.</p>
        {demande && <a className="bo-btn contour" href={`/admin#deuil/${demande}`} onClick={fermer}><Icone n="horloge" />Rappeler à une heure convenue, confier le deuil</a>}
      </div>
    </Feuille>
  );
}

/** Relais reçu : « Pas possible » (une raison courte) ou la réponse quand c'est fait (« Répondre »). */
export function FeuilleRelais({ relais, mode, fermer, apres }: { relais: ElementJournee | null; mode: 'pas_possible' | 'fait'; fermer: () => void; apres: () => void }) {
  const { montrer } = useBandeau();
  const [texte, setTexte] = useState('');
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => { setTexte(''); setErr(''); }, [relais, mode]);
  const envoyer = async () => {
    if (!relais?.accompagnement_id) return;
    if (!texte.trim()) { setErr(mode === 'fait' ? 'Écrivez votre réponse en une ou deux phrases.' : 'Dites en quelques mots pourquoi ce n’est pas possible.'); return; }
    setEnvoi(true);
    const { error } = await repondreRelais(createClient(), relais.accompagnement_id, mode, texte.trim());
    setEnvoi(false);
    if (error) { setErr(messageBase(error)); return; }
    montrer(mode === 'fait' ? 'Réponse envoyée : le pôle qui suit la demande la reçoit.' : 'C’est noté : le pôle qui suit la demande est prévenu.');
    fermer(); apres();
  };
  const id = 'bo-j-relais-texte';
  return (
    <Feuille titre={mode === 'fait' ? 'Répondre au relais' : 'Ce relais n’est pas possible'} sousTitre={relais?.titre} ouverte={!!relais} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="e" type="button" className="bo-btn" disabled={envoi} onClick={envoyer}>{mode === 'fait' ? 'Envoyer la réponse' : 'Prévenir le pôle'}</button>]}>
      <div className="bo-j-feuille">
        {relais?.raison && <p className="bo-meta">{relais.raison}{relais.numero ? `, ${relais.numero}` : ''}.</p>}
        <label htmlFor={id} className="bo-j-label">{mode === 'fait' ? 'Votre réponse' : 'Pourquoi ce n’est pas possible'}</label>
        <textarea id={id} className="bo-j-champ" rows={4} maxLength={mode === 'fait' ? 1000 : 200} value={texte} onChange={(e) => setTexte(e.target.value)}
          aria-describedby={err ? 'bo-j-relais-err' : undefined} />
        <p className="bo-meta">Jamais de religion, de nationalité, de titre de séjour ni de numéro de compte.</p>
        {err && <p id="bo-j-relais-err" className="bo-j-erreur" role="alert">{err}</p>}
      </div>
    </Feuille>
  );
}

/** Nouveaux inscrits à accueillir (bureau) : un appel ou un message de bienvenue, puis « Accueilli·e » (annulable quelques secondes).
 *  (bureau_releve, P25-3/P25-6) nouveaux_a_accueillir() complète chaque ligne : téléphone si la personne l'a autorisé, date d'inscription,
 *  « Mineur · contacter le parent » ; un message de bienvenue prêt à envoyer. */
const BIENVENUE = (prenom: string) => `Bonjour ${prenom}, bienvenue dans la maison Diémé Kunda ! Je suis du bureau. Si vous avez une question sur votre espace, votre carte ou les activités, répondez-moi ici. À bientôt au forum du 17 janvier.`;
export function FeuilleInscrits({ ouverte, fermer, lignes, total }: { ouverte: boolean; fermer: () => void; lignes: LigneATraiter[]; total: number }) {
  const { aller } = useAdmin();
  const { montrer } = useBandeau();
  const [err, setErr] = useState('');
  const [infos, setInfos] = useState<Record<string, R>>({});
  const [faits, setFaits] = useState<string[]>([]);
  useEffect(() => {
    if (!ouverte) return;
    setFaits([]);
    createClient().rpc('nouveaux_a_accueillir').then(({ data }) => {
      if (Array.isArray(data)) setInfos(Object.fromEntries((data as R[]).map((x) => [x.id, x])));
    });
  }, [ouverte]);
  const idDe = (x: LigneATraiter) => x.profil_id || (x.url ?? '').split('#dossier/m/')[1]?.split('/')[0];
  const accueillir = async (x: LigneATraiter) => {
    const id = idDe(x);
    if (!id) return;
    setErr('');
    const sb = createClient();
    const { error } = await sb.rpc('marquer_accueilli', { p_profil: id });
    if (error) { setErr(fonctionManquante(error) ? 'L’accueil arrive avec la mise à jour de la base.' : messageBase(error, 'Cela n’a pas pu être enregistré.')); return; }
    setFaits((f) => [...f, id]);
    montrer('Accueil noté. La ligne disparaît pour tout le bureau.', async () => {
      const { error: e2 } = await sb.rpc('annuler_accueil', { p_profil: id });
      if (e2) { setErr(messageBase(e2, 'L’annulation n’a pas pu être enregistrée.')); return; }
      setFaits((f) => f.filter((y) => y !== id));
      rafraichirATraiter();
    }, 8000);
    rafraichirATraiter();
  };
  const copier = async (texte: string) => { try { await navigator.clipboard.writeText(texte); montrer('Message copié : collez-le dans votre messagerie.'); } catch { /* sans presse-papiers */ } };
  const vues = lignes.filter((x) => !faits.includes(idDe(x) ?? ''));
  return (
    <Feuille titre="Nouveaux inscrits à accueillir" sousTitre="Un appel ou un message de bienvenue, puis « Accueilli·e »." ouverte={ouverte} fermer={fermer}>
      <div className="bo-j-feuille">
        {err && <p className="bo-j-erreur" role="alert">{err}</p>}
        {!vues.length ? <p>Personne à accueillir dans ces deux semaines.</p> : (
          <ul className="bo-j-inscrits">{vues.map((x, i) => {
            const [nom, numero] = x.titre.replace(/^Nouvel inscrit : /, '').split(' · ');
            const [prenom, ...reste] = (nom ?? '').split(' ');
            const dossier = (x.url ?? '').split('#dossier/')[1];
            const info = infos[idDe(x) ?? ''] ?? {};
            const tel = info.telephone as string | undefined;
            const message = BIENVENUE(info.prenom || prenom);
            return (
              <li key={`${x.url}-${i}`}>
                <Avatar cle={x.profil_id || nom} prenom={prenom} nom={reste.join(' ')} taille="m" />
                <span className="txt"><b>{nom}</b>
                  <small>{[numero, info.ville, info.inscrit_le ? `inscrit·e le ${new Date(info.inscrit_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : null].filter(Boolean).join(' · ')}</small>
                  {info.mineur && <small className="bo-j-mineur"><b>Mineur · contacter le parent</b>{info.parent ? ` (${info.parent})` : ''}</small>}
                  {!info.mineur && !tel && info.id && <small>Pas de téléphone partagé : écrivez-lui par la messagerie.</small>}
                </span>
                {!info.mineur && tel && <a className="bo-btn contour petit" href={`tel:${telNet(tel)}`}><Icone n="telephone" />{telVu(tel)}</a>}
                {!info.mineur && tel && <a className="bo-btn contour petit" href={`sms:${telNet(tel)}?&body=${encodeURIComponent(message)}`}>Message</a>}
                {!info.mineur && <button type="button" className="bo-lien" onClick={() => copier(message)}>Copier le message de bienvenue</button>}
                <button type="button" className="bo-btn doux petit" onClick={() => accueillir(x)}><Icone n="coche" />Accueilli·e</button>
                {dossier && <button type="button" className="bo-lien" onClick={() => { fermer(); aller('dossier', dossier); }}>Dossier<span className="bo-sr"> de {nom}</span></button>}
              </li>);
          })}</ul>)}
        {total > lignes.length && <p className="bo-meta">{total} personnes n’ont pas encore été accueillies en tout ; les plus anciennes sont dans le registre.
          {' '}<button type="button" className="bo-lien" onClick={() => { fermer(); aller('membres'); }}>Ouvrir le registre</button></p>}
      </div>
    </Feuille>
  );
}
