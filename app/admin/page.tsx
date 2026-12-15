'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import EnTete from '@/components/EnTete';
import { FORMULES, STATUTS_CARTE, STATUTS_DEMANDE, LIENS, OBJETS_PAIEMENT, MOYENS, fmtDate } from '@/lib/donnees';
import '../espace.css';

type R = Record<string, any>;
const ONGLETS = [['tableau', 'Tableau de bord'], ['accueil', 'Accueil et scan'], ['membres', 'Membres'], ['inscrits', 'Inscrits au forum'], ['paiements', 'Registre des paiements'], ['demandes', 'Demandes'], ['journal', 'Journal']];

export default function Admin() {
  const sb = createClient();
  const router = useRouter();
  const [moi, setMoi] = useState<R | null>(null);
  const [onglet, setOnglet] = useState('tableau');
  useEffect(() => {
    sb.from('profils').select('*').single().then(({ data }) => {
      if (!data) return;
      if (data.role !== 'gouvernement' && data.role !== 'admin') { router.replace('/espace'); return; }
      setMoi(data);
    });
    const h = location.hash.slice(1); if (ONGLETS.some(([k]) => k === h)) setOnglet(h);
  }, [sb, router]);
  const aller = (k: string) => { setOnglet(k); history.replaceState(null, '', `#${k}`); };
  if (!moi) return <><EnTete /><main className="w app-corps"><p className="muted">Chargement…</p></main></>;
  return (
    <>
      <EnTete prenom={moi.prenom} gouvernement ici="admin" />
      <main className="w app-corps">
        <p className="lab">Back-office du gouvernement</p>
        <nav className="onglets" style={{ display: 'flex' }}>{ONGLETS.map(([k, l]) => <button key={k} aria-current={onglet === k ? 'page' : undefined} onClick={() => aller(k)}>{l}</button>)}</nav>
        {onglet === 'tableau' && <Tableau aller={aller} />}
        {onglet === 'accueil' && <Accueil />}
        {onglet === 'membres' && <Membres admin={moi.role === 'admin'} />}
        {onglet === 'inscrits' && <Inscrits />}
        {onglet === 'paiements' && <Paiements />}
        {onglet === 'demandes' && <Demandes />}
        {onglet === 'journal' && <Journal />}
      </main>
    </>
  );
}

function Tableau({ aller }: { aller: (k: string) => void }) {
  const sb = createClient();
  const [s, setS] = useState<R | null>(null);
  useEffect(() => { sb.rpc('stats_gouvernement').then(({ data }) => setS(data)); }, [sb]);
  if (!s) return <p className="muted">Chargement…</p>;
  const c: [string, any, string][] = [['Membres inscrits', s.inscrits, 'membres'], ['Sans carte', s.sans_carte, 'membres'], ['Cartes valides', s.cartes_valides, 'membres'], ['Cotisants', s.cotisants, 'membres'], ['Seniors', s.seniors, 'membres'],
    ['Inscrits aux événements', s.inscrits_evenements, 'inscrits'], ['Demandes ouvertes', s.demandes_ouvertes, 'demandes'], ['Nouvelles demandes', s.demandes_nouvelles, 'demandes'],
    ['Encaissé ce mois', `${Number(s.encaisse_mois).toFixed(0)} €`, 'paiements'], ['Espèces à déposer', `${Number(s.especes_a_deposer).toFixed(0)} €`, 'paiements'], ['Messages (7 jours)', s.messages_7j, 'tableau']];
  return (<div style={{ display: 'grid', gap: 22 }}><h2>Tableau de bord</h2>
    <div className="chiffres">{c.map(([l, v, o]) => <div key={l} role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => aller(o)}><b>{v}</b><span>{l}</span></div>)}</div></div>);
}

