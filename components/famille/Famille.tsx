'use client';
import { Avatar, ChoixPhoto } from './Photo';
import { teinteDe } from '@/components/espace/base';
/* Ma famille : foyer, racines, fratrie, demandes de rattachement.
   Données : ma_fiche_famille() ; écritures : ajouter_*, modifier_personne, retirer_personne,
   retirer_du_foyer, demander_rattachement, repondre_rattachement, annuler_rattachement.
   L4 (cas limites) : situation du couple (modifier_lien), « Je quitte ce foyer » avec ses enfants (quitter_foyer),
   « Retirer de mon foyer » (retirer_du_foyer), « Signaler un décès » (signaler_deces : la maison appelle puis confirme).
   Une fiche partagée (autre parent, suivi, inscription) ne s'efface plus : le message de la base le dit.
   famille_proches (28/12) : « Ajouter un proche » (frère, neveu, ancêtre… sans compte, en 3 étapes), « Voir sa fiche »
   (qui l'a remplie, compléter ou corriger, à vérifier), « À vérifier dans votre famille ». Une fiche que je ne gère pas
   mais qui est de ma famille proche s'ouvre dans FicheProche (completer_proche), jamais dans l'ancien formulaire. */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChercherProche, Champ, Fiche, FichePersonne, type Proche, Personne, PICTOS, libParent, phraseDemande, placerParents, QUALITES_COUPLE, QUALITES_ENFANT, RELATIONS_DEMANDE, RolePersonne, TEXTE_PROCHES, Tuiles,
  datesTexte, estMineurDate, initiales, libActivite, manquesPersonne, messageErreur, neeTexte, nomComplet, sbClient,
  decedeTexte,
} from './commun';
import { DejaDansLArbre, PropositionsFusion, useChangementFamille } from './Doublons';
import { AjouterProche, FicheProche, MesDesaccords, type LienProche } from './Proches';

type Editeur = { zone: 'foyer' | 'racines' | 'fratrie'; role: RolePersonne; initial?: Personne | null; pour?: string | null; titre?: string; prefill?: { prenom?: string; nom?: string } } | null;

const INVERSE: Record<string, string> = { parent: 'votre enfant', enfant: 'votre père ou votre mère', conjoint: 'votre conjoint', frere_soeur: 'votre frère ou votre sœur' };
const STATUTS: Record<string, [string, string]> = { en_attente: ['En attente', 'att'], acceptee: ['Confirmée', 'ok'], refusee: ['Refusée', 'err'], annulee: ['Annulée', ''] };

/** `ouvrir` (facultatif) : ouvre directement une fiche — 'pere', 'mere', 'conjoint', 'enfant' ou l'id d'une personne. */
type FeuilleFamille = { t: 'fiche'; id: string; lien?: string } | { t: 'ajout'; depuis?: string | null; nom?: string; lien?: LienProche } | null;

