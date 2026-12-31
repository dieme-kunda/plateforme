'use client';
/**
 * Écrans de Moi (V8, lot L3) : Notifications et e-mails, Mes données, Supprimer mon compte, Sécurité, Une personne m'aide.
 * Adresses : /espace#moi/notifications, #moi/donnees, #moi/supprimer, #moi/securite, #moi/aidant (lues par Moi.tsx).
 * SQL : L3 (mes_reglages_notif, regler_notif*, notification_essai, mes_donnees) ; L4 (demander_suppression_compte,
 * annuler_suppression_compte, nouveau_qr_carte, mes_blocages, debloquer_membre) ; L9 (demander_rgpd) ; L10 (mes_aidants,
 * designer_aidant). Chaque écran a un repli propre quand la fonction n'existe pas encore en base.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { confirmer } from '@/components/Confirmer';
import { messageErreur } from '@/components/famille/commun';
import { fmtDate } from '@/lib/donnees';
import { type Aller, Picto, type R, URGENCE, URGENCE_TEL } from './base';
import { Notifications as EtatTelephone } from './Accueil';
import { envoyerNotificationTest } from '@/lib/push';
import './moi.css';

// activites (30/12) : 'aider' = « Je veux aider » (JeVeuxAider.tsx) ; coups_de_main (30/12) : 'talents' = « Ce que je sais faire »
export type EcranMoi = 'notifications' | 'donnees' | 'supprimer' | 'securite' | 'aidant' | 'activites' | 'sonnerie' | 'aider' | 'talents';
export const ECRANS_MOI: EcranMoi[] = ['notifications', 'donnees', 'supprimer', 'securite', 'aidant', 'activites', 'sonnerie', 'aider', 'talents'];
const CONTACT = 'contactdiemekunda@gmail.com';

/** La fonction n'existe pas (encore) en base : on montre le repli, pas une erreur. */
export const absente = (e: any) => !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01' || e.code === 'PGRST205'
  || /could not find the (function|table)|does not exist|schema cache/i.test(e.message ?? ''));

function Titre({ t, d }: { t: string; d?: string }) {
  return <header className="moi-ecran-tete"><h2>{t}</h2>{d && <p>{d}</p>}</header>;
}
function Interrupteur({ t, d, coche, changer, off }: { t: string; d?: string; coche: boolean; changer: (v: boolean) => void; off?: boolean }) {
  return (
    <label className="moi-inter">
      <span><b>{t}</b>{d && <small>{d}</small>}</span>
      <input type="checkbox" role="switch" checked={coche} disabled={off} onChange={(e) => changer(e.target.checked)} />
    </label>
  );
}

/* ================================================================ Notifications et e-mails */
type Cat = { categorie: string; titre: string; aide: string; mode_push: 'immediat' | 'resume' | 'jamais'; email: boolean };
type Reglages = { heures_calmes: boolean; calme_debut: number; calme_fin: number; email_actif: boolean; plafond_jour: number; fuseau?: string | null;
  email?: string | null; appareils: number; categories: Cat[]; urgences: string };
const MODES: [Cat['mode_push'], string][] = [['immediat', 'Tout de suite'], ['resume', 'Dans le résumé du soir'], ['jamais', 'Jamais (cloche seulement)']];

