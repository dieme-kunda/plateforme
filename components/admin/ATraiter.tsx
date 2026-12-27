'use client';
// Bloc « À traiter » du back-office (mes_a_traiter, lot 0, + mes_a_traiter_parcours) : en tête du Tableau et de « Mon pôle »,
// trié retard d'abord. Le même résultat alimente le compteur de la navigation (une seule lecture partagée).
import { useEffect, useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { POLES } from '@/lib/donnees';
import { EVT_NOTIF, ouvrirLien } from '@/components/Notifications';
import '@/components/notifications.css';
import { Ico, useAdmin } from './outils';
import { paramDossier } from '@/lib/dossier';
import { toast } from '@/components/Toast';

export type LigneATraiter = { type: string; titre: string; pole_id: string | null; depuis: string | null; en_retard: boolean | null; qui: string | null; url: string | null; bouton: string | null;
  // Dossier de la personne (renvoyés par mes_a_traiter après la mise à jour de la base ; absents avant) :
  personne_id?: string | null; profil_id?: string | null; prenom?: string | null; pour_prenom?: string | null; demande_id?: string | null };
type Etat = { lignes: LigneATraiter[] | null; erreur: boolean };

let etat: Etat = { lignes: null, erreur: false };
let abonnes = 0;
let arret: (() => void) | null = null;
let enCours: Promise<void> | null = null;
const ecouteurs = new Set<() => void>();

const trier = (a: LigneATraiter, b: LigneATraiter) =>
  Number(!!b.en_retard) - Number(!!a.en_retard)
  || (a.depuis ? +new Date(a.depuis) : Infinity) - (b.depuis ? +new Date(b.depuis) : Infinity);

/** Relit mes_a_traiter (les appels simultanés n'en font qu'un). */
export function rafraichirATraiter() {
  if (enCours) return enCours;
  enCours = (async () => {
    const sb = createClient();
    // Parcours de réponse (parcours_reponse_v2.sql) : mes tâches internes, dossiers dont l'échéance tombe, tâches en retard du pôle,
    // contenus à revoir. Même forme que mes_a_traiter ; si la base n'a pas encore la fonction, on l'ignore sans bruit.
    const [{ data, error }, parcours] = await Promise.all([
      sb.rpc('mes_a_traiter'),
      sb.rpc('mes_a_traiter_parcours').then((r) => r, () => ({ data: null, error: true })),
    ]);
    const base = (data ?? []) as LigneATraiter[];
    const enMain = new Set(base.filter((l) => l.demande_id).map((l) => l.demande_id));
    const enPlus = (!parcours.error && Array.isArray(parcours.data) ? (parcours.data as LigneATraiter[]) : [])
      .filter((l) => !(l.type === 'dossier_echeance' && l.demande_id && enMain.has(l.demande_id))); // déjà listée par « Prendre en charge » ou « Répondre »
    etat = error ? { lignes: etat.lignes, erreur: true } : { lignes: [...base, ...enPlus].sort(trier), erreur: false };
    ecouteurs.forEach((f) => f());
  })().finally(() => { enCours = null; });
  return enCours;
}

function demarrer() {
  rafraichirATraiter();
  const f = () => rafraichirATraiter();
  window.addEventListener(EVT_NOTIF, f); // une nouvelle notification = souvent une nouvelle chose à traiter
  const t = setInterval(f, 120000);
  return () => { window.removeEventListener(EVT_NOTIF, f); clearInterval(t); };
}
function sAbonner(f: () => void) {
  ecouteurs.add(f);
  if (abonnes++ === 0) arret = demarrer();
  return () => { ecouteurs.delete(f); if (--abonnes === 0) { arret?.(); arret = null; } };
}
const sansAbonnement = () => () => {};
const VIDE: Etat = { lignes: null, erreur: false };

/** Lignes « À traiter » de la personne connectée. `actif` faux : rien n'est demandé à la base. */
export function useATraiter(actif = true): Etat {
  return useSyncExternalStore(actif ? sAbonner : sansAbonnement, () => (actif ? etat : VIDE), () => VIDE);
}

const nomPole = (id?: string | null) => (id ? POLES.find((p) => p.id === id)?.nom ?? id : '');
function depuisQuand(iso: string) {
  const h = (Date.now() - +new Date(iso)) / 3600e3;
  if (h < 1) return 'depuis moins d’une heure';
  if (h < 24) return `depuis ${Math.floor(h)} h`;
  const j = Math.floor(h / 24);
  return `depuis ${j} jour${j > 1 ? 's' : ''}`;
}

/**
 * Bloc « À traiter ». `pole` : seulement les lignes de ce pôle (et, avec `sansPole`, celles qui ne dépendent d'aucun pôle).
 * `siErreur` : ce qui s'affiche si la liste ne se charge pas (par défaut, un court message).
 */
export default function BlocATraiter({ pole, sansPole, titre = 'À traiter', siErreur }: { pole?: string; sansPole?: boolean; titre?: string; siErreur?: 'rien' }) {
  const { gouv, aller } = useAdmin();
  const { lignes, erreur } = useATraiter();
  useEffect(() => { rafraichirATraiter(); }, []); // à chaque ouverture de l'écran : la liste à jour
  if (erreur && !lignes && siErreur === 'rien') return null;
  const liste = (lignes ?? []).filter((l) => !pole || l.pole_id === pole || (sansPole && !l.pole_id));

  // Hors bureau, la page « Demandes » n'existe pas : une demande s'ouvre dans le tableau de son pôle
  const ouvrir = (l: LigneATraiter) => {
    let url = l.url || '/admin';
    const m = !gouv && l.pole_id ? url.match(/#demandes\/(.+)$/) : null;
    if (m) url = `/admin#pole/${l.pole_id}/${m[1]}`;
    ouvrirLien(url);
  };

  const accueillir = async (l: LigneATraiter) => {
    const id = (l.url ?? '').split('#dossier/m/')[1]?.split('/')[0];
    if (!id) return;
    const { error } = await createClient().rpc('marquer_accueilli', { p_profil: id });
    if (error) { toast(error.message || 'Cela n’a pas pu être enregistré.', { type: 'err' }); return; }
    toast('Accueil noté. La ligne disparaît pour tout le bureau.', { type: 'ok' });
    rafraichirATraiter();
  };

  return (
    <section aria-labelledby="t-a-traiter" className="ad-pile">
      <h2 id="t-a-traiter" className="ad-h2">{titre} {liste.length > 0 && <span className="ad-compte">{liste.length}</span>}</h2>
      {lignes === null ? (erreur ? <p className="muted">La liste « À traiter » n’a pas pu être chargée. Vérifiez la connexion, puis rechargez la page.</p> : <p className="muted" role="status">Chargement…</p>)
        : !liste.length ? <p className="muted">Rien à traiter pour le moment. Tout est à jour.</p> : (
          <ul className="ad-a-traiter">
            {liste.map((l, i) => {
              const meta = [l.depuis ? depuisQuand(l.depuis) : '', !pole && l.pole_id ? `Pôle ${nomPole(l.pole_id)}` : '', l.qui ? `En main : ${l.qui}` : ''].filter(Boolean).join(' · ');
              return (
                <li key={`${l.type}-${l.url}-${i}`} className={l.en_retard ? 'err' : ''}>
                  <span className="ad-point" aria-hidden="true" />
                  <span className="ad-at-txt"><b>{l.titre}</b>{meta && <span className="nt-at-meta">{meta}</span>}</span>
                  {l.pour_prenom && <span className="pastille">Pour : {l.pour_prenom}</span>}
                  {l.en_retard && <span className="pastille err">En retard</span>}
                  {(() => { const p = paramDossier({ personne: l.personne_id, profil: l.profil_id, demande: l.demande_id }); return p
                    ? <button type="button" className="btn sm o" onClick={() => aller('dossier', p)}><Ico n="dossier" taille={22} /> Dossier de {l.prenom || 'la personne'}</button> : null; })()}
                  <button type="button" className="btn sm o" onClick={() => ouvrir(l)}>{l.bouton || 'Ouvrir'}</button>
                  {/* L4 (bureau A2) : accueillir un nouvel inscrit en un geste ; la ligne disparaît pour tout le bureau */}
                  {l.type === 'nouvel_inscrit' && /#dossier\/m\//.test(l.url ?? '') && <button type="button" className="btn sm" onClick={() => accueillir(l)}><Ico n="ok" taille={22} /> Accueilli·e</button>}
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}
