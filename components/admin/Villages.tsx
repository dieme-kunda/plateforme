'use client';
// Villages : valider les villages proposés, corriger leur nom, fusionner les doublons, en ajouter.
// RPC (bureau et administrateurs) : liste_villages, valider_village, fusionner_villages, proposer_village.
// Depuis saisie_listes_v2.sql : pays et région (villages hors Casamance, hors Sénégal), filtre « À vérifier ».
// Repli : base sans ces colonnes => appels à l'ancienne (sans pays ni région).
// V6-corrections (I2) : « Écarter » un village proposé le MASQUE (ecarter_village / retablir_village) : rien n'est
// retiré des fiches ; la personne le voit encore chez elle et est prévenue ; personne d'autre ne le voit.
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Chargement, Feuille, Ico, Puces, Vide, correspond, messageErreur, type R } from './outils';
import ChoixPays from '@/components/saisie/ChoixPays';
import { fonctionAbsente, lieuDe } from '@/components/saisie/Recherche';

/** valider_village / proposer_village avec pays et région ; repli sur l'ancien appel si la base ne les a pas encore. */
async function appelVillage(sb: ReturnType<typeof createClient>, fn: 'valider_village' | 'proposer_village', args: R, pays: string, region: string) {
  const r = await sb.rpc(fn, { ...args, p_pays: pays.trim() || null, p_region: region.trim() || null });
  return r.error && fonctionAbsente(r.error) ? sb.rpc(fn, args) : r;
}
function ChampsLieu({ pays, region, setPays, setRegion }: { pays: string; region: string; setPays: (v: string) => void; setRegion: (v: string) => void }) {
  return (<>
    <div className="champ"><span>Pays</span><ChoixPays label="Pays du village" valeur={pays} onChange={setPays} enTete={['Sénégal', 'Guinée-Bissau', 'Gambie', 'Mali']} /></div>
    <label className="champ"><span>Région (facultatif)</span><input className="input" value={region} onChange={(e) => setRegion(e.target.value)} maxLength={60} placeholder={pays === 'Sénégal' ? 'Casamance, Thiès, Dakar…' : 'Région, province'} /></label>
  </>);
}

