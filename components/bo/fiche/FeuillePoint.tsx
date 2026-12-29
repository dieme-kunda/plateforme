'use client';
// « On fait le point avec Awa » (maquettes 03a et 03b) : jointe, pas jointe ou message laissé. Jointe : la durée (préremplie),
// ses démarches en pilules Fait / En cours / Bloqué (elles se cochent ici et dans son espace), l'aide à donner, ses accords,
// le prochain point (obligatoire) et une phrase. Pas jointe : l'essai, l'heure du rappel et le message écrit court, relu avant de partir.
import { useEffect, useMemo, useState } from 'react';
import type { AideDuPoint, Demarche, EtatDemarche, FaireLePoint, ResultatAppel, Uuid } from '@/lib/bo/types';
import { annulerAccompagnement, composerReponse, envoyerReponse, faireLePoint } from '@/lib/bo/api';
import { DUREES_APPEL, ETATS_DEMARCHE, PILULES_DEMARCHE, RESULTATS_APPEL } from '@/lib/bo/lexique';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import { useFiche } from './contexte';
import { Erreur, Interrupteur, JourHeure, Pilules, Recap, TexteDictee, Zone } from './champs';
import { erreur, estNuit, heureMots, isoParis, jourMots, jourOuvre, jourParis, parts, quandMots, rendezVousMots } from './outils';

type Prochain = 'semaine' | 'deux' | 'mois' | 'autre';
type Rappel = 'soir' | 'demain' | 'midi' | 'autre';
/** Une aide choisie pendant l'appel. Une tâche que le guide avait prévue « si besoin » est relancée comme une aide neuve
 *  (passer_relais vérifie l'accord, la date du jour compte pour « une aide est prévue »), et la ligne du plan est retirée. */
type AideChoisie = { cle: string; mot: string; aide?: AideDuPoint; modele?: Uuid; pole?: string };

