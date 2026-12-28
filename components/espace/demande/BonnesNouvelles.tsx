'use client';
// Les bonnes nouvelles, côté membres (maquette 12) : l'annonce publiée par la maison à la demande de la famille (Actualités,
// rubrique « carnet », réservée aux membres) et son événement d'Agenda (réservé aux membres), avec « Je serai présent »
// (inscrire_activite, la fonction existante) et « Ajouter à mon agenda » (le fichier de calendrier existant).
// Jamais de téléphone, ni d'adresse exacte, ni d'affichage public : la base l'interdit (déclencheur bo_annonce_privee) et
// l'écran ne lit que ce que la base ouvre aux membres connectés. Sans annonce récente : rien ne s'affiche.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { telechargerIcs } from '@/app/carte/cache';
import { messageBase } from '@/lib/bo/api';
import '@/components/bo/commun/commun.css';
import './demande.css';
import { I, JourAgenda, jourMots } from './commun';

type Pub = { id: string; titre: string; resume: string | null; publie_le: string };
type Evt = { id: string; slug: string | null; titre: string; lieu: string | null; debut: string; fin: string | null; accroche: string | null };
// Marques écrites par publier_annonce (bo1_socle.sql § 18) : elles distinguent une bonne nouvelle d'un avis de deuil (même rubrique)
const MARQUE_PUB = '%Annoncé à la demande de la famille%';
const MARQUE_EVT = '%La famille donne le lieu exact%';
const heureDe = (d: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit' }).format(new Date(d)).replace(':00', ' h').replace(':', ' h ');

function Evenement({ e, inscrit, basculer }: { e: Evt; inscrit: boolean; basculer: (e: Evt, venir: boolean) => Promise<string | void> }) {
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const agir = async (venir: boolean) => { setEnvoi(true); setErr(''); const x = await basculer(e, venir); setEnvoi(false); if (x) setErr(x); };
  return (
    <article className="ed-evt" aria-labelledby={`ed-evt-${e.id}`}>
      <div className="ed-evt-tete">
        <JourAgenda date={e.debut} />
        <div style={{ minWidth: 0 }}>
          <span className="ty ty-mobiliser"><I n="couple" />Bonne nouvelle</span>
          <h3 className="ed-t" id={`ed-evt-${e.id}`} style={{ margin: '6px 0 0' }}>{e.titre}</h3>
          <p className="ed-l"><I n="horloge" /><span>{jourMots(e.debut)}, à partir de {heureDe(e.debut)}</span></p>
          <p className="ed-l"><I n="lieu" /><span>{e.lieu ? `${e.lieu}. ` : ''}La famille donne le lieu exact à ceux qui viennent.</span></p>
        </div>
      </div>
      <div className="ed-bn-boutons">
        {inscrit
          ? <button type="button" className="ed-btn riz" aria-pressed="true" disabled={envoi} onClick={() => agir(false)}><I n="coche" />Je serai présent</button>
          : <button type="button" className="ed-btn contour" aria-pressed="false" disabled={envoi} onClick={() => agir(true)}><I n="coche" />Je serai présent</button>}
        <button type="button" className="ed-btn contour" onClick={() => telechargerIcs({ slug: e.slug ?? e.id, titre: e.titre, debut: e.debut, fin: e.fin, lieu: e.lieu, description: e.accroche })}>
          <I n="plus" />Ajouter à mon agenda</button>
      </div>
      <p className="ed-sous">{inscrit ? 'C’est noté. Touchez « Je serai présent » pour changer de réponse.' : 'Ajouter : Google, Apple ou Outlook. Vous pouvez changer de réponse.'}</p>
      {err && <p className="ed-erreur" role="alert">{err}</p>}
    </article>
  );
}

export default function BonnesNouvelles({ moi, limite = 2 }: { moi: string; limite?: number }) {
  const sb = useMemo(() => createClient(), []);
  const [pubs, setPubs] = useState<Pub[]>([]);
  const [evts, setEvts] = useState<Evt[]>([]);
  const [inscrits, setInscrits] = useState<Set<string>>(new Set());
  const charger = useCallback(async () => {
    const depuis = new Date(Date.now() - 45 * 86400e3).toISOString();
    const [p, e] = await Promise.all([
      sb.from('publications').select('id,titre,resume,publie_le').eq('publie', true).eq('public', false).eq('rubrique', 'carnet')
        .ilike('contenu', MARQUE_PUB).gte('publie_le', depuis).order('publie_le', { ascending: false }).limit(limite),
      sb.from('evenements').select('id,slug,titre,lieu,debut,fin,accroche').eq('statut', 'publie').eq('public', false)
        .ilike('description', MARQUE_EVT).gte('debut', new Date(Date.now() - 6 * 3600e3).toISOString()).order('debut').limit(limite + 2),
    ]);
    const lp = (p.error ? [] : (p.data as Pub[])) ?? [];
    const le = (e.error ? [] : (e.data as Evt[])) ?? [];
    setPubs(lp); setEvts(le);
    if (le.length) {
      const { data } = await sb.from('inscriptions').select('evenement_id').eq('profil_id', moi).is('annulee_le', null).in('evenement_id', le.map((x) => x.id));
      setInscrits(new Set(((data as { evenement_id: string }[]) ?? []).map((x) => x.evenement_id)));
    }
  }, [sb, moi, limite]);
  useEffect(() => { charger(); }, [charger]);

  const basculer = async (e: Evt, venir: boolean) => {
    const { error } = venir
      ? await sb.rpc('inscrire_activite', { p_evenement: e.id, p_nb: 1, p_urgence_nom: null, p_urgence_tel: null, p_remarque: null })
      : await sb.rpc('annuler_inscription', { p_evenement: e.id });
    if (error) return messageBase(error, 'Ce n’est pas enregistré. Réessayez.');
    setInscrits((s) => { const n = new Set(s); if (venir) n.add(e.id); else n.delete(e.id); return n; });
  };

  if (!pubs.length && !evts.length) return null;
  const evtDe = (p: Pub) => evts.find((e) => e.titre === p.titre);
  const seuls = evts.filter((e) => !pubs.some((p) => p.titre === e.titre)).slice(0, limite);
  return (
    <section className="ed-bn" aria-labelledby="t-bonnes">
      <p className="es-lab" id="t-bonnes" style={{ margin: 0 }}>Les bonnes nouvelles de la famille</p>
      {pubs.map((p) => {
        const e = evtDe(p);
        return (
          <article key={p.id} className="ed-bn-carte" aria-labelledby={`ed-bn-${p.id}`}>
            <div className="ed-bn-visuel" aria-hidden="true">
              <span className="ed-mono">DK</span><div className="gros">Une bonne nouvelle</div><div className="fil" /><small>La famille Diémé Kunda s’agrandit</small>
            </div>
            <div className="ed-bn-corps">
              <div className="ab-tete"><span className="ty ty-mobiliser"><I n="couple" />Bonne nouvelle</span><span>{jourMots(p.publie_le)}</span></div>
              <h3 id={`ed-bn-${p.id}`}>{p.titre}</h3>
              {p.resume && <p>{p.resume}</p>}
              {e && <p className="ed-bn-quand"><I n="calendrier" /><span>{jourMots(e.debut, true)}{e.lieu ? `, ${e.lieu}` : ''}</span></p>}
              <p className="ed-bn-accord"><I n="coche" /><span>Annoncé à la demande de la famille, qui a relu ce texte. Visible des membres seulement.</span></p>
            </div>
            {e && <div style={{ padding: '0 12px 12px' }}><Evenement e={e} inscrit={inscrits.has(e.id)} basculer={basculer} /></div>}
          </article>);
      })}
      {seuls.map((e) => <Evenement key={e.id} e={e} inscrit={inscrits.has(e.id)} basculer={basculer} />)}
    </section>
  );
}