export default function Villages() {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'a_valider' | 'valides' | 'a_verifier'>('tous');
  const [valider, setValider] = useState<R | null>(null);
  const [fusion, setFusion] = useState<R | null>(null);
  const [ajout, setAjout] = useState(false);
  const [ecarter, setEcarter] = useState<R | null>(null);
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('liste_villages');
    if (error) { setErr(messageErreur(error)); setL([]); } else { setErr(''); setL((data as R[]) ?? []); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);
  const fini = (m: string) => { setMsg(m); setValider(null); setFusion(null); setAjout(false); setEcarter(null); charger(); };
  const retablir = async (v: R) => {
    const { error } = await sb.rpc('retablir_village', { p_id: v.id });
    if (error) setErr(messageErreur(error)); else fini(`« ${v.nom} » est rétabli : il redevient une proposition à valider.`);
  };

  const aValider = (l ?? []).filter((v) => !v.valide && !v.ecarte).length;
  const aVerifier = (v: R) => !!v.a_verifier || ('pays' in v && !v.pays);
  const nbVerifier = (l ?? []).filter(aVerifier).length;
  const vus = (l ?? []).filter((v) => (filtre === 'tous' || (filtre === 'a_verifier' ? aVerifier(v) : filtre === 'a_valider' ? !v.valide && !v.ecarte : v.valide))
    && correspond(q, v.nom, v.commune, v.pays, v.region, ...(v.alias ?? [])));
  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div><p className="lab">Culture et patrimoine</p><h1>Villages</h1></div>
        <button className="btn xl" onClick={() => setAjout(true)}><Ico n="ajout" /> Ajouter un village</button>
      </header>
      <p className="muted">Les membres proposent leur village d’origine. Vérifiez l’orthographe, validez, et fusionnez les doublons : les familles suivent.</p>
      <p className="erreur" role="alert">{err}</p>
      {msg && <p className="succes" role="status">{msg}</p>}
      <input className="input ad-grande-recherche" type="search" placeholder="Chercher un village, une commune…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un village" />
      <Puces label="Filtre" valeur={filtre} changer={setFiltre} options={[['tous', 'Tous', l?.length], ['a_valider', 'À valider', aValider], ['valides', 'Validés', (l ?? []).filter((v) => v.valide).length],
        ...(l?.some((v) => 'pays' in v) ? [['a_verifier', 'Pays à préciser', nbVerifier] as ['a_verifier', string, number]] : [])]} />
      {!l ? <Chargement /> : !vus.length ? <Vide titre="Aucun village ici." /> : (
        <ul className="ad-liste">
          {vus.map((v) => (
            <li key={v.id} className="ad-item ad-annonce">
              <div className="ad-item-txt">
                <b>{v.nom}{v.commune ? <span className="muted"> · {v.commune}</span> : null}</b>
                <span className="ad-lm-tags">
                  <em className={v.valide ? 'ok' : 'att'}>{v.valide ? 'Validé' : v.ecarte ? 'Écarté (masqué)' : 'À valider'}</em>
                  {'pays' in v && <em className={v.pays ? '' : 'att'}>{v.pays ? lieuDe(v as any) : 'Pays à préciser'}</em>}
                  <em>{v.familles ?? 0} famille{(v.familles ?? 0) > 1 ? 's' : ''}</em>
                  <em>{v.personnes ?? 0} personne{(v.personnes ?? 0) > 1 ? 's' : ''} au registre</em>
                </span>
                {v.alias?.length > 0 && <span>Aussi écrit : {v.alias.join(', ')}</span>}
                {v.cree_le && <span>Ajouté le {fmtDate(v.cree_le, { dateStyle: 'medium' })}{v.propose_par_nom ? ` · proposé par ${v.propose_par_nom}` : ''}</span>}
              </div>
              <div className="ad-item-actions">
                <button className={`btn sm${v.valide ? ' o' : ''}`} onClick={() => setValider(v)}>{v.valide ? 'Corriger' : 'Valider'}</button>
                {l.length > 1 && <button className="btn o sm" onClick={() => setFusion(v)}>Fusionner avec…</button>}
                {!v.valide && 'ecarte' in v && (v.ecarte
                  ? <button className="btn o sm" onClick={() => retablir(v)}>Rétablir</button>
                  : <button className="btn o sm" onClick={() => setEcarter(v)}>Écarter</button>)}
              </div>
            </li>
          ))}
        </ul>
      )}
      {valider && <FeuilleValider v={valider} fermer={() => setValider(null)} fini={fini} />}
      {fusion && <FeuilleFusion v={fusion} tous={l ?? []} fermer={() => setFusion(null)} fini={fini} />}
      {ajout && <FeuilleAjout fermer={() => setAjout(false)} fini={fini} />}
      {ecarter && <FeuilleEcarterVillage v={ecarter} fermer={() => setEcarter(null)} fini={fini} />}
    </div>
  );
}

function FeuilleEcarterVillage({ v, fermer, fini }: { v: R; fermer: () => void; fini: (m: string) => void }) {
  const sb = createClient();
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('ecarter_village', { p_id: v.id });
    setEnvoi(false);
    if (error) setErr(messageErreur(error)); else fini(`« ${v.nom} » est écarté (masqué). Vous pouvez le rétablir.`);
  };
  return (
    <Feuille titre={`Écarter « ${v.nom} »`} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi} onClick={go}>{envoi ? 'Enregistrement…' : 'Écarter'}</button></>}>
      <p style={{ margin: 0 }}>Ce n’est pas un village (ou c’est une erreur) : il n’est plus proposé et personne d’autre ne le voit. Rien n’est retiré des fiches :
        les {v.familles ?? 0} famille(s) qui l’ont écrit le gardent chez elles et sont prévenues. Vous pourrez le rétablir.</p>
    </Feuille>
  );
}

function FeuilleValider({ v, fermer, fini }: { v: R; fermer: () => void; fini: (m: string) => void }) {
  const sb = createClient();
  const [nom, setNom] = useState(v.nom ?? '');
  const [commune, setCommune] = useState(v.commune ?? '');
  const [pays, setPays] = useState(v.pays ?? '');
  const [region, setRegion] = useState(v.region ?? '');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setEnvoi(true); setErr('');
    const { error } = await appelVillage(sb, 'valider_village', { p_id: v.id, p_nom: nom.trim() !== v.nom ? nom.trim() : null, p_commune: commune.trim() || null }, pays, region);
    setEnvoi(false);
    if (error) setErr(messageErreur(error)); else fini(`« ${nom.trim()} » est validé.`);
  };
  return (
    <Feuille titre={v.valide ? 'Corriger le village' : 'Valider le village'} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi || nom.trim().length < 2} onClick={go}>{envoi ? 'Enregistrement…' : 'Valider ce village'}</button></>}>
      <div className="ad-pile">
        <label className="champ"><span>Nom du village</span><input className="input" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={80} />
          <small>Si vous corrigez l’orthographe, l’ancien nom reste connu comme autre écriture.</small></label>
        <label className="champ"><span>Commune (facultatif)</span><input className="input" value={commune} onChange={(e) => setCommune(e.target.value)} maxLength={80} /></label>
        {'pays' in v && <ChampsLieu pays={pays} region={region} setPays={setPays} setRegion={setRegion} />}
      </div>
    </Feuille>
  );
}

