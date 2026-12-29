'use client';
// « Écrire à un service » (lot L13) : destinataire (carnet ou saisie libre), objet avec le n° DOS, message, pièces du dossier
// en un clic, puis un récapitulatif à confirmer (destinataire, adresse de réponse, pièces jointes) avant l'envoi par Brevo.
// La base contrôle tout (accord de la famille, RIB, n° de sécu, mot de passe, santé hors Solidarité, pièces du dossier).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AvisTexte } from '@/components/demandes/AvisTexte';
import { Feuille, Ico, sansAccent } from '@/components/admin/outils';
import { toast } from '@/components/Toast';
import { TYPES_CONTACT, TYPES_SANTE, erreurCourrier, libType, taille, type Contact, type FilCourrier } from './commun';
import './courrier.css';

type Recap = { id: string; numero: string; expediteur: { nom: string; email: string }; repondre_a: string | null; a: string; a_nom: string;
  objet: string; corps: string; pieces: { id: string; nom: string; taille?: number | null }[]; nouveau_contact: boolean };
export type Depart = { objet?: string; corps?: string; email?: string; nom?: string; pieces?: string[] };

const objetSansNumero = (o: string, numero: string) => o.replace(new RegExp(`^\\[?${numero}\\]?\\s*[:·-]?\\s*`, 'i'), '');

