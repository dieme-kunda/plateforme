'use client';
// « Diffusion » : les vraies tâches du pôle Communication (décision du président, 28/12). Dans Activités et annonces (#diffusion) et,
// pour les membres du pôle, dans Ma journée. Une carte = une chose, une action, code couleur « mobiliser » (prune + icône + mot) :
//  - bonnes nouvelles relues à publier, annonces écrites à relire et publier ;
//  - avis de décès validés en attente de diffusion (l'accompagnant diffuse), avis diffusés à relayer (seulement si la famille a accepté le site) ;
//  - « À la une » vide ou qui arrive à sa date de fin ;
//  - nouvelles et activités sans visuel ou sans texte (vraie photo, affiche validée, sinon visuel de marque : jamais d'illustration fabriquée) ;
//  - messages aux membres à préparer (annonce, une semaine avant, la veille ; ex. le forum du 17 janvier) : la Communication propose,
//    le bureau relit et envoie (ecrire_aux_membres : les heures calmes 21 h – 8 h sont celles de l'envoi) ;
//  - contenus à trier.
// Plus le calendrier de diffusion de la semaine. Base : accueil_fil.sql (taches_communication, diffusion_*). Sans la base : rien.
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { messageBase } from '@/lib/bo/api';
import { CarteAction, EnTetePage, Feuille, Icone, useBandeau, type ActionCarte } from '@/components/bo/commun';
import { ouvrirConversation } from '@/components/admin/dossier/ecrire';
import { toast } from '@/components/Toast';
import { deposerPhoto } from '@/components/activites/commun';
import { oublierFil } from '@/lib/fil/lire';
import { rechargerDiffusion, useDiffusion, type Brouillon, type CarteDiffusion, type ContenuDiffusion, type Diffusion as TDiffusion } from './donnees';
import { ApercuNotif, BoutonEssai, ChoixMoment, MOMENT_DEPART, SuiviEnvois, confirmerEnvoi, phraseNb, programmer, rechargerSuivi, useCompteur, type Moment } from '@/components/bo/envoi/Envoi';
import ImpactContenus from '@/components/bo/envoi/Impact';
import './diffusion.css';

export const ACCROCHE = false;

const CIBLES: Record<string, string> = { tous: 'Tous les membres', carte_active: 'Les porteurs de la carte', activite: 'Les inscrits à l’activité', nouveaux: 'Les nouveaux membres', bureau: 'Le bureau' };

async function marquer(cle: string, comment: 'fait' | 'copie' | 'plus_tard') {
  const { error } = await createClient().rpc('diffusion_marquer', { p_cle: cle, p_comment: comment });
  if (error) { toast(messageBase(error), { type: 'err' }); return false; }
  await rechargerDiffusion();
  return true;
}

