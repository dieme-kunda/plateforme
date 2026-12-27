'use client';
// Journal lisible : chaque ligne devient une phrase (« Awa a encaissé une carte d'adhésion (30 €) pour Lamine Diémé »).
// V8 (L3) : journal du bureau (par défaut) et journal technique, lignes regroupées (« Awa a ajouté 5 personnes au
// registre »), filtres période / type / pôle / qui / personne concernée, résumé de la semaine. Le journal ne garde plus
// aucune valeur personnelle : seulement le nom des champs modifiés (champs_modifies). Lecture par journal_groupe
// (security invoker : la règle de lecture et le masquage santé s'appliquent) ; repli sur la lecture directe si le
// SQL du lot n'est pas encore appliqué.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { OBJETS_PAIEMENT, POLES, STATUTS_CARTE, STATUTS_DEMANDE, fmtDate } from '@/lib/donnees';
import { Chargement, Vide, eur, nomDe, useAdmin, type R } from './outils';
import './journal.css';

type Noms = { profils: Map<string, R>; paiements: Map<string, R>; inscriptions: Map<string, R>; publications: Map<string, R>; evenements: Map<string, R>; demandes: Map<string, R> };

const TABLES: (keyof Noms)[] = ['paiements', 'inscriptions', 'publications', 'evenements', 'demandes'];
const COLS: Record<string, string> = {
  paiements: 'id,objet,montant,payeur_nom,numero_recu', inscriptions: 'id,nom,nb_personnes,evenements(titre)',
  publications: 'id,titre', evenements: 'id,titre', demandes: 'id,sante,services(nom)',
};

