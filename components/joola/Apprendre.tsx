'use client';
/* Apprendre le joola (diola fogny) : des leçons par thème, des cartes à retourner, des petits jeux,
   les dialogues « on dit / on répond » et des phrases à remettre dans l'ordre.
   Tout vient du lexique de la maison (table mots_joola) : rien n'est inventé ni traduit par la machine.
   Les familles ne voient que les mots publiés par le pôle Culture ; l'équipe qui gère le lexique
   (gouvernement, pôle Culture) voit aussi, en aperçu, les mots encore à vérifier. */
import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import MotDuJour from './MotDuJour';
import ProposerCorrection from './Correction';

type Mot = { id: string; mot: string; sens: string | null; usage: string | null; reponse: string | null; categorie: string; publie: boolean; ordre: number | null };
type Progres = Record<string, { n: number; vu: number }>; // n : 0 à 3 (3 = bien su)
type Vue = { k: 'accueil' } | { k: 'cartes'; cat: string } | { k: 'jeu'; cat: string | null; ids: string[] } | { k: 'dialogues' } | { k: 'phrases' };

const THEMES: [string, string, string][] = [
  ['salutations', 'Se saluer', 'Bonjour, comment ça va, au revoir'],
  ['politesse', 'La politesse', 'Merci, s’il vous plaît, pardon'],
  ['famille', 'La famille', 'Père, mère, frères, sœurs, anciens'],
  ['vie_quotidienne', 'La vie de tous les jours', 'Manger, la maison, le temps qui passe'],
  ['fetes', 'Fêtes et cérémonies', 'Les grands moments de la famille'],
  ['phrases', 'Phrases utiles', 'Des phrases entières, pour parler'],
  ['proverbes', 'Proverbes', 'La sagesse des anciens'],
];
const CLE = 'dk-joola-progres';
const melanger = <T,>(l: T[]) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// Dates en heure locale (une séance à 0 h 30 compte pour aujourd'hui)
const jour = (decalage = 0) => { const d = new Date(); d.setDate(d.getDate() + decalage); return d.toLocaleDateString('sv-SE'); };
const estObjet = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const nbMots = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export default function ApprendreJoola({ membre }: { membre: string }) {
  const cle = `${CLE}-${membre}`; // progrès propres à chaque membre, même sur une tablette partagée
  const sb = createClient();
  const [mots, setMots] = useState<Mot[] | null>(null);
  const [err, setErr] = useState(false);
  const [progres, setProgres] = useState<Progres>({});
  const [serie, setSerie] = useState<{ d: string; n: number }>({ d: '', n: 0 });
  const [vue, setVue] = useState<Vue>({ k: 'accueil' });

  useEffect(() => {
    sb.from('mots_joola').select('id,mot,sens,usage,reponse,categorie,publie,ordre').neq('statut', 'refuse').order('ordre').order('mot')
      .then(({ data, error }) => { if (error) setErr(true); else setMots((data ?? []) as Mot[]); });
    try {
      const p = JSON.parse(localStorage.getItem(cle) || '{}'); if (estObjet(p)) setProgres(p);
      const q = JSON.parse(localStorage.getItem(cle + '-serie') || '{}'); if (estObjet(q) && typeof q.d === 'string') setSerie({ d: q.d, n: Number(q.n) || 0 });
    } catch { /* rien */ }
  }, [sb, cle]);

  // Une réponse donnée : on avance ou on recule le mot dans sa boîte, et on compte la série de jours
  const noter = (id: string, su: boolean) => {
    setProgres((p) => {
      const n = su ? Math.min(3, (p[id]?.n ?? 0) + 1) : 0;
      const q = { ...p, [id]: { n, vu: Date.now() } };
      try { localStorage.setItem(cle, JSON.stringify(q)); } catch { /* rien */ }
      return q;
    });
    const auj = jour();
    if (serie.d !== auj) {
      const s = { d: auj, n: serie.d === jour(-1) ? serie.n + 1 : 1 };
      setSerie(s); try { localStorage.setItem(cle + '-serie', JSON.stringify(s)); } catch { /* rien */ }
    }
  };

  const liste = mots ?? [];
  const apercu = liste.some((m) => !m.publie);
  const parTheme = (c: string) => liste.filter((m) => m.categorie === c);
  const sus = liste.filter((m) => (progres[m.id]?.n ?? 0) >= 2).length;
  const dialogues = liste.filter((m) => m.reponse);
  const phrases = liste.filter((m) => m.sens && nbMots(m.mot) >= 3);
  const assezPourJouer = liste.filter((m) => m.sens).length >= 4;
  const serieVue = serie.d === jour() || serie.d === jour(-1) ? serie.n : 0;

  if (err) return <p className="erreur" role="alert">Les leçons n’ont pas pu se charger. Vérifiez votre connexion et réessayez.</p>;
  if (mots === null) return <p className="muted" role="status">Chargement des leçons…</p>;

  if (vue.k === 'cartes') return <Cartes mots={parTheme(vue.cat)} titre={THEMES.find(([c]) => c === vue.cat)?.[1] ?? ''} noter={noter} retour={() => setVue({ k: 'accueil' })} jouer={assezPourJouer ? () => setVue({ k: 'jeu', cat: vue.cat, ids: parTheme(vue.cat).map((m) => m.id) }) : undefined} />;
  if (vue.k === 'jeu') {
    const base = liste.filter((m) => vue.ids.includes(m.id));
    return <Jeu mots={base} tous={liste} titre={vue.cat ? THEMES.find(([c]) => c === vue.cat)?.[1] ?? '' : 'Révision du jour'} noter={noter} retour={() => setVue({ k: 'accueil' })} />;
  }
  if (vue.k === 'dialogues') return <Dialogues mots={dialogues} noter={noter} retour={() => setVue({ k: 'accueil' })} />;
  if (vue.k === 'phrases') return <Phrases mots={phrases} noter={noter} retour={() => setVue({ k: 'accueil' })} />;

  return (
    <div className="es-pile jl">
      <div className="es-titre"><h2>Apprendre le joola</h2><p>Le diola fogny de la maison, mot après mot, pour arriver à parler.</p></div>

      {apercu && (
        <div className="jl-apercu" role="note">
          <b>Aperçu de l’équipe</b>
          <span>{liste.filter((m) => !m.publie).length} mots attendent la vérification du pôle Culture : ils sont marqués « à vérifier ». Les familles ne voient que les mots publiés.</span>
        </div>)}

      {liste.length === 0 ? (
        <div className="es-vide"><p>Le pôle Culture vérifie les premiers mots avec les anciens. Les leçons s’ouvrent dès qu’ils sont publiés.</p></div>
      ) : (<>
        <section className="jl-bilan" aria-label="Mes progrès">
          <div><b>{sus}</b><span>mot{sus > 1 ? 's' : ''} su{sus > 1 ? 's' : ''} sur {liste.length}</span></div>
          <div><b>{serieVue}</b><span>jour{serieVue > 1 ? 's' : ''} de suite</span></div>
          {assezPourJouer && <button type="button" className="btn" onClick={() => setVue({ k: 'jeu', cat: null, ids: liste.filter((m) => m.sens)
            .sort((a, b) => (progres[a.id]?.n ?? 0) - (progres[b.id]?.n ?? 0) || (progres[a.id]?.vu ?? 0) - (progres[b.id]?.vu ?? 0)).slice(0, 10).map((m) => m.id) })}>Réviser 10 mots</button>}
        </section>

        <section aria-labelledby="jl-lecons"><p className="es-lab" id="jl-lecons">Les leçons</p>
          <ul className="jl-lecons">
            {THEMES.map(([c, t, d]) => {
              const l = parTheme(c); if (!l.length) return null;
              const s = l.filter((m) => (progres[m.id]?.n ?? 0) >= 2).length;
              return (
                <li key={c}><button type="button" onClick={() => setVue({ k: 'cartes', cat: c })}>
                  <span className="jl-l-txt"><b>{t}</b><small>{d} · {l.length} mot{l.length > 1 ? 's' : ''}</small></span>
                  <span className="jl-barre" role="img" aria-label={`${s} sur ${l.length} sus`}><i style={{ width: `${Math.round((s / l.length) * 100)}%` }} /></span>
                  <i className="jl-chev" aria-hidden="true">›</i>
                </button></li>);
            })}
          </ul>
        </section>

        {(new Set(dialogues.map((m) => m.reponse)).size >= 2 || phrases.length >= 1) && (
          <section aria-labelledby="jl-parler"><p className="es-lab" id="jl-parler">Pour parler</p>
            <ul className="jl-lecons">
              {new Set(dialogues.map((m) => m.reponse)).size >= 2 && <li><button type="button" onClick={() => setVue({ k: 'dialogues' })}>
                <span className="jl-l-txt"><b>On vous dit… vous répondez</b><small>Les échanges de tous les jours · {dialogues.length}</small></span><i className="jl-chev" aria-hidden="true">›</i></button></li>}
              {phrases.length >= 1 && <li><button type="button" onClick={() => setVue({ k: 'phrases' })}>
                <span className="jl-l-txt"><b>Construire une phrase</b><small>Remettre les mots dans l’ordre · {phrases.length}</small></span><i className="jl-chev" aria-hidden="true">›</i></button></li>}
            </ul>
          </section>)}
      </>)}

      <MotDuJour connecte />
      <p className="small muted" style={{ margin: 0 }}>Le son viendra ensuite : des aînés de la famille enregistreront la prononciation. Une voix de machine ne sait pas lire le joola.</p>
    </div>
  );
}