/** Les cartes (numérotées à partir de `depart`), avec leur feuille de message. Utilisé par l'écran et par Ma journée. */
export function CartesDiffusion({ cartes, peutEnvoyer, depart = 0 }: { cartes: CarteDiffusion[]; peutEnvoyer: boolean; depart?: number }) {
  const { montrer } = useBandeau();
  const [msg, setMsg] = useState<{ carte: CarteDiffusion; b: Brouillon; id?: string } | null>(null);
  const [cont, setCont] = useState<{ carte: CarteDiffusion; c: ContenuDiffusion; publier: boolean } | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const agir = async (c: CarteDiffusion, f: () => Promise<unknown>) => { setOccupe(c.cle); try { await f(); } finally { setOccupe(null); } };

  const action = (c: CarteDiffusion): ActionCarte => {
    const a = c.action; const desactivee = occupe === c.cle;
    if (a.vers) return { mot: a.mot, href: a.vers, icone: 'chevron' };
    if (a.copier) return { mot: a.mot, icone: 'copier', desactivee, onClick: () => agir(c, async () => {
      try { await navigator.clipboard.writeText(c.copie ?? ''); } catch { toast('La copie n’a pas marché : sélectionnez le texte à la main.', { type: 'err' }); return; }
      if (await marquer(c.cle, 'copie')) montrer('Texte copié. Collez-le dans les groupes de la famille.');
    }) };
    if (a.conversation) return { mot: a.mot, icone: 'bulle', desactivee, onClick: () => agir(c, async () => {
      const r = await ouvrirConversation(createClient(), a.conversation!); if (!r.ok) toast(r.erreur, { type: 'err' });
    }) };
    if (a.preparer && c.brouillon) return { mot: a.mot, icone: 'crayon', onClick: () => setMsg({ carte: c, b: c.brouillon! }) };
    if (a.publier && c.contenu) return { mot: a.mot, icone: 'annonce', onClick: () => setCont({ carte: c, c: c.contenu!, publier: true }) };
    if (a.habiller && c.contenu) return { mot: a.mot, icone: 'photo', onClick: () => setCont({ carte: c, c: c.contenu!, publier: false }) };
    if (a.envoyer && c.message) return { mot: a.mot, icone: 'envoyer', principale: true, onClick: () => setMsg({ carte: c, b: c.message!, id: c.message!.id }) };
    return { mot: a.mot, icone: 'coche', desactivee, onClick: () => agir(c, async () => { if (await marquer(c.cle, 'fait')) montrer('C’est noté.'); }) };
  };
  const secondaire = (c: CarteDiffusion): ActionCarte | undefined => {
    if (c.genre === 'message_propose') return { mot: 'Ne pas envoyer', onClick: () => agir(c, async () => {
      const { error } = await createClient().rpc('diffusion_abandonner_message', { p_id: c.message!.id });
      if (error) toast(messageBase(error), { type: 'err' }); else { await rechargerDiffusion(); montrer('Message abandonné.'); }
    }) };
    if (c.genre === 'bonne_nouvelle_a_publier' || c.genre === 'a_trier' || c.genre === 'sans_visuel_reste') return undefined;
    if (c.genre === 'deuil_a_diffuser') return { mot: 'C’est fait', onClick: () => agir(c, () => marquer(c.cle, 'fait')) };
    if (c.genre === 'message_a_preparer') return { mot: 'Pas besoin', onClick: () => agir(c, () => marquer(c.cle, 'fait')) };
    return { mot: 'Plus tard', onClick: () => agir(c, async () => { if (await marquer(c.cle, 'plus_tard')) montrer('La carte revient demain.'); }) };
  };

  return (
    <>
      {cartes.map((c, i) => (
        <CarteAction key={c.cle} type="mobiliser" motType={c.mot} numero={depart + i + 1} precision={c.precision} titre={c.titre}
          texte={c.copie ? <>{c.texte}<span className="dif-copie" aria-label="Texte à copier">{c.copie}</span></> : c.texte}
          action={action(c)} secondaire={secondaire(c)} />))}
      <FeuilleMessage ouvert={msg} peutEnvoyer={peutEnvoyer} fermer={() => setMsg(null)} fini={(m) => { setMsg(null); montrer(m); }} />
      <FeuilleContenu ouvert={cont} fermer={() => setCont(null)} fini={(m) => { setCont(null); montrer(m); }} />
    </>
  );
}

/** Préparer (ou relire) un message aux membres. La Communication le propose ; le bureau l'envoie (maintenant ou à une heure choisie).
 *  Communication (30/12, P30-3) : même parcours qu'« Écrire aux membres » : nombre de destinataires, aperçu, essai à soi-même,
 *  heure programmée, confirmation, puis « Lu par N / total » dans le suivi. */
