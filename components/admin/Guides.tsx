'use client';
// Guides d'accompagnement : pour chaque service et motif, les questions posées à la famille au moment de sa demande
// et la fiche d'aide de l'équipe. Écriture : bureau, responsable et adjoint du pôle du service (RLS) ; lecture : membres des pôles.
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur } from '@/lib/telephone';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES, SERVICES } from '@/lib/donnees';
import QuestionsGuide from '@/components/guides/QuestionsGuide';
import {
  COLONNES_GUIDE, SOURCES_QUESTION, TYPES_QUESTION, dateLongue, ficheVide, lireFiche, lireGuide, memeMotif, pairesReponses, reponsesLisibles, slug,
  type FicheEquipe, type Guide, type Question, type TypeQuestion, type Valeurs,
} from '@/components/guides/guides';
import FicheAide from './FicheAide';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, messageErreur, useAdmin, type R } from './outils';
import '@/components/guides/guides.css';

type Service = { id: string; nom: string; pole_id: string | null; ordre: number };
const nomPole = (id?: string | null) => POLES.find((p) => p.id === id)?.nom ?? '';

function useDroits() {
  const { gouv, poles } = useAdmin();
  return useCallback((poleId?: string | null) => gouv || (!!poleId && poles.some((p) => p.id === poleId && (p.dirige || p.fonction === 'responsable' || p.fonction === 'adjoint'))), [gouv, poles]);
}