function Accueil() {
  const sb = createClient();
  const [evs, setEvs] = useState<R[]>([]);
  const [ev, setEv] = useState('');
  const [code, setCode] = useState('');
  const [retour, setRetour] = useState<R | null>(null);
  const [camera, setCamera] = useState(false);
  const scanRef = useRef<any>(null);
  const dernier = useRef('');
  useEffect(() => { sb.from('evenements').select('id,titre,debut').order('debut').then(({ data }) => { setEvs(data ?? []); if (data?.[0]) setEv(data[0].id); }); }, [sb]);

  const pointer = useCallback(async (valeur: string) => {
    if (!ev || !valeur.trim()) return;
    const { data, error } = await sb.rpc('pointer', { ev, valeur });
    if (error) return setRetour({ ok: false, message: error.message });
    setRetour(data?.[0] ?? null);
    if (navigator.vibrate) navigator.vibrate(data?.[0]?.ok ? 80 : [60, 40, 60]);
  }, [sb, ev]);

  const demarrer = async () => {
    setCamera(true);
    const { Html5Qrcode } = await import('html5-qrcode');
    const sc = new Html5Qrcode('lecteur');
    scanRef.current = sc;
    await sc.start({ facingMode: 'environment' }, { fps: 10, qrbox: 240 }, (txt: string) => {
      if (txt === dernier.current) return; dernier.current = txt; setTimeout(() => { dernier.current = ''; }, 3000);
      pointer(txt);
    }, () => {}).catch((e: any) => { setRetour({ ok: false, message: `Caméra indisponible : ${e?.message ?? e}` }); setCamera(false); });
  };
  const arreter = async () => { try { await scanRef.current?.stop(); } catch { } setCamera(false); };
  useEffect(() => () => { scanRef.current?.stop?.().catch?.(() => {}); }, []);

  return (
    <div style={{ display: 'grid', gap: 20, maxWidth: 640 }}>
      <h2>Accueil et scan</h2>
      <p className="muted" style={{ margin: 0 }}>Scannez le billet d’un inscrit ou la carte d’un membre. Une carte non inscrite à l’événement est inscrite au passage.</p>
      <label className="champ"><span>Événement</span><select className="input" value={ev} onChange={(e) => setEv(e.target.value)}>{evs.map((e) => <option key={e.id} value={e.id}>{e.titre} — {fmtDate(e.debut, { dateStyle: 'medium' })}</option>)}</select></label>
      <div id="lecteur" className="scanner" style={{ display: camera ? 'block' : 'none' }} />
      {!camera ? <button className="btn" onClick={demarrer} style={{ justifySelf: 'start' }}>Ouvrir la caméra</button> : <button className="btn o" onClick={arreter} style={{ justifySelf: 'start' }}>Fermer la caméra</button>}
      <form onSubmit={(e) => { e.preventDefault(); pointer(code); setCode(''); }} style={{ display: 'flex', gap: 10 }}>
        <input className="input" placeholder="Ou tapez le code du billet (8 caractères)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /><button className="btn">Pointer</button></form>
      {retour && <div className={`retour-scan ${!retour.ok ? 'non' : retour.deja ? 'deja' : 'ok'}`}><b>{retour.ok ? (retour.deja ? 'Déjà entré' : 'Bienvenue !') : 'Refusé'}</b>{retour.nom ? `${retour.nom} · ` : ''}{retour.message}</div>}
    </div>
  );
}