function Tete({ titre, retour, compte }: { titre: string; retour: () => void; compte?: string }) {
  return (
    <div className="jl-tete">
      <button type="button" className="lien" onClick={retour}>← Les leçons</button>
      <div><h2>{titre}</h2>{compte && <span className="muted">{compte}</span>}</div>
    </div>);
}
const AVerifier = ({ m }: { m: Mot }) => (m.publie ? null : <span className="pastille att">À vérifier</span>);

/** Cartes à retourner : le mot en joola, puis son sens. */
function Cartes({ mots, titre, noter, retour, jouer }: { mots: Mot[]; titre: string; noter: (id: string, su: boolean) => void; retour: () => void; jouer?: () => void }) {
  const [ordre] = useState(() => mots); // série figée à l'ouverture
  const focus = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [vu, setVu] = useState(false);
  const [bilan, setBilan] = useState({ su: 0, revoir: 0 });
  const m = ordre[i];
  useEffect(() => { focus.current?.focus(); }, [i, vu]);
  const suivant = (su: boolean) => { noter(m.id, su); setBilan((b) => ({ su: b.su + (su ? 1 : 0), revoir: b.revoir + (su ? 0 : 1) })); setVu(false); setI(i + 1); };
  if (!m) return (
    <div className="es-pile jl">
      <Tete titre={titre} retour={retour} />
      <div className="jl-fin"><b>Leçon terminée</b><p>{bilan.su} mot{bilan.su > 1 ? 's' : ''} que vous saviez, {bilan.revoir} à revoir.</p>
        <div className="fa-boutons">{jouer && <button className="btn" onClick={jouer}>S’entraîner sur cette leçon</button>}<button className="btn o" onClick={() => { setI(0); setBilan({ su: 0, revoir: 0 }); }}>Recommencer</button></div></div>
    </div>);
  return (
    <div className="es-pile jl">
      <Tete titre={titre} retour={retour} compte={`${i + 1} sur ${ordre.length}`} />
      <div className="jl-carte" aria-live="polite" ref={focus} tabIndex={-1}>
        <AVerifier m={m} />
        <p className="jl-mot" lang="dyo">{m.mot}</p>
        {!vu ? <button type="button" className="btn cr" onClick={() => setVu(true)}>Voir ce que ça veut dire</button> : (<>
          {m.sens && <p className="jl-sens">{m.sens}</p>}
          {m.usage && <p className="jl-usage">{m.usage}</p>}
          {m.reponse && <p className="jl-usage">On répond : <b lang="dyo">{m.reponse}</b></p>}
        </>)}
      </div>
      <ProposerCorrection key={m.id} mot={m} />
      {vu && (
        <div className="jl-choix">
          <button type="button" className="btn o" onClick={() => suivant(false)}>À revoir</button>
          <button type="button" className="btn" onClick={() => suivant(true)}>Je le savais</button>
        </div>)}
    </div>
  );
}

