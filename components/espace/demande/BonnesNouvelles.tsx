'use client';
// Les bonnes nouvelles, côté membres (maquette 12) : l'annonce publiée par la maison à la demande de la famille (Actualités,
// rubrique « carnet », réservée aux membres) et son événement d'Agenda (réservé aux membres), avec « Je serai présent »
// (inscrire_activite, la fonction existante) et « Ajouter à mon agenda » (le fichier de calendrier existant).
// Jamais de téléphone, ni d'adresse exacte, ni d'affichage public : la base l'interdit (déclencheur bo_annonce_privee) et
// l'écran ne lit que ce que la base ouvre aux membres connectés. Sans annonce récente : rien ne s'affiche.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { telechargerIcs } from '@/app/carte/cache';
import { messageBase, bonnesNouvelles, feliciter, fonctionManquante } from '@/lib/bo/api';
import '@/components/bo/commun/commun.css';
import './demande.css';
import { I, JourAgenda, jourMots } from './commun';

type Pub = { id: string; titre: string; resume: string | null; publie_le: string;
  /** bo2 (bonnes_nouvelles) : l'annonce, ses félicitations, l'événement lié */ annonce?: string; felicitations?: number; felicite?: boolean; peut_feliciter?: boolean; evt?: string };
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
    // bo2 : la base donne les bonnes nouvelles (bonnes_nouvelles), sans reconnaître des phrases ; sinon, l'ancien chemin
    const bn = await bonnesNouvelles(sb, limite + 2);
    if (!bn.error && bn.data) {
      setPubs(bn.data.slice(0, limite).map((x) => ({ id: x.publication_id ?? x.id, titre: x.titre, resume: x.texte, publie_le: x.publie_le, annonce: x.id,
        felicitations: x.felicitations, felicite: x.felicite, peut_feliciter: x.peut_feliciter, evt: x.evenement?.id })));
      const le = bn.data.filter((x) => x.evenement).map((x) => ({ ...x.evenement!, slug: x.evenement!.slug ?? null }));
      setEvts(le);
      setInscrits(new Set(bn.data.filter((x) => x.inscrit && x.evenement).map((x) => x.evenement!.id)));
      return;
    }
    if (bn.error && !fonctionManquante(bn.error)) { setPubs([]); setEvts([]); return; }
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

  const [felic, setFelic] = useState<Record<string, { n: number; fait: boolean; err?: string }>>({});
  const feliciterAnnonce = async (p: Pub) => {
    if (!p.annonce) return;
    const r = await feliciter(sb, p.annonce);
    setFelic((f) => ({ ...f, [p.annonce!]: r.error ? { n: p.felicitations ?? 0, fait: false, err: messageBase(r.error) } : { n: r.data?.nombre ?? 1, fait: true } }));
  };

  if (!pubs.length && !evts.length) return null;
  const evtDe = (p: Pub) => evts.find((e) => (p.evt ? e.id === p.evt : e.titre === p.titre));
  const seuls = evts.filter((e) => !pubs.some((p) => (p.evt ? p.evt === e.id : p.titre === e.titre))).slice(0, limite);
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
              <p className="ed-bn-accord"><I n="coche" /><span>Annoncé à la demande de la famille, qui a relu ce texte. Visible des membres seulement.</span></p>
              {p.annonce && (() => {
                const f = felic[p.annonce] ?? { n: p.felicitations ?? 0, fait: !!p.felicite };
                return (
                  <div className="ed-bn-felic">
                    {p.peut_feliciter && (f.fait
                      ? <span className="ed-btn riz" role="status"><I n="coche" />Vous avez félicité la famille</span>
                      : <button type="button" className="ed-btn contour" onClick={() => feliciterAnnonce(p)}><I n="couple" />Féliciter</button>)}
                    {f.n > 0 && <span className="ed-sous">{f.n === 1 ? '1 membre a félicité la famille' : `${f.n} membres ont félicité la famille`}</span>}
                    {f.err && <p className="ed-erreur" role="alert">{f.err}</p>}
                  </div>);
              })()}
            </div>
            {e && <div style={{ padding: '0 12px 12px' }}><Evenement e={e} inscrit={inscrits.has(e.id)} basculer={basculer} /></div>}
          </article>);
      })}
      {seuls.map((e) => <Evenement key={e.id} e={e} inscrit={inscrits.has(e.id)} basculer={basculer} />)}
    </section>
  );
}