function Membres({ admin }: { admin: boolean }) {
  const sb = createClient();
  const [liste, setListe] = useState<R[]>([]);
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState('tous');
  const [sel, setSel] = useState<R | null>(null);
  const charger = useCallback(() => { sb.from('profils').select('*').not('charte_signee_le', 'is', null).order('created_at', { ascending: false }).then(({ data }) => setListe(data ?? [])); }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const vus = liste.filter((m) => (filtre === 'tous' || m.statut === filtre) && `${m.prenom} ${m.nom} ${m.email} ${m.telephone} ${m.numero_membre} ${m.ville}`.toLowerCase().includes(q.toLowerCase()));
  const exporter = () => {
    const cols = ['numero_membre', 'prenom', 'nom', 'email', 'telephone', 'ville', 'village', 'lien', 'statut', 'formule', 'carte_valide_jusquau'];
    const csv = [cols.join(';'), ...vus.map((m) => cols.map((c) => `"${String(m[c] ?? '').replace(/"/g, '""')}"`).join(';'))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'membres-dieme-kunda.csv'; a.click();
  };
  if (sel) return <FicheMembre m={sel} admin={admin} retour={() => { setSel(null); charger(); }} />;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h2>Membres ({vus.length})</h2>
      <div className="recherche"><input className="input" placeholder="Rechercher un nom, un numéro, une ville…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ maxWidth: 220 }} value={filtre} onChange={(e) => setFiltre(e.target.value)}><option value="tous">Toutes les cartes</option>{Object.entries(STATUTS_CARTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn o sm" onClick={exporter}>Exporter en tableur</button></div>
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>N°</th><th>Nom</th><th>Contact</th><th>Ville</th><th>Carte</th><th>Formule</th></tr></thead><tbody>
        {vus.map((m) => <tr key={m.id} onClick={() => setSel(m)} style={{ cursor: 'pointer' }}><td>{m.numero_membre}</td><td><b>{m.prenom} {m.nom}</b></td><td>{m.email}<br /><span className="small">{m.telephone}</span></td><td>{m.ville}</td>
          <td><span className={`pastille ${m.statut === 'active' ? 'ok' : m.statut === 'sans_carte' ? 'att' : 'err'}`}>{STATUTS_CARTE[m.statut]}</span></td><td>{m.statut === 'active' ? FORMULES[m.formule] : `Souhaitée : ${FORMULES[m.formule_souhaitee] ?? '—'}`}</td></tr>)}</tbody></table></div>
    </div>
  );
}

function FicheMembre({ m, admin, retour }: { m: R; admin: boolean; retour: () => void }) {
  const sb = createClient();
  const [p, setP] = useState(m);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const recharger = async () => { const { data } = await sb.from('profils').select('*').eq('id', m.id).single(); if (data) setP(data); };
  const encaisser = async (objet: string, montant: number) => {
    setErr(''); setMsg('');
    if (!confirm(`Encaisser ${montant} € en espèces (${OBJETS_PAIEMENT[objet]}) pour ${p.prenom} ${p.nom} ?`)) return;
    const { data, error } = await sb.rpc('encaisser', { p_profil: p.id, p_objet: objet, p_montant: montant, p_moyen: 'especes', p_note: null });
    if (error) return setErr(error.message);
    setMsg(`Reçu ${data} enregistré.`); recharger();
  };
  const changer = async (champs: R) => { setErr(''); const { error } = await sb.from('profils').update(champs).eq('id', p.id); if (error) setErr(error.message); else { setMsg('Modification enregistrée.'); recharger(); } };
  const L: [string, any][] = [['E-mail', p.email], ['Téléphone', p.telephone], ['Né(e) le', p.date_naissance && fmtDate(p.date_naissance, { dateStyle: 'long' })], ['Ville', `${p.ville ?? ''} ${p.pays ? `(${p.pays})` : ''}`], ['Lien', LIENS[p.lien]], ['Présenté par', p.parrain], ['Père', p.pere], ['Mère', p.mere], ['Village', p.village], ['Arrivée des parents', p.annee_arrivee_parents], ['Conjoint', p.conjoint], ['Enfants', p.enfants], ['Fratrie', p.fratrie], ['Langues', p.langues], ['Compétences', p.competences], ['Disponibilités', p.disponibilites], ['Apporte', p.apport], ['Annuaire', p.visible_annuaire ? 'Oui' : 'Non'], ['Image', p.consentement_image ? 'Oui' : 'Non'], ['Charte signée', p.charte_signee_le && fmtDate(p.charte_signee_le, { dateStyle: 'long', timeStyle: 'short' })]];
  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={retour}>← Tous les membres</button>
      <h2>{p.prenom} {p.nom} <span className="lab" style={{ fontSize: 20 }}>{p.numero_membre}</span></h2>
      <div className="cartes">
        <div className="panneau etat"><span className="lab">Carte</span><b>{STATUTS_CARTE[p.statut]}</b><span className="muted">{p.carte_valide_jusquau ? `Valable jusqu’au ${fmtDate(p.carte_valide_jusquau, { dateStyle: 'long' })}` : `Formule souhaitée : ${FORMULES[p.formule_souhaitee] ?? '—'}`}</span>
          <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => encaisser('carte', 30)}>Encaisser la carte · 30 € espèces</button></div>
        <div className="panneau etat"><span className="lab">Cotisation</span><b>{p.cotisation_a_jour_jusquau ? `À jour jusqu’au ${fmtDate(p.cotisation_a_jour_jusquau, { dateStyle: 'short' })}` : 'Aucune'}</b>
          <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => encaisser('cotisation_mensuelle', 30)}>Mensuelle · 30 €</button>
          <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={() => encaisser('cotisation_senior', 10)}>Senior · 10 €</button></div>
        <div className="panneau etat"><span className="lab">Rôles</span>
          <label className="coche"><input type="checkbox" checked={!!p.benevole} onChange={(e) => changer({ benevole: e.target.checked })} /><span>Bénévole (peut scanner à l’accueil)</span></label>
          <label className="coche"><input type="checkbox" checked={!!p.intervenant} onChange={(e) => changer({ intervenant: e.target.checked })} /><span>Intervenant</span></label>
          {admin && <label className="champ"><span>Accès</span><select className="input" value={p.role} onChange={(e) => changer({ role: e.target.value })}><option value="membre">Membre</option><option value="gouvernement">Gouvernement</option><option value="admin">Administrateur</option></select></label>}
          {p.statut === 'active' && <button className="btn danger sm" style={{ justifySelf: 'start' }} onClick={() => confirm('Suspendre cette carte ? La décision doit être motivée par le bureau.') && changer({ statut: 'suspendue' })}>Suspendre la carte</button>}
          {p.statut === 'suspendue' && <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => changer({ statut: 'active' })}>Lever la suspension</button>}</div>
      </div>
      {msg && <p className="succes">{msg}</p>}<p className="erreur" role="alert">{err}</p>
      <div className="panneau"><p className="lab">Fiche famille</p>{L.filter(([, v]) => v && String(v).trim()).map(([k, v]) => <div className="fiche-ligne" key={k}><span>{k}</span><div>{v}</div></div>)}</div>
      {p.charte_signature && <div><p className="lab">Signature de la charte</p><img src={p.charte_signature} alt="Signature" style={{ maxWidth: 300, background: '#fff', borderRadius: 12, border: '1px solid var(--line)' }} /></div>}
    </div>
  );
}

