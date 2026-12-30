'use client';
// Communication (30/12, constat P30-3) : un seul parcours pour tout envoi groupé, depuis la Diffusion comme depuis
// « Écrire aux membres » : nombre de destinataires, aperçu sur le téléphone, envoi d'essai à soi-même, heure programmée,
// confirmation, puis suivi « Lu par N / total ». Base : communication.sql (compter_destinataires, envoi_essai_moi,
// programmer_envoi, annuler_envoi_programme, suivi_envois). Base sans ces fonctions : le compteur et le suivi se taisent.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { confirmer } from '@/components/Confirmer';
import { toast } from '@/components/Toast';
import './envoi.css';

export const LIB_CIBLE: Record<string, string> = {
  tous: 'Tous les membres', carte_active: 'Les porteurs de la carte', sans_carte: 'Les membres sans carte', village: 'Un village', pole: 'Un pôle',
  activite: 'Les inscrits à l’activité', nouveaux: 'Les nouveaux membres (7 jours)', bureau: 'Le bureau',
};
const absente = (e: { code?: string } | null) => !!e && (e.code === 'PGRST202' || e.code === '42883');
const msg = (e: { message?: string } | null, repli: string) => (e?.message && !/^[A-Z0-9]{5}$/.test(e.message) ? e.message : repli);

/** « 291 personnes recevront ce message » (compter_destinataires : la Communication aussi). null = inconnu. */
export function useCompteur(cible: string | null | undefined, valeur?: string | null) {
  const [nb, setNb] = useState<number | null>(null);
  const [calcul, setCalcul] = useState(false);
  useEffect(() => {
    if (!cible || (['village', 'pole', 'activite'].includes(cible) && !valeur)) { setNb(null); return; }
    let fini = false; setCalcul(true);
    const t = setTimeout(async () => {
      const { data, error } = await createClient().rpc('compter_destinataires', { p_cible: cible, p_valeur: valeur || null });
      if (fini) return;
      setCalcul(false); setNb(error ? null : Number(data ?? 0));
    }, 250);
    return () => { fini = true; clearTimeout(t); };
  }, [cible, valeur]);
  return { nb, calcul };
}

export const phraseNb = (nb: number | null, calcul = false) => calcul ? 'Calcul du nombre de destinataires…'
  : nb === null ? 'Choisissez les destinataires.' : nb === 0 ? 'Personne ne correspond.' : `${nb} personne${nb > 1 ? 's' : ''} recevr${nb > 1 ? 'ont' : 'a'} ce message.`;

/** L'aperçu de la notification, comme sur le téléphone. */
export function ApercuNotif({ titre, corps }: { titre: string; corps?: string | null }) {
  return (
    <div className="env-apercu" aria-label="Aperçu sur le téléphone">
      <img src="/img/monogramme-96.webp" alt="" width={36} height={36} />
      <div><b>{titre.trim() || 'Titre du message'}</b><p>{(corps ?? '').trim() || 'Le texte apparaît ici.'}</p></div>
    </div>
  );
}

/** Date et heure de Paris par défaut : demain 10 h (format de l'input datetime-local). */
const demainDixHeures = () => {
  const d = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  return `${d}T10:00`;
};
/** « 2027-01-10T10:00 » (heure de Paris) → instant ISO. */
export function instantParis(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const paris = new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const ecart = paris.getTime() - new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
  return new Date(utc - ecart).toISOString();
}
const heureMots = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  .replace(':', ' h ').replace(/ h 00$/, ' h');

export type Moment = { mode: 'maintenant' | 'programme'; le: string };
export const MOMENT_DEPART = (): Moment => ({ mode: 'maintenant', le: demainDixHeures() });