function FeuilleMessage({ ouvert, peutEnvoyer, fermer, fini }: { ouvert: { carte: CarteDiffusion; b: Brouillon; id?: string } | null; peutEnvoyer: boolean; fermer: () => void; fini: (m: string) => void }) {
  const [titre, setTitre] = useState('');
  const [corps, setCorps] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [cle, setCle] = useState<string | null>(null);
  const [moment, setMoment] = useState<Moment>(MOMENT_DEPART);
  if (ouvert && cle !== ouvert.carte.cle) { setCle(ouvert.carte.cle); setTitre(ouvert.b.titre ?? ''); setCorps(ouvert.b.corps ?? ''); setErr(''); setMoment(MOMENT_DEPART()); }
  if (!ouvert && cle) setCle(null);
  const b = ouvert?.b;
  const { nb, calcul } = useCompteur(b?.cible, b?.valeur);
  const nomValeur = ouvert?.carte.evenement?.titre ?? null;
  const valider = async () => {
    if (!ouvert || !b) return;
    if (peutEnvoyer) {
      if (!nb) { setErr('Personne ne correspond à ces destinataires.'); return; }
      if (!(await confirmerEnvoi({ nb, titre, cible: b.cible, nomValeur: b.cible === 'activite' ? nomValeur : null, m: moment }))) return;
    }
    setEnvoi(true); setErr('');
    const sb = createClient();
    let id = ouvert.id;
    if (!id) {
      const r = await sb.rpc('diffusion_proposer_message', { p_cle: ouvert.carte.cle, p_titre: titre, p_corps: corps, p_cible: b.cible, p_valeur: b.valeur ?? null, p_url: b.url ?? null });
      if (r.error) { setEnvoi(false); setErr(messageBase(r.error)); return; }
      id = r.data as string;
    }
    if (peutEnvoyer && moment.mode === 'programme') {
      const e = await programmer({ id, cible: b.cible, valeur: b.valeur, titre, corps, url: b.url, m: moment });
      setEnvoi(false);
      await rechargerDiffusion(); rechargerSuivi();
      if (e) { setErr(e); return; }
      fini('Envoi programmé. Il est dans le suivi des envois ; vous pouvez l’annuler jusqu’à l’heure du départ.');
      return;
    }
    if (peutEnvoyer) {
      const r = await sb.rpc('diffusion_envoyer_message', { p_id: id, p_titre: titre, p_corps: corps });
      setEnvoi(false);
      if (r.error) { setErr(messageBase(r.error)); await rechargerDiffusion(); return; }
      await rechargerDiffusion(); rechargerSuivi();
      const n = (r.data as { nb?: number } | null)?.nb ?? 0;
      fini(`Message envoyé à ${n} ${n > 1 ? 'personnes' : 'personne'}. Suivez « Lu par » dans le suivi des envois. La nuit (21 h – 8 h), la notification attend 8 h.`);
      return;
    }
    setEnvoi(false);
    await rechargerDiffusion();
    fini('Message proposé au bureau : il le relit et l’envoie.');
  };
  const programme = peutEnvoyer && moment.mode === 'programme';
  return (
    <Feuille titre={ouvert?.id ? 'Relire et envoyer' : 'Message aux membres'} sousTitre={b ? `À : ${CIBLES[b.cible] ?? b.cible}${b.cible === 'activite' && nomValeur ? ` « ${nomValeur} »` : ''}` : undefined}
      ouverte={!!ouvert} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="v" type="button" className="bo-btn" disabled={envoi || titre.trim().length < 3 || (peutEnvoyer && !nb)} onClick={valider}>
          <Icone n={programme ? 'horloge' : 'envoyer'} />{envoi ? 'Un instant…' : !peutEnvoyer ? 'Proposer au bureau' : programme ? 'Programmer' : nb ? `Envoyer à ${nb}` : 'Envoyer'}</button>]}>
      <div className="dif-form">
        <p className={`env-compteur${nb === 0 ? ' zero' : ''}`} role="status" aria-live="polite">{phraseNb(nb, calcul)}</p>
        <label className="dif-champ"><span>Titre de la notification</span>
          <input value={titre} maxLength={120} onChange={(e) => setTitre(e.target.value)} /></label>
        <label className="dif-champ"><span>Le message <small>({corps.length} / 300 caractères)</small></span>
          <textarea value={corps} maxLength={300} rows={4} onChange={(e) => setCorps(e.target.value)} /></label>
        <div className="dif-champ"><span>Aperçu sur le téléphone</span><ApercuNotif titre={titre} corps={corps} />
          {b?.url && b.url !== '/espace' && <small>Un toucher ouvre {b.url.startsWith('/activites/') ? 'la fiche de l’activité, avec « Je m’inscris »' : 'la page de l’activité dans l’espace'}.</small>}
          <BoutonEssai titre={titre} corps={corps} url={b?.url} cible={b?.cible} valeur={b?.valeur} /></div>
        <ChoixMoment m={moment} changer={setMoment} peutProgrammer={peutEnvoyer} />
        <p className="dif-aide"><Icone n="silence" />Jamais de RIB, de numéro de sécurité sociale ni de situation administrative. La nuit (21 h – 8 h), la notification attend 8 h.
          {!peutEnvoyer && ' Le bureau relit et envoie (trois envois groupés par jour au plus).'}</p>
        {err && <p className="dif-erreur" role="alert">{err}</p>}
      </div>
    </Feuille>
  );
}

