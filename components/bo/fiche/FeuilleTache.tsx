'use client';
// Les petites feuilles de la fiche : une tâche d'accompagnement (C'est fait, changer la date, lancer un « si besoin », retirer),
// ajouter une explication / un point de suivi / une mobilisation / un rendez-vous, valider le plan proposé, confier la demande,
// et la liste « Autre chose » (téléphone). Toujours en mots simples, avec ce qui se passe ensuite.
import { useEffect, useMemo, useState } from 'react';
import type { Accompagnement, NouvelAccompagnement, ResultatTache, TypeAccompagnement, Uuid } from '@/lib/bo/types';
import { ajouterAccompagnement, annulerAccompagnement, confierDemande, faireAccompagnement, modifierAccompagnement, validerPlan } from '@/lib/bo/api';
import { typeDeTache } from '@/lib/bo/couleurs';
import { DUREES_POINTAGE, RESULTATS_TACHE, TYPES_ACCOMPAGNEMENT } from '@/lib/bo/lexique';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import Etiquette from '@/components/bo/commun/Etiquette';
import { QuiFait } from '@/components/bo/commun/Avatar';
import { useFiche } from './contexte';
import { Erreur, Interrupteur, JourHeure, Pilules, TexteDictee, Zone } from './champs';
import { detailTache, statutTache, titreTache } from './Accompagnement';
import type { ActionMenu } from './EnTeteFiche';
import { erreur, estNuit, heureMots, isoParis, jourMots, jourOuvre, jourParis, quandMots } from './outils';

const RESULTATS_COURANTS: ResultatTache[] = ['fait', 'en_attente', 'injoignable', 'personne_refuse', 'sans_objet'];

export function trouverTache(f: { besoins: { accompagnement: Accompagnement[] }[]; hors_besoin: Accompagnement[] }, id: string) {
  return f.besoins.flatMap((b) => b.accompagnement).concat(f.hors_besoin).find((a) => a.id === id) ?? null;
}

