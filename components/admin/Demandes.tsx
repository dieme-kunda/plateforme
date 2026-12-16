'use client';
// Demandes : file de traitement par pôle, référent, statut, échanges avec le membre et notes internes.
// Confidentialité santé : le bureau ne voit que catégorie et statut (suivi_demandes) ; le détail n'est lu
// dans la table demandes que si la base l'autorise (référent ou direction du pôle).
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { STATUTS_DEMANDE, fmtDate } from '@/lib/donnees';
import { Chargement, Ico, Puces, Vide, messageErreur, nomDe, useAdmin, type R } from './outils';

const ORDRE = ['nouvelle', 'prise_en_charge', 'en_cours', 'resolue', 'close'] as const;
type Statut = typeof ORDRE[number];
const TON: Record<string, string> = { nouvelle: 'att', prise_en_charge: '', en_cours: '', resolue: 'ok', close: 'ok' };

export default function Demandes({ param }: { param?: string }) {
  const sb = createClient();
  const { aller } = useAdmin();
  const [suivi, setSuivi] = useState<R[] | null>(null);
  const [detail, setDetail] = useState<Map<string, R>>(new Map());
  const [pole, setPole] = useState('tous');
  const [vue, setVue] = useState<'ouvertes' | 'terminees'>('ouvertes');
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const [s, d] = await Promise.all([
      sb.rpc('suivi_demandes'),
      sb.from('demandes').select('id,auteur_id,service_id,pole_id,sante,objet,description,urgente,statut,referent_id,created_at,updated_at'),
    ]);
    if (s.error) setErr(messageErreur(s.error)); else setErr('');
    setSuivi((s.data as R[]) ?? []);
    setDetail(new Map(((d.data as R[]) ?? []).map((x) => [x.id, x])));
  }, [sb]);
  useEffect(() => { charger(); const t = setInterval(charger, 30000); return () => clearInterval(t); }, [charger]);

  if (param && suivi) {
    const s = suivi.find((x) => x.id === param);
    if (s) return <FicheDemande s={s} d={detail.get(param)} retour={() => aller('demandes')} recharger={charger} />;
  }
  if (!suivi) return <div className="ad-page"><Chargement /></div>;

  const poles = [...new Set(suivi.map((x) => x.pole).filter(Boolean))] as string[];
  const parPole = suivi.filter((x) => pole === 'tous' || x.pole === pole);
  const ouvertes = parPole.filter((x) => ['nouvelle', 'prise_en_charge', 'en_cours'].includes(x.statut));
  const terminees = parPole.filter((x) => ['resolue', 'close'].includes(x.statut));
  const tri = (a: R, b: R) => Number(b.urgente) - Number(a.urgente) || +new Date(a.created_at) - +new Date(b.created_at);
  const colonnes: [Statut, R[]][] = vue === 'ouvertes'
    ? (['nouvelle', 'prise_en_charge', 'en_cours'] as Statut[]).map((k) => [k, ouvertes.filter((x) => x.statut === k).sort(tri)])
    : (['resolue', 'close'] as Statut[]).map((k) => [k, terminees.filter((x) => x.statut === k).sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))]);

  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Accompagnement</p><h1>Demandes</h1></div></header>
      <p className="muted">Confidentiel : pour les demandes de santé, vous voyez la catégorie et le statut. Seuls le référent et la direction du pôle Solidarité lisent le contenu.</p>
      <p className="erreur" role="alert">{err}</p>
      <Puces label="Pôle" valeur={pole} changer={setPole} options={[['tous', 'Tous les pôles', suivi.length], ...poles.map((p) => [p, p, suivi.filter((x) => x.pole === p).length] as [string, string, number])]} />
      <Puces label="État" valeur={vue} changer={setVue} options={[['ouvertes', 'À traiter', ouvertes.length], ['terminees', 'Terminées', terminees.length]]} />
      {!parPole.length ? <Vide titre="Aucune demande." texte="Quand un membre demande de l’aide, elle arrive ici." /> : (
        <div className="ad-colonnes">
          {colonnes.map(([k, l]) => (
            <section key={k} className="ad-colonne" aria-label={STATUTS_DEMANDE[k]}>
              <h2 className="ad-h2">{STATUTS_DEMANDE[k]} <span className="ad-compte">{l.length}</span></h2>
              {!l.length ? <p className="muted">Rien ici.</p> : (
                <ul className="ad-liste">
                  {l.map((s) => {
                    const d = detail.get(s.id);
                    return (
                      <li key={s.id}>
                        <button className="ad-carte-demande" onClick={() => aller('demandes', s.id)}>
                          <span className="ad-cd-haut">
                            {s.urgente && <span className="pastille err">Urgent</span>}
                            {s.sante && <span className="pastille"><Ico n="cadenas" taille={18} /> Confidentiel</span>}
                            <span className="small">{fmtDate(s.created_at, { dateStyle: 'medium' })}</span>
                          </span>
                          <b>{s.sante && !d ? s.service : (d?.objet ?? s.objet ?? s.service)}</b>
                          <span className="small">{s.service} · {s.pole}</span>
                          {d && <span className="small">{d.referent_id ? 'Référent désigné' : 'Sans référent'}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function FicheDemande({ s, d, retour, recharger }: { s: R; d?: R; retour: () => void; recharger: () => Promise<void> }) {
  const sb = createClient();
  const { moi, membres, aller } = useAdmin();
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState('');
  const [interne, setInterne] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [equipe, setEquipe] = useState<R[]>([]);
  const auteur = d ? membres.find((m) => m.id === d.auteur_id) : null;
  const referent = d?.referent_id ? membres.find((m) => m.id === d.referent_id) : null;

  const chargerMsgs = useCallback(async () => {
    if (!d) return;
    const { data } = await sb.from('demande_messages').select('*').eq('demande_id', d.id).order('created_at');
    setMsgs(data ?? []);
  }, [sb, d]);
  useEffect(() => { chargerMsgs(); }, [chargerMsgs]);
  useEffect(() => {
    if (!d) return;
    // Référents possibles : membres du pôle ; pour une demande non confidentielle, aussi le gouvernement
    sb.from('pole_membres').select('profil_id,fonction').eq('pole_id', d.pole_id).then(({ data }) => {
      const ids = new Set(((data as R[]) ?? []).map((x) => x.profil_id));
      setEquipe(membres.filter((m) => ids.has(m.id) || (!d.sante && (m.role === 'gouvernement' || m.role === 'admin'))));
    });
  }, [sb, d, membres]);
  // Temps réel : nouveaux messages
  useEffect(() => {
    if (!d) return;
    const ch = sb.channel(`dm-${d.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'demande_messages', filter: `demande_id=eq.${d.id}` }, () => chargerMsgs()).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, d, chargerMsgs]);

  const maj = async (champs: R, msgOk: string) => {
    if (!d) return;
    setErr(''); setOk('');
    const { error } = await sb.from('demandes').update(champs).eq('id', d.id);
    if (error) { setErr(messageErreur(error)); return; }
    setOk(msgOk); recharger();
  };
  const envoyer = async () => {
    if (!d || !texte.trim()) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.from('demande_messages').insert({ demande_id: d.id, contenu: texte.trim(), interne });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    setTexte(''); chargerMsgs();
  };

  const statut = (d?.statut ?? s.statut) as Statut;
  return (
    <div className="ad-page">
      <button className="lien ad-retour" onClick={retour}><Ico n="retour" /> Toutes les demandes</button>
      <header className="ad-titre">
        <div>
          <p className="lab">{s.service} · {s.pole}</p>
          <h1>{d?.objet ?? (s.sante ? 'Demande confidentielle' : s.objet)}</h1>
          <div className="ad-fiche-pastilles">
            <span className={`pastille grande ${TON[statut]}`}>{STATUTS_DEMANDE[statut]}</span>
            {s.urgente && <span className="pastille err grande">Urgent</span>}
            {s.sante && <span className="pastille grande"><Ico n="cadenas" taille={18} /> Confidentiel</span>}
          </div>
        </div>
      </header>

      {!d ? (
        <div className="panneau ad-pile">
          <p><b>Demande de santé : confidentielle.</b></p>
          <p>Vous voyez la catégorie et le statut. Seuls le référent et la direction du pôle Solidarité lisent le contenu et y répondent.</p>
          <p className="small">Reçue le {fmtDate(s.created_at, { dateStyle: 'long', timeStyle: 'short' })} · mise à jour le {fmtDate(s.updated_at, { dateStyle: 'long', timeStyle: 'short' })}.</p>
          {s.urgente && <p>En cas d’urgence (décès, hospitalisation), le numéro de la maison est le <a href="tel:0652358960"><b>06 52 35 89 60</b></a>.</p>}
        </div>
      ) : (
        <div className="ad-grille-demande">
          <section className="panneau ad-pile">
            <h2 className="ad-h2">La demande</h2>
            <p className="small">Reçue le {fmtDate(d.created_at, { dateStyle: 'long', timeStyle: 'short' })}</p>
            {d.description ? <p className="ad-texte">{d.description}</p> : <p className="muted">Pas de description.</p>}
            {auteur && (
              <div className="ad-qui">
                <div><b>{nomDe(auteur)}</b><span>{[auteur.numero_membre, auteur.telephone].filter(Boolean).join(' · ')}</span></div>
                {auteur.telephone && <a className="btn o sm" href={`tel:${auteur.telephone.replace(/[^\d+]/g, '')}`}><Ico n="tel" /> Appeler</a>}
                <button className="lien" onClick={() => aller('membres', auteur.id)}>Fiche</button>
              </div>
            )}
          </section>

          <section className="panneau ad-pile">
            <h2 className="ad-h2">Suivi</h2>
            <div className="ad-qui"><div><b>Référent</b><span>{referent ? nomDe(referent) : 'Personne pour le moment'}</span></div></div>
            <div className="ad-barre">
              {d.referent_id !== moi.id && <button className="btn" onClick={() => maj({ referent_id: moi.id, ...(statut === 'nouvelle' ? { statut: 'prise_en_charge' } : {}) }, 'Vous êtes référent de cette demande.')}>Je m’en occupe</button>}
              <label className="champ"><span>Attribuer à…</span>
                <select className="input" value={d.referent_id ?? ''} onChange={(e) => maj({ referent_id: e.target.value || null, ...(e.target.value && statut === 'nouvelle' ? { statut: 'prise_en_charge' } : {}) }, 'Référent mis à jour.')}>
                  <option value="">Personne</option>
                  {equipe.map((m) => <option key={m.id} value={m.id}>{nomDe(m)}</option>)}
                </select></label>
            </div>
            <fieldset className="ad-fs"><legend className="lab">Statut</legend>
              <ol className="ad-statuts">
                {ORDRE.map((k, i) => (
                  <li key={k}>
                    <button type="button" className="puce-choix" aria-pressed={statut === k} onClick={() => statut !== k && maj({ statut: k }, `Statut : ${STATUTS_DEMANDE[k]}.`)}>
                      {i + 1}. {STATUTS_DEMANDE[k]}
                    </button>
                  </li>
                ))}
              </ol>
            </fieldset>
            {ok && <p className="succes" role="status">{ok}</p>}
            <p className="erreur" role="alert">{err}</p>
          </section>

          <section className="panneau ad-pile ad-fil-zone">
            <h2 className="ad-h2">Échanges</h2>
            {!msgs.length ? <p className="muted">Aucun message. Écrivez au membre pour lui dire que sa demande est prise en charge.</p> : (
              <ul className="ad-fil">
                {msgs.map((x) => (
                  <li key={x.id} className={`${x.interne ? 'interne' : ''} ${x.auteur_id === d.auteur_id ? 'membre' : 'equipe'}`}>
                    <span className="ad-fil-qui">{x.auteur_nom}{x.interne ? ' · note interne' : ''} · {fmtDate(x.created_at, { dateStyle: 'short', timeStyle: 'short' })}</span>
                    <p>{x.contenu}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="puces" role="group" aria-label="Type de message">
              <button type="button" className="puce-choix" aria-pressed={!interne} onClick={() => setInterne(false)}>Message au membre</button>
              <button type="button" className="puce-choix" aria-pressed={interne} onClick={() => setInterne(true)}>Note interne</button>
            </div>
            <label className="champ"><span>{interne ? 'Note interne (invisible du membre)' : `Message à ${auteur?.prenom ?? 'la personne'}`}</span>
              <textarea className="input" value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={4000} /></label>
            <button className="btn" disabled={envoi || !texte.trim()} onClick={envoyer}>{envoi ? 'Envoi…' : interne ? 'Ajouter la note' : 'Envoyer au membre'}</button>
          </section>
        </div>
      )}
    </div>
  );
}

