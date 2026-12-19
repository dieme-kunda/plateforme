'use client';
// Pôles : tableau de chaque pôle (vue_pole) — demandes du pôle, chiffres lisibles en projection,
// liste nominative pour le responsable, l'adjoint et le bureau. Seules les familles qui ont donné leur accord apparaissent.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, FONCTIONS } from '@/lib/donnees';
import { ACTIVITES, BESOINS, LOGEMENTS } from '@/components/famille/commun';
import Demandes from './Demandes';
import { DepensesPole } from './finances/Depenses';
import Activites, { OngletsPole, useCouleurPole } from './Activites';
import RessourcesPole from './Ressources';
import { Chargement, Ico, Puces, exporterCsv, messageErreur, telNet, useAdmin, whatsapp, type R, type Vue } from './outils';

type Def = [string, string]; // clé, libellé
// Chiffres par pôle (les clés viennent de vue_pole)
const CHIFFRES: Record<string, Def[]> = {
  education: [['jeunes', 'jeunes de moins de 26 ans'], ['scolarises', 'à l’école ou étudiants'], ['soutien_scolaire', 'besoin de soutien scolaire'],
    ['orientation', 'besoin d’orientation'], ['stage_alternance', 'cherchent un stage ou une alternance'], ['activites', 'activités et sorties'], ['garde', 'garde d’enfant']],
  solidarite: [['aines_65', 'aînés de 65 ans et plus'], ['retraites', 'à la retraite'], ['au_pays', 'aînés vivant hors de France'], ['handicap', 'handicap, TDAH ou DYS']],
  juridique: [['retraites', 'à la retraite'], ['proprietaires', 'propriétaires'], ['locataires', 'locataires'], ['heberges', 'hébergés']],
  entrepreneuriat: [['recherche_emploi', 'cherchent un emploi'], ['stage_alternance', 'cherchent un stage ou une alternance'], ['en_activite', 'en activité']],
  culture: [['villages_a_valider', 'villages à valider'], ['defunts_registre', 'défunts au registre']],
  village: [['villages_a_valider', 'villages à valider'], ['defunts_registre', 'défunts au registre']],
  communication: [['inscrits', 'membres inscrits'], ['cartes_actives', 'cartes actives'], ['inscrits_30j', 'inscrits ces 30 jours'], ['familles_accord_poles', 'familles ayant donné leur accord']],
  finances: [['inscrits', 'membres inscrits'], ['cartes_actives', 'cartes actives'], ['inscrits_30j', 'inscrits ces 30 jours'], ['familles_accord_poles', 'familles ayant donné leur accord']],
};
// Répartitions (objets { libellé: nombre })
const REPARTITIONS: Record<string, Def[]> = {
  entrepreneuriat: [['competences', 'Compétences dans la famille']],
  culture: [['villages', 'Villages des familles'], ['langues', 'Langues parlées']],
  village: [['villages', 'Villages des familles'], ['langues', 'Langues parlées']],
};
// Colonnes de la liste nominative
type Col = [string, string, (l: R) => string];
const lib = (t: [string, string][], k?: string | null) => (k ? t.find(([c]) => c === k)?.[1] ?? k : '');
const besoins = (l: R) => ((l.besoins as string[] | null) ?? []).map((b) => lib(BESOINS, b)).join(', ');
const age = (l: R) => (l.age != null ? `${l.age} ans` : '');
const COLONNES: Record<string, Col[]> = {
  education: [['age', 'Âge', age], ['classe', 'Classe', (l) => l.classe ?? ''], ['etablissement', 'Établissement', (l) => l.etablissement ?? ''],
    ['besoins', 'Besoins', besoins], ['ville', 'Ville', (l) => l.ville ?? '']],
  solidarite: [['age', 'Âge', age], ['activite', 'Situation', (l) => lib(ACTIVITES, l.activite)], ['besoins', 'Besoins', besoins], ['ville', 'Ville', (l) => l.ville ?? ''], ['pays', 'Pays', (l) => l.pays ?? '']],
  juridique: [['age', 'Âge', age], ['activite', 'Situation', (l) => lib(ACTIVITES, l.activite)], ['metier', 'Métier', (l) => l.metier ?? ''],
    ['logement', 'Logement', (l) => lib(LOGEMENTS, l.logement)], ['ville', 'Ville', (l) => l.ville ?? '']],
  entrepreneuriat: [['age', 'Âge', age], ['activite', 'Situation', (l) => lib(ACTIVITES, l.activite)], ['metier', 'Métier', (l) => l.metier ?? ''],
    ['besoins', 'Besoins', besoins], ['ville', 'Ville', (l) => l.ville ?? '']],
};

