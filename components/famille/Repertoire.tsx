'use client';
import { Avatar } from './Photo';
import Arbre from './Arbre';
import { createPortal } from 'react-dom';
/* Répertoire des membres : recherche + filtres en puces. Données : repertoire(...) (porteurs de la carte, majeurs, consentants). */
import { useCallback, useEffect, useRef, useState } from 'react';
import ChoixVillage from '@/components/ChoixVillage';
import { FORUM_DATE } from '@/lib/donnees';
import { ChampDepartement, ChampSuggestions, chercherVilles } from '@/components/saisie/Suggestions';
import { DEPARTEMENTS_IDF, PICTOS, Puces, estMineurDate, initiales, messageErreur, nomDepartement, sbClient, useRefs } from './commun';

type Membre = { id: string; prenom: string | null; nom: string | null; ville: string | null; departement: string | null; village: string | null; metier: string | null; competences: string[] | null; langues: string[] | null; precisions: string | null;
  cote_mere?: string | null; village2?: string | null; telephone?: string | null; personne_id?: string | null; photo?: string | null; fromager?: boolean };
const PAGE = 30;

/** `ouvrirPersonne` : ouvrir directement la fiche d'un membre touché dans un fromager (id de sa fiche personne). */
/** L4 : WhatsApp avec l'indicatif (+221, +33, 00…) ; un numéro français 0X XX XX XX XX passe en 33. */
function lienWhatsapp(t: string) {
  let n = t.replace(/[^\d+]/g, '');
  if (n.startsWith('+')) n = n.slice(1); else if (n.startsWith('00')) n = n.slice(2); else if (/^0\d{9}$/.test(n)) n = `33${n.slice(1)}`;
  return `https://wa.me/${n.replace(/\D/g, '')}`;
}