export function FeuilleTache({ tacheId, fermer }: { tacheId: Uuid; fermer: () => void }) {
  const { sb, fiche, recharger, montrer, ouvrir, prenom, ouverte } = useFiche();
  const a = trouverTache(fiche, tacheId);
  const [mode, setMode] = useState<'voir' | 'fait' | 'date'>('voir');
  const [resultat, setResultat] = useState<ResultatTache>('fait');
  const [compte, setCompte] = useState('');
  const [duree, setDuree] = useState<number | null>(null);
  const [jour, setJour] = useState(jourOuvre(2));
  const [heure, setHeure] = useState('18:00');
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  if (!a) return <Feuille titre="Tâche" ouverte fermer={fermer}><p>Cette tâche n’existe plus.</p></Feuille>;
  const t = typeDeTache(a.type);
  const st = statutTache(a);
  const finie = a.etat === 'fait' || a.etat === 'annule';
  const enAttente = a.etat === 'propose' || a.etat === 'si_besoin';

  const agir = async (f: () => Promise<{ error: { message: string; code?: string; hint?: string } | null }>, ok: string) => {
    setEnCours(true); setMsg('');
    const r = await f();
    setEnCours(false);
    if (r.error) { setMsg(r.error.hint === 'dk_accord_manquant' ? 'Notez d’abord l’accord de la famille pour en parler à un autre pôle (au prochain point de suivi, ou dans « Passer le relais »).' : erreur(r.error)); return; }
    await recharger(); montrer(ok); fermer();
  };
  const iso = isoParis(jour, Number(heure.slice(0, 2)), Number(heure.slice(3)));

  let pied: React.ReactNode = <button type="button" className="bo-btn contour" onClick={fermer}>Fermer</button>;
  if (ouverte && !finie && mode === 'voir') {
    if (a.type === 'point_suivi' || a.type === 'appel') pied = [<button key="d" type="button" className="bo-btn contour" onClick={() => setMode('date')}>Changer la date</button>,
      <button key="p" type="button" className="bo-btn" onClick={() => ouvrir(`point/${a.id}`)}><Icone n="tel" />Faire le point</button>];
    else if (enAttente) pied = [<button key="r" type="button" className="bo-btn contour" disabled={enCours} onClick={() => agir(() => annulerAccompagnement(sb, a.id), 'Tâche retirée du plan.')}>Retirer</button>,
      <button key="l" type="button" className="bo-btn" disabled={enCours} onClick={() => agir(() => modifierAccompagnement(sb, a.id, { activer: true }), a.type === 'relais' ? `Relais envoyé au pôle ${a.pole_relais_nom ?? a.pole_relais}.` : 'Tâche lancée : elle est dans votre journée.')}>
        <Icone n="coche" />{a.type === 'relais' ? 'Envoyer le relais' : 'Lancer'}</button>];
    else if (a.type === 'orienter') pied = [<button key="f" type="button" className="bo-btn contour" onClick={() => setMode('fait')}>C’est fait</button>,
      <button key="o" type="button" className="bo-btn" onClick={() => ouvrir(`orienter/${a.besoin_id ?? '-'}/${a.id}`)}><Icone n="lien-ext" />Orienter maintenant</button>];
    else if (a.type === 'expliquer') pied = [<button key="f" type="button" className="bo-btn contour" onClick={() => setMode('fait')}>C’est fait</button>,
      <button key="e" type="button" className="bo-btn" onClick={() => ouvrir('repondre')}><Icone n="envoyer" />L’envoyer avec un message</button>];
    else if (a.type === 'relais') pied = <button type="button" className="bo-btn contour" onClick={fermer}>Fermer</button>;
    else pied = [<button key="d" type="button" className="bo-btn contour" onClick={() => setMode('date')}>Changer la date</button>,
      <button key="f" type="button" className="bo-btn" onClick={() => setMode('fait')}><Icone n="coche" />C’est fait</button>];
  }
  if (mode === 'fait') pied = [<button key="a" type="button" className="bo-btn contour" onClick={() => setMode('voir')}>Retour</button>,
    <button key="b" type="button" className="bo-btn" disabled={enCours} onClick={() => agir(() => faireAccompagnement(sb, a.id, { resultat, compte_rendu: compte.trim() || undefined, duree_min: duree ?? undefined }), 'C’est noté.')}><Icone n="coche" />Enregistrer</button>];
  if (mode === 'date') pied = [<button key="a" type="button" className="bo-btn contour" onClick={() => setMode('voir')}>Retour</button>,
    <button key="b" type="button" className="bo-btn" disabled={enCours} onClick={() => {
      if ((a.type === 'point_suivi' || a.type === 'appel' || a.type === 'rdv') && estNuit(iso) && !(fiche.demande.deuil || fiche.demande.urgente)) { setMsg('Jamais entre 21 h et 8 h, sauf deuil et urgence.'); return; }
      void agir(() => modifierAccompagnement(sb, a.id, { echeance: iso }), `Date changée : ${jourMots(iso)}, ${heureMots(iso)}.`);
    }}>Enregistrer</button>];

  return (
    <Feuille titre={titreTache(a)} ouverte fermer={fermer} sousTitre={<Etiquette type={t} mot={a.type === 'appel' ? 'Appel' : a.type === 'deplacement' ? 'Déplacement' : undefined} />} pied={pied}>
      <div className="fd-zone">
        <p className="fd-tache-detail">{detailTache(a)}</p>
        <p><span className={`fd-etq ${st.classe}`}>{st.mot}</span></p>
        {a.condition && <p className="mil-t">{a.condition}</p>}
        {a.libelle_famille && <p className="bo-meta">{a.visible_famille ? `${prenom} voit dans son espace : « ${a.libelle_famille} »` : `Pas visible de ${prenom}.`}</p>}
        {a.responsable && <p><QuiFait cle={a.responsable.id} prenom={a.responsable.prenom}>{a.responsable.prenom} s’en charge</QuiFait></p>}
        {a.exceptionnel_motif && <p className="bo-meta">Exceptionnel : {a.exceptionnel_motif}</p>}
        {a.type === 'relais' && !finie && <p className="bo-meta">Le pôle {a.pole_relais_nom ?? a.pole_relais} répond depuis sa journée : « Accepter », « Pas possible », puis sa réponse. Vous êtes prévenu.</p>}
        {a.type === 'orienter' && !finie && <p className="bo-meta">Pour l’envoyer avec la carte « À montrer au guichet » : « Orienter vers l’extérieur ».</p>}
      </div>
      {mode === 'fait' && <>
        <Zone titre="Résultat" id="ft-res">
          <Pilules etiquette="Résultat" valeur={resultat} changer={setResultat} choix={RESULTATS_COURANTS.map((r) => ({ v: r, mot: RESULTATS_TACHE[r] }))} />
        </Zone>
        <Zone titre="Temps passé" aide="facultatif" id="ft-duree">
          <Pilules etiquette="Temps passé" valeur={duree == null ? null : String(duree)} changer={(v) => setDuree((d) => (d === Number(v) ? null : Number(v)))}
            choix={DUREES_POINTAGE.slice(0, 4).map(([m, l]) => ({ v: String(m), mot: l }))} />
          {duree != null && duree > 60 && <p className="bo-meta">Au-delà d’une heure pour une seule tâche, votre temps attend une validation.</p>}
        </Zone>
        <Zone titre="En une phrase" aide="facultatif" id="ft-cr">
          <TexteDictee etiquette="Compte rendu" valeur={compte} changer={setCompte} max={1000} lignes={2} placeholder="Ce qui s’est passé, en faits." />
        </Zone>
      </>}
      {mode === 'date' && <Zone titre="Nouvelle date" id="ft-date"><JourHeure etiquette="Nouvelle date" jour={jour} heure={heure} min={jourParis(0)} changer={(j, h) => { setJour(j); setHeure(h); }} /></Zone>}
      <Erreur texte={msg} />
    </Feuille>
  );
}

