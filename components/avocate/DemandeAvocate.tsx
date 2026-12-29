'use client';
/** « Prendre rendez-vous avec l'avocate » et « Faire relire un contrat » (lot L2b).
 *  On demande seulement : le domaine, les disponibilités, le moyen de contact. Aucun détail de l'affaire, aucune pièce. */
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { paysProbable, telErreur } from '@/lib/telephone';
import { type Avocate, CONTACTS, CONTRATS, type DemandeAvocat, DOMAINES, GARDE_FOUS, JOURS, MOMENTS, NE_PAS_RACONTER, nomCourt } from './commun';
import './avocate.css';

type R = Record<string, any>;

/** Numéro DOS- avec « Copier » (même présentation que les demandes). */
export function NumeroAvocat({ numero }: { numero?: string | null }) {
  if (!numero) return null;
  const copier = async () => { try { await navigator.clipboard.writeText(numero); toast('Numéro copié.'); } catch { toast(`Votre numéro : ${numero}`); } };
  return <span className="es-dos">Dossier {numero}<button type="button" className="lien" onClick={copier} aria-label={`Copier le numéro ${numero}`}>Copier</button></span>;
}

function Puces({ label, options, valeur, changer, multiple }: { label: string; options: [string, string][]; valeur: string[]; changer: (v: string[]) => void; multiple?: boolean }) {
  return (
    <div className="puces" role={multiple ? 'group' : 'radiogroup'} aria-label={label}>
      {options.map(([k, l]) => {
        const on = valeur.includes(k);
        return <button key={k} type="button" className="puce-choix" role={multiple ? undefined : 'radio'} aria-pressed={multiple ? on : undefined} aria-checked={multiple ? undefined : on}
          onClick={() => changer(multiple ? (on ? valeur.filter((x) => x !== k) : [...valeur, k]) : [k])}>{l}</button>;
      })}
    </div>
  );
}