export function EcranNotifications({ p, recharger }: { p: R; recharger: () => Promise<void> }) {
  const sb = useMemo(() => createClient(), []);
  const [r, setR] = useState<Reglages | null>(null);
  const [repli, setRepli] = useState(false);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    sb.rpc('mes_reglages_notif').then(({ data, error }) => {
      if (error) { if (absente(error)) setRepli(true); else setErr('Vos réglages ne se chargent pas. Vérifiez la connexion, puis réessayez.'); return; }
      setR(data as Reglages);
    });
  }, [sb]);
  const enregistrer = async (appel: PromiseLike<{ data: unknown; error: any }>, avant: Reglages) => {
    const { data, error } = await appel;
    if (error) { setR(avant); toast(messageErreur(error), { type: 'err' }); return; }
    setR(data as Reglages); toast('C’est enregistré.');
  };
  const regler = (c: Cat, mode: Cat['mode_push'], email: boolean) => {
    if (!r) return;
    const avant = r;
    setR({ ...r, categories: r.categories.map((x) => (x.categorie === c.categorie ? { ...x, mode_push: mode, email } : x)) });
    enregistrer(sb.rpc('regler_notif', { p_categorie: c.categorie, p_mode: mode, p_email: email }), avant).then(() => { if (c.categorie === 'annonces') recharger(); });
  };
  const general = (x: Partial<Reglages>) => {
    if (!r) return;
    const avant = r;
    setR({ ...r, ...x });
    enregistrer(sb.rpc('regler_notif_general', {
      p_heures_calmes: x.heures_calmes ?? null, p_email_actif: x.email_actif ?? null,
      p_calme_debut: x.calme_debut ?? null, p_calme_fin: x.calme_fin ?? null, p_plafond_jour: x.plafond_jour ?? null,
    }), avant);
  };
  // notifications_activation : « M'envoyer une notification de test » (envoyer_notification_test + envoi immédiat par
  // /api/notifier/essai ; repli : notification_essai, dans les 2 minutes). L'essai sonne même la nuit : c'est vous qui le demandez.
  const essai = async () => {
    setEnvoi(true);
    try {
      const r = await envoyerNotificationTest(sb);
      toast(!r.appareils ? 'Aucun téléphone n’est encore abonné : activez d’abord les notifications ci-dessus. La notification est dans la cloche.'
        : r.direct ? 'C’est parti : elle arrive dans quelques secondes. Votre téléphone doit sonner ou vibrer.'
        : 'C’est parti : elle arrive dans les 2 minutes. Elle est aussi dans la cloche.');
    } catch (e: any) { toast(e?.message || 'L’essai n’a pas pu partir. Réessayez dans un instant.', { type: 'err' }); }
    setEnvoi(false);
  };

  // Repli : SQL du lot pas encore appliqué → l'interrupteur d'avant (« Nouvelles par e-mail »)
  const [nouvelles, setNouvelles] = useState(!!p.consentement_nouvelles);
  const basculerNouvelles = async (v: boolean) => {
    setNouvelles(v);
    const { error } = await sb.from('profils').update({ consentement_nouvelles: v }).eq('id', p.id);
    if (error) { setNouvelles(!v); toast(messageErreur(error), { type: 'err' }); return; }
    toast('C’est enregistré.'); recharger();
  };

  const heures = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => de + i);
  const autreFuseau = r?.fuseau && r.fuseau !== 'Europe/Paris';
  return (
    <div className="es-pile moi moi-ecran">
      <Titre t="Notifications et e-mails" d="Choisissez ce qui sonne sur votre téléphone et ce qui arrive par e-mail. Tout reste aussi dans la cloche, en haut de l’écran." />
      <section aria-labelledby="nt-tel"><p className="es-lab" id="nt-tel">Ce téléphone</p>
        <div className="moi-blocs"><EtatTelephone toujours /></div>
        {!repli && <button type="button" className="btn o moi-essai" disabled={envoi} onClick={essai}>{envoi ? 'Envoi…' : 'M’envoyer une notification de test'}</button>}
        <ul className="moi-liste" style={{ marginTop: 12 }}><li><button type="button" onClick={() => { location.hash = 'moi/sonnerie'; }}>
          <Picto n="cloche" /><span><b>Sonnerie, vibreur ou silencieux</b><small>Ça n’a pas sonné ? Les réglages du téléphone, pas à pas</small></span><Picto n="chevron" className="chev" /></button></li></ul>
      </section>

      {err && <p className="erreur" role="alert">{err}</p>}
      {repli ? (
        <section aria-labelledby="nt-mail"><p className="es-lab" id="nt-mail">E-mails</p>
          <ul className="moi-liste"><li><Interrupteur t="Nouvelles par e-mail" d="Les nouvelles générales de la maison" coche={nouvelles} changer={basculerNouvelles} /></li></ul>
          <p className="muted small">Les réglages par type de notification arrivent bientôt. Rien ne sonne la nuit (21 h – 8 h), sauf un deuil ou une urgence.</p>
        </section>
      ) : !r ? (!err && <p className="muted" role="status">Chargement…</p>) : (
        <>
          <section aria-labelledby="nt-cats"><p className="es-lab" id="nt-cats">Ce que je reçois</p>
            <ul className="moi-cats">
              {r.categories.map((c) => (
                <li key={c.categorie} className="moi-cat">
                  <div><b>{c.titre}</b><small>{c.aide}</small>
                    {/* Vague 6 (P80-1) : la convocation à l'AG (statuts, art. 18) arrive toujours, comme un deuil */}
                    {c.categorie === 'annonces' && <small>La convocation à l’assemblée générale arrive toujours, sur le téléphone et par e-mail, même si vous coupez les annonces.</small>}
                    {c.categorie === 'messages' && <small>Pour couper une seule conversation ou un groupe bavard : « ⋮ » dans la conversation, puis « Sourdine ».</small>}</div>
                  <div className="puces" role="group" aria-label={`${c.titre} : sur le téléphone`}>
                    {MODES.map(([m, l]) => <button key={m} type="button" className="puce-choix" aria-pressed={c.mode_push === m} onClick={() => regler(c, m, c.email)}>{l}</button>)}
                  </div>
                  <Interrupteur t="Aussi par e-mail" coche={c.email && r.email_actif} off={!r.email_actif} changer={(v) => regler(c, c.mode_push, v)}
                    d={!r.email_actif ? 'Les e-mails sont coupés (plus bas)' : c.categorie === 'annonces' ? 'Les nouvelles générales de la maison' : undefined} />
                </li>))}
            </ul>
          </section>

          <section aria-labelledby="nt-calme"><p className="es-lab" id="nt-calme">Calme la nuit</p>
            <ul className="moi-liste">
              <li><Interrupteur t="Pas de sonnerie la nuit" d={autreFuseau ? `À l’heure de votre téléphone (${r.fuseau}). Ce qui arrive attend le matin, en un seul message.` : 'Ce qui arrive la nuit attend le matin, en un seul message.'}
                coche={r.heures_calmes} changer={(v) => general({ heures_calmes: v })} /></li>
              {r.heures_calmes && (
                <li><div className="moi-heures">
                  <label className="champ"><span>De</span>
                    <select className="input" value={r.calme_debut} onChange={(e) => general({ calme_debut: Number(e.target.value) })}>
                      {heures(19, 23).map((h) => <option key={h} value={h}>{h} h</option>)}</select></label>
                  <label className="champ"><span>À</span>
                    <select className="input" value={r.calme_fin} onChange={(e) => general({ calme_fin: Number(e.target.value) })}>
                      {heures(6, 10).map((h) => <option key={h} value={h}>{h} h</option>)}</select></label>
                </div></li>)}
              <li><div className="moi-heures">
                <label className="champ"><span>Sonneries par jour, au plus</span>
                  <select className="input" value={r.plafond_jour} onChange={(e) => general({ plafond_jour: Number(e.target.value) })}>
                    {[1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
                <small className="muted">Au-delà, le reste va dans le résumé de 18 h. Les messages privés et les réponses à vos demandes ne comptent pas dans cette limite.</small>
              </div></li>
            </ul>
          </section>

          <section aria-labelledby="nt-mails"><p className="es-lab" id="nt-mails">E-mails</p>
            <ul className="moi-liste">
              <li><Interrupteur t="Recevoir des e-mails de la maison" d={r.email ? `À l’adresse ${r.email}. Chaque e-mail a un lien pour ne plus en recevoir.` : 'Chaque e-mail a un lien pour ne plus en recevoir.'}
                coche={r.email_actif} changer={(v) => general({ email_actif: v })} /></li>
            </ul>
            <p className="muted small">Un e-mail ne contient jamais le contenu de vos demandes ni de vos messages : seulement un titre et un lien vers votre espace.</p>
            {/* Décision du président (30/12) : la convocation à l'AG part aussi par e-mail à qui a coupé ses e-mails (statuts, art. 18) */}
            <p className="muted small">Une seule exception : la convocation à l’assemblée générale vous est toujours envoyée par e-mail, même si vous coupez les e-mails. Les statuts de la maison l’exigent (article 18).</p>
          </section>
          <p className="moi-urgences" role="note">{r.urgences}</p>
        </>
      )}
    </div>
  );
}

/* ================================================================ Sonnerie, vibreur ou silencieux (notifications_activation) */
/** Page d'aide simple : un site ne choisit pas la sonnerie, c'est le téléphone. Les gestes pour iPhone et Android, puis l'appli. */
export function EcranSonnerie() {
  const sb = useMemo(() => createClient(), []);
  const [envoi, setEnvoi] = useState(false);
  const ios = typeof navigator !== 'undefined' && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const essai = async () => {
    setEnvoi(true);
    try {
      const r = await envoyerNotificationTest(sb);
      toast(!r.appareils ? 'Ce téléphone n’est pas encore abonné : activez d’abord les notifications (Moi, Notifications et e-mails).'
        : r.direct ? 'C’est parti : elle arrive dans quelques secondes.' : 'C’est parti : elle arrive dans les 2 minutes.');
    } catch (e: any) { toast(e?.message || 'L’essai n’a pas pu partir. Réessayez dans un instant.', { type: 'err' }); }
    setEnvoi(false);
  };
  const iphone = (
    <section aria-labelledby="so-ios" className="moi-sonnerie"><h3 id="so-ios">Sur iPhone</h3>
      <ol className="moi-gestes">
        <li>Ouvrez <b>Réglages</b>, puis <b>Notifications</b>.</li>
        <li>Touchez <b>Diémé Kunda</b> dans la liste. Il n’y est pas ? Ajoutez d’abord l’icône à l’écran d’accueil et ouvrez-la une fois.</li>
        <li>Activez <b>« Autoriser les notifications »</b>.</li>
        <li>À <b>« Distribution »</b>, choisissez <b>« Immédiate »</b>, pas « Résumé programmé » (sinon elles attendent l’heure du résumé, sans sonner).</li>
        <li>Activez <b>Sons</b> et cochez <b>Bannières</b> (et « Écran verrouillé »).</li>
        <li>Vérifiez le <b>bouton silence</b> sur le côté du téléphone (ou le bouton Action) : en mode silence, l’iPhone vibre mais ne sonne pas.</li>
        <li>Vérifiez la <b>Concentration</b> (la lune, « Ne pas déranger », Sommeil) : dans le Centre de contrôle, elle doit être éteinte, ou laisser passer Diémé Kunda.</li>
      </ol>
      <p className="muted small">Le son est celui des notifications de votre iPhone : un site ne peut pas en choisir un autre.</p>
    </section>);
  const android = (
    <section aria-labelledby="so-and" className="moi-sonnerie"><h3 id="so-and">Sur Android</h3>
      <ol className="moi-gestes">
        <li>Le plus simple : quand une notification Diémé Kunda arrive, <b>appuyez longtemps</b> dessus.</li>
        <li>Choisissez <b>« Par défaut »</b> (son et vibreur), ou <b>« Silencieux »</b> si vous préférez.</li>
        <li>Sinon : <b>Paramètres</b>, <b>Applications</b> (ou <b>Notifications</b>), <b>Diémé Kunda</b> (ou <b>Chrome</b>), <b>Notifications</b>.</li>
        <li>Là, réglez <b>Son</b>, <b>Vibreur</b> ou <b>Silencieux</b>, et autorisez l’affichage en haut de l’écran.</li>
        <li>Vérifiez que <b>« Ne pas déranger »</b> est éteint, et que le volume des notifications n’est pas à zéro.</li>
      </ol>
    </section>);
  return (
    <div className="es-pile moi moi-ecran">
      <Titre t="Sonnerie, vibreur ou silencieux" d="Diémé Kunda envoie la notification. C’est votre téléphone qui décide s’il sonne, s’il vibre ou s’il reste silencieux." />
      {ios ? <>{iphone}{android}</> : <>{android}{iphone}</>}
      <section aria-labelledby="so-app" className="moi-sonnerie"><h3 id="so-app">Dans l’appli</h3>
        <p>Trop de sonneries ? Dans <b>Moi</b>, <b>Notifications et e-mails</b>, coupez une catégorie (par exemple les annonces) ou choisissez « Dans le résumé du soir ». Rien ne sonne la nuit (21 h – 8 h), sauf un deuil ou une urgence.</p>
        <button type="button" className="btn o" onClick={() => { location.hash = 'moi/notifications'; }}>Régler mes notifications</button>
      </section>
      <section aria-labelledby="so-test" className="moi-sonnerie"><h3 id="so-test">Essayer</h3>
        <p>Après un réglage, faites un essai : la notification arrive tout de suite, même la nuit.</p>
        <button type="button" className="btn" disabled={envoi} onClick={essai}>{envoi ? 'Envoi…' : 'M’envoyer une notification de test'}</button>
      </section>
    </div>
  );
}

/* ================================================================ Mes données */
const LIB_COMPTE: [string, string][] = [
  ['prenom', 'Prénom'], ['nom', 'Nom'], ['nom_usage', 'Nom d’usage'], ['numero_membre', 'N° de membre'], ['email', 'E-mail'], ['telephone', 'Téléphone'],
  ['date_naissance', 'Date de naissance'], ['ville', 'Ville'], ['departement', 'Département'], ['pays', 'Pays'], ['village', 'Village'], ['village2', 'Second village'],
  ['metier', 'Métier'], ['activite', 'Activité'], ['langues', 'Langues'], ['competences', 'Compétences'], ['disponibilites', 'Disponibilités'], ['apport', 'Ce que j’apporte'],
  ['statut', 'Carte'], ['carte_valide_jusquau', 'Carte valable jusqu’au'], ['created_at', 'Compte créé le'],
];
const valeur = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v)) return fmtDate(v, { day: 'numeric', month: 'long', year: 'numeric' });
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
const STATUTS: Record<string, string> = { nouvelle: 'Reçue', en_cours: 'En cours', attente_famille: 'En attente de vous', resolue: 'Réglée', close: 'Fermée' };