function FeuilleFusion({ v, tous, fermer, fini }: { v: R; tous: R[]; fermer: () => void; fini: (m: string) => void }) {
  const sb = createClient();
  const autres = tous.filter((x) => x.id !== v.id).sort((a, b) => Number(b.valide) - Number(a.valide) || a.nom.localeCompare(b.nom, 'fr'));
  const [garder, setGarder] = useState<string>(String(autres.find((x) => x.valide)?.id ?? autres[0]?.id ?? ''));
  const [confirme, setConfirme] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const cible = autres.find((x) => String(x.id) === garder);
  const ok = cible && confirme.trim().toLowerCase() === 'fusionner';
  const go = async () => {
    if (!cible) return;
    setEnvoi(true); setErr('');
    const { error } = await sb.rpc('fusionner_villages', { p_garder: cible.id, p_retirer: v.id });
    setEnvoi(false);
    if (error) setErr(messageErreur(error)); else fini(`« ${v.nom} » a rejoint « ${cible.nom} ».`);
  };
  return (
    <Feuille titre={`Fusionner « ${v.nom} »`} ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein danger" disabled={!ok || envoi} onClick={go}>{envoi ? 'Fusion…' : 'Fusionner les deux villages'}</button></>}>
      <div className="ad-pile">
        <label className="champ"><span>Garder le village</span>
          <select className="input" value={garder} onChange={(e) => setGarder(e.target.value)}>
            {autres.map((x) => <option key={x.id} value={x.id}>{x.nom}{x.commune ? ` (${x.commune})` : ''}{x.valide ? '' : ' — à valider'}</option>)}
          </select></label>
        {cible && (
          <div className="panneau ad-pile">
            <p><b>« {v.nom} »</b> disparaît. Ses {v.familles ?? 0} famille(s) et {v.personnes ?? 0} personne(s) passent à <b>« {cible.nom} »</b>.</p>
            <p className="small">« {v.nom} » reste connu comme autre écriture de « {cible.nom} ». Ce geste ne se défait pas.</p>
          </div>
        )}
        <label className="champ"><span>Pour confirmer, écrivez FUSIONNER</span>
          <input className="input" value={confirme} onChange={(e) => setConfirme(e.target.value)} autoComplete="off" autoCapitalize="characters" /></label>
      </div>
    </Feuille>
  );
}

function FeuilleAjout({ fermer, fini }: { fermer: () => void; fini: (m: string) => void }) {
  const sb = createClient();
  const [nom, setNom] = useState('');
  const [commune, setCommune] = useState('');
  const [pays, setPays] = useState('Sénégal');
  const [region, setRegion] = useState('Casamance');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setEnvoi(true); setErr('');
    const { error } = await appelVillage(sb, 'proposer_village', { p_nom: nom.trim(), p_commune: commune.trim() || null }, pays, region);
    setEnvoi(false);
    if (error) setErr(messageErreur(error)); else fini(`« ${nom.trim()} » est ajouté et validé.`);
  };
  return (
    <Feuille titre="Ajouter un village" ouverte fermer={fermer}
      pied={<><p className="erreur" role="alert">{err}</p><button className="btn xl plein" disabled={envoi || nom.trim().length < 2} onClick={go}>{envoi ? 'Enregistrement…' : 'Ajouter le village'}</button></>}>
      <div className="ad-pile">
        <label className="champ"><span>Nom du village</span><input className="input" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={80} /></label>
        <label className="champ"><span>Commune (facultatif)</span><input className="input" value={commune} onChange={(e) => setCommune(e.target.value)} maxLength={80} /></label>
        <ChampsLieu pays={pays} region={region} setPays={setPays} setRegion={setRegion} />
        <p className="small">Ajouté par le bureau, le village est validé d’office.</p>
      </div>
    </Feuille>
  );
}
