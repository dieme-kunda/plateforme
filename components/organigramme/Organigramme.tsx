'use client';
/**
 * Rubrique « Organigramme » de l'espace membre (lot L12) : qui fait vivre la maison.
 * Le bureau, les pôles (mission, responsable, adjoint, équipe), les instances, la permanence décès, et
 * « Ils donnent de leur temps » (bénévoles, intervenants). Deux vues : d'ensemble (étages reliés par le fil) et liste.
 * La composition vient de la base à chaque ouverture (organigramme()) : une arrivée apparaît, un départ disparaît.
 * Routes : #organigramme, #organigramme/<clé> (fiche d'une personne), #organigramme/moi (ma présentation).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { type Aide, aplatir, Avatar, erreurOrg, Ico, ICONE_POLE, type Organigramme as Org, type Personne, sansAccent } from './commun';
import { FichePersonne } from './FichePersonne';
import { MaPresentation } from './MaPresentation';
import './organigramme.css';

type AllerFn = (k: string, extra?: Record<string, any>) => void;

/** Ouvre la conversation privée avec la personne (messagerie L6). */
export async function ecrireA(p: Pick<Personne, 'profil_id' | 'nom'>) {
  if (!p.profil_id) return;
  const sb = createClient();
  const { data, error } = await sb.rpc('ouvrir_conversation', { autre: p.profil_id });
  if (error || !data) { toast(/carte/i.test(error?.message ?? '') ? 'La messagerie est réservée aux porteurs de la carte.' : erreurOrg(error), { type: 'err' }); return; }
  window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: data, avec: p.nom } }));
}
export const ouvrirPersonne = (cle: string) => { location.hash = `#organigramme/${encodeURIComponent(cle)}`; };

export function Organigramme({ aller, personne }: { aller: AllerFn; personne?: string }) {
  if (personne === 'moi') return <div className="org"><MaPresentation retour={() => { location.hash = '#organigramme'; }} /></div>;
  if (personne) return <div className="org"><FichePersonne cle={personne} retour={() => history.length > 1 ? history.back() : (location.hash = '#organigramme')} /></div>;
  return <Vue aller={aller} />;
}

