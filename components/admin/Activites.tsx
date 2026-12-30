'use client';
// Activités des pôles (back-office) : chaque pôle crée ses sorties, cours, ateliers et événements,
// publie (responsable, adjoint ou bureau), suit les inscrits, les paiements, la présence, et informe les inscrits.
// Adresses : #pole/<pôle>/activites[/<id>|/nouvelle|/<id>/modifier] · #poles/<pôle>/activites… · #communication/activites…
import { telCsv } from '@/lib/telephone';
import PanneauAffiche from '@/components/affiches/PanneauAffiche';
import { afficheParDefaut } from '@/components/affiches/proposer';
import { ChampAdresse } from '@/components/saisie/Suggestions';
import { FORMATS, nomLien } from '@/lib/rubriques';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import {
  COLS_EV, CarteActivite, Picto, TYPES, aVenir, infosActivite, textePlaces, usePlacesRestantes, couleurSure, datesDe, dateLongue, deposerPhoto, euros, finDe, libType, lienInvitation,
  lienWhatsApp, localPlusJours, nomCourt, prochaineDate, stylePole, texteWhatsApp, usePolesCouleurs, versIso, versLocal, type PoleInfo,
} from '@/components/activites/commun';
import { Chargement, Feuille, Ico, Puces, Vide, aujourdhui, copier, correspond, exporterCsv, messageErreur, RIEN_ENREGISTRE, telNet, useAdmin, whatsapp, type R, type Vue, telVu } from './outils';
import { FeuilleEncaisserInscription } from './finances/EncaisserInscription';
import Emargement from './Emargement';
import AccompagnementSortie from './AccompagnementSortie';
import IntervenantsActivite from './IntervenantsActivite';
import { FeuilleRembourser } from './finances/Registre';
import { pctEconomie, prixCotisantDe, useRemise } from '@/lib/remise';

/* ---------------------------------------------------------------- Onglets d'un pôle : Tableau / Activités */
export function OngletsPole({ actif, vers, couleur }: { actif: 'tableau' | 'activites'; vers: (o: 'tableau' | 'activites') => void; couleur?: string }) {
  return (
    <nav className="act-onglets" aria-label="Rubriques du pôle" style={stylePole(couleur)}>
      <button aria-current={actif === 'tableau' ? 'page' : undefined} onClick={() => vers('tableau')}><Ico n="tableau" taille={22} /> Tableau du pôle</button>
      <button aria-current={actif === 'activites' ? 'page' : undefined} onClick={() => vers('activites')}><Ico n="agenda" taille={22} /> Activités</button>
    </nav>
  );
}

/** Couleur d'un pôle (pour les onglets du tableau). */
export function useCouleurPole(pole?: string) {
  const poles = usePolesCouleurs();
  return poles.find((p) => p.id === pole)?.couleur;
}

// Activité dupliquée : passée au formulaire « nouvelle » au moment de la navigation
let copieEnAttente: R | null = null;

type Props = { pole?: string; vue: Vue; prefixe: string; sous?: string };

export default function Activites({ pole, vue, prefixe, sous }: Props) {
  const { aller } = useAdmin();
  const poles = usePolesCouleurs();
  const info = pole ? poles.find((p) => p.id === pole) ?? null : null;
  const vers = useCallback((s?: string) => aller(vue, s ? `${prefixe}/${s}` : prefixe), [aller, vue, prefixe]);
  const [id, action] = (sous ?? '').split('/');
  const style = stylePole(info?.couleur ?? couleurSure('#1B283B'));

  let contenu;
  if (id === 'nouvelle') contenu = <EditeurActivite key="nouvelle" pole={pole} poles={poles} vers={vers} />;
  else if (id && action === 'modifier') contenu = <EditeurActivite key={id} id={id} pole={pole} poles={poles} vers={vers} />;
  else if (id) contenu = <FicheActivite key={id} id={id} poles={poles} vers={vers} />;
  else contenu = <ListeActivites pole={pole} info={info} poles={poles} vers={vers} />;
  return <div className="act-zone" style={style}>{contenu}</div>;
}

/* ---------------------------------------------------------------- Droits */
function useDroits() {
  const { gouv, poles } = useAdmin();
  return useMemo(() => ({
    peutCreer: (pole?: string | null) => gouv || (!!pole && poles.some((p) => p.id === pole && p.fonction !== 'jeune_releve')),
    peutPublier: (pole?: string | null) => gouv || (!!pole && poles.some((p) => p.id === pole && p.dirige)),
  }), [gouv, poles]);
}

function Statut({ e }: { e: R }) {
  if (e.statut === 'annule') return <span className="act-statut annule">Annulée</span>;
  if (e.statut === 'brouillon') return <span className="act-statut brouillon">Brouillon</span>;
  if (!aVenir(e)) return <span className="act-statut passe">Passée</span>;
  return <span className="act-statut publie">Publiée</span>;
}