/** Petit jeu : trouver le sens d'un mot joola, ou le mot joola d'un sens. */
function Jeu({ mots, tous, titre, noter, retour }: { mots: Mot[]; tous: Mot[]; titre: string; noter: (id: string, su: boolean) => void; retour: () => void }) {
  const [questions] = useState(() => melanger(mots.filter((m) => m.sens)).slice(0, 10).map((m, k) => {
    const sens = k % 2 === 0; // une fois joola → français, une fois français → joola
    const vus = new Set([sens ? m.sens : m.mot]);
    const voisins = melanger(tous.filter((x) => x.id !== m.id && x.sens && x.sens !== m.sens && x.mot !== m.mot))
      .sort((a, b) => Number(b.categorie === m.categorie) - Number(a.categorie === m.categorie))
      .filter((x) => { const t = sens ? x.sens : x.mot; if (vus.has(t)) return false; vus.add(t); return true; }).slice(0, 3);
    return { m, sens, options: melanger([m, ...voisins]) };
  }).filter((q) => q.options.length >= 3)); // série figée à l'ouverture
  const [i, setI] = useState(0);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const q = questions[i];
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => { focus.current?.focus(); }, [i]);
  if (!questions.length) return <div className="es-pile jl"><Tete titre={titre} retour={retour} /><div className="es-vide"><p>Pas encore assez de mots pour jouer ici.</p></div></div>;
  if (!q) return (
    <div className="es-pile jl"><Tete titre={titre} retour={retour} />
      <div className="jl-fin"><b>{score} bonne{score > 1 ? 's' : ''} réponse{score > 1 ? 's' : ''} sur {questions.length}</b>
        <p>{score === questions.length ? 'Parfait ! Kasuumay !' : 'Les mots manqués reviendront dans la révision du jour.'}</p>
        <div className="fa-boutons"><button className="btn" onClick={retour}>Retour aux leçons</button></div></div>
    </div>);
  const repondre = (id: string) => { if (choisi) return; setChoisi(id); const ok = id === q.m.id; if (ok) setScore((s) => s + 1); noter(q.m.id, ok); };
  return (
    <div className="es-pile jl">
      <Tete titre={titre} retour={retour} compte={`Question ${i + 1} sur ${questions.length}`} />
      <div className="jl-carte petite" ref={focus} tabIndex={-1}>
        <AVerifier m={q.m} />
        <p className="jl-q">{q.sens ? 'Que veut dire :' : 'Comment dit-on en joola :'}</p>
        {q.sens ? <p className="jl-mot" lang="dyo">{q.m.mot}</p> : <p className="jl-mot fr">{q.m.sens}</p>}
      </div>
      <ul className="jl-options">
        {q.options.map((o) => {
          const etat = !choisi ? '' : o.id === q.m.id ? 'bon' : o.id === choisi ? 'faux' : '';
          return <li key={o.id}><button type="button" className={etat} disabled={!!choisi} onClick={() => repondre(o.id)} lang={q.sens ? 'fr' : 'dyo'}>{q.sens ? o.sens : o.mot}</button></li>;
        })}
      </ul>
      {choisi && (
        <div className="jl-retour" role="status">
          <b>{choisi === q.m.id ? 'Bonne réponse !' : 'Pas tout à fait.'}</b>
          <span><span lang="dyo">{q.m.mot}</span> : {q.m.sens}</span>
          <button className="btn" onClick={() => { setChoisi(null); setI(i + 1); }}>{i + 1 < questions.length ? 'Suivante' : 'Voir mon score'}</button>
        </div>)}
    </div>
  );
}

