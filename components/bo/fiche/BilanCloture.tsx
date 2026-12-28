'use client';
// « Terminer la demande d'Awa » (maquette 08) : la seule clôture, le bilan, prérempli avec ce qui a été noté. Pour chaque besoin,
// le résultat (abouti avec notre aide, fait seule, orientée ailleurs, plus besoin, pas abouti) ; les chiffres calculés par la base
// (on compte ce que la famille a mené avec notre aide, jamais une démarche faite à sa place) ; une phrase ; puis le message de fin,
// relu, qui demande son avis en trois boutons.
import { useEffect, useMemo, useState } from 'react';
import type { Besoin, ChiffresDemande, Issue, ResultatBesoin, Uuid } from '@/lib/bo/types';
import { chiffresDemande, cloreAvecBilan, composerReponse, envoyerReponse } from '@/lib/bo/api';
import { AVIS, ISSUES, RESULTATS_BESOIN, RESULTATS_BILAN, heures } from '@/lib/bo/lexique';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import { useFiche } from './contexte';
import { Erreur, Pilules, TexteDictee, Zone } from './champs';
import { deP, erreur } from './outils';

const RESULTATS: ResultatBesoin[] = ['abouti_aide', 'fait_seule', 'regle', 'oriente_ailleurs', 'plus_besoin', 'pas_abouti'];

/** Proposition de départ (à vérifier) : ce que les données disent déjà de chaque besoin. */
function propose(b: Besoin): ResultatBesoin | null {
  if (b.resultat) return b.resultat;
  if (b.etat === 'oriente') return 'oriente_ailleurs';
  if (b.etat === 'abandonne') return 'plus_besoin';
  const aide = b.accompagnement.some((a) => a.etat === 'fait');
  if (b.etat === 'regle' || (b.progression.total > 0 && b.progression.faites === b.progression.total)) return b.a_la_maison ? 'regle' : aide ? 'abouti_aide' : 'fait_seule';
  return null;
}
function detail(b: Besoin): string {
  const p = b.progression;
  const faites = b.accompagnement.filter((a) => a.etat === 'fait');
  const morceaux: string[] = [];
  if (p.total) morceaux.push(`${p.faites} étape${p.faites > 1 ? 's' : ''} faite${p.faites > 1 ? 's' : ''} sur ${p.total} par la famille`);
  const rel = faites.find((a) => a.type === 'relais');
  if (rel) morceaux.push(`avec le pôle ${rel.pole_relais_nom ?? rel.pole_relais}`);
  const ori = faites.filter((a) => a.type === 'orienter').map((a) => a.service?.nom).filter(Boolean);
  if (ori.length) morceaux.push(`orientée vers ${ori.join(', ')}`);
  return morceaux.length ? `${morceaux.join(', ')}.` : 'Rien de noté pour ce besoin.';
}
/** Le résultat d'ensemble, tel que la base le calculera (même règle que clore_avec_bilan), pour le montrer avant de terminer. */
function ensemble(r: (ResultatBesoin | null)[]): keyof typeof RESULTATS_BILAN | null {
  if (r.some((x) => !x)) return null;
  const ok = r.filter((x) => x === 'abouti_aide' || x === 'fait_seule' || x === 'regle').length;
  const or = r.filter((x) => x === 'oriente_ailleurs').length, pb = r.filter((x) => x === 'plus_besoin').length, ko = r.filter((x) => x === 'pas_abouti').length;
  if (r.length - pb === 0) return 'plus_besoin';
  if (ko === 0 && ok === 0) return 'confie';
  if (ko === 0) return 'regle';
  if (ok + or > 0) return 'en_partie';
  return 'pas_abouti';
}

