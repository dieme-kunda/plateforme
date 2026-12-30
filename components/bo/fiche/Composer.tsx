'use client';
// « Répondre à Awa » (maquette 06) : le SEUL chemin pour écrire à la famille. Chaque phrase est écrite à l'avance par la maison
// et remplie avec la demande (composer_reponse) ; on relit, on corrige bloc par bloc, on envoie (envoyer_reponse).
// Une variable vide reste « [à compléter] » et bloque l'envoi. Aperçu « tel qu'elle le lira » sur un téléphone. Aucune IA.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ModeleReponse, ReponseComposee, Uuid } from '@/lib/bo/types';
import { composerReponse, envoyerReponse, annulerReponseDifferee, planifierRendezVous } from '@/lib/bo/api';
import { MESSAGES, MODELES, REPONSES_RAPIDES } from '@/lib/bo/lexique';
import Icone from '@/components/bo/commun/Icone';
import Avatar from '@/components/bo/commun/Avatar';
import { useFiche } from './contexte';
import { Erreur } from './champs';
import { erreur, heureMots, isoParis, jourMots, jourParis, quandMots } from './outils';
import { ChoixRendezVous, erreurRendezVous, type ValeurRdv } from './FeuillePlanifier';
import { trouverDate } from './dates';
import { exempleDocument, useDocumentsDuMotif } from './documentsMotif';
import '@/components/demandes/objets.css';

