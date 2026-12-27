'use client';
/**
 * Ma présentation dans l'organigramme (depuis Moi ou l'organigramme) : ce que je fais, mes qualités, un mot sur moi, ma photo.
 * Un texte ou une photo modifiés sont relus (secrétariat ou président) avant d'être visibles : ni numéro, ni mot blessant.
 * Consentement : un bénévole choisit d'apparaître (coché par défaut) ; pour un responsable, apparaître fait partie de la fonction.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { Avatar, erreurOrg, Ico, oublierPhoto, reduirePhoto, usePhotosOrg } from './commun';

type Etat = {
  fiche_id: string; mineur: boolean; par_fonction: boolean; benevole: boolean; apparait: boolean; bienvenue_ok: boolean;
  publie: { ce_que_je_fais: string | null; qualites: string[]; mot: string | null; mission: string | null; photo: string | null };
  propose: { ce_que_je_fais: string | null; qualites: string[]; mot: string | null } | null; propose_le: string | null;
  photo_proposee: string | null; refus_mot: string | null;
  bienvenues: { id: string; equipe: string; pole: string | null }[];
};

export function MaPresentation({ retour }: { retour: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [e, setE] = useState<Etat | null>(null);
  const [err, setErr] = useState('');
  const [texte, setTexte] = useState(''); const [mot, setMot] = useState(''); const [qualites, setQualites] = useState<string[]>([]);
  const [nouvelle, setNouvelle] = useState('');
  const [envoi, setEnvoi] = useState(false); const [errForm, setErrForm] = useState('');
  const [photoEnvoi, setPhotoEnvoi] = useState(false);
  const entree = useRef<HTMLInputElement>(null);
  const appliquer = useCallback((d: Etat) => {
    setE(d);
    const src = d.propose ?? d.publie;
    setTexte(src.ce_que_je_fais ?? ''); setMot(src.mot ?? ''); setQualites(src.qualites ?? []);
  }, []);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('ma_presentation');
    if (error) { setErr(erreurOrg(error)); return; }
    appliquer(data as Etat);
  }, [sb, appliquer]);
  useEffect(() => { charger(); }, [charger]);
  const lire = usePhotosOrg([e?.publie.photo, e?.photo_proposee]);

  const src = e ? (e.propose ?? e.publie) : null;
  const modifie = !!src && (texte.trim() !== (src.ce_que_je_fais ?? '') || mot.trim() !== (src.mot ?? '') || qualites.join('|') !== (src.qualites ?? []).join('|'));
  const ajouterQualite = () => {
    const q = nouvelle.trim().slice(0, 40);
    if (!q) return;
    if (qualites.length >= 8) { setErrForm('Huit qualités au plus.'); return; }
    if (!qualites.some((x) => x.toLowerCase() === q.toLowerCase())) setQualites([...qualites, q]);
    setNouvelle(''); setErrForm('');
  };
  const enregistrer = async () => {
    setEnvoi(true); setErrForm('');
    const { data, error } = await sb.rpc('enregistrer_ma_presentation', { p: { ce_que_je_fais: texte, qualites, mot } });
    setEnvoi(false);
    if (error) { setErrForm(erreurOrg(error)); return; }
    appliquer(data as Etat);
    toast('Merci ! Votre présentation part en relecture.');
  };
  const consentir = async (champ: 'apparait' | 'bienvenue_ok', v: boolean) => {
    if (!e) return;
    setE({ ...e, [champ]: v });
    const { data, error } = await sb.rpc('enregistrer_ma_presentation', { p: { [champ]: v } });
    if (error) { setE(e); toast(erreurOrg(error), { type: 'err' }); return; }
    appliquer(data as Etat);
    toast(champ === 'apparait' ? (v ? 'Vous apparaissez dans l’organigramme.' : 'Vous n’apparaissez plus dans la liste des bénévoles.') : 'C’est enregistré.');
  };
  const choisirPhoto = async (f?: File | null) => {
    if (!f || !e) return;
    setPhotoEnvoi(true);
    try {
      const blob = await reduirePhoto(f);
      const chemin = `${e.fiche_id}/${Date.now()}.jpg`;
      const { error: eu } = await sb.storage.from('organigramme').upload(chemin, blob, { contentType: 'image/jpeg', upsert: false });
      if (eu) throw eu;
      const { data, error } = await sb.rpc('deposer_ma_photo', { p_chemin: chemin });
      if (error) throw error;
      appliquer(data as Etat); toast('Photo envoyée : elle sera visible après relecture.');
    } catch (x) { toast(erreurOrg(x), { type: 'err' }); }
    setPhotoEnvoi(false);
    if (entree.current) entree.current.value = '';
  };
  const retirerPhoto = async () => {
    if (!e || !(await confirmer({ question: 'Retirer ma photo de l’organigramme ?', detail: 'Vos initiales la remplaceront tout de suite.', oui: 'Retirer' }))) return;
    oublierPhoto(e.publie.photo);
    const { data, error } = await sb.rpc('retirer_ma_photo');
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    appliquer(data as Etat); toast('Photo retirée.');
  };
  const repondre = async (id: string, oui: boolean) => {
    const { data, error } = await sb.rpc('repondre_bienvenue', { p_id: id, p_oui: oui });
    if (error) { toast(erreurOrg(error), { type: 'err' }); return; }
    appliquer(data as Etat);
    toast(oui ? 'Votre carte de bienvenue est sur l’accueil. Bienvenue dans l’équipe !' : 'C’est noté, pas de carte sur l’accueil.');
  };

  return (
    <div className="org-fiche">
      <button type="button" className="org-retour" onClick={retour}><Ico n="retour" />Organigramme</button>
      <header className="org-tete">
        <h1>Ma présentation</h1>
        <p className="org-chapeau">Ce que la famille lit sur vous dans l’organigramme. Écrivez simplement, comme vous le diriez à un cousin.</p>
      </header>
      {err ? <div className="org-vide" role="alert"><p>{err}</p></div> : !e ? <div className="org-squel" role="status" aria-label="Chargement"><div /><div /></div> : (
        <>
          {e.bienvenues.map((b) => (
            <section key={b.id} className="org-bienvenue" aria-labelledby={`bv-${b.id}`}>
              <h2 id={`bv-${b.id}`}>{b.equipe === 'pole' ? `Bienvenue dans l’équipe du pôle ${b.pole ?? ''} !` : b.equipe === 'intervenant' ? 'Bienvenue parmi les intervenants !' : 'Bienvenue parmi les bénévoles !'}</h2>
              <p>Souhaitez-vous que la maison vous souhaite la bienvenue sur l’accueil de l’application ? Seuls les membres la verront, jamais le site public.</p>
              <div className="org-f-actions">
                <button type="button" className="o-btn" onClick={() => repondre(b.id, true)}>Oui, avec plaisir</button>
                <button type="button" className="o-btn contour" onClick={() => repondre(b.id, false)}>Non merci</button>
              </div>
            </section>))}

          {e.refus_mot && <p className="org-etat revoir" role="status"><Ico n="crayon" /><span><b>À revoir :</b> {e.refus_mot}</span></p>}
          {(e.propose || e.photo_proposee) && <p className="org-etat attente" role="status"><Ico n="horloge" /><span>Votre {e.propose && e.photo_proposee ? 'texte et votre photo sont' : e.propose ? 'texte est' : 'photo est'} en relecture. La famille voit encore l’ancienne version.</span></p>}

          <section className="org-bloc" aria-labelledby="mp-photo">
            <h2 id="mp-photo">Ma photo</h2>
            <div className="org-photo-edit">
              <Avatar p={{ cle: e.fiche_id, initiales: '·', photo: e.photo_proposee ?? e.publie.photo, nom: '' }} taille="l" url={lire(e.photo_proposee ?? e.publie.photo)} />
              <div style={{ display: 'grid', gap: 8 }}>
                <input ref={entree} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(x) => choisirPhoto(x.target.files?.[0])} />
                <button type="button" className="o-btn contour petit" disabled={photoEnvoi} onClick={() => entree.current?.click()}><Ico n="photo" />{photoEnvoi ? 'Envoi…' : e.publie.photo || e.photo_proposee ? 'Changer ma photo' : 'Ajouter ma photo'}</button>
                {(e.publie.photo || e.photo_proposee) && <button type="button" className="o-lien" onClick={retirerPhoto}>Retirer ma photo</button>}
              </div>
            </div>
            <small className="muted">Une vraie photo de vous, de face, facultative. {e.mineur ? 'Vous avez moins de 18 ans : votre photo n’est montrée qu’à votre famille.' : 'Seuls les membres la voient, jamais le site public.'}</small>
          </section>

          <section className="org-bloc org-form" aria-labelledby="mp-texte">
            <h2 id="mp-texte">Mes mots</h2>
            <div className="org-champ">
              <label htmlFor="mp-quoi">Ce que je fais pour la maison</label>
              <small>Votre rôle, ce que vous apportez, depuis quand.</small>
              <textarea id="mp-quoi" value={texte} maxLength={900} onChange={(x) => setTexte(x.target.value)} placeholder="Par exemple : j’accueille les familles au forum et j’aide le pôle Culture à préparer les cours de joola." />
              <span className="org-compteur">{texte.length}/900</span>
            </div>
            <div className="org-champ">
              <span className="org-lab" id="mp-qual-l">Mes qualités et compétences</span>
              <small>Jusqu’à huit mots : « patient », « cuisine », « parle wolof »…</small>
              {qualites.length > 0 && (
                <div className="org-puces-edit" role="list" aria-labelledby="mp-qual-l">
                  {qualites.map((q) => <span role="listitem" key={q}><button type="button" onClick={() => setQualites(qualites.filter((x) => x !== q))} aria-label={`Retirer « ${q} »`}>{q}<Ico n="croix" /></button></span>)}
                </div>)}
              <div className="org-ajout">
                <input type="text" value={nouvelle} maxLength={40} aria-labelledby="mp-qual-l" placeholder="Une qualité" onChange={(x) => setNouvelle(x.target.value)}
                  onKeyDown={(x) => { if (x.key === 'Enter') { x.preventDefault(); ajouterQualite(); } }} />
                <button type="button" className="o-btn doux petit" onClick={ajouterQualite} disabled={!nouvelle.trim()}><Ico n="plus" />Ajouter</button>
              </div>
            </div>
            <div className="org-champ">
              <label htmlFor="mp-mot">Un mot sur moi</label>
              <small>Ce qui vous porte, ce que vous voulez transmettre.</small>
              <textarea id="mp-mot" value={mot} maxLength={300} style={{ minHeight: 90 }} onChange={(x) => setMot(x.target.value)} />
              <span className="org-compteur">{mot.length}/300</span>
            </div>
            <p className="muted" style={{ fontSize: 'var(--t-meta)' }}>Pas de numéro de téléphone ni d’adresse : on vous écrit avec le bouton « Écrire ». Votre texte est relu avant d’être visible.</p>
            {errForm && <p className="org-erreur" role="alert">{errForm}</p>}
            <button type="button" className="o-btn" style={{ justifySelf: 'start' }} disabled={envoi || !modifie} onClick={enregistrer}>{envoi ? 'Envoi…' : 'Envoyer en relecture'}</button>
          </section>

          <section className="org-bloc" aria-labelledby="mp-accord">
            <h2 id="mp-accord">Ce que vous acceptez</h2>
            {e.par_fonction && <p className="org-etat ok"><Ico n="coche" /><span>Vous avez une fonction dans la maison : apparaître dans l’organigramme en fait partie.</span></p>}
            {e.benevole && (
              <label className="org-interr"><span><b>J’accepte d’apparaître dans l’organigramme</b><small>Parmi les bénévoles et intervenants, avec ce que je fais.</small></span>
                <input type="checkbox" checked={e.apparait} onChange={(x) => consentir('apparait', x.target.checked)} /></label>)}
            {!e.mineur && (
              <label className="org-interr"><span><b>Bienvenue sur l’accueil</b><small>Quand je rejoins une équipe, la maison peut me souhaiter la bienvenue sur l’accueil des membres.</small></span>
                <input type="checkbox" checked={e.bienvenue_ok} onChange={(x) => consentir('bienvenue_ok', x.target.checked)} /></label>)}
            {!e.par_fonction && !e.benevole && <p className="muted">Vous n’apparaissez pas encore dans l’organigramme. Dès que vous rejoignez un pôle ou les bénévoles, votre présentation s’y affichera.</p>}
          </section>
        </>
      )}
    </div>
  );
}