function Bloc({ t, n, children }: { t: string; n?: number; children: React.ReactNode }) {
  return <details className="moi-donnee"><summary><b>{t}</b>{n !== undefined && <span className="pastille">{n}</span>}</summary><div>{children}</div></details>;
}

export function EcranDonnees({ p, aller, ouvrir }: { p: R; aller: Aller; ouvrir: (e: EcranMoi) => void }) {
  const sb = useMemo(() => createClient(), []);
  const [d, setD] = useState<R | null>(null);
  const [repli, setRepli] = useState(false);
  const [err, setErr] = useState('');
  const [demande, setDemande] = useState(false);
  useEffect(() => {
    sb.rpc('mes_donnees').then(({ data, error }) => {
      if (error) { if (absente(error)) setRepli(true); else setErr('Vos données ne se chargent pas. Vérifiez la connexion, puis réessayez.'); return; }
      setD(data as R);
    });
  }, [sb]);

  const telecharger = async () => {
    let contenu: R | null = d;
    if (!contenu) {
      // Repli (avant le SQL du lot) : l'export d'avant, fait depuis le téléphone
      const [a, b, c] = await Promise.all([sb.from('profils').select('*').eq('id', p.id).maybeSingle(), sb.rpc('ma_fiche_famille'),
        sb.from('paiements').select('numero_recu,objet,montant,moyen,sens,created_at').eq('profil_id', p.id)]);
      const { charte_signature, carte_jeton, ...profil } = (a.data ?? {}) as R; void charte_signature; void carte_jeton;
      contenu = { exporte_le: new Date().toISOString(), profil, famille: b.data, paiements: c.data };
    }
    const blob = new Blob([JSON.stringify(contenu, null, 2)], { type: 'application/json' });
    const l = document.createElement('a'); l.href = URL.createObjectURL(blob);
    l.download = `mes-donnees-dieme-kunda-${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })}.json`; l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 2000);
    toast('Le fichier est téléchargé.');
  };
  const imprimer = () => { document.querySelectorAll<HTMLDetailsElement>('.moi-donnee').forEach((x) => { x.open = true; }); setTimeout(() => window.print(), 50); };
  const copieComplete = async () => {
    const oui = await confirmer({ question: 'Demander une copie complète ?', detail: 'Le secrétariat relit les notes de l’équipe (pour protéger les autres personnes qui y sont citées), puis vous les communique. Réponse sous un mois.', oui: 'Oui, demander' });
    if (!oui) return;
    setDemande(true);
    const { error } = await sb.rpc('demander_rgpd', { p_type: 'acces', p_precision: 'Copie complète, notes et rapports de l’équipe compris' });
    setDemande(false);
    if (error && absente(error)) { location.href = `mailto:${CONTACT}?subject=${encodeURIComponent('Copie complète de mes données')}&body=${encodeURIComponent(`Bonjour, je demande une copie complète de mes données, notes de l’équipe comprises. N° de membre : ${p.numero_membre ?? ''}`)}`; return; }
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('Votre demande est enregistrée. Le secrétariat vous répond sous un mois.');
  };

  const compte: R = d?.compte ?? {};
  const durees: R = d?.durees_de_conservation ?? {};
  return (
    <div className="es-pile moi moi-ecran moi-donnees">
      <Titre t="Mes données" d="Tout ce que la maison garde sur vous. Vous pouvez le télécharger, le corriger, demander une copie complète ou la suppression de votre compte." />
      <div className="moi-actions">
        <button type="button" className="btn" onClick={telecharger}>Télécharger (fichier)</button>
        {d && <button type="button" className="btn o" onClick={imprimer}>Version imprimable</button>}
        <button type="button" className="btn o" onClick={() => aller('fiche')}>Corriger mes informations</button>
      </div>
      {err && <p className="erreur" role="alert">{err}</p>}
      {repli ? <p className="muted">Le détail s’affichera ici bientôt. Le fichier contient déjà votre fiche, votre famille et vos paiements.</p>
        : !d ? (!err && <p className="muted" role="status">Chargement…</p>) : (
        <div className="moi-donnees-liste">
          <Bloc t="Ce que vous nous avez dit">
            <dl className="moi-dl">{LIB_COMPTE.filter(([k]) => compte[k] !== undefined).map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{valeur(compte[k])}</dd></div>)}</dl>
            <p className="es-lab">Vos accords</p>
            <dl className="moi-dl">
              {[['repertoire', 'Apparaître dans le répertoire'], ['telephone_visible', 'Montrer mon téléphone'], ['photos', 'Photos des événements'],
                ['nouvelles_par_email', 'Nouvelles par e-mail'], ['partage_poles_depuis', 'Fiche partagée avec les pôles depuis']].map(([k, l]) =>
                <div key={k}><dt>{l}</dt><dd>{valeur(d.consentements?.[k])}</dd></div>)}
            </dl>
          </Bloc>
          <Bloc t="Vos proches" n={(d.personnes_que_je_gere ?? []).length}>
            {(d.personnes_que_je_gere ?? []).length ? <ul className="moi-ul">{(d.personnes_que_je_gere as R[]).map((x) => <li key={x.id}>{x.prenom} {x.nom ?? ''}{x.date_naissance ? ` · né(e) le ${valeur(x.date_naissance)}` : x.annee_naissance ? ` · ${x.annee_naissance}` : ''}</li>)}</ul>
              : <p className="muted">Aucun proche saisi.</p>}
          </Bloc>
          <Bloc t="Vos demandes" n={(d.demandes ?? []).length}>
            {(d.demandes ?? []).length ? <ul className="moi-ul">{(d.demandes as R[]).map((x, i) => <li key={x.numero ?? i}><b>{x.numero ? `${x.numero} · ` : ''}{x.objet}</b> — {STATUTS[x.statut] ?? x.statut}, déposée le {valeur(x.deposee_le)} · {(x.messages ?? []).length} message(s){(x.documents_envoyes ?? []).length ? ` · ${(x.documents_envoyes ?? []).length} document(s)` : ''}</li>)}</ul>
              : <p className="muted">Aucune demande.</p>}
          </Bloc>
          <Bloc t="Notes de l’équipe" n={Number(d.notes_de_l_equipe?.nombre ?? 0)}>
            <p>{d.notes_de_l_equipe?.explication}</p>
            <button type="button" className="btn o" disabled={demande} onClick={copieComplete}>Demander une copie complète (notes comprises)</button>
          </Bloc>
          <Bloc t="Vos activités" n={(d.inscriptions ?? []).length}>
            {(d.inscriptions ?? []).length ? <ul className="moi-ul">{(d.inscriptions as R[]).map((x, i) => <li key={i}>{x.activite} · {valeur(x.date)}{x.annulee_le ? ' (annulée)' : x.entree_pointee ? ' · entrée' : ''}</li>)}</ul> : <p className="muted">Aucune inscription.</p>}
            {!!(d.presences ?? []).length && <p>{(d.presences as R[]).filter((x) => x.present).length} présence(s) notée(s) aux séances.</p>}
            {!!(d.accompagnements ?? []).length && <p>{(d.accompagnements as R[]).length} accompagnement(s).</p>}
          </Bloc>
          <Bloc t="Vos paiements" n={(d.paiements ?? []).length}>
            {(d.paiements ?? []).length ? <ul className="moi-ul">{(d.paiements as R[]).map((x) => <li key={x.recu}>Reçu {x.recu} · {Number(x.montant).toLocaleString('fr-FR')} € · {valeur(x.le)}</li>)}</ul> : <p className="muted">Aucun paiement.</p>}
          </Bloc>
          <Bloc t="Vos appareils et notifications" n={(d.appareils_notifications ?? []).length}>
            <p>{(d.appareils_notifications ?? []).length} appareil(s) reçoivent les notifications · {Number(d.notifications_gardees ?? 0)} notification(s) gardée(s) dans la cloche.</p>
          </Bloc>
          {d.suppression_du_compte && (
            <Bloc t="Suppression du compte"><p>Demandée le {valeur(d.suppression_du_compte.demande_le)} · {d.suppression_du_compte.statut === 'en_attente' ? 'en attente' : d.suppression_du_compte.statut}</p></Bloc>)}
          {!!(d.demandes_sur_mes_donnees ?? []).length && (
            <Bloc t="Vos demandes sur vos données" n={(d.demandes_sur_mes_donnees as R[]).length}>
              <ul className="moi-ul">{(d.demandes_sur_mes_donnees as R[]).map((x) => <li key={x.id}>{x.type} · reçue le {valeur(x.recue_le)} · {x.statut}{x.reponse ? ` — « ${x.reponse} »` : ''}</li>)}</ul>
            </Bloc>)}
          <Bloc t="Combien de temps nous gardons">
            <dl className="moi-dl">{Object.entries(durees).map(([k, v]) => <div key={k}><dt>{({ compte: 'Votre compte', demandes: 'Vos demandes', documents_envoyes: 'Documents envoyés', inscriptions: 'Inscriptions', notifications: 'Notifications', paiements: 'Paiements', journal: 'Journal de la maison' } as R)[k] ?? k}</dt><dd>{String(v)}</dd></div>)}</dl>
          </Bloc>
          <p className="muted small">{d.responsable}</p>
        </div>)}
      <ul className="moi-liste">
        <li><button type="button" onClick={() => ouvrir('supprimer')}><Picto n="moi" /><span><b>Supprimer mon compte</b><small>30 jours pour changer d’avis</small></span><i aria-hidden="true">›</i></button></li>
      </ul>
    </div>
  );
}