/* ---------------------------------------------------------------- Liste */
type Quand = 'avenir' | 'brouillons' | 'passees';
function ListeActivites({ pole, info, poles, vers }: { pole?: string; info: PoleInfo | null; poles: PoleInfo[]; vers: (s?: string) => void }) {
  const sb = createClient();
  const { peutCreer } = useDroits();
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [comptes, setComptes] = useState<Record<string, { n: number; paye: number; pres: number }>>({});
  const [quand, setQuand] = useState<Quand>('avenir');
  const [filtrePole, setFiltrePole] = useState('tous');
  const charger = useCallback(async () => {
    let q = sb.from('evenements').select(COLS_EV).order('debut');
    if (pole) q = q.eq('pole_id', pole);
    const { data, error } = await q;
    if (error) { setErr(messageErreur(error)); setL([]); return; }
    setErr(''); setL(data ?? []);
    const ids = (data ?? []).map((e: R) => e.id);
    if (!ids.length) return;
    // bo2 : des compteurs (inscriptions_compteurs), jamais les lignes : le gouvernement ne lit plus le payé de chacun
    const cpt = await sb.rpc('inscriptions_compteurs', { p_ids: ids });
    if (!cpt.error) {
      setComptes(Object.fromEntries(((cpt.data as R[]) ?? []).map((x) => [x.evenement_id, { n: Number(x.personnes), paye: Number(x.payees), pres: Number(x.presents) }])));
      return;
    }
    const { data: ins } = await sb.from('inscriptions').select('evenement_id,nb_personnes,paye_le,pointe_le,annulee_le').in('evenement_id', ids);
    const c: Record<string, { n: number; paye: number; pres: number }> = {};
    for (const x of (ins as R[]) ?? []) {
      if (x.annulee_le) continue;
      const k = (c[x.evenement_id] ??= { n: 0, paye: 0, pres: 0 }); const n = x.nb_personnes || 1;
      k.n += n; if (x.paye_le) k.paye += n; if (x.pointe_le) k.pres += n;
    }
    setComptes(c);
  }, [sb, pole]);
  useEffect(() => { charger(); }, [charger]);
  const [places] = usePlacesRestantes(l);

  const tous = (l ?? []).filter((e) => pole || filtrePole === 'tous' || (filtrePole === 'aucun' ? !e.pole_id : e.pole_id === filtrePole));
  const groupes: Record<Quand, R[]> = {
    avenir: tous.filter((e) => e.statut !== 'brouillon' && aVenir(e)).sort((a, b) => +new Date(prochaineDate(a)) - +new Date(prochaineDate(b))),
    brouillons: tous.filter((e) => e.statut === 'brouillon').sort((a, b) => +new Date(a.debut) - +new Date(b.debut)),
    passees: tous.filter((e) => e.statut !== 'brouillon' && !aVenir(e)).sort((a, b) => finDe(b) - finDe(a)),
  };
  const vus = groupes[quand];
  const creer = peutCreer(pole ?? null) || (!pole && poles.some((p) => peutCreer(p.id)));
  const polesPresents = Array.from(new Set((l ?? []).map((e) => e.pole_id ?? 'aucun')));

  return (
    <>
      <header className="act-tete">
        <div>
          <p className="lab">{info ? `Pôle ${nomCourt(info.nom)}` : 'Toute la maison'}</p>
          <h1>Activités</h1>
          <p>Sorties, cours, ateliers : préparez-les ici, la famille s’inscrit en un toucher depuis son espace.</p>
        </div>
        {creer && <button className="btn xl" onClick={() => { copieEnAttente = null; vers('nouvelle'); }}><Ico n="ajout" /> Nouvelle activité</button>}
      </header>
      <p className="erreur" role="alert">{err}</p>
      <Puces<Quand> label="Quelles activités" valeur={quand} changer={setQuand}
        options={[['avenir', 'À venir', groupes.avenir.length], ['brouillons', 'Brouillons', groupes.brouillons.length], ['passees', 'Passées', groupes.passees.length]]} />
      {!pole && polesPresents.length > 1 && (
        <Puces label="Pôle" valeur={filtrePole} changer={setFiltrePole}
          options={[['tous', 'Tous les pôles'], ...polesPresents.map((k) => [k, k === 'aucun' ? 'Le gouvernement' : nomCourt(poles.find((p) => p.id === k)?.nom ?? k)] as [string, string])]} />
      )}
      {!l ? <Chargement /> : (
        <ul className="act-grille">
          {vus.map((e) => {
            const c = comptes[e.id] ?? { n: 0, paye: 0, pres: 0 };
            const pi = poles.find((p) => p.id === e.pole_id);
            const d = datesDe(e);
            return (
              <li key={e.id}>
                <button className="act-item" style={stylePole(pi?.couleur)} onClick={() => vers(e.id)}>
                  <div className="act-item-visuel">
                    {e.photo_url ? <img src={e.photo_url} alt="" loading="lazy" /> : <div className="act-carte-sans"><Picto n={e.type || 'evenement'} taille={52} /></div>}
                    <Statut e={e} />
                  </div>
                  <div className="act-item-corps">
                    <span>{libType(e.type)}{!pole && pi ? ` · ${nomCourt(pi.nom)}` : ''}</span>
                    <b>{e.titre}</b>
                    <span>{d.length > 1 ? `${d.length} séances · prochaine : ${dateLongue(prochaineDate(e))}` : dateLongue(e.debut)}</span>
                    {e.lieu && <span>{e.lieu}</span>}
                    <span className="act-item-chiffres">
                      <em>{c.n} inscrit{c.n > 1 ? 's' : ''}{e.capacite ? ` / ${e.capacite}` : ''}</em>
                      {e.capacite && places[e.id] !== undefined && <em className={places[e.id] === 0 ? 'act-em-complet' : undefined}>{textePlaces(e, places[e.id]).replace(/ sur \d+$/, '')}</em>}
                      {e.prix_carte != null && c.n > 0 && <em>{c.paye} payé{c.paye > 1 ? 's' : ''}</em>}
                      {c.pres > 0 && <em>{c.pres} présent{c.pres > 1 ? 's' : ''}</em>}
                      {e.statut === 'publie' && !e.inscriptions_ouvertes && <em>Inscriptions closes</em>}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
          {quand !== 'passees' && creer && (
            <li><button className="act-nouvelle" onClick={() => { copieEnAttente = null; vers('nouvelle'); }}><Picto n="cours" taille={44} />Préparer une nouvelle activité</button></li>
          )}
        </ul>
      )}
      {l && !vus.length && !creer && <Vide titre={quand === 'brouillons' ? 'Aucun brouillon.' : quand === 'passees' ? 'Aucune activité passée.' : 'Aucune activité à venir.'} />}
    </>
  );
}

/* ---------------------------------------------------------------- Création / modification en étapes */
/** Assemblée générale, réunion d'information générale : jamais « réservée aux concernés » (même règle en base, ux_rapide.sql). */
const REUNION_GENERALE = /assembl[ée]e\s+g[ée]n[ée]rale|\bAG\b|r[ée]union\s+d.information|information\s+g[ée]n[ée]rale/i;
const ETAPES = ['L’essentiel', 'Quand et où', 'Qui et combien', 'Prix et paiement', 'Pour les inscrits', 'Aperçu'];
const VIDE: R = {
  type: 'sortie', titre: '', accroche: '', description: '', photo_url: '', debut: '', fin: '', seances: [] as string[], format: 'sur_place', lieu: '', adresse: '',
  rendez_vous: '', lien_visio: '', public_cible: '', age_min: '', age_max: '', capacite: '', reserve_porteurs: false, public: true, reservee_concernes: false,
  prix_carte: '', prix_cotisant: '', lien_paiement: '', a_apporter: '', infos_participants: '', inscriptions_ouvertes: true, statut: 'brouillon', pole_id: '',
};
const versForm = (e: R): R => ({
  ...VIDE,
  ...Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v ?? (typeof VIDE[k] === 'boolean' ? VIDE[k] : '')])),
  debut: versLocal(e.debut), fin: versLocal(e.fin),
  seances: (Array.isArray(e.seances) ? e.seances : []).map((s: string) => versLocal(s)),
  age_min: e.age_min ?? '', age_max: e.age_max ?? '', capacite: e.capacite ?? '',
  prix_carte: e.prix_carte ?? '', prix_cotisant: e.prix_cotisant ?? '', pole_id: e.pole_id ?? '',
});
const nombre = (v: any) => { const s = String(v ?? '').trim().replace(',', '.'); return s === '' ? null : Number(s); };
const https = (v: string) => !v.trim() || /^https:\/\/\S+\.\S+/i.test(v.trim());

function EditeurActivite({ id, pole, poles, vers }: { id?: string; pole?: string; poles: PoleInfo[]; vers: (s?: string) => void }) {
  const sb = createClient();
  const { moi, gouv, poles: mesPoles } = useAdmin();
  const { peutPublier, peutCreer } = useDroits();
  const [f, setF] = useState<R | null>(id ? null : () => {
    const c = copieEnAttente; // vidée après le premier rendu (voir l'effet ci-dessous)
    return c ? { ...c } : { ...VIDE, pole_id: pole ?? (gouv ? '' : mesPoles.find((p) => p.fonction !== 'jeune_releve')?.id ?? '') };
  });
  const [etape, setEtape] = useState(0);
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [photoEnvoi, setPhotoEnvoi] = useState(false);
  const remise = useRemise();
  const fichier = useRef<HTMLInputElement>(null);
  const haut = useRef<HTMLDivElement>(null);
  useEffect(() => { copieEnAttente = null; }, []);

  useEffect(() => {
    if (!id) return;
    sb.from('evenements').select(COLS_EV).eq('id', id).maybeSingle().then(async ({ data, error }) => {
      if (error || !data) { setErr(error ? messageErreur(error) : 'Activité introuvable.'); return; }
      // « Réservée aux concernés » (ux_rapide.sql) : lu à part, sans casser une base qui n'a pas encore la colonne
      const { data: rc } = await sb.from('evenements').select('reservee_concernes').eq('id', id).maybeSingle();
      // Lien visio et infos pratiques ne se lisent pas dans la table : rpc infos_activite (organisateurs)
      infosActivite(id).then((inf) => setF(versForm({ ...data, reservee_concernes: !!(rc as R | null)?.reservee_concernes, ...(inf ?? {}) })));
    });
  }, [sb, id]);

  if (!f) return <div className="ad-page"><p className="erreur" role="alert">{err}</p>{!err && <Chargement />}</div>;
  const ch = (k: string, v: any) => setF((x) => ({ ...x!, [k]: v }));
  // Prix normal → prix cotisant/senior pré-rempli (prix × (1 − remise), arrondi à 0,50 €), tant qu'il n'a pas été changé à la main
  const changerPrixNormal = (v: string) => setF((x) => {
    const avant = nombre(x!.prix_carte), apres = nombre(v), k = nombre(x!.prix_cotisant);
    const auto = k == null || (avant != null && !Number.isNaN(avant) && k === prixCotisantDe(avant, remise));
    const coti = !auto ? x!.prix_cotisant : apres == null || Number.isNaN(apres) ? '' : String(prixCotisantDe(apres, remise));
    return { ...x!, prix_carte: v, prix_cotisant: coti };
  });
  const poleId: string | null = f.pole_id || null;
  const info = poles.find((p) => p.id === poleId) ?? null;
  const publier = peutPublier(poleId);
  const dejaPublie = !!f.id && f.statut === 'publie';
  const choixPoles = gouv ? poles : poles.filter((p) => peutCreer(p.id));

  // Vérifications par étape
  const pc = nombre(f.prix_carte), pk = nombre(f.prix_cotisant);
  const amin = nombre(f.age_min), amax = nombre(f.age_max), cap = nombre(f.capacite);
  const erreurs: string[][] = [
    [f.titre.trim().length < 3 ? 'Donnez un titre (3 lettres au moins).' : '', !gouv && !poleId ? 'Choisissez le pôle.' : ''],
    [!f.debut ? 'Indiquez la date et l’heure.' : '', f.fin && f.debut && f.fin < f.debut ? 'La fin doit venir après le début.' : '',
      !https(f.lien_visio) ? 'Le lien de visio doit commencer par https://' : ''],
    [amin != null && (Number.isNaN(amin) || amin < 0 || amin > 120) ? 'Âge minimum : un nombre entre 0 et 120.' : '',
      amax != null && (Number.isNaN(amax) || amax < 0 || amax > 120) ? 'Âge maximum : un nombre entre 0 et 120.' : '',
      amin != null && amax != null && amin > amax ? 'L’âge minimum dépasse l’âge maximum.' : '',
      cap != null && (Number.isNaN(cap) || cap < 1 || !Number.isInteger(cap)) ? 'Nombre de places : un nombre entier.' : ''],
    [pc != null && (Number.isNaN(pc) || pc < 0) ? 'Prix normal : un nombre positif.' : '', pk != null && (Number.isNaN(pk) || pk < 0) ? 'Prix cotisant/senior : un nombre positif.' : '',
      pc != null && pk != null && pk > pc ? 'Le prix cotisant/senior ne dépasse pas le prix normal.' : '', pc == null && pk != null ? 'Indiquez d’abord le prix normal.' : '',
      !https(f.lien_paiement) ? 'Le lien de paiement doit commencer par https://' : ''],
    [], [],
  ].map((l) => l.filter(Boolean));
  const premiereErreur = erreurs.findIndex((l) => l.length);
  const aller = (n: number) => { setEtape(n); setErr(''); requestAnimationFrame(() => haut.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); };

  const choisirPhoto = async (file?: File | null) => {
    if (!file) return;
    setPhotoEnvoi(true); setErr('');
    try { ch('photo_url', await deposerPhoto(file, poleId)); } catch (e) { setErr(messageErreur(e)); }
    setPhotoEnvoi(false);
    if (fichier.current) fichier.current.value = '';
  };

  const enregistrer = async (statut: 'brouillon' | 'publie' | 'garder') => {
    if (premiereErreur >= 0) { aller(premiereErreur); setErr(erreurs[premiereErreur][0]); return; }
    setEnvoi(true); setErr('');
    const ligne: R = {
      type: f.type, titre: f.titre.trim(), accroche: f.accroche.trim() || null, description: f.description.trim() || null,
      photo_url: f.photo_url || null, debut: versIso(f.debut), fin: versIso(f.fin),
      seances: (f.seances as string[]).filter(Boolean).map((s) => versIso(s)).filter((s) => s !== versIso(f.debut)),
      format: f.format || 'sur_place', lieu: f.lieu.trim() || null, adresse: f.adresse.trim() || null, rendez_vous: f.rendez_vous.trim() || null, lien_visio: f.lien_visio.trim() || null,
      public_cible: f.public_cible.trim() || null, age_min: amin, age_max: amax, capacite: cap,
      reserve_porteurs: !!f.reserve_porteurs, public: !!f.public,
      // Réunion « réservée aux concernés » (ux_rapide.sql) : envoyé seulement pour une réunion, ou pour retirer la réserve
      ...(f.type === 'reunion' || f.reservee_concernes ? { reservee_concernes: f.type === 'reunion' && !f.public && !!f.reservee_concernes && !REUNION_GENERALE.test(f.titre) } : {}),
      prix_carte: pc, prix_cotisant: pc == null ? null : (pk ?? pc), lien_paiement: f.lien_paiement.trim() || null,
      a_apporter: f.a_apporter.trim() || null, infos_participants: f.infos_participants.trim() || null,
      pole_id: poleId, inscriptions_ouvertes: !!f.inscriptions_ouvertes,
    };
    if (statut !== 'garder') ligne.statut = statut;
    const r = f.id
      ? await sb.from('evenements').update(ligne).eq('id', f.id).select('id').maybeSingle()
      : await sb.from('evenements').insert({ ...ligne, organisateur_id: moi.id }).select('id').single();
    setEnvoi(false);
    if (r.error) { setErr(messageErreur(r.error)); return; }
    if (!r.data?.id) { setErr(RIEN_ENREGISTRE); return; }
    // Nouvelle activité : une affiche est proposée d'office (photo du lieu), le bureau la valide
    if (!f.id) { const nid = r.data.id as string; afficheParDefaut({ ...ligne, id: nid } as any).then((a) => sb.rpc('proposer_affiche', { p_evt: nid, p_affiche: a, p_valider: false })).catch(() => null); }
    vers(r.data.id);
  };

  const pied = (
    <div className="act-pied-form">
      <div className="grp">
        {etape > 0 && <button className="btn o" onClick={() => aller(etape - 1)}><Ico n="retour" /> Précédent</button>}
        {etape < ETAPES.length - 1 && <button className="btn act-p" onClick={() => aller(etape + 1)}>{etape === ETAPES.length - 2 ? 'Voir l’aperçu' : 'Suivant'} <Ico n="suite" /></button>}
      </div>
      <div className="grp">
        {(!dejaPublie || publier) && (
          <button className="btn o" disabled={envoi || photoEnvoi} onClick={() => enregistrer('brouillon')}>{dejaPublie ? 'Repasser en brouillon' : 'Enregistrer en brouillon'}</button>
        )}
        {dejaPublie && <button className="btn act-p" disabled={envoi || photoEnvoi} onClick={() => enregistrer('garder')}>{envoi ? 'Enregistrement…' : 'Enregistrer les modifications'}</button>}
        {!dejaPublie && publier && <button className="btn act-p" disabled={envoi || photoEnvoi} onClick={() => enregistrer('publie')}>{envoi ? 'Publication…' : 'Publier'}</button>}
      </div>
    </div>
  );

  return (
    <div className="act-form" ref={haut}>
      <button className="lien ad-retour" onClick={() => vers(f.id || undefined)}><Ico n="retour" /> {f.id ? 'Retour à l’activité' : 'Toutes les activités'}</button>
      <header className="act-tete" style={stylePole(info?.couleur)}>
        <div>
          <p className="lab">{info ? `Pôle ${nomCourt(info.nom)}` : 'Le gouvernement'}</p>
          <h1>{f.id ? 'Modifier l’activité' : 'Nouvelle activité'}</h1>
          {!publier && <p>Vous préparez l’activité en brouillon. Le responsable ou l’adjoint du pôle la publiera.</p>}
        </div>
      </header>
      <ol className="etapes" aria-label="Étapes">
        {ETAPES.map((t, i) => (
          <li key={t} className={i < etape ? 'fait' : i === etape ? 'ici' : ''}>
            <button onClick={() => aller(i)} aria-current={i === etape ? 'step' : undefined}><span>{i + 1}. {t}{erreurs[i].length && i < etape ? ' (à compléter)' : ''}</span></button>
          </li>
        ))}
      </ol>
      <p className="erreur" role="alert">{err}</p>

      {etape === 0 && (
        <section className="act-etape" aria-labelledby="t-e0">
          <h2 id="t-e0">L’essentiel</h2>
          {gouv && !pole && (
            <label className="champ"><span>Pôle qui organise</span>
              <select className="input" value={f.pole_id} onChange={(e) => ch('pole_id', e.target.value)}>
                <option value="">Le gouvernement</option>
                {choixPoles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select></label>
          )}
          {!gouv && !pole && choixPoles.length > 1 && (
            <fieldset className="ad-fs"><legend className="lab">Pôle qui organise</legend>
              <div className="puces">{choixPoles.map((p) => <button key={p.id} type="button" className="puce-choix" aria-pressed={f.pole_id === p.id} onClick={() => ch('pole_id', p.id)}>{nomCourt(p.nom)}</button>)}</div>
            </fieldset>
          )}
          <fieldset className="ad-fs"><legend className="lab">Quel type d’activité ?</legend>
            <div className="tuiles petites">
              {TYPES.map(([k, l, d]) => (
                <button key={k} type="button" className="tuile" aria-pressed={f.type === k} onClick={() => ch('type', k)}>
                  <Picto n={k} taille={34} /><b>{l}</b><span>{d}</span></button>))}
            </div>
          </fieldset>
          <label className="champ"><span>Titre</span><input className="input" value={f.titre} onChange={(e) => ch('titre', e.target.value)} maxLength={120} placeholder="Par exemple : Sortie au musée du quai Branly" /></label>
          <label className="champ"><span>En une phrase</span><input className="input" value={f.accroche} onChange={(e) => ch('accroche', e.target.value)} maxLength={200} placeholder="Ce que l’on va vivre ensemble" /><small>S’affiche sous le titre. Phrases courtes, ton chaleureux.</small></label>
          <label className="champ"><span>Le programme (facultatif)</span><textarea className="input" value={f.description} onChange={(e) => ch('description', e.target.value)} maxLength={3000} /></label>
          <div className="act-photo">
            <span className="lab">Une photo</span>
            <div className="act-photo-apercu">
              {f.photo_url ? <img src={f.photo_url} alt="Aperçu de la photo de l’activité" /> : <div><Picto n="photo" taille={48} /><p className="small">Une vraie photo de l’activité, jamais une image créée ou d’illustration. Pas d’enfant reconnaissable. Sans photo, la carte reste sobre.</p></div>}
            </div>
            <div className="act-photo-actions">
              <label className="btn o">
                <input ref={fichier} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => choisirPhoto(e.target.files?.[0])} />
                {photoEnvoi ? 'Envoi de la photo…' : f.photo_url ? 'Changer la photo' : 'Ajouter une photo'}
              </label>
              {f.photo_url && <button className="btn o" onClick={() => ch('photo_url', '')}>Retirer la photo</button>}
            </div>
            <small className="aide">JPEG, PNG ou WebP. Une grande photo est réduite automatiquement.</small>
          </div>
          {/* Décision du président (28/12) : « À la une » passe seulement par Organiser la une (Communication) ; plus de bouton dans les écrans des pôles */}
          <p className="small">« À la une » : la Communication la choisit dans Organiser la une (3 contenus au plus, chacun avec une date de fin). Une activité publiée est déjà dans les Nouvelles et l’Agenda des membres.</p>
        </section>
      )}

      {etape === 1 && (
        <section className="act-etape" aria-labelledby="t-e1">
          <h2 id="t-e1">Quand et où</h2>
          <div className="grille2">
            <label className="champ"><span>Date et heure <small>(heure de Paris)</small></span><input className="input" type="datetime-local" value={f.debut} onChange={(e) => ch('debut', e.target.value)} /></label>
            <label className="champ"><span>Fin (facultatif, heure de Paris)</span><input className="input" type="datetime-local" value={f.fin} min={f.debut} onChange={(e) => ch('fin', e.target.value)} /></label>
          </div>
          {(f.type === 'cours' || f.type === 'atelier' || (f.seances as string[]).length > 0) && (
            <div className="act-seances-form">
              <span className="lab">Séances suivantes</span>
              <p className="small" style={{ margin: 0 }}>Un cours chaque semaine ? Ajoutez les autres dates. La première est celle du dessus.</p>
              {(f.seances as string[]).map((s, i) => (
                <div className="act-seance-ligne" key={i}>
                  <input className="input" type="datetime-local" aria-label={`Séance ${i + 2}`} value={s} onChange={(e) => ch('seances', (f.seances as string[]).map((x, j) => (j === i ? e.target.value : x)))} />
                  <button className="btn o sm" aria-label={`Retirer la séance ${i + 2}`} onClick={() => ch('seances', (f.seances as string[]).filter((_, j) => j !== i))}><Ico n="fermer" taille={22} /></button>
                </div>
              ))}
              <div className="act-actions">
                <button className="btn o sm" onClick={() => {
                  const l = f.seances as string[]; const dernier = l[l.length - 1] || f.debut;
                  let suivante = '';
                  if (dernier) suivante = localPlusJours(dernier, 7); // même heure de Paris, une semaine plus tard (quel que soit le fuseau du téléphone)
                  ch('seances', [...l, suivante]);
                }}><Ico n="ajout" taille={22} /> Ajouter une séance (une semaine plus tard)</button>
              </div>
            </div>
          )}
          <fieldset className="ad-fs"><legend className="lab">Comment se passe l’activité ?</legend>
            <div className="puces">{FORMATS.map(([k, t]) => <button key={k} type="button" className="puce-choix" aria-pressed={(f.format || 'sur_place') === k} onClick={() => ch('format', k)}>{t}</button>)}</div>
            <small>Affiché sur la fiche : les familles savent tout de suite s’il faut se déplacer ou se connecter.</small>
          </fieldset>
          <div className="grille2">
            <label className="champ"><span>Lieu</span><input className="input" value={f.lieu} onChange={(e) => ch('lieu', e.target.value)} placeholder="Par exemple : Musée du quai Branly" /><small>Laissez vide pour un cours seulement en ligne.</small></label>
            <div className="champ"><label className="champ-lab" htmlFor="act-adresse">Adresse</label><ChampAdresse id="act-adresse" label="Adresse de l’activité" valeur={f.adresse} onChange={(v) => ch('adresse', v)} /></div>
          </div>
          <label className="champ"><span>Point de rendez-vous (facultatif)</span><input className="input" value={f.rendez_vous} onChange={(e) => ch('rendez_vous', e.target.value)} maxLength={300} placeholder="Par exemple : 13 h 30 devant l’entrée principale" /></label>
          <label className="champ"><span>Lien visio (cours en ligne)</span><input className="input" type="url" inputMode="url" value={f.lien_visio} onChange={(e) => ch('lien_visio', e.target.value)} placeholder="https://…" aria-invalid={!https(f.lien_visio)} /><small>Donné seulement aux inscrits.</small></label>
        </section>
      )}

      {etape === 2 && (
        <section className="act-etape" aria-labelledby="t-e2">
          <h2 id="t-e2">Qui et combien</h2>
          <label className="champ"><span>Pour qui ?</span><input className="input" value={f.public_cible} onChange={(e) => ch('public_cible', e.target.value)} maxLength={120} placeholder="Par exemple : les mamans, les collégiens, toute la famille" /></label>
          <div className="grille2">
            <label className="champ"><span>Âge minimum (facultatif)</span><input className="input" inputMode="numeric" value={f.age_min} onChange={(e) => ch('age_min', e.target.value.replace(/\D/g, ''))} /></label>
            <label className="champ"><span>Âge maximum (facultatif)</span><input className="input" inputMode="numeric" value={f.age_max} onChange={(e) => ch('age_max', e.target.value.replace(/\D/g, ''))} /></label>
          </div>
          <label className="champ"><span>Nombre de places</span><input className="input" inputMode="numeric" value={f.capacite} onChange={(e) => ch('capacite', e.target.value.replace(/\D/g, ''))} placeholder="Vide = sans limite" /></label>
          <fieldset className="ad-fs"><legend className="lab">Qui peut voir et s’inscrire</legend>
            <div className="tuiles petites">
              <button type="button" className="tuile" aria-pressed={!!f.public && !f.reserve_porteurs} onClick={() => setF((x) => ({ ...x!, public: true, reserve_porteurs: false }))}><b>Tout le monde</b><span>Visible aussi sur le site public.</span></button>
              <button type="button" className="tuile" aria-pressed={!!f.public && !!f.reserve_porteurs} onClick={() => setF((x) => ({ ...x!, public: true, reserve_porteurs: true }))}><b>Porteurs de la carte</b><span>Visible de tous, inscription avec la carte.</span></button>
              {f.type === 'reunion' ? (<>
                <button type="button" className="tuile" aria-pressed={!f.public && !f.reservee_concernes} onClick={() => setF((x) => ({ ...x!, public: false, reservee_concernes: false }))}><b>Tous les membres</b><span>Assemblée générale, réunion d’information : visible de tous les membres, invisible du site public.</span></button>
                <button type="button" className="tuile" aria-pressed={!f.public && !!f.reservee_concernes} onClick={() => setF((x) => ({ ...x!, public: false, reservee_concernes: true }))}><b>Réservée aux concernés (pôle, invités, inscrits)</b><span>Seuls la voient et s’y inscrivent : le gouvernement, les membres du pôle, les personnes invitées ou inscrites par l’équipe.</span></button>
              </>) : (
                <button type="button" className="tuile" aria-pressed={!f.public} onClick={() => setF((x) => ({ ...x!, public: false }))}><b>Membres seulement</b><span>Invisible du site public, réservé aux porteurs de la carte.</span></button>)}
            </div>
            {f.type === 'reunion' && !f.public && !!f.reservee_concernes && (REUNION_GENERALE.test(f.titre)
              ? <p className="small" role="note" style={{ margin: '8px 0 0' }}>Une assemblée générale ou une réunion d’information générale n’est jamais réservée : elle restera visible de tous les membres.</p>
              : <p className="small" role="note" style={{ margin: '8px 0 0' }}>Les autres membres ne la voient pas : ni dans l’agenda, ni dans les nouvelles, ni dans la Diffusion ou la une. Pour inviter quelqu’un hors du pôle, inscrivez-le depuis la liste des inscrits.</p>)}
          </fieldset>
          <label className="coche"><input type="checkbox" checked={!!f.inscriptions_ouvertes} onChange={(e) => ch('inscriptions_ouvertes', e.target.checked)} /><span>Inscriptions ouvertes</span></label>
        </section>
      )}

      {etape === 3 && (
        <section className="act-etape" aria-labelledby="t-e3">
          <h2 id="t-e3">Prix et paiement</h2>
          <p>Tapez le prix normal : le prix cotisant et senior se calcule tout seul avec la remise de la maison (−{remise} %), arrondi à 0,50 € près. Vous pouvez le modifier.</p>
          <div className="grille2">
            <label className="champ"><span>Prix normal (€)</span><input className="input" inputMode="decimal" value={f.prix_carte} onChange={(e) => changerPrixNormal(e.target.value)} placeholder="Vide = entrée libre" /><small>Ce que paie un porteur de la carte seule.</small></label>
            <label className="champ"><span>Prix cotisant / senior (€)</span><input className="input" inputMode="decimal" value={f.prix_cotisant} onChange={(e) => ch('prix_cotisant', e.target.value)} placeholder="Vide = même prix" /><small>Cotisants et seniors à jour, et leurs enfants mineurs.</small></label>
          </div>
          {pc != null && !Number.isNaN(pc) && pc > 0 && (
            <div className="panneau act-calcul" aria-live="polite">
              <p style={{ margin: 0 }}><b>{euros(pc)}</b> — cotisant/senior <b>{euros(pk != null && !Number.isNaN(pk) ? pk : pc)}</b>
                {' '}<span className="pastille ok">{pk != null && !Number.isNaN(pk) && pk < pc ? `−${pctEconomie(pc, pk)} %` : 'sans remise'}</span></p>
              {(pk == null || Number.isNaN(pk) || euros(pk) !== euros(prixCotisantDe(pc, remise))) && (
                <button type="button" className="btn sm o" onClick={() => ch('prix_cotisant', String(prixCotisantDe(pc, remise)))}>Appliquer −{remise} % ({euros(prixCotisantDe(pc, remise))})</button>)}
            </div>
          )}
          <label className="champ"><span>Lien de paiement (facultatif)</span><input className="input" type="url" inputMode="url" value={f.lien_paiement} onChange={(e) => ch('lien_paiement', e.target.value)} placeholder="https://www.helloasso.com/…" aria-invalid={!https(f.lien_paiement)} />
            <small>Les inscrits verront un bouton « Payer maintenant ». Vous enregistrez ensuite le paiement avec « Encaisser » dans la liste (un reçu est créé).</small></label>
        </section>
      )}

      {etape === 4 && (
        <section className="act-etape" aria-labelledby="t-e4">
          <h2 id="t-e4">Pour les inscrits</h2>
          <p>Ces informations s’affichent seulement aux personnes inscrites, avec leur billet.</p>
          <label className="champ"><span>À apporter</span><textarea className="input" value={f.a_apporter} onChange={(e) => ch('a_apporter', e.target.value)} maxLength={500} placeholder="Par exemple : une bouteille d’eau, des chaussures confortables" /></label>
          <label className="champ"><span>Infos pratiques</span><textarea className="input" value={f.infos_participants} onChange={(e) => ch('infos_participants', e.target.value)} maxLength={3000} placeholder="Transport, horaires de retour, numéro de l’organisateur le jour J…" /></label>
        </section>
      )}

      {etape === 5 && (
        <section className="act-etape" aria-labelledby="t-e5">
          <h2 id="t-e5">Aperçu : comme le verra la famille</h2>
          {premiereErreur >= 0 && (
            <p className="act-note" role="note"><Picto n="info" />
              <span>Il reste à compléter : {erreurs.flat().join(' ')} <button className="lien" onClick={() => aller(premiereErreur)}>Y aller</button></span></p>
          )}
          <div className="act-apercu-cadre">
            <p className="lab">Dans l’agenda de l’espace membre</p>
            <CarteActivite e={{ ...f, debut: versIso(f.debut), fin: versIso(f.fin), seances: (f.seances as string[]).filter(Boolean).map((s) => versIso(s)), capacite: cap, age_min: amin, age_max: amax, prix_carte: pc, prix_cotisant: pc == null ? null : (pk ?? pc) }} pole={info}>
              <div className="es-actions"><span className="btn act-p" aria-hidden="true">Je m’inscris</span></div>
            </CarteActivite>
          </div>
          {!publier && <p className="act-note" role="note"><Picto n="info" /><span>Enregistrez en brouillon : le responsable ou l’adjoint du pôle relira et publiera.</span></p>}
        </section>
      )}
      {pied}
    </div>
  );
}

/* ---------------------------------------------------------------- Fiche organisateur */
function FicheActivite({ id, poles, vers }: { id: string; poles: PoleInfo[]; vers: (s?: string) => void }) {
  const sb = createClient();
  const { moi, aller, peutPointer, gouv, inscrire, tresorerie, finances, poles: mesPoles, secretariat, direction } = useAdmin();
  const { peutCreer, peutPublier } = useDroits();
  const [compteur, setCompteur] = useState<R | null>(null);
  const [merci, setMerci] = useState('');
  const [envoiMerci, setEnvoiMerci] = useState(false);
  const [aEncaisser, setAEncaisser] = useState<R | null>(null);
  const [aRembourser, setARembourser] = useState<{ p: R; reste: number } | null>(null);
  const [e, setE] = useState<R | null>(null);
  const [parts, setParts] = useState<R[] | null>(null);
  const [avec, setAvec] = useState<R[]>([]);
  const [errParts, setErrParts] = useState('');
  const [msgs, setMsgs] = useState<R[]>([]);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'a_payer' | 'absents'>('tous');
  const [texte, setTexte] = useState('');
  const [important, setImportant] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [annuler, setAnnuler] = useState(false);
  const [suppMsg, setSuppMsg] = useState<R | null>(null);
  const ecrire = useRef<HTMLTextAreaElement>(null);

  const chargerEv = useCallback(async () => {
    const { data, error } = await sb.from('evenements').select(COLS_EV).eq('id', id).maybeSingle();
    if (error || !data) { setErr(error ? messageErreur(error) : 'Activité introuvable.'); return; }
    setE(data);
  }, [sb, id]);
  const chargerParts = useCallback(async () => {
    const { data, error } = await sb.rpc('participants', { p_evenement: id });
    if (error) { setErrParts(messageErreur(error)); setParts([]); return; }
    // Numéro du reçu (paye_note) : lisible par les organisateurs sur les inscriptions
    const { data: notes } = await sb.from('inscriptions').select('id,paye_note').eq('evenement_id', id);
    const recus = new Map(((notes as R[]) ?? []).map((n) => [n.id, n.paye_note]));
    setErrParts(''); setParts(((data as R[]) ?? []).map((i) => ({ ...i, paye_note: recus.get(i.id) ?? null })));
    const { data: pers } = await sb.rpc('personnes_inscrites', { p_evenement: id });
    setAvec((pers as R[]) ?? []);
    // Compteur unique (même chiffre qu'au scanner) : présents de la journée + entrées sans billet
    const { data: c, error: ec } = await sb.rpc('compteur_evenement', { p_ev: id });
    setCompteur(ec ? null : (c as R));
  }, [sb, id]);
  const chargerMsgs = useCallback(async () => {
    const { data } = await sb.from('evenement_messages').select('*').eq('evenement_id', id).order('created_at', { ascending: false });
    setMsgs(data ?? []);
  }, [sb, id]);
  useEffect(() => {
    chargerEv(); chargerParts(); chargerMsgs();
    const t = setInterval(chargerParts, 30000);
    return () => clearInterval(t);
  }, [chargerEv, chargerParts, chargerMsgs]);

  const [places] = usePlacesRestantes(e ? [e] : null);
  if (!e) return <><button className="lien ad-retour" onClick={() => vers()}><Ico n="retour" /> Toutes les activités</button><p className="erreur" role="alert">{err}</p>{!err && <Chargement />}</>;

  const info = poles.find((p) => p.id === e.pole_id) ?? null;
  const gere = peutCreer(e.pole_id);
  const publie = peutPublier(e.pole_id);
  // Activité sans pôle (le forum) : le secrétariat et la direction du bureau informent et remercient aussi (la base vérifie)
  const informe = gere || (!e.pole_id && (!!secretariat || !!direction)) || e.organisateur_id === moi.id;
  const l = parts ?? [];
  const personnes = l.reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const payes = l.filter((i) => i.paye_le).reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const presentsBillets = l.filter((i) => i.pointe_le).reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const presents = compteur ? Number(compteur.dans_la_salle ?? 0) : presentsBillets;
  const sansBillet = compteur ? Number(compteur.sans_billet ?? 0) : 0;
  const commence = +new Date(e.debut) <= Date.now();
  const payant = e.prix_carte != null && Number(e.prix_carte) > 0;
  const restantes = !e.capacite ? null : places[e.id] ?? (parts && !errParts ? Math.max(0, e.capacite - personnes) : null);
  const vus = l.filter((i) => (filtre === 'tous' || (filtre === 'a_payer' ? !i.paye_le && Number(i.prix ?? 0) > 0 : !i.pointe_le))
    && correspond(q, i.nom, i.telephone, i.email, i.contact_urgence_nom));
  const d = datesDe(e);

  const flash = (m: string) => { setOk(m); setErr(''); setTimeout(() => setOk(''), 3500); };
  const majInscription = async (i: R, champs: R, libelle: string) => {
    setParts((x) => (x ?? []).map((y) => (y.id === i.id ? { ...y, ...champs } : y))); // réponse immédiate
    const { data, error } = await sb.from('inscriptions').update(champs).eq('id', i.id).select('id');
    if (error || !data?.length) { setErr(error ? messageErreur(error) : RIEN_ENREGISTRE); chargerParts(); } else flash(libelle);
  };
  // Rembourser : trésorier, adjoint, présidence (voit_finances, fin1), ou responsable / adjoint du pôle (la base vérifie ;
  // paiements_inscription et rembourser refusent le reste du gouvernement)
  const peutRembourser = !!finances || mesPoles.some((p) => p.id === e.pole_id && p.dirige);
  const ouvrirRemboursement = async (i: R) => {
    setErr('');
    // V5 (I4) : le billet et le déjà-remboursé viennent de paiements_inscription() (trésorerie, direction du pôle qui
    // organise) ; la table paiements n'est plus lisible pour les billets des autres.
    const { data, error } = await sb.rpc('paiements_inscription', { p_inscription: i.id });
    if (error) { setErr(messageErreur(error)); return; }
    const pmt = (data as R[] | null)?.[0];
    if (!pmt) { setErr(`Aucun reçu trouvé pour ce billet${i.paye_note ? ` (${i.paye_note})` : ''} : voyez avec le pôle Finances.`); return; }
    const deja = Number(pmt.deja_rembourse ?? 0);
    setARembourser({ p: pmt, reste: Math.round((Number(pmt.montant) - deja) * 100) / 100 });
  };
  // Bouton « Présent » : basculer_present écrit le billet ET la feuille de présence, jamais avant le jour de l'activité.
  // Repli (base pas encore à jour) : l'ancienne mise à jour directe du billet.
  const basculerPresent = async (i: R) => {
    const present = !i.pointe_le;
    setParts((x) => (x ?? []).map((y) => (y.id === i.id ? { ...y, pointe_le: present ? new Date().toISOString() : null } : y)));
    const { error } = await sb.rpc('basculer_present', { p_inscription: i.id, p_present: present });
    if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message ?? ''))) {
      return majInscription(i, present ? { pointe_le: new Date().toISOString(), pointe_par: moi.id } : { pointe_le: null, pointe_par: null },
        present ? `${i.nom} : présent.` : `${i.nom} : présence retirée.`);
    }
    if (error) { setErr(messageErreur(error)); chargerParts(); return; }
    flash(present ? `${i.nom} : présent${(i.nb_personnes || 1) > 1 ? ` avec sa famille (${i.nb_personnes})` : ''}.` : `${i.nom} : présence retirée.`);
    chargerParts();
  };
  const remercier = async () => {
    if (merci.trim().length < 5) return;
    setEnvoiMerci(true);
    const { data, error } = await sb.rpc('remercier_participants', { p_evenement: e.id, p_texte: merci.trim() });
    setEnvoiMerci(false);
    if (error) { setErr(/could not find the function/i.test(error.message ?? '') ? 'Les remerciements ne sont pas encore en service : envoyez un message aux inscrits.' : messageErreur(error)); return; }
    toast(`Merci envoyé : visible 30 jours dans l’agenda des inscrits${Number(data) > 0 ? `, ${data} membre${Number(data) > 1 ? 's' : ''} venu${Number(data) > 1 ? 's' : ''} prévenu${Number(data) > 1 ? 's' : ''}` : ''}.`, { type: 'ok' });
    chargerMsgs();
  };

  const exporter = () => exporterCsv(`activite-${e.slug}-${aujourdhui()}.csv`,
    ['Nom', 'Personnes', 'Accompagnants', 'Téléphone', 'E-mail', 'Contact d’urgence', 'Téléphone d’urgence', 'Remarque', 'Prix par personne', 'Payé le', 'Reçu', 'Présent', 'Membre', 'Carte active', 'Inscrit le'],
    l.map((i) => [i.nom, i.nb_personnes, avec.filter((x) => x.inscription_id === i.id).map((x) => `${x.prenom} ${x.nom ?? ''}${x.telephone ? ` (${telVu(x.telephone)})` : ''}${x.lien_maison ? ` – ${nomLien(x.lien_maison)}` : ''}`.trim()).join(' ; '), telCsv(i.telephone), i.email, i.contact_urgence_nom, telCsv(i.contact_urgence_tel), i.remarque, i.prix ?? '',
      i.paye_le ? fmtDate(i.paye_le, { dateStyle: 'short' }) : '', i.paye_le ? i.paye_note ?? '' : '', i.pointe_le ? `oui (${fmtHeure(i.pointe_le)})` : '', i.membre ? 'oui' : 'non',
      i.carte_active ? 'oui' : 'non', fmtDate(i.inscrit_le, { dateStyle: 'short', timeStyle: 'short' })]));

  const majEv = async (champs: R, libelle: string) => {
    const { data, error } = await sb.from('evenements').update(champs).eq('id', e.id).select('id');
    if (error) { setErr(messageErreur(error)); return false; }
    if (!data?.length) { setErr(RIEN_ENREGISTRE); return false; }
    flash(libelle); chargerEv(); return true;
  };
  const envoyer = async () => {
    if (!texte.trim()) return;
    setEnvoi(true);
    const { error } = await sb.from('evenement_messages').insert({ evenement_id: e.id, texte: texte.trim(), important });
    setEnvoi(false);
    if (error) { setErr(messageErreur(error)); return; }
    setTexte(''); setImportant(false); flash('Message envoyé : les inscrits le voient dans leur espace.'); chargerMsgs();
  };
  const dupliquer = async () => {
    const f = versForm({ ...e, ...((await infosActivite(e.id)) ?? {}) });
    copieEnAttente = { ...f, id: undefined, slug: undefined, statut: 'brouillon', debut: '', fin: '', seances: [], created_at: undefined, updated_at: undefined, cree_par: undefined, organisateur_id: undefined, inscriptions_ouvertes: true };
    vers('nouvelle');
  };
  const wa = texteWhatsApp(e, info ? nomCourt(info.nom) : undefined);

  return (
    <>
      <button className="lien ad-retour" onClick={() => vers()}><Ico n="retour" /> Toutes les activités</button>
      <header className="act-tete" style={stylePole(info?.couleur)}>
        <div>
          <p className="lab">{libType(e.type)}{info ? ` · Pôle ${nomCourt(info.nom)}` : ''}</p>
          <h1>{e.titre}</h1>
          <p>{d.length > 1 ? `${d.length} séances · prochaine : ${dateLongue(prochaineDate(e))}` : dateLongue(e.debut)}{e.lieu ? ` · ${e.lieu}` : ''}</p>
        </div>
        <Statut e={e} />
      </header>
      <p className="erreur" role="alert">{err}</p>
      {ok && <p className="succes" role="status">{ok}</p>}

      {e.statut === 'brouillon' && (
        <div className="act-note" role="note"><Picto n="info" />
          <span>{publie ? 'Brouillon : la famille ne le voit pas encore.' : 'Brouillon : le responsable ou l’adjoint du pôle le relira et le publiera.'}
            {publie && <> <button className="btn act-p sm" onClick={() => majEv({ statut: 'publie' }, 'Activité publiée : elle apparaît dans l’agenda.')}>Publier maintenant</button></>}</span>
        </div>
      )}

      <div className="act-chiffres">
        <div className="act-chiffre"><b>{personnes}</b><span>{personnes > 1 ? 'personnes inscrites' : 'personne inscrite'}</span></div>
        <div className="act-chiffre"><b>{restantes ?? (e.capacite ? e.capacite : '∞')}</b><span>{restantes == null ? (e.capacite ? 'places au total' : 'places sans limite') : restantes === 0 ? 'complet' : restantes > 1 ? 'places restantes' : 'place restante'}</span></div>
        {payant && <div className="act-chiffre"><b>{payes}<small> / {personnes}</small></b><span>ont payé</span></div>}
        <div className="act-chiffre"><b>{presents}</b><span>{presents > 1 ? 'présents' : 'présent'}{sansBillet > 0 ? ` (dont ${sansBillet} sans billet)` : ''}{compteur?.jour && compteur.aujourdhui === false ? ` le ${fmtDate(compteur.jour, { day: 'numeric', month: 'short' })}` : ''}</span></div>
      </div>

      <div className="act-actions">
        {gere && <button className="btn act-p" onClick={() => vers(`${e.id}/modifier`)}><Ico n="journal" /> Modifier</button>}
        {peutPointer && e.statut === 'publie' && <button className="btn act-p" onClick={() => aller('forum', e.id)}><Ico n="scan" /> Accueil et scan</button>}
        <BoutonCopier texte={lienInvitation(e)} libelle="Copier le lien d’invitation" />
        <a className="btn o" href={lienWhatsApp(wa)} target="_blank" rel="noopener noreferrer"><Ico n="whatsapp" /> Partager sur WhatsApp</a>
        {gere && <button className="btn o" onClick={dupliquer}><Ico n="ajout" /> Dupliquer</button>}
        {gere && e.statut === 'publie' && <button className="btn o" onClick={() => majEv({ inscriptions_ouvertes: !e.inscriptions_ouvertes }, e.inscriptions_ouvertes ? 'Inscriptions fermées.' : 'Inscriptions ouvertes.')}>{e.inscriptions_ouvertes ? 'Fermer les inscriptions' : 'Rouvrir les inscriptions'}</button>}
        {gere && e.statut !== 'annule' && <button className="btn o ad-danger-o" onClick={() => setAnnuler(true)}>Annuler l’activité</button>}
        {gere && e.statut === 'annule' && publie && <button className="btn o" onClick={() => majEv({ statut: 'publie', inscriptions_ouvertes: true }, 'Activité rétablie.')}>Rétablir l’activité</button>}
      </div>

      {/* Participants */}
      <section className="ad-pile" aria-labelledby="t-parts">
        <div className="ad-titre"><h2 id="t-parts" className="ad-h2" style={{ margin: 0 }}>Les inscrits <span className="ad-compte">{l.length}</span></h2>
          <div className="act-actions">
            {l.length > 0 && <button className="btn o sm" onClick={exporter}><Ico n="export" /> Exporter (tableur)</button>}
            {(gouv || (!e.pole_id && (!!secretariat || !!direction))) && <button className="btn o sm" onClick={() => inscrire(e.id)}><Ico n="ajout" /> Inscrire quelqu’un</button>}
            <button className="btn o sm" onClick={chargerParts}>Actualiser</button>
          </div></div>
        {errParts ? <p className="panneau"><Ico n="cadenas" taille={22} /> {errParts}</p> : !parts ? <Chargement /> : !l.length ? (
          <Vide titre="Personne n’est encore inscrit." texte="Partagez le lien d’invitation ou le message WhatsApp : l’inscription se fait en un toucher." />
        ) : (<>
          <div className="ad-barre">
            <input className="input" type="search" placeholder="Nom, téléphone…" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Rechercher un inscrit" />
          </div>
          <Puces label="Filtre" valeur={filtre} changer={setFiltre} options={[['tous', 'Tous'], ...(payant ? [['a_payer', 'Pas encore payé']] as [typeof filtre, string][] : []), ['absents', 'Pas encore arrivés']]} />
          <ul className="act-participants">
            {vus.map((i) => {
              const waP = whatsapp(i.telephone);
              return (
                <li key={i.id} className="act-part">
                  <div className="act-part-txt">
                    <b>{i.nom}{i.nb_personnes > 1 ? ` (+${i.nb_personnes - 1})` : ''}</b>
                    <span>
                      {i.telephone ? <a href={`tel:${telNet(i.telephone)}`}>{telVu(i.telephone)}</a> : 'Sans téléphone'}
                      {waP && <> · <a href={waP} target="_blank" rel="noopener noreferrer">WhatsApp</a></>}
                      {i.email ? ` · ${i.email}` : ''}
                    </span>
                    <span className={i.contact_urgence_tel ? 'act-part-urg' : ''}>
                      Urgence : {i.contact_urgence_nom || i.contact_urgence_tel ? <>{i.contact_urgence_nom ?? ''}{i.contact_urgence_tel ? <> · <a href={`tel:${telNet(i.contact_urgence_tel)}`}>{telVu(i.contact_urgence_tel)}</a></> : ''}</> : 'non renseigné'}
                    </span>
                    {avec.filter((x) => x.inscription_id === i.id).length > 0 && (
                      <span>Avec : {avec.filter((x) => x.inscription_id === i.id).map((x, k) => <span key={k}>{k ? ' · ' : ''}{x.prenom} {x.nom ?? ''}{x.telephone ? <> (<a href={`tel:${telNet(x.telephone)}`}>{telVu(x.telephone)}</a>)</> : ''}{x.lien_maison ? `, ${nomLien(x.lien_maison).toLowerCase()}` : ''}</span>)}</span>)}
                    {i.remarque && <span>Remarque : {i.remarque}</span>}
                    <span>{Number(i.prix ?? 0) > 0 ? `${euros(Number(i.prix))} par personne${i.nb_personnes > 1 ? ` · ${euros(Number(i.prix) * i.nb_personnes)} au total` : ''}` : 'Sans frais'}{!i.membre ? ' · non membre' : i.carte_active ? '' : ' · carte pas active'}</span>
                  </div>
                  <div className="act-part-actions">
                    {Number(i.prix ?? 0) > 0 && (i.paye_le ? (<>
                      <span className="act-bascule act-paye">Payé le {fmtDate(i.paye_le, { day: 'numeric', month: 'short' })}{i.paye_note ? ` · ${i.paye_note}` : ''}</span>
                      {peutRembourser && <button className="btn o sm ad-danger-o" onClick={() => ouvrirRemboursement(i)}>Rembourser</button>}
                    </>) : (
                      <>{i.paye_note && <span className="pastille att">{i.paye_note}</span>}<button className="btn act-p sm" disabled={!(gere || tresorerie)} onClick={() => setAEncaisser(i)}><Ico n="caisse" taille={22} /> Encaisser</button></>
                    ))}
                    <button className="act-bascule" aria-pressed={!!i.pointe_le} disabled={!gere} onClick={() => basculerPresent(i)}>{i.pointe_le ? `Présent (${fmtHeure(i.pointe_le)})` : 'Présent'}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>)}
      </section>

      <PanneauAffiche e={e as any} gouv={gouv} gere={gere} recharger={chargerEv} />
      {e.statut === 'publie' && <Prevenus id={e.id} />}
      {e.type === 'sortie' && <AccompagnementSortie id={e.id} gere={gere} />}

      {/* activites : qui anime (l'intervenant fait l'appel de ses séances, le jour même) */}
      {e.type !== 'reunion' && <IntervenantsActivite e={e} gere={gere} />}

      {/* Émargement par séance */}
      <Emargement e={e} />

      {/* Informer les inscrits */}
      <section className="ad-pile" aria-labelledby="t-msgs">
        <h2 id="t-msgs" className="ad-h2">Informer les inscrits</h2>
        {informe && commence && e.statut !== 'annule' && (
          <div className="panneau act-ecrire">
            <label className="champ"><span>Remercier les participants</span>
              <textarea className="input" value={merci} onChange={(x) => setMerci(x.target.value)} maxLength={2000}
                placeholder={`Merci d’être venus si nombreux à « ${e.titre} » ! Les photos arrivent bientôt.`} /></label>
            <div className="act-actions">
              <button className="btn act-p" disabled={merci.trim().length < 5 || envoiMerci} onClick={remercier}>{envoiMerci ? 'Envoi…' : 'Remercier les participants'}</button>
              {merci.trim() && <BoutonCopier texte={`*${e.titre}*\n${merci.trim()}\n\n— Diémé Kunda`} libelle="Copier pour WhatsApp" />}
            </div>
            <small className="aide">Le message reste 30 jours dans l’agenda des inscrits ; les membres venus reçoivent une notification (une seule fois). Les visiteurs sans compte : copiez le texte dans le groupe WhatsApp.</small>
          </div>
        )}
        {informe && (
          <div className="panneau act-ecrire">
            <label className="champ"><span>Votre message</span>
              <textarea ref={ecrire} className="input" value={texte} onChange={(x) => setTexte(x.target.value)} maxLength={2000} placeholder="Par exemple : rendez-vous avancé à 13 h, pensez à vos billets de métro." /></label>
            <label className="coche"><input type="checkbox" checked={important} onChange={(x) => setImportant(x.target.checked)} /><span>Important (changement d’horaire, annulation…) : le message s’affiche en rouge</span></label>
            <div className="act-actions">
              <button className="btn act-p" disabled={!texte.trim() || envoi} onClick={envoyer}>{envoi ? 'Envoi…' : 'Envoyer aux inscrits'}</button>
              {texte.trim() && <BoutonCopier texte={`*${e.titre}*\n${important ? 'IMPORTANT : ' : ''}${texte.trim()}\n\n— Diémé Kunda`} libelle="Copier pour WhatsApp" />}
            </div>
            <small className="aide">Le message apparaît dans « Mon agenda » de chaque inscrit. Pour être sûr qu’il soit lu à temps, copiez-le aussi dans le groupe WhatsApp.</small>
          </div>
        )}
        {!msgs.length ? <p className="muted">Aucun message envoyé pour le moment.</p> : (
          <ul className="act-messages">
            {msgs.map((m) => (
              <li key={m.id} className={`act-message${m.important ? ' important' : ''}`}>
                <div className="act-message-tete">
                  <small>{m.merci ? 'Remerciements · ' : m.important ? 'Important · ' : ''}{fmtDate(m.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  {informe && <button className="lien" onClick={() => setSuppMsg(m)}>Supprimer</button>}
                </div>
                <p>{m.texte}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ad-pile" aria-labelledby="t-vue">
        <h2 id="t-vue" className="ad-h2">Comme la voit la famille</h2>
        <CarteActivite e={e} pole={info} restantes={restantes} />
      </section>

      {aEncaisser && <FeuilleEncaisserInscription ins={aEncaisser} titre={e.titre} fermer={() => setAEncaisser(null)}
        fait={(n) => { flash(`${aEncaisser.nom} : payé, reçu ${n}.`); setAEncaisser(null); chargerParts(); }} />}
      {aRembourser && <FeuilleRembourser paiement={aRembourser.p} reste={aRembourser.reste} fermer={() => setARembourser(null)}
        fait={(n) => { flash(`Remboursement enregistré : reçu ${n}.`); setARembourser(null); chargerParts(); }} />}
      <Feuille titre="Annuler l’activité" ouverte={annuler} fermer={() => setAnnuler(false)}
        pied={<button className="btn xl plein danger" onClick={async () => {
          const fait = await majEv({ statut: 'annule', inscriptions_ouvertes: false }, 'Activité annulée.');
          setAnnuler(false);
          if (fait && l.length) {
            setTexte(`L’activité « ${e.titre} » est annulée. Nous sommes désolés. ${payes > 0 ? 'Les personnes qui ont déjà payé seront contactées pour le remboursement.' : ''}`.trim());
            setImportant(true);
            setTimeout(() => ecrire.current?.focus(), 200);
          }
        }}>Oui, annuler l’activité</button>}>
        <p>« {e.titre} » restera visible, marquée « Annulée », et les inscriptions seront fermées.</p>
        {l.length > 0 && <p>Ensuite, un message prêt à envoyer aux {l.length} inscrit{l.length > 1 ? 's' : ''} vous sera proposé.</p>}
      </Feuille>
      <Feuille titre="Supprimer le message" ouverte={!!suppMsg} fermer={() => setSuppMsg(null)}
        pied={<button className="btn xl plein danger" onClick={async () => {
          const { data, error } = await sb.from('evenement_messages').delete().eq('id', suppMsg!.id).select('id');
          setSuppMsg(null); if (error || !data?.length) setErr(error ? messageErreur(error) : RIEN_ENREGISTRE); else { flash('Message supprimé.'); chargerMsgs(); }
        }}>Supprimer</button>}>
        <p>Les inscrits ne le verront plus dans leur espace.</p>
      </Feuille>
    </>
  );
}

function BoutonCopier({ texte, libelle }: { texte: string; libelle: string }) {
  const [ok, setOk] = useState(false);
  return <button className="btn o" onClick={async () => { setOk(await copier(texte)); setTimeout(() => setOk(false), 2500); }}>{ok ? 'Copié' : libelle}</button>;
}

/** Combien de familles et d'accompagnateurs la maison a prévenus automatiquement à la publication. */
function Prevenus({ id }: { id: string }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null>(null);
  useEffect(() => { sb.rpc('sollicitations_evenement', { p_evt: id }).then(({ data }) => setL((data ?? []) as R[])); }, [sb, id]);
  if (!l || !l.length) return null;
  const f = l.find((x) => x.raison === 'pour_ma_famille'), a = l.find((x) => x.raison === 'accompagner');
  return (
    <p className="small" style={{ margin: 0, padding: '12px 14px', borderRadius: 12, background: 'var(--ivoire)', border: '1px solid var(--line)' }}>
      <b>Prévenus automatiquement à la publication :</b>{' '}
      {[f && `${f.prevenus} famille${f.prevenus > 1 ? 's' : ''} dont un enfant a l’âge (${f.vus} l’ont vu)`,
        a && `${a.prevenus} accompagnateur${a.prevenus > 1 ? 's' : ''} (${a.vus} l’ont vu)`].filter(Boolean).join(' · ')}.
    </p>
  );
}