/** Relire et publier une annonce écrite, ou ajouter une vraie photo / un texte court à un contenu publié. */
function FeuilleContenu({ ouvert, fermer, fini }: { ouvert: { carte: CarteDiffusion; c: ContenuDiffusion; publier: boolean } | null; fermer: () => void; fini: (m: string) => void }) {
  const [texte, setTexte] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [cle, setCle] = useState<string | null>(null);
  if (ouvert && cle !== ouvert.carte.cle) { setCle(ouvert.carte.cle); setTexte(ouvert.c.texte ?? ''); setImage(ouvert.c.image ?? null); setErr(''); }
  if (!ouvert && cle) setCle(null);
  const c = ouvert?.c;
  const max = c?.objet === 'evenement' ? 200 : 240;
  const change = !!c && ((texte.trim() || null) !== (c.texte?.trim() || null) || image !== (c.image ?? null));
  const valider = async () => {
    if (!ouvert || !c) return;
    setEnvoi(true); setErr('');
    const sb = createClient();
    if (change) {
      const r = await sb.rpc('diffusion_habiller', { p_objet: c.objet, p_id: c.id, p_image: image !== (c.image ?? null) ? image : null,
        p_texte: (texte.trim() || null) !== (c.texte?.trim() || null) ? texte.trim() : null });
      if (r.error) { setEnvoi(false); setErr(messageBase(r.error)); return; }
    }
    if (ouvert.publier) {
      const r = await sb.rpc('diffusion_publier_annonce', { p_id: c.id });
      if (r.error) { setEnvoi(false); setErr(messageBase(r.error)); return; }
    } else if (!change) { setEnvoi(false); setErr('Ajoutez une photo ou écrivez le texte.'); return; }
    setEnvoi(false); oublierFil(); await rechargerDiffusion();
    fini(ouvert.publier ? 'Annonce publiée : elle est dans les Nouvelles.' : 'C’est enregistré : le contenu est à jour dans les Nouvelles.');
  };
  return (
    <Feuille titre={ouvert?.publier ? 'Relire et publier' : 'Habiller le contenu'} sousTitre={c?.titre} ouverte={!!ouvert} fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="v" type="button" className="bo-btn" disabled={envoi} onClick={valider}><Icone n={ouvert?.publier ? 'annonce' : 'coche'} />{envoi ? 'Un instant…' : ouvert?.publier ? 'Publier' : 'Enregistrer'}</button>]}>
      <div className="dif-form">
        <div className="dif-champ"><span>La photo</span>
          {image ? <img className="dif-apercu" src={image} alt="La photo choisie" /> : <p className="dif-aide">Sans photo, le visuel de marque s’affiche (monogramme, couleur du pôle). Jamais d’illustration fabriquée.</p>}
          <div className="dif-boutons">
            <label className="bo-btn contour dif-fichier"><Icone n="photo" />{image ? 'Changer la photo' : 'Ajouter une vraie photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setErr('');
                try { setImage(await deposerPhoto(f, 'communication')); } catch (x) { setErr((x as Error).message || 'La photo n’est pas partie.'); }
              }} /></label>
            {image && <button type="button" className="bo-lien" onClick={() => setImage(c?.image ?? null)}>Annuler la photo</button>}
          </div>
          <p className="dif-aide">Un lieu, un objet, un moment de la maison. Pas de visage d’enfant ; une personne seulement avec son accord.</p>
        </div>
        <label className="dif-champ"><span>{c?.objet === 'evenement' ? 'L’accroche' : 'En une phrase'} <small>({max} caractères au plus)</small></span>
          <textarea value={texte} maxLength={max} rows={3} onChange={(e) => setTexte(e.target.value)} /></label>
        {err && <p className="dif-erreur" role="alert">{err}</p>}
      </div>
    </Feuille>
  );
}