// Charge les objets cités par les lignes du journal (paiements, inscriptions…) pour écrire des phrases
export function useNomsJournal(lignes: R[]): Noms {
  const sb = createClient();
  const { membres } = useAdmin();
  const [maps, setMaps] = useState<Omit<Noms, 'profils'>>({ paiements: new Map(), inscriptions: new Map(), publications: new Map(), evenements: new Map(), demandes: new Map() });
  const cle = lignes.map((l) => l.id).join(',');
  useEffect(() => {
    if (!lignes.length) return;
    (async () => {
      const res: R = {};
      await Promise.all(TABLES.map(async (t) => {
        const ids = [...new Set(lignes.filter((l) => l.objet === t && /^[0-9a-f-]{36}$/i.test(l.objet_id ?? '')).map((l) => l.objet_id))];
        if (!ids.length) { res[t] = new Map(); return; }
        const { data } = await sb.from(t).select(COLS[t]).in('id', ids.slice(0, 300));
        res[t] = new Map(((data as R[] | null) ?? []).map((x) => [x.id, x]));
      }));
      setMaps(res as any);
    })();
  }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps
  const profils = useMemo(() => new Map(membres.map((m) => [m.id, m])), [membres]);
  return { profils, ...maps };
}

const CHAMPS: Record<string, string> = {
  prenom: 'prénom', nom: 'nom', nom_usage: 'nom d’usage', telephone: 'téléphone', email: 'e-mail', ville: 'ville', pays: 'pays', village: 'village', village_id: 'village',
  village2: 'second village', village2_id: 'second village', date_naissance: 'date de naissance', formule_souhaitee: 'formule souhaitée', visible_annuaire: 'répertoire',
  consentement_image: 'droit à l’image', consentement_nouvelles: 'nouvelles par e-mail', consentement_poles_le: 'partage avec les pôles', telephone_visible: 'téléphone visible',
  langues: 'langues', langues_codes: 'langues', competences: 'compétences', competences_codes: 'compétences', metier: 'métier', activite: 'activité', logement: 'logement',
  departement: 'département', fiche_complete: 'fiche', parrain: 'parrain', enfants: 'enfants', fratrie: 'fratrie', disponibilites: 'disponibilités',
  disponibilites_codes: 'disponibilités', apport: 'ce qu’il apporte', apport_codes: 'ce qu’il apporte', annee_arrivee_parents: 'arrivée des parents',
  contact_urgence_nom: 'contact d’urgence', contact_urgence_tel: 'contact d’urgence', remarque: 'remarque', afficher_cote_mere: 'côté mère', payeur_nom: 'payeur', note: 'note',
};
/** Champs modifiés, en mots : la liste vient de champs_modifies (V8 : plus aucune valeur au journal) ou des clés restantes. */
export function champsLisibles(d: R): string[] {
  const cles = [...(Array.isArray(d.champs_modifies) ? (d.champs_modifies as string[]) : []), ...Object.keys(d)];
  return [...new Set(cles.map((k) => CHAMPS[k]).filter(Boolean))];
}

export function phraseJournal(j: R, n: Noms): string {
  const qui = j.acteur_nom || 'Quelqu’un';
  const d: R = j.details ?? {};
  const surProfil = () => nomDe(n.profils.get(j.objet_id));
  switch (j.objet) {
    case 'paiements': {
      const p = n.paiements.get(j.objet_id);
      if (j.action === 'création') return p ? `${qui} a encaissé ${(OBJETS_PAIEMENT[p.objet] ?? 'un paiement').toLowerCase()} (${eur(p.montant)}) pour ${p.payeur_nom ?? '—'} · reçu ${p.numero_recu}` : `${qui} a enregistré un paiement`;
      if ('depose_en_banque_le' in d) return `${qui} a marqué en banque les espèces${p ? ` du reçu ${p.numero_recu} (${eur(p.montant)})` : ''}`;
      return `${qui} a modifié un paiement`;
    }
    case 'profils': {
      const cible = surProfil();
      const soi = j.acteur_id && j.acteur_id === j.objet_id;
      if (j.action === 'a signé la charte') return `${qui} a signé la charte`;
      if (j.action === 'création') return `Un compte a été créé${cible !== '—' ? ` pour ${cible}` : ''}`;
      if (j.action === 'suppression') return `${qui} a supprimé un compte`;
      if ('statut' in d && !('carte_valide_jusquau' in d)) return `${qui} a passé la carte de ${cible} à « ${STATUTS_CARTE[d.statut] ?? d.statut} »${d.motif ? `. Motif : « ${d.motif} »` : ''}`;
      if ('carte_valide_jusquau' in d) return `La carte de ${cible} est active jusqu’au ${fmtDate(d.carte_valide_jusquau, { dateStyle: 'long' })}`;
      // V5 (B1) : le journal ne garde plus les valeurs financières ni le lien d'alliance (noms des champs seulement, et
      // 'finances_modifiees' n'arrive qu'au trésorier, à son adjoint et à la présidence)
      if (Array.isArray(d.finances_modifiees)) return (d.finances_modifiees as string[]).includes('cotisation_a_jour_jusquau')
        ? `La cotisation de ${cible} a été mise à jour` : `${qui} a modifié la formule ou le paiement de ${cible}`;
      if (d.famille_modifiee) return soi ? `${qui} a mis à jour sa famille` : `${qui} a mis à jour la famille de ${cible}`;
      if (d.nouveau_qr) return `La carte de ${cible} a un nouveau QR code`;
      if ('role' in d) return `${qui} a donné à ${cible} l’accès « ${d.role === 'admin' ? 'Administrateur' : d.role === 'gouvernement' ? 'Gouvernement' : 'Membre'} »`;
      if ('benevole' in d || 'intervenant' in d) {
        const oui = [] as string[], non = [] as string[];
        if ('benevole' in d) (d.benevole ? oui : non).push('bénévole');
        if ('intervenant' in d) (d.intervenant ? oui : non).push('intervenant');
        const etat = [oui.length ? `est ${oui.join(' et ')}` : '', non.length ? `n’est plus ${non.join(' ni ')}` : ''].filter(Boolean).join(' et ');
        return `${qui} a indiqué que ${cible} ${etat}`;
      }
      if ('numero_membre' in d) return `${cible} a reçu le numéro ${d.numero_membre}`;
      if (j.action === 'effacement de compte') return `${qui} a effacé un compte (anonymisé)${d.motif ? `. Motif : « ${d.motif} »` : ''}`;
      if (j.action !== 'modification' && j.action) return `${qui} : ${j.action}${cible !== '—' ? ` (${cible})` : ''}`;
      const champs = champsLisibles(d);
      return soi ? `${qui} a mis à jour sa fiche${champs.length ? ` (${champs.join(', ')})` : ''}` : `${qui} a modifié la fiche de ${cible}${champs.length ? ` (${champs.join(', ')})` : ''}`;
    }
    case 'demandes': {
      const x = n.demandes.get(j.objet_id);
      const sv = x?.services?.nom ? ` « ${x.services.nom} »` : '';
      const num = d.numero ? ` ${d.numero}` : '';
      const pole = (id?: string) => (id ? POLES.find((o) => o.id === id)?.nom ?? id : '?');
      // backoffice_dossier.sql §8 : reprise par le gouvernement (tracée) et réorientation vers un autre pôle
      if (j.action === 'attribution_referent') return d.soi_meme ? `${qui} (direction du pôle ${pole(d.pole_id)}) s’est nommé référent de la demande${num}`
        : `${qui} (direction du pôle ${pole(d.pole_id)}) a nommé le référent de la demande${num}`;
      if (j.action === 'reprise_demande') return `${qui} s’est nommé référent de la demande${num} (pôle ${pole(d.pole_id)}) : il lit désormais l’échange comme référent`;
      if (j.action === 'reorientation') return `${qui} a réorienté la demande${num} du pôle ${pole(d.de)} vers le pôle ${pole(d.vers)}`;
      if (j.action === 'création') return `${qui} a déposé une demande${sv}`;
      if ('referent_id' in d) return d.referent_id ? `${qui} a confié une demande${sv} à ${nomDe(n.profils.get(d.referent_id))}` : `${qui} a retiré le référent d’une demande${sv}`;
      if ('statut' in d) return `${qui} a passé une demande${sv} à « ${STATUTS_DEMANDE[d.statut] ?? d.statut} »`;
      return `${qui} a modifié une demande${sv}`;
    }
    case 'inscriptions': {
      const i = n.inscriptions.get(j.objet_id);
      const ev = i?.evenements?.titre ? ` à « ${i.evenements.titre} »` : '';
      if (j.action === 'création') return `${i?.nom ?? 'Une personne'} a été inscrit(e)${ev}${(i?.nb_personnes ?? 1) > 1 ? ` (${i?.nb_personnes} personnes)` : ''}`;
      if ('pointe_le' in d) return `${qui} a fait entrer ${i?.nom ?? 'une personne'}${ev}`;
      if (j.action === 'suppression') return `${qui} a supprimé une inscription`;
      return `${qui} a modifié l’inscription de ${i?.nom ?? 'une personne'}`;
    }
    case 'publications': {
      const t = n.publications.get(j.objet_id)?.titre;
      const titre = t ? ` « ${t} »` : '';
      if (j.action === 'création') return `${qui} a écrit l’annonce${titre}`;
      if (j.action === 'suppression') return `${qui} a supprimé une annonce`;
      if ('publie' in d) return d.publie ? `${qui} a publié l’annonce${titre}` : `${qui} a retiré l’annonce${titre}`;
      return `${qui} a modifié l’annonce${titre}`;
    }
    case 'evenements': {
      const t = n.evenements.get(j.objet_id)?.titre;
      const titre = t ? ` « ${t} »` : '';
      if (j.action === 'création') return `${qui} a créé l’événement${titre}`;
      if (j.action === 'suppression') return `${qui} a supprimé un événement`;
      if ('inscriptions_ouvertes' in d) return `${qui} a ${d.inscriptions_ouvertes ? 'ouvert' : 'fermé'} les inscriptions de${titre || ' l’événement'}`;
      return `${qui} a modifié l’événement${titre}`;
    }
    case 'pole_membres': return `${qui} a ${j.action === 'suppression' ? 'retiré quelqu’un d’un pôle' : j.action === 'création' ? 'ajouté quelqu’un à un pôle' : 'changé une fonction dans un pôle'}`;
    case 'personnes': return `${qui} a ${j.action === 'création' ? 'ajouté une personne au' : j.action === 'suppression' ? 'retiré une personne du' : 'mis à jour une fiche du'} registre des familles`;
    case 'liens': return `${qui} a ${j.action === 'suppression' ? 'retiré' : 'ajouté'} un lien de parenté${d.type === 'conjoint' ? ' (conjoint)' : d.type === 'parent' ? ' (parent et enfant)' : ''}`;
    case 'foyers': case 'foyer_membres': return `${qui} a ${j.action === 'suppression' ? 'retiré quelqu’un d’un' : 'mis à jour un'} foyer`;
    case 'demandes_rattachement': return `${qui} a ${j.action === 'création' ? 'demandé un rattachement familial' : `répondu à une demande de rattachement${d.statut ? ` (${d.statut === 'acceptee' ? 'acceptée' : d.statut === 'refusee' ? 'refusée' : d.statut})` : ''}`}`;
    case 'villages': return `${qui} a ${j.action === 'création' ? 'proposé' : 'mis à jour'} un village`;
    case 'tarifs': return `${qui} a ${j.action === 'création' ? 'ajouté' : 'modifié'} un tarif`;
    case 'reglages': return `${qui} a modifié un réglage du site`;
    case 'canaux': return `${qui} a ${j.action === 'création' ? 'ouvert' : 'modifié'} un canal de discussion`;
    case 'poles': case 'services': return `${qui} a modifié l’organisation des pôles et services`;
    default: return `${qui} — ${j.action ?? ''} ${j.objet ?? ''}`.trim();
  }
}

/* ================================================================ V8 (L3) : groupes, filtres, résumé */

/** Groupe renvoyé par journal_groupe (lignes successives : même acteur, même objet, même action, à moins de 15 min). */
export type Groupe = {
  debut: string; fin: string; acteur_id: string | null; acteur_nom: string | null; objet: string | null; action: string | null;
  categorie: string | null; niveau: string | null; pole_id: string | null; nombre: number; ids: number[]; objet_ids: string[]; details: R | null;
};

const CATEGORIES: [string, string][] = [
  ['', 'Tous les types'], ['finances', 'Argent'], ['cartes', 'Cartes'], ['organisation', 'Pôles, rôles et accès'], ['reglages', 'Réglages et tarifs'],
  ['demandes', 'Demandes'], ['activites', 'Activités et inscriptions'], ['communication', 'Annonces et canaux'], ['inscriptions', 'Nouveaux comptes'],
  ['fiches', 'Fiches des membres'], ['familles', 'Registre des familles'], ['avenir', 'Fonds d’avenir'], ['autre', 'Autre'],
];

/** Ligne « type journal » tirée d'un groupe (pour réutiliser phraseJournal et le chargement des noms). */
const ligneDe = (g: Groupe): R => ({ id: g.ids[0], le: g.fin, acteur_id: g.acteur_id, acteur_nom: g.acteur_nom, objet: g.objet, action: g.action, objet_id: g.objet_ids[0], details: g.details });

/** Phrase d'un groupe : au pluriel quand il compte plusieurs lignes (« a ajouté 5 personnes au registre »). */
export function phraseGroupe(g: Groupe, n: Noms): string {
  if (g.nombre <= 1) return phraseJournal(ligneDe(g), n);
  const qui = g.acteur_nom || 'Quelqu’un';
  const k = g.nombre;
  const d: R = g.details ?? {};
  const soi = g.acteur_id && g.objet_ids.every((o) => o === g.acteur_id);
  switch (g.objet) {
    case 'paiements': return g.action === 'création' ? `${qui} a encaissé ${k} paiements` : `${qui} a modifié ${k} paiements`;
    case 'personnes': case 'personne':
      return g.action === 'création' ? `${qui} a ajouté ${k} personnes au registre des familles`
        : g.action === 'suppression' ? `${qui} a retiré ${k} personnes du registre des familles` : `${qui} a mis à jour ${k} fiches du registre des familles`;
    case 'liens': return `${qui} a ${g.action === 'suppression' ? 'retiré' : 'ajouté'} ${k} liens de parenté`;
    case 'foyers': case 'foyer_membres': return `${qui} a mis à jour ${k} fois un foyer`;
    case 'inscriptions':
      if ('pointe_le' in d) return `${qui} a fait entrer ${k} personnes`;
      if (g.action === 'création') return g.acteur_id ? `${qui} a enregistré ${k} inscriptions` : `${k} inscriptions en ligne`;
      return `${qui} a modifié ${k} inscriptions`;
    case 'profils':
      if (g.action === 'a signé la charte') return `${k} membres ont signé la charte`;
      if (g.action === 'création') return `${k} comptes ont été créés`;
      if (soi) return `${qui} a mis à jour sa fiche (${k} enregistrements)`;
      if ('carte_valide_jusquau' in d) return `${qui} a activé ou prolongé ${k} cartes`;
      return `${qui} a modifié ${k} fiches de membres`;
    case 'demandes': return g.action === 'création' ? `${qui} a déposé ${k} demandes` : `${qui} a modifié ${k} demandes`;
    case 'villages': return `${qui} a ${g.action === 'création' ? 'proposé' : 'mis à jour'} ${k} villages`;
    case 'publications': return `${qui} a modifié ${k} fois des annonces`;
    case 'evenements': return `${qui} a modifié ${k} fois des événements`;
    case 'pole_membres': return `${qui} a fait ${k} changements dans les pôles`;
    case 'tarifs': case 'reglages': return `${qui} a modifié ${k} réglages ou tarifs`;
    default: return `${phraseJournal(ligneDe(g), n)} (et ${k - 1} fois de plus)`;
  }
}

const absente = (e: any) => !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist/i.test(e.message ?? ''));
const auj = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const ilYa = (jours: number) => new Date(Date.now() - jours * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

/** Résumé de la semaine (journal_resume) : réservé au gouvernement et au secrétariat ; invisible sinon. */
function Resume() {
  const sb = createClient();
  const [jours, setJours] = useState<7 | 30>(7);
  const [l, setL] = useState<R[] | null>(null);
  const [cache, setCache] = useState(false);
  useEffect(() => {
    setL(null);
    sb.rpc('journal_resume', { p_du: ilYa(jours - 1), p_au: auj() }).then(({ data, error }) => {
      if (error) { setCache(true); return; }
      setL((data ?? []) as R[]);
    });
  }, [sb, jours]);
  if (cache) return null;
  const rubriques = (l ?? []).filter((x) => x.rubrique !== 'Qui a agi' && x.nombre !== null && Number(x.nombre) > 0);
  const acteurs = (l ?? []).filter((x) => x.rubrique === 'Qui a agi').slice(0, 5);
  return (
    <section className="jr-resume panneau" aria-labelledby="jr-resume-t">
      <div className="jr-resume-tete">
        <h2 id="jr-resume-t" className="ad-h2">Résumé {jours === 7 ? 'des 7 derniers jours' : 'des 30 derniers jours'}</h2>
        <div className="puces" role="group" aria-label="Période du résumé">
          <button type="button" className="puce-choix" aria-pressed={jours === 7} onClick={() => setJours(7)}>7 jours</button>
          <button type="button" className="puce-choix" aria-pressed={jours === 30} onClick={() => setJours(30)}>30 jours</button>
        </div>
      </div>
      {!l ? <Chargement /> : !rubriques.length ? <p className="muted">Rien de notable sur cette période.</p> : (
        <ul className="jr-chiffres">
          {rubriques.map((x) => <li key={x.ordre}><b>{x.libelle === 'total encaissé (€)' ? eur(x.nombre) : Number(x.nombre).toLocaleString('fr-FR')}</b><span>{x.libelle === 'total encaissé (€)' ? 'encaissés' : x.libelle}</span><small>{x.rubrique}</small></li>)}
        </ul>)}
      {!!acteurs.length && <p className="jr-acteurs"><b>Qui a agi :</b> {acteurs.map((a) => `${a.libelle} (${a.nombre})`).join(' · ')}</p>}
    </section>
  );
}

/** Champ de recherche d'un membre (« Qui », « Personne concernée ») : liste de tous les membres, recherche par nom ou numéro. */
function ChoixMembre({ libelle, valeur, changer, membres }: { libelle: string; valeur: string; changer: (id: string) => void; membres: R[] }) {
  const id = libelle.replace(/\W+/g, '-').toLowerCase();
  const etiquette = (m: R) => `${nomDe(m)}${m.numero_membre ? ` · ${m.numero_membre}` : ''}`;
  const parEtiquette = useMemo(() => new Map(membres.map((m) => [etiquette(m), m.id])), [membres]);
  const choisi = membres.find((m) => m.id === valeur);
  const [texte, setTexte] = useState(choisi ? etiquette(choisi) : '');
  useEffect(() => { if (!valeur) setTexte(''); }, [valeur]);
  return (
    <label className="champ"><span>{libelle}</span>
      <input className="input" list={`jr-${id}`} value={texte} placeholder="Tout le monde" autoComplete="off"
        onChange={(e) => { setTexte(e.target.value); const m = parEtiquette.get(e.target.value); if (m) changer(m); else if (!e.target.value) changer(''); }} />
      <datalist id={`jr-${id}`}>{membres.map((m) => <option key={m.id} value={etiquette(m)} />)}</datalist>
    </label>
  );
}

type Filtres = { niveau: 'bureau' | 'tout'; categorie: string; pole: string; acteur: string; personne: string; du: string; au: string };
const VIDE: Filtres = { niveau: 'bureau', categorie: '', pole: '', acteur: '', personne: '', du: '', au: '' };

/** Détail d'un groupe : les lignes, une par une. */
function Detail({ g }: { g: Groupe }) {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  useEffect(() => { sb.from('journal').select('*').in('id', g.ids.slice(0, 300)).order('le', { ascending: false }).then(({ data }) => setL(data ?? [])); }, [sb, g]);
  const noms = useNomsJournal(l ?? []);
  if (!l) return <Chargement />;
  return (
    <ul className="ad-journal jr-detail">
      {l.map((j) => <li key={j.id}><time>{fmtDate(j.le, { timeStyle: 'short' })}</time><p>{phraseJournal(j, noms)}</p></li>)}
    </ul>
  );
}

export default function Journal() {
  const sb = createClient();
  const { membres } = useAdmin();
  const [f, setF] = useState<Filtres>(VIDE);
  const [groupes, setGroupes] = useState<Groupe[] | null>(null);
  const [plus, setPlus] = useState(false);
  const [charge, setCharge] = useState(false);
  const [err, setErr] = useState('');
  const [ouverts, setOuverts] = useState<Set<string>>(new Set());
  // Filtres repliés sur téléphone, ouverts sur ordinateur
  const [ouvF, setOuvF] = useState(false);
  useEffect(() => { if (matchMedia('(min-width: 980px)').matches) setOuvF(true); }, []);
  const LIMITE = 60;

  const lire = useCallback(async (avant: string | null): Promise<Groupe[] | null> => {
    const { data, error } = await sb.rpc('journal_groupe', {
      p_niveau: f.niveau, p_categorie: f.categorie || null, p_acteur: f.acteur || null, p_personne: f.personne || null,
      p_pole: f.pole || null, p_du: f.du || null, p_au: f.au || null, p_avant: avant, p_limite: LIMITE,
    });
    if (!error) return (data ?? []) as Groupe[];
    if (!absente(error)) { setErr('Le journal ne se charge pas. Vérifiez la connexion, puis réessayez.'); return null; }
    // Repli (SQL du lot L3 pas encore appliqué) : lecture directe, une ligne = un groupe
    let req = sb.from('journal').select('*').order('le', { ascending: false }).limit(300);
    if (f.acteur) req = req.eq('acteur_id', f.acteur);
    if (f.du) req = req.gte('le', `${f.du}T00:00:00`);
    if (f.au) req = req.lte('le', `${f.au}T23:59:59`);
    if (avant) req = req.lt('le', avant);
    const { data: l, error: e2 } = await req;
    if (e2) { setErr('Le journal ne se charge pas. Vérifiez la connexion, puis réessayez.'); return null; }
    return ((l ?? []) as R[]).map((j) => ({ debut: j.le, fin: j.le, acteur_id: j.acteur_id, acteur_nom: j.acteur_nom, objet: j.objet, action: j.action,
      categorie: null, niveau: null, pole_id: null, nombre: 1, ids: [j.id], objet_ids: [j.objet_id], details: j.details }));
  }, [sb, f]);

  useEffect(() => {
    let fini = false;
    setGroupes(null); setErr(''); setOuverts(new Set());
    lire(null).then((g) => { if (!fini && g) { setGroupes(g); setPlus(g.length >= LIMITE); } });
    return () => { fini = true; };
  }, [lire]);

  const plusAncien = async () => {
    if (!groupes?.length) return;
    setCharge(true);
    const g = await lire(groupes[groupes.length - 1].debut);
    if (g) { setGroupes([...groupes, ...g]); setPlus(g.length >= LIMITE); }
    setCharge(false);
  };

  const noms = useNomsJournal((groupes ?? []).map(ligneDe));
  const parJour = useMemo(() => {
    const res: [string, Groupe[]][] = [];
    for (const g of groupes ?? []) {
      const k = fmtDate(g.fin, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      const last = res[res.length - 1];
      if (last && last[0] === k) last[1].push(g); else res.push([k, [g]]);
    }
    return res;
  }, [groupes]);
  const changer = (x: Partial<Filtres>) => setF((v) => ({ ...v, ...x }));
  const actifs = [f.categorie, f.pole, f.acteur, f.personne, f.du, f.au].filter(Boolean).length;
  const tries = useMemo(() => [...membres].sort((a, b) => nomDe(a).localeCompare(nomDe(b), 'fr')), [membres]);

  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Transparence</p><h1>Journal</h1></div></header>
      <p className="muted">Qui a fait quoi, et quand. Le journal ne garde ni téléphone, ni date de naissance, ni langue, ni le contenu des demandes : seulement le nom des informations modifiées.</p>

      <div className="jr-onglets" role="tablist" aria-label="Journal">
        <button type="button" role="tab" aria-selected={f.niveau === 'bureau'} onClick={() => changer({ niveau: 'bureau' })}>Journal du bureau</button>
        <button type="button" role="tab" aria-selected={f.niveau === 'tout'} onClick={() => changer({ niveau: 'tout' })}>Tout (technique compris)</button>
      </div>
      <p className="muted small jr-aide">{f.niveau === 'bureau'
        ? 'Décisions et actes de l’équipe : argent, cartes, rôles, réglages, demandes confiées ou réorientées, annonces, fiches modifiées par l’équipe.'
        : 'Tout, y compris ce que chacun fait sur sa propre fiche et sa famille, les inscriptions en ligne et les opérations automatiques.'}</p>

      <Resume />

      <details className="jr-filtres" open={ouvF} onToggle={(e) => setOuvF((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Filtres{actifs ? ` (${actifs})` : ''}</summary>
        <div className="ad-barre">
          <label className="champ"><span>Du</span><input className="input" type="date" value={f.du} max={f.au || undefined} onChange={(e) => changer({ du: e.target.value })} /></label>
          <label className="champ"><span>Au</span><input className="input" type="date" value={f.au} min={f.du || undefined} onChange={(e) => changer({ au: e.target.value })} /></label>
          <label className="champ"><span>Type</span>
            <select className="input" value={f.categorie} onChange={(e) => changer({ categorie: e.target.value })}>
              {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          <label className="champ"><span>Pôle</span>
            <select className="input" value={f.pole} onChange={(e) => changer({ pole: e.target.value })}>
              <option value="">Tous les pôles</option>
              {POLES.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select></label>
          <ChoixMembre libelle="Qui" valeur={f.acteur} changer={(id) => changer({ acteur: id })} membres={tries} />
          <ChoixMembre libelle="Personne concernée" valeur={f.personne} changer={(id) => changer({ personne: id })} membres={tries} />
          {actifs > 0 && <button type="button" className="lien" onClick={() => setF({ ...VIDE, niveau: f.niveau })}>Effacer les filtres</button>}
        </div>
      </details>

      {err && <p className="erreur" role="alert">{err}</p>}
      {!groupes ? (!err && <Chargement />) : !groupes.length ? <Vide titre="Rien au journal avec ces filtres." texte={f.niveau === 'bureau' ? 'Essayez l’onglet « Tout (technique compris) ».' : undefined} /> : (
        <div className="ad-pile">
          {parJour.map(([k, gs]) => (
            <section key={k}>
              <h2 className="ad-h2 ad-jour">{k}</h2>
              <ul className="ad-journal jr-groupes">
                {gs.map((g) => {
                  const cle = `${g.ids[0]}`;
                  const ouvert = ouverts.has(cle);
                  return (
                    <li key={cle}>
                      <time>{fmtDate(g.fin, { timeStyle: 'short' })}{g.nombre > 1 && g.debut !== g.fin ? <small> depuis {fmtDate(g.debut, { timeStyle: 'short' })}</small> : null}</time>
                      <div>
                        <p>{phraseGroupe(g, noms)}{g.niveau === 'technique' && f.niveau === 'tout' ? <span className="jr-tech"> · technique</span> : null}</p>
                        {g.nombre > 1 && (
                          <button type="button" className="lien jr-voir" aria-expanded={ouvert}
                            onClick={() => setOuverts((s) => { const n = new Set(s); if (n.has(cle)) n.delete(cle); else n.add(cle); return n; })}>
                            {ouvert ? 'Masquer le détail' : `Voir le détail (${g.nombre})`}</button>)}
                        {ouvert && <Detail g={g} />}
                      </div>
                    </li>);
                })}
              </ul>
            </section>
          ))}
          {plus && <button type="button" className="btn o" disabled={charge} onClick={plusAncien}>{charge ? 'Chargement…' : 'Plus ancien'}</button>}
        </div>
      )}
    </div>
  );
}