export default function EcrireService({ fil, ouverte, fermer, fait, prenom, depart }: {
  fil: FilCourrier; ouverte: boolean; fermer: () => void; fait: () => void; prenom?: string; depart?: Depart | null;
}) {
  const sb = createClient();
  const signature = fil.expediteur.nom;
  const corpsDefaut = `Bonjour,\n\nNous accompagnons ${prenom ? `${prenom}` : 'une personne de notre organisation familiale'} dans ses démarches (dossier ${fil.numero}).\n\n\n\nVous pouvez répondre directement à ce message : votre réponse nous parviendra.\n\nCordialement,\n${signature}`;
  const [etape, setEtape] = useState<1 | 2>(1);
  const [carnet, setCarnet] = useState<Contact[] | null>(null);
  const [q, setQ] = useState('');
  const [choix, setChoix] = useState<Contact | 'libre' | null>(null);
  const [libre, setLibre] = useState({ nom: '', type: 'autre', email: '' });
  const [objet, setObjet] = useState('');
  const [corps, setCorps] = useState(corpsDefaut);
  const [pieces, setPieces] = useState<string[]>([]);
  const [recap, setRecap] = useState<Recap | null>(null);
  const [err, setErr] = useState('');
  const [enCours, setEnCours] = useState(false);

  // Remise à zéro à chaque ouverture (ou reprise d'un brouillon)
  useEffect(() => {
    if (!ouverte) return;
    setEtape(1); setRecap(null); setErr(''); setQ('');
    setObjet(depart?.objet ? objetSansNumero(depart.objet, fil.numero) : '');
    setCorps(depart?.corps ?? corpsDefaut);
    setPieces(depart?.pieces ?? []);
    setChoix(depart?.email ? 'libre' : null);
    setLibre({ nom: depart?.nom ?? '', type: 'autre', email: depart?.email ?? '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouverte]);

  useEffect(() => {
    if (!ouverte || carnet) return;
    sb.rpc('carnet_courrier', { p_pole: fil.pole_id }).then(({ data, error }) => setCarnet(error ? [] : ((data as Contact[]) ?? [])));
  }, [sb, ouverte, carnet, fil.pole_id]);
  // Reprise d'un brouillon : on retrouve le contact du carnet par son adresse
  useEffect(() => {
    if (!carnet || !depart?.email) return;
    const c = carnet.find((x) => x.email === depart.email);
    if (c) setChoix(c);
  }, [carnet, depart?.email]);

  const liste = useMemo(() => {
    const s = sansAccent(q.trim());
    return (carnet ?? []).filter((c) => fil.pole_id === 'solidarite' || !TYPES_SANTE.has(c.type))
      .filter((c) => !s || sansAccent(`${c.nom} ${c.email} ${libType(c.type)}`).includes(s)).slice(0, 30);
  }, [carnet, q, fil.pole_id]);

  const verifier = useCallback(async () => {
    setErr('');
    if (!choix) { setErr('Choisissez le service à qui écrire.'); return; }
    if (choix === 'libre' && (!libre.nom.trim() || !libre.email.trim())) { setErr('Donnez le nom du service et son adresse e-mail.'); return; }
    if (objet.trim().length < 3) { setErr('Écrivez l’objet du message.'); return; }
    // RIB, n° de sécu, mot de passe : la base contrôle l'objet, le message et les noms des pièces (_message_interdit, _numero_sensible)
    setEnCours(true);
    const { data, error } = await sb.rpc('courrier_preparer', {
      p_demande: fil.demande_id,
      p_contact: choix === 'libre' ? null : choix.id,
      p_email: choix === 'libre' ? libre.email.trim() : null,
      p_nom: choix === 'libre' ? libre.nom.trim() : null,
      p_type: choix === 'libre' ? libre.type : null,
      p_objet: objet.trim(), p_corps: corps.trim(), p_pieces: pieces,
    });
    setEnCours(false);
    if (error || !data) { setErr(erreurCourrier(error, 'Le message n’a pas pu être préparé. Réessayez.')); return; }
    setRecap(data as Recap); setEtape(2);
  }, [sb, choix, libre, objet, corps, pieces, fil.demande_id]);

  const envoyer = useCallback(async () => {
    if (!recap) return;
    setErr(''); setEnCours(true);
    const c = await sb.rpc('courrier_confirmer', { p_message: recap.id });
    if (c.error) { setEnCours(false); setErr(erreurCourrier(c.error)); return; }
    let r: { statut?: string; message?: string; avertissement?: string } = {};
    try {
      const rep = await fetch('/api/courrier/envoyer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: recap.id }) });
      r = await rep.json().catch(() => ({}));
    } catch {
      // Route injoignable : le message ne reste pas « en cours d'envoi »
      await sb.rpc('courrier_resultat_envoi', { p_message: recap.id, p_ok: false, p_erreur: 'Envoi interrompu (pas de réseau).' });
      r = { statut: 'echec', message: 'Pas de réseau : rien n’est parti. Réessayez depuis le fil.' };
    }
    setEnCours(false);
    if (r.statut === 'envoye') {
      toast(r.avertissement ? `Message envoyé à ${recap.a_nom}. ${r.avertissement}` : `Message envoyé à ${recap.a_nom}.`, r.avertissement ? { type: 'err', duree: 10000 } : undefined);
      fait(); fermer(); return;
    }
    if (r.statut === 'brouillon') { toast('L’envoi d’e-mails n’est pas encore branché : message gardé en brouillon.', { type: 'err', duree: 8000 }); fait(); fermer(); return; }
    setErr(r.message || 'L’envoi a échoué. Le message est gardé : vous pouvez réessayer depuis le fil.');
    fait();
  }, [sb, recap, fait, fermer]);

  const santeInterdite = choix && choix !== 'libre' ? TYPES_SANTE.has(choix.type) && fil.pole_id !== 'solidarite'
    : choix === 'libre' && TYPES_SANTE.has(libre.type) && fil.pole_id !== 'solidarite';

  return (
    <Feuille titre={etape === 1 ? 'Écrire à un service' : 'Vérifier avant d’envoyer'} ouverte={ouverte} fermer={fermer} large
      pied={etape === 1
        ? <div className="cr cr-actions" style={{ display: 'flex' }}><button className="cr-btn" disabled={enCours || !!santeInterdite} onClick={verifier}>{enCours ? 'Vérification…' : 'Vérifier avant d’envoyer'}</button><button className="cr-btn contour" onClick={fermer}>Annuler</button></div>
        : <div className="cr cr-actions" style={{ display: 'flex' }}><button className="cr-btn" disabled={enCours} onClick={envoyer}><Ico n="mail" />{enCours ? 'Envoi…' : 'Envoyer le message'}</button><button className="cr-btn contour" disabled={enCours} onClick={() => { setEtape(1); setErr(''); }}>Modifier</button></div>}>
      <div className="cr">
        {etape === 1 ? <>
          <fieldset className="cr-champ" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="cr-lab" style={{ marginBottom: 6 }}>À qui écrire ?</legend>
            <input type="search" placeholder="Chercher dans le carnet : CAF, préfecture, consulat…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un service dans le carnet" />
            <div className="cr-choix" role="list">
              {carnet === null ? <div className="cr-squelette" aria-hidden="true" /> : liste.map((c) => (
                <button key={`${c.source}-${c.id}`} type="button" role="listitem" className="cr-option" aria-pressed={choix !== 'libre' && choix?.id === c.id} onClick={() => setChoix(c)}>
                  <Ico n={c.source === 'service' ? 'maison' : 'carnet'} /><span><b>{c.nom}</b><small>{libType(c.type)} · {c.email}{c.statut === 'propose' ? ' · en attente de validation' : ''}</small></span>
                </button>))}
              {carnet && !liste.length && <p className="cr-meta">{q ? `Rien pour « ${q} » dans le carnet.` : 'Le carnet est encore vide pour ce pôle.'}</p>}
              <button type="button" className="cr-option" aria-pressed={choix === 'libre'} onClick={() => setChoix('libre')}>
                <Ico n="crayon" /><span><b>Un autre service</b><small>Saisir son nom et son adresse : il sera proposé au carnet, la direction du pôle le valide.</small></span>
              </button>
            </div>
          </fieldset>
          {choix === 'libre' && (
            <div className="cr-carte doux">
              <label className="cr-champ"><span>Nom du service</span><input type="text" value={libre.nom} onChange={(e) => setLibre({ ...libre, nom: e.target.value })} placeholder="CAF de Seine-Saint-Denis" maxLength={120} /></label>
              <label className="cr-champ"><span>Sorte de service</span>
                <select value={libre.type} onChange={(e) => setLibre({ ...libre, type: e.target.value })}>
                  {TYPES_CONTACT.filter(([k]) => fil.pole_id === 'solidarite' || !TYPES_SANTE.has(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select></label>
              <label className="cr-champ"><span>Adresse e-mail du service</span><input type="email" inputMode="email" autoComplete="off" value={libre.email} onChange={(e) => setLibre({ ...libre, email: e.target.value })} placeholder="contact@service.fr" maxLength={200} /></label>
            </div>)}
          {santeInterdite && <p className="cr-alerte err" role="alert">Un service de santé ne s’écrit que depuis le pôle Solidarité.</p>}
          <label className="cr-champ"><span>Objet</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="cr-pastille cr-prefixe" aria-hidden="true">[{fil.numero}]</span>
              <input type="text" value={objet} onChange={(e) => setObjet(e.target.value)} placeholder="Dossier de prime d’activité" maxLength={200} aria-describedby="cr-objet-aide" /></div>
            <small id="cr-objet-aide">Le numéro {fil.numero} reste en tête de l’objet. La réponse revient à l’adresse propre du dossier : {fil.sante ? 'la direction de Solidarité la confirme dans « Courrier à trier » (dossier de santé).' : 'elle se range toute seule dans ce dossier.'}</small></label>
          <label className="cr-champ"><span>Message</span><textarea value={corps} onChange={(e) => setCorps(e.target.value)} maxLength={8000} />
            <small>Jamais de RIB, de numéro de sécurité sociale, de numéro de carte, de montant de dot ni de mot de passe : la maison refuse l’envoi. Joignez plutôt la pièce du coffre.</small>
            <AvisTexte texte={`${objet}\n${corps}`} equipe libre /></label>
          <fieldset className="cr-champ" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="cr-lab" style={{ marginBottom: 6 }}>Pièces du dossier à joindre</legend>
            {fil.pieces_dossier.length ? <div className="cr-choix">{fil.pieces_dossier.map((p) => (
              <label key={p.id} className="cr-option"><input type="checkbox" checked={pieces.includes(p.id)} onChange={(e) => setPieces((x) => (e.target.checked ? [...x, p.id].slice(0, 5) : x.filter((y) => y !== p.id)))} />
                <span><b>{p.nom}</b><small>{[p.fichier && p.fichier !== p.nom ? p.fichier : '', taille(p.taille), p.etat === 'acceptee' ? 'vérifiée' : 'reçue'].filter(Boolean).join(' · ')}</small></span></label>))}</div>
              : <p className="cr-meta">Aucune pièce dans ce dossier pour l’instant.</p>}
            <small className="cr-meta">5 pièces au plus, 10 Mo en tout.</small>
          </fieldset>
        </> : recap && <>
          <p>Relisez : ce message part par e-mail, au nom du pôle.</p>
          <dl className="cr-recap cr-carte">
            <div><dt>De</dt><dd>{recap.expediteur.nom} &lt;{recap.expediteur.email}&gt;</dd></div>
            <div><dt>À</dt><dd><b>{recap.a_nom}</b> &lt;{recap.a}&gt;{recap.nouveau_contact ? <><br /><span className="cr-meta">Nouveau contact : proposé au carnet du pôle.</span></> : null}</dd></div>
            <div><dt>Réponse à</dt><dd>{recap.repondre_a}<br /><span className="cr-meta">Adresse propre au dossier {recap.numero} : la réponse arrive ici.</span></dd></div>
            <div><dt>Objet</dt><dd>{recap.objet}</dd></div>
            <div><dt>Pièces jointes</dt><dd>{recap.pieces.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{recap.pieces.map((p) => <li key={p.id}>{p.nom}{p.taille ? ` (${taille(p.taille)})` : ''}</li>)}</ul> : 'Aucune'}</dd></div>
          </dl>
          <details className="cr-carte doux"><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Relire le message</summary><p className="cr-corps" style={{ marginTop: 10 }}>{recap.corps}</p></details>
        </>}
        <p className="cr-erreur" role="alert">{err}</p>
      </div>
    </Feuille>
  );
}