/* ================================================================ Supprimer mon compte (SQL : L4 cas limites) */
export function EcranSupprimer({ p }: { p: R }) {
  const sb = useMemo(() => createClient(), []);
  const [etat, setEtat] = useState<R | null | undefined>(undefined);   // undefined = chargement, null = aucune demande
  const [repli, setRepli] = useState(false);
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const lire = useCallback(async () => {
    const { data, error } = await sb.from('demandes_suppression_compte').select('demande_le,statut,reponse,traite_le').eq('profil_id', p.id).maybeSingle();
    if (error) { if (absente(error)) setRepli(true); setEtat(null); return; }
    setEtat((data as R) ?? null);
  }, [sb, p.id]);
  useEffect(() => { lire(); }, [lire]);
  const demander = async () => {
    const oui = await confirmer({ question: 'Supprimer mon compte ?', detail: 'Vous avez 30 jours pour changer d’avis. Ensuite, votre compte est effacé : il ne peut plus être retrouvé.', oui: 'Oui, supprimer mon compte', non: 'Non, garder mon compte', danger: true });
    if (!oui) return;
    setEnvoi(true);
    const { error } = await sb.rpc('demander_suppression_compte', { p_motif: motif.trim() || null });
    setEnvoi(false);
    if (error) { if (absente(error)) { setRepli(true); return; } toast(messageErreur(error), { type: 'err' }); return; }
    toast('Votre demande est enregistrée. Vous pouvez l’annuler pendant 30 jours.'); lire();
  };
  const annuler = async () => {
    setEnvoi(true);
    const { error } = await sb.rpc('annuler_suppression_compte');
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('C’est annulé : votre compte est gardé.'); lire();
  };
  const fin = etat?.demande_le ? new Date(new Date(etat.demande_le).getTime() + 30 * 864e5).toISOString() : null;
  return (
    <div className="es-pile moi moi-ecran">
      <Titre t="Supprimer mon compte" />
      <div className="panneau moi-texte">
        <p><b>Ce qui est effacé :</b> votre identité, vos coordonnées, votre fiche et celles des proches que vous avez saisis (sauf s’ils sont reliés à d’autres membres), vos messages, vos documents, vos notifications.</p>
        <p><b>Ce qui est gardé, sans votre nom :</b> les reçus de paiement (10 ans, la loi l’oblige) et les dossiers des demandes, rendus anonymes, pour les comptes de la maison.</p>
        <p><b>Vous avez 30 jours</b> pour changer d’avis. Le secrétariat peut vous appeler pour vérifier que c’est bien vous.</p>
      </div>
      {etat === undefined ? <p className="muted" role="status">Chargement…</p>
        : repli ? (
          <div className="panneau moi-texte">
            <p>Pour faire effacer votre compte, écrivez à la maison depuis votre adresse e-mail. Nous répondons sous un mois.</p>
            <a className="btn" href={`mailto:${CONTACT}?subject=${encodeURIComponent('Supprimer mon compte')}&body=${encodeURIComponent(`Bonjour, je demande la suppression de mon compte. N° de membre : ${p.numero_membre ?? ''}`)}`}>Écrire à la maison</a>
          </div>)
        : etat?.statut === 'en_attente' ? (
          <div className="panneau moi-texte" role="status">
            <p><b>Demande envoyée le {fmtDate(etat.demande_le, { day: 'numeric', month: 'long', year: 'numeric' })}.</b>{fin ? ` Votre compte sera effacé après le ${fmtDate(fin, { day: 'numeric', month: 'long', year: 'numeric' })}.` : ''}</p>
            <button type="button" className="btn" disabled={envoi} onClick={annuler}>Annuler ma demande, garder mon compte</button>
          </div>)
        : (
          <div className="moi-form">
            {etat?.statut === 'refusee' && <p className="erreur">Votre demande précédente n’a pas été acceptée{etat.reponse ? ` : « ${etat.reponse} »` : ''}.</p>}
            <label className="champ"><span>Pourquoi partez-vous ? (facultatif)</span>
              <textarea className="input" rows={3} maxLength={500} value={motif} onChange={(e) => setMotif(e.target.value)} /></label>
            <button type="button" className="btn o moi-danger" disabled={envoi} onClick={demander}>Demander la suppression de mon compte</button>
          </div>)}
    </div>
  );
}