const ETAT_PIL: Record<EtatDemarche, string> = { fait: 'Fait', en_cours: 'En cours', bloque: 'Bloqué', a_faire: 'À faire', plus_tard: 'Plus tard' };
const POLES: [string, string][] = [['culture', 'Culture'], ['communication', 'Communication'], ['juridique', 'Juridique'], ['education', 'Éducation'], ['solidarite', 'Solidarité']];
const nomPole = (p?: string) => POLES.find(([k]) => k === p)?.[1] ?? p ?? '';
const minus = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export default function FeuillePoint({ accompagnementId, fermer }: { accompagnementId?: Uuid | null; fermer: () => void }) {
  const { sb, id, fiche, prenom, recharger, montrer, ouvrir } = useFiche();
  const nuitPermise = fiche.demande.deuil || fiche.demande.urgente;
  const [res, setRes] = useState<ResultatAppel | null>(null);
  // Durée préremplie : le temps passé depuis le toucher « Appeler » (s'il a eu lieu), sinon 12 min
  const [duree, setDuree] = useState<number>(12);
  const [dureeAutre, setDureeAutre] = useState('');
  useEffect(() => {
    try {
      const t = Number(sessionStorage.getItem(`fd-appel-${id}`) || 0);
      if (t && Date.now() - t < 3 * 3600000) {
        const m = Math.max(1, Math.round((Date.now() - t) / 60000));
        const proche = DUREES_APPEL.find((x) => Math.abs(x - m) <= 2);
        if (proche) setDuree(proche); else { setDuree(-1); setDureeAutre(String(Math.min(m, 240))); }
      }
    } catch { /* stockage indisponible */ }
  }, [id]);

  // ---- ses démarches, à mettre à jour pendant l'appel ----
  const dernierPoint = (fiche.points ?? []).find((p) => p.resultat === 'jointe')?.le ?? fiche.demande.created_at;
  const groupes = useMemo(() => fiche.besoins.map((b) => {
    const ds = b.demarches ?? [];
    const recent = (d: Demarche) => d.coche_source === 'famille' && !!d.coche_le && d.coche_le > dernierPoint;
    const principales: Demarche[] = []; const autres: Demarche[] = [];
    let afaire = 0;
    for (const d of ds) {
      if (d.question && !d.reponse) principales.push(d);
      else if (d.etat === 'bloque' || d.etat === 'en_cours' || (d.etat === 'fait' && recent(d))) principales.push(d);
      else if (d.etat === 'a_faire' && afaire < 1 && !d.question) { principales.push(d); afaire++; }
      else if (d.etat !== 'fait' && !d.ne_rien_noter && !d.question) autres.push(d);
    }
    return { besoin: b, principales, autres };
  }).filter((g) => g.principales.length || g.autres.length), [fiche.besoins, dernierPoint]);
  const [voirAutres, setVoirAutres] = useState<Record<string, boolean>>({});
  const [etats, setEtats] = useState<Record<Uuid, { etat: EtatDemarche; motif?: string }>>({});
  const [reponses, setReponses] = useState<Record<Uuid, string>>({});
  const [aides, setAides] = useState<Record<Uuid, AideChoisie[]>>({});      // par démarche bloquée
  const [aideLibre, setAideLibre] = useState('');
  const [accordPartage, setAccordPartage] = useState(false);
  const [prochain, setProchain] = useState<Prochain | null>(null);
  const [autreJour, setAutreJour] = useState(jourOuvre(7));
  const [autreHeure, setAutreHeure] = useState('18:00');
  const [phrase, setPhrase] = useState('');
  // ---- pas jointe ----
  const pts = fiche.points ?? [];
  let essai = 1; for (const p of pts) { if (p.resultat === 'jointe') break; essai++; }
  const ceSoirPossible = parts(new Date()).h < 19;
  const [rappel, setRappel] = useState<Rappel>('demain');
  const [rJour, setRJour] = useState(jourOuvre(1));
  const [rHeure, setRHeure] = useState('18:00');
  const [laisserMsg, setLaisserMsg] = useState(true);
  const [msgTexte, setMsgTexte] = useState('');
  const [msgTouche, setMsgTouche] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');

  const tous = useMemo(() => fiche.besoins.flatMap((b) => b.demarches ?? []), [fiche.besoins]);
  const etatDe = (d: Demarche) => etats[d.id]?.etat ?? d.etat;
  const touche = (d: Demarche) => !!etats[d.id] || reponses[d.id] !== undefined;
  const choisirEtat = (d: Demarche, e: EtatDemarche) => setEtats((s) => ({ ...s, [d.id]: { etat: e, motif: e === 'bloque' ? (s[d.id]?.motif ?? d.bloque_motif ?? '') : undefined } }));
  const poles = POLES.filter(([p]) => p !== fiche.demande.pole_id && !fiche.demande.sante);

  /** Les aides proposées pour une démarche bloquée : d'abord ce que le guide avait prévu « si besoin », puis les gestes de la maison. */
  const suggestions = (d: Demarche): AideChoisie[] => {
    const b = fiche.besoins.find((x) => x.id === d.besoin_id);
    const prevues: AideChoisie[] = (b?.accompagnement ?? [])
      .filter((a) => (a.etat === 'si_besoin' || a.etat === 'propose') && a.type !== 'point_suivi' && !(a.type === 'relais' && fiche.demande.sante))
      .map((a) => ({ cle: `m-${a.id}`, modele: a.id, pole: a.type === 'relais' ? a.pole_relais : undefined,
        mot: a.type === 'relais' ? `${a.libelle}, avec le pôle ${a.pole_relais_nom ?? nomPole(a.pole_relais)}` : a.libelle,
        aide: a.type === 'relais'
          ? { type: 'relais' as const, pole: a.pole_relais!, libelle: a.libelle, besoin_id: d.besoin_id, libelle_famille: a.libelle_famille, question: d.bloque_motif ?? undefined }
          : { type: (a.type === 'expliquer' || a.type === 'orienter' ? a.type : 'mobiliser') as 'expliquer' | 'orienter' | 'mobiliser', libelle: a.libelle, besoin_id: d.besoin_id,
              libelle_famille: a.libelle_famille, echeance: isoParis(jourOuvre(2), 18) } }));
    const quoi = minus(d.libelle);
    return [
      ...prevues,
      { cle: 'fiche', mot: 'Lui envoyer une fiche ou un guide', aide: { type: 'expliquer', libelle: `Lui envoyer une fiche pour : ${quoi}`, besoin_id: d.besoin_id, echeance: isoParis(jourOuvre(1), 18) } },
      { cle: 'orienter', mot: 'L’orienter vers un service', aide: { type: 'orienter', libelle: `L’orienter vers le bon service pour : ${quoi}`, besoin_id: d.besoin_id, echeance: isoParis(jourOuvre(1), 18) } },
      { cle: 'anciens', mot: 'La mettre en relation avec un ancien', aide: { type: 'mobiliser', libelle: `La mettre en relation avec un ancien pour : ${quoi}`, besoin_id: d.besoin_id, echeance: isoParis(jourOuvre(3), 18) } },
    ];
  };
  const basculerAide = (d: Demarche, a: AideChoisie) => setAides((s) => {
    const l = s[d.id] ?? [];
    return { ...s, [d.id]: l.some((x) => x.cle === a.cle) ? l.filter((x) => x.cle !== a.cle) : [...l, a] };
  });
  const poleLibre = (d: Demarche) => (aides[d.id] ?? []).find((x) => x.cle === 'relais-libre')?.pole ?? null;
  const relaisLibre = (d: Demarche, pole: string) => setAides((s) => {
    const avant = (s[d.id] ?? []).find((x) => x.cle === 'relais-libre')?.pole;
    const l = (s[d.id] ?? []).filter((x) => x.cle !== 'relais-libre');
    if (avant === pole) return { ...s, [d.id]: l };
    const quoi = minus(d.libelle), nom = nomPole(pole);
    return { ...s, [d.id]: [...l, { cle: 'relais-libre', pole, mot: `Relais au pôle ${nom}`,
      aide: { type: 'relais', pole, libelle: `L’aider pour : ${quoi}`, besoin_id: d.besoin_id, question: s[d.id] ? undefined : d.bloque_motif ?? undefined,
              libelle_famille: `Notre pôle ${nom} vous aide pour : ${quoi}` } }] };
  });

  // seules les aides des démarches qui restent « bloqué » comptent
  const toutesAides = Object.entries(aides).filter(([dm]) => (etats[dm]?.etat ?? tous.find((d) => d.id === dm)?.etat) === 'bloque').flatMap(([, l]) => l);
  const polesRelais = [...new Set(toutesAides.filter((a) => a.pole).map((a) => a.pole!))];
  const accordManquant = polesRelais.length > 0 && !fiche.pastilles.partage_poles && !accordPartage;

  const isoProchain = (): string | null => {
    if (!prochain) return null;
    if (prochain === 'semaine') return isoParis(jourOuvre(7), 18);
    if (prochain === 'deux') return isoParis(jourOuvre(14), 18);
    if (prochain === 'mois') return isoParis(jourOuvre(30), 18);
    const [h, m] = autreHeure.split(':').map(Number); return isoParis(autreJour, h, m);
  };
  const isoRappel = (): string => {
    if (rappel === 'soir') return isoParis(jourParis(0), 19, 30);
    if (rappel === 'demain') return isoParis(jourOuvre(1), 18);
    if (rappel === 'midi') return isoParis(jourOuvre(1), 12, 30);
    const [h, m] = rHeure.split(':').map(Number); return isoParis(rJour, h, m);
  };

  // Le message écrit court (modèle bo:pas-joint), recomposé avec l'heure du rappel tant que la personne n'y a pas touché
  useEffect(() => {
    if (res !== 'pas_jointe' && res !== 'message_laisse') return;
    if (msgTouche) return;
    let fini = false;
    void composerReponse(sb, id, 'bo:pas-joint', { prochain_contact: rendezVousMots(isoRappel()) }).then(({ data, error }) => {
      if (fini) return;
      if (data) setMsgTexte(data.texte); else if (error) setMsg(erreur(error));
    });
    return () => { fini = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res, rappel, rJour, rHeure, msgTouche, sb, id]);

  const dureeMin = duree === -1 ? Math.max(1, Math.min(240, Number(dureeAutre) || 0)) : duree;
  const nbDem = Object.entries(etats).filter(([k, v]) => tous.some((d) => d.id === k && d.etat !== v.etat)).length + Object.keys(reponses).length;
  const iso = res === 'jointe' ? isoProchain() : res ? isoRappel() : null;

  const enregistrer = async () => {
    setMsg('');
    if (!res) { setMsg('Dites d’abord si vous avez pu joindre la famille.'); return; }
    if (iso && estNuit(iso) && !nuitPermise) { setMsg('Jamais entre 21 h et 8 h, sauf deuil et urgence. Choisissez une autre heure.'); return; }
    if (res === 'jointe') {
      if (!iso) { setMsg('Fixez la date du prochain point : une demande ouverte a toujours un prochain point daté.'); document.getElementById('fp-prochain')?.scrollIntoView({ block: 'center' }); return; }
      if (duree === -1 && !Number(dureeAutre)) { setMsg('Indiquez la durée de l’appel, en minutes.'); return; }
      if (accordManquant) { setMsg('Notez son accord pour en parler à un autre pôle, ou retirez le relais.'); return; }
      const p: FaireLePoint = {
        resultat: 'jointe', duree_min: dureeMin, accompagnement_id: accompagnementId ?? undefined,
        demarches: Object.entries(etats).map(([k, v]) => ({ id: k, etat: v.etat, motif: v.etat === 'bloque' ? (v.motif?.trim() || undefined) : undefined })),
        reponses: Object.entries(reponses).map(([k, v]) => ({ id: k, reponse: v })),
        aides: toutesAides.filter((a) => a.aide).map((a) => a.aide!), aide: aideLibre.trim() || undefined,
        accords: accordPartage ? ['partage_pole'] : [],
        prochain_point_le: iso, prochain_creneau: fiche.demande.creneau_prefere ?? undefined, phrase: phrase.trim() || undefined,
      };
      setEnCours(true);
      const r = await faireLePoint(sb, id, p);
      if (r.error) { setEnCours(false); setMsg(erreur(r.error)); return; }
      // la ligne « si besoin » du plan est remplacée par l'aide qu'on vient de lancer
      await Promise.all(toutesAides.filter((x) => x.modele).map((a) => annulerAccompagnement(sb, a.modele!)));
      setEnCours(false);
      await recharger();
      const n = r.data?.demarches_a_jour ?? 0;
      montrer(`Point enregistré${n ? ` : ${n} démarche${n > 1 ? 's' : ''} à jour dans son espace` : ''}. Le récapitulatif est prêt à relire.`);
      ouvrir('repondre/recapitulatif');
      return;
    }
    // pas jointe, message laissé
    if (laisserMsg && /\[[^\]]*\]/.test(msgTexte)) { setMsg('Il reste un [à compléter] dans votre message.'); return; }
    setEnCours(true);
    const r = await faireLePoint(sb, id, { resultat: res, accompagnement_id: accompagnementId ?? undefined, prochain_point_le: iso ?? undefined });
    if (r.error) { setEnCours(false); setMsg(erreur(r.error)); return; }
    let parti = true;
    if (laisserMsg && msgTexte.trim()) {
      const e = await envoyerReponse(sb, id, msgTexte.trim(), 'bo:pas-joint');
      if (e.error) { parti = false; setMsg(`L’essai est noté, mais le message n’est pas parti : ${erreur(e.error, 'la famille n’a rien reçu. Réessayez.')}`); }
    }
    setEnCours(false);
    await recharger();
    if (parti) { montrer(`Essai ${r.data?.essai ?? essai} noté. Le point avec ${prenom} passe ${quandMots(iso!)} à ${heureMots(iso!)}${laisserMsg ? ' ; message parti' : ''}.`); fermer(); }
  };

  const prevu = accompagnementId ? fiche.besoins.flatMap((b) => b.accompagnement).concat(fiche.hors_besoin).find((a) => a.id === accompagnementId) : null;
  const montres = groupes.reduce((n, g) => n + g.principales.length, 0);
  const touches = groupes.reduce((n, g) => n + g.principales.filter(touche).length, 0);
  return (
    <Feuille titre={`On fait le point avec ${prenom}`} ouverte fermer={fermer} large
      sousTitre={<>{prevu?.echeance ? `Point de suivi prévu ${quandMots(prevu.echeance)}. ` : ''}Ce que vous touchez coche ses démarches, ici et dans son espace.</>}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" disabled={enCours || !res} onClick={enregistrer}><Icone n="coche" />{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>]}>
      <Zone titre="L’appel" id="fp-appel">
        <Pilules trois etiquette="L’appel" valeur={res} changer={(v) => { setRes(v); setMsg(''); }}
          choix={(['jointe', 'pas_jointe', 'message_laisse'] as ResultatAppel[]).map((v) => ({ v, mot: RESULTATS_APPEL[v] }))} />
        {!res && <p className="bo-meta">Un toucher : la suite s’affiche selon la réponse.</p>}
      </Zone>

      {res === 'jointe' && <>
        <Zone titre="Durée" aide="préremplie" id="fp-duree">
          <Pilules etiquette="Durée" valeur={String(duree)} changer={(v) => setDuree(Number(v))}
            choix={[...DUREES_APPEL.map((m) => ({ v: String(m), mot: `${m} min` })), { v: '-1', mot: 'Autre' }]} />
          {duree === -1 && <label className="fd-ligne-champ"><span>Minutes</span><input className="fd-input court" type="number" inputMode="numeric" min={1} max={240} value={dureeAutre} onChange={(e) => setDureeAutre(e.target.value)} /></label>}
        </Zone>

        {groupes.length > 0 && (
          <Zone titre="Où en sont ses démarches" aide={<span className={touches === montres ? 'riz-t' : ''}>{touches} sur {montres}</span>} id="fp-dem">
            {groupes.map((g) => (
              <div key={g.besoin.id}>
                <div className="fd-groupe">{g.besoin.libelle}</div>
                {[...g.principales, ...(voirAutres[g.besoin.id] ? g.autres : [])].map((d) => (
                  <div key={d.id} className={`fd-question${touche(d) ? ' touchee' : ''}`}>
                    <div className="qt"><span className={`fd-case${touche(d) ? ' on' : ''}`} aria-hidden="true">{touche(d) && <Icone n="coche" />}</span>
                      <span>{d.question ? `« ${d.question} »` : d.libelle}
                        {d.coche_source === 'famille' && d.coche_le && <small>Déjà coché par {prenom} {quandMots(d.coche_le)} : {ETATS_DEMARCHE[d.etat].equipe.toLowerCase()}</small>}
                        {d.etat === 'bloque' && d.bloque_motif && !etats[d.id] && <small className="lat-t">Bloqué : {d.bloque_motif}</small>}</span></div>
                    {d.question && d.options?.length
                      ? <Pilules etiquette={d.question} valeur={reponses[d.id] ?? d.reponse ?? null} changer={(v) => setReponses((s) => ({ ...s, [d.id]: v }))}
                          choix={d.options.map((o) => ({ v: o, mot: o }))} />
                      : <Pilules etiquette={d.libelle} valeur={etatDe(d)} changer={(v) => choisirEtat(d, v)}
                          variante={(v) => (v === 'fait' ? 'riz' : undefined)}
                          choix={PILULES_DEMARCHE.map((v) => ({ v, mot: ETAT_PIL[v] }))} />}
                    {etatDe(d) === 'bloque' && touche(d) && (
                      <div className="fd-aide">
                        <label className="fd-ligne-champ"><span>Ce qui bloque</span>
                          <input className="fd-input" maxLength={200} value={etats[d.id]?.motif ?? ''} placeholder="En quelques mots"
                            onChange={(ev) => setEtats((s) => ({ ...s, [d.id]: { etat: 'bloque', motif: ev.target.value } }))} /></label>
                        <div className="lab">Une aide à donner</div>
                        <div className="fd-pilules" role="group" aria-label="Une aide à donner">
                          {suggestions(d).map((a) => {
                            const on = (aides[d.id] ?? []).some((x) => x.cle === a.cle);
                            return <button key={a.cle} type="button" className="fd-pil long" aria-pressed={on} onClick={() => basculerAide(d, a)}>{on && <Icone n="coche" />}{a.mot}</button>;
                          })}
                        </div>
                        {poles.length > 0 && <>
                          <div className="lab petit">Ou passer le relais à un pôle</div>
                          <Pilules etiquette="Passer le relais à un pôle" valeur={poleLibre(d)} changer={(p) => relaisLibre(d, p)}
                            choix={poles.map(([p, n]) => ({ v: p, mot: n, icone: 'pole' }))} />
                        </>}
                      </div>
                    )}
                  </div>
                ))}
                {g.autres.length > 0 && !voirAutres[g.besoin.id] && (
                  <button type="button" className="bo-lien" onClick={() => setVoirAutres((s) => ({ ...s, [g.besoin.id]: true }))}>Les autres étapes ({g.autres.length})</button>
                )}
              </div>
            ))}
            <label className="fd-ligne-champ bloc"><span>Une autre aide convenue <span className="bo-meta">facultatif</span></span>
              <input className="fd-input" maxLength={300} value={aideLibre} onChange={(e) => setAideLibre(e.target.value)} placeholder="Par exemple : lui renvoyer la liste des pièces" /></label>
          </Zone>
        )}

        {polesRelais.length > 0 && !fiche.pastilles.partage_poles && (
          <Zone titre="Ses accords" id="fp-accords">
            <div className="fd-carte-champ">
              <Interrupteur on={accordPartage} changer={setAccordPartage} etiquette="Accord pour en parler à un autre pôle">
                {prenom} est d’accord pour qu’on en parle au pôle {polesRelais.map(nomPole).join(' et ')}
              </Interrupteur>
            </div>
            {accordManquant && <p className="bo-meta lat-t">Demandez-le-lui pendant l’appel. Sans son accord, le relais ne part pas.</p>}
          </Zone>
        )}

        <Zone titre={`Prochain point avec ${prenom}`} aide={`obligatoire, ${prenom} le voit`} id="fp-prochain">
          <Pilules etiquette="Prochain point" valeur={prochain} changer={setProchain}
            choix={[
              { v: 'semaine', mot: `${jourMots(`${jourOuvre(7)}T12:00:00Z`).replace(/^./, (c) => c.toUpperCase())}` },
              { v: 'deux', mot: 'Dans 2 semaines' }, { v: 'mois', mot: 'Dans 1 mois' }, { v: 'autre', mot: 'Autre', icone: 'calendrier' },
            ] as { v: Prochain; mot: string; icone?: string }[]} />
          {prochain === 'autre' && <JourHeure etiquette="Date du prochain point" jour={autreJour} heure={autreHeure} min={jourParis(0)} changer={(j, h) => { setAutreJour(j); setAutreHeure(h); }} />}
          {iso && <p className="bo-meta">Le {jourMots(iso)}, vers {heureMots(iso)}{fiche.demande.creneau_prefere ? ` (${prenom} préfère ${fiche.demande.creneau_prefere})` : ''}. Jamais entre 21 h et 8 h.</p>}
        </Zone>

        <Zone titre="En une phrase" aide="facultatif" id="fp-phrase">
          <TexteDictee etiquette="En une phrase" valeur={phrase} changer={setPhrase} max={400}
            placeholder="Par exemple : Oncles réunis. Pas de narrateur. Souhaite des anciens."
            aide="Des faits, pas d’avis. Ni montant ni contenu de dot. Jamais de religion, de nationalité ni de titre de séjour." />
        </Zone>

        <Recap>
          En enregistrant : {nbDem ? `${nbDem} démarche${nbDem > 1 ? 's' : ''} à jour dans son espace` : 'aucune démarche ne change'}
          {toutesAides.length ? `, ${toutesAides.length} aide${toutesAides.length > 1 ? 's' : ''} à donner (${toutesAides.map((a) => minus(a.mot)).join(' ; ')})` : ''}
          {iso ? `, et le prochain point, ${jourMots(iso)}, dans votre journée.` : '. Il manque la date du prochain point.'} Ensuite, le récapitulatif à relire avant de l’envoyer.
        </Recap>
      </>}

      {(res === 'pas_jointe' || res === 'message_laisse') && <>
        <div className="fd-zone"><p className="fd-etq mil bloc">Essai {essai} sur 3. Le point de suivi reste à faire : il revient dans votre journée.</p></div>
        <Zone titre="Rappeler" id="fp-rappel">
          <Pilules etiquette="Rappeler" valeur={rappel} changer={(v) => setRappel(v)}
            choix={[
              ...(ceSoirPossible ? [{ v: 'soir' as Rappel, mot: 'Ce soir, 19 h 30' }] : []),
              { v: 'demain' as Rappel, mot: `${quandMots(`${jourOuvre(1)}T12:00:00Z`, { le: false }).replace(/^./, (c) => c.toUpperCase())}, 18 h` },
              { v: 'midi' as Rappel, mot: `${quandMots(`${jourOuvre(1)}T12:00:00Z`, { le: false }).replace(/^./, (c) => c.toUpperCase())}, 12 h 30` },
              { v: 'autre' as Rappel, mot: 'Autre', icone: 'calendrier' },
            ]} />
          {rappel === 'autre' && <JourHeure etiquette="Date du rappel" jour={rJour} heure={rHeure} min={jourParis(0)} changer={(j, h) => { setRJour(j); setRHeure(h); }} />}
          <p className="bo-meta">Une heure différente à chaque essai. Jamais entre 21 h et 8 h.</p>
        </Zone>
        <Zone>
          <Interrupteur on={laisserMsg} changer={setLaisserMsg} etiquette="Lui laisser un message écrit"><b>Lui laisser un message écrit</b></Interrupteur>
          {laisserMsg && <>
            <label htmlFor="fp-msg" className="bo-sr">Message écrit</label>
            <textarea id="fp-msg" className="fd-texte apercu" rows={5} value={msgTexte} onChange={(e) => { setMsgTexte(e.target.value); setMsgTouche(true); }} />
            <p className="bo-meta">Modèle de la maison, relu par vous. Il part tout de suite.</p>
          </>}
        </Zone>
        <Recap>En enregistrant : l’essai est noté, le point avec {prenom} passe {iso ? `${quandMots(iso)} à ${heureMots(iso)}` : 'à la date choisie'}, dans votre journée{laisserMsg ? ', et le message part' : ''}.</Recap>
      </>}
      <Erreur texte={msg} />
    </Feuille>
  );
}