type TypeAjout = 'expliquer' | 'point_suivi' | 'mobiliser' | 'rdv';
const TITRES_AJOUT: Record<TypeAjout, string> = { expliquer: 'Ajouter une explication', point_suivi: 'Ajouter un point de suivi', mobiliser: 'Ajouter une mobilisation', rdv: 'Ajouter un rendez-vous' };
const SUGGESTIONS: Record<TypeAjout, string[]> = {
  expliquer: ['Lui envoyer la fiche', 'Lui envoyer le guide', 'Lui expliquer la marche à suivre au téléphone'],
  point_suivi: ['Avez-vous pu avancer ?', 'Avez-vous déposé le dossier ?', 'Avez-vous eu une réponse ?'],
  mobiliser: ['Prévenir les anciens', 'Trouver un accompagnant', 'Ouvrir une liste par nom de famille'],
  rdv: ['Rendez-vous à la permanence', 'Rendez-vous avec l’avocate de la maison'],
};

export function FeuilleAjout({ type: depart, besoinId, fermer }: { type: TypeAjout; besoinId?: Uuid | null; fermer: () => void }) {
  const { sb, id, fiche, recharger, montrer, prenom, ouvrir } = useFiche();
  const [type, setType] = useState<TypeAjout>(depart);
  const [besoin, setBesoin] = useState<string | null>(besoinId ?? fiche.besoins[0]?.id ?? null);
  const [libelle, setLibelle] = useState('');
  const [famille, setFamille] = useState('');
  const [visible, setVisible] = useState(type !== 'mobiliser');
  const [quand, setQuand] = useState<'1' | '7' | '14' | 'autre'>(type === 'point_suivi' ? '7' : '1');
  const [jour, setJour] = useState(jourOuvre(3));
  const [heure, setHeure] = useState('18:00');
  const [lieu, setLieu] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { setVisible(type !== 'mobiliser'); setQuand(type === 'point_suivi' ? '7' : '1'); setLibelle(''); }, [type]);
  const iso = quand === 'autre' ? isoParis(jour, Number(heure.slice(0, 2)), Number(heure.slice(3))) : isoParis(jourOuvre(Number(quand)), 18);

  const ajouter = async () => {
    setMsg('');
    if (!libelle.trim()) { setMsg(type === 'point_suivi' ? 'Écrivez la question à lui poser.' : 'Dites en quelques mots ce qu’on fait.'); return; }
    if ((type === 'point_suivi' || type === 'rdv') && estNuit(iso) && !(fiche.demande.deuil || fiche.demande.urgente)) { setMsg('Jamais entre 21 h et 8 h, sauf deuil et urgence.'); return; }
    const p: NouvelAccompagnement = type === 'point_suivi'
      ? { type, libelle: `Faire le point avec ${prenom}`, question: libelle.trim(), besoin_id: besoin ?? undefined, echeance: iso, visible_famille: visible, libelle_famille: visible ? 'Nous faisons le point avec vous' : undefined }
      : { type, libelle: libelle.trim(), besoin_id: besoin ?? undefined, echeance: iso, visible_famille: visible, libelle_famille: visible ? (famille.trim() || libelle.trim()) : undefined,
          ...(type === 'rdv' ? { rdv_le: iso, lieu: lieu.trim() || undefined } : {}) };
    setEnCours(true);
    const r = await ajouterAccompagnement(sb, id, p);
    setEnCours(false);
    if (r.error) { setMsg(erreur(r.error)); return; }
    await recharger();
    montrer(`Ajouté. Vous le retrouvez dans votre journée ${quandMots(iso)}.`);
    fermer();
  };
  return (
    <Feuille titre={TITRES_AJOUT[type]} ouverte fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>, <button key="b" type="button" className="bo-btn" disabled={enCours} onClick={ajouter}><Icone n="plus" />Ajouter</button>]}>
      <Zone titre="Quoi" id="fa-type">
        {/* qui_fait_quoi : un point de suivi ou un rendez-vous se PLANIFIE (jour et heure, façon, visible de la famille) */}
        <Pilules etiquette="Quoi" valeur={type} changer={(t) => (t === 'point_suivi' || t === 'rdv' ? ouvrir('planifier') : setType(t))}
          choix={(['expliquer', 'mobiliser', 'rdv'] as TypeAjout[]).map((t) => ({ v: t, mot: t === 'rdv' ? 'Un appel, un rendez-vous' : TYPES_ACCOMPAGNEMENT[t as TypeAccompagnement], icone: t === 'rdv' ? 'calendrier' : undefined }))} />
      </Zone>
      {fiche.besoins.length > 0 && (
        <Zone titre="Pour quel besoin" id="fa-besoin">
          <Pilules etiquette="Pour quel besoin" valeur={besoin} changer={setBesoin} choix={fiche.besoins.map((b) => ({ v: b.id, mot: b.libelle }))} />
        </Zone>
      )}
      <Zone titre={type === 'point_suivi' ? 'La question à lui poser' : 'Ce qu’on fait'} id="fa-quoi">
        <div className="fd-pilules" role="group" aria-label="Suggestions">
          {SUGGESTIONS[type].map((s) => <button key={s} type="button" className="fd-pil" aria-pressed={libelle === s} onClick={() => setLibelle(s)}>{libelle === s && <Icone n="coche" />}{s}</button>)}
        </div>
        <label className="fd-ligne-champ bloc"><span className="bo-sr">En quelques mots</span>
          <input className="fd-input" maxLength={200} value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Ou écrivez-le en quelques mots" /></label>
        {type === 'rdv' && <label className="fd-ligne-champ bloc"><span>Où <span className="bo-meta">la ville ou le lieu, jamais une adresse privée</span></span>
          <input className="fd-input" maxLength={120} value={lieu} onChange={(e) => setLieu(e.target.value)} /></label>}
      </Zone>
      <Zone titre="Pour quand" id="fa-quand">
        <Pilules etiquette="Pour quand" valeur={quand} changer={setQuand}
          choix={[{ v: '1', mot: 'Demain' }, { v: '7', mot: 'Dans 1 semaine' }, { v: '14', mot: 'Dans 2 semaines' }, { v: 'autre', mot: 'Autre', icone: 'calendrier' }] as { v: '1' | '7' | '14' | 'autre'; mot: string; icone?: string }[]} />
        {quand === 'autre' && <JourHeure etiquette="Pour quand" jour={jour} heure={heure} min={jourParis(0)} changer={(j, h) => { setJour(j); setHeure(h); }} />}
      </Zone>
      <Zone>
        <Interrupteur on={visible} changer={setVisible} etiquette={`${prenom} le voit dans son espace`}>{prenom} le voit dans son espace</Interrupteur>
        {visible && type !== 'point_suivi' && <label className="fd-ligne-champ bloc"><span>Ce que {prenom} lit <span className="bo-meta">facultatif</span></span>
          <input className="fd-input" maxLength={200} value={famille} onChange={(e) => setFamille(e.target.value)} placeholder="Par exemple : la fiche pour la mairie" /></label>}
      </Zone>
      <Erreur texte={msg} />
    </Feuille>
  );
}