const pluriel = (n: number, s: string, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;

// Niveau scolaire théorique, calculé d'après l'année de naissance (rpc effectifs_scolaires, sans aucun nom)
const NIVEAUX: { titre: string; n: [string, string][] }[] = [
  { titre: 'Petite enfance', n: [['creche', 'Moins de 3 ans']] },
  { titre: 'Maternelle', n: [['ps', 'Petite section'], ['ms', 'Moyenne section'], ['gs', 'Grande section']] },
  { titre: 'École primaire', n: [['cp', 'CP'], ['ce1', 'CE1'], ['ce2', 'CE2'], ['cm1', 'CM1'], ['cm2', 'CM2']] },
  { titre: 'Collège', n: [['6e', '6e'], ['5e', '5e'], ['4e', '4e'], ['3e', '3e']] },
  { titre: 'Lycée', n: [['2nde', 'Seconde'], ['1re', 'Première'], ['tle', 'Terminale']] },
  { titre: 'Après le bac', n: [['sup', '18 à 25 ans']] },
];
function EnfantsParClasse() {
  const sb = createClient();
  const [e, setE] = useState<Record<string, number> | null>(null);
  useEffect(() => { sb.rpc('effectifs_scolaires').then(({ data, error }) => setE(error ? null : ((data as Record<string, number>) ?? {}))); }, [sb]);
  if (!e) return null;
  const total = Object.values(e).reduce((a, b) => a + Number(b), 0);
  return (
    <div className="panneau ad-pile">
      <h3 className="ad-h2" style={{ margin: 0 }}>Les enfants et les jeunes par classe <span className="ad-compte">{total}</span></h3>
      <p className="muted" style={{ margin: 0 }}>Classe calculée d’après l’année de naissance, pour savoir à qui proposer un cours ou une sortie (par exemple un rattrapage pour les 6e). Une classe réelle différente (avance, redoublement) se lit dans la fiche.</p>
      <div className="ad-niveaux">
        {NIVEAUX.map((g) => {
          const st = g.n.reduce((a, [k]) => a + Number(e[k] ?? 0), 0);
          return (
            <div key={g.titre} className="ad-niveau">
              <b>{g.titre} <span>{st}</span></b>
              <ul className="ad-repartition">{g.n.map(([k, l]) => <li key={k}><span>{l}</span><b>{Number(e[k] ?? 0)}</b></li>)}</ul>
            </div>);
        })}
      </div>
    </div>
  );
}

export function MentionAccord({ n }: { n?: number | null }) {
  return (
    <p className="ad-pole-accord" role="note"><Ico n="cadenas" taille={22} />
      <span>Seules les familles qui ont donné leur accord apparaissent ici ({pluriel(Number(n ?? 0), 'famille')}).</span></p>
  );
}

function useNomsPoles() {
  const sb = createClient();
  const [liste, setListe] = useState<{ id: string; nom: string }[]>(POLES.map(({ id, nom }) => ({ id, nom })));
  useEffect(() => {
    sb.from('poles').select('id,nom,ordre').eq('actif', true).order('ordre').then(({ data }) => { if (data?.length) setListe(data as R[] as { id: string; nom: string }[]); });
  }, [sb]);
  return liste;
}

/* ---------------------------------------------------------------- Bureau : les 8 pôles */
export default function Poles({ param }: { param?: string }) {
  const [pole, sous, ...reste] = (param ?? '').split('/');
  if (pole && sous === 'activites') return <PageActivitesPole pole={pole} vue="poles" sous={reste.join('/') || undefined} retourListe />;
  if (pole) return <TableauPole pole={pole} demande={sous || undefined} vue="poles" retourListe />;
  return <ListePoles />;
}

function ListePoles() {
  const sb = createClient();
  const { aller } = useAdmin();
  const poles = useNomsPoles();
  const [vues, setVues] = useState<Record<string, R | null>>({});
  const [accord, setAccord] = useState<number | null>(null);
  useEffect(() => {
    let fini = false;
    Promise.all(poles.map((p) => sb.rpc('vue_pole', { p_pole: p.id }).then(({ data, error }) => [p.id, error ? null : (data as R)] as [string, R | null])))
      .then((res) => {
        if (fini) return;
        setVues(Object.fromEntries(res));
        const un = res.find(([, v]) => v)?.[1];
        setAccord(un ? Number(un.familles_accord ?? 0) : null);
      });
    return () => { fini = true; };
  }, [sb, poles]);
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Organisation</p><h1>Les pôles</h1></div></header>
      <p>Chaque pôle voit ses demandes et les chiffres utiles des familles. Les noms ne sont visibles que par le responsable, l’adjoint et le bureau.</p>
      {accord !== null && <MentionAccord n={accord} />}
      <ul className="ad-poles">
        {poles.map((p) => {
          const v = vues[p.id];
          const defs = (CHIFFRES[p.id] ?? []).slice(0, 2);
          return (
            <li key={p.id}>
              <button className="ad-pole-carte" onClick={() => aller('poles', p.id)}>
                <span className="ad-pole-nom"><Ico n="pole" /> <b>{p.nom}</b></span>
                {v === undefined ? <span className="small">Chargement…</span> : v === null ? <span className="small">Chiffres indisponibles.</span> : (
                  <span className="ad-pole-mini">
                    <span><b>{v.demandes?.nouvelles ?? 0}</b> nouvelle{(v.demandes?.nouvelles ?? 0) > 1 ? 's' : ''}</span>
                    <span><b>{v.demandes?.en_cours ?? 0}</b> en cours</span>
                    {(v.demandes?.urgentes ?? 0) > 0 && <span className="err"><b>{v.demandes.urgentes}</b> urgente{v.demandes.urgentes > 1 ? 's' : ''}</span>}
                    {defs.map(([k, l]) => <span key={k}><b>{Number(v.chiffres?.[k] ?? 0)}</b> {l}</span>)}
                  </span>
                )}
                <span className="ad-pole-ouvrir">Ouvrir le tableau <Ico n="suite" taille={22} /></span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---------------------------------------------------------------- Membre de pôle : « Mon pôle » */
export function MonPole({ param }: { param?: string }) {
  const { poles, aller } = useAdmin();
  const [id, sous, ...reste] = (param ?? '').split('/');
  const activites = sous === 'activites';
  const demande = activites ? undefined : sous || undefined;
  const actuel = poles.find((p) => p.id === id) ?? poles[0];
  if (!actuel) return <div className="ad-page"><p>Vous n’êtes rattaché à aucun pôle pour le moment.</p></div>;
  if (activites) return (
    <>
      {poles.length > 1 && !reste.length && (
        <div className="ad-page" style={{ paddingBottom: 0 }}>
          <Puces label="Choisir un pôle" valeur={actuel.id} changer={(v) => aller('pole', `${v}/activites`)} options={poles.map((p) => [p.id, p.nom] as [string, string])} />
        </div>
      )}
      <PageActivitesPole key={actuel.id} pole={actuel.id} vue="pole" sous={reste.join('/') || undefined} />
    </>
  );
  return (
    <>
      {poles.length > 1 && !demande && (
        <div className="ad-page" style={{ paddingBottom: 0 }}>
          <Puces label="Choisir un pôle" valeur={actuel.id} changer={(v) => aller('pole', v)} options={poles.map((p) => [p.id, p.nom] as [string, string])} />
        </div>
      )}
      <TableauPole key={actuel.id} pole={actuel.id} demande={demande} vue="pole" />
    </>
  );
}

/* ---------------------------------------------------------------- Activités d'un pôle (onglet « Activités ») */
function PageActivitesPole({ pole, vue, sous, retourListe }: { pole: string; vue: Vue; sous?: string; retourListe?: boolean }) {
  const { aller } = useAdmin();
  const couleur = useCouleurPole(pole);
  return (
    <div className="ad-page">
      {retourListe && !sous && <button className="lien ad-retour" onClick={() => aller('poles')}><Ico n="retour" /> Tous les pôles</button>}
      {!sous && <OngletsPole actif="activites" couleur={couleur} vers={(o) => aller(vue, o === 'activites' ? `${pole}/activites` : pole)} />}
      <Activites pole={pole} vue={vue} prefixe={`${pole}/activites`} sous={sous} />
    </div>
  );
}

/* ---------------------------------------------------------------- Tableau d'un pôle */
function TableauPole({ pole, demande, vue, retourListe }: { pole: string; demande?: string; vue: Vue; retourListe?: boolean }) {
  const sb = createClient();
  const { aller, gouv, poles, tresorerie } = useAdmin();
  const noms = useNomsPoles();
  const [v, setV] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [refs, setRefs] = useState<Record<string, string>>({});
  const nom = noms.find((p) => p.id === pole)?.nom ?? POLES.find((p) => p.id === pole)?.nom ?? pole;
  const moi = poles.find((p) => p.id === pole);
  const couleur = useCouleurPole(pole);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('vue_pole', { p_pole: pole });
    if (error) { setErr(messageErreur(error)); return; }
    setErr(''); setV(data as R);
  }, [sb, pole]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => {
    // Libellés des compétences et des langues (répartitions)
    if (!REPARTITIONS[pole]) return;
    Promise.all([sb.from('ref_competences').select('code,libelle'), sb.from('ref_langues').select('code,libelle')]).then(([c, l]) =>
      setRefs(Object.fromEntries([...((c.data as R[]) ?? []), ...((l.data as R[]) ?? [])].map((x) => [x.code, x.libelle]))));
  }, [sb, pole]);

  const dans = { vue, pole, nom };
  if (demande) return <Demandes param={demande} dans={dans} />;

  const liste = (v?.liste as R[] | null) ?? null;
  const cols = COLONNES[pole] ?? [];
  const exporter = () => {
    if (!liste) return;
    exporterCsv(`pole-${pole}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Prénom', 'Nom', ...cols.map(([, l]) => l), 'Référent du foyer', 'Téléphone du référent'],
      liste.map((l) => [l.prenom ?? '', l.nom ?? '', ...cols.map(([, , f]) => f(l)), l.referent ?? '', l.referent_tel ?? '']));
  };

  return (
    <div className="ad-page">
      {retourListe && <button className="lien ad-retour" onClick={() => aller('poles')}><Ico n="retour" /> Tous les pôles</button>}
      <OngletsPole actif="tableau" couleur={couleur} vers={(o) => aller(vue, o === 'activites' ? `${pole}/activites` : pole)} />
      <header className="ad-titre">
        <div><p className="lab">{gouv && !moi ? 'Tableau du pôle' : moi ? FONCTIONS[moi.fonction] ?? 'Membre du pôle' : 'Tableau du pôle'}</p><h1>{nom}</h1></div>
        <button className="btn o sm" onClick={charger}>Actualiser</button>
      </header>
      <p className="erreur" role="alert">{err}</p>
      {!v ? (!err && <Chargement />) : (<>
        <MentionAccord n={v.familles_accord} />

        <section aria-labelledby="t-pole-dem" className="ad-pile">
          <h2 id="t-pole-dem" className="ad-h2">Les demandes en un coup d’œil</h2>
          <div className="ad-chiffres grands">
            <div className={`ad-chiffre${(v.demandes?.urgentes ?? 0) > 0 ? ' alerte' : ''}`}><b>{v.demandes?.urgentes ?? 0}</b><span>{(v.demandes?.urgentes ?? 0) > 1 ? 'urgentes' : 'urgente'}</span></div>
            <div className="ad-chiffre"><b>{v.demandes?.nouvelles ?? 0}</b><span>{(v.demandes?.nouvelles ?? 0) > 1 ? 'nouvelles' : 'nouvelle'}</span></div>
            <div className="ad-chiffre"><b>{v.demandes?.en_cours ?? 0}</b><span>en cours</span></div>
            <div className="ad-chiffre"><b>{v.demandes?.total ?? 0}</b><span>au total</span></div>
          </div>
        </section>

        <section aria-labelledby="t-pole-chiffres" className="ad-pile">
          <h2 id="t-pole-chiffres" className="ad-h2">Les familles en chiffres</h2>
          <div className="ad-chiffres grands">
            {(CHIFFRES[pole] ?? Object.entries(v.chiffres ?? {}).filter(([, x]) => typeof x === 'number').map(([k]) => [k, k] as Def)).map(([k, l]) => (
              <div key={k} className="ad-chiffre"><b>{Number(v.chiffres?.[k] ?? 0)}</b><span>{l}</span></div>))}
          </div>
          {pole === 'education' && <EnfantsParClasse />}
          {(REPARTITIONS[pole] ?? []).map(([k, l]) => {
            const o = Object.entries((v.chiffres?.[k] as Record<string, number>) ?? {}).sort((a, b) => b[1] - a[1]);
            return (
              <div key={k} className="panneau ad-pile">
                <h3 className="ad-h2" style={{ margin: 0 }}>{l}</h3>
                {!o.length ? <p className="muted">Rien pour le moment.</p> : (
                  <ul className="ad-repartition">
                    {o.slice(0, 20).map(([c, n]) => <li key={c}><span>{refs[c] ?? c}</span><b>{n}</b></li>)}
                  </ul>
                )}
              </div>
            );
          })}
        </section>

        {cols.length > 0 && (
          <section aria-labelledby="t-pole-liste" className="ad-pile">
            <div className="ad-titre"><h2 id="t-pole-liste" className="ad-h2" style={{ margin: 0 }}>Les personnes à accompagner {liste && <span className="ad-compte">{liste.length}</span>}</h2>
              {liste && liste.length > 0 && <button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter (tableur)</button>}</div>
            {!v.noms || !liste ? (
              <p className="panneau"><Ico n="cadenas" taille={22} /> Les noms sont visibles par le responsable et l’adjoint du pôle.</p>
            ) : !liste.length ? <p className="muted">Personne pour le moment.</p> : (
              <ul className="ad-liste">
                {liste.map((l, i) => {
                  const wa = whatsapp(l.referent_tel);
                  return (
                    <li key={i} className="ad-item">
                      <div className="ad-item-txt">
                        <b>{[l.prenom, l.nom].filter(Boolean).join(' ') || 'Sans nom'}</b>
                        <span>{cols.map(([, lb, f]) => { const x = f(l); return x ? `${lb} : ${x}` : ''; }).filter(Boolean).join(' · ')}</span>
                        {l.referent && <span>Référent du foyer : {l.referent}{l.referent_tel ? ` · ${l.referent_tel}` : ''}</span>}
                      </div>
                      {l.referent_tel && (
                        <div className="ad-item-actions">
                          <a className="btn o sm" href={`tel:${telNet(l.referent_tel)}`}><Ico n="tel" /> Appeler</a>
                          {wa && <a className="btn o sm" href={wa} target="_blank" rel="noopener noreferrer"><Ico n="whatsapp" /> WhatsApp</a>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        {!cols.length && !v.noms && <p className="muted">Les noms sont visibles par le responsable et l’adjoint du pôle.</p>}

        {!['communication', 'finances'].includes(pole) && <RessourcesPole pole={pole} />}

        {(gouv || tresorerie || moi?.dirige) && <DepensesPole pole={pole} />}

        <Demandes dans={dans} />
      </>)}
    </div>
  );
}
