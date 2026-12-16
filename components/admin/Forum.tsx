'use client';
// Mode Forum : accueil et scan plein écran, file d'attente hors ligne, saisie manuelle, inscription sur place.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import { Feuille, Ico, correspond, erreurReseau, etatCarte, messageErreur, vibrer, useAdmin, type R } from './outils';

const CLE_FILE = 'dk-admin-file-scans';
const CLE_EVS = 'dk-admin-evenements';
const cleListe = (ev: string) => `dk-admin-inscrits-${ev}`;

type EnAttente = { id: string; ev: string; valeur: string; le: string };
type Retour = { ton: 'ok' | 'deja' | 'non' | 'file'; titre: string; nom?: string | null; message?: string; membre?: R | null; carteInactive?: string };

const lireLS = <T,>(cle: string, defaut: T): T => { try { const v = localStorage.getItem(cle); return v ? JSON.parse(v) as T : defaut; } catch { return defaut; } };
const ecrireLS = (cle: string, v: any) => { try { localStorage.setItem(cle, JSON.stringify(v)); } catch { /* stockage plein ou privé */ } };

// Événement proposé par défaut : le prochain (ou celui en cours), sinon le plus récent
export function evenementParDefaut(evs: R[]): string {
  const limite = Date.now() - 12 * 3600e3;
  const a_venir = evs.filter((e) => new Date(e.fin ?? e.debut).getTime() >= limite).sort((a, b) => +new Date(a.debut) - +new Date(b.debut));
  return a_venir[0]?.id ?? [...evs].sort((a, b) => +new Date(b.debut) - +new Date(a.debut))[0]?.id ?? '';
}

export function useEvenements() {
  const sb = createClient();
  const [evs, setEvs] = useState<R[]>([]);
  useEffect(() => {
    setEvs(lireLS<R[]>(CLE_EVS, []));
    sb.from('evenements').select('id,slug,titre,debut,fin,capacite,prix_carte,prix_cotisant,inscriptions_ouvertes,public,reserve_porteurs')
      .neq('statut', 'brouillon').order('debut', { ascending: false }).then(({ data }) => { if (data) { setEvs(data); ecrireLS(CLE_EVS, data); } });
  }, [sb]);
  return evs;
}

