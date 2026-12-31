'use client';
// Le dépôt par pôle (§ 4, prototype validé) : numéros utiles → pôle → aide → tri → accord santé si besoin → questions une par une
// → papier avec aperçu avant l'envoi → vos mots ou un vocal → pour vous répondre → « Vérifier » → « Envoyer ma demande » → envoyée.
// Tous les textes d'aide viennent du catalogue en base (catalogue_depot, fiche_famille). La tuile du décès ouvre le formulaire du
// deuil existant. Une carte d'orientation (PA0) se lit sans rien envoyer. Rien ne part avant « Envoyer ma demande ».
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { deposerAide, deposerPieceLigne, ficheFamille, phraseErreur, type ReponseDepot } from '@/lib/moteur/api';
import { questionVisible } from '@/lib/moteur/affichage';
import type { CatalogueDepot, ChoixTri, FicheFamille, PoleDepot, QuestionDepot, ResultatDepot, Tuile } from '@/lib/moteur/types';
import { telLisible, paysProbable } from '@/lib/telephone';
import { aujourdhuiParis, dateMots } from '@/lib/moteur/composer';
import { useEnregistreur } from '@/components/espace/Vocal';
import NumerosUrgence from './NumerosUrgence';
import CarteAccordSante from './CarteAccordSante';
import CarteOrientation from './CarteOrientation';
import { ApercuFichier, ChoisirFichier } from './EnvoyerPapiers';
import TexteSur from './TexteSur';
import './moteur.css';

type R = Record<string, any>;
type Ecran = 'poles' | 'tuiles' | 'tri' | 'accord' | 'question' | 'piece' | 'mots' | 'contact' | 'verifier' | 'envoyee' | 'orientation';
type Contact = { canal: 'appel' | 'message'; creneau: string };
const CANAUX: [Contact['canal'], string][] = [['appel', 'Par téléphone'], ['message', 'Par message (SMS, WhatsApp)']];
const CRENEAUX = ['Le matin', 'L’après-midi', 'Le soir'];
const URGENT = 'urgent';

/** Les pôles du même nom (Solidarité et sa partie confidentielle) n'en font qu'un à l'écran. */
function polesAffiches(c: CatalogueDepot): PoleDepot[] {
  const out: PoleDepot[] = [];
  for (const p of c.poles) {
    const d = out.find((x) => x.affiche === p.affiche);
    if (d) d.tuiles = [...d.tuiles, ...p.tuiles]; else out.push({ ...p, tuiles: [...p.tuiles] });
  }
  return out;
}
/** La tuile « Être rappelé » d'un pôle (aides.yaml : solidarite-rappel…) ; circuit « rappel » accepté aussi. */
const estRappel = (t: Tuile) => /(^|[:-])(etre-)?rappel(e)?$/.test(t.id) || t.circuit === 'rappel';