function Vue({ aller }: { aller: AllerFn }) {
  const sb = useMemo(() => createClient(), []);
  const [o, setO] = useState<Org | null>(null);
  const [err, setErr] = useState('');
  const [vue, setVue] = useState<'ensemble' | 'liste'>('ensemble');
  const [q, setQ] = useState('');
  const [aide, setAide] = useState<Aide | null>(null);
  const charger = useCallback(async () => {
    setErr('');
    const { data, error } = await sb.rpc('organigramme');
    if (error) { setErr(erreurOrg(error)); return; }
    setO(data as Org);
  }, [sb]);
  useEffect(() => { charger(); try { const v = localStorage.getItem('dk-org-vue'); if (v === 'liste' || v === 'ensemble') setVue(v); } catch { /* rien */ } }, [charger]);
  const choisir = (v: 'ensemble' | 'liste') => { setVue(v); try { localStorage.setItem('dk-org-vue', v); } catch { /* rien */ } };

  const tous = useMemo(() => (o ? aplatir(o) : []), [o]);
  const nbBenevoles = useMemo(() => new Set(o?.benevoles.flatMap((g) => g.personnes.map((p) => p.cle)) ?? []).size, [o]);
  const nbEquipe = useMemo(() => new Set(o?.poles.flatMap((x) => [...x.responsables, ...x.adjoints, ...x.equipe].map((p) => p.cle)) ?? []).size, [o]);

  return (
    <div className="org">
      <header className="org-tete">
        <h1>Qui fait vivre la maison</h1>
        <p className="org-chapeau">Le bureau, les pôles, les instances et toutes celles et ceux qui donnent de leur temps. Touchez une personne pour lire sa présentation et lui écrire.</p>
        {o && (
          <div className="org-chiffres" aria-label="En chiffres">
            <span className="org-chiffre">{o.poles.length} pôles</span>
            <span className="org-chiffre">{nbEquipe} {nbEquipe > 1 ? 'personnes' : 'personne'} dans les pôles</span>
            {nbBenevoles > 0 && <span className="org-chiffre">{nbBenevoles} {nbBenevoles > 1 ? 'bénévoles et intervenants' : 'bénévole'}</span>}
          </div>)}
      </header>

      <div className="org-outils">
        <div className="org-bascule" role="group" aria-label="Affichage">
          <button type="button" aria-pressed={vue === 'ensemble'} onClick={() => choisir('ensemble')}><Ico n="etages" />Vue d’ensemble</button>
          <button type="button" aria-pressed={vue === 'liste'} onClick={() => choisir('liste')}><Ico n="liste" />Liste</button>
        </div>
        {vue === 'liste' && (
          <label className="org-recherche"><Ico n="loupe" /><span className="org-sr">Chercher une personne</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Un prénom, un nom, un pôle…" autoComplete="off" /></label>)}
        {vue === 'ensemble' && (
          <nav className="org-raccourcis" aria-label="Aller à">
            <a href="#org-bureau" onClick={(e) => { e.preventDefault(); document.getElementById('org-bureau')?.scrollIntoView({ behavior: 'smooth' }); }}>Le bureau</a>
            <a href="#org-poles" onClick={(e) => { e.preventDefault(); document.getElementById('org-poles')?.scrollIntoView({ behavior: 'smooth' }); }}>Les pôles</a>
            <a href="#org-instances" onClick={(e) => { e.preventDefault(); document.getElementById('org-instances')?.scrollIntoView({ behavior: 'smooth' }); }}>Les instances</a>
            <a href="#org-benevoles" onClick={(e) => { e.preventDefault(); document.getElementById('org-benevoles')?.scrollIntoView({ behavior: 'smooth' }); }}>Ils donnent de leur temps</a>
          </nav>)}
      </div>

      {err ? (
        <div className="org-vide" role="alert"><h2>L’organigramme ne s’ouvre pas</h2><p className="muted">{err}</p><button type="button" className="o-btn" onClick={charger}>Réessayer</button></div>
      ) : !o ? (
        <div className="org-squel" role="status" aria-label="Chargement de l’organigramme"><div /><div /><div /></div>
      ) : vue === 'liste' ? (
        <Liste tous={tous} q={q} effacer={() => setQ('')} />
      ) : (
        <Ensemble o={o} aider={setAide} />
      )}

      {o && (
        <section className="org-merci" aria-labelledby="org-merci-t">
          <h2 id="org-merci-t">Vous aussi, vous voulez aider ?</h2>
          <p>Une heure au forum, une visite à un aîné, un coup de main dans un pôle : chaque aide compte, et votre nom rejoindra l’organigramme.</p>
          <button type="button" className="o-btn" onClick={() => setAide({ titre: 'Proposer mon aide' })}><Ico n="main" />Je propose mon aide</button>
        </section>)}

      <p className="muted" style={{ fontSize: 'var(--t-meta)' }}>
        Aucune coordonnée n’est affichée ici : pour joindre quelqu’un, utilisez « Écrire ». Votre présentation se modifie dans{' '}
        <button type="button" className="o-lien" onClick={() => { location.hash = '#organigramme/moi'; }}>Ma présentation</button>.
      </p>

      {aide && <FeuilleAide aide={aide} fermer={() => setAide(null)} aller={aller} />}
    </div>
  );
}

/* ================================================================ Vue d'ensemble : étages reliés par le fil bronze */
function Ensemble({ o, aider }: { o: Org; aider: (a: Aide) => void }) {
  return (
    <div className="org-etages">
      <section className="org-etage plein org-section" id="org-bureau" aria-labelledby="org-bureau-t">
        <h2 id="org-bureau-t">Le bureau</h2>
        <p className="muted">Élu par l’assemblée générale, il conduit la maison au quotidien.</p>
        <div className="org-grille">
          {o.bureau.map((b) => b.a_pourvoir
            ? <APourvoir key={b.poste} titre={b.libelle} aider={() => aider({ poste: b.poste, titre: `${b.libelle} de la maison` })} />
            : b.personnes.map((p) => <CartePersonne key={`${b.poste}:${p.cle}`} p={p} />))}
        </div>
      </section>

      <section className="org-etage plein org-section" id="org-poles" aria-labelledby="org-poles-t">
        <h2 id="org-poles-t">Les pôles</h2>
        <p className="muted">Chaque pôle a une mission, une personne responsable, un ou une adjointe, et une équipe.</p>
        <div className="org-grille" style={{ gridTemplateColumns: '1fr' }}>
          {o.poles.map((x) => <BlocPole key={x.id} x={x} aider={aider} />)}
        </div>
      </section>

      <section className="org-etage plein org-section" id="org-instances" aria-labelledby="org-instances-t">
        <h2 id="org-instances-t">Les instances</h2>
        <p className="muted">Prévues par les statuts, elles veillent à l’équité et à la mémoire de la famille.</p>
        {o.instances.map((i) => (
          <div key={i.code} className="org-instance">
            <div className="org-i-tete"><Ico n={i.code === 'conseil_anciens' ? 'sage' : 'balance'} /><h3>{i.nom}</h3></div>
            <p>{i.mission}</p>
            {i.membres.length > 0
              ? <div className="org-mini">{i.membres.map((p) => <MiniPersonne key={p.cle} p={p} />)}</div>
              : i.composition && <p className="muted">{i.composition} Ses membres seront présentés ici.</p>}
          </div>))}
        {o.permanence.length > 0 && (
          <div className="org-instance">
            <div className="org-i-tete"><Ico n="horloge" /><h3>Permanence décès</h3></div>
            <p>En cas de décès ou d’hospitalisation, la maison répond. Deux personnes se relaient.</p>
            <div className="org-mini">{o.permanence.map((p) => <MiniPersonne key={p.cle} p={p} />)}</div>
          </div>)}
      </section>

      <section className="org-etage org-section" id="org-benevoles" aria-labelledby="org-benevoles-t">
        <h2 id="org-benevoles-t">Ils donnent de leur temps</h2>
        <p className="muted">Bénévoles et intervenants : sans eux, rien ne se ferait. Merci à chacune et à chacun.</p>
        {o.benevoles.length === 0 ? (
          <div className="org-vide"><p>Les premiers bénévoles apparaîtront ici dès leur arrivée.</p>
            <button type="button" className="o-btn contour petit" onClick={() => aider({ poste: 'benevole', titre: 'Devenir bénévole' })}>Devenir bénévole</button></div>
        ) : o.benevoles.map((g) => (
          <div key={g.groupe} className="org-section" style={{ gap: 10 }}>
            <h3>{g.libelle} <span className="muted" style={{ fontWeight: 400 }}>· {g.personnes.length}</span></h3>
            <div className="org-trombi">{g.personnes.map((p) => (
              <button key={p.cle} type="button" className="org-noeud" onClick={() => ouvrirPersonne(p.cle)}>
                <Avatar p={p} />
                <b>{p.nom}</b>
                {p.texte ? <span className="org-t-quoi">{p.texte}</span> : <small>{p.fonction}</small>}
              </button>))}
            </div>
          </div>))}
      </section>
    </div>
  );
}

function BlocPole({ x, aider }: { x: Org['poles'][number]; aider: (a: Aide) => void }) {
  const dirige = [...x.responsables, ...x.adjoints];
  const resume = dirige.length ? dirige.map((p) => p.prenom || p.nom).join(', ') + (x.equipe.length ? ` et ${x.equipe.length} dans l’équipe` : '') : 'Poste à pourvoir';
  return (
    <details className="org-pole" id={`org-pole-${x.id}`}>
      <summary>
        <span className="org-p-tuile"><Ico n={ICONE_POLE[x.id] ?? 'groupe'} /></span>
        <span><span className="org-p-nom">{x.nom}</span><br /><span className="org-p-qui">{resume}</span></span>
        <span className="org-p-fleche"><Ico n="bas" /></span>
      </summary>
      <div className="org-p-corps">
        {x.mission && <p className="org-p-mission">{x.mission}</p>}
        <p className="org-sous">Responsable</p>
        {x.responsables.length ? x.responsables.map((p) => <CartePersonne key={p.cle} p={p} />)
          : <APourvoir titre="Responsable du pôle" aider={() => aider({ pole: x.id, poleNom: x.nom, poste: 'responsable', titre: `Responsable du pôle ${x.nom}` })} />}
        <p className="org-sous">Adjoint ou adjointe</p>
        {x.adjoints.length ? x.adjoints.map((p) => <CartePersonne key={p.cle} p={p} />)
          : <APourvoir titre="Adjoint ou adjointe" aider={() => aider({ pole: x.id, poleNom: x.nom, poste: 'adjoint', titre: `Adjoint du pôle ${x.nom}` })} />}
        <p className="org-sous">L’équipe</p>
        {x.equipe.length ? <Rangees liste={x.equipe} /> : (
          <div className="org-mini"><button type="button" className="org-mini-vide" onClick={() => aider({ pole: x.id, poleNom: x.nom, poste: 'equipe', titre: `Rejoindre l’équipe du pôle ${x.nom}` })}>
            <Ico n="plus" />Rejoindre l’équipe</button></div>)}
      </div>
    </details>
  );
}

/* ================================================================ Briques */
export function CartePersonne({ p }: { p: Personne }) {
  return (
    <button type="button" className="org-carte" onClick={() => ouvrirPersonne(p.cle)}>
      <Avatar p={p} />
      <span className="org-c-txt">
        <span className="org-c-nom">{p.nom}</span>
        <span className="org-c-fct">{p.fonction}{p.sans_compte ? ' · arrive bientôt dans l’application' : ''}</span>
        {p.mission ? <span className="org-c-mission">{p.mission}</span> : p.texte ? <span className="org-c-extrait">{p.texte}</span> : null}
        <span className="org-c-suite">Lire sa présentation<Ico n="chevron" /></span>
      </span>
    </button>
  );
}
function MiniPersonne({ p }: { p: Personne }) {
  return <button type="button" onClick={() => ouvrirPersonne(p.cle)}><Avatar p={p} /><span>{p.nom}<small>{p.fonction}</small></span></button>;
}
function APourvoir({ titre, aider }: { titre: string; aider: () => void }) {
  return (
    <div className="org-pourvoir">
      <span className="org-pv-rond" aria-hidden="true"><Ico n="plus" /></span>
      <span><b>{titre}</b><span className="muted">Poste à pourvoir</span><br />
        <button type="button" className="o-lien lien-aide" onClick={aider}>Vous voulez aider ?</button></span>
    </div>
  );
}
function Rangees({ liste }: { liste: Personne[] }) {
  return (
    <ul className="org-rangees">
      {liste.map((p) => (
        <li key={p.cle} className="org-rangee">
          <button type="button" className="org-r-ouvrir-zone" onClick={() => ouvrirPersonne(p.cle)} style={{ gridColumn: '1 / 3' }}>
            <Avatar p={p} taille="s" /><span className="org-r-txt"><b>{p.nom}</b><small>{p.fonction}</small></span>
          </button>
          {p.ecrire ? <button type="button" className="org-ecrire-rond" onClick={() => ecrireA(p)} aria-label={`Écrire à ${p.nom}`}><Ico n="bulle" /></button> : <span />}
        </li>))}
    </ul>
  );
}

/* ================================================================ Vue liste */
function Liste({ tous, q, effacer }: { tous: (Personne & { ou: string[] })[]; q: string; effacer: () => void }) {
  const t = sansAccent(q.trim());
  const l = t ? tous.filter((p) => sansAccent(`${p.nom} ${p.ou.join(' ')} ${p.qualites.join(' ')}`).includes(t)) : tous;
  if (!l.length) return (
    <div className="org-vide"><p>Personne ne correspond à « {q} ».</p><button type="button" className="o-btn contour petit" onClick={effacer}>Effacer la recherche</button></div>);
  return (
    <section className="org-section" aria-label="Toutes les personnes">
      <p className="muted"><b style={{ color: 'var(--encre)' }}>{l.length} {l.length > 1 ? 'personnes' : 'personne'}</b>{t ? ' trouvées' : ' dans l’organigramme'}</p>
      <ul className="org-rangees" style={{ background: 'var(--blanc)', borderRadius: 'var(--r-carte)', padding: '4px 16px', boxShadow: 'var(--ombre-1)' }}>
        {l.map((p) => (
          <li key={p.cle} className="org-rangee">
            <button type="button" className="org-r-ouvrir-zone" onClick={() => ouvrirPersonne(p.cle)} style={{ gridColumn: '1 / 3' }}>
              <Avatar p={p} taille="s" /><span className="org-r-txt"><b>{p.nom}</b><small>{p.ou.join(' · ')}</small></span>
            </button>
            {p.ecrire ? <button type="button" className="org-ecrire-rond" onClick={() => ecrireA(p)} aria-label={`Écrire à ${p.nom}`}><Ico n="bulle" /></button> : <span />}
          </li>))}
      </ul>
    </section>
  );
}

/* ================================================================ Feuille « Vous voulez aider ? » */
/** Intégration : « Vous voulez aider ? » mène à l'engagement bénévole existant (« Accompagner des sorties » :
 *  profil d'accompagnateur, bénévole ou en mission, engagement avant toute mission). Quand L7 sera en ligne,
 *  « Rejoindre les volontaires » (rejoindre_volontaires) viendra s'ajouter ici. */
function VersEngagement({ aller, fermer, principal }: { aller: AllerFn; fermer: () => void; principal?: boolean }) {
  return (
    <div className="org-engage">
      <p><b>Deux façons d’aider dès maintenant</b></p>
      <p className="muted"><b>L’équipe des événements</b> (bénévoles) : accueil, scan, restauration le jour du forum et des fêtes. Les bénévoles choisissent leur poste dans leur espace bénévole.</p>
      <p className="muted"><b>Les accompagnants</b> : accompagner les sorties et les personnes. Vous dites qui vous pouvez accompagner ; les conditions sont précisées dans votre engagement.</p>
      <button type="button" className={principal ? 'o-btn' : 'o-btn contour'} onClick={() => { fermer(); aller('accompagner'); }}><Ico n="main" />Accompagner les sorties</button>
    </div>
  );
}

function FeuilleAide({ aide, fermer, aller }: { aide: Aide; fermer: () => void; aller: AllerFn }) {
  const sb = useMemo(() => createClient(), []);
  const [mot, setMot] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [fait, setFait] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('textarea, button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = ov; avant?.focus?.({ preventScroll: true }); };
  }, [fermer]);
  const envoyer = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('proposer_mon_aide', { p_pole: aide.pole ?? null, p_poste: aide.poste ?? null, p_mot: mot.trim() || null });
    setEnvoi(false);
    if (error) { setErr(erreurOrg(error)); return; }
    setFait(true); toast('Merci ! Votre proposition est partie.');
  };
  return createPortal(
    <div className="org">
      <div className="org-voile" onClick={fermer} />
      <div className="org-feuille" role="dialog" aria-modal="true" aria-labelledby="org-aide-t" ref={ref}>
        <div className="org-poignee" />
        <div className="org-feuille-tete"><h2 id="org-aide-t">{fait ? 'Merci !' : 'Vous voulez aider ?'}</h2>
          <button type="button" className="org-fermer" onClick={fermer} aria-label="Fermer"><Ico n="croix" /></button></div>
        {fait ? (
          <>
            <p>Votre proposition est arrivée au secrétariat{aide.poleNom ? ` et à la direction du pôle ${aide.poleNom}` : ''}. Quelqu’un vous répond dans votre messagerie.</p>
            <p className="muted">Une fois votre engagement validé, vous apparaîtrez dans l’organigramme. Pensez à écrire votre présentation.</p>
            <div className="org-f-actions">
              <button type="button" className="o-btn" onClick={() => { fermer(); location.hash = '#organigramme/moi'; }}>Écrire ma présentation</button>
              <button type="button" className="o-btn contour" onClick={fermer}>Fermer</button>
            </div>
            <VersEngagement aller={aller} fermer={fermer} />
          </>
        ) : (
          <>
            <p><b>{aide.titre}</b></p>
            {aide.poste === 'benevole' || !aide.poste ? <VersEngagement aller={aller} fermer={fermer} principal={aide.poste === 'benevole'} /> : null}
            <p className="muted">Dites en quelques mots ce que vous aimeriez faire et quand vous êtes disponible. Le secrétariat vous recontacte : rien n’est engagé tant que vous n’avez pas dit oui.</p>
            <div className="org-champ">
              <label htmlFor="org-aide-mot">Votre message (facultatif)</label>
              <textarea id="org-aide-mot" value={mot} maxLength={500} onChange={(e) => setMot(e.target.value)} placeholder="Par exemple : je peux aider le samedi, j’ai l’habitude d’organiser des événements…" />
              <span className="org-compteur">{mot.length}/500</span>
              <small>Pas de numéro de téléphone ici : on vous répond dans l’application.</small>
            </div>
            {err && <p className="org-erreur" role="alert">{err}</p>}
            <div className="org-f-actions">
              <button type="button" className="o-btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer ma proposition'}</button>
              <button type="button" className="o-btn contour" onClick={fermer}>Plus tard</button>
            </div>
          </>
        )}
      </div>
    </div>, document.body);
}