export default function Guides({ param }: { param?: string }) {
  const sb = createClient();
  const { aller, gouv, poles } = useAdmin();
  const peutModifier = useDroits();
  const [services, setServices] = useState<Service[]>(SERVICES.map((s) => ({ id: s.id, nom: s.nom, pole_id: s.pole_id ?? null, ordre: s.ordre ?? 0 })));
  const [guides, setGuides] = useState<Guide[] | null>(null);
  const [fiches, setFiches] = useState<Map<string, R>>(new Map());
  const [err, setErr] = useState('');
  const [filtre, setFiltre] = useState<'mes' | 'tous'>(gouv ? 'tous' : 'mes');

  const charger = useCallback(async () => {
    const [sv, g, fe] = await Promise.all([
      sb.from('services').select('id,nom,pole_id,ordre').order('ordre'),
      sb.from('guides').select(COLONNES_GUIDE).order('ordre'),
      sb.from('guides_equipe').select('cle,mis_a_jour_le,verifie_par'),
    ]);
    const lus = ((sv.data as R[] | null) ?? []).filter((x) => x.id && x.nom);
    if (lus.length) setServices(lus.map((x) => ({ id: x.id, nom: x.nom, pole_id: x.pole_id ?? null, ordre: Number(x.ordre ?? 0) })));
    if (g.error) setErr(messageErreur(g.error)); else setErr('');
    setGuides(((g.data as R[] | null) ?? []).map(lireGuide));
    setFiches(new Map(((fe.data as R[] | null) ?? []).map((x) => [x.cle, x])));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  if (param && guides) {
    const [a, b] = param.split('/');
    if (a === 'nouveau') return <EditeurGuide key={param} services={services} serviceDepart={b} guides={guides} retour={(cle) => { charger(); aller('guides', cle); }} />;
    const g = guides.find((x) => x.cle === param);
    if (g) return <EditeurGuide key={param} services={services} guide={g} guides={guides} retour={(cle) => { charger(); aller('guides', cle); }} />;
  }
  if (!guides) return <div className="ad-page"><Chargement /></div>;

  const mesPoles = new Set(poles.map((p) => p.id));
  const visibles = services.filter((s) => filtre === 'tous' || mesPoles.has(s.pole_id ?? ''));
  const editable = services.some((s) => peutModifier(s.pole_id));

  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Accompagnement</p><h1>Guides d’accompagnement</h1></div></header>
      <p className="muted gd-chapeau">Pour chaque motif de demande : les questions posées tout de suite à la famille, et la fiche d’aide de l’équipe (ce qu’on demande en général, où orienter, réponses prêtes).{editable ? '' : ' Vous pouvez les consulter ; le responsable et l’adjoint du pôle les modifient.'}</p>
      <p className="erreur" role="alert">{err}</p>
      {!gouv && <Puces label="Services" valeur={filtre} changer={setFiltre} options={[['mes', poles.length > 1 ? 'Mes pôles' : 'Mon pôle'], ['tous', 'Tous les services']]} />}
      {!visibles.length ? <Vide titre="Aucun service pour vos pôles." texte="Touchez « Tous les services » pour lire les guides des autres pôles." /> : (
        <div className="gd-services">
          {visibles.map((s) => {
            const l = guides.filter((g) => g.service_id === s.id).sort((a, b) => a.ordre - b.ordre || a.motif.localeCompare(b.motif));
            const modif = peutModifier(s.pole_id);
            return (
              <section key={s.id} className="panneau gd-service" aria-label={s.nom}>
                <div className="gd-service-tete">
                  <div><h2 className="ad-h2">{s.nom} <span className="ad-compte">{l.length}</span></h2>{nomPole(s.pole_id) && <p className="small">Pôle {nomPole(s.pole_id)}</p>}</div>
                  {modif && <button className="btn o sm" onClick={() => aller('guides', `nouveau/${s.id}`)}><Ico n="ajout" taille={22} /> Nouveau guide</button>}
                </div>
                {!l.length ? <p className="muted">Pas encore de guide : les demandes de ce service fonctionnent comme d’habitude.</p> : (
                  <ul className="gd-liste">
                    {l.map((g) => {
                      const f = fiches.get(g.cle);
                      return (
                        <li key={g.cle}>
                          <button className="gd-ligne" onClick={() => aller('guides', g.cle)}>
                            <span className="gd-ligne-txt">
                              <b>{g.motif}</b>
                              <span>{g.questions.length} question{g.questions.length > 1 ? 's' : ''} pour la famille · {f ? 'fiche équipe prête' : 'pas de fiche équipe'}</span>
                              {f && (f.verifie_par || f.mis_a_jour_le) && <span>{f.verifie_par ? `Vérifié par ${f.verifie_par}` : 'Pas encore vérifié'}{f.mis_a_jour_le ? ` · ${dateLongue(f.mis_a_jour_le)}` : ''}</span>}
                            </span>
                            {!g.actif && <span className="pastille att">Masqué</span>}
                            <Ico n={modif ? 'crayon' : 'suite'} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Éditeur d'un guide
type QEdit = Question & { k: string };
let compteur = 0;
const nouvelleCle = () => `q${Date.now().toString(36)}${(compteur++).toString(36)}`;

function EditeurGuide({ services, guide, serviceDepart, guides, retour }: {
  services: Service[]; guide?: Guide; serviceDepart?: string; guides: Guide[]; retour: (cle?: string) => void;
}) {
  const sb = createClient();
  const { moi, aller } = useAdmin();
  const peutModifier = useDroits();
  const nouveau = !guide;
  const [g, setG] = useState<Guide>(() => guide ?? { cle: '', service_id: serviceDepart ?? '', motif: '', intro: '', questions: [], ordre: guides.filter((x) => x.service_id === serviceDepart).length + 1, actif: true });
  const [qs, setQs] = useState<QEdit[]>(() => (guide?.questions ?? []).map((q) => ({ ...q, k: nouvelleCle() })));
  const [fe, setFe] = useState<FicheEquipe>(() => ficheVide(guide?.cle ?? ''));
  const [feChargee, setFeChargee] = useState(nouveau);
  const [base, setBase] = useState('');
  const service = services.find((s) => s.id === g.service_id);
  const modif = peutModifier(service?.pole_id);
  const [onglet, setOnglet] = useState<'famille' | 'equipe' | 'apercu_f' | 'apercu_e'>(modif ? 'famille' : 'apercu_f');
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [enreg, setEnreg] = useState(false);
  const [quitter, setQuitter] = useState(false);
  const [supprimer, setSupprimer] = useState(false);
  const [apercu, setApercu] = useState<Valeurs>({});

  useEffect(() => {
    if (nouveau) return;
    let fini = false;
    sb.from('guides_equipe').select('*').eq('cle', guide!.cle).maybeSingle().then(({ data }) => {
      if (fini) return;
      setFe(lireFiche(data ?? {}, guide!.cle)); setFeChargee(true);
    });
    return () => { fini = true; };
  }, [sb, nouveau, guide]);

  const etat = JSON.stringify([g, qs.map(({ k: _k, ...q }) => q), fe]);
  useEffect(() => { if (feChargee && !base) setBase(etat); }, [feChargee, base, etat]);
  const modifie = !!base && base !== etat;
  useEffect(() => {
    if (!modifie) return;
    const avant = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', avant); return () => window.removeEventListener('beforeunload', avant);
  }, [modifie]);

  // Questions prêtes à enregistrer : identifiants stables (ceux déjà en base restent, les nouveaux viennent du libellé)
  const questionsFinales = (): Question[] => {
    const pris = new Set(qs.map((q) => q.id).filter(Boolean));
    return qs.filter((q) => q.label.trim()).map(({ k: _k, ...q }) => {
      let id = q.id;
      if (!id) { const b = slug(q.label); id = b; let n = 2; while (pris.has(id)) id = `${b}_${n++}`; pris.add(id); }
      const options = q.type === 'choix' || q.type === 'multi' ? q.options.map((o) => o.trim()).filter(Boolean) : [];
      const out: Question = { id, label: q.label.trim(), type: (q.type === 'choix' || q.type === 'multi') && !options.length ? 'texte' : q.type, options };
      if (q.aide?.trim()) out.aide = q.aide.trim();
      // Attributs posés par la base (backoffice_fiches.sql) : gardés tels quels, l'éditeur ne les montre pas
      if (q.prerempli) out.prerempli = q.prerempli;
      if (q.si) out.si = q.si;
      if (q.source && out.type === 'texte') out.source = q.source;
      return out;
    });
  };
  const apercuGuide: Guide = { ...g, questions: questionsFinales().map((q) => q) };

  const enregistrer = async () => {
    setErr(''); setOk('');
    if (!g.service_id) return setErr('Choisissez le service.');
    const motif = g.motif.trim();
    if (!motif) return setErr('Donnez un nom au motif (exemple : CAF, Logement, Banque).');
    if (guides.some((x) => x.service_id === g.service_id && x.cle !== g.cle && memeMotif(x.motif, motif))) return setErr('Ce service a déjà un guide pour ce motif.');
    const sansOptions = qs.find((q) => q.label.trim() && (q.type === 'choix' || q.type === 'multi') && !q.options.some((o) => o.trim()));
    if (sansOptions) return setErr(`Ajoutez au moins une réponse possible à « ${sansOptions.label.trim()} », ou choisissez « Texte court ».`);
    { const mauvais = fe.orientations.find((o) => o.tel.trim() && telErreur(o.tel, { court: true }));
      if (mauvais) return setErr(`Téléphone de « ${mauvais.nom.trim() || 'l’orientation'} » : ${telErreur(mauvais.tel, { court: true })}`); }
    const questions = questionsFinales();
    setEnreg(true);
    let cle = g.cle;
    const ligne = { motif, intro: g.intro.trim() || null, questions, ordre: Number(g.ordre) || 0, actif: g.actif };
    if (nouveau) {
      let c = `${g.service_id}:${slug(motif, '-')}`; let n = 2;
      while (guides.some((x) => x.cle === c)) c = `${g.service_id}:${slug(motif, '-')}-${n++}`;
      cle = c;
      const { error } = await sb.from('guides').insert({ cle, service_id: g.service_id, ...ligne });
      if (error) { setEnreg(false); return setErr(error.code === '23505' ? 'Ce service a déjà un guide pour ce motif.' : messageErreur(error)); }
    } else {
      const { data, error } = await sb.from('guides').update(ligne).eq('cle', cle).select('cle');
      if (error || !data?.length) { setEnreg(false); return setErr(error ? messageErreur(error) : 'Enregistrement refusé : seuls le bureau, le responsable et l’adjoint du pôle modifient ce guide.'); }
    }
    const fiche = {
      cle, a_savoir: fe.a_savoir.trim() || null,
      questions_a_poser: fe.questions_a_poser.map((x) => x.trim()).filter(Boolean),
      documents: fe.documents.map((x) => x.trim()).filter(Boolean),
      orientations: fe.orientations.map((o) => ({ nom: o.nom.trim(), quand: o.quand.trim(), url: o.url.trim(), tel: o.tel.trim() })).filter((o) => o.nom || o.url || o.tel),
      reponses_types: fe.reponses_types.map((o) => ({ titre: o.titre.trim(), texte: o.texte.trim() })).filter((o) => o.texte),
      vigilance: fe.vigilance.trim() || null,
      sources: fe.sources.map((o) => ({ titre: o.titre.trim(), url: o.url.trim(), consulte_le: o.consulte_le })).filter((o) => o.titre || o.url),
      verifie_par: fe.verifie_par.trim() || null,
      mis_a_jour_le: aujourdhui(), mis_a_jour_par: moi.id,
    };
    const { error: e2 } = await sb.from('guides_equipe').upsert(fiche, { onConflict: 'cle' });
    setEnreg(false);
    if (e2) return setErr(`Le guide est enregistré, mais pas la fiche équipe : ${messageErreur(e2)}`);
    const g2: Guide = { ...g, cle, motif, questions };
    const fe2 = lireFiche(fiche, cle);
    const qs2 = questions.map((q) => ({ ...q, k: nouvelleCle() }));
    setG(g2); setFe(fe2); setQs(qs2);
    setBase(JSON.stringify([g2, qs2.map(({ k: _k, ...q }) => q), fe2]));
    setOk('Guide enregistré. Les prochaines demandes en profitent tout de suite.');
    if (nouveau) retour(cle);
  };

  const effacer = async () => {
    setSupprimer(false); setErr('');
    const { error } = await sb.from('guides').delete().eq('cle', g.cle);
    if (error) return setErr(messageErreur(error));
    setBase(etat); retour();
  };
  const revenir = () => (modifie ? setQuitter(true) : aller('guides'));
  const majQ = (k: string, champs: Partial<Question>) => setQs((l) => l.map((q) => (q.k === k ? { ...q, ...champs } : q)));
  const bouger = (i: number, d: number) => setQs((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const servicesModifiables = services.filter((s) => peutModifier(s.pole_id));
  const reponsesApercu = pairesReponses(reponsesLisibles(apercuGuide, apercu), apercuGuide);

  return (
    <div className="ad-page gd-editeur">
      <button className="lien ad-retour" onClick={revenir}><Ico n="retour" /> Tous les guides</button>
      <header className="ad-titre">
        <div>
          <p className="lab">{service?.nom ?? 'Nouveau guide'}{service?.pole_id ? ` · Pôle ${nomPole(service.pole_id)}` : ''}</p>
          <h1>{g.motif.trim() || (nouveau ? 'Nouveau guide' : 'Guide')}</h1>
          <div className="ad-fiche-pastilles">
            {!g.actif && <span className="pastille att grande">Masqué aux familles</span>}
            {fe.verifie_par ? <span className="pastille ok grande">Vérifié par {fe.verifie_par}</span> : !nouveau && <span className="pastille grande">Pas encore vérifié</span>}
            {fe.mis_a_jour_le && <span className="small">Mis à jour le {dateLongue(fe.mis_a_jour_le)}</span>}
          </div>
        </div>
      </header>
      {!modif && <p className="muted">Lecture seule : le bureau, le responsable et l’adjoint du pôle {nomPole(service?.pole_id)} modifient ce guide.</p>}

      <Puces label="Partie du guide" valeur={onglet} changer={setOnglet} options={modif
        ? [['famille', 'Questions à la famille'], ['equipe', 'Fiche équipe'], ['apercu_f', 'Aperçu famille'], ['apercu_e', 'Aperçu équipe']]
        : [['apercu_f', 'Comme la famille le voit'], ['apercu_e', 'Fiche d’aide de l’équipe']]} />

      {onglet === 'famille' && modif && (
        <div className="gd-form">
          <section className="panneau ad-pile">
            <h2 className="ad-h2">Le motif</h2>
            {nouveau ? (
              <label className="champ"><span>Service</span>
                <select className="input" value={g.service_id} onChange={(e) => setG({ ...g, service_id: e.target.value })}>
                  <option value="">Choisir…</option>
                  {servicesModifiables.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
                </select></label>
            ) : null}
            <label className="champ"><span>Motif (tel que la famille le touche)</span>
              <input className="input" value={g.motif} maxLength={80} onChange={(e) => setG({ ...g, motif: e.target.value })} placeholder="Exemple : Logement" />
              {!nouveau && <small>Renommer le motif ne change pas les demandes déjà reçues.</small>}</label>
            <label className="champ"><span>Phrase d’accueil pour la famille (facultatif)</span>
              <textarea className="input" value={g.intro} maxLength={600} onChange={(e) => setG({ ...g, intro: e.target.value })} placeholder="Exemple : quelques questions pour savoir tout de suite vers qui vous orienter." />
              <small>{g.intro.length}/600</small></label>
            <div className="gd-deux">
              <label className="champ"><span>Position dans la liste</span>
                <input className="input" type="number" inputMode="numeric" min={0} max={99} value={g.ordre} onChange={(e) => setG({ ...g, ordre: Number(e.target.value) || 0 })} /></label>
              <div className="champ"><span>Visible pour les familles</span>
                <div className="puces">
                  <button type="button" className="puce-choix" aria-pressed={g.actif} onClick={() => setG({ ...g, actif: true })}>Oui</button>
                  <button type="button" className="puce-choix" aria-pressed={!g.actif} onClick={() => setG({ ...g, actif: false })}>Non, masqué</button>
                </div></div>
            </div>
          </section>

          <section className="panneau ad-pile">
            <h2 className="ad-h2">Questions à la famille <span className="ad-compte">{qs.length}</span></h2>
            <p className="small">Courtes et simples. Toutes sont facultatives pour la famille, qui peut répondre « Je ne sais pas ». Trois à six questions suffisent.</p>
            {!qs.length && <p className="muted">Aucune question : la famille verra seulement la phrase d’accueil.</p>}
            <ol className="gd-qe-liste">
              {qs.map((q, i) => (
                <li key={q.k} className="gd-qe">
                  <div className="gd-qe-tete">
                    <b>Question {i + 1}</b>
                    <div className="gd-qe-outils">
                      <button type="button" className="gd-icone" aria-label={`Monter la question ${i + 1}`} disabled={i === 0} onClick={() => bouger(i, -1)}><Ico n="haut" /></button>
                      <button type="button" className="gd-icone" aria-label={`Descendre la question ${i + 1}`} disabled={i === qs.length - 1} onClick={() => bouger(i, 1)}><Ico n="bas" /></button>
                      <button type="button" className="gd-icone danger" aria-label={`Supprimer la question ${i + 1}`} onClick={() => setQs((l) => l.filter((x) => x.k !== q.k))}><Ico n="corbeille" /></button>
                    </div>
                  </div>
                  <label className="champ"><span>La question</span>
                    <input className="input" value={q.label} maxLength={200} onChange={(e) => majQ(q.k, { label: e.target.value })} placeholder="Exemple : Votre logement est-il un HLM ?" /></label>
                  <div className="champ"><span>Type de réponse</span>
                    <div className="puces">{TYPES_QUESTION.map(([t, l]) => (
                      <button key={t} type="button" className="puce-choix" aria-pressed={q.type === t} onClick={() => majQ(q.k, { type: t as TypeQuestion })}>{l}</button>))}</div></div>
                  {(q.type === 'choix' || q.type === 'multi') && (
                    <div className="champ"><span>Réponses possibles</span>
                      <ListeLignes valeurs={q.options} changer={(o) => majQ(q.k, { options: o })} ajouter="Ajouter une réponse" placeholder="Exemple : Paris Habitat" max={120} />
                      <small>« Je ne sais pas » est ajouté tout seul.</small></div>
                  )}
                  <label className="champ"><span>Aide sous la question (facultatif)</span>
                    <input className="input" value={q.aide ?? ''} maxLength={200} onChange={(e) => majQ(q.k, { aide: e.target.value })} placeholder="Exemple : le nom figure sur votre quittance de loyer" /></label>
                  {q.type === 'texte' && (
                    <label className="champ"><span>Suggestions pendant la saisie (facultatif)</span>
                      <select className="input" value={q.source ?? ''} onChange={(e) => majQ(q.k, { source: e.target.value || undefined })}>
                        {SOURCES_QUESTION.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                      <small>La famille voit une liste pendant qu’elle écrit ; elle peut toujours garder ses mots.</small></label>)}
                  {q.id && <p className="small gd-id">Repère : {q.id}</p>}
                </li>
              ))}
            </ol>
            <button type="button" className="btn o" onClick={() => setQs((l) => [...l, { id: '', label: '', type: 'choix', options: [], k: nouvelleCle() }])}><Ico n="ajout" taille={22} /> Ajouter une question</button>
          </section>
        </div>
      )}

      {onglet === 'equipe' && modif && (
        <div className="gd-form">
          {!feChargee ? <Chargement /> : <>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">À savoir</h2>
              <label className="champ"><span>L’essentiel à comprendre</span>
                <textarea className="input gd-grand" value={fe.a_savoir} maxLength={6000} onChange={(e) => setFe({ ...fe, a_savoir: e.target.value })} placeholder={'Phrases courtes. Une ligne qui commence par « - » devient une puce, **ainsi** en gras.'} />
                <small>{fe.a_savoir.length}/6000</small></label>
            </section>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Questions à poser à l’appel</h2>
              <ListeLignes valeurs={fe.questions_a_poser} changer={(v) => setFe({ ...fe, questions_a_poser: v })} ajouter="Ajouter une question" placeholder="Exemple : Avez-vous reçu un courrier ? De quand date-t-il ?" max={300} />
            </section>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Documents à réunir</h2>
              <ListeLignes valeurs={fe.documents} changer={(v) => setFe({ ...fe, documents: v })} ajouter="Ajouter un document" placeholder="Exemple : dernier avis d’imposition" max={200} />
            </section>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Où orienter</h2>
              <ListeObjets valeurs={fe.orientations} changer={(v) => setFe({ ...fe, orientations: v })} ajouter="Ajouter un lieu ou un contact" vide={{ nom: '', quand: '', url: '', tel: '' }}
                champs={[['nom', 'Nom', 'text', 'Exemple : ADIL 93'], ['quand', 'Quand y orienter', 'text', 'Exemple : litige avec le propriétaire'], ['url', 'Site internet', 'url', 'https://…'], ['tel', 'Téléphone', 'tel', '01 …']]} />
            </section>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Réponses types</h2>
              <p className="small">Messages prêts à envoyer à la famille. Écrivez {'{prénom}'} : il sera remplacé par le prénom de la personne.</p>
              <ListeObjets valeurs={fe.reponses_types} changer={(v) => setFe({ ...fe, reponses_types: v })} ajouter="Ajouter une réponse type" vide={{ titre: '', texte: '' }}
                champs={[['titre', 'Titre', 'text', 'Exemple : Premier retour'], ['texte', 'Texte du message', 'textarea', 'Bonjour {prénom}, …']]} />
            </section>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Points de vigilance</h2>
              <label className="champ"><span>Limites, quand passer la main</span>
                <textarea className="input" value={fe.vigilance} maxLength={2000} onChange={(e) => setFe({ ...fe, vigilance: e.target.value })} placeholder="Exemple : en cas d’expulsion annoncée, orienter tout de suite vers l’avocate ou l’assistante sociale." />
                <small>{fe.vigilance.length}/2000</small></label>
            </section>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Sources</h2>
              <ListeObjets valeurs={fe.sources} changer={(v) => setFe({ ...fe, sources: v })} ajouter="Ajouter une source" vide={{ titre: '', url: '', consulte_le: aujourdhui() }}
                champs={[['titre', 'Titre', 'text', 'Exemple : service-public.fr — Aide au logement'], ['url', 'Adresse', 'url', 'https://…'], ['consulte_le', 'Consultée le', 'date', '']]} />
            </section>
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Vérification</h2>
              <label className="champ"><span>Vérifié par</span>
                <input className="input" value={fe.verifie_par} maxLength={120} onChange={(e) => setFe({ ...fe, verifie_par: e.target.value })} placeholder="Nom et qualité (exemple : responsable du pôle Juridique)" /></label>
              <p className="small">La date de mise à jour se met toute seule à l’enregistrement.</p>
            </section>
          </>}
        </div>
      )}

      {onglet === 'apercu_f' && (
        <div className="gd-apercu">
          <p className="small">Ce que voit la famille à l’étape « Expliquez-nous » quand elle touche ce motif.{modif ? ' Vous pouvez répondre pour essayer : rien n’est enregistré.' : ''}</p>
          <div className="gd-telephone">
            <span className="lab">{service?.nom}</span>
            <h2 className="gd-apercu-titre">Expliquez-nous</h2>
            <div className="puces"><span className="puce-choix" aria-hidden="true" data-actif="true">{g.motif.trim() || 'Motif'}</span></div>
            {apercuGuide.questions.length || g.intro.trim() ? <QuestionsGuide guide={{ ...apercuGuide, cle: `apercu-${g.cle || 'nouveau'}` }} valeurs={apercu} changer={setApercu} />
              : <p className="muted">Ce guide n’a encore ni phrase d’accueil ni question.</p>}
            {!g.actif && <p className="pastille att">Masqué : les familles ne le voient pas pour l’instant.</p>}
          </div>
          {reponsesApercu.length > 0 && (
            <section className="panneau ad-pile">
              <h2 className="ad-h2">Ce que l’équipe recevra</h2>
              <dl className="ad-rep-liste">{reponsesApercu.map(([q, r]) => <div key={q}><dt>{q}</dt><dd>{r}</dd></div>)}</dl>
            </section>
          )}
        </div>
      )}

      {onglet === 'apercu_e' && (
        <div className="panneau gd-apercu-equipe">
          {!feChargee ? <Chargement /> : <FicheAide fiche={fe} motif={g.motif} />}
        </div>
      )}

      {modif && (
        <div className="gd-barre-enreg">
          <p className="erreur" role="alert">{err}</p>
          {ok && !modifie && <p className="succes" role="status">{ok}</p>}
          <div className="gd-barre-actions">
            {modifie && <span className="pastille att">Modifications non enregistrées</span>}
            <button className="btn" disabled={enreg || (!modifie && !nouveau)} onClick={enregistrer}>{enreg ? 'Enregistrement…' : 'Enregistrer le guide'}</button>
            {!nouveau && <button className="btn o" onClick={() => setSupprimer(true)}>Supprimer</button>}
          </div>
        </div>
      )}

      <Feuille titre="Quitter sans enregistrer ?" ouverte={quitter} fermer={() => setQuitter(false)}
        pied={<><button className="btn o" onClick={() => setQuitter(false)}>Rester</button><button className="btn danger" onClick={() => { setQuitter(false); setBase(etat); aller('guides'); }}>Quitter</button></>}>
        <p>Vos modifications de ce guide seront perdues.</p>
      </Feuille>
      <Feuille titre="Supprimer ce guide ?" ouverte={supprimer} fermer={() => setSupprimer(false)}
        pied={<><button className="btn o" onClick={() => setSupprimer(false)}>Annuler</button><button className="btn danger" onClick={effacer}>Supprimer</button></>}>
        <p>Le guide « {g.motif} » et sa fiche équipe seront supprimés. Les demandes déjà reçues gardent les réponses des familles.</p>
        <p className="small">Pour le retirer un temps, choisissez plutôt « Visible pour les familles : Non, masqué ».</p>
      </Feuille>
    </div>
  );
}

// ---------------------------------------------------------------- Listes éditables ligne par ligne
function ListeLignes({ valeurs, changer, ajouter, placeholder, max }: { valeurs: string[]; changer: (v: string[]) => void; ajouter: string; placeholder?: string; max?: number }) {
  return (
    <div className="gd-lignes">
      {valeurs.map((v, i) => (
        <div key={i} className="gd-lignes-l">
          <input className="input" value={v} maxLength={max} aria-label={`Ligne ${i + 1}`} placeholder={placeholder}
            onChange={(e) => changer(valeurs.map((x, j) => (j === i ? e.target.value : x)))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const ligne = e.currentTarget.parentElement; changer([...valeurs.slice(0, i + 1), '', ...valeurs.slice(i + 1)]); setTimeout(() => (ligne?.nextElementSibling?.querySelector('input') as HTMLInputElement | null)?.focus(), 30); } }} />
          <button type="button" className="gd-icone danger" aria-label={`Retirer la ligne ${i + 1}`} onClick={() => changer(valeurs.filter((_, j) => j !== i))}><Ico n="fermer" /></button>
        </div>
      ))}
      <button type="button" className="btn o sm gd-ajout" onClick={() => changer([...valeurs, ''])}><Ico n="ajout" taille={22} /> {ajouter}</button>
    </div>
  );
}

type Champ<T> = [keyof T & string, string, 'text' | 'url' | 'tel' | 'date' | 'textarea', string];
function ListeObjets<T extends Record<string, string>>({ valeurs, changer, champs, ajouter, vide }: { valeurs: T[]; changer: (v: T[]) => void; champs: Champ<T>[]; ajouter: string; vide: T }) {
  const maj = (i: number, k: keyof T, v: string) => changer(valeurs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const bouger = (i: number, d: number) => { const n = [...valeurs]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; changer(n); };
  return (
    <div className="gd-lignes">
      {valeurs.map((v, i) => (
        <fieldset key={i} className="gd-objet">
          <legend className="sr">Élément {i + 1}</legend>
          <div className="gd-qe-tete">
            <b>{v[champs[0][0]]?.trim() || `Élément ${i + 1}`}</b>
            <div className="gd-qe-outils">
              <button type="button" className="gd-icone" aria-label={`Monter l’élément ${i + 1}`} disabled={i === 0} onClick={() => bouger(i, -1)}><Ico n="haut" /></button>
              <button type="button" className="gd-icone" aria-label={`Descendre l’élément ${i + 1}`} disabled={i === valeurs.length - 1} onClick={() => bouger(i, 1)}><Ico n="bas" /></button>
              <button type="button" className="gd-icone danger" aria-label={`Retirer l’élément ${i + 1}`} onClick={() => changer(valeurs.filter((_, j) => j !== i))}><Ico n="corbeille" /></button>
            </div>
          </div>
          <div className="gd-objet-champs">
            {champs.map(([k, l, t, ph]) => t === 'tel' ? (
              <ChampTelephone key={k} label={l} valeur={v[k] ?? ''} court autoComplete="off" onChange={(x) => maj(i, k, x)} />
            ) : (
              <label key={k} className={`champ${t === 'textarea' ? ' gd-large' : ''}`}><span>{l}</span>
                {t === 'textarea'
                  ? <textarea className="input" value={v[k] ?? ''} maxLength={2000} placeholder={ph} onChange={(e) => maj(i, k, e.target.value)} />
                  : <input className="input" type={t} inputMode={t === 'url' ? 'url' : undefined} value={v[k] ?? ''} maxLength={300} placeholder={ph} onChange={(e) => maj(i, k, e.target.value)} />}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <button type="button" className="btn o sm gd-ajout" onClick={() => changer([...valeurs, { ...vide }])}><Ico n="ajout" taille={22} /> {ajouter}</button>
    </div>
  );
}