export default function DemandeAvocate({ p, a, type: typeDepart, proposition, fermer, fini }: {
  p: R; a: Avocate; type?: 'rdv' | 'contrat'; proposition?: DemandeAvocat | null; fermer: () => void; fini: (id: string) => void;
}) {
  const sb = createClient();
  const [type, setType] = useState<'rdv' | 'contrat'>(proposition?.type ?? typeDepart ?? 'rdv');
  const [domaine, setDomaine] = useState<string>(proposition?.domaine && proposition.domaine !== 'contrat' ? proposition.domaine : '');
  const [contrat, setContrat] = useState<string>('');
  const [jours, setJours] = useState<string[]>([]);
  const [moments, setMoments] = useState<string[]>([]);
  const [mode, setMode] = useState<string>(p.telephone ? 'appel' : 'email');
  const [tel, setTel] = useState<string>(p.telephone ?? '');
  const [email, setEmail] = useState<string>(p.email ?? '');
  const [err, setErr] = useState(''); const [envoi, setEnvoi] = useState(false);
  const [fait, setFait] = useState<{ id: string; numero?: string | null } | null>(null);
  useEffect(() => { document.body.classList.add('dk-formulaire'); return () => document.body.classList.remove('dk-formulaire'); }, []);
  useEffect(() => { requestAnimationFrame(() => document.querySelector<HTMLElement>('#av-form-titre')?.focus()); }, []);
  const qui = nomCourt(a);
  const erreur = (m: string) => { setErr(m); try { navigator.vibrate?.(30); } catch { /* rien */ } return false; };

  const envoyer = async () => {
    if (type === 'rdv' && !domaine) return erreur('Choisissez le domaine (un seul toucher).');
    if (type === 'contrat' && !contrat) return erreur('Quel contrat faut-il relire ? Touchez une réponse.');
    if (!jours.length && !moments.length) return erreur('Dites quand vous êtes disponible (un jour ou un moment suffit).');
    const contact = mode === 'email' ? email.trim() : tel.trim();
    if (mode === 'email' ? !/^\S+@\S+\.\S+$/.test(contact) : !contact) return erreur(mode === 'email' ? 'Indiquez une adresse e-mail valide.' : 'Indiquez votre numéro de téléphone.');
    if (mode !== 'email') { const et = telErreur(contact, { pays: paysProbable(p) }); if (et) return erreur(et); }
    setErr(''); setEnvoi(true);
    const { data, error } = await sb.rpc('demander_avocate', {
      p_type: type, p_domaine: type === 'rdv' ? domaine : null, p_type_contrat: type === 'contrat' ? contrat : null,
      p_jours: jours, p_moments: moments, p_contact_mode: mode, p_contact: contact, p_proposition: proposition?.id ?? null,
    });
    setEnvoi(false);
    if (error) return erreur(/function|schema cache/i.test(error.message ?? '') ? 'Ce service ouvre bientôt. En attendant, appelez la maison : nous faisons le lien avec l’avocate.' : messageErreur(error));
    setFait(data as { id: string; numero?: string });
    window.scrollTo({ top: 0 });
  };

  if (fait) return (
    <div className="es-pile">
      <div className="es-envoye">
        <h2 style={{ fontSize: 'clamp(30px,5vw,40px)' }}>Votre demande est partie</h2>
        <p style={{ margin: 0, maxWidth: '52ch' }}>{a.affiche && a.prenom ? a.prenom : 'L’avocate'} l’a reçue. Elle vous contacte {mode === 'email' ? 'par e-mail' : mode === 'message' ? 'par message' : 'par téléphone'} pour convenir du rendez-vous. Vous suivez tout dans « Mes demandes ».</p>
        {fait.numero && <p style={{ margin: 0 }}>Votre numéro : <NumeroAvocat numero={fait.numero} /></p>}
        {type === 'contrat' && <p style={{ margin: 0 }}>Ne déposez pas votre contrat dans l’application : l’avocate vous dira comment le lui transmettre.</p>}
      </div>
      <div className="es-actions"><button className="btn xl" onClick={() => fini(fait.id)}>Suivre ma demande</button><button className="btn o" onClick={fermer}>Fermer</button></div>
    </div>
  );

  return (
    <div className="es-pile es-assistant" role="group" aria-labelledby="av-form-titre">
      <div className="es-assistant-tete"><div className="haut"><button className="lien" onClick={fermer}>← Retour</button><span>Un seul écran</span></div></div>
      <div className="es-titre">
        <span className="es-lab" style={{ margin: 0 }}>Prestation de l’avocate</span>
        <h2 id="av-form-titre" tabIndex={-1}>{proposition ? `Confirmer le rendez-vous avec ${qui}` : type === 'contrat' ? 'Faire relire un contrat' : `Prendre rendez-vous avec ${qui}`}</h2>
        <p>Trois réponses suffisent : le domaine, vos disponibilités, comment vous joindre.</p>
      </div>
      <p className="av-secret" role="note"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>{NE_PAS_RACONTER}</p>

      {!proposition && <div className="champ"><span>Vous voulez…</span>
        <Puces label="Type de demande" options={[['rdv', 'Un rendez-vous'], ['contrat', 'Faire relire un contrat']]} valeur={[type]} changer={(v) => setType(v[0] as 'rdv' | 'contrat')} /></div>}

      {type === 'rdv' ? (
        <div className="champ"><span>Dans quel domaine ?</span>
          <Puces label="Domaine" options={DOMAINES} valeur={domaine ? [domaine] : []} changer={(v) => setDomaine(v[0])} /></div>
      ) : (<>
        <div className="champ"><span>Quel contrat ?</span>
          <Puces label="Type de contrat" options={CONTRATS} valeur={contrat ? [contrat] : []} changer={(v) => setContrat(v[0])} /></div>
        <p className="es-conf" style={{ margin: 0 }}>Ne déposez pas votre contrat ici. {a.affiche && a.transmission_contrats ? a.transmission_contrats : 'L’avocate vous dira comment le lui transmettre.'}</p>
      </>)}

      <div className="champ"><span>Quand êtes-vous disponible ?</span>
        <Puces label="Jours" options={JOURS} valeur={jours} changer={setJours} multiple />
        <Puces label="Moments" options={MOMENTS} valeur={moments} changer={setMoments} multiple />
        <small>Touchez tout ce qui vous va. L’avocate vous propose ensuite un créneau.</small></div>

      <div className="champ"><span>Comment l’avocate vous joint ?</span>
        <div className="tuiles petites" role="radiogroup" aria-label="Moyen de contact">{CONTACTS.map(([k, l]) => (
          <button key={k} type="button" role="radio" className="tuile" aria-checked={mode === k} onClick={() => setMode(k)}><b>{l}</b></button>))}</div></div>
      {mode === 'email'
        ? <label className="champ"><span>Mon adresse e-mail</span><input className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        : <ChampTelephone label="Mon numéro de téléphone" valeur={tel} paysDefaut={paysProbable(p)} onChange={setTel} />}

      <div className="panneau" style={{ display: 'grid', gap: 10 }}>
        <p className="es-lab" style={{ margin: 0 }}>À savoir avant de demander</p>
        <ul className="av-garde">{GARDE_FOUS.map((g) => <li key={g}>{g}</li>)}</ul>
      </div>

      <div className="es-pied colle">
        <p className="erreur" role="alert">{err}</p>
        <button className="btn o" onClick={fermer}>Annuler</button>
        <button className="btn" disabled={envoi} onClick={envoyer}>{envoi ? 'Envoi…' : proposition ? 'Confirmer' : 'Envoyer ma demande'}</button>
      </div>
    </div>
  );
}