export default function Repertoire({ porteCarte, ouvrirPersonne }: { porteCarte: boolean; ouvrirPersonne?: { id: string; nom: string } | null }) {
  const [ouverte, setOuverte] = useState<Membre | null>(null);
  const sb = sbClient();
  const refs = useRefs();
  const [moi, setMoi] = useState<{ id: string; visible_annuaire: boolean; date_naissance: string | null } | null>(null);
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [langue, setLangue] = useState('');
  const [competence, setCompetence] = useState('');
  const [ville, setVille] = useState('');
  const [village, setVillage] = useState<{ nom: string; id: number | null }>({ nom: '', id: null });
  const [ouvert, setOuvert] = useState('');
  const [villeSaisie, setVilleSaisie] = useState('');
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
  // Un membre touché dans un fromager : on retrouve sa fiche du répertoire (s'il a choisi d'y apparaître)
  const trouver = useCallback(async (personneId: string, nom: string) => {
    setInfo(''); setErr('');
    const prenom = nom.trim().split(/\s+/)[0] || null;
    const { data, error } = await sb.rpc('repertoire', { p_recherche: prenom, p_ville: null, p_departement: null, p_village_id: null, p_competence: null, p_langue: null, p_limite: 100, p_decalage: 0 });
    if (error) return setErr(messageErreur(error));
    const m = ((data ?? []) as Membre[]).find((x) => x.personne_id === personneId);
    if (m) setOuverte(m);
    else setInfo(`${nom} n’apparaît pas au répertoire : ce membre n’a pas choisi d’être retrouvé. Vous pouvez demander à la maison de faire le lien.`);
  }, [sb]);
  const dejaOuvert = useRef('');
  useEffect(() => {
    if (!actif || !ouvrirPersonne || dejaOuvert.current === ouvrirPersonne.id) return;
    dejaOuvert.current = ouvrirPersonne.id;
    trouver(ouvrirPersonne.id, ouvrirPersonne.nom);
  }, [actif, ouvrirPersonne, trouver]);
  const effacer = () => { setQ(''); setDept(''); setLangue(''); setCompetence(''); setVille(''); setVillage({ nom: '', id: null }); };

  if (!porteCarte) return (
    <div className="panneau fa-vide">{PICTOS.carte}
      <h3>Le répertoire est réservé aux porteurs de la carte</h3>
      <p style={{ margin: 0 }}>Avec la carte, vous retrouvez la famille : un électricien, une infirmière, quelqu’un de votre village ou qui parle joola près de chez vous. 30 € par an.</p>
      <p className="small" style={{ margin: 0 }}>Au forum du {FORUM_DATE.court}, réglez en espèces à l’accueil : votre carte s’active sur-le-champ. Le paiement en ligne ouvre bientôt.</p>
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
            <span>Vous n’apparaissez pas encore ici : vous voyez les autres, mais la famille ne peut pas vous retrouver. La famille verrait votre prénom, nom, ville, département, villages, côté mère (si vous l’acceptez), métier, compétences et langues (sauf une langue des signes, visible par vous uniquement) ; jamais votre téléphone, votre e-mail ni votre date de naissance.</span>
            <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={apparaitre}>Apparaître dans le répertoire</button></span>
        </div>)}
      {moi.visible_annuaire && <p className="small" style={{ margin: 0 }}>Vous apparaissez dans le répertoire. <a className="lien" href="/bienvenue?etape=choix">Changer ce choix</a></p>}

      <div className="fa-recherche">{PICTOS.loupe}
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Un nom de famille, un prénom, un métier" aria-label="Rechercher un membre" />
      </div>

      {/* Tout le monde, ou des filtres qu'on ajoute d'un toucher et qu'on retire d'un toucher */}
      <div className="fa-filtres">
        <div className="puces" role="group" aria-label="Filtres actifs">
          <button type="button" className="puce-choix" aria-pressed={!filtres && !q} onClick={() => { effacer(); setQ(''); setOuvert(''); }}>Tout le monde</button>
          {q && <button type="button" className="puce-choix fa-actif" onClick={() => setQ('')} aria-label={`Retirer la recherche ${q}`}>« {q} » <i aria-hidden="true">✕</i></button>}
          {ville && <button type="button" className="puce-choix fa-actif" onClick={() => setVille('')} aria-label={`Retirer le filtre ville ${ville}`}>Ville : {ville} <i aria-hidden="true">✕</i></button>}
          {dept && !DEPARTEMENTS_IDF.some(([c]) => c === dept) && <button type="button" className="puce-choix fa-actif" onClick={() => setDept('')} aria-label="Retirer le filtre département">{nomDepartement(dept) || dept} <i aria-hidden="true">✕</i></button>}
          {village.id && <button type="button" className="puce-choix fa-actif" onClick={() => setVillage({ nom: '', id: null })} aria-label="Retirer le filtre village">Village : {village.nom} <i aria-hidden="true">✕</i></button>}
          {competence && <button type="button" className="puce-choix fa-actif" onClick={() => setCompetence('')} aria-label="Retirer le filtre compétence">{refs.competences.find((c) => c.code === competence)?.libelle ?? competence} <i aria-hidden="true">✕</i></button>}
          {langue && <button type="button" className="puce-choix fa-actif" onClick={() => setLangue('')} aria-label="Retirer le filtre langue">Parle {refs.langues.find((l) => l.code === langue)?.libelle ?? langue} <i aria-hidden="true">✕</i></button>}
        </div>
        <div className="fa-ajouter">
          <span>Département</span>
          <Puces multiple={false} label="Département" valeur={DEPARTEMENTS_IDF.some(([c]) => c === dept) ? dept : ''} onChange={(v: string) => setDept(v)}
            options={DEPARTEMENTS_IDF.map(([c, n]) => [c, `${c} · ${n}`])} />
        </div>
        <div className="fa-ajouter">
          <span>Ajouter un filtre</span>
          <div className="puces" role="group" aria-label="Ajouter un filtre">
            {([['ville', 'Ville'], ['dept', 'Autre département'], ['village', 'Village'], ['competence', 'Métier ou savoir-faire'], ['langue', 'Langue']] as [string, string][]).map(([k, l]) => (
              <button key={k} type="button" className="puce-choix" aria-expanded={ouvert === k} onClick={() => setOuvert(ouvert === k ? '' : k)}>{l}</button>))}
          </div>
        </div>
        {ouvert === 'ville' && (
          <div className="fa-filtre panneau"><span>Ville</span>
            <ChampSuggestions valeur={villeSaisie} onChange={(v) => { setVilleSaisie(v); }} chercher={chercherVilles} placeholder="Par exemple : Montreuil" label="Ville"
              onChoisir={(x) => { setVille(x.valeur); setVilleSaisie(''); setOuvert(''); }} />
            <div className="es-actions"><button className="btn sm" disabled={!villeSaisie.trim()} onClick={() => { setVille(villeSaisie.trim()); setVilleSaisie(''); setOuvert(''); }}>Filtrer</button></div>
          </div>)}
        {ouvert === 'dept' && (
          <div className="fa-filtre panneau"><span>Autre département</span>
            <ChampDepartement code={DEPARTEMENTS_IDF.some(([c]) => c === dept) ? '' : dept} onChange={(v: string) => { setDept(v); if (v) setOuvert(''); }} label="Autre département" placeholder="Autre département : tapez 13, Nord, Gironde…" />
          </div>)}
        {ouvert === 'village' && (
          <div className="fa-filtre panneau">
            <ChoixVillage valeur={village.nom} label="Village" aide="Touchez un village dans la liste. Le village du père et le village complémentaire comptent tous les deux."
              onChange={(nom, id) => { setVillage({ nom, id }); if (id) setOuvert(''); }} />
          </div>)}
        {ouvert === 'competence' && (
          <div className="fa-filtre panneau">
            {categories.map((cat) => (
              <div className="fa-filtre" key={cat}><span>{cat}</span>
                <Puces multiple={false} label={cat} valeur={competence} onChange={(v: string) => { setCompetence(v); if (v) setOuvert(''); }}
                  options={refs.competences.filter((c) => c.categorie === cat).map((c) => [c.code, c.libelle])} />
              </div>))}
          </div>)}
        {ouvert === 'langue' && (
          <div className="fa-filtre panneau"><span>Parle</span>
            <Puces multiple={false} label="Langue" valeur={langue} onChange={(v: string) => { setLangue(v); if (v) setOuvert(''); }} options={refs.langues.filter((l) => l.code !== 'autre' && !l.parent && l.valide !== false && !(l as { sensible?: boolean }).sensible).map((l) => [l.code, l.libelle])} />
            <small>Les parlers (fogny, kasa…) comptent avec leur langue.</small>
          </div>)}
      </div>

      {info && <p className="succes" role="status">{info}</p>}
      {err && <p className="erreur" role="alert">{err}</p>}
      <p className="lab" aria-live="polite" style={{ margin: 0 }}>{chargement && !liste.length ? 'Recherche…' : `${liste.length}${fin ? '' : '+'} membre${liste.length > 1 ? 's' : ''}`}</p>

      {!chargement && liste.length === 0 && !err ? (
        <div className="panneau fa-vide">{PICTOS.maison}
          <p style={{ margin: 0 }}>{filtres || q ? 'Personne ne correspond à cette recherche. Essayez avec moins de filtres.' : 'Personne n’apparaît encore au répertoire. Les membres y figurent quand leur carte est active et qu’ils ont accepté d’être retrouvés : il se remplit au fil des inscriptions, revenez après le forum.'}</p>
        </div>
      ) : (
        <div className="fa-liste fa-membres-l">
          {liste.map((m) => (
            <button type="button" className="fa-membre-l" key={m.id} onClick={() => setOuverte(m)}>
              <Avatar className="fa-initiales" photo={m.photo} initiales={initiales(m.prenom, m.nom)} />
              <span className="fa-ligne-txt"><b className="fa-nom">{[m.prenom, m.nom].filter(Boolean).join(' ')}</b>
                <span className="fa-sous">{[m.ville, m.metier].filter(Boolean).join(' · ') || (m.cote_mere ? `Assempoul ${m.cote_mere}` : '')}</span></span>
              <i className="fa-chevron" aria-hidden="true">›</i>
            </button>))}
        </div>)}
      {!fin && liste.length > 0 && <button className="btn o" style={{ justifySelf: 'center' }} disabled={chargement} onClick={() => chercher(liste.length)}>{chargement ? 'Chargement…' : 'Voir plus de membres'}</button>}
      <p className="small" style={{ margin: 0 }}>N’apparaissent ici que les porteurs de la carte, majeurs, qui l’ont choisi.</p>
      {ouverte && <FicheMembre key={ouverte.id} m={ouverte} refs={refs} ecrire={ecrire} fermer={() => setOuverte(null)} autreMembre={(id, nom) => { setOuverte(null); trouver(id, nom); }} />}
    </div>
  );
}