/* ================================================================ Sécurité (SQL : L4 pour le QR et les blocages) */
export function EcranSecurite({ p, recharger }: { p: R; recharger: () => Promise<void> }) {
  const sb = useMemo(() => createClient(), []);
  const [email, setEmail] = useState('');
  const [envoi, setEnvoi] = useState('');
  const [bloques, setBloques] = useState<R[] | null>(null);
  const [qrDispo, setQrDispo] = useState(true);
  const lireBloques = useCallback(() => {
    sb.rpc('mes_blocages').then(({ data, error }) => { setBloques(error ? null : ((data ?? []) as R[])); });
  }, [sb]);
  useEffect(() => { lireBloques(); }, [lireBloques]);

  const changerEmail = async () => {
    const e = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { toast('Écrivez une adresse e-mail complète.', { type: 'err' }); return; }
    setEnvoi('email');
    const { error } = await sb.auth.updateUser({ email: e });
    setEnvoi('');
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    setEmail('');
    toast('Un e-mail de confirmation est parti. Ouvrez-le pour valider la nouvelle adresse.');
  };
  const deconnecter = async () => {
    if (!(await confirmer({ question: 'Déconnecter mes autres appareils ?', detail: 'Ce téléphone reste connecté. Les autres devront se reconnecter.', oui: 'Oui, déconnecter' }))) return;
    setEnvoi('appareils');
    const { error } = await sb.auth.signOut({ scope: 'others' });
    setEnvoi('');
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('C’est fait : vos autres appareils sont déconnectés.');
  };
  const nouveauQr = async () => {
    if (!(await confirmer({ question: 'Faire un nouveau QR code pour ma carte ?', detail: 'À faire si vous avez perdu votre téléphone ou si quelqu’un a photographié votre carte. L’ancien QR code ne marchera plus.', oui: 'Oui, nouveau QR code' }))) return;
    setEnvoi('qr');
    const { error } = await sb.rpc('nouveau_qr_carte');
    setEnvoi('');
    if (error) { if (absente(error)) { setQrDispo(false); return; } toast(messageErreur(error), { type: 'err' }); return; }
    toast('Votre carte a un nouveau QR code. L’ancien ne marche plus.'); await recharger();
  };
  const debloquer = async (b: R) => {
    const { error } = await sb.rpc('debloquer_membre', { p_autre: b.profil_id });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(`${b.nom ?? 'Ce membre'} est débloqué.`); lireBloques();
  };
  return (
    <div className="es-pile moi moi-ecran">
      <Titre t="Sécurité" />
      <ul className="moi-liste">
        <li><a href="/mot-de-passe"><Picto n="cadenas" /><span><b>{p.mot_de_passe_le ? 'Changer mon mot de passe' : 'Créer mon mot de passe'}</b></span><i aria-hidden="true">›</i></a></li>
      </ul>
      <section aria-labelledby="sec-mail"><p className="es-lab" id="sec-mail">Adresse e-mail du compte</p>
        <div className="moi-form">
          <p className="muted small" style={{ margin: 0 }}>Adresse actuelle : {p.email || '—'}</p>
          <label className="champ"><span>Nouvelle adresse</span><input className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <button type="button" className="btn o" disabled={envoi === 'email' || !email.trim()} onClick={changerEmail}>Changer d’adresse</button>
        </div>
      </section>
      <section aria-labelledby="sec-app"><p className="es-lab" id="sec-app">Appareils et carte</p>
        <ul className="moi-liste">
          <li><button type="button" disabled={envoi === 'appareils'} onClick={deconnecter}><Picto n="cadenas" /><span><b>Déconnecter mes autres appareils</b><small>Téléphone perdu, ordinateur partagé</small></span><i aria-hidden="true">›</i></button></li>
          {qrDispo && <li><button type="button" disabled={envoi === 'qr'} onClick={nouveauQr}><Picto n="qr" /><span><b>Nouveau QR code pour ma carte</b><small>L’ancien ne marchera plus</small></span><i aria-hidden="true">›</i></button></li>}
        </ul>
        {!qrDispo && <p className="muted small">Pour un nouveau QR code, appelez la maison ou écrivez à {CONTACT}.</p>}
      </section>
      {bloques !== null && (
        <section aria-labelledby="sec-bloc"><p className="es-lab" id="sec-bloc">Membres bloqués</p>
          {!bloques.length ? <p className="muted">Vous n’avez bloqué personne. Un membre bloqué ne peut plus vous écrire.</p> : (
            <ul className="moi-liste">{bloques.map((b) => (
              <li key={b.profil_id}><div className="moi-ligne-action"><span><b>{b.nom ?? 'Membre'}</b>{b.le && <small>depuis le {fmtDate(b.le, { day: 'numeric', month: 'long' })}</small>}</span>
                <button type="button" className="btn sm o" onClick={() => debloquer(b)}>Débloquer</button></div></li>))}
            </ul>)}
        </section>)}
    </div>
  );
}

