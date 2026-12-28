'use client';
/**
 * Arrivées : « X, famille Y, village Z a rejoint la maison » (contrat du socle § 3.5 et décision du président du 28/12, 2 h 23 :
 * l'annonce d'arrivée et le répertoire sont obligatoires pour tout adulte, sans case à cocher). Posé sur l'accueil de l'espace
 * (et ouvert par le lien de la notification groupée, /espace#arrivees).
 * - Les cartes des 14 derniers jours (arrivees_recentes) : « Faire un coucou » (faire_coucou) ou « Envoyer un message »
 *   (ouvrir_conversation, comme le répertoire), ou rien.
 * - Pour le nouveau membre : son arrivée a été annoncée, et les coucous reçus (mes_coucous), avec « Répondre ».
 * La base tient toutes les règles : un mineur n'est annoncé qu'à sa famille et ne voit que les arrivées de sa famille,
 * blocages respectés, membres connectés seulement. Sans le socle : rien ne s'affiche.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { arriveesRecentes, faireCoucou, fonctionManquante, mesCoucous, messageBase, monArrivee } from '@/lib/bo/api';
import type { Arrivee, Coucou, MonArrivee } from '@/lib/bo/types';
import CarteArrivee from '@/components/bo/arrivees/CarteArrivee';
import '@/components/bo/commun/commun.css';
import './demande/demande.css';

const RECENT = 14 * 86400e3;

/** Ouvre la conversation (L6) dans Messages, comme « Écrire » depuis le répertoire. */
async function ouvrirConversation(sb: ReturnType<typeof createClient>, autre: string, avec: string, canal?: string | null) {
  let c = canal ?? null;
  if (!c) {
    const { data, error } = await sb.rpc('ouvrir_conversation', { autre });
    if (error) return messageBase(error, 'La conversation ne s’ouvre pas pour le moment.');
    c = data as string;
  }
  window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal: c, avec } }));
}

export default function Arrivees({ prenom, limite = 3, titre = 'Ils ont rejoint la maison' }: { prenom?: string | null; limite?: number; titre?: string }) {
  const sb = useMemo(() => createClient(), []);
  const [liste, setListe] = useState<Arrivee[] | null>(null);
  const [moi, setMoi] = useState<MonArrivee | null>(null);
  const [coucous, setCoucous] = useState<Coucou[]>([]);
  const [tout, setTout] = useState(false);
  const [err, setErr] = useState('');
  const charger = useCallback(async () => {
    const [a, m, c] = await Promise.all([arriveesRecentes(sb), monArrivee(sb), mesCoucous(sb)]);
    if (a.error && fonctionManquante(a.error)) { setListe([]); return; }
    setListe(a.data ?? []);
    setMoi(m.data ?? null);
    setCoucous(c.data ?? []);
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  // Le lien de la notification (/espace#arrivees) : la section apparaît après le chargement, on y descend
  useEffect(() => {
    if (liste === null) return;
    const descendre = () => { if (location.hash === '#arrivees') requestAnimationFrame(() => document.getElementById('arrivees')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
    descendre();
    addEventListener('hashchange', descendre);   // le lien touché alors que l'accueil est déjà ouvert
    return () => removeEventListener('hashchange', descendre);
  }, [liste]);

  const recent = !!moi?.arrive_le && Date.now() - +new Date(moi.arrive_le) < RECENT;
  const coucousRecents = coucous.filter((c) => Date.now() - +new Date(c.le) < 30 * 86400e3);
  if (liste === null || (!liste.length && !recent && !coucousRecents.length)) return null;
  const vus = tout ? liste : liste.slice(0, limite);
  return (
    <section className="ed-arrivees" id="arrivees" aria-labelledby="t-arrivees">
      <p className="es-lab" id="t-arrivees" style={{ margin: 0 }}>{titre}</p>
      {recent && (
        <div className="ed-bienvenue">
          <b>Bienvenue à la maison{prenom ? `, ${prenom}` : ''} !</b>
          <p>{moi?.mineur
            ? 'Votre famille a été prévenue de votre arrivée.'
            : moi && moi.nom_rempli === false
            ? 'Ajoutez votre prénom et votre nom dans « Mes informations » : les membres seront prévenus de votre arrivée.'
            : `Les membres ont reçu la nouvelle : « ${prenom ?? 'Vous'} a rejoint la maison ». Ils peuvent vous faire coucou ou vous écrire.`}</p>
          {!!coucousRecents.length && (<>
            <p>{coucousRecents.length > 1 ? `${coucousRecents.length} membres vous ont fait coucou :` : 'Un membre vous a fait coucou :'}</p>
            <ul className="ed-coucous">
              {coucousRecents.slice(0, 5).map((c) => (
                <li key={c.de}><span><b>{c.nom || c.prenom || 'Un membre'}</b></span>
                  <button type="button" className="ed-btn contour petit" onClick={async () => {
                    setErr('');
                    const e = await ouvrirConversation(sb, c.de, c.nom || c.prenom || '', c.canal_id);
                    if (e) setErr(e);
                  }}>Répondre</button></li>))}
            </ul>
          </>)}
        </div>)}
      {!recent && !!coucousRecents.length && (
        <p className="ed-meta">{coucousRecents.length > 1 ? `${coucousRecents.length} membres vous ont fait coucou.` : `${coucousRecents[0].prenom ?? 'Un membre'} vous a fait coucou.`}</p>)}
      {vus.map((a) => (
        <CarteArrivee key={a.profil_id} arrivee={a}
          coucou={async (x) => { const { error } = await faireCoucou(sb, x.profil_id); if (error) return messageBase(error, 'Le coucou n’est pas parti. Réessayez.'); }}
          message={async (x) => { setErr(''); const e = await ouvrirConversation(sb, x.profil_id, [x.prenom, x.nom].filter(Boolean).join(' ')); if (e) setErr(e); }} />))}
      {liste.length > limite && (
        <button type="button" className="ed-lien" aria-expanded={tout} onClick={() => setTout(!tout)}>
          {tout ? 'Réduire' : `Voir les ${liste.length} nouvelles arrivées`}</button>)}
      {err && <p className="ed-erreur" role="alert">{err}</p>}
    </section>
  );
}
