'use client';
// Le suivi d'une demande du nouveau moteur, côté famille (EspaceDemande, branche moteur = 2) : une carte par aide (frise, barre,
// ligne « à qui », « Mon dossier »), une seule carte à boutons visible, les messages reçus, écrire, envoyer un papier, l'historique.
// L'ancien affichage (moteur = 1) n'est jamais monté ici, et celui-ci ne l'est jamais pour une ancienne demande.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ecrireDansLeFil, espaceMoteur, phraseErreur } from '@/lib/moteur/api';
import { aideContinuee, aidesActives, aidesHistorique, carteVisible, lignesPourPiece } from '@/lib/moteur/affichage';
import { instantMots } from '@/lib/moteur/composer';
import type { EspaceMoteur, MessageMoteur } from '@/lib/moteur/types';
import { uuid } from '@/components/espace/messagerie';
import Coffre from '@/components/demandes/Coffre';
import { recompterNotifications } from '@/components/Notifications';
import CarteAide from './CarteAide';
import CarteQuestion from './CarteQuestion';
import EnvoyerPapiers from './EnvoyerPapiers';
import TexteSur from './TexteSur';
import './moteur.css';

type R = Record<string, any>;

function Bulle({ m, moi, plusieurs, titreAide }: { m: MessageMoteur; moi: boolean; plusieurs: boolean; titreAide?: string }) {
  const genre = moi ? 'moi' : m.genre === 'auto' || m.genre === 'accuse' ? 'auto' : 'maison';
  return (
    <div className={`mt-bulle ${genre}`} data-message={m.id} data-genre={m.genre ?? ''}>
      {plusieurs && titreAide && <span className="aide">{titreAide}</span>}
      <span className="de">{moi ? 'Vous' : m.auteur_nom || 'Diémé Kunda'}</span>
      <TexteSur texte={m.contenu} />
      <span className="h">{instantMots(m.created_at)}</span>
    </div>
  );
}