export default function Forum({ fermer, evDepart }: { fermer: () => void; evDepart?: string }) {
  const sb = createClient();
  const { gouv, encaisser, inscrire, membres, enLigne } = useAdmin();
  const evs = useEvenements();
  const [ev, setEv] = useState('');
  const [inscrits, setInscrits] = useState<R[]>([]);
  const [file, setFile] = useState<EnAttente[]>([]);
  const [envoiFile, setEnvoiFile] = useState(false);
  const [bilanFile, setBilanFile] = useState<string[]>([]);
  const [retour, setRetour] = useState<Retour | null>(null);
  const [camera, setCamera] = useState<'arret' | 'demarrage' | 'marche' | 'erreur'>('arret');
  const [errCam, setErrCam] = useState('');
  const [lampe, setLampe] = useState<null | boolean>(null);
  const [saisie, setSaisie] = useState(false);
  const scanRef = useRef<any>(null);
  const dernier = useRef<{ v: string; t: number }>({ v: '', t: 0 });
  const occupe = useRef(false);
  const minuteur = useRef<any>(null);
  const evRef = useRef(ev); evRef.current = ev;

  // « Scanner l'entrée » depuis une activité (#forum/<id>) : le scanner s'ouvre sur cette activité
  const depart = useRef(evDepart);
  useEffect(() => {
    if (depart.current && evs.some((e) => e.id === depart.current)) { setEv(depart.current); depart.current = undefined; return; }
    if (!ev && evs.length) setEv(evenementParDefaut(evs));
  }, [evs, ev]);
  useEffect(() => { setFile(lireLS<EnAttente[]>(CLE_FILE, [])); }, []);
  const evActuel = evs.find((e) => e.id === ev);

  // Liste des inscrits (compteur + recherche hors ligne)
  const chargerInscrits = useCallback(async () => {
    if (!ev) return;
    const enCache = lireLS<R[]>(cleListe(ev), []);
    if (enCache.length) setInscrits((x) => (x.length ? x : enCache));
    try {
      const { data, error } = await sb.from('inscriptions').select('id,code,nom,telephone,nb_personnes,profil_id,pointe_le').eq('evenement_id', ev).is('annulee_le', null).order('nom');
      if (error) throw error;
      setInscrits(data ?? []); ecrireLS(cleListe(ev), data ?? []);
    } catch { /* hors ligne : on garde la copie locale */ }
  }, [sb, ev]);
  useEffect(() => { setInscrits([]); chargerInscrits(); const t = setInterval(chargerInscrits, 20000); return () => clearInterval(t); }, [chargerInscrits]);

  const fileDeCetEv = file.filter((f) => f.ev === ev);
  const attendus = inscrits.reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const entres = inscrits.filter((i) => i.pointe_le).reduce((s, i) => s + (i.nb_personnes || 1), 0);

  const montrer = useCallback((r: Retour) => {
    setRetour(r); occupe.current = true;
    vibrer(r.ton === 'ok' ? 120 : r.ton === 'deja' ? [80, 60, 80] : r.ton === 'non' ? [200, 80, 200] : 60);
    clearTimeout(minuteur.current);
    // vert, orange et « mis en file » s'effacent seuls ; rouge et carte inactive attendent un geste
    if (r.ton !== 'non' && !r.carteInactive) minuteur.current = setTimeout(() => { setRetour(null); occupe.current = false; }, r.ton === 'ok' ? 2200 : 2800);
  }, []);
  const effacer = () => { clearTimeout(minuteur.current); setRetour(null); occupe.current = false; };

  const mettreEnFile = useCallback((valeur: string) => {
    const deja = lireLS<EnAttente[]>(CLE_FILE, []);
    const local = inscrits.find((i) => i.code === valeur.trim().toUpperCase());
    if (deja.some((f) => f.ev === evRef.current && f.valeur === valeur)) {
      montrer({ ton: 'deja', titre: 'Déjà scanné', nom: local?.nom, message: 'Ce code attend déjà d’être envoyé (hors ligne).' });
      return;
    }
    const n = [...deja, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ev: evRef.current, valeur, le: new Date().toISOString() }];
    ecrireLS(CLE_FILE, n); setFile(n);
    montrer({ ton: 'file', titre: local ? (local.pointe_le ? 'Déjà entré ?' : 'Bienvenue !') : 'Scan mis de côté', nom: local?.nom,
      message: 'Pas de réseau : le scan est gardé sur cet appareil et sera envoyé dès le retour du réseau.' });
  }, [inscrits, montrer]);

  const jetonDe = (v: string) => (/\/verif\/[0-9a-f-]{36}/i.test(v) ? v.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1]?.toLowerCase() : null);

  const pointer = useCallback(async (brut: string) => {
    const valeur = brut.trim();
    if (!evRef.current || !valeur) return;
    if (!navigator.onLine) { mettreEnFile(valeur); return; }
    try {
      const { data, error } = await sb.rpc('pointer', { ev: evRef.current, valeur });
      if (error) throw error;
      const r = (data as R[])?.[0];
      if (!r) throw new Error('Réponse vide');
      // Carte de membre : on vérifie aussi qu'elle est active, pour proposer l'encaissement
      const jeton = jetonDe(valeur);
      let membre: R | null = null; let carteInactive: string | undefined;
      if (jeton && r.ok) {
        membre = membres.find((m) => String(m.carte_jeton).toLowerCase() === jeton) ?? null;
        if (membre) { const c = etatCarte(membre); if (c.cle !== 'active') carteInactive = c.libelle; }
        else {
          const { data: ce } = await sb.rpc('carte_equipe', { jeton });
          const x = (ce as R[])?.[0]; if (x && !x.valide) carteInactive = 'Carte pas encore active';
        }
      }
      if (!r.ok) montrer({ ton: 'non', titre: 'Refusé', message: r.message === 'Carte inconnue' || /inconnu/i.test(r.message) ? 'Ce QR n’est pas reconnu. Cherchez la personne par son nom ou inscrivez-la.' : r.message });
      else if (r.deja) montrer({ ton: 'deja', titre: 'Déjà entré', nom: r.nom, message: `${r.message.replace('Déjà pointé', 'Entré')}. Rien à faire.`, membre, carteInactive });
      else montrer({ ton: 'ok', titre: 'Bienvenue !', nom: r.nom, membre, carteInactive });
      chargerInscrits();
    } catch (e) {
      if (erreurReseau(e)) mettreEnFile(valeur);
      else montrer({ ton: 'non', titre: 'Refusé', message: messageErreur(e) });
    }
  }, [sb, membres, montrer, mettreEnFile, chargerInscrits]);
  const pointerRef = useRef(pointer); pointerRef.current = pointer;

  // Envoi de la file au retour du réseau
  const viderFile = useCallback(async () => {
    const f = lireLS<EnAttente[]>(CLE_FILE, []);
    if (!f.length || !navigator.onLine || envoiFile) return;
    setEnvoiFile(true);
    const reste: EnAttente[] = []; const bilan: string[] = [];
    let coupe = false;
    for (const x of f) {
      if (coupe) { reste.push(x); continue; }
      try {
        const { data, error } = await sb.rpc('pointer', { ev: x.ev, valeur: x.valeur });
        if (error) throw error;
        const r = (data as R[])?.[0];
        bilan.push(r?.ok ? `${r.deja ? 'Déjà entré' : 'Entrée enregistrée'} : ${r.nom ?? x.valeur} (${fmtHeure(x.le)})` : `Refusé : ${x.valeur.slice(0, 12)}… — ${r?.message ?? 'inconnu'}`);
      } catch (e) {
        if (erreurReseau(e)) { coupe = true; reste.push(x); } else bilan.push(`Refusé : ${x.valeur.slice(0, 12)}… — ${messageErreur(e)}`);
      }
    }
    ecrireLS(CLE_FILE, reste); setFile(reste);
    if (bilan.length) setBilanFile((b) => [...bilan, ...b].slice(0, 30));
    setEnvoiFile(false);
    chargerInscrits();
  }, [sb, envoiFile, chargerInscrits]);
  useEffect(() => { if (enLigne) viderFile(); }, [enLigne]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => { if (navigator.onLine) viderFile(); }, 15000); return () => clearInterval(t); }, [viderFile]);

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
        if (occupe.current) return;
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
  useEffect(() => { if (ev) demarrer(); }, [ev]); // eslint-disable-line react-hooks/exhaustive-deps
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

  return (
    <div className="forum" role="region" aria-label="Accueil et scan">
      <div className="forum-haut">
        <div className="forum-ev">
          <label className="sr" htmlFor="forum-ev">Événement</label>
          <select id="forum-ev" className="input" value={ev} onChange={(e) => setEv(e.target.value)}>
            {!evs.length && <option value="">Aucun événement</option>}
            {evs.map((e) => <option key={e.id} value={e.id}>{e.titre} — {fmtDate(e.debut, { dateStyle: 'medium' })}</option>)}
          </select>
        </div>
        <div className="forum-compteur" aria-live="polite">
          <b>{entres + fileDeCetEv.length}</b><span>/ {evActuel?.capacite ? `${attendus} inscrits · ${evActuel.capacite} places` : `${attendus} inscrits`}</span>
          <span className="sr"> personnes entrées</span>
        </div>
        <button className="forum-x" onClick={quitter} aria-label="Quitter l’accueil"><Ico n="fermer" taille={30} /></button>
      </div>

      {(!enLigne || fileDeCetEv.length > 0) && (
        <div className={`forum-reseau ${enLigne ? 'att' : 'off'}`} role="status">
          <Ico n="nuage" />
          <span>{!enLigne ? 'Hors ligne : les scans sont gardés sur cet appareil.' : 'Réseau revenu.'}
            {fileDeCetEv.length > 0 && <> {fileDeCetEv.length} scan{fileDeCetEv.length > 1 ? 's' : ''} en attente d’envoi.</>}</span>
          {enLigne && fileDeCetEv.length > 0 && <button className="btn cr sm" disabled={envoiFile} onClick={viderFile}>{envoiFile ? 'Envoi…' : 'Envoyer maintenant'}</button>}
        </div>
      )}

      <div className="forum-camera">
        <div id="dk-lecteur" />
        {camera !== 'marche' && (
          <div className="forum-cam-msg">
            {camera === 'demarrage' && <p>Ouverture de la caméra…</p>}
            {camera === 'erreur' && <><p>{errCam}</p><button className="btn cr" onClick={demarrer}>Réessayer</button></>}
            {camera === 'arret' && <button className="btn cr xl" onClick={demarrer} disabled={!ev}>Ouvrir la caméra</button>}
          </div>
        )}
        {camera === 'marche' && <p className="forum-consigne">Présentez le QR du billet ou de la carte dans le cadre</p>}
      </div>

      <div className="forum-bas">
        <button className="btn cr" onClick={() => setSaisie(true)}><Ico n="clavier" /> Taper un code</button>
        {gouv && <button className="btn cr" onClick={() => inscrire(ev)}><Ico n="ajout" /> Inscrire</button>}
        {gouv && <button className="btn cr" onClick={() => encaisser(null)}><Ico n="caisse" /> Encaisser</button>}
        {lampe !== null && <button className="btn o forum-lampe" aria-pressed={lampe} onClick={basculerLampe}><Ico n="lampe" /> Lampe</button>}
      </div>

      {bilanFile.length > 0 && (
        <details className="forum-bilan">
          <summary>Scans envoyés après coupure ({bilanFile.length})</summary>
          <ul>{bilanFile.map((b, i) => <li key={i}>{b}</li>)}</ul>
          <button className="lien" onClick={() => setBilanFile([])}>Effacer cette liste</button>
        </details>
      )}

      {retour && (
        <div className={`forum-retour ${retour.ton}`} role="alert" onClick={retour.ton !== 'non' && !retour.carteInactive ? effacer : undefined}>
          <div className="forum-retour-in">
            <Ico n={retour.ton === 'ok' ? 'ok' : retour.ton === 'file' ? 'nuage' : 'alerte'} taille={64} />
            <p className="forum-retour-titre">{retour.titre}</p>
            {retour.nom && <p className="forum-retour-nom">{retour.nom}</p>}
            {retour.message && <p className="forum-retour-msg">{retour.message}</p>}
            {retour.carteInactive && (
              <div className="forum-retour-carte">
                <p><b>{retour.carteInactive}.</b> Vous pouvez encaisser la carte maintenant.</p>
                {gouv && retour.membre && <button className="btn cr xl" onClick={(e) => { e.stopPropagation(); const m = retour.membre; effacer(); encaisser(m); }}>Encaisser maintenant</button>}
              </div>
            )}
            {(retour.ton === 'non' || retour.carteInactive) && (
              <div className="forum-retour-actions">
                {retour.ton === 'non' && <button className="btn cr" onClick={(e) => { e.stopPropagation(); effacer(); setSaisie(true); }}>Chercher par nom</button>}
                {retour.ton === 'non' && gouv && <button className="btn cr" onClick={(e) => { e.stopPropagation(); effacer(); inscrire(ev); }}>Inscrire la personne</button>}
                <button className="btn o forum-continuer" onClick={(e) => { e.stopPropagation(); effacer(); }}>Continuer</button>
              </div>
            )}
          </div>
        </div>
      )}

      <SaisieManuelle ouverte={saisie} fermer={() => setSaisie(false)} inscrits={inscrits}
        valider={(v) => { setSaisie(false); pointer(v); }} />
    </div>
  );
}