function Inscrits() {
  const sb = createClient();
  const [l, setL] = useState<R[]>([]);
  useEffect(() => { sb.from('inscriptions').select('*, evenements(titre)').order('created_at', { ascending: false }).then(({ data }) => setL(data ?? [])); }, [sb]);
  const total = l.reduce((s, i) => s + (i.nb_personnes || 1), 0), entres = l.filter((i) => i.pointe_le).reduce((s, i) => s + (i.nb_personnes || 1), 0);
  const exporter = () => {
    const csv = ['Code;Nom;Téléphone;E-mail;Personnes;Membre;Entré à', ...l.map((i) => [i.code, i.nom, i.telephone ?? '', i.email ?? '', i.nb_personnes, i.profil_id ? 'oui' : 'non', i.pointe_le ? fmtDate(i.pointe_le, { timeStyle: 'short' }) : ''].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(';'))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'inscrits-forum.csv'; a.click();
  };
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h2>Inscrits au forum</h2>
      <div className="chiffres"><div><b>{l.length}</b><span>inscriptions</span></div><div><b>{total}</b><span>personnes attendues</span></div><div><b>{entres}</b><span>personnes entrées</span></div></div>
      <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={exporter}>Exporter en tableur</button>
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Code</th><th>Nom</th><th>Contact</th><th>Pers.</th><th>Membre</th><th>Entrée</th></tr></thead><tbody>
        {l.map((i) => <tr key={i.id}><td>{i.code}</td><td><b>{i.nom}</b></td><td>{i.telephone}<br /><span className="small">{i.email}</span></td><td>{i.nb_personnes}</td><td>{i.profil_id ? 'Oui' : 'Non'}</td><td>{i.pointe_le ? <span className="pastille ok">{fmtDate(i.pointe_le, { timeStyle: 'short' })}</span> : '—'}</td></tr>)}</tbody></table></div>
    </div>
  );
}

