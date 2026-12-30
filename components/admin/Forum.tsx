'use client';
// Scanner plein écran, en deux modes : « Accueil d'une activité » (feuille d'émargement : à arriver / arrivés,
// carte d'un membre qui entre d'office quand l'entrée est libre, « + 1 entrée sans billet », reste à régler)
// et « Vérifier une carte » (fiche, rien n'est enregistré).
// Lot L1 (forum du 17 janvier) :
//  - mode essai hors du jour de l'activité (bandeau bleu, billet ESSAI-00, rien n'est enregistré) ;
//  - un seul appel à la fois et un délai maximal de 5 s : au-delà, le scan est gardé et renvoyé (réseau faible) ;
//  - hors ligne, un même billet ne compte jamais deux fois (file dédoublonnée, liste locale mise à jour) ;
//  - compteur unique « dans la salle » (présents + entrées sans billet), le même que sur la fiche de l'activité.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { toast } from '@/components/Toast';
import QR from '@/components/QR';
import ChampTelephone from '@/components/saisie/ChampTelephone';
import { telErreur } from '@/lib/telephone';
import { Feuille, Ico, correspond, erreurReseau, eur, messageErreur, vibrer, useAdmin, type R } from './outils';
import { FeuilleEncaisserInscription } from './finances/EncaisserInscription';
import { DelaiDepasse, avecDelai, ecrireLS, estJourJ, fonctionAbsente, lireLS, useReglagesCaisse } from './forumOutils';
import './forum.css';

const CLE_FILE = 'dk-admin-file-scans';
const CLE_FILE_ENTREES = 'dk-admin-file-entrees';
const CLE_EVS = 'dk-admin-evenements';
const cleListe = (ev: string) => `dk-admin-inscrits-${ev}`;
export const BILLET_ESSAI = 'ESSAI-00';
const estBilletEssai = (v: string) => /ESSAI-?00/i.test(v);

type EnAttente = { id: string; ev: string; valeur: string; le: string; delai?: boolean };
type EntreeAttente = { id: string; ev: string; n: number; le: string };
type Bilan = { t: string; ev?: string; valeur?: string };
type Retour = { ton: 'ok' | 'deja' | 'non' | 'file' | 'liste' | 'essai'; titre: string; nom?: string | null; message?: string; membre?: R | null; carteInactive?: string; aRegler?: R | null; valeur?: string; tenir?: boolean };

// Événement proposé par défaut : celui d'aujourd'hui, sinon le prochain ouvert au public (le forum plutôt qu'une réunion interne),
// sinon le prochain, sinon le plus récent (bureau_releve, P76 : le scanner s'ouvrait sur la « Réunion du gouvernement »)
export function evenementParDefaut(evs: R[], prefere?: string): string {
  if (prefere && evs.some((e) => e.id === prefere)) return prefere; // l'événement où je tiens un poste
  const limite = Date.now() - 12 * 3600e3;
  const a_venir = evs.filter((e) => new Date(e.fin ?? e.debut).getTime() >= limite).sort((a, b) => +new Date(a.debut) - +new Date(b.debut));
  const aujourdhui = a_venir.find((e) => new Date(e.debut).toDateString() === new Date().toDateString());
  return aujourdhui?.id ?? a_venir.find((e) => e.public !== false && e.inscriptions_ouvertes !== false)?.id ?? a_venir[0]?.id
    ?? [...evs].sort((a, b) => +new Date(b.debut) - +new Date(a.debut))[0]?.id ?? '';
}

export function useEvenements() {
  const sb = createClient();
  const [evs, setEvs] = useState<R[]>([]);
  useEffect(() => {
    setEvs(lireLS<R[]>(CLE_EVS, []));
    sb.from('evenements').select('id,slug,titre,debut,fin,seances,capacite,prix_carte,prix_cotisant,inscriptions_ouvertes,public,reserve_porteurs')
      .neq('statut', 'brouillon').order('debut', { ascending: false }).then(({ data }) => { if (data) { setEvs(data); ecrireLS(CLE_EVS, data); } });
  }, [sb]);
  return evs;
}

type Mode = 'activite' | 'carte';
const CLE_MODE = 'dk-admin-mode-scan';
const nouvelId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
/** Membre « minimal » à partir d'une fiche de carte (quand la liste des membres n'est pas chargée : chargé de mission Finances). */
const membreDeFiche = (f?: R | null): R | null => (f?.id ? { id: f.id, prenom: f.nom, nom: '', numero_membre: f.numero, ville: f.ville, statut: f.statut, carte_valide_jusquau: f.carte_jusquau } : null);