export default function BilanCloture({ fermer }: { fermer: () => void }) {
  const { sb, id, fiche, prenom, recharger, montrer, peutClore } = useFiche();
  const d = fiche.demande;
  const [res, setRes] = useState<Record<Uuid, ResultatBesoin | null>>(() => Object.fromEntries(fiche.besoins.map((b) => [b.id, propose(b)])));
  const [changer, setChanger] = useState<Record<Uuid, boolean>>(() => Object.fromEntries(fiche.besoins.map((b) => [b.id, !propose(b)])));
  const [ch, setCh] = useState<ChiffresDemande | null>(null);
  const [corriger, setCorriger] = useState(false);
  const [minutes, setMinutes] = useState<string>('');
  const [personnes, setPersonnes] = useState<string>('1');
  const [plus, setPlus] = useState('');
  const [phrase, setPhrase] = useState('');
  const [retenu, setRetenu] = useState('');
  const [histoire, setHistoire] = useState(!d.sante && !d.deuil);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [message, setMessage] = useState('');
  const [msgTouche, setMsgTouche] = useState(false);
  const [envoyerMsg, setEnvoyerMsg] = useState(true);
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => { void chiffresDemande(sb, id).then(({ data, error }) => { if (data) { setCh(data); setMinutes(String(data.minutes)); } else if (error) setMsg(erreur(error)); }); }, [sb, id]);

  const global = ensemble(fiche.besoins.map((b) => res[b.id] ?? null));
  const ferme = global === 'pas_abouti' || global === 'plus_besoin';
  const issuesPossibles: Issue[] = global === 'plus_besoin' ? (d.deuil ? ['hors_champ'] : ['annulee', 'sans_nouvelles', 'hors_champ']) : ['sans_nouvelles', 'hors_champ', 'annulee'];
  const sansNouvellesInterdit = d.deuil || d.sante || d.urgente;
  const modeleFin = !ferme ? 'bo:cloture' : issue === 'sans_nouvelles' ? 'bo:sans-nouvelles' : null;

  // Le message de fin, composé à l'avance (modèle de la maison), avec ce qui a changé pour la famille
  useEffect(() => {
    if (!modeleFin || msgTouche) return;
    const t = setTimeout(() => {
      const resultat = phrase.trim() ? phrase.trim().replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase()) : '';
      void composerReponse(sb, id, modeleFin, resultat ? { resultat } : {}).then(({ data }) => { if (data) setMessage(data.texte); });
    }, 400);
    return () => clearTimeout(t);
  }, [modeleFin, phrase, msgTouche, sb, id]);

  const lignesChiffres = useMemo(() => {
    if (!ch) return [];
    const l: [string, string][] = [];
    if (ch.demarches_total) l.push(['Démarches abouties, avec notre aide', `${ch.demarches_abouties} sur ${ch.demarches_total}`]);
    if (ch.guides_envoyes) l.push(['Guides et fiches envoyés', String(ch.guides_envoyes)]);
    if (ch.orientations) l.push(['Orientations', ch.orientations_vers.length ? ch.orientations_vers.join(', ') : String(ch.orientations)]);
    if (ch.points_suivi || ch.appels_manques) l.push(['Points de suivi', `${ch.points_suivi}${ch.points_minutes ? `, soit ${heures(ch.points_minutes)}` : ''}${ch.appels_manques ? ` (et ${ch.appels_manques} appel${ch.appels_manques > 1 ? 's' : ''} sans réponse)` : ''}`]);
    if (ch.relais) l.push(['Relais entre pôles', ch.relais_poles.join(', ') || String(ch.relais)]);
    if (ch.personnes_mobilisees) l.push(['Personnes mobilisées', String(ch.personnes_mobilisees)]);
    if (ch.membres_presents) l.push(['Membres « présents » via l’Agenda', String(ch.membres_presents)]);
    if (ch.benevoles > 1) l.push(['Bénévoles', String(ch.benevoles)]);
    return l;
  }, [ch]);

  const terminer = async () => {
    setMsg('');
    if (!peutClore) { setMsg('Le bilan est rempli par la personne qui suit la demande, ou la direction du pôle.'); return; }
    if (fiche.besoins.some((b) => !res[b.id])) { setMsg('Choisissez un résultat pour chaque besoin.'); return; }
    if (ferme && !issue) { setMsg('Dites pourquoi la demande se ferme.'); return; }
    if (envoyerMsg && modeleFin && /\[[^\]]*\]/.test(message)) { setMsg('Il reste un [à compléter] dans le message de fin.'); return; }
    const nb = personnes === 'plus' ? Number(plus) : Number(personnes);
    const corrections = corriger && ch && Number(minutes) !== ch.minutes && Number(minutes) >= 0 ? { minutes: Number(minutes) } : undefined;
    setEnCours(true);
    const r = await cloreAvecBilan(sb, id, {
      besoins: fiche.besoins.map((b) => ({ id: b.id, resultat: res[b.id]! })), personnes_aidees: nb > 0 ? nb : undefined,
      phrase: phrase.trim() || undefined, retenu: retenu.trim() || undefined, histoire, corrections, issue: ferme ? issue ?? undefined : undefined,
    });
    if (r.error) { setEnCours(false); setMsg(erreur(r.error)); return; }
    let note = '';
    if (envoyerMsg && modeleFin && message.trim()) {
      const e = await envoyerReponse(sb, id, message.trim(), modeleFin);
      if (e.error) note = ` Le message de fin n’est pas parti : ${erreur(e.error, 'réessayez avec « Répondre ».')}`;
    }
    setEnCours(false);
    await recharger();
    montrer(`Demande terminée : ${RESULTATS_BILAN[r.data!.resultat].toLowerCase()}.${note || (envoyerMsg && modeleFin ? ` Message parti.` : '')}`);
    fermer();
  };

  return (
    <Feuille titre={`Terminer la demande ${deP(prenom)}`} ouverte fermer={fermer} large
      sousTitre="Tout est déjà rempli avec ce qui a été noté. Vérifiez, choisissez, terminez."
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn riz" disabled={enCours || !peutClore} onClick={terminer}>
          {enCours ? 'Enregistrement…' : envoyerMsg && modeleFin ? `Terminer et prévenir ${prenom}` : 'Terminer'}</button>]}>
      {!peutClore && <p className="fd-lecture"><Icone n="cadenas" />Le bilan est rempli par la personne qui suit la demande, ou la direction du pôle.</p>}
      <Zone titre="Chaque besoin, au final" id="bc-besoins">
        <ul className="fd-bilan-besoins">
          {fiche.besoins.map((b) => {
            const v = res[b.id];
            return (
              <li key={b.id}>
                <b>{b.libelle}</b>
                {v && !changer[b.id]
                  ? <div className="ligne"><span className={`fd-etq ${v === 'pas_abouti' ? 'lat' : v === 'plus_besoin' ? 'clair' : 'riz'}`}><Icone n={v === 'pas_abouti' ? 'alerte' : 'coche'} />{RESULTATS_BESOIN[v]}</span>
                      <button type="button" className="bo-lien" onClick={() => setChanger((s) => ({ ...s, [b.id]: true }))}>Changer<span className="bo-sr"> le résultat de « {b.libelle} »</span></button></div>
                  : <Pilules etiquette={`Résultat : ${b.libelle}`} valeur={v} changer={(x) => { setRes((s) => ({ ...s, [b.id]: x })); setChanger((s) => ({ ...s, [b.id]: false })); }}
                      choix={RESULTATS.filter((x) => x !== 'regle' || b.a_la_maison).map((x) => ({ v: x, mot: RESULTATS_BESOIN[x] }))} />}
                <p className="bo-meta">{detail(b)}</p>
              </li>
            );
          })}
        </ul>
        <p className="bo-meta">Choix possibles : abouti avec notre aide, fait seule, orientée ailleurs, plus besoin, pas abouti.</p>
        {global && <p className={`fd-recap ${ferme ? 'mil' : 'riz'}`}><Icone n={ferme ? 'cadenas' : 'coche'} /><span>La demande sera : {RESULTATS_BILAN[global].toLowerCase()}.</span></p>}
      </Zone>

      {ferme && (
        <Zone titre="Pourquoi elle se ferme" id="bc-issue">
          <Pilules etiquette="Pourquoi elle se ferme" valeur={issue} changer={setIssue}
            choix={issuesPossibles.map((x) => ({ v: x, mot: ISSUES[x].replace(/^Fermée : /, ''), desactive: x === 'sans_nouvelles' && sansNouvellesInterdit }))} />
          {sansNouvellesInterdit && <p className="bo-meta">Jamais « sans nouvelles » pour un deuil, la santé ou une urgence.</p>}
        </Zone>
      )}

      <Zone titre={<>Comment on l’a accompagnée{ch && <button type="button" className="bo-lien" aria-expanded={corriger} onClick={() => setCorriger((c) => !c)}>{corriger ? 'Garder le calcul' : 'Corriger'}</button>}</>} id="bc-chiffres">
        {!ch ? <p className="bo-meta">Calcul des chiffres…</p> : <>
          <dl className="fd-chiffres">
            {lignesChiffres.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            <div className="total"><dt>Heures d’accompagnement</dt><dd>{corriger
              ? <label><span className="bo-sr">Minutes</span><input className="fd-input court" type="number" min={0} max={6000} value={minutes} onChange={(e) => setMinutes(e.target.value)} /> min</label>
              : heures(ch.minutes)}</dd></div>
          </dl>
          <p className="bo-meta">On compte ce que la famille a mené avec notre aide, jamais une démarche faite à sa place.{corriger ? ' La correction est gardée avec le bilan.' : ''}</p>
          {ch.premiere_reponse_h != null && ch.premiere_reponse_h > ch.objectif_h && (
            <p className="fd-recap lat"><Icone n="horloge" /><span>Première réponse humaine après {ch.premiere_reponse_h >= 48 ? `${Math.round(ch.premiere_reponse_h / 24)} jours` : `${Math.round(ch.premiere_reponse_h)} heures`}. L’objectif est {ch.objectif_h} heures.</span></p>
          )}
        </>}
      </Zone>

      <Zone titre="Personnes aidées" id="bc-personnes">
        <Pilules etiquette="Personnes aidées" valeur={personnes} changer={setPersonnes} choix={[{ v: '1', mot: '1' }, { v: '2', mot: '2' }, { v: '3', mot: '3' }, { v: 'plus', mot: 'Plus' }]} />
        {personnes === 'plus' && <label className="fd-ligne-champ"><span>Combien</span><input className="fd-input court" type="number" min={4} max={200} value={plus} onChange={(e) => setPlus(e.target.value)} /></label>}
      </Zone>
      <Zone titre="Ce qui a changé pour la famille" aide="une phrase" id="bc-phrase">
        <TexteDictee etiquette="Ce qui a changé pour la famille" valeur={phrase} changer={setPhrase} max={300} lignes={3}
          placeholder="Par exemple : la famille a mené ses démarches elle-même, étape par étape." />
      </Zone>
      <Zone titre="Ce qu’on retient" aide="facultatif" id="bc-retenu">
        <TexteDictee etiquette="Ce qu’on retient" valeur={retenu} changer={setRetenu} max={300} lignes={2} placeholder="Par exemple : répondre plus vite au premier message." />
      </Zone>
      {!d.sante && !d.deuil && (
        <div className="fd-zone">
          <label className="fd-coche">
            <input type="checkbox" checked={histoire} onChange={(e) => setHistoire(e.target.checked)} />
            <span><b>Demander à {prenom} si son histoire peut être racontée, sans son nom</b><span className="bo-meta">Rien n’est publié sans qu’elle relise et valide le texte.</span></span>
          </label>
        </div>
      )}

      {modeleFin ? (
        <Zone titre={`Ce que ${prenom} reçoit`} id="bc-message">
          <label className="fd-coche petit"><input type="checkbox" checked={envoyerMsg} onChange={(e) => setEnvoyerMsg(e.target.checked)} /><span>Lui envoyer ce message en terminant</span></label>
          {envoyerMsg && <>
            <label htmlFor="bc-msg" className="bo-sr">Message de fin</label>
            <textarea id="bc-msg" className="fd-texte apercu" rows={6} value={message} onChange={(e) => { setMessage(e.target.value); setMsgTouche(true); }} />
            {!ferme && <div className="fd-trois" aria-label="Ses trois boutons pour donner son avis">{(Object.keys(AVIS) as (keyof typeof AVIS)[]).map((a) => <span key={a}>{AVIS[a].bouton}</span>)}</div>}
            <p className="bo-meta">Modèle de la maison, relu par vous. {phrase.trim() ? '' : 'Écrivez « Ce qui a changé » : la phrase s’y ajoute toute seule.'}</p>
          </>}
        </Zone>
      ) : ferme && issue && (
        <p className="bo-meta">Après le bilan, écrivez-lui avec « Répondre » si besoin (modèle « Hors de notre champ », relu avant l’envoi).</p>
      )}
      <Erreur texte={msg} />
    </Feuille>
  );
}