export default function SuiviMoteur({ p, demande, retour }: { p: R; demande: string; retour: () => void }) {
  const sb = createClient();
  const [e, setE] = useState<EspaceMoteur | null>(null);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'erreur'>('charge');
  const [info, setInfo] = useState('');
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [papier, setPapier] = useState(false);
  const enAttente = useRef<{ contenu: string; id: string } | null>(null);

  const charger = useCallback(async () => {
    const r = await espaceMoteur(sb, demande);
    if (r.error || !r.data) { setEtat('erreur'); return; }
    setE(r.data); setEtat('ok');
  }, [sb, demande]);
  useEffect(() => {
    charger();
    sb.rpc('marquer_demande_lue', { p_demande: demande }).then(({ error }) => { if (!error) recompterNotifications(); }, () => {});
    // Le fil sonne en temps réel (demande_messages) ; les tables du moteur ne sont pas diffusées : on relit l'espace.
    const ch = sb.channel(`mt-${demande}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'demande_messages', filter: `demande_id=eq.${demande}` }, () => charger()).subscribe();
    const vis = () => { if (document.visibilityState === 'visible') charger(); };
    document.addEventListener('visibilitychange', vis);
    return () => { sb.removeChannel(ch); document.removeEventListener('visibilitychange', vis); };
  }, [sb, demande, charger]);

  const apres = (m: string) => { setInfo(m); charger(); };
  const ecrire = async () => {
    const c = texte.trim(); if (!c || !e) return;
    const id = enAttente.current?.contenu === c ? enAttente.current.id : uuid();
    enAttente.current = { contenu: c, id };
    setEnvoi(true); setErr('');
    const r = await ecrireDansLeFil(sb, id, demande, c);
    setEnvoi(false);
    if (r.error) { setErr(r.error.hint === 'dk_message_interdit' && r.error.message ? r.error.message : phraseErreur(r.error, 'Le message n’est pas parti. Réessayez.')); return; }
    enAttente.current = null; setTexte('');
    apres(e.demande.accompagnante ? `Votre message est parti à ${e.demande.accompagnante.prenom}.` : 'Votre message est parti au pôle.');
  };

  if (etat === 'charge') return <p className="mt-sous" aria-live="polite">…</p>;
  if (etat === 'erreur' || !e) return (
    <div className="mt"><button type="button" className="mt-retour" onClick={retour}>Mes demandes</button>
      <p>Cette demande ne s’ouvre pas pour l’instant. Vérifiez la connexion, puis réessayez.</p>
      <button type="button" className="btn o" onClick={charger}>Réessayer</button></div>);

  const actives = aidesActives(e.aides);
  const historique = aidesHistorique(e.aides).filter((a) => !aideContinuee(a, e.aides));
  const carte = carteVisible(e.cartes);
  const titreDe = (id?: string | null) => e.aides.find((a) => a.id === id)?.titre;
  const acc = e.demande.accompagnante?.prenom ?? null;
  const plusieurs = e.aides.length > 1;
  const pourPiece = lignesPourPiece(e);
  const ouverte = actives.length > 0;
  return (
    <div className="mt" data-suivi-moteur={e.demande.id}>
      <button type="button" className="mt-retour" onClick={retour}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Mes demandes</button>
      <div style={{ display: 'grid', gap: 6 }}>
        {e.demande.pole_affiche && <p className="mt-lab">Pôle {e.demande.pole_affiche}</p>}
        <h1 className="mt-titre">{actives.length === 1 ? actives[0].titre : 'Mon suivi'}</h1>
        <p className="mt-sous">{e.demande.numero ? `Dossier ${e.demande.numero} · ` : ''}envoyée le {instantMots(e.demande.created_at).split(' à ')[0]}</p>
      </div>
      {e.demande.sante && <p className="mt-conf" data-confidentiel>Cette demande est confidentielle. Seules les personnes du pôle qui la suivent la lisent. Elle reste à part de vos autres demandes.</p>}
      {info && <p className="mt-ok" role="status">{info}</p>}
      {actives.map((a, i) => (
        <CarteAide key={a.id} demande={e.demande.id} aide={a} accompagnante={acc} aussi={i > 0} lignes={e.dossier.filter((l) => l.aide_id === a.id)} apres={apres} />))}
      {carte && <section aria-label={carte.genre === 'relais' ? 'Une proposition pour vous' : 'Une question pour vous'} style={{ display: 'grid', gap: 8 }}><p className="mt-lab">{carte.genre === 'relais' ? 'Une proposition pour vous' : 'Une question pour vous'}{plusieurs && titreDe(carte.aide_id) ? ` · ${titreDe(carte.aide_id)}` : ''}</p><CarteQuestion carte={carte} demande={e.demande.id} apres={() => apres(carte.genre === 'relais' ? 'Merci, c’est noté.' : 'Merci, votre réponse est partie.')} />{(e.cartes_en_attente ?? 0) > 0 && <p className="mt-note">Encore {e.cartes_en_attente} question{(e.cartes_en_attente ?? 0) > 1 ? 's' : ''} après celle-ci, une à la fois.</p>}</section>}
      <section aria-labelledby="mt-fil-t" className="mt-carte">
        <h3 id="mt-fil-t">{acc ? `Échanges avec ${acc}` : 'Échanges avec la maison'}</h3>
        <div className="mt-fil" aria-live="polite">
          {e.messages.length ? e.messages.map((m) => <Bulle key={m.id} m={m} moi={m.auteur_id ? m.auteur_id === p.id : m.genre === 'famille'} plusieurs={plusieurs} titreAide={titreDe(m.aide_id)} />)
            : <p className="mt-sous">Pas encore d’échange. La personne qui vous accompagne vous écrira ici.</p>}
        </div>
        {/* C4 : on peut toujours écrire, même quand toutes les aides sont terminées (l'accompagnante est prévenue) */}
        {(
          <form className="mt-ecrire" onSubmit={(ev) => { ev.preventDefault(); ecrire(); }}>
            <label className="sr" htmlFor="mt-ecrire">Votre message</label>
            <textarea id="mt-ecrire" className="mt-champ" value={texte} maxLength={4000} placeholder={acc ? `Écrire à ${acc}` : 'Écrire à la maison'} onChange={(ev) => { setTexte(ev.target.value); setErr(''); }} />
            <div className="mt-rangee">
              <button className="btn" disabled={envoi || !texte.trim()}>Envoyer</button>
              {ouverte && <button type="button" className="btn o" aria-expanded={papier} onClick={() => setPapier((v) => !v)}>Envoyer un papier</button>}
            </div>
          </form>)}
        {papier && <EnvoyerPapiers demande={e.demande.id} lignes={pourPiece} apres={(m) => { setPapier(false); apres(m); }} fermer={() => setPapier(false)} />}
        {err && <p className="mt-erreur" role="alert">{err}</p>}
      </section>
      {historique.length > 0 && (
        <section style={{ display: 'grid', gap: 10 }} aria-label="Aides terminées">
          <p className="mt-lab">Terminées</p>
          {historique.map((a) => <CarteAide key={a.id} demande={e.demande.id} aide={a} accompagnante={acc} lignes={[]} apres={apres} avisParCarte={carte?.genre === 'avis' && carte.aide_id === a.id} />)}
        </section>)}
      <Coffre demande={e.demande.id} cote="famille" />
    </div>
  );
}