const TOUS = Object.keys(MODELES) as ModeleReponse[];
const nouvelId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
/** demandes_defauts : une phrase qui promet un envoi. Elle exige un objet joint (la base refuse aussi : dk_promesse). */
// (vérif. indépendante) la même règle que la base (_bo_promet_objet) : « je vous envoie un SMS », « je vous joins demain » (au téléphone),
// « vous trouverez ci-dessous » (le contenu est dans le message) ne promettent pas d'objet
const PROMESSE = /je vous (envoie|transmets|fais suivre)(?!\s+((un|une)\s+(sms|texto|message|mail|e-mail|email|courriel|whatsapp|petit mot|mot)|par|d[eè]s|demain|ce soir|bient[oô]t)(?![\p{L}\d]))|je vous joins\s+(le|la|les|l'|l’|un|une|ci)|ci-jointe?|vous trouverez (ci-)?joint|en pi[eè]ce jointe/iu;
/** Un message de fin, un deuil ou une urgence n'est pas bloqué par un message programmé (la base fait pareil). */
const MODELES_FIN = ['bo:cloture', 'bo:sans-nouvelles', 'bo:hors-champ'];
const AIDE_BLOC: Record<string, string> = {
  salutation: 'son prénom, ou la forme choisie', ouverture: 'selon le moment de vie', dit: 'ce que la famille nous a dit', nous_faisons: 'ce qui part avec le message, ce qu’on fait',
  vous_faites: 'ses étapes, dans son espace', prochain_contact: 'obligatoire, avec une date', corps: '', signature: 'vous et votre pôle',
};
/** Les variables qu'on peut remplir pour chaque modèle (le reste se remplit tout seul depuis la demande).
 *  hotfix-pieces : plus aucun exemple propre à une aide (avant : « une copie de l'acte de mariage », « la date du mariage est
 *  fixée », « la salle est réservée » pour TOUTES les demandes). L'exemple du document vient de la fiche d'aide du motif quand elle
 *  en a une (logement : « bail et dernières quittances… »), sinon un exemple neutre. */
const OPTIONS = (docs: string[]): Partial<Record<ModeleReponse, { cle: string; mot: string; aide?: string }[]>> => ({
  'bo:document': [{ cle: 'document', mot: 'Le document', aide: exempleDocument(docs) }, { cle: 'document_pourquoi', mot: 'Pourquoi on en a besoin', aide: 'une phrase' }],
  'bo:bonne-nouvelle': [{ cle: 'resultat', mot: 'La bonne nouvelle', aide: 'par exemple : votre dossier est accepté' }],
  'bo:cloture': [{ cle: 'resultat', mot: 'Ce qui est réglé', aide: 'par exemple : le dossier est déposé et vous avez la réponse' }],
  'bo:hors-champ': [{ cle: 'ce_qu_on_ne_peut_pas', mot: 'Ce qu’on ne peut pas faire' }, { cle: 'raison_simple', mot: 'La raison, simplement' }, { cle: 'alternative', mot: 'Ce qu’on peut faire à la place' }],
  'bo:relais': [{ cle: 'ce_que_je_garde', mot: 'Ce que vous gardez', aide: 'par exemple : tout le reste' }],
});

/** Les modèles proposés d'abord, selon où en est la demande (la base a déjà décidé de la prochaine chose : on s'en sert). */
function proposes(regle: string, aPoint: boolean, nbMessages: number): ModeleReponse[] {
  const base: ModeleReponse[] = [];
  if (regle === 'prefere_appel' || regle === 'urgence_sans_contact') base.push('bo:appelez-moi');
  if (regle === 'premiere_reponse' || regle === 'sans_referent' || nbMessages === 0) base.push('bo:accuse', 'bo:appelez-moi');
  if (aPoint) base.push('bo:recapitulatif');
  if (regle === 'famille_bloquee' || regle === 'attente_relais') base.push('bo:relais');
  if (regle === 'attente_organisme') base.push('bo:orientation');
  if (regle === 'tout_regle') base.push('bo:bonne-nouvelle');
  base.push('bo:recapitulatif', 'bo:appelez-moi', 'bo:document', 'bo:relance-douce');
  return [...new Set(base)].slice(0, 4);
}

export default function Composer({ modeleDepart, serviceId }: { modeleDepart?: string; serviceId?: Uuid }) {
  const { sb, id, fiche, prenom, recharger, montrer, messages, numero, moiId } = useFiche();
  const nuitPermise = fiche.demande.deuil || fiche.demande.urgente;
  const docs = useDocumentsDuMotif(sb, fiche.demande.service_id, fiche.demande.motif, !!fiche.demande.sante);
  const dernierPoint = (fiche.points ?? [])[0];
  const pointRecent = !!dernierPoint && dernierPoint.resultat === 'jointe' && Date.now() - new Date(dernierPoint.le).getTime() < 3 * 86400000;
  const proposesL = useMemo(() => proposes(fiche.prochaine.regle, pointRecent, (messages ?? []).length), [fiche.prochaine.regle, pointRecent, messages]);
  const depart = (modeleDepart && TOUS.includes(`bo:${modeleDepart}` as ModeleReponse) ? `bo:${modeleDepart}` : proposesL[0]) as ModeleReponse;
  const [modele, setModele] = useState<ModeleReponse>(depart);
  const [autres, setAutres] = useState(!proposesL.includes(depart));
  const [options, setOptions] = useState<Record<string, string>>(serviceId ? { service_id: serviceId } : {});
  const [r, setR] = useState<ReponseComposee | null>(null);
  const [blocs, setBlocs] = useState<Record<number, string>>({});      // les retouches de la personne, par bloc
  const [faire, setFaire] = useState<Record<Uuid, boolean>>({});
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  const vu = useRef(0);
  // demandes_defauts : l'identifiant du message, choisi ici et gardé tant qu'il n'est pas parti : « Réessayer » après une coupure
  // renvoie le même identifiant, et la base rend le message déjà enregistré (jamais deux messages)
  const idMessage = useRef<string>(nouvelId());
  // qui_fait_quoi : « Prochain contact » = un vrai rendez-vous (jour ET heure), créé à l'envoi et visible de la famille
  const [pc, setPc] = useState<ValeurRdv | null>(null);
  const isoPc = pc ? isoParis(pc.jour, Number(pc.heure.slice(0, 2)), Number(pc.heure.slice(3))) : null;
  const motPc = isoPc ? `${quandMots(isoPc)} à ${heureMots(isoPc)}` : '';
  const changerPc = (v: ValeurRdv | null) => {
    setPc(v);
    setOptions((o) => {
      const c = { ...o };
      if (v) { const i = isoParis(v.jour, Number(v.heure.slice(0, 2)), Number(v.heure.slice(3))); c.prochain_contact = `${quandMots(i)} à ${heureMots(i)}`; }
      else delete c.prochain_contact;
      return c;
    });
  };

  const composer = useCallback(async (m: ModeleReponse, o: Record<string, string>, garder: boolean) => {
    const n = ++vu.current;
    const res = await composerReponse(sb, id, m, Object.fromEntries(Object.entries(o).filter(([, v]) => v.trim())));
    if (n !== vu.current) return;
    if (res.error) { setMsg(erreur(res.error)); setR(null); return; }
    setMsg(''); setR(res.data);
    if (!garder) setBlocs({});
    setFaire(Object.fromEntries((res.data?.en_meme_temps.expliquer_a_envoyer ?? []).map((x) => [x.id, true])));
  }, [sb, id]);
  useEffect(() => { void composer(modele, options, false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [modele]);
  // une variable remplie à la main : on recompose, en gardant les blocs déjà retouchés
  useEffect(() => {
    const t = setTimeout(() => { void composer(modele, options, true); }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options]);

  const visibles = (r?.blocs ?? []).filter((b) => !b.vide);
  const texteBloc = (b: { ordre: number; texte: string | null }) => blocs[b.ordre] ?? b.texte ?? '';
  const texte = visibles.map(texteBloc).map((t) => t.trim()).filter(Boolean).join('\n');
  const reste = (texte.match(/\[[^\]]*\]/g) ?? []).length;
  const mots = texte.trim() ? texte.trim().split(/\s+/).length : 0;
  const secondes = Math.round(mots / 2.4);
  const numeroDedans = /DOS[-‑\s]?\d{4}/i.test(texte);
  const vide = texte.trim().length < 10;
  // demandes_defauts : ce qui part vraiment avec le message ; une promesse sans objet bloque l'envoi
  const joints = (r?.en_meme_temps.expliquer_a_envoyer ?? []).filter((x) => faire[x.id]);
  const promesse = PROMESSE.exec(texte)?.[0] ?? null;
  const promesseVide = !!promesse && joints.length === 0;
  const deja = r?.deja_programme && !MODELES_FIN.includes(modele) && !fiche.demande.urgente && !fiche.demande.deuil ? r.deja_programme : null;
  // qui_fait_quoi : une date écrite dans le message (« jeudi 31 décembre après 18 h », « demain matin ») : proposer d'en faire le rendez-vous
  const pp = r?.en_meme_temps.prochain_point ?? null;
  const vue = useMemo(() => {
    const t = trouverDate(texte);
    if (!t) return null;
    if (pc && pc.jour === t.jour && (!t.heure || t.heure === pc.heure)) return null;
    if (!pc && pp && jourParis(0, new Date(pp.le)) === t.jour) return null;   // c'est le point déjà prévu, écrit par la maison
    return t;
  }, [texte, pc, pp]);
  const retour = () => { location.hash = `#demande/${numero}`; };
  const voirProgramme = () => { retour(); setTimeout(() => document.getElementById('fd-echanges')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250); };

  const envoyer = async () => {
    setMsg('');
    if (reste) { setMsg(MESSAGES.a_completer); return; }
    if (vide) { setMsg('Le message est vide.'); return; }
    if (promesseVide) { setMsg(MESSAGES.promesse(promesse!)); return; }
    if (deja) { setMsg(MESSAGES.deja_programme); return; }
    if (isoPc) { const er = erreurRendezVous(isoPc, nuitPermise); if (er) { setMsg(`Prochain contact : ${er}`); return; } }
    setEnCours(true);
    const e = await envoyerReponse(sb, id, texte, modele, joints.map((x) => x.id), idMessage.current);
    setEnCours(false);
    if (e.error) {
      // demandes_defauts : un second envoi n'est pas une panne — on dit quoi faire, sans « Réessayez »
      if (e.error.hint === 'dk_deja_programme') { setMsg(MESSAGES.deja_programme); await composer(modele, options, true); return; }
      if (e.error.hint === 'dk_doublon') { setMsg(MESSAGES.doublon); return; }
      if (e.error.hint === 'dk_promesse') { setMsg(erreur(e.error)); return; }
      setMsg(`${MESSAGES.pas_parti} ${erreur(e.error, '')}`.trim()); return;
    }
    idMessage.current = nouvelId();
    // qui_fait_quoi : le prochain contact devient un rendez-vous (la famille le lit déjà dans le message : pas de notification en plus)
    let rdvMot = '';
    if (pc && isoPc) {
      const pr = await planifierRendezVous(sb, id, { le: isoPc, mode: pc.mode, responsable_id: moiId ?? undefined, prevenir: false, remplace: pp?.id });
      rdvMot = pr.error ? ` Le rendez-vous n’a pas été enregistré : ${erreur(pr.error)}` : ` Rendez-vous fixé ${motPc} : ${prenom} le voit dans son espace.`;
    }
    await recharger();
    // bo2 : la nuit (hors deuil et urgence), la base garde le message relu et l'envoie à 8 h ; on peut encore le retenir
    if (r?.nuit && e.data) {
      const differe = e.data;
      montrer(`Message relu. Il partira à 8 h : ${prenom} le lira à son réveil. Il est dans « Nos échanges », marqué « Programmé ».${rdvMot}`, async () => {
        const a = await annulerReponseDifferee(sb, differe);
        await recharger();
        montrer(a.error ? erreur(a.error, 'Le message n’a pas pu être retenu.') : 'Message retenu : il ne partira pas.');
      });
    } else {
      montrer(`${MESSAGES.envoye} ${prenom} le lit dans son espace.${rdvMot}`);
    }
    retour();
  };

  const opts = OPTIONS(docs)[modele] ?? [];
  return (
    <div className="fd-composer">
      <a className="bo-entete-retour bo-focus" href={`#demande/${numero}`}><Icone n="retour" />{prenom}, {numero}</a>
      <h1 className="fd-h1">Répondre à {prenom}</h1>
      <p className="fd-intro">Le seul chemin pour écrire à {prenom}. Chaque phrase est écrite à l’avance par la maison et remplie avec la demande. Vous relisez, vous corrigez, vous envoyez.</p>

      <div className="fd-composer-grille">
        <div>
          <div className="fd-modeles">
            <div className="fd-pilules" role="group" aria-label="Le modèle">
              {(autres ? TOUS : proposesL).map((m) => (
                <button key={m} type="button" className="fd-pil" aria-pressed={modele === m} onClick={() => setModele(m)}>{modele === m && <Icone n="coche" />}{MODELES[m]}</button>
              ))}
              {!autres && <button type="button" className="fd-pil pointille" onClick={() => setAutres(true)}><Icone n="plus" />Autres modèles</button>}
            </div>
            {pointRecent && modele === 'bo:recapitulatif' && <p className="bo-meta">Proposé tout seul : vous avez fait le point avec {prenom} {quandMots(dernierPoint.le)} à {heureMots(dernierPoint.le)}.</p>}
            {r && r.statut_modele !== 'valide' && <p className="fd-note mil"><Icone n="alerte" />Modèle proposé, pas encore validé par le pôle : relisez avant d’envoyer.</p>}
            {deja && (
              <p className="fd-note lat" role="status"><Icone n="horloge" />Un message part déjà à 8 h pour {prenom}{deja.par ? ` (relu par ${deja.par})` : ''}. Un second envoi est refusé :
                {' '}<button type="button" className="bo-lien" onClick={voirProgramme}>le modifier ou ne pas l’envoyer</button>.</p>
            )}
          </div>

          {(opts.length > 0 || r?.aine_sans_forme) && (
            <div className="fd-options">
              {r?.aine_sans_forme && (
                <label className="fd-ligne-champ bloc"><span>Comment l’appeler <span className="bo-meta">dès 60 ans, c’est vous qui choisissez</span></span>
                  <input className="fd-input" maxLength={60} value={options.appel ?? ''} onChange={(e) => setOptions((o) => ({ ...o, appel: e.target.value }))}
                    placeholder="Madame Diatta, Monsieur Sagna, ou la forme que vous utilisez" /></label>
              )}
              {opts.map((o) => (
                <label key={o.cle} className="fd-ligne-champ bloc"><span>{o.mot}{o.aide && <span className="bo-meta"> {o.aide}</span>}</span>
                  <input className="fd-input" maxLength={200} value={options[o.cle] ?? ''} onChange={(e) => setOptions((x) => ({ ...x, [o.cle]: e.target.value }))} /></label>
              ))}
            </div>
          )}

          {!r ? <p className="bo-meta" role="status">{msg ? '' : 'Préparation du message…'}</p> : (
            <ol className="fd-blocs">
              {visibles.map((b, i) => {
                const t = texteBloc(b);
                const manque = /\[[^\]]*\]/.test(t);
                return (
                  <li key={b.ordre} className={manque ? 'manque' : ''}>
                    <span className="nb" aria-hidden="true">{i + 1}</span>
                    <div>
                      <label className="tt" htmlFor={`bloc-${b.ordre}`}><b>{b.titre}</b><span>{AIDE_BLOC[b.bloc] ?? ''}</span></label>
                      <textarea id={`bloc-${b.ordre}`} className="fd-texte bloc" value={t} rows={Math.max(2, Math.ceil(t.length / 62))}
                        onChange={(e) => setBlocs((s) => ({ ...s, [b.ordre]: e.target.value }))} aria-invalid={manque || undefined}
                        aria-describedby={manque ? `bloc-${b.ordre}-m` : undefined} />
                      {manque && <p id={`bloc-${b.ordre}-m`} className="fd-manque"><Icone n="crayon" />Remplacez « [à compléter] » par vos mots.</p>}
                      {blocs[b.ordre] !== undefined && blocs[b.ordre] !== b.texte && (
                        <button type="button" className="bo-lien" onClick={() => setBlocs((s) => { const c = { ...s }; delete c[b.ordre]; return c; })}>Revenir au texte de la maison</button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {r && (
            <ul className="fd-verifs" aria-label="Vérifications">
              <li className={reste ? 'lat' : 'riz'}><Icone n={reste ? 'alerte' : 'coche'} />{reste ? `${reste} [à compléter] : l’envoi attend` : 'Rien à compléter'}</li>
              <li className={numeroDedans ? 'lat' : 'riz'}><Icone n={numeroDedans ? 'alerte' : 'coche'} />{numeroDedans ? 'Retirez le numéro de dossier : il est dans son espace' : 'Aucun numéro de dossier'}</li>
              <li className={mots > 120 ? 'mil' : 'riz'}><Icone n={mots > 120 ? 'alerte' : 'coche'} />{mots > 120 ? MESSAGES.trop_long(mots) : `${mots} mots, environ ${secondes} secondes à l’écoute`}</li>
              {promesse && <li className={promesseVide ? 'lat' : 'riz'}><Icone n={promesseVide ? 'alerte' : 'coche'} />{promesseVide ? MESSAGES.promesse(promesse) : `Promesse tenue : ${joints.map((x) => x.objet.titre).join(', ')} part avec le message`}</li>}
              {r.nuit && <li className="mil"><Icone n="horloge" />{MESSAGES.nuit}</li>}
            </ul>
          )}

          {r && (
            <div className="fd-prochain" aria-labelledby="fd-prochain-t">
              <b id="fd-prochain-t">Prochain contact</b>
              {pp && !pc && <p className="bo-meta" style={{ margin: 0 }}>Déjà prévu : le {pp.mots ?? jourMots(pp.le)} à {heureMots(pp.le)}. {prenom} le voit dans son espace.</p>}
              <label className="fd-coche petit"><input type="checkbox" checked={!!pc} onChange={(e) => changerPc(e.target.checked ? { mode: 'appel', jour: jourParis(1), heure: '10:00' } : null)} />
                <span>{pp ? 'Changer : fixer un autre jour et une autre heure' : 'Fixer le jour et l’heure du prochain contact'} ({prenom} le voit dans son espace, rappel la veille)</span></label>
              {pc && <ChoixRendezVous v={pc} changer={changerPc} nuit={nuitPermise} />}
              {vue && (
                <p className="fd-date-vue" role="status"><Icone n="calendrier" />
                  <span>Votre message dit « {vue.extrait} ». En faire le rendez-vous : {quandMots(isoParis(vue.jour, Number((vue.heure ?? '18:00').slice(0, 2)), Number((vue.heure ?? '18:00').slice(3))))}{vue.heure ? ` à ${vue.heure.replace(':', ' h ').replace(' h 00', ' h').replace(/^0/, '')}` : ''} ?</span>
                  <button type="button" className="bo-btn petit contour" onClick={() => changerPc({ mode: pc?.mode ?? 'appel', jour: vue.jour, heure: vue.heure ?? pc?.heure ?? '18:00' })}>Oui, le planifier</button>
                </p>)}
            </div>
          )}

          {r && (r.en_meme_temps.expliquer_a_envoyer.length > 0 || (r.en_meme_temps.sans_objet ?? []).length > 0 || r.en_meme_temps.prochain_point) && (
            <div className="fd-enmeme">
              <b>En même temps, sans rien écrire de plus</b>
              <ul>
                {r.en_meme_temps.expliquer_a_envoyer.map((x) => (
                  <li key={x.id}><label className="fd-coche petit"><input type="checkbox" checked={!!faire[x.id]} onChange={(e) => setFaire((s) => ({ ...s, [x.id]: e.target.checked }))} />
                    <span>Joindre {x.objet.titre.charAt(0).toLowerCase() + x.objet.titre.slice(1)} : {prenom} l’ouvre sous le message, et la tâche passe à « envoyé ».</span></label></li>
                ))}
                {(r.en_meme_temps.sans_objet ?? []).map((x) => (
                  <li key={x.id} className="point">« {x.libelle.charAt(0).toUpperCase() + x.libelle.slice(1)} » : aucun document à joindre pour l’instant. Rien n’est promis dans le message ; expliquez-le au téléphone ou ajoutez une fiche à la tâche.</li>
                ))}
                {r.en_meme_temps.prochain_point && <li className="point">Le point de suivi du {r.en_meme_temps.prochain_point.mots ?? jourMots(r.en_meme_temps.prochain_point.le)} reste dans votre journée.</li>}
              </ul>
            </div>
          )}
          <Erreur texte={msg} />
          <div className="fd-envoi">
            <button type="button" className="bo-btn fd-grand" disabled={enCours || !r || !!reste || vide || promesseVide || !!deja} onClick={envoyer}><Icone n="envoyer" />{enCours ? 'Envoi…' : `Envoyer à ${prenom}`}</button>
            <button type="button" className="bo-lien" onClick={retour}>Annuler</button>
          </div>
          {!!reste && <p className="bo-meta">Le bouton s’active quand il ne reste aucun « [à compléter] ».</p>}
        </div>

        <aside className="fd-apercu" aria-labelledby="fd-apercu-titre">
          <h2 id="fd-apercu-titre">Tel que {prenom} le lira</h2>
          <p className="bo-meta">Dans son espace, et en notification sur son téléphone.</p>
          <div className="fd-appareil" aria-hidden="true">
            <div className="ecran">
              <div className="barre"><Avatar cle={fiche.demande.pole_id} prenom={fiche.demande.pole_nom} taille="s" /><div><b>Pôle {fiche.demande.pole_nom.split(/[ ,&]/)[0]}</b><span>{fiche.demande.motif}</span></div></div>
              <div className="corps">
                <div className="msg">{texte.split('\n').map((l, i) => <p key={i}>{l.split(/(\[[^\]]*\])/).map((m, k) => (/^\[/.test(m) ? <mark key={k}>{m}</mark> : m))}</p>)}
                  {joints.length > 0 && <ul className="oj-liste">{joints.map((x) => <li key={x.id}><span className="oj-carte"><span className="oj-pic">▤</span><span className="oj-txt"><small>Pièce jointe</small><b>{x.objet.titre}</b></span><span className="oj-ouvrir">Ouvrir</span></span></li>)}</ul>}</div>
                {/* demandes_defauts : les mêmes réponses rapides que dans son espace */}
                <div className="rep">{REPONSES_RAPIDES.map(([l]) => <span key={l}>{l}</span>)}</div>
              </div>
            </div>
          </div>
          <p className="bo-sr">Aperçu du message : {texte}{joints.length ? `. Pièce jointe : ${joints.map((x) => x.objet.titre).join(', ')}.` : ''}</p>
          <p className="bo-meta">Objectif : 90 mots, 120 au plus. Lu à voix haute : sans parenthèses, sans sigles, sans lien. Ce qui est promis part en pièce jointe, sous le message.</p>
        </aside>
      </div>
    </div>
  );
}