const GENRE: Record<string, [string, string]> = {
  programme: ['Programmé', 'horloge'],
  rdv: ['Rendez-vous', 'calendrier'], deuil: ['Deuil', 'feuille'], une_fin: ['À la une', 'epingle'], message: ['Message conseillé', 'envoyer'],
  propose: ['Message proposé', 'bulle'], envoye: ['Envoyé', 'coche'],
};

/** Le calendrier de diffusion de la semaine : 7 jours, ce qui est prévu chaque jour. */
export function SemaineDiffusion({ d }: { d: TDiffusion }) {
  return (
    <section className="dif-semaine" aria-labelledby="dif-t-semaine">
      <h2 id="dif-t-semaine">La semaine de diffusion</h2>
      <ol className="dif-jours">
        {d.semaine.map((j) => (
          <li key={j.jour} className={j.aujourdhui ? 'auj' : undefined}>
            <h3>{j.aujourdhui ? 'Aujourd’hui' : j.mots.charAt(0).toUpperCase() + j.mots.slice(1)}{j.aujourdhui && <span className="bo-sr">, {j.mots}</span>}</h3>
            {j.items.length ? (
              <ul>{j.items.map((x, i) => (
                <li key={i} className={`g-${x.genre}`}><Icone n={(GENRE[x.genre] ?? ['', 'points'])[1]} /><span><small>{(GENRE[x.genre] ?? [x.genre])[0]}{x.heure ? `, ${x.heure}` : ''}</small>{x.titre}</span></li>))}
              </ul>) : <p>Rien de prévu.</p>}
          </li>))}
      </ol>
    </section>
  );
}

/** L'écran « Diffusion » (Activités et annonces). */
export default function Diffusion() {
  const { data: d, erreur, absente } = useDiffusion(true);
  if (absente) return (
    <div className="dif"><EnTetePage titre="Diffusion" texte="Les tâches de diffusion arrivent avec la mise à jour de la base (accueil_fil)." /></div>);
  if (!d) return (
    <div className="dif" aria-busy={!erreur}>
      <EnTetePage titre="Diffusion" texte={erreur ?? 'Chargement des tâches de diffusion…'} />
      {erreur && <button type="button" className="bo-lien" onClick={() => rechargerDiffusion()}>Réessayer</button>}
    </div>);
  const n = d.cartes.length;
  return (
    <div className="dif">
      <EnTetePage titre="Diffusion" texte={n ? `${n} ${n > 1 ? 'choses' : 'chose'} à diffuser, dans l’ordre. Une chose faite disparaît.` : 'Rien à diffuser pour l’instant.'}
        actions={<a className="bo-btn contour" href="#une"><Icone n="epingle" />À la une · {d.une.actifs} sur 3</a>} />
      <div className="dif-grille">
        <div className="dif-cartes">
          {n ? <CartesDiffusion cartes={d.cartes} peutEnvoyer={d.peut_envoyer} />
            : <div className="bo-j-vide"><span className="rond" aria-hidden="true"><Icone n="coche" taille={28} /></span><h2>Tout est diffusé.</h2>
              <p>Une bonne nouvelle relue, un avis de décès, un rendez-vous qui approche : la prochaine chose apparaîtra ici.</p></div>}
        </div>
        <div className="dif-cote">
          <SemaineDiffusion d={d} />
          <SuiviEnvois />
        </div>
      </div>
      <ImpactContenus />
    </div>
  );
}