function SaisieManuelle({ ouverte, fermer, inscrits, valider }: { ouverte: boolean; fermer: () => void; inscrits: R[]; valider: (v: string) => void }) {
  const [code, setCode] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { if (ouverte) { setCode(''); setQ(''); } }, [ouverte]);
  const vus = useMemo(() => (q.trim().length < 2 ? [] : inscrits.filter((i) => correspond(q, i.nom, i.telephone, i.code)).slice(0, 8)), [q, inscrits]);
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
      <label className="champ"><span>Chercher un inscrit par son nom</span>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom ou téléphone" autoComplete="off" />
      </label>
      <ul className="ad-resultats">
        {vus.map((i) => (
          <li key={i.id}>
            <button type="button" className="ad-ligne-membre" onClick={() => valider(i.code)} disabled={!!i.pointe_le}>
              <span className="ad-lm-txt"><b>{i.nom}</b><span>{[i.telephone, `${i.nb_personnes} pers.`, i.code].filter(Boolean).join(' · ')}</span></span>
              {i.pointe_le ? <span className="pastille att">Entré à {fmtHeure(i.pointe_le)}</span> : <span className="pastille ok">Faire entrer</span>}
            </button>
          </li>
        ))}
      </ul>
      {q.trim().length >= 2 && !vus.length && <p className="muted">Personne à ce nom pour cet événement. Vous pouvez l’inscrire sur place.</p>}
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
  const [fait, setFait] = useState<{ code: string; nom: string; entre: boolean } | null>(null);
  useEffect(() => { if (ouverte) { setNom(''); setTel(''); setNb(1); setEntrer(true); setErr(''); setFait(null); setEnvoi(false); setEv(evDepart || evenementParDefaut(evs)); } }, [ouverte]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ouverte && !ev && evs.length) setEv(evDepart || evenementParDefaut(evs)); }, [evs, ouverte, ev, evDepart]);
  const e = evs.find((x) => x.id === ev);

  const valider = async () => {
    if (!ev || nom.trim().length < 2) return;
    setEnvoi(true); setErr('');
    try {
      // Capacité : vérifiée ici car l'inscription est faite directement (voir compte rendu)
      if (e?.capacite) {
        const { data: l } = await sb.from('inscriptions').select('nb_personnes').eq('evenement_id', ev).is('annulee_le', null);
        const total = (l ?? []).reduce((s: number, i: R) => s + (i.nb_personnes || 1), 0);
        if (total + nb > e.capacite) throw new Error(`Complet : ${e.capacite - total} place(s) restante(s).`);
      }
      const { data, error } = await sb.from('inscriptions')
        .insert({ evenement_id: ev, nom: nom.trim(), telephone: tel.trim() || null, nb_personnes: nb, prix_applique: e?.prix_carte ?? 0 })
        .select('code').single();
      if (error) throw error;
      let entre = false;
      if (entrer) { const { data: p } = await sb.rpc('pointer', { ev, valeur: data.code }); entre = !!(p as R[])?.[0]?.ok; }
      vibrer(80);
      setFait({ code: data.code, nom: nom.trim(), entre });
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
          <p>Code du billet : <span className="ad-code-grand">{fait.code}</span></p>
          <p className="small">Notez ce code ou faites-le photographier : il sert de billet.</p>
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
          <label className="champ"><span>Téléphone (facultatif)</span>
            <input className="input" type="tel" inputMode="tel" value={tel} onChange={(x) => setTel(x.target.value)} autoComplete="off" />
          </label>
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