export default function DepotParPole({ p, catalogue, mode = 'demande', ouvrirDeuil, voirDemande, annuler }: {
  p: R; catalogue: CatalogueDepot; mode?: 'demande' | 'rappel'; ouvrirDeuil: () => void; voirDemande: (id: string) => void; annuler: () => void;
}) {
  const sb = createClient();
  const poles = useMemo(() => polesAffiches(catalogue), [catalogue]);
  const [pile, setPile] = useState<Ecran[]>(['poles']);
  const ecran = pile[pile.length - 1];
  const [pole, setPole] = useState<PoleDepot | null>(null);
  const [tuile, setTuile] = useState<Tuile | null>(null);
  const [choix, setChoix] = useState<{ i: number; c: ChoixTri } | null>(null);
  const [fiche, setFiche] = useState<FicheFamille | null>(null);
  const [accord, setAccord] = useState(false);
  // reponses : ce qui part à la base (choix exact, ou {choix, date}) ; affiches : ce que la personne relit
  const [reponses, setReponses] = useState<Record<string, ReponseDepot>>({});
  const [affiches, setAffiches] = useState<Record<string, string>>({});
  const texteDe = (k: string) => { const v = reponses[k]; return typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : v ? v.choix : ''; };
  const [iq, setIq] = useState(0);
  const [fichier, setFichier] = useState<File | null>(null);
  const [mots, setMots] = useState('');
  const vocal = useEnregistreur();
  const [contact, setContact] = useState<Contact>({ canal: 'appel', creneau: '' });
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [fin, setFin] = useState<(ResultatDepot & { avert?: string }) | null>(null);
  const [charge, setCharge] = useState(false);
  // Un choix qui porte une date (« Oui, le {date} ») : on demande la date, puis la réponse se lit en toutes lettres
  const [aDater, setADater] = useState<{ q: QuestionDepot; c: string } | null>(null);
  const [date, setDate] = useState('');
  // Question à plusieurs réponses (plusieurs: true) : on coche, puis « Continuer »
  const [multi, setMulti] = useState<string[]>([]);
  useEffect(() => { setMulti([]); }, [iq, ecran]);

  useEffect(() => { document.body.classList.add('dk-formulaire'); return () => document.body.classList.remove('dk-formulaire'); }, []);
  useEffect(() => { window.scrollTo({ top: 0 }); setErr(''); requestAnimationFrame(() => document.querySelector<HTMLElement>('.mt-depot h2')?.focus()); }, [ecran, iq]);

  const aller = (e: Ecran) => setPile((x) => [...x, e]);
  const retour = () => {
    if (ecran === 'question' && iq > 0) { setIq((i) => i - 1); return; }
    if (pile.length <= 1) { annuler(); return; }
    setPile((x) => x.slice(0, -1));
  };

  const titreAide = fiche?.titre || choix?.c.titre_min || tuile?.titre_min || tuile?.titre || '';
  // « Est-ce urgent ? » : seulement si la tuile le dit (question_urgente) ; la réponse part sous la clé « urgent »
  const estUrgentDemande = !!fiche?.depot.est_ce_urgent && !!tuile?.question_urgente;
  const questions: QuestionDepot[] = useMemo(() => {
    if (!fiche) return [];
    const q = (fiche.depot.questions ?? []).filter((x) => questionVisible(x, affiches));
    return estUrgentDemande ? [...q, { id: URGENT, texte: fiche.depot.est_ce_urgent!.texte, choix: fiche.depot.est_ce_urgent!.choix ?? [] }] : q;
  }, [fiche, affiches, estUrgentDemande]);
  const pieceDemandee = !!fiche?.depot.piece && !fiche.depot.piece.aucune && !!fiche.depot.piece.texte;

  /** Après le choix de l'aide (tuile directe ou tri) : on lit sa fiche, puis l'accord santé ou la première question. */
  const ouvrirFiche = async (t: Tuile, cle: string) => {
    setCharge(true); setErr('');
    const r = await ficheFamille(sb, cle);
    setCharge(false);
    if (r.error || !r.data) { setErr(phraseErreur(r.error, 'Cette aide ne s’ouvre pas pour l’instant. Réessayez, ou appelez-nous.')); return; }
    setFiche(r.data); setReponses({}); setAffiches({}); setIq(0); setAccord(false);
    if (r.data.type === 'orientation') { aller('orientation'); return; }
    if (t.sante && r.data.depot.accord?.texte) { aller('accord'); return; }
    suiteApresAccord(r.data);
  };
  const suiteApresAccord = (f: FicheFamille) => {
    const q = (f.depot.questions ?? []).length || (f.depot.est_ce_urgent && estUrgentDemande);
    if (q) { setIq(0); aller('question'); }
    else if (f.depot.piece && !f.depot.piece.aucune && f.depot.piece.texte) aller('piece');
    else aller('mots');
  };
  const choisirTuile = (t: Tuile) => {
    if (t.ouverte === false) return;
    if (t.circuit === 'deuil') { ouvrirDeuil(); return; }
    setTuile(t); setChoix(null); setFiche(null);
    if (t.orientation_carte) { setFiche({ cle: t.orientation ?? t.id, version: 1, type: 'orientation', titre: t.titre, depot: { questions: [] }, ...t.orientation_carte } as FicheFamille); aller('orientation'); return; }
    if (t.orientation) { ouvrirFiche(t, t.orientation); return; }
    if (t.tri?.choix?.length) { aller('tri'); return; }
    if (t.fiche) ouvrirFiche(t, t.fiche);
  };
  const choisirPole = (x: PoleDepot) => {
    setPole(x);
    if (mode === 'rappel') { const t = x.tuiles.find(estRappel); if (t) { choisirTuile(t); return; } }
    aller('tuiles');
  };
  const repondre = (q: QuestionDepot, v: ReponseDepot, lu?: string) => {
    const lisible = lu ?? (typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : v.choix);
    const r = { ...affiches, [q.id]: lisible };
    setReponses((x) => ({ ...x, [q.id]: v })); setAffiches(r);
    const suivantes = (fiche?.depot.questions ?? []).filter((x) => questionVisible(x, r));
    const total = suivantes.length + (estUrgentDemande ? 1 : 0);
    if (iq + 1 < total) setIq(iq + 1);
    else aller(pieceDemandee ? 'piece' : 'mots');
  };
  const tel = String(p.telephone ?? '').trim();

  const envoyer = async () => {
    if (!tuile || !fiche) return;
    setEnvoi(true); setErr('');
    // seulement les questions encore visibles (une condition non remplie serait refusée par la base)
    const reps = Object.fromEntries(Object.entries(reponses).filter(([k]) => questions.some((q) => q.id === k)));
    const r = await deposerAide(sb, {
      tuile: tuile.id, choixTri: choix ? (choix.c.index ?? choix.i) : null, reponses: reps, mots, accordSante: tuile.sante ? accord : false,
      contact: { canal: contact.canal, creneau: contact.creneau || null },
    });
    if (r.error || !r.data) { setEnvoi(false); setErr(phraseErreur(r.error, 'La demande n’est pas partie. Vérifiez la connexion et réessayez. Si cela continue, appelez-nous.')); return; }
    const res = r.data;
    const ennuis: string[] = [];
    if (fichier) { const e = await deposerPieceLigne(sb, res.demande_id, res.aide_id, res.ligne_piece ?? fiche.depot.piece?.ligne ?? null, fichier, { nomFichier: fichier.name, libelle: titreAide }); if (e) ennuis.push(e); }
    if (vocal.resultat) {
      try { const v = await vocal.resultat.final; const e = await deposerPieceLigne(sb, res.demande_id, res.aide_id, null, v.blob, { nomFichier: `vocal.${v.ext}`, libelle: 'Message vocal' }); if (e) ennuis.push(e); }
      catch { ennuis.push('Le message vocal n’est pas parti.'); }
    }
    setEnvoi(false);
    setFin({ ...res, avert: ennuis.length ? `${ennuis.join(' ')} Vous pourrez l’ajouter depuis le suivi de la demande.` : undefined });
    setPile(['envoyee']);
  };

  const Retour = () => <button type="button" className="mt-retour" onClick={retour}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Retour</button>;
  const Erreur = () => (err ? <p className="mt-erreur" role="alert">{err}</p> : null);

  if (ecran === 'orientation' && fiche) return <div className="mt mt-depot"><CarteOrientation fiche={fiche} retour={retour} /></div>;

  if (ecran === 'poles') return (
    <div className="mt mt-depot" data-ecran="poles">
      <Retour />
      <h2 className="mt-titre" tabIndex={-1}>{mode === 'rappel' ? 'Être rappelé' : 'Faire une demande'}</h2>
      <NumerosUrgence numeros={catalogue.numeros} />
      <p className="mt-sous">{mode === 'rappel' ? 'Choisissez le pôle qui vous rappelle.' : 'Choisissez le pôle.'}</p>
      <div className="mt-tuiles">
        {poles.map((x) => {
          const ouvertes = x.tuiles.filter((t) => t.ouverte !== false).length;
          return (
            <button key={x.id} type="button" className="mt-tuile" data-pole={x.id} onClick={() => choisirPole(x)}>
              <span className="t"><b>{x.affiche}</b><span>{x.sous_titre || x.tuiles.slice(0, 3).map((t) => t.titre).join(', ')}</span></span>
              {!catalogue.carte_valable && ouvertes === 0 ? <span className="verrou">Avec la carte</span> : <span className="chev" aria-hidden="true">›</span>}
            </button>);
        })}
      </div>
      {!catalogue.carte_valable && <p className="mt-note">Sans carte, vous pouvez déjà nous dire une urgence : les aides marquées « Ouvert à tous ». Les autres s’ouvrent avec la carte.</p>}
      <Erreur />
    </div>
  );

  if (ecran === 'tuiles' && pole) return (
    <div className="mt mt-depot" data-ecran="tuiles">
      <Retour />
      <p className="mt-pas">{pole.affiche}</p>
      <h2 className="mt-titre" tabIndex={-1}>De quoi avez-vous besoin ?</h2>
      <div className="mt-tuiles">
        {pole.tuiles.map((t) => (
          <button key={t.id} type="button" className={`mt-tuile${t.sans_carte ? ' urgent' : ''}`} data-tuile={t.id} aria-disabled={t.ouverte === false || undefined} disabled={charge} onClick={() => choisirTuile(t)}>
            <span className="t"><b>{t.titre}</b>{t.sous_titre && <span>{t.sous_titre}</span>}</span>
            {t.ouverte === false ? <span className="verrou">Avec la carte</span> : !catalogue.carte_valable && t.sans_carte ? <span className="verrou" style={{ color: 'var(--riziere)', background: 'var(--riziere-fond)' }}>Ouvert à tous</span> : <span className="chev" aria-hidden="true">›</span>}
          </button>))}
      </div>
      <Erreur />
    </div>
  );

  if (ecran === 'tri' && tuile?.tri) return (
    <div className="mt mt-depot" data-ecran="tri">
      <Retour />
      <p className="mt-pas">{tuile.titre}</p>
      <h2 className="mt-titre" tabIndex={-1}>{tuile.tri.question}</h2>
      <div className="mt-choix">
        {tuile.tri.choix.map((c, i) => (
          <button key={i} type="button" aria-pressed={choix?.i === i} disabled={c.ouverte === false || charge} data-choix={i}
            onClick={() => { setChoix({ i, c }); ouvrirFiche(tuile, c.fiche); }}>
            <span className="rd" aria-hidden="true" /><span style={{ flex: 1 }}>{c.texte}</span>{c.ouverte === false && <span className="verrou">Avec la carte</span>}
          </button>))}
      </div>
      <Erreur />
    </div>
  );

  if (ecran === 'accord' && fiche?.depot.accord) return (
    <div className="mt mt-depot" data-ecran="accord">
      <Retour />
      <p className="mt-pas">{titreAide}</p>
      <h2 className="mt-titre" tabIndex={-1}>Avant les questions</h2>
      <CarteAccordSante texte={fiche.depot.accord.texte} bouton={fiche.depot.accord.bouton} accorde={accord} changer={setAccord} />
      <div className="mt-pied"><button type="button" className="btn" disabled={!accord} onClick={() => suiteApresAccord(fiche)}>Continuer</button></div>
    </div>
  );

  if (ecran === 'question' && fiche) {
    const q = questions[Math.min(iq, questions.length - 1)];
    if (!q) return <div className="mt mt-depot"><Retour /><div className="mt-pied"><button type="button" className="btn" onClick={() => aller(pieceDemandee ? 'piece' : 'mots')}>Continuer</button></div></div>;
    const choixQ = q.choix ?? [];
    return (
      <div className="mt mt-depot" data-ecran="question" data-question={q.id}>
        <Retour />
        <p className="mt-pas">{titreAide} · question {iq + 1} sur {questions.length}</p>
        <h2 className="mt-titre" tabIndex={-1}>{q.texte}</h2>
        {aDater?.q.id === q.id ? (
          <div className="mt-carte">
            <label className="mt-lab" htmlFor="mt-date">La date</label>
            <input id="mt-date" className="mt-champ" type="date" value={date} max={aujourdhuiParis(new Date(Date.now() + 3 * 365 * 86400e3))} onChange={(e) => setDate(e.target.value)} />
            <div className="mt-rangee">
              <button type="button" className="btn" disabled={!date} onClick={() => { const c = aDater.c; setADater(null); repondre(q, { choix: c, date }, c.replace('{date}', dateMots(date))); setDate(''); }}>Continuer</button>
              <button type="button" className="btn o" onClick={() => setADater(null)}>Retour aux choix</button>
            </div>
          </div>
        ) : choixQ.length > 0 && q.plusieurs ? (
          <>
            <p className="mt-sous">Vous pouvez en choisir plusieurs.</p>
            <div className="mt-choix">{choixQ.map((c) => {
              const seul = /^je ne sais (pas|plus)/i.test(c);
              return <button key={c} type="button" aria-pressed={multi.includes(c)} onClick={() => setMulti((x) => (x.includes(c) ? x.filter((y) => y !== c) : seul ? [c] : [...x.filter((y) => !/^je ne sais (pas|plus)/i.test(y)), c]))}><span className="rd" aria-hidden="true" />{c}</button>;
            })}</div>
            <div className="mt-pied"><button type="button" className="btn" disabled={!multi.length} onClick={() => repondre(q, multi)}>Continuer</button></div>
          </>
        ) : choixQ.length > 0 ? (
          <div className="mt-choix">{choixQ.map((c) => <button key={c} type="button" aria-pressed={texteDe(q.id) === c} onClick={() => (c.includes('{date}') ? setADater({ q, c }) : repondre(q, c))}><span className="rd" aria-hidden="true" />{c.replace('{date}', '…')}</button>)}</div>
        ) : (
          <>
            <textarea className="mt-champ" rows={3} maxLength={300} value={texteDe(q.id)} aria-label={q.texte} onChange={(e) => setReponses((r) => ({ ...r, [q.id]: e.target.value }))} />
            <div className="mt-pied"><button type="button" className="btn" onClick={() => repondre(q, texteDe(q.id).trim() || 'Je ne sais pas')}>Continuer</button></div>
          </>)}
      </div>
    );
  }

  if (ecran === 'piece' && fiche?.depot.piece) return (
    <div className="mt mt-depot" data-ecran="piece">
      <Retour />
      <p className="mt-pas">{titreAide}</p>
      <h2 className="mt-titre" tabIndex={-1}>Une photo, si vous l’avez</h2>
      <TexteSur texte={fiche.depot.piece.texte} className="mt-sous" />
      <div className="mt-apercu">
        {fichier ? <ApercuFichier fichier={fichier} retirer={() => setFichier(null)} /> : <ChoisirFichier choisi={setFichier} />}
        <p className="mt-note">Ce papier va dans votre coffre, seulement pour cette demande. Il est effacé à la fin.</p>
      </div>
      <div className="mt-pied">
        <button type="button" className="btn" onClick={() => aller('mots')}>{fichier ? 'Continuer' : fiche.depot.piece.facultative === false ? 'Continuer sans papier' : 'Je n’en ai pas, continuer'}</button>
      </div>
    </div>
  );

  if (ecran === 'mots') return (
    <div className="mt mt-depot" data-ecran="mots">
      <Retour />
      <p className="mt-pas">{titreAide}</p>
      <h2 className="mt-titre" tabIndex={-1}>{fiche?.depot.saisie_libre?.texte || 'Vous voulez ajouter quelque chose ?'}</h2>
      <p className="mt-sous">Avec vos mots, ou avec un message vocal. C’est facultatif.</p>
      <textarea className="mt-champ" rows={4} maxLength={2000} value={mots} aria-label="Vos mots" placeholder="Écrivez ici" onChange={(e) => setMots(e.target.value)} />
      {vocal.possible && (
        <div className="mt-apercu" data-vocal>
          {vocal.etat === 'apercu' && vocal.resultat ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <audio controls src={vocal.resultat.url} style={{ width: '100%' }} />
              <button type="button" className="btn o sm" onClick={() => vocal.annuler()}>Effacer ce vocal</button>
            </div>
          ) : vocal.etat === 'enreg' ? (
            <button type="button" className="btn" onClick={() => vocal.arreter()}>Arrêter ({Math.floor(vocal.ms / 60000)}:{String(Math.floor(vocal.ms / 1000) % 60).padStart(2, '0')})</button>
          ) : (
            <button type="button" className="btn o" disabled={vocal.etat === 'demande'} onClick={() => vocal.demarrer()}>Enregistrer un message vocal</button>
          )}
          {vocal.erreur && <p className="mt-erreur">{vocal.erreur}</p>}
        </div>)}
      <div className="mt-pied"><button type="button" className="btn" onClick={() => aller(fiche?.depot.contact === false ? 'verifier' : 'contact')}>Continuer</button></div>
    </div>
  );

  if (ecran === 'contact') return (
    <div className="mt mt-depot" data-ecran="contact">
      <Retour />
      <h2 className="mt-titre" tabIndex={-1}>Pour vous répondre</h2>
      <div className="mt-carte">
        {tel ? <p style={{ margin: 0 }}>Votre numéro : <b>{telLisible(tel, paysProbable(p))}</b></p>
          : <p className="mt-alerte">Nous n’avons pas votre numéro. Ajoutez-le dans « Moi », ou écrivez-le dans vos mots.</p>}
        <div className="mt-choix">{CANAUX.map(([k, l]) => <button key={k} type="button" aria-pressed={contact.canal === k} onClick={() => setContact((c) => ({ ...c, canal: k }))}><span className="rd" aria-hidden="true" />{l}</button>)}</div>
        <p className="mt-lab">Le meilleur moment (facultatif)</p>
        <div className="mt-pilules">{CRENEAUX.map((c) => <button key={c} type="button" aria-pressed={contact.creneau === c.toLowerCase()} onClick={() => setContact((x) => ({ ...x, creneau: x.creneau === c.toLowerCase() ? '' : c.toLowerCase() }))}>{c}</button>)}</div>
      </div>
      <Erreur />
      <div className="mt-pied"><button type="button" className="btn" onClick={() => aller('verifier')}>Continuer</button></div>
    </div>
  );

  if (ecran === 'verifier' && tuile && fiche) return (
    <div className="mt mt-depot" data-ecran="verifier">
      <Retour />
      <h2 className="mt-titre" tabIndex={-1}>Vérifier</h2>
      <p className="mt-sous">Rien ne part avant de toucher « Envoyer ma demande ».</p>
      <dl className="mt-verif">
        <div><dt>Pôle</dt><dd>{pole?.affiche ?? fiche.pole_affiche}</dd></div>
        <div><dt>L’aide</dt><dd>{titreAide}</dd></div>
        {questions.map((q) => affiches[q.id] ? <div key={q.id}><dt>{q.texte}</dt><dd>{affiches[q.id]}</dd></div> : null)}
        {mots.trim() && <div><dt>Vos mots</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{mots.trim()}</dd></div>}
        {vocal.resultat && <div><dt>Votre message vocal</dt><dd>{Math.max(1, Math.round(vocal.resultat.ms / 1000))} secondes</dd></div>}
        {fichier && <div><dt>Votre photo</dt><dd>{fichier.type.startsWith('image/') ? 'Une photo' : 'Un document'}, pour « {titreAide} »</dd></div>}
        {fiche.depot.contact !== false && <div><dt>Pour vous répondre</dt><dd>{CANAUX.find((m) => m[0] === contact.canal)?.[1]}{tel ? ` : ${telLisible(tel, paysProbable(p))}` : ''}{contact.creneau ? `, ${contact.creneau}` : ''}</dd></div>}
      </dl>
      <Erreur />
      <div className="mt-pied"><button type="button" className="btn" disabled={envoi} onClick={envoyer} data-envoyer>{envoi ? 'Envoi…' : 'Envoyer ma demande'}</button></div>
    </div>
  );

  if (ecran === 'envoyee' && fin) return (
    <div className="mt mt-depot" data-ecran="envoyee" data-niveau={fin.niveau_urgence ?? ''}>
      <h2 className="mt-titre" tabIndex={-1}>{fin.rejoint ? 'Votre demande rejoint votre suivi' : 'Votre demande est bien partie'}</h2>
      {fin.rejoint && <p style={{ margin: 0 }} data-rejoint>Votre demande « {titreAide} » rejoint votre suivi{fin.accompagnante ? ` avec ${fin.accompagnante}` : ''}.</p>}
      {(fin.message || fin.objectif_mots) && <div data-promesse><TexteSur comme="p" className={fin.niveau_urgence === 'rouge' ? 'mt-rouge' : 'mt-conf'} texte={fin.message || fin.objectif_mots} /></div>}
      {fin.niveau_urgence === 'rouge' && <NumerosUrgence numeros={catalogue.numeros} />}
      {fin.numero && <p className="mt-sous">Votre numéro de dossier : <b>{fin.numero}</b></p>}
      {fin.avert && <p className="mt-alerte">{fin.avert}</p>}
      <p style={{ margin: 0 }}>Vous n’avez rien d’autre à faire pour l’instant. Vous verrez ici chaque étape.</p>
      <div className="mt-pied"><button type="button" className="btn" onClick={() => voirDemande(fin.demande_id)}>Voir ma demande</button></div>
    </div>
  );

  return <div className="mt mt-depot"><Retour /><p className="mt-sous" aria-live="polite">…</p><Erreur /></div>;
}