export default function Forum({ fermer, evDepart }: { fermer: () => void; evDepart?: string }) {
  const sb = createClient();
  // Inscrire sur place : tout scanneur (peutPointer). Encaisser : la trésorerie seulement (est_tresorerie en base).
  const { encaisser, inscrire, membres, enLigne, peutPointer, tresorerie } = useAdmin();
  const { tarifs } = useReglagesCaisse();
  const evs = useEvenements();
  const [mode, setModeEtat] = useState<Mode>('activite');
  const [ev, setEv] = useState('');
  const [inscrits, setInscrits] = useState<R[]>([]);
  const [compteur, setCompteur] = useState<R | null>(null);
  // (bureau_releve, P76-3) hors de la fenêtre J-1/J+1 : le nombre d'inscrits et la date d'ouverture de la liste (aucun nom)
  const [apercu, setApercu] = useState<R | null>(null);
  const [billet, setBillet] = useState(false);
  const apercuDe = useRef('');
  const [file, setFile] = useState<EnAttente[]>([]);
  const [fileEntrees, setFileEntrees] = useState<EntreeAttente[]>([]);
  const [essaiEntrees, setEssaiEntrees] = useState(0);
  const [envoiFile, setEnvoiFile] = useState(false);
  const [bilanFile, setBilanFile] = useState<Bilan[]>([]);
  const [retour, setRetour] = useState<Retour | null>(null);
  const [fiche, setFiche] = useState<R | null>(null);
  const [aEncaisser, setAEncaisser] = useState<R | null>(null);
  const [camera, setCamera] = useState<'arret' | 'demarrage' | 'marche' | 'erreur'>('arret');
  const [errCam, setErrCam] = useState('');
  const [lampe, setLampe] = useState<null | boolean>(null);
  const [saisie, setSaisie] = useState(false);
  const [liste, setListe] = useState(false);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const scanRef = useRef<any>(null);
  const dernier = useRef<{ v: string; t: number }>({ v: '', t: 0 });
  const occupe = useRef(false);   // un résultat est à l'écran : la caméra n'envoie rien
  const enCours = useRef(false);  // un appel est en cours : verrou contre le double envoi (réseau faible)
  const minuteur = useRef<any>(null);
  const evRef = useRef(ev); evRef.current = ev;
  const modeRef = useRef(mode); modeRef.current = mode;

  const setMode = (m: Mode) => { setModeEtat(m); ecrireLS(CLE_MODE, m); setRetour(null); setFiche(null); occupe.current = false; };
  useEffect(() => { if (!evDepart) { const m = lireLS<Mode>(CLE_MODE, 'activite'); if (m === 'carte' || m === 'activite') setModeEtat(m); } }, [evDepart]);
  useEffect(() => { const t = setInterval(() => setMaintenant(Date.now()), 60_000); return () => clearInterval(t); }, []);

  // « Scanner l'entrée » depuis une activité (#forum/<id>) : le scanner s'ouvre sur cette activité
  const depart = useRef(evDepart);
  // (bureau_releve) l'activité où je tiens un poste (planning des bénévoles) est proposée d'abord
  const [monPoste, setMonPoste] = useState<string | undefined>();
  const [posteLu, setPosteLu] = useState(false);
  useEffect(() => { sb.rpc('mes_creneaux').then(({ data }) => { setMonPoste(((data as R[] | null) ?? [])[0]?.evenement_id); setPosteLu(true); }, () => setPosteLu(true)); }, [sb]);
  useEffect(() => {
    if (depart.current && evs.some((e) => e.id === depart.current)) { setEv(depart.current); setModeEtat('activite'); depart.current = undefined; return; }
    if (!ev && evs.length && (posteLu || depart.current)) setEv(evenementParDefaut(evs, monPoste));
  }, [evs, ev, posteLu, monPoste]);
  useEffect(() => { setFile(lireLS<EnAttente[]>(CLE_FILE, [])); setFileEntrees(lireLS<EntreeAttente[]>(CLE_FILE_ENTREES, [])); }, []);
  const evActuel = evs.find((e) => e.id === ev);
  // Mode essai : l'activité n'a pas lieu aujourd'hui (heure de Paris). La base n'enregistre rien non plus (pointer, scanner_evenement, compter_entree).
  const essai = mode === 'activite' && !!evActuel && !estJourJ(evActuel, maintenant);
  const essaiRef = useRef(essai); essaiRef.current = essai;
  useEffect(() => { setEssaiEntrees(0); }, [ev]);

  // Compteur unique (compteur_evenement) ; repli sur la liste si la fonction n'est pas encore en base
  const chargerCompteur = useCallback(async () => {
    if (!ev) return;
    try {
      const { data, error } = await sb.rpc('compteur_evenement', { p_ev: ev });
      if (error) throw error;
      setCompteur(data as R); setApercu(null);
    } catch (e) {
      if (fonctionAbsente(e)) setCompteur(null); /* hors ligne : on garde le dernier chiffre */
      if (apercuDe.current === ev) return; // l'aperçu ne change guère : une fois par activité choisie
      const { data: a, error: ea } = await sb.rpc('apercu_accueil', { p_ev: ev });
      if (!ea && a) { setApercu(a as R); apercuDe.current = ev; }
    }
  }, [sb, ev]);

  // Liste des inscrits (feuille d'émargement + recherche hors ligne)
  const chargerInscrits = useCallback(async () => {
    if (!ev) return;
    const enCache = lireLS<R[]>(cleListe(ev), []);
    if (enCache.length) setInscrits((x) => (x.length ? x : enCache));
    try {
      const { data, error } = await sb.rpc('liste_accueil', { p_evenement: ev });
      if (error) throw error;
      setInscrits(data ?? []); ecrireLS(cleListe(ev), data ?? []);
    } catch { /* hors ligne ou hors de la fenêtre d'accueil : on garde la copie locale */ }
    chargerCompteur();
  }, [sb, ev, chargerCompteur]);
  useEffect(() => { setInscrits([]); setCompteur(null); setApercu(null); apercuDe.current = ''; chargerInscrits(); const t = setInterval(chargerInscrits, 20000); return () => clearInterval(t); }, [chargerInscrits]);

  const fileDeCetEv = file.filter((f) => f.ev === ev);
  const entreesEnAttente = fileEntrees.filter((f) => f.ev === ev).reduce((s, f) => s + f.n, 0);
  const personnes = (i: R) => i.nb_personnes || 1;
  const attendus = compteur?.inscrits ?? (inscrits.length ? inscrits.reduce((s, i) => s + personnes(i), 0) : apercu?.inscrits ?? 0);
  // Arrivés réels : présences de la journée (F11 « arrives »), sinon le billet pointé
  const arrivesDe = (i: R) => (typeof i.arrives === 'number' ? i.arrives : i.pointe_le ? personnes(i) : 0);
  const presents = compteur?.presents ?? inscrits.reduce((s, i) => s + arrivesDe(i), 0);
  const sansBillet = essai ? essaiEntrees : (compteur?.sans_billet ?? 0);
  const dansLaSalle = essai ? essaiEntrees : (compteur?.dans_la_salle ?? presents + sansBillet);
  const capacite = compteur?.capacite ?? evActuel?.capacite ?? null;
  const taux = capacite ? (dansLaSalle + entreesEnAttente) / capacite : 0;

  const montrer = useCallback((r: Retour) => {
    setRetour(r); occupe.current = true;
    vibrer(r.ton === 'ok' ? 120 : r.ton === 'deja' ? [80, 60, 80] : r.ton === 'non' || r.ton === 'liste' ? [200, 80, 200] : 60);
    clearTimeout(minuteur.current);
    // vert sans rien à régler, essai et « gardé » s'effacent seuls ; l'orange « déjà passé » et le reste attendent un geste (OK)
    const attendre = r.ton === 'non' || r.ton === 'liste' || r.ton === 'deja' || !!r.tenir || !!r.carteInactive || !!r.aRegler;
    if (!attendre) minuteur.current = setTimeout(() => { setRetour(null); occupe.current = false; }, r.ton === 'ok' ? 1600 : 2600);
  }, []);
  const effacer = () => { clearTimeout(minuteur.current); setRetour(null); occupe.current = false; };

  // Hors ligne (ou réseau trop lent) : le scan est gardé. Un même code n'est jamais gardé deux fois,
  // et la liste locale le marque arrivé : un 2e passage du même billet affiche « Déjà scanné ».
  const mettreEnFile = useCallback((valeur: string, delai = false) => {
    const deja = lireLS<EnAttente[]>(CLE_FILE, []);
    const code = valeur.trim().toUpperCase().replace(/^.*[/=]/, '');
    const local = inscrits.find((i) => i.code === code);
    if (deja.some((f) => f.ev === evRef.current && f.valeur === valeur)) {
      montrer({ ton: 'deja', titre: 'Déjà scanné', nom: local?.nom, message: 'Ce billet a déjà été scanné sur cet appareil : il sera envoyé au retour du réseau. Ne le comptez pas deux fois.' });
      return;
    }
    if (local?.pointe_le) {
      montrer({ ton: 'deja', titre: 'Déjà passé', nom: local.nom, message: `Arrivé à ${fmtHeure(local.pointe_le)}${local.hors_ligne ? ' (scan gardé sur cet appareil)' : ''}.` });
      return;
    }
    const n = [...deja, { id: nouvelId(), ev: evRef.current, valeur, le: new Date().toISOString(), delai }];
    ecrireLS(CLE_FILE, n); setFile(n);
    if (local) {
      const maj = inscrits.map((i) => (i.id === local.id ? { ...i, pointe_le: new Date().toISOString(), arrives: personnes(i), hors_ligne: true } : i));
      setInscrits(maj); ecrireLS(cleListe(evRef.current), maj);
    }
    montrer({ ton: 'file', titre: local ? 'Bienvenue !' : 'Gardé', nom: local ? `${local.nom}${personnes(local) > 1 ? ` (+${personnes(local) - 1})` : ''}` : null,
      message: delai ? 'Le réseau est lent : le scan est gardé et sera envoyé tout seul. Faites entrer la personne.'
        : 'Pas de réseau : le scan est gardé sur cet appareil et sera envoyé dès le retour du réseau. Faites entrer la personne.' });
  }, [inscrits, montrer]);

  const jetonDe = (v: string) => (/\/verif\/[0-9a-f-]{36}/i.test(v) ? v.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1]?.toLowerCase() : null);
  // La liste des membres ne contient plus le jeton de carte : on retrouve le membre par son id (renvoyé par fiche_scan).
  const membreParId = (id?: string | null) => (id ? membres.find((m) => m.id === id) ?? null : null);
  const membreDe = (valeur: string) => { const j = jetonDe(valeur); return j ? membres.find((m) => m.carte_jeton && String(m.carte_jeton).toLowerCase() === j) ?? null : null; };

  // Mode « Vérifier une carte » : fiche de la personne, sans rien enregistrer
  const verifierCarte = useCallback(async (valeur: string) => {
    occupe.current = true;
    try {
      const parId = valeur.startsWith('membre:') ? valeur.slice(7) : null;
      const { data, error } = await avecDelai(parId ? sb.rpc('fiche_membre_scan', { p_profil: parId }) : sb.rpc('fiche_scan', { p_valeur: valeur }), 8000);
      if (error) throw error;
      const f = data as R;
      if (!f?.trouve) { montrer({ ton: 'non', titre: 'Pas une carte', message: f?.message ?? 'QR non reconnu.' }); return; }
      vibrer(f.carte_valide ? 120 : [200, 80, 200]);
      setFiche({ ...f, membre: membreParId(f.id) ?? membreDe(valeur) ?? membreDeFiche(f) });
    } catch (e) {
      montrer({ ton: 'non', titre: 'Impossible de lire', message: e instanceof DelaiDepasse || erreurReseau(e) ? 'Pas de réseau : la fiche ne peut pas s’afficher. Réessayez dans un instant.' : messageErreur(e) });
    }
  }, [sb, membres, montrer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mode « Accueil d'une activité » : on coche la présence
  const pointer = useCallback(async (brut: string, ajouter = false) => {
    const valeur = brut.trim();
    if (!valeur) return;
    if (modeRef.current === 'carte') { verifierCarte(valeur); return; }
    if (!evRef.current || enCours.current) return;
    enCours.current = true; occupe.current = true;
    try {
      if (estBilletEssai(valeur)) {
        montrer({ ton: 'essai', titre: 'Essai réussi', nom: 'Billet d’essai', message: 'Le jour J, le nom de la personne s’affiche ici, en vert. Rien n’est enregistré.' });
        return;
      }
      if (essaiRef.current) {
        // Hors du jour : la base répond « essai » (ou refuse avant la veille) et n'écrit rien
        try {
          const { data, error } = await avecDelai(sb.rpc('scanner_evenement', { p_ev: evRef.current, p_valeur: valeur, p_ajouter: false }), 5000);
          if (error) throw error;
          const r = data as R;
          montrer({ ton: 'essai', titre: 'Essai réussi', nom: r?.nom ?? null, message: 'QR bien lu. L’accueil ouvre le jour de l’activité : rien n’est enregistré.' });
        } catch {
          montrer({ ton: 'essai', titre: 'Essai réussi', message: 'QR bien lu. L’accueil ouvre le jour de l’activité : rien n’est enregistré.' });
        }
        return;
      }
      if (!navigator.onLine) { mettreEnFile(valeur); return; }
      const { data, error } = await avecDelai(sb.rpc('scanner_evenement', { p_ev: evRef.current, p_valeur: valeur, p_ajouter: ajouter }), 5000);
      if (error) throw error;
      const r = data as R;
      if (r.statut === 'essai') { montrer({ ton: 'essai', titre: 'Essai réussi', nom: r.nom, message: r.message }); return; }
      let membre = membreParId(r.profil_id) ?? membreDe(valeur);
      if (!membre && r.carte_valide === false && jetonDe(valeur)) {
        const { data: fs } = await sb.rpc('fiche_scan', { p_valeur: valeur });
        membre = membreParId((fs as R | null)?.id) ?? membreDeFiche(fs as R | null);
      }
      const carteInactive = r.carte_valide === false ? 'Sa carte n’est pas active' : undefined;
      const ins = r.inscription_id ? { id: r.inscription_id, nom: r.inscrit_nom ?? r.nom, nb_personnes: r.nb_personnes, prix: r.prix } : null;
      if (r.statut === 'non_inscrit') {
        montrer({ ton: 'liste', titre: 'Pas sur la liste', nom: r.nom, valeur, membre, carteInactive,
          message: `${r.message}${Number(r.prix) > 0 ? ` Prix pour cette personne : ${eur(r.prix)}.` : ''}` });
      } else if (r.statut === 'inconnu' || r.statut === 'annule') {
        montrer({ ton: 'non', titre: r.statut === 'annule' ? 'Inscription annulée' : 'Refusé', nom: r.nom,
          message: /inconnu/i.test(r.message ?? '') ? 'Ce code n’est pas pour cette activité. Cherchez la personne sur la liste ou inscrivez-la.' : r.message });
      } else if (r.statut === 'deja') {
        montrer({ ton: 'deja', titre: 'Déjà passé', nom: r.nom, message: `${String(r.message).replace('Déjà pointé', 'Arrivé')}.`, membre, carteInactive, aRegler: r.a_regler ? ins : null });
      } else {
        montrer({ ton: 'ok', titre: 'Bienvenue !', nom: r.nom, message: r.ajoute ? 'Membre ajouté à la liste.' : undefined, membre, carteInactive, aRegler: r.a_regler ? ins : null });
      }
      chargerInscrits();
    } catch (e) {
      if (e instanceof DelaiDepasse) mettreEnFile(valeur, true);
      else if (erreurReseau(e)) mettreEnFile(valeur);
      else montrer({ ton: 'non', titre: 'Refusé', message: messageErreur(e) });
    } finally { enCours.current = false; }
  }, [sb, membres, montrer, mettreEnFile, chargerInscrits, verifierCarte]); // eslint-disable-line react-hooks/exhaustive-deps
  const pointerRef = useRef(pointer); pointerRef.current = pointer;

  // « + 1 entrée sans billet » : la famille venue sans rien entre sur un toucher, le compteur reste juste
  const compterEntree = useCallback(async (n: number) => {
    if (!evRef.current) return;
    vibrer(40);
    if (essaiRef.current) {
      setEssaiEntrees((x) => Math.max(0, x + n));
      toast(`Essai : ${n > 0 ? `+ ${n}` : `− ${-n}`}. Le jour J, ce bouton compte les personnes venues sans billet. Rien n’est enregistré.`);
      return;
    }
    const garder = () => {
      const l = [...lireLS<EntreeAttente[]>(CLE_FILE_ENTREES, []), { id: nouvelId(), ev: evRef.current, n, le: new Date().toISOString() }];
      ecrireLS(CLE_FILE_ENTREES, l); setFileEntrees(l);
      toast(`${n > 0 ? `+ ${n}` : `− ${-n}`} gardé sur cet appareil : envoyé dès le retour du réseau.`);
    };
    if (!navigator.onLine) { garder(); return; }
    try {
      const { data, error } = await avecDelai(sb.rpc('compter_entree', { p_ev: evRef.current, p_n: n }), 5000);
      if (error) throw error;
      const r = data as R;
      if (r?.essai) { toast(r.message ?? 'Essai : rien n’est enregistré.'); return; }
      setCompteur(r);
      toast(n > 0 ? `+ ${n} entrée${n > 1 ? 's' : ''} sans billet · ${r.dans_la_salle} dans la salle` : `Corrigé : ${r.dans_la_salle} dans la salle`, { type: 'ok' });
    } catch (e) {
      if (e instanceof DelaiDepasse || erreurReseau(e)) garder();
      else if (fonctionAbsente(e)) toast('Le compteur des entrées sans billet n’est pas encore en service.', { type: 'err' });
      else toast(messageErreur(e), { type: 'err' });
    }
  }, [sb]);

  // Envoi de la file au retour du réseau (scans, puis entrées sans billet)
  const viderFile = useCallback(async () => {
    const f = lireLS<EnAttente[]>(CLE_FILE, []);
    const fe = lireLS<EntreeAttente[]>(CLE_FILE_ENTREES, []);
    if ((!f.length && !fe.length) || !navigator.onLine || envoiFile) return;
    setEnvoiFile(true);
    const reste: EnAttente[] = []; const resteE: EntreeAttente[] = []; const bilan: Bilan[] = [];
    let coupe = false;
    for (const x of f) {
      if (coupe) { reste.push(x); continue; }
      try {
        const { data, error } = await avecDelai(sb.rpc('scanner_evenement', { p_ev: x.ev, p_valeur: x.valeur, p_ajouter: false }), 8000);
        if (error) throw error;
        const r = data as R;
        const h = fmtHeure(x.le);
        bilan.push(r.statut === 'entre' ? { t: `Arrivée enregistrée : ${r.nom ?? x.valeur} (${h})${r.a_regler ? ` · ${eur(r.prix)} à régler` : ''}` }
          : r.statut === 'deja' ? { t: `${x.delai ? 'Arrivée confirmée' : 'Déjà passé (compté une seule fois)'} : ${r.nom ?? x.valeur} (${h})${r.a_regler ? ` · ${eur(r.prix)} à régler` : ''}` }
          : r.statut === 'non_inscrit' ? { t: `Pas sur la liste : ${r.nom} (${h})`, ev: x.ev, valeur: x.valeur }
          : r.statut === 'essai' ? { t: `Essai, non enregistré : ${x.valeur.slice(0, 12)}…` }
          : { t: `Refusé : ${x.valeur.slice(0, 12)}… — ${r.message ?? 'inconnu'}` });
      } catch (e) {
        if (e instanceof DelaiDepasse || erreurReseau(e)) { coupe = true; reste.push(x); } else bilan.push({ t: `Refusé : ${x.valeur.slice(0, 12)}… — ${messageErreur(e)}` });
      }
    }
    for (const x of fe) {
      if (coupe) { resteE.push(x); continue; }
      try {
        const { data, error } = await avecDelai(sb.rpc('compter_entree', { p_ev: x.ev, p_n: x.n }), 8000);
        if (error) throw error;
        bilan.push({ t: (data as R)?.essai ? `Entrées sans billet hors du jour, non comptées (${x.n})` : `Entrées sans billet : ${x.n > 0 ? '+' : ''}${x.n} (${fmtHeure(x.le)})` });
      } catch (e) {
        if (e instanceof DelaiDepasse || erreurReseau(e)) { coupe = true; resteE.push(x); } else bilan.push({ t: `Entrées sans billet refusées (${x.n}) — ${messageErreur(e)}` });
      }
    }
    ecrireLS(CLE_FILE, reste); setFile(reste);
    ecrireLS(CLE_FILE_ENTREES, resteE); setFileEntrees(resteE);
    if (bilan.length) setBilanFile((b) => [...bilan, ...b].slice(0, 40));
    setEnvoiFile(false);
    chargerInscrits();
  }, [sb, envoiFile, chargerInscrits]);
  useEffect(() => { if (enLigne) viderFile(); }, [enLigne]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => { if (navigator.onLine) viderFile(); }, 15000); return () => clearInterval(t); }, [viderFile]);
  const ajouterDepuisBilan = async (b: Bilan, k: number) => {
    if (!b.ev || !b.valeur) return;
    const { data, error } = await sb.rpc('scanner_evenement', { p_ev: b.ev, p_valeur: b.valeur, p_ajouter: true });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    setBilanFile((l) => l.map((x, i) => (i === k ? { t: `Ajouté à la liste : ${(data as R)?.nom ?? ''}` } : x)));
    chargerInscrits();
  };

  // Caméra
  const demarrer = useCallback(async () => {
    if (scanRef.current) return;
    setCamera('demarrage'); setErrCam('');
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const sc = new Html5Qrcode('dk-lecteur', { verbose: false } as any);
      scanRef.current = sc;
      await sc.start({ facingMode: 'environment' }, {
        fps: 12,
        qrbox: (l: number, h: number) => { const c = Math.floor(Math.min(l, h) * 0.68); return { width: c, height: c }; },
      }, (txt: string) => {
        const now = Date.now();
        if (occupe.current || enCours.current) return;
        if (txt === dernier.current.v && now - dernier.current.t < 4000) return;
        dernier.current = { v: txt, t: now };
        pointerRef.current(txt);
      }, () => { /* pas de QR dans l'image */ });
      setCamera('marche');
      try { const t = sc.getRunningTrackCameraCapabilities().torchFeature(); setLampe(t.isSupported() ? false : null); } catch { setLampe(null); }
    } catch (e: any) {
      scanRef.current = null;
      setCamera('erreur');
      setErrCam(/permission|notallowed/i.test(String(e?.name ?? e)) ? 'L’accès à la caméra a été refusé. Autorisez-le dans les réglages du navigateur, ou tapez le code.' : 'Caméra indisponible sur cet appareil. Tapez le code à la main.');
    }
  }, []);
  const arreter = useCallback(async () => {
    const sc = scanRef.current; scanRef.current = null;
    try { await sc?.stop(); sc?.clear?.(); } catch { /* déjà arrêtée */ }
    setCamera('arret'); setLampe(null);
  }, []);
  useEffect(() => { if (ev || mode === 'carte') demarrer(); }, [ev, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { const sc = scanRef.current; scanRef.current = null; sc?.stop?.().catch?.(() => {}); }, []);
  const basculerLampe = async () => {
    try { const t = scanRef.current.getRunningTrackCameraCapabilities().torchFeature(); await t.apply(!lampe); setLampe(!lampe); } catch { setLampe(null); }
  };

  // Écran maintenu allumé pendant l'accueil
  useEffect(() => {
    let verrou: any = null;
    const prendre = async () => { try { verrou = await (navigator as any).wakeLock?.request('screen'); } catch { /* non pris en charge */ } };
    prendre();
    const vis = () => { if (document.visibilityState === 'visible') prendre(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); verrou?.release?.().catch?.(() => {}); };
  }, []);

  const quitter = async () => { await arreter(); fermer(); };
  const reste = inscrits.filter((i) => !i.pointe_le).length;
  const arrives = inscrits.filter((i) => i.pointe_le).length;
  const attente = fileDeCetEv.length + fileEntrees.filter((f) => f.ev === ev).length;

  return (
    <div className="forum" role="region" aria-label="Accueil et scan">
      <div className="forum-haut">
        <div className="forum-modes" role="group" aria-label="Que voulez-vous faire ?">
          <button aria-pressed={mode === 'activite'} onClick={() => setMode('activite')}>Accueil d’une activité</button>
          <button aria-pressed={mode === 'carte'} onClick={() => setMode('carte')}>Vérifier une carte</button>
        </div>
        <button className="forum-x" onClick={quitter} aria-label="Quitter l’accueil"><Ico n="fermer" taille={30} /></button>
        {mode === 'activite' && (<>
          <div className="forum-ev">
            <label className="sr" htmlFor="forum-ev">Activité</label>
            <select id="forum-ev" className="input" value={ev} onChange={(e) => setEv(e.target.value)}>
              {!evs.length && <option value="">Aucune activité</option>}
              {evs.map((e) => <option key={e.id} value={e.id}>{e.titre} — {fmtDate(e.debut, { dateStyle: 'medium' })}</option>)}
            </select>
          </div>
          <div className={`forum-compteur fc-${taux >= 1 ? 'plein' : taux >= 0.8 ? 'presque' : 'ok'}`} aria-live="polite">
            <b>{dansLaSalle}</b>
            <span>{essai ? 'en essai' : 'dans la salle'}{capacite ? ` / ${capacite} places` : ''}</span>
            <small>{presents} avec billet · {sansBillet} sans billet · {attendus} inscrits{entreesEnAttente || fileDeCetEv.length ? ` · ${fileDeCetEv.length + Math.max(0, entreesEnAttente)} en attente d’envoi` : ''}</small>
            {capacite ? <span className="fc-jauge" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round(taux * 100))}%` }} /></span> : null}
          </div>
        </>)}
        {mode === 'carte' && <p className="forum-aide-mode">Scannez la carte d’un membre : sa carte et ses activités s’affichent. Rien n’est enregistré.</p>}
      </div>

      {essai && (
        <div className="forum-essai" role="status">
          <Ico n="guide" />
          <span><b>Mode essai :</b> rien n’est enregistré.{' '}
            {apercu && !apercu.fenetre
              ? <>La liste des inscrits s’ouvre la veille, le {fmtDate(apercu.liste_le, { day: 'numeric', month: 'long' })} ({apercu.inscrits} inscrit{apercu.inscrits > 1 ? 's' : ''} à ce jour). </>
              : <>L’accueil ouvre le jour de l’activité. </>}
            Entraînez-vous avec le billet d’essai <b>{BILLET_ESSAI}</b> ou un vrai billet.{' '}
            <button type="button" className="lien" aria-expanded={billet} onClick={() => setBillet((b) => !b)}>{billet ? 'Cacher le billet d’essai' : 'Afficher le billet d’essai'}</button></span>
          {billet && <span className="qr-blanc forum-billet-essai"><QR valeur={BILLET_ESSAI} taille={160} alt="Billet d’essai ESSAI-00" /></span>}
        </div>
      )}
      {(!enLigne || attente > 0) && (
        <div className={`forum-reseau ${enLigne ? 'att' : 'off'}`} role="status">
          <Ico n="nuage" />
          <span>{!enLigne ? <b>Pas de réseau : continuez, ne rechargez pas cette page. Tout est gardé.</b> : 'Réseau revenu.'}
            {attente > 0 && <> {attente} envoi{attente > 1 ? 's' : ''} en attente.</>}</span>
          {enLigne && attente > 0 && <button className="btn cr sm" disabled={envoiFile} onClick={viderFile}>{envoiFile ? 'Envoi…' : 'Envoyer maintenant'}</button>}
        </div>
      )}

      <div className="forum-camera">
        <div id="dk-lecteur" />
        {camera !== 'marche' && (
          <div className="forum-cam-msg">
            {camera === 'demarrage' && <p>Ouverture de la caméra…</p>}
            {camera === 'erreur' && <><p>{errCam}</p><button className="btn cr" onClick={demarrer}>Réessayer</button></>}
            {camera === 'arret' && <button className="btn cr xl" onClick={demarrer} disabled={mode === 'activite' && !ev}>Ouvrir la caméra</button>}
          </div>
        )}
        {camera === 'marche' && <p className="forum-consigne">{mode === 'carte' ? 'Présentez la carte de membre dans le cadre' : 'Présentez le billet ou la carte dans le cadre'}</p>}

        {fiche && <FicheScan f={fiche} peutEncaisser={fiche.voir_argent ?? tresorerie} tarifCarte={tarifs.carte}
          encaisserCarte={() => { const m = fiche.membre; setFiche(null); occupe.current = false; encaisser(m ?? null); }}
          fermer={() => { setFiche(null); occupe.current = false; }} />}
      </div>

      {mode === 'activite' && ev && (
        <div className="forum-entrees" role="group" aria-label="Entrées sans billet">
          <button className="btn forum-plus1" onClick={() => compterEntree(1)}><Ico n="ajout" /> 1 entrée sans billet</button>
          <button className="btn cr" onClick={() => compterEntree(2)} aria-label="2 entrées sans billet">+ 2</button>
          <button className="btn cr" onClick={() => compterEntree(3)} aria-label="3 entrées sans billet">+ 3</button>
          <button className="btn o forum-moins1" onClick={() => compterEntree(-1)} aria-label="Corriger : une entrée sans billet de moins" disabled={!essai && sansBillet <= 0 && entreesEnAttente <= 0}>− 1</button>
        </div>
      )}
      <div className="forum-bas">
        {mode === 'activite' && <button className="btn cr forum-liste-btn" onClick={() => setListe(true)} disabled={!ev}><Ico n="carnet" /> Liste · {reste} à arriver · {arrives} arrivés</button>}
        <button className="btn cr" onClick={() => setSaisie(true)}><Ico n="clavier" /> {mode === 'carte' ? 'Chercher un membre' : 'Taper un code'}</button>
        {peutPointer && mode === 'activite' && <button className="btn cr" onClick={() => inscrire(ev)}><Ico n="ajout" /> Inscrire sur place</button>}
        {tresorerie && <button className="btn cr" onClick={() => encaisser(null)}><Ico n="caisse" /> Encaisser</button>}
        {lampe !== null && <button className="btn o forum-lampe" aria-pressed={lampe} onClick={basculerLampe}><Ico n="lampe" /> Lampe</button>}
      </div>

      {bilanFile.length > 0 && (
        <details className="forum-bilan">
          <summary>Envoyés après coupure ({bilanFile.length})</summary>
          <ul>{bilanFile.map((b, i) => <li key={i}>{b.t}{b.valeur && <> <button className="btn cr sm" onClick={() => ajouterDepuisBilan(b, i)}>L’ajouter</button></>}</li>)}</ul>
          <button className="lien" onClick={() => setBilanFile([])}>Effacer cette liste</button>
        </details>
      )}

      {retour && (
        <div className={`forum-retour ${retour.ton}`} role="alert" onClick={!['non', 'liste', 'deja'].includes(retour.ton) && !retour.tenir && !retour.carteInactive && !retour.aRegler ? effacer : undefined}>
          <div className="forum-retour-in">
            <Ico n={retour.ton === 'ok' || retour.ton === 'essai' ? 'ok' : retour.ton === 'file' ? 'nuage' : 'alerte'} taille={64} />
            <p className="forum-retour-titre">{retour.titre}</p>
            {retour.nom && <p className="forum-retour-nom">{retour.nom}</p>}
            {retour.message && <p className="forum-retour-msg">{retour.message}</p>}
            {retour.aRegler && (
              <div className="forum-retour-carte">
                <p><b>Pas encore payé :</b> {eur(Number(retour.aRegler.prix) * Math.max(1, Number(retour.aRegler.nb_personnes || 1)))} à régler.</p>
                {tresorerie && <button className="btn cr xl" onClick={(e) => { e.stopPropagation(); const i = retour.aRegler; effacer(); setAEncaisser(i ?? null); }}>Encaisser maintenant</button>}
              </div>
            )}
            {retour.carteInactive && retour.ton !== 'liste' && (
              <div className="forum-retour-carte">
                <p><b>{retour.carteInactive}.</b> {tresorerie ? `Vous pouvez encaisser la carte (${eur(tarifs.carte)}) maintenant.` : 'Elle peut prendre sa carte à la caisse.'}</p>
                {tresorerie && retour.membre && <button className="btn cr xl" onClick={(e) => { e.stopPropagation(); const m = retour.membre; effacer(); encaisser(m); }}>Encaisser la carte</button>}
              </div>
            )}
            {retour.ton === 'liste' && retour.carteInactive && <p className="forum-retour-msg"><b>{retour.carteInactive}.</b></p>}
            {(['non', 'liste', 'deja'].includes(retour.ton) || retour.tenir || retour.carteInactive || retour.aRegler) && (
              <div className="forum-retour-actions">
                {retour.ton === 'liste' && retour.valeur && <button className="btn cr xl" onClick={(e) => { e.stopPropagation(); const v = retour.valeur!; effacer(); pointer(v, true); }}>L’ajouter à la liste et le faire entrer</button>}
                {retour.ton === 'non' && <button className="btn cr" onClick={(e) => { e.stopPropagation(); effacer(); setListe(true); }}>Chercher sur la liste</button>}
                {retour.ton === 'non' && peutPointer && <button className="btn cr" onClick={(e) => { e.stopPropagation(); effacer(); inscrire(ev); }}>Inscrire sur place</button>}
                <button className="btn o forum-continuer" onClick={(e) => { e.stopPropagation(); effacer(); }}>{retour.ton === 'liste' ? 'Ne pas le faire entrer' : retour.ton === 'deja' || retour.tenir ? 'OK' : 'Continuer'}</button>
              </div>
            )}
          </div>
        </div>
      )}

      <ListeEmargement ouverte={liste} fermer={() => setListe(false)} inscrits={inscrits} titre={evActuel?.titre ?? ''}
        faireEntrer={(code) => { setListe(false); pointer(code); }} />
      <SaisieManuelle ouverte={saisie} fermer={() => setSaisie(false)} inscrits={inscrits} mode={mode} membres={membres}
        valider={(v) => { setSaisie(false); pointer(v); }} />
      {aEncaisser && <FeuilleEncaisserInscription ins={aEncaisser} titre={evActuel?.titre ?? ''} fermer={() => setAEncaisser(null)}
        fait={() => { setAEncaisser(null); chargerInscrits(); }} />}
    </div>
  );
}

// Feuille d'émargement de l'accueil : qui doit encore arriver, qui est déjà passé
function ListeEmargement({ ouverte, fermer, inscrits, titre, faireEntrer }: { ouverte: boolean; fermer: () => void; inscrits: R[]; titre: string; faireEntrer: (code: string) => void }) {
  const [onglet, setOnglet] = useState<'reste' | 'passes'>('reste');
  const [q, setQ] = useState('');
  useEffect(() => { if (ouverte) setQ(''); }, [ouverte]);
  const reste = inscrits.filter((i) => !i.pointe_le);
  const passes = [...inscrits.filter((i) => i.pointe_le)].sort((a, b) => +new Date(b.pointe_le) - +new Date(a.pointe_le));
  const base = onglet === 'reste' ? reste : passes;
  const vus = q.trim().length >= 2 ? base.filter((i) => correspond(q, i.nom, i.code, i.avec)) : base;
  const pers = (l: R[]) => l.reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const arr = (l: R[]) => l.reduce((s, i) => s + (typeof i.arrives === 'number' ? i.arrives : (i.nb_personnes || 1)), 0);
  return (
    <Feuille titre={`Liste · ${titre}`} ouverte={ouverte} fermer={fermer} large>
      <div className="ad-pile">
        <div className="tuiles petites forum-onglets">
          <button type="button" className="tuile" aria-pressed={onglet === 'reste'} onClick={() => setOnglet('reste')}><b>À arriver · {pers(reste)}</b><span>Pas encore passés à l’accueil</span></button>
          <button type="button" className="tuile" aria-pressed={onglet === 'passes'} onClick={() => setOnglet('passes')}><b>Arrivés · {arr(passes)}</b><span>Personnes déjà entrées</span></button>
        </div>
        <label className="champ"><span>Chercher un nom, le prénom d’un enfant ou un code</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></label>
        {!vus.length && <p className="muted">{onglet === 'reste' ? (reste.length ? 'Personne à ce nom parmi ceux qui doivent arriver.' : 'Tout le monde est arrivé.') : 'Personne n’est encore arrivé.'}</p>}
        <ul className="ad-resultats">
          {vus.map((i) => {
            const du = Number(i.prix ?? 0) > 0 && !i.paye;
            return (
              <li key={i.id}>
                {onglet === 'reste' ? (
                  <button type="button" className="ad-ligne-membre" onClick={() => faireEntrer(i.code)}>
                    <span className="ad-lm-txt"><b>{i.nom}</b><span>{[`${i.nb_personnes || 1} pers.`, i.avec ? `avec ${i.avec}` : '', i.code, du ? `${eur(i.prix)} à régler` : Number(i.prix ?? 0) > 0 ? 'payé' : ''].filter(Boolean).join(' · ')}</span></span>
                    <span className="pastille ok">Faire entrer</span>
                  </button>
                ) : (
                  <div className="ad-ligne-membre">
                    <span className="ad-lm-txt"><b>{i.nom}</b><span>{[typeof i.arrives === 'number' && i.arrives !== (i.nb_personnes || 1) ? `${i.arrives} sur ${i.nb_personnes || 1} pers.` : `${i.nb_personnes || 1} pers.`, i.avec ? `avec ${i.avec}` : '', `arrivé à ${fmtHeure(i.pointe_le)}${i.hors_ligne ? ' (gardé hors ligne)' : ''}`].filter(Boolean).join(' · ')}</span></span>
                    {du ? <span className="pastille att">{eur(i.prix)} à régler</span> : <span className="pastille ok">Présent</span>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Feuille>
  );
}

const FORMULES: Record<string, string> = { carte_seule: 'Carte seule', cotisant: 'Cotisant', senior: 'Cotisant senior' };
const OBJETS: Record<string, string> = { carte: 'Carte annuelle', cotisation_mensuelle: 'Cotisation', cotisation_senior: 'Cotisation senior', don: 'Don', inscription: 'Activité', cagnotte: 'Cagnotte' };

// Fiche d'une carte scannée : pour information, rien n'est enregistré
function FicheScan({ f, peutEncaisser, encaisserCarte, fermer, tarifCarte }: { f: R; peutEncaisser: boolean; encaisserCarte: () => void; fermer: () => void; tarifCarte: number }) {
  const acts: R[] = f.activites ?? [];
  // Historique des paiements : seulement si la base le donne (voir_historique = voit_finances) ; sinon null
  const pmts: R[] | null = f.voir_historique === false ? null : f.paiements;
  const cotisant = f.formule && f.formule !== 'carte_seule';
  return (
    <div className={`forum-fiche ${f.carte_valide ? 'ok' : 'non'}`} role="dialog" aria-label={`Carte de ${f.nom}`}>
      <div className="forum-fiche-in">
        <div className="forum-fiche-tete">
          <Ico n={f.carte_valide ? 'ok' : 'alerte'} taille={48} />
          <div><p className="forum-fiche-nom">{f.nom}</p><p className="forum-fiche-sous">{[f.numero, f.ville, f.mineur ? 'mineur' : ''].filter(Boolean).join(' · ')}</p></div>
        </div>
        <ul className="forum-fiche-etat">
          <li className={f.carte_valide ? 'ok' : 'non'}><span>Carte</span><b>{f.carte_valide ? `Active jusqu’au ${fmtDate(f.carte_jusquau, { dateStyle: 'medium' })}` : f.statut === 'active' ? 'Expirée' : 'Pas encore active'}</b></li>
          {f.formule != null && <li className={cotisant ? (f.cotisation_a_jour ? 'ok' : 'att') : ''}><span>Formule</span><b>{FORMULES[f.formule] ?? f.formule}{cotisant ? (f.cotisation_a_jour ? ` · à jour jusqu’au ${fmtDate(f.cotisation_jusquau, { dateStyle: 'medium' })}` : ' · cotisation pas à jour') : ''}</b></li>}
          <li className={f.charte ? 'ok' : 'att'}><span>Charte</span><b>{f.charte ? 'Signée' : 'Pas encore signée'}</b></li>
        </ul>
        <h3>Ses activités</h3>
        {!acts.length ? <p className="forum-fiche-vide">Aucune activité pour l’instant.</p> : (
          <ul className="forum-fiche-liste">{acts.map((a, k) => (
            <li key={k}><span><b>{a.titre}</b><small>{fmtDate(a.date, { dateStyle: 'medium' })}</small></span>
              <span className="forum-fiche-pastilles">{a.annulee ? <i className="att">Annulée</i> : a.present ? <i className="ok">Venu</i> : new Date(a.date) > new Date() ? <i>Inscrit</i> : <i className="att">Pas venu</i>}
                {a.paye != null && Number(a.prix ?? 0) > 0 && !a.annulee && (a.paye ? <i className="ok">Payé</i> : <i className="att">{eur(a.prix)} à régler</i>)}</span></li>))}</ul>
        )}
        {pmts && (<>
          <h3>Ses paiements</h3>
          {!pmts.length ? <p className="forum-fiche-vide">Aucun paiement enregistré.</p> : (
            <ul className="forum-fiche-liste">{pmts.map((p, k) => (
              <li key={k}><span><b>{OBJETS[p.objet] ?? p.objet}</b><small>{fmtDate(p.le, { dateStyle: 'medium' })}{p.recu ? ` · ${p.recu}` : ''}</small></span>
                <span className="forum-fiche-montant">{p.sens === 'decaissement' ? '−' : ''}{eur(p.montant)}</span></li>))}</ul>
          )}
        </>)}
        <div className="forum-retour-actions">
          {!f.carte_valide && peutEncaisser && f.membre && <button className="btn cr xl" onClick={encaisserCarte}>Encaisser la carte ({eur(tarifCarte)})</button>}
          <button className="btn cr xl" onClick={fermer}>Scanner une autre carte</button>
        </div>
      </div>
    </div>
  );
}

function SaisieManuelle({ ouverte, fermer, inscrits, valider, mode = 'activite', membres = [] }: { ouverte: boolean; fermer: () => void; inscrits: R[]; valider: (v: string) => void; mode?: Mode; membres?: R[] }) {
  const sb = createClient();
  const [code, setCode] = useState('');
  const [q, setQ] = useState('');
  const [distants, setDistants] = useState<R[] | null>(null);
  const [cherche, setCherche] = useState(false);
  useEffect(() => { if (ouverte) { setCode(''); setQ(''); setDistants(null); } }, [ouverte]);
  const vus = useMemo(() => (q.trim().length < 2 ? [] : inscrits.filter((i) => correspond(q, i.nom, i.code, i.avec)).slice(0, 8)), [q, inscrits]);
  const locaux = useMemo(() => (mode !== 'carte' || q.trim().length < 2 || !membres.length ? [] : membres.filter((m) => correspond(q, m.prenom, m.nom, m.numero_membre, m.ville)).slice(0, 8)), [q, membres, mode]);
  // Bénévoles et pôles n'ont pas la liste des membres : recherche à l'accueil en base (nom, n°, ville ; ni téléphone ni finances, jamais un mineur)
  useEffect(() => {
    if (mode !== 'carte' || membres.length || q.trim().length < 2) { setDistants(null); return; }
    const t = setTimeout(async () => {
      setCherche(true);
      const { data, error } = await sb.rpc('chercher_membre_accueil', { p_q: q.trim() });
      setCherche(false);
      setDistants(error ? [] : ((data as R[]) ?? []).map((m) => ({ ...m, prenom: m.nom, nom: '' })));
    }, 250);
    return () => clearTimeout(t);
  }, [q, mode, membres.length, sb]);
  const trouves = membres.length ? locaux : distants ?? [];
  if (mode === 'carte') return (
    <Feuille titre="Chercher un membre" ouverte={ouverte} fermer={fermer}>
      <label className="champ"><span>Nom, prénom ou numéro de carte</span>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></label>
      <ul className="ad-resultats">
        {trouves.map((m) => (
          <li key={m.id}><button type="button" className="ad-ligne-membre" onClick={() => valider(`membre:${m.id}`)}>
            <span className="ad-lm-txt"><b>{[m.prenom, m.nom].filter(Boolean).join(' ')}</b><span>{[m.numero_membre, m.ville].filter(Boolean).join(' · ')}</span></span>
            {typeof m.carte_valide === 'boolean' ? <span className={`pastille ${m.carte_valide ? 'ok' : 'att'}`}>{m.carte_valide ? 'Carte active' : m.a_une_carte ? 'Carte pas active' : 'Pas de carte'}</span>
              : <span className="pastille ok">Voir sa fiche</span>}</button></li>
        ))}
      </ul>
      {cherche && <p className="muted">Recherche…</p>}
      {q.trim().length >= 2 && !cherche && (membres.length || distants) && !trouves.length && <p className="muted">Aucun membre à ce nom.</p>}
    </Feuille>
  );
  return (
    <Feuille titre="Taper un code ou chercher un nom" ouverte={ouverte} fermer={fermer}>
      <form className="ad-pile" onSubmit={(e) => { e.preventDefault(); if (code.trim()) valider(code); }}>
        <label className="champ"><span>Code du billet (8 caractères)</span>
          <input className="input ad-code" value={code} maxLength={8} autoCapitalize="characters" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ''))} placeholder="Par exemple 3FA9C21B" />
        </label>
        <button className="btn plein" disabled={code.length < 4}>Faire entrer</button>
      </form>
      <div className="ad-sep"><span>ou</span></div>
      <label className="champ"><span>Chercher un inscrit : nom, prénom d’un enfant ou code</span>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, prénom ou code" autoComplete="off" />
      </label>
      <ul className="ad-resultats">
        {vus.map((i) => (
          <li key={i.id}>
            <button type="button" className="ad-ligne-membre" onClick={() => valider(i.code)} disabled={!!i.pointe_le}>
              <span className="ad-lm-txt"><b>{i.nom}</b><span>{[`${i.nb_personnes} pers.`, i.avec ? `avec ${i.avec}` : '', i.code].filter(Boolean).join(' · ')}</span></span>
              {i.pointe_le ? <span className="pastille att">Entré à {fmtHeure(i.pointe_le)}</span> : <span className="pastille ok">Faire entrer{(i.nb_personnes || 1) > 1 ? ` (${i.nb_personnes})` : ''}</span>}
            </button>
          </li>
        ))}
      </ul>
      {q.trim().length >= 2 && !vus.length && <p className="muted">Personne à ce nom pour cet événement. Vous pouvez l’inscrire sur place, ou la compter en « entrée sans billet ».</p>}
    </Feuille>
  );
}

// Inscrire quelqu'un sur place (avec nom et téléphone), puis le faire entrer tout de suite
export function InscriptionSurPlace({ ouverte, evDepart, fermer }: { ouverte: boolean; evDepart?: string; fermer: () => void }) {
  const sb = createClient();
  const evs = useEvenements();
  const [ev, setEv] = useState('');
  const [nom, setNom] = useState('');
  const [tel, setTel] = useState('');
  const [nb, setNb] = useState(1);
  const [entrer, setEntrer] = useState(true);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [fait, setFait] = useState<{ code: string; nom: string; entre: boolean; note?: string } | null>(null);
  useEffect(() => { if (ouverte) { setNom(''); setTel(''); setNb(1); setEntrer(true); setErr(''); setFait(null); setEnvoi(false); setEv(evDepart || evenementParDefaut(evs)); } }, [ouverte]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ouverte && !ev && evs.length) setEv(evDepart || evenementParDefaut(evs)); }, [evs, ouverte, ev, evDepart]);
  const e = evs.find((x) => x.id === ev);

  const valider = async () => {
    if (!ev || nom.trim().length < 2) return;
    { const et = telErreur(tel); if (et) { setErr(et); return; } }
    setEnvoi(true); setErr('');
    try {
      const { data: code, error } = await sb.rpc('inscrire_sur_place', { p_evenement: ev, p_nom: nom.trim(), p_tel: tel.trim() || null, p_nb: nb });
      const data = { code: code as string };
      if (error) throw error;
      let entre = false; let note: string | undefined;
      if (entrer) {
        const { data: p } = await sb.rpc('pointer', { ev, valeur: data.code });
        const r = (p as R[])?.[0]; entre = !!r?.ok;
        if (!entre && r?.message) note = r.message; // hors du jour : « Essai… rien n'est enregistré » (l'inscription, elle, est faite)
      }
      vibrer(80);
      setFait({ code: data.code, nom: nom.trim(), entre, note });
    } catch (x) { setErr(messageErreur(x)); }
    setEnvoi(false);
  };

  return (
    <Feuille titre="Inscrire quelqu’un sur place" ouverte={ouverte} fermer={fermer}
      pied={fait ? <button className="btn xl plein" onClick={fermer}>Terminé</button>
        : <><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi || !ev || nom.trim().length < 2} onClick={valider}>{envoi ? 'Inscription…' : entrer ? 'Inscrire et faire entrer' : 'Inscrire'}</button></>}>
      {fait ? (
        <div className="ad-fait">
          <Ico n="ok" taille={48} />
          <b>{fait.nom} est inscrit{fait.entre ? ' et entré' : ''}.</b>
          {fait.note && <p className="small">{fait.note}</p>}
          <QR valeur={fait.code} taille={180} alt={`Billet ${fait.code}`} />
          <p>Code du billet : <span className="ad-code-grand">{fait.code}</span></p>
          <p className="small">Faites photographier ce QR ou notez le code : il sert de billet.</p>
          <button className="btn o" onClick={() => { setFait(null); setNom(''); setTel(''); setNb(1); }}>Inscrire une autre personne</button>
        </div>
      ) : (
        <div className="ad-pile">
          <p className="small">Vous remplissez avec la personne, et avec son accord.</p>
          <label className="champ"><span>Événement</span>
            <select className="input" value={ev} onChange={(x) => setEv(x.target.value)}>
              {evs.map((x) => <option key={x.id} value={x.id}>{x.titre} — {fmtDate(x.debut, { dateStyle: 'medium' })}</option>)}
            </select>
          </label>
          <label className="champ"><span>Prénom et nom</span>
            <input className="input" value={nom} onChange={(x) => setNom(x.target.value)} autoComplete="off" autoCapitalize="words" />
          </label>
          <ChampTelephone label="Téléphone" facultatif valeur={tel} onChange={setTel} autoComplete="off" />
          <div className="ad-mois" role="group" aria-label="Nombre de personnes">
            <span className="lab">Personnes</span>
            <button type="button" className="btn o sm" aria-label="Une personne de moins" onClick={() => setNb((x) => Math.max(1, x - 1))}>−</button>
            <b aria-live="polite">{nb}</b>
            <button type="button" className="btn o sm" aria-label="Une personne de plus" onClick={() => setNb((x) => Math.min(20, x + 1))}>+</button>
          </div>
          <label className="coche"><input type="checkbox" checked={entrer} onChange={(x) => setEntrer(x.target.checked)} /><span>La faire entrer tout de suite</span></label>
          {e && e.inscriptions_ouvertes === false && <p className="small">Les inscriptions en ligne sont closes pour cet événement ; l’inscription sur place reste possible.</p>}
        </div>
      )}
    </Feuille>
  );
}