export function FeuillePlan({ fermer }: { fermer: () => void }) {
  const { sb, id, fiche, recharger, montrer } = useFiche();
  const toutes = useMemo(() => fiche.besoins.flatMap((b) => b.accompagnement.map((a) => ({ a, b: b.libelle }))).filter((x) => x.a.etat === 'propose' || x.a.etat === 'si_besoin'), [fiche.besoins]);
  const [garder, setGarder] = useState<Record<Uuid, boolean>>(() => Object.fromEntries(toutes.map((x) => [x.a.id, x.a.etat === 'propose'])));
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  const valider = async () => {
    setEnCours(true); setMsg('');
    const g = toutes.filter((x) => garder[x.a.id]).map((x) => x.a.id);
    const ret = toutes.filter((x) => !garder[x.a.id] && x.a.etat === 'propose').map((x) => x.a.id);
    const r = await validerPlan(sb, id, g, ret);
    setEnCours(false);
    if (r.error) { setMsg(erreur(r.error)); return; }
    await recharger();
    const attente = toutes.filter((x) => garder[x.a.id] && x.a.type === 'relais').length > 0 && !fiche.pastilles.partage_poles;
    montrer(`Plan validé : ${r.data ?? g.length} tâche${(r.data ?? 0) > 1 ? 's' : ''} dans votre journée.${attente ? ' Les relais attendent son accord.' : ''}`);
    fermer();
  };
  return (
    <Feuille titre="Valider le plan" ouverte fermer={fermer} sousTitre="Ce que la maison propose pour l’accompagner. Gardez ce qui sert ; les « si besoin » restent de côté tant que vous ne les cochez pas."
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>, <button key="b" type="button" className="bo-btn" disabled={enCours} onClick={valider}><Icone n="coche" />Valider le plan</button>]}>
      {!fiche.pastilles.partage_poles && toutes.some((x) => x.a.type === 'relais') && <p className="fd-note mil"><Icone n="alerte" />Les relais vers un autre pôle partiront seulement avec son accord : demandez-le au premier point de suivi.</p>}
      <ul className="fd-plan">
        {toutes.map(({ a, b }) => (
          <li key={a.id}>
            <label className="fd-coche">
              <input type="checkbox" checked={!!garder[a.id]} onChange={(e) => setGarder((s) => ({ ...s, [a.id]: e.target.checked }))} />
              <span><Etiquette type={typeDeTache(a.type)} /><b>{titreTache(a)}</b><span className="bo-meta">{b}{a.condition ? ` · ${a.condition}` : ''}{a.etat === 'si_besoin' ? ' · si besoin' : ''}</span></span>
            </label>
          </li>
        ))}
      </ul>
      <Erreur texte={msg} />
    </Feuille>
  );
}

