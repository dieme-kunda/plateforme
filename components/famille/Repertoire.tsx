'use client';
/* Répertoire des membres : recherche + filtres en puces. Données : repertoire(...) (porteurs de la carte, majeurs, consentants). */
import { useCallback, useEffect, useRef, useState } from 'react';
import ChoixVillage from '@/components/ChoixVillage';
import { DEPARTEMENTS_AUTRES, DEPARTEMENTS_IDF, DEPT_HORS_FRANCE, PICTOS, Puces, estMineurDate, initiales, messageErreur, nomDepartement, sbClient, useRefs } from './commun';

type Membre = { id: string; prenom: string | null; nom: string | null; ville: string | null; departement: string | null; village: string | null; metier: string | null; competences: string[] | null; langues: string[] | null; precisions: string | null;
  cote_mere?: string | null; village2?: string | null; telephone?: string | null };
const PAGE = 30;

export default function Repertoire({ porteCarte }: { porteCarte: boolean }) {
  const sb = sbClient();
  const refs = useRefs();
  const [moi, setMoi] = useState<{ id: string; visible_annuaire: boolean; date_naissance: string | null } | null>(null);
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [langue, setLangue] = useState('');
  const [competence, setCompetence] = useState('');
  const [ville, setVille] = useState('');
  const [village, setVillage] = useState<{ nom: string; id: number | null }>({ nom: '', id: null });
  const [plus, setPlus] = useState(false);
  const [liste, setListe] = useState<Membre[]>([]);
  const [fin, setFin] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const tour = useRef(0);

  useEffect(() => {
    sb.auth.getSession().then(({ data: s }) => sb.from('profils').select('id, visible_annuaire, date_naissance').eq('id', s.session?.user.id ?? '').maybeSingle())
      .then(({ data }: { data: any }) => data && setMoi(data));
  }, [sb]);
  const mineur = estMineurDate(moi?.date_naissance);
  const actif = porteCarte && !!moi && !mineur;

  const chercher = useCallback(async (decalage: number) => {
    const n = ++tour.current;
    setChargement(true); setErr('');
    const { data, error } = await sb.rpc('repertoire', {
      p_recherche: q.trim() || null, p_ville: ville.trim() || null, p_departement: dept || null, p_village_id: village.id,
      p_competence: competence || null, p_langue: langue || null, p_limite: PAGE, p_decalage: decalage,
    });
    if (n !== tour.current) return;
    setChargement(false);
    if (error) return setErr(messageErreur(error));
    const r = (data ?? []) as Membre[];
    setListe((l) => decalage ? [...l, ...r] : r); setFin(r.length < PAGE);
  }, [sb, q, ville, dept, village.id, competence, langue]);
  useEffect(() => { if (!actif) return; const t = setTimeout(() => chercher(0), 300); return () => clearTimeout(t); }, [actif, chercher]);

  const apparaitre = async () => {
    if (!moi) return;
    const { error } = await sb.from('profils').update({ visible_annuaire: true }).eq('id', moi.id);
    if (error) return setErr(messageErreur(error));
    setMoi({ ...moi, visible_annuaire: true }); setInfo('Vous apparaissez maintenant dans le répertoire. Vous pouvez changer d’avis à tout moment.');
  };
  const ecrire = async (m: Membre) => {
    setInfo(''); setErr('');
    const { data, error } = await sb.rpc('ouvrir_conversation', { autre: m.id });
    if (error) return setErr(messageErreur(error));
    window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: data, avec: `${m.prenom ?? ''} ${m.nom ?? ''}`.trim() } }));
    setInfo(`Conversation ouverte avec ${m.prenom ?? 'ce membre'} : retrouvez-la dans vos messages.`);
  };
  const effacer = () => { setQ(''); setDept(''); setLangue(''); setCompetence(''); setVille(''); setVillage({ nom: '', id: null }); };

  if (!porteCarte) return (
    <div className="panneau fa-vide">{PICTOS.carte}
      <h3>Le répertoire s’ouvre avec la carte</h3>
      <p style={{ margin: 0 }}>Avec la carte, vous retrouvez la famille : un électricien, une infirmière, quelqu’un de votre village ou qui parle joola près de chez vous. 30 € par an.</p>
      <p className="small" style={{ margin: 0 }}>Au forum du 10 janvier, réglez en espèces à l’accueil : votre carte s’active sur-le-champ. Le paiement en ligne ouvre bientôt.</p>
    </div>);
  if (moi && mineur) return (
    <div className="panneau fa-vide">{PICTOS.maison}<p style={{ margin: 0 }}>Le répertoire est réservé aux membres majeurs. Vos parents peuvent vous aider à retrouver un membre de la famille.</p></div>);
  if (!moi) return <p className="muted">Chargement du répertoire…</p>;

  const filtres = [dept, langue, competence, ville, village.id].filter(Boolean).length;
  const categories = [...new Set(refs.competences.map((c) => c.categorie))];

  return (
    <div className="fa-repertoire">
      {!moi.visible_annuaire && (
        <div className="fa-note" role="note">{PICTOS.loupe}
          <span style={{ display: 'grid', gap: 10 }}>
            <span>Vous n’apparaissez pas encore ici : vous voyez les autres, mais la famille ne peut pas vous retrouver. La famille verrait votre prénom, nom, ville, département, villages, côté mère (si vous l’acceptez), métier, compétences et langues ; jamais votre téléphone, votre e-mail ni votre date de naissance.</span>
            <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={apparaitre}>Apparaître dans le répertoire</button></span>
        </div>)}
      {moi.visible_annuaire && <p className="small" style={{ margin: 0 }}>Vous apparaissez dans le répertoire. <a className="lien" href="/bienvenue?etape=choix">Changer ce choix</a></p>}

      <div className="fa-recherche">{PICTOS.loupe}
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Un nom, un prénom, un métier" aria-label="Rechercher un membre" />
      </div>

      <div className="fa-filtres">
        <div className="fa-filtre"><span>Près de chez moi</span>
          <Puces multiple={false} label="Département" valeur={DEPARTEMENTS_IDF.some(([c]) => c === dept) ? dept : ''} onChange={setDept}
            options={DEPARTEMENTS_IDF.map(([c, n]) => [c, `${c} · ${n}`])} />
        </div>
        <div className="fa-filtre"><span>Parle</span>
          <Puces multiple={false} label="Langue" valeur={langue} onChange={setLangue} options={refs.langues.filter((l) => l.code !== 'autre').map((l) => [l.code, l.libelle])} />
        </div>
        <button type="button" className="puce-choix fa-filtres-ouvrir" aria-expanded={plus} onClick={() => setPlus(!plus)}>{plus ? 'Moins de filtres' : 'Village, compétence, ville…'}</button>
        {plus && (<>
          <div className="fa-filtre">
            <ChoixVillage valeur={village.nom} label="Village" aide="Touchez un village dans la liste pour filtrer. Le village du père et le village complémentaire comptent tous les deux."
              onChange={(nom, id) => setVillage({ nom, id })} />
          </div>
          {categories.map((cat) => (
            <div className="fa-filtre" key={cat}><span>{cat}</span>
              <Puces multiple={false} label={cat} valeur={competence} onChange={setCompetence}
                options={refs.competences.filter((c) => c.categorie === cat).map((c) => [c.code, c.libelle])} />
            </div>))}
          <div className="grille2">
            <label className="champ"><span>Ville</span><input className="input" value={ville} onChange={(e) => setVille(e.target.value)} placeholder="Par exemple : Montreuil" /></label>
            <label className="champ"><span>Autre département</span>
              <select className="input" value={DEPARTEMENTS_IDF.some(([c]) => c === dept) ? '' : dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">Tous</option>
                {[...DEPARTEMENTS_AUTRES, DEPT_HORS_FRANCE].map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
              </select></label>
          </div>
        </>)}
        {filtres > 0 && <button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={effacer}>Effacer les filtres ({filtres})</button>}
      </div>

      {info && <p className="succes" role="status">{info}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      <p className="lab" aria-live="polite" style={{ margin: 0 }}>{chargement && !liste.length ? 'Recherche…' : `${liste.length}${fin ? '' : '+'} membre${liste.length > 1 ? 's' : ''}`}</p>

      {!chargement && liste.length === 0 && !err ? (
        <div className="panneau fa-vide">{PICTOS.maison}
          <p style={{ margin: 0 }}>{filtres || q ? 'Personne ne correspond à cette recherche. Essayez avec moins de filtres.' : 'Le répertoire se remplit au fil des inscriptions. Revenez après le forum !'}</p>
        </div>
      ) : (
        <div className="fa-membres">
          {liste.map((m, i) => (
            <article className="fa-membre-carte" key={m.id} style={{ ['--i' as any]: i % PAGE }}>
              <span className="fa-initiales" aria-hidden="true">{initiales(m.prenom, m.nom)}</span>
              <b>{[m.prenom, m.nom].filter(Boolean).join(' ')}</b>
              {m.cote_mere && <p className="fa-lignee">Diémé Kunda · Assempoul {m.cote_mere}</p>}
              <p>{[m.ville, m.departement && m.departement !== '99' ? nomDepartement(m.departement) : null,
                m.village && m.village2 && m.village2 !== m.village ? `${m.village} et ${m.village2}` : (m.village || m.village2)].filter(Boolean).join(' · ')}</p>
              <p>{m.metier}</p>
              {((m.competences?.length ?? 0) + (m.langues?.length ?? 0)) > 0 && (
                <div className="puces">
                  {(m.competences ?? []).map((c) => <span key={c} className="pastille">{refs.competences.find((x) => x.code === c)?.libelle ?? c}</span>)}
                  {(m.langues ?? []).map((l) => <span key={l} className="pastille ok">{refs.langues.find((x) => x.code === l)?.libelle ?? l}</span>)}
                </div>)}
              <div className="fa-boutons"><button className="btn o sm" onClick={() => ecrire(m)}>{PICTOS.lettre}Écrire</button>
                {m.telephone && <a className="btn o sm" href={`tel:${m.telephone.replace(/[^0-9+]/g, '')}`}>Appeler</a>}
                {m.telephone && <a className="btn o sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${m.telephone.replace(/[^0-9]/g, '').replace(/^0/, '33')}`}>WhatsApp</a>}</div>
            </article>))}
        </div>)}
      {!fin && liste.length > 0 && <button className="btn o" style={{ justifySelf: 'center' }} disabled={chargement} onClick={() => chercher(liste.length)}>{chargement ? 'Chargement…' : 'Voir plus de membres'}</button>}
      <p className="small" style={{ margin: 0 }}>N’apparaissent ici que les porteurs de la carte, majeurs, qui l’ont choisi.</p>
    </div>
  );
}