/** Envoyer maintenant, ou programmer (8 h – 21 h, heure de Paris). */
export function ChoixMoment({ m, changer, peutProgrammer }: { m: Moment; changer: (m: Moment) => void; peutProgrammer: boolean }) {
  if (!peutProgrammer) return null;
  return (
    <fieldset className="env-moment">
      <legend>Quand ?</legend>
      <div className="env-puces" role="radiogroup" aria-label="Quand envoyer">
        <button type="button" role="radio" aria-checked={m.mode === 'maintenant'} onClick={() => changer({ ...m, mode: 'maintenant' })}>Maintenant</button>
        <button type="button" role="radio" aria-checked={m.mode === 'programme'} onClick={() => changer({ ...m, mode: 'programme' })}>À une heure choisie</button>
      </div>
      {m.mode === 'programme' && (
        <label className="env-champ"><span>Date et heure (heure de Paris, entre 8 h et 21 h)</span>
          <input type="datetime-local" value={m.le} step={900} onChange={(e) => changer({ ...m, le: e.target.value })} /></label>)}
    </fieldset>
  );
}

/** « M'envoyer un essai » : la notification arrive seulement chez moi, avec « [Essai] ». */
export function BoutonEssai({ titre, corps, url, cible, valeur, className }: { titre: string; corps?: string | null; url?: string | null; cible?: string; valeur?: string | null; className?: string }) {
  const [envoi, setEnvoi] = useState(false);
  return (
    <button type="button" className={className ?? 'env-lien'} disabled={envoi || titre.trim().length < 3} onClick={async () => {
      setEnvoi(true);
      const { error } = await createClient().rpc('envoi_essai_moi', { p_titre: titre, p_corps: corps || null, p_url: url || '/espace', p_cible: cible ?? null, p_valeur: valeur ?? null });
      setEnvoi(false);
      if (error) toast(absente(error) ? 'L’envoi d’essai arrive avec la mise à jour de la base.' : msg(error, 'L’essai n’est pas parti.'), { type: 'err' });
      else toast('Essai envoyé : regardez votre cloche (et votre téléphone). Touchez la notification pour vérifier le lien.', { type: 'ok' });
    }}>{envoi ? 'Envoi de l’essai…' : 'M’envoyer un essai'}</button>
  );
}

/** La confirmation avant tout envoi groupé (maintenant ou programmé). */
export async function confirmerEnvoi({ nb, titre, cible, nomValeur, m }: { nb: number; titre: string; cible: string; nomValeur?: string | null; m: Moment }) {
  const iso = m.mode === 'programme' ? instantParis(m.le) : null;
  return confirmer({
    question: iso ? `Programmer l’envoi à ${nb} personne${nb > 1 ? 's' : ''} ?` : `Envoyer à ${nb} personne${nb > 1 ? 's' : ''} ?`,
    detail: `« ${titre.trim()} » — ${LIB_CIBLE[cible] ?? cible}${nomValeur ? ` : ${nomValeur}` : ''}.${iso ? ` Départ ${heureMots(iso)}.` : ''} Trois envois groupés par jour au plus ; l’envoi est inscrit au journal.`,
    oui: iso ? 'Programmer' : 'Envoyer', non: 'Revenir',
  });
}

/** Programmer : un message préparé (p_id) ou un nouveau. Renvoie un message d'erreur, ou null. */
/** Convocation à l'AG : `modele: 'convocation'` et `agLe` (AAAA-MM-JJ) : la base vérifie les 15 jours depuis le départ et garde le type ag.convocation. */
export async function programmer(a: { id?: string | null; cible: string; valeur?: string | null; titre: string; corps?: string | null; url?: string | null; m: Moment; modele?: string | null; agLe?: string | null }) {
  const le = instantParis(a.m.le);
  if (!le) return 'Choisissez la date et l’heure.';
  const { error } = await createClient().rpc('programmer_envoi', { p_id: a.id ?? null, p_cible: a.cible, p_valeur: a.valeur ?? null, p_titre: a.titre.trim(),
    // texte vidé : '' (la base garde le texte préparé seulement si p_corps est absent)
    p_corps: (a.corps ?? '').trim(), p_url: a.url ?? '/espace', p_le: le, p_modele: a.modele ?? null, p_ag_le: a.agLe || null });
  if (error) return absente(error) ? 'L’envoi programmé arrive avec la mise à jour de la base.' : msg(error, 'L’envoi n’a pas pu être programmé.');
  return null;
}