/** Fiche d'un membre, ouverte depuis le répertoire : ce qu'il a choisi de montrer, et son fromager. */
function FicheMembre({ m, refs, ecrire, fermer, autreMembre }: { m: Membre; refs: { competences: { code: string; libelle: string }[]; langues: { code: string; libelle: string }[] }; ecrire: (m: Membre) => void; fermer: () => void; autreMembre: (personneId: string, nom: string) => void }) {
  const [fromager, setFromager] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const avantFocus = document.activeElement as HTMLElement | null;
    boite.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    const avant = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = avant; avantFocus?.focus?.(); };
  }, [fermer]);
  const nom = [m.prenom, m.nom].filter(Boolean).join(' ');
  return createPortal(
    <>
      <div className="es-voile" onClick={fermer} />
      <div className={`fa-fiche-membre${fromager ? ' large' : ''}`} role="dialog" aria-modal="true" aria-label={`Fiche de ${nom}`} ref={boite} tabIndex={-1}>
        <div className="es-feuille-tete"><span /><button className="es-fermer" onClick={fermer} aria-label="Fermer">×</button></div>
        <div className="fa-fm-tete">
          <Avatar className="fa-fm-av" photo={m.photo} initiales={initiales(m.prenom, m.nom)} alt={`Photo de ${nom}`} />
          <div><h2>{nom}</h2>{m.cote_mere && <p className="fa-lignee">Diémé Kunda · Assempoul {m.cote_mere}</p>}</div>
        </div>
        {!fromager ? (<>
          <dl className="fa-fm-infos">
            {(m.ville || m.departement) && <><dt>Habite</dt><dd>{[m.ville, m.departement && m.departement !== '99' ? nomDepartement(m.departement) : null].filter(Boolean).join(' · ')}</dd></>}
            {(m.village || m.village2) && <><dt>Village</dt><dd>{m.village && m.village2 && m.village2 !== m.village ? `${m.village} et ${m.village2}` : (m.village || m.village2)}</dd></>}
            {m.metier && <><dt>Métier</dt><dd>{m.metier}</dd></>}
            {(m.competences?.length ?? 0) > 0 && <><dt>Sait faire</dt><dd>{(m.competences ?? []).map((c) => refs.competences.find((x) => x.code === c)?.libelle ?? c).join(', ')}</dd></>}
            {(m.langues?.length ?? 0) > 0 && <><dt>Parle</dt><dd>{(m.langues ?? []).map((l) => refs.langues.find((x) => x.code === l)?.libelle ?? l).join(', ')}</dd></>}
            {m.precisions && <><dt>En plus</dt><dd>{m.precisions}</dd></>}
          </dl>
          <div className="fa-boutons">
            <button className="btn sm" onClick={() => { fermer(); ecrire(m); }}>{PICTOS.lettre}Écrire</button>
            {m.telephone && <a className="btn o sm" href={`tel:${m.telephone.replace(/[^0-9+]/g, '')}`}>Appeler</a>}
            {m.telephone && <a className="btn o sm" target="_blank" rel="noopener noreferrer" href={lienWhatsapp(m.telephone)}>WhatsApp</a>}
          </div>
          {m.personne_id && m.fromager && <button type="button" className="btn o plein" onClick={() => setFromager(true)}>Voir son fromager</button>}
        </>) : (<>
          <button type="button" className="lien" onClick={() => setFromager(false)}>← Sa fiche</button>
          {m.personne_id && <Arbre depart={{ id: m.personne_id, nom }} ancre onMembre={(p, n) => autreMembre(p.id, n)} />}
        </>)}
      </div>
    </>, document.body
  );
}