export function FeuilleConfier({ fermer }: { fermer: () => void }) {
  const { sb, id, fiche, recharger, montrer } = useFiche();
  const [membres, setMembres] = useState<{ id: string; prenom: string; nom: string | null; fonction: string }[] | null>(null);
  const [choix, setChoix] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    void (async () => {
      const { data } = await sb.from('pole_membres').select('profil_id, fonction').eq('pole_id', fiche.demande.pole_id);
      const ids = ((data ?? []) as { profil_id: string; fonction: string }[]).filter((m) => m.fonction !== 'jeune_releve');
      if (!ids.length) { setMembres([]); return; }
      // La table profils n'est lisible que pour son propre compte : on passe par noms_profils() (prénom, nom seulement).
      const { data: pr } = await sb.rpc('noms_profils', { p_ids: ids.map((m) => m.profil_id) });
      setMembres(ids.map((m) => { const p = ((pr ?? []) as { id: string; prenom: string; nom: string | null }[]).find((x) => x.id === m.profil_id);
        return { id: m.profil_id, prenom: p?.prenom ?? 'Un membre', nom: p?.nom ?? null, fonction: m.fonction }; }));
    })();
  }, [sb, fiche.demande.pole_id]);
  const confier = async () => {
    if (!choix) { setMsg('Choisissez la personne.'); return; }
    setEnCours(true);
    const r = await confierDemande(sb, id, choix);
    setEnCours(false);
    if (r.error) { setMsg(erreur(r.error)); return; }
    await recharger();
    montrer(`Demande confiée à ${membres?.find((m) => m.id === choix)?.prenom}. Elle la retrouve dans sa journée.`);
    fermer();
  };
  return (
    <Feuille titre="Confier à…" ouverte fermer={fermer} sousTitre={`Un membre du pôle ${fiche.demande.pole_nom}. Le plan proposé lui est attribué.`}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>, <button key="b" type="button" className="bo-btn" disabled={enCours || !choix} onClick={confier}>Confier</button>]}>
      {membres === null ? <p className="bo-meta">Chargement…</p> : !membres.length ? <p>Personne dans ce pôle pour l’instant.</p> : (
        <ul className="fd-choix-liste">{membres.map((m) => (
          <li key={m.id}><button type="button" aria-pressed={choix === m.id} onClick={() => setChoix(m.id)}>
            <QuiFait cle={m.id} prenom={m.prenom} nom={m.nom} taille="s">{m.prenom}{m.nom ? ` ${m.nom}` : ''}</QuiFait>
            {fiche.prochaine.suivie_par?.id === m.id && <span className="bo-meta">la suit déjà</span>}{choix === m.id && <Icone n="coche" />}</button></li>
        ))}</ul>
      )}
      <Erreur texte={msg} />
    </Feuille>
  );
}

/** « Autre chose » sur téléphone, ou « Quelle aide ? » pour une démarche bloquée : une liste de gestes, un toucher chacun. */
export function FeuilleChoix({ titre, sousTitre, actions, fermer }: { titre: string; sousTitre?: string; actions: ActionMenu[]; fermer: () => void }) {
  return (
    <Feuille titre={titre} sousTitre={sousTitre} ouverte fermer={fermer}>
      <ul className="fd-choix-liste">
        {actions.map((a) => (
          <li key={a.cle}><button type="button" className={a.danger ? 'riz' : ''} onClick={a.faire}><Icone n={a.icone} /><span className="txt">{a.mot}{a.aide && <small>{a.aide}</small>}</span><Icone n="chevron" className="chev" /></button></li>
        ))}
      </ul>
    </Feuille>
  );
}