export default function Famille({ profil, ouvrir: aOuvrir, voirFromager }: { profil: Record<string, any>; ouvrir?: string | null; voirFromager?: (p: { id: string; nom: string }) => void }) {
  const sb = sbClient();
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [errChargement, setErrChargement] = useState('');
  const [editeur, setEditeur] = useState<Editeur>(null);
  const [aRetirer, setARetirer] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [deces, setDeces] = useState<{ id: string; date: string; message: string } | null>(null);
  const [quitter, setQuitter] = useState<{ enfants: string[]; qualite: 'separes' | 'divorces' } | null>(null);
  const [feuille, setFeuille] = useState<FeuilleFamille>(null);
  // Les enfants de mon conjoint (même nés d'une autre union) : nos enfants (retours du président, 28/12)
  const [duConjoint, setDuConjoint] = useState<Personne[]>([]);
  const [questionParent, setQuestionParent] = useState<null | '?'>(null);
  const VIDE = { ouvert: false, numero: '', cible: null as Proche | null, relation: '', message: '' };
  const [demande, setDemande] = useState(VIDE);
  const [errDemande, setErrDemande] = useState<Record<string, string>>({});
  const zoneEditeur = useRef<HTMLDivElement>(null);
  const mineur = estMineurDate(profil?.date_naissance);

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('ma_fiche_famille');
    if (error) return setErrChargement(messageErreur(error));
    setErrChargement(''); setFiche(data as Fiche);
    const r = await sb.rpc('enfants_du_conjoint');
    setDuConjoint(r.error ? [] : ((r.data as Personne[]) ?? []));
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  useChangementFamille(charger);
  const dejaOuvert = useRef(false);
  useEffect(() => {
    if (!fiche || !aOuvrir || dejaOuvert.current || estMineurDate(profil?.date_naissance)) return;
    dejaOuvert.current = true;
    const pl = placerParents(fiche.parents);
    const parent = (sx: 'M' | 'F') => (sx === 'M' ? pl.pere : pl.mere);
    type Z = 'foyer' | 'racines' | 'fratrie';
    const trouve: [Personne, RolePersonne, Z][] = [
      ...fiche.parents.map((x) => [x, x.sexe === 'F' ? 'mere' : 'pere', 'racines'] as [Personne, RolePersonne, 'racines']),
      ...fiche.conjoints.map((x) => [x, 'conjoint', 'foyer'] as [Personne, RolePersonne, 'foyer']),
      ...fiche.enfants.map((x) => [x, 'enfant', 'foyer'] as [Personne, RolePersonne, 'foyer']),
      ...fiche.fratrie.map((x) => [x, 'fratrie', 'fratrie'] as [Personne, RolePersonne, 'fratrie']),
    ];
    const t = trouve.find(([x]) => x?.id === aOuvrir);
    if (t) { setEditeur({ zone: t[2], role: t[1], initial: t[0] }); return; }
    if (aOuvrir === 'pere' || aOuvrir === 'mere') {
      const x = parent(aOuvrir === 'pere' ? 'M' : 'F');
      // Vague 5 : un seul formulaire pour AJOUTER un parent (« Ajouter un proche ») ; l'ancien ne sert plus qu'à modifier
      if (x) setEditeur({ zone: 'racines', role: aOuvrir, initial: x });
      else if (!pl.complet) setFeuille({ t: 'ajout', lien: aOuvrir });
    } else if (aOuvrir === 'conjoint' || aOuvrir === 'enfant') setEditeur({ zone: 'foyer', role: aOuvrir });
  }, [fiche, aOuvrir, profil?.date_naissance]);
  useEffect(() => { if (editeur) setTimeout(() => zoneEditeur.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }, [editeur]);

  // Vérification M5 : la réponse « Famara est mon père » est enregistrée (si la fiche est tenue par la famille ; un membre répond lui-même)
  const preciser = (x: Personne, sx: 'F' | 'M') => { if (!x.est_membre) sb.rpc('preciser_sexe', { p_personne: x.id, p_sexe: sx }).then(() => charger(), () => {}); };
  const ouvrir = (e: Editeur) => { setMsg(null); setARetirer(null); setEditeur(e); };
  const fini = async (texte: string) => { setEditeur(null); setMsg({ t: texte, ok: true }); await charger(); };
  const action = async (fn: () => PromiseLike<{ error: any }>, ok: string): Promise<boolean> => {
    setOccupe(true); setMsg(null);
    const { error } = await fn();
    setOccupe(false);
    if (error) { setMsg({ t: messageErreur(error), ok: false }); return false; }
    setARetirer(null); setDeces(null); setQuitter(null); setMsg({ t: ok, ok: true }); await charger();
    return true;
  };

  // fix_proche_5 : si la fiche saisie par le demandeur a entre-temps un compte, la demande est close (« a_refaire ») sans erreur brute
  const confirmerRattachement = async (id: string, de?: string) => {
    let reponse: unknown = null;
    const ok = await action(async () => {
      const r = await sb.rpc('repondre_rattachement', { p_demande: id, p_accepte: true });
      reponse = r.data;
      return r;
    }, 'Lien confirmé. Vos fiches sont maintenant reliées.');
    if (ok && reponse === 'a_refaire') {
      setMsg({ t: `Ce lien n’a pas pu être fait : la fiche que ${de || 'cette personne'} avait saisie a changé entre-temps. La demande est close et ${de || 'cette personne'} est prévenu(e) : il ou elle peut vous en renvoyer une.`, ok: false });
    }
  };

  const envoyerDemande = async () => {
    const e: Record<string, string> = {};
    if (!demande.relation) e.relation = 'Dites-nous qui est cette personne pour vous.';
    if (!demande.cible && !demande.numero.trim()) e.numero = 'Tapez son prénom et son nom, puis touchez la bonne personne dans la liste.';
    else if (!demande.cible && !/^DK-\d{4}-\d{3,5}$/i.test(demande.numero.trim())) e.numero = 'Le numéro ressemble à DK-2027-0042 : il est écrit sur sa carte.';
    setErrDemande(e); if (Object.keys(e).length) return;
    const message = demande.message.trim() || null;
    const bon = await action(() => sb.rpc('demander_rattachement', demande.cible
      ? { p_relation: demande.relation, p_cible: demande.cible.id, p_message: message }
      : { p_relation: demande.relation, p_numero_membre: demande.numero.trim().toUpperCase(), p_message: message }),
      'Demande envoyée. La personne la confirmera depuis son espace.');
    if (bon) setDemande(VIDE); // en cas d'erreur, on garde la saisie
  };

  const exporter = () => {
    if (!fiche) return;
    const blob = new Blob([JSON.stringify(fiche, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ma-famille-dieme-kunda.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  if (errChargement) return <div className="panneau"><p className="erreur" role="alert">{errChargement}</p><button className="btn o sm" onClick={charger}>Réessayer</button></div>;
  if (!fiche) return <p className="muted" aria-live="polite">Chargement de votre famille…</p>;

  // Vague 5 (P17-2, P13-1) : les parents par les liens ; un parent sans sexe renseigné est « Mon parent »
  const pl = placerParents(fiche.parents);
  const { pere, mere } = pl;
  const unions = fiche.conjoints.filter((c) => c.qualite !== 'separes' && c.qualite !== 'divorces');
  const passees = fiche.conjoints.filter((c) => c.qualite === 'separes' || c.qualite === 'divorces');
  const auFoyer = new Set((fiche.foyer?.membres ?? []).map((m) => m.id));
  const recues = fiche.rattachements.recues.filter((r) => r.statut === 'en_attente');
  const envoyees = fiche.rattachements.envoyees.slice(0, 8);
  const moi = fiche.moi;
  // Suis-je parent de cette personne ? (mes enfants, sauf l'enfant de mon conjoint seulement : lien « alliance »)
  const parentDe = (id: string) => fiche.enfants.some((e) => e.id === id && e.qualite !== 'alliance');
  const monNom = moi?.nom ?? profil?.nom ?? '';

  const editeurDe = (zone: string) => editeur && editeur.zone === zone ? (
    <div ref={zoneEditeur}>
      <FichePersonne key={`${editeur.role}-${editeur.initial?.id ?? 'n'}-${editeur.pour ?? ''}`} role={editeur.role} initial={editeur.initial} pour={editeur.pour} titre={editeur.titre}
        conjoints={fiche.conjoints.filter((c) => c.niveau !== 'masque')} aPere={!!pere || pl.neutres.length > 0} aMere={!!mere || pl.neutres.length > 0} nomDefaut={monNom}
        prefill={editeur.prefill} onAnnuler={() => setEditeur(null)}
        onFini={(_, note) => fini(note ?? (editeur.initial ? 'Fiche mise à jour.' : 'C’est enregistré : la famille s’agrandit.'))} />
    </div>) : null;

  const carte = ({ p, role, moiMeme, zone, roleFiche, extra }: { p: Personne; role: string; moiMeme?: boolean; zone: 'foyer' | 'racines' | 'fratrie'; roleFiche?: RolePersonne; extra?: React.ReactNode }) => {
    const masque = p.niveau === 'masque' || p.masque;
    // L'ancien formulaire complet seulement pour les fiches que je gère (niveau « complet ») ;
    // une fiche de ma famille proche que je ne gère pas s'ouvre dans « Voir sa fiche » (completer_proche).
    const modifiable = !moiMeme && !masque && p.niveau === 'complet' && p.modifiable !== false && !p.est_membre;
    const aCompleter = modifiable && !!roleFiche && manquesPersonne(p).length > 0;
    const sous = [role, !masque ? datesTexte(p) : null].filter(Boolean).join(' · ');
    // Une personne = une ligne, comme les contacts du téléphone ; le détail s'ouvre au toucher
    return (
      <details key={p.id} className={`fa-ligne ${moiMeme ? 'moi' : ''} ${p.decede ? 'defunt' : ''}`} ref={(el) => { if (el && aRetirer === p.id) el.open = true; }}>
        <summary>
          <span className="av-t" data-t={teinteDe(p.id)}><Avatar className="fa-initiales" photo={masque ? null : p.photo} initiales={masque ? '·' : initiales(p.prenom, p.nom_usage || p.nom)} /></span>
          <span className="fa-ligne-txt">
            <b className="fa-nom">{masque ? 'Fiche privée' : nomComplet(p) || '—'}{p.decede && <span className="fa-decede"> · {decedeTexte(p)}</span>}{p.est_membre && !moiMeme && <i className="fa-pt-membre" title="Membre inscrit" role="img" aria-label="membre inscrit" />}</b>
            <span className="fa-sous">{sous}</span>
          </span>
          {aCompleter && <i className="fa-point" role="img" aria-label="À compléter" />}
          <i className="fa-chevron" aria-hidden="true">›</i>
        </summary>
        <div className="fa-ligne-corps">
          {!masque && neeTexte(p) && <span className="fa-nee">{neeTexte(p)}</span>}
          {[p.village, p.village2].filter(Boolean).length > 0 && <span className="fa-detail">{[p.village, p.village2].filter(Boolean).join(' · ')}</span>}
          {!masque && !p.decede && (p.activite || p.ville) && <span className="fa-detail">{[p.activite === 'retraite' && p.metier ? `${libActivite(p.activite)} (${p.metier})` : libActivite(p.activite), p.ville].filter(Boolean).join(' · ')}</span>}
          {aCompleter && <span className="fa-detail">À compléter : {manquesPersonne(p).join(', ')}</span>}
          {(p.est_membre && !moiMeme) || (p.visibilite === 'membres' && !moiMeme) || p.mineur ? (
            <div className="puces" style={{ gap: 6 }}>
              {p.est_membre && !moiMeme && <span className="pastille ok">Membre</span>}
              {p.visibilite === 'membres' && !moiMeme && <span className="pastille">Dans le registre</span>}
              {p.mineur && <span className="pastille att">Mineur</span>}
            </div>) : null}
          {extra}
          {modifiable && roleFiche && aRetirer !== p.id && (
            <div className="fa-boutons">
              <button className="btn o sm" onClick={() => ouvrir({ zone, role: roleFiche, initial: p, titre: role })}>Modifier</button>
              <button className="lien" onClick={() => { setEditeur(null); setARetirer(p.id); }}>Retirer</button>
            </div>)}
          {!moiMeme && !masque && p.niveau !== 'mineur' && (
            <div className="fa-carte-gestes">
              <button className="lien" onClick={() => setFeuille({ t: 'fiche', id: p.id, lien: role })}>Voir sa fiche{p.est_membre ? '' : ', qui l’a remplie'}</button>
              {zone === 'fratrie' && !p.est_membre && !mineur && (
                <button className="lien" onClick={() => setFeuille({ t: 'ajout', depuis: p.id, nom: p.prenom ?? '', lien: 'enfant' })}>Ajouter son enfant</button>)}
            </div>)}
          {aRetirer === p.id && (
            <div className="fa-confirmer" role="alertdialog" aria-label="Confirmer le retrait">
              <p>Retirer {p.prenom ?? 'cette personne'} du registre ? Sa fiche et ses liens seront effacés. Une fiche partagée (autre parent, suivi de la maison, inscription) ne s’efface pas : retirez-la plutôt de votre foyer.</p>
              <div className="fa-boutons">
                <button className="btn danger sm" disabled={occupe} onClick={() => action(() => sb.rpc('retirer_personne', { p_id: p.id }), 'La fiche a été retirée.')}>Oui, retirer</button>
                {auFoyer.has(p.id) && <button className="btn o sm" disabled={occupe} onClick={() => action(() => sb.rpc('retirer_du_foyer', { p_personne: p.id }), `${p.prenom ?? 'La personne'} ne fait plus partie de votre foyer. Sa fiche reste au registre.`)}>Retirer de mon foyer seulement</button>}
                <button className="btn o sm" onClick={() => setARetirer(null)}>Non</button>
              </div>
            </div>)}
          {/* Signaler un décès : la famille signale, la maison appelle puis confirme (jamais de déclaration directe) */}
          {!moiMeme && !masque && !p.decede && !mineur && deces?.id !== p.id && (
            <button className="lien fa-lien-discret" onClick={() => { setEditeur(null); setDeces({ id: p.id, date: '', message: '' }); }}>Signaler un décès</button>)}
          {deces?.id === p.id && (
            <div className="fa-confirmer fa-deces" role="group" aria-label={`Signaler le décès de ${p.prenom ?? 'cette personne'}`}>
              <p>Nous partageons votre peine. Dites-nous simplement ce qui s’est passé : la maison vous appelle. Vous n’avez rien d’autre à faire.</p>
              <label className="champ"><span>Date du décès (si vous la connaissez)</span>
                <input className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={deces.date} onChange={(e) => setDeces({ ...deces, date: e.target.value })} /></label>
              <label className="champ"><span>Un mot pour la maison (facultatif)</span>
                <textarea className="input" rows={3} maxLength={500} value={deces.message} onChange={(e) => setDeces({ ...deces, message: e.target.value })} /></label>
              <div className="fa-boutons">
                <button className="btn sm" disabled={occupe} onClick={() => action(() => sb.rpc('signaler_deces', { p_personne: p.id, p_date: deces.date || null, p_message: deces.message.trim() || null }),
                  'C’est transmis. La maison vous appelle très vite.')}>Prévenir la maison</button>
                <button className="btn o sm" onClick={() => setDeces(null)}>Annuler</button>
              </div>
            </div>)}
          {!masque && (moiMeme || (p.modifiable !== false && !p.est_membre)) && !mineur && (
            // Photo d'un mineur : seulement par l'un de ses parents (l'accord de l'autre parent est alors demandé)
            p.mineur && !moiMeme && !parentDe(p.id)
              ? <span className="fa-detail">La photo d’un enfant ne peut être ajoutée que par l’un de ses parents.</span>
              : <ChoixPhoto personneId={p.id} actuelle={p.photo} mineur={!!p.mineur && !moiMeme} quoi={moiMeme ? 'ma photo' : 'une photo'} onFini={() => charger()} />)}
          {moiMeme && <span className="fa-detail">Vos informations se modifient dans « Moi ».</span>}
        </div>
      </details>
    );
  };

  const extraConjoint = (c: Personne) => (<>
              {!mineur && c.lien_id && !c.decede && (
                <label className="champ fa-situation"><span>Situation du couple</span>
                  <select className="input" value={c.qualite ?? 'mariage'} disabled={occupe}
                    onChange={(e) => action(() => sb.rpc('modifier_lien', { p_lien: c.lien_id, p_qualite: e.target.value }), 'Situation du couple mise à jour.')}>
                    {Object.entries(QUALITES_COUPLE).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select></label>)}
              {!mineur && auFoyer.has(c.id) && !c.decede && !quitter && (
                <button className="lien fa-lien-discret" onClick={() => setQuitter({ enfants: fiche.enfants.filter((e) => parentDe(e.id) && auFoyer.has(e.id) && !e.decede).map((e) => e.id), qualite: 'separes' })}>Je quitte ce foyer</button>)}
            </>);

  // Le lien « alliance » (enfant de mon conjoint) n'est jamais affiché : décision du président.
  // Retours du 28/12 : l'enfant de mon conjoint est « notre enfant » (mot réservé à la famille, jamais montré aux autres membres)
  const libEnfant = (e: Personne) => `${e.sexe === 'F' ? 'Fille' : e.sexe === 'M' ? 'Fils' : 'Enfant'}${e.qualite === 'alliance' ? ' · notre enfant' : e.qualite && e.qualite !== 'naissance' && QUALITES_ENFANT[e.qualite] ? ` · ${QUALITES_ENFANT[e.qualite].toLowerCase()}` : ''}`;

  return (
    <div className="fa-famille">
      {msg && <p className={msg.ok ? 'succes' : 'erreur'} role="status" aria-live="polite">{msg.t}</p>}

      {!mineur && <DejaDansLArbre />}
      {!mineur && <PropositionsFusion />}
      {!mineur && <MesDesaccords onOuvrir={(id) => setFeuille({ t: 'fiche', id })} />}
      {!mineur && (
        <button type="button" className="pr-ajout-principal" onClick={() => setFeuille({ t: 'ajout' })}>
          <span className="rond" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg></span>
          <span><b>Ajouter un proche</b><small>Un parent, un grand-parent, un oncle, une tante, un cousin, un frère, une sœur, un neveu… même s’il ne s’inscrira jamais. Le fromager de la famille sera complet.</small></span>
        </button>)}

      {/* ---------- Demandes de rattachement ---------- */}
      {(recues.length > 0 || envoyees.length > 0) && (
        <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-ratt">
          <header><div><h2 id="fa-t-ratt">Demandes de rattachement</h2><p>Un lien entre deux membres n’existe qu’une fois confirmé par les deux.</p></div></header>
          {recues.map((r) => (
            <div className="fa-demande" key={r.id}>
              <p><b>{phraseDemande(r).titre}</b></p>
              <p className="small">{phraseDemande(r).explication}</p>
              {r.message && <p className="small">« {r.message} »</p>}
              <div className="fa-boutons fa-actions">
                <button className="btn sm" disabled={occupe} onClick={() => confirmerRattachement(r.id, r.de)}>Confirmer</button>
                <button className="btn o sm" disabled={occupe} onClick={() => action(() => sb.rpc('repondre_rattachement', { p_demande: r.id, p_accepte: false }), 'Demande refusée.')}>Refuser</button>
              </div>
            </div>))}
          {envoyees.length > 0 && <div className="fa-grille">
            {envoyees.map((r) => (
              <div className="fa-carte" key={r.id}>
                <span className="fa-role">Demande envoyée</span>
                {/* Le nom n'est donné qu'une fois la demande acceptée (fix_proche_3) */}
                <b className="fa-nom">{r.vers || 'En attente de sa réponse'}</b>
                <span className="fa-detail">{RELATIONS_DEMANDE[r.relation] ?? ''}</span>
                <span className={`pastille ${STATUTS[r.statut]?.[1] ?? ''}`} style={{ justifySelf: 'start' }}>{STATUTS[r.statut]?.[0] ?? r.statut}</span>
                {r.statut === 'en_attente' && <button className="lien" style={{ justifySelf: 'start' }} disabled={occupe}
                  onClick={() => action(() => sb.rpc('annuler_rattachement', { p_demande: r.id }), 'Demande annulée.')}>Annuler la demande</button>}
              </div>))}
          </div>}
        </section>)}

      {mineur && (
        <div className="panneau"><p style={{ margin: 0 }}>Votre famille est tenue par votre parent depuis son espace. Si une information est fausse, dites-le-lui, ou écrivez au gouvernement de la maison.</p></div>)}

      {/* ---------- Mon foyer ---------- */}
      <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-foyer">
        <header><div><h2 id="fa-t-foyer">Mon foyer</h2></div></header>
        <div className="fa-liste">
          {moi && carte({ p: moi, role: 'Moi', moiMeme: true, zone: 'foyer' })}
          {unions.map((c) => carte({ p: c, zone: 'foyer', roleFiche: 'conjoint',
            role: `${c.sexe === 'F' ? 'Conjointe' : 'Conjoint'}${c.qualite ? ` · ${QUALITES_COUPLE[c.qualite]?.toLowerCase()}` : ''}`,
            extra: extraConjoint(c) }))}
          {quitter && (
            <div className="fa-confirmer" role="group" aria-label="Quitter ce foyer">
              <p><b>Je quitte ce foyer.</b> Vous créez votre propre foyer. Les enfants que vous emmenez restent aussi visibles de l’autre parent : chacun continue de les voir et de les inscrire.</p>
              {fiche.enfants.filter((e) => parentDe(e.id) && auFoyer.has(e.id) && !e.decede).length > 0 && (
                <fieldset className="ad-fs"><legend className="lab">Vos enfants qui vous suivent</legend>
                  {fiche.enfants.filter((e) => parentDe(e.id) && auFoyer.has(e.id) && !e.decede).map((e) => (
                    <label key={e.id} className="case"><input type="checkbox" checked={quitter.enfants.includes(e.id)}
                      onChange={(ev) => setQuitter({ ...quitter, enfants: ev.target.checked ? [...quitter.enfants, e.id] : quitter.enfants.filter((x) => x !== e.id) })} /><span>{nomComplet(e)}</span></label>))}
                </fieldset>)}
              <div className="puces" role="group" aria-label="Situation">
                {(['separes', 'divorces'] as const).map((q) => <button key={q} type="button" className="puce-choix" aria-pressed={quitter.qualite === q} onClick={() => setQuitter({ ...quitter, qualite: q })}>{QUALITES_COUPLE[q]}</button>)}
              </div>
              <div className="fa-boutons">
                <button className="btn sm" disabled={occupe} onClick={() => action(() => sb.rpc('quitter_foyer', { p_enfants: quitter.enfants, p_qualite: quitter.qualite }), 'C’est fait : vous avez votre propre foyer. Vos enfants restent visibles des deux parents.')}>Confirmer</button>
                <button className="btn o sm" onClick={() => setQuitter(null)}>Annuler</button>
              </div>
            </div>)}
          {fiche.enfants.map((e) => carte({ p: e, zone: 'foyer', roleFiche: 'enfant', role: libEnfant(e),
            extra: auFoyer.has(e.id) && !e.decede ? <span className="fa-detail">Vit au foyer{e.mineur ? ' · couvert par ma carte' : ''}</span> : null }))}
          {/* Vague 5 (P17-1) : l'enfant d'une coépouse n'est pas le mien : « Enfant de Famara et Diarra » ; l'enfant de mon conjoint
              né d'une union passée reste « notre enfant » (décision du 28/12) */}
          {duConjoint.filter((e) => !fiche.enfants.some((x) => x.id === e.id)).map((e) => carte({ p: e, zone: 'foyer',
            role: e.coepouse ? `Enfant de ${[e.parent_prenom, e.autre_parent_prenom].filter(Boolean).join(' et ')}` : `${e.sexe === 'F' ? 'Fille' : e.sexe === 'M' ? 'Fils' : 'Enfant'} · notre enfant` }))}
          {!mineur && <>
            <button className="fa-ajout" onClick={() => ouvrir({ zone: 'foyer', role: 'conjoint' })}>{PICTOS.anneaux}Ajouter mon conjoint</button>
            <button className="fa-ajout" onClick={() => ouvrir({ zone: 'foyer', role: 'enfant' })}>{PICTOS.plus}Ajouter un enfant</button>
          </>}
        </div>
        {editeurDe('foyer')}
      </section>

      {/* Vague 5 (P13-2) : une union passée (séparés, divorcés) n'est pas dans « Mon foyer » */}
      {passees.length > 0 && (
        <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-unions">
          <header><div><h2 id="fa-t-unions">Autres unions</h2><p>Les unions passées restent dans le fromager, hors de votre foyer. Vos enfants communs restent reliés à vous deux.</p></div></header>
          <div className="fa-liste">
            {passees.map((c) => carte({ p: c, zone: 'foyer', roleFiche: 'conjoint',
              role: `${c.sexe === 'F' ? 'Ancienne conjointe' : 'Ancien conjoint'} · ${QUALITES_COUPLE[c.qualite ?? '']?.toLowerCase() ?? 'union passée'}`,
              extra: extraConjoint(c) }))}
          </div>
        </section>)}

      {/* ---------- Mes racines ---------- */}
      <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-racines">
        <header><div><h2 id="fa-t-racines">Mes racines</h2></div></header>
        <div className="fa-liste">
          {/* tous les parents (naissance, adoption, tutelle…) ; « Mon parent » si le sexe n'est pas renseigné */}
          {fiche.parents.map((p) => { const r: 'pere' | 'mere' = p.sexe === 'F' ? 'mere' : 'pere'; const nat = !p.qualite || p.qualite === 'naissance'; return (
            carte({ p, zone: 'racines', roleFiche: r, role: libParent(p),
              extra: <>
                {nat && r === 'mere' && !p.nom && p.niveau !== 'masque' && <span className="fa-detail">Ajoutez son nom de jeune fille : c’est lui qui dit votre côté mère (« Assempoul »).</span>}
                {p.annee_arrivee_france ? <span className="fa-detail">Arrivé{r === 'mere' ? 'e' : ''} en France en {p.annee_arrivee_france}</span> : null}
                {fiche.grands_parents.filter((g) => g.enfant_id === p.id).length > 0 && (
                  <span className="fa-detail">Ses parents : {fiche.grands_parents.filter((g) => g.enfant_id === p.id).map((g) => g.niveau === 'masque' ? 'fiche privée' : `${nomComplet(g)}${g.decede ? ` (${decedeTexte(g)})` : ''}`).join(', ')}</span>)}
                {nat && !mineur && p.modifiable !== false && !p.est_membre && fiche.grands_parents.filter((g) => g.enfant_id === p.id).length < 2 && (
                  <button className="lien" style={{ justifySelf: 'start' }} onClick={() => {
                    const gp = fiche.grands_parents.filter((g) => g.enfant_id === p.id);
                    const role: LienProche = gp.some((g) => g.sexe === 'M') ? 'mere' : 'pere';
                    setFeuille({ t: 'ajout', depuis: p.id, nom: p.prenom ?? '', lien: role });
                  }}>+ Ajouter ses parents (mes grands-parents)</button>)}
              </> })
          ); })}
          {/* Vague 5 (P17-2, P13-1) : on ne propose pas un 2e père à côté d'un parent sans sexe ; on lui demande qui c'est */}
          {!mineur && !pl.complet && (pl.neutres.length === 1 && !pere && !mere
            ? (questionParent === null
              ? <button className="fa-ajout" onClick={() => setQuestionParent('?')}>{PICTOS.racines}Ajouter mon autre parent</button>
              : <div className="fa-confirmer" role="group" aria-label="Votre autre parent">
                  <p>{pl.neutres[0].prenom ? `${pl.neutres[0].prenom} est déjà relié à vous comme parent. Est-ce votre père ou votre mère ?` : 'Votre parent déjà relié est-il votre père ou votre mère ?'} Nous ouvrons ensuite la fiche de l’autre parent.</p>
                  <div className="fa-boutons">
                    <button className="btn o sm" onClick={() => { setQuestionParent(null); preciser(pl.neutres[0], 'M'); setFeuille({ t: 'ajout', lien: 'mere' }); }}>{pl.neutres[0].prenom ? `${pl.neutres[0].prenom} est mon père` : 'C’est mon père'}</button>
                    <button className="btn o sm" onClick={() => { setQuestionParent(null); preciser(pl.neutres[0], 'F'); setFeuille({ t: 'ajout', lien: 'pere' }); }}>{pl.neutres[0].prenom ? `${pl.neutres[0].prenom} est ma mère` : 'C’est ma mère'}</button>
                    <button className="lien" onClick={() => setQuestionParent(null)}>Annuler</button>
                  </div>
                </div>)
            : <>
              {pl.peutAjouterPere && !pl.neutres.length && <button className="fa-ajout" onClick={() => setFeuille({ t: 'ajout', lien: 'pere' })}>{PICTOS.racines}Ajouter mon père</button>}
              {pl.peutAjouterMere && !pl.neutres.length && <button className="fa-ajout" onClick={() => setFeuille({ t: 'ajout', lien: 'mere' })}>{PICTOS.racines}Ajouter ma mère</button>}
            </>)}
        </div>
        {editeurDe('racines')}
        <p className="fa-note">{PICTOS.lettre}<span>{TEXTE_PROCHES}</span></p>
      </section>

      {/* ---------- Frères et sœurs ---------- */}
      <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-fratrie">
        <header><div><h2 id="fa-t-fratrie">Mes frères et sœurs</h2>{!pl.aUnParent && <p>Renseignez d’abord votre père ou votre mère.</p>}</div></header>
        <div className="fa-liste">
          {fiche.fratrie.map((s) => carte({ p: s, zone: 'fratrie', roleFiche: 'fratrie',
            role: `${s.sexe === 'F' ? (s.demi ? 'Demi-sœur' : 'Sœur') : s.sexe === 'M' ? (s.demi ? 'Demi-frère' : 'Frère') : s.demi ? 'Demi-frère ou demi-sœur' : 'Frère ou sœur'}${s.demi && s.par ? ` (par ${s.par})` : ''}` }))}
          {!mineur && pl.aUnParent && <button className="fa-ajout" onClick={() => pl.neutres.length
            // parent sans sexe : la feuille « Ajouter un proche » nomme les parents (« Famara »), sans « même père / même mère »
            ? setFeuille({ t: 'ajout' }) : ouvrir({ zone: 'fratrie', role: 'fratrie' })}>{PICTOS.plus}Ajouter un frère ou une sœur</button>}
        </div>
        {editeurDe('fratrie')}
      </section>

      {/* ---------- Relier ma fiche à un autre membre ---------- */}
      {!mineur && (
        <section className="fa-section" style={{ padding: 0 }} aria-labelledby="fa-t-relier">
          <header><div><h2 id="fa-t-relier">Relier ma fiche à un membre</h2><p>Votre père, votre sœur ou votre conjoint a déjà sa carte ? Reliez vos deux fiches.</p></div></header>
          {!demande.ouvert ? <button className="btn o" style={{ justifySelf: 'start' }} onClick={() => setDemande({ ...demande, ouvert: true })}>{PICTOS.lien}Demander un rattachement</button> : (
            <div className="panneau fa-fiche">
              <Champ id="fa-ratt-rel" label="Cette personne est" erreur={errDemande.relation}>
                <Tuiles petites label="Relation" valeur={demande.relation} onChange={(v) => { setDemande({ ...demande, relation: v }); setErrDemande((e) => ({ ...e, relation: '' })); }}
                  options={Object.entries(RELATIONS_DEMANDE).map(([v, t]) => ({ v, t }))} />
              </Champ>
              <ChercherProche valeur={{ cible: demande.cible, numero: demande.numero }} erreur={errDemande.numero}
                onChange={(v) => { setDemande({ ...demande, cible: v.cible, numero: v.numero }); setErrDemande((e) => ({ ...e, numero: '' })); }}
                libellePasInscrit={demande.relation ? 'L’ajouter moi-même' : 'Choisissez d’abord qui c’est, puis ajoutez-le'}
                onPasInscrit={(saisie) => {
                  if (!demande.relation) { setErrDemande((e) => ({ ...e, relation: 'Dites-nous d’abord qui est cette personne pour vous : nous ouvrons la bonne fiche.' })); return; }
                  const [pr, ...rest] = saisie.split(/\s+/);
                  const prefill = { prenom: pr ?? '', nom: rest.join(' ') };
                  const r = demande.relation;
                  const e: Editeur = r === 'conjoint' ? { zone: 'foyer', role: 'conjoint', prefill }
                    : r === 'enfant' ? { zone: 'foyer', role: 'enfant', prefill }
                    : r === 'frere_soeur' && (pere || mere) ? { zone: 'fratrie', role: 'fratrie', prefill }
                    : { zone: 'racines', role: !pere ? 'pere' : !mere ? 'mere' : 'pere', prefill };
                  if (r === 'parent' && pl.complet) { setErrDemande((x) => ({ ...x, numero: 'Votre père et votre mère sont déjà dans vos racines : modifiez leur fiche dans « Mes racines ».' })); return; }
                  setDemande(VIDE); setErrDemande({}); ouvrir(e);
                }} />
              <Champ label={`Un mot pour ${demande.cible ? 'cette personne' : 'accompagner la demande'}`} facultatif>
                <textarea className="input" maxLength={300} value={demande.message} onChange={(e) => setDemande({ ...demande, message: e.target.value })} placeholder="Par exemple : « C’est Awa, ta fille aînée »" />
              </Champ>
              <div className="fa-actions">
                <button className="btn" disabled={occupe} onClick={envoyerDemande}>{occupe ? 'Envoi…' : 'Envoyer la demande'}</button>
                <button className="lien" onClick={() => { setDemande(VIDE); setErrDemande({}); }}>Annuler</button>
              </div>
            </div>)}
        </section>)}

      {feuille?.t === 'fiche' && <FicheProche id={feuille.id} lien={feuille.lien} onFermer={() => { setFeuille(null); charger(); }} onVoirFromager={voirFromager} />}
      {feuille?.t === 'ajout' && <AjouterProche depuis={feuille.depuis ?? null} nomDepuis={feuille.nom} lien={feuille.lien} onFini={() => charger()} onFermer={() => { setFeuille(null); charger(); }} />}

      <div className="fa-actions">
        <button className="btn o sm" onClick={exporter}>Télécharger mes données famille</button>
        <a className="lien" href="/bienvenue?etape=foyer">Compléter ma fiche pas à pas</a>
      </div>
    </div>
  );
}