/** Retire la traduction écrite entre parenthèses (« … ») pour ne pas souffler la réponse : elle s'affiche après. */
function sansTraduction(t: string) { return t.replace(/\s*\(\s*«[^»]*»[^)]*\)/g, '').replace(/\s*;\s*$/, '').trim() || t; }

/** « On vous dit… vous répondez » : les échanges de tous les jours. */
function Dialogues({ mots, noter, retour }: { mots: Mot[]; noter: (id: string, su: boolean) => void; retour: () => void }) {
  const [questions] = useState(() => melanger(mots).slice(0, 8).map((m) => ({
    m, options: melanger([sansTraduction(m.reponse!), ...melanger(mots.filter((x) => x.reponse && sansTraduction(x.reponse) !== sansTraduction(m.reponse!)).map((x) => sansTraduction(x.reponse!))).filter((v, k, a) => a.indexOf(v) === k).slice(0, 2)]),
  })).filter((q) => q.options.length >= 2)); // série figée à l'ouverture
  const [i, setI] = useState(0);
  const [choisi, setChoisi] = useState<string | null>(null);
  const q = questions[i];
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => { focus.current?.focus(); }, [i]);
  if (!q) return <div className="es-pile jl"><Tete titre="On vous dit… vous répondez" retour={retour} /><div className="jl-fin"><b>Bien joué !</b><p>Essayez ces échanges en vrai, la prochaine fois que vous verrez un ancien.</p><div className="fa-boutons"><button className="btn" onClick={() => { setI(0); setChoisi(null); }}>Recommencer</button></div></div></div>;
  return (
    <div className="es-pile jl">
      <Tete titre="On vous dit… vous répondez" retour={retour} compte={`${i + 1} sur ${questions.length}`} />
      <div className="jl-bulle" ref={focus} tabIndex={-1}>
        <AVerifier m={q.m} />
        <span className="muted">On vous dit :</span>
        <p className="jl-mot" lang="dyo">{q.m.mot}</p>
        {choisi && q.m.sens && <span className="jl-sens">{q.m.sens}</span>}
      </div>
      <p className="jl-q">Que répondez-vous ?</p>
      <ul className="jl-options">
        {q.options.map((o) => {
          const bonne = sansTraduction(q.m.reponse!);
          const etat = !choisi ? '' : o === bonne ? 'bon' : o === choisi ? 'faux' : '';
          return <li key={o}><button type="button" lang="dyo" className={etat} disabled={!!choisi} onClick={() => { setChoisi(o); noter(q.m.id, o === bonne); }}>{o}</button></li>;
        })}
      </ul>
      {choisi && (
        <div className="jl-retour" role="status">
          <b>{choisi === sansTraduction(q.m.reponse!) ? 'C’est ça !' : 'On répond plutôt :'}</b>
          <span lang="dyo">{q.m.reponse}</span>
          {q.m.usage && <span className="muted">{q.m.usage}</span>}
          <button className="btn" onClick={() => { setChoisi(null); setI(i + 1); }}>Suivant</button>
        </div>)}
    </div>
  );
}