/* ================================================================ Une personne m'aide (SQL : L10 aînés) */
export function EcranAidant({ moiPersonne }: { moiPersonne: string | null }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null | undefined>(undefined);
  const [numero, setNumero] = useState(''); const [nom, setNom] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const lire = useCallback(() => {
    sb.rpc('mes_aidants').then(({ data, error }) => { setL(error ? (absente(error) ? null : []) : ((data ?? []) as R[])); });
  }, [sb]);
  useEffect(() => { lire(); }, [lire]);
  const designer = async () => {
    setEnvoi(true);
    const { data, error } = await sb.rpc('designer_aidant', { p_numero: numero.trim(), p_nom: nom.trim() });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    setNumero(''); setNom(''); toast(`${data ?? 'Cette personne'} peut maintenant vous aider.`); lire();
  };
  const retirer = async (a: R) => {
    if (!moiPersonne) return;
    if (!(await confirmer({ question: `Retirer ${a.nom ?? 'cette personne'} ?`, detail: 'Elle ne pourra plus faire de demandes pour vous ni lire leurs nouvelles.', oui: 'Oui, retirer' }))) return;
    const { error } = await sb.rpc('retirer_referent', { p_personne: moiPersonne, p_profil: a.profil_id });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast('C’est fait.'); lire();
  };
  return (
    <div className="es-pile moi moi-ecran">
      <Titre t="Une personne m’aide" d="Elle pourra faire des demandes pour vous, vous inscrire aux activités et lire les nouvelles des demandes, sauf celles de santé si vous ne le voulez pas. Vous pouvez la retirer à tout moment." />
      {l === undefined ? <p className="muted" role="status">Chargement…</p> : l === null ? (
        <div className="panneau moi-texte">
          <p>Bientôt, vous pourrez désigner ici la personne qui vous aide (un enfant, un neveu, une voisine membre de la maison).</p>
          <p>En attendant, demandez-le à la maison : <a className="lien" href={URGENCE_TEL}>{URGENCE}</a> ou {CONTACT}.</p>
        </div>
      ) : (
        <>
          {l.length ? (
            <ul className="moi-liste">{l.map((a) => (
              <li key={a.profil_id}><div className="moi-ligne-action"><span><b>{a.nom}</b><small>{a.sante_partagee ? 'Suit aussi la santé' : 'Sans la santé'}{a.accord_le ? ` · depuis le ${fmtDate(a.accord_le, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</small></span>
                {moiPersonne && <button type="button" className="btn sm o" onClick={() => retirer(a)}>Retirer</button>}</div></li>))}
            </ul>) : <p className="muted">Personne ne vous aide pour le moment.</p>}
          <section aria-labelledby="aid-nouveau"><p className="es-lab" id="aid-nouveau">Désigner une personne qui m’aide</p>
            <div className="moi-form">
              <p className="muted small" style={{ margin: 0 }}>Elle doit être majeure et avoir sa carte de membre. Son numéro est écrit sur sa carte.</p>
              <label className="champ"><span>Son numéro de carte</span><input className="input" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="DK-2026-…" autoCapitalize="characters" /></label>
              <label className="champ"><span>Son nom de famille</span><input className="input" value={nom} onChange={(e) => setNom(e.target.value)} /></label>
              <button type="button" className="btn" disabled={envoi || !numero.trim() || !nom.trim()} onClick={designer}>Désigner cette personne</button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

/* ================================================================ Mes activités : celles où je suis venu (registre_activites.sql)
 * Pour soi seulement (mes_activites_venues) : mes inscriptions et celles où un proche m'a inscrit ; « avec 2 proches » = les
 * personnes de MON inscription venues avec moi (je les ai inscrites). Jamais la démo, jamais le nom d'un autre. */
type Venue = { evenement_id: string; titre: string; pole: string | null; lieu: string | null; debut: string; jours: string[]; seances: number;
  venu: boolean; seances_venues: number; proches: number };
const jourMoi = (j: string) => new Date(`${j.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export function EcranActivites() {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<Venue[] | null | undefined>(undefined);
  useEffect(() => {
    sb.rpc('mes_activites_venues').then(({ data, error }) => { setL(error ? (absente(error) ? null : []) : ((data ?? []) as Venue[])); });
  }, [sb]);
  const annees = useMemo(() => {
    const m = new Map<string, Venue[]>();
    for (const v of l ?? []) { const a = (v.jours[0] ?? v.debut).slice(0, 4); m.set(a, [...(m.get(a) ?? []), v]); }   // l'année du premier jour (heure de Paris)
    return Array.from(m.entries());
  }, [l]);
  return (
    <div className="es-pile moi moi-ecran">
      <Titre t="Mes activités" d="Les sorties, cours et rencontres de la maison où vous étiez, d’après l’accueil (carte, billet) et la feuille de présence. Vous seul voyez cette liste ici." />
      {l === undefined ? <p className="muted" role="status">Chargement…</p> : l === null ? (
        <div className="panneau moi-texte"><p>Bientôt, vous retrouverez ici toutes les activités où vous étiez.</p></div>
      ) : !l.length ? (
        <div className="panneau moi-texte"><p>Pas encore d’activité notée. Quand l’équipe vous accueille (votre carte ou votre billet scanné, ou la feuille de présence), l’activité apparaît ici.</p></div>
      ) : annees.map(([a, vs]) => (
        <section key={a} aria-labelledby={`moi-act-${a}`}>
          <p className="es-lab" id={`moi-act-${a}`}>{a} · {vs.length} activité{vs.length > 1 ? 's' : ''}</p>
          <ul className="moi-liste">
            {vs.map((v) => (
              <li key={v.evenement_id}><div className="moi-ligne-action"><span><b>{v.titre}</b>
                <small>{[v.seances > 1 ? `${v.seances} séances, à partir du ${jourMoi(v.jours[0] ?? v.debut)}` : jourMoi(v.jours[0] ?? v.debut), v.pole, v.lieu].filter(Boolean).join(' · ')}</small>
                <small>{v.venu
                  ? [v.seances > 1 ? `Vous étiez là : ${v.seances_venues} séance${v.seances_venues > 1 ? 's' : ''} sur ${v.seances}` : 'Vous étiez là',
                     v.proches > 0 ? `avec ${v.proches} proche${v.proches > 1 ? 's' : ''} inscrit${v.proches > 1 ? 's' : ''} par vous` : ''].filter(Boolean).join(', ')
                  : `${v.proches} proche${v.proches > 1 ? 's' : ''} inscrit${v.proches > 1 ? 's' : ''} par vous ${v.proches > 1 ? 'sont venus' : 'est venu'}`}</small></span>
                <Picto n="coche" /></div></li>))}
          </ul>
        </section>))}
    </div>
  );
}