type Suivi = { peut_envoyer: boolean; envois: { id: string; le: string; auteur: string | null; cible: string; titre: string; nb: number; lus: number }[];
  programmes: { id: string; titre: string; cible: string; le: string; par: string | null; nb: number }[] };
const abonnesSuivi = new Set<() => void>();
/** Après un envoi : le suivi se recharge partout où il est affiché. */
export const rechargerSuivi = () => abonnesSuivi.forEach((f) => f());

/** Le suivi des envois : programmés (annulables par le bureau) et derniers envois « Lu par N / total ». */
export function SuiviEnvois({ titre = 'Suivi des envois', limite = 8 }: { titre?: string; limite?: number }) {
  const [s, setS] = useState<Suivi | null>(null);
  const [absent, setAbsent] = useState(false);
  const vivant = useRef(true);
  const charger = useCallback(async () => {
    const { data, error } = await createClient().rpc('suivi_envois', { p_limite: limite });
    if (!vivant.current) return;
    if (error) { if (absente(error) || error.code === '42501') setAbsent(true); return; }
    setS(data as Suivi);
  }, [limite]);
  useEffect(() => { vivant.current = true; charger(); abonnesSuivi.add(charger); return () => { vivant.current = false; abonnesSuivi.delete(charger); }; }, [charger]);
  if (absent) return null;
  const annuler = async (id: string, t: string) => {
    if (!(await confirmer({ question: `Annuler l’envoi programmé « ${t} » ?`, oui: 'Annuler l’envoi', non: 'Le garder' }))) return;
    const { data, error } = await createClient().rpc('annuler_envoi_programme', { p_id: id });
    if (error) { toast(msg(error, 'L’envoi n’a pas pu être annulé.'), { type: 'err' }); return; }
    toast(data === 'propose' ? 'Envoi annulé : le message revient « à relire et envoyer » dans la Diffusion.' : 'Envoi annulé.', { type: 'ok' });
    charger();
  };
  return (
    <section className="env-suivi" aria-labelledby="env-suivi-t">
      <h2 id="env-suivi-t">{titre}</h2>
      {!s ? <p className="env-meta" role="status">Chargement…</p> : (<>
        {s.programmes.length > 0 && (
          <ul className="env-liste" aria-label="Envois programmés">
            {s.programmes.map((p) => (
              <li key={p.id}>
                <div><b>{p.titre}</b><span>Programmé {heureMots(p.le)} · {LIB_CIBLE[p.cible] ?? p.cible} · {p.nb} personne{p.nb > 1 ? 's' : ''}{p.par ? ` · ${p.par}` : ''}</span></div>
                {s.peut_envoyer ? <button type="button" className="env-lien env-annuler" onClick={() => annuler(p.id, p.titre)}>Annuler</button> : <span className="env-pastille">Programmé</span>}
              </li>))}
          </ul>)}
        {s.envois.length ? (
          <ul className="env-liste" aria-label="Derniers envois">
            {s.envois.map((e) => {
              const part = e.nb ? Math.round((100 * (e.lus ?? 0)) / e.nb) : 0;
              return (
                <li key={e.id}>
                  <div><b>{e.titre}</b><span>{new Date(e.le).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short' })} · {LIB_CIBLE[e.cible] ?? e.cible}{e.auteur ? ` · ${e.auteur}` : ''}</span></div>
                  <span className="env-pastille" title={`${part} % ont ouvert la notification`}>Lu par {e.lus ?? 0} / {e.nb}</span>
                </li>);
            })}
          </ul>) : <p className="env-meta">Aucun envoi groupé pour le moment.</p>}
      </>)}
    </section>
  );
}