function Paiements() {
  const sb = createClient();
  const [l, setL] = useState<R[]>([]);
  const charger = useCallback(() => { sb.from('paiements').select('*').order('created_at', { ascending: false }).then(({ data }) => setL(data ?? [])); }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const aDeposer = l.filter((p) => p.moyen === 'especes' && !p.depose_en_banque_le);
  const deposer = async () => { if (!confirm(`Marquer ${aDeposer.length} paiements en espèces comme déposés en banque aujourd’hui ?`)) return; await sb.rpc('marquer_depose', { p_ids: aDeposer.map((p) => p.id) }); charger(); };
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h2>Registre des paiements</h2>
      <div className="chiffres"><div><b>{l.reduce((s, p) => s + Number(p.montant), 0).toFixed(0)} €</b><span>encaissés au total</span></div><div><b>{aDeposer.reduce((s, p) => s + Number(p.montant), 0).toFixed(0)} €</b><span>espèces en attente de dépôt</span></div></div>
      {aDeposer.length > 0 && <button className="btn o sm" style={{ justifySelf: 'start' }} onClick={deposer}>Marquer les espèces comme déposées</button>}
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Reçu</th><th>Payeur</th><th>Objet</th><th>Montant</th><th>Moyen</th><th>Date</th><th>Dépôt</th></tr></thead><tbody>
        {l.map((p) => <tr key={p.id}><td>{p.numero_recu}</td><td>{p.payeur_nom}</td><td>{OBJETS_PAIEMENT[p.objet]}</td><td>{Number(p.montant).toFixed(2)} €</td><td>{MOYENS[p.moyen]}</td><td>{fmtDate(p.created_at, { dateStyle: 'short', timeStyle: 'short' })}</td><td>{p.moyen === 'especes' ? (p.depose_en_banque_le ? fmtDate(p.depose_en_banque_le, { dateStyle: 'short' }) : <span className="pastille att">En attente</span>) : '—'}</td></tr>)}</tbody></table></div>
    </div>
  );
}

function Demandes() {
  const sb = createClient();
  const [l, setL] = useState<R[]>([]);
  useEffect(() => { sb.rpc('suivi_demandes').then(({ data }) => setL(data ?? [])); }, [sb]);
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h2>Demandes d’accompagnement</h2>
      <p className="muted" style={{ margin: 0 }}>Les demandes de santé restent confidentielles : le bureau n’en voit que la catégorie et le statut.</p>
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Service</th><th>Pôle</th><th>Objet</th><th>Statut</th><th>Date</th></tr></thead><tbody>
        {l.map((d) => <tr key={d.id}><td>{d.service}{d.urgente && <span className="pastille err" style={{ marginLeft: 6 }}>Urgent</span>}</td><td>{d.pole}</td><td>{d.sante ? <em className="muted">Confidentiel</em> : d.objet}</td><td><span className="pastille">{STATUTS_DEMANDE[d.statut]}</span></td><td>{fmtDate(d.created_at, { dateStyle: 'short' })}</td></tr>)}</tbody></table></div>
      {!l.length && <p className="muted">Aucune demande.</p>}
    </div>
  );
}

function Journal() {
  const sb = createClient();
  const [l, setL] = useState<R[]>([]);
  useEffect(() => { sb.from('journal').select('*').order('le', { ascending: false }).limit(200).then(({ data }) => setL(data ?? [])); }, [sb]);
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h2>Journal</h2>
      <p className="muted" style={{ margin: 0 }}>Chaque action laisse une trace : qui, quoi, quand.</p>
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Quand</th><th>Qui</th><th>Action</th><th>Sur</th><th>Détail</th></tr></thead><tbody>
        {l.map((j) => <tr key={j.id}><td>{fmtDate(j.le, { dateStyle: 'short', timeStyle: 'short' })}</td><td>{j.acteur_nom}</td><td>{j.action}</td><td>{j.objet}</td><td className="small">{j.details ? Object.keys(j.details).join(', ') : ''}</td></tr>)}</tbody></table></div>
    </div>
  );
}