/** Construire une phrase : remettre dans l'ordre les mots d'une phrase vérifiée du lexique. */
function Phrases({ mots, noter, retour }: { mots: Mot[]; noter: (id: string, su: boolean) => void; retour: () => void }) {
  const [ordre] = useState(() => melanger(mots).slice(0, 8)); // série figée à l'ouverture
  const [i, setI] = useState(0);
  const m = ordre[i];
  const morceaux = m ? m.mot.trim().split(/\s+/) : [];
  const [pioche, setPioche] = useState<{ k: number; t: string }[]>([]);
  const [pris, setPris] = useState<{ k: number; t: string }[]>([]);
  const [fini, setFini] = useState<null | boolean>(null);
  useEffect(() => { const l = m ? m.mot.trim().split(/\s+/) : []; setPioche(melanger(l.map((t, k) => ({ k, t })))); setPris([]); setFini(null); }, [m]);
  if (!m) return <div className="es-pile jl"><Tete titre="Construire une phrase" retour={retour} /><div className="jl-fin"><b>Bravo !</b><p>Vous avez construit toutes les phrases de la série.</p><div className="fa-boutons"><button className="btn" onClick={retour}>Retour aux leçons</button></div></div></div>;
  const prendre = (x: { k: number; t: string }) => {
    if (fini !== null) return;
    const p = [...pris, x]; setPris(p); setPioche(pioche.filter((y) => y.k !== x.k));
    if (p.length === morceaux.length) { const ok = p.map((y) => y.t).join(' ') === morceaux.join(' '); setFini(ok); noter(m.id, ok); }
  };
  const rendre = (x: { k: number; t: string }) => { if (fini !== null) return; setPris(pris.filter((y) => y.k !== x.k)); setPioche([...pioche, x]); };
  return (
    <div className="es-pile jl">
      <Tete titre="Construire une phrase" retour={retour} compte={`${i + 1} sur ${ordre.length}`} />
      <div className="jl-carte petite"><AVerifier m={m} /><p className="jl-q">Dites en joola :</p><p className="jl-mot fr">{m.sens}</p></div>
      <div className="jl-phrase" role="group" aria-label="Votre phrase">{pris.length ? pris.map((x) => <button key={x.k} type="button" lang="dyo" onClick={() => rendre(x)}>{x.t}</button>) : <span className="muted">Touchez les mots dans l’ordre</span>}</div>
      <div className="jl-pioche">{pioche.map((x) => <button key={x.k} type="button" lang="dyo" onClick={() => prendre(x)}>{x.t}</button>)}</div>
      {fini !== null && (
        <div className="jl-retour" role="status">
          <b>{fini ? 'Parfait !' : 'Presque ! La bonne phrase :'}</b>
          <span lang="dyo">{m.mot}</span>
          {m.usage && <span className="muted">{m.usage}</span>}
          <div className="fa-boutons">
            {!fini && <button className="btn o" onClick={() => { setPioche(melanger(morceaux.map((t, k) => ({ k, t })))); setPris([]); setFini(null); }}>Réessayer</button>}
            <button className="btn" onClick={() => setI(i + 1)}>Suivante</button>
          </div>
        </div>)}
    </div>
  );
}
