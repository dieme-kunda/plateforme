'use client';
// Équipe et rôles : l'organigramme vivant de la maison.
// Le bureau (postes statutaires), l'accès au back-office, les 8 pôles (responsable, adjoint, chargés de mission, jeunes de la relève),
// les bénévoles et les intervenants. Chaque nomination passe par une fonction de la base qui explique un refus (plus d'échec silencieux)
// et laisse une trace au journal.
// L4 (C13) : « Passation » (passation_bureau) au lieu de « Remplacer » : l'ancien titulaire perd l'accès administrateur,
// sauf case cochée (déconseillé) ; la maison garde toujours un administrateur ; les deux sont prévenus. Lecture seule pour le secrétariat.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { FONCTIONS } from '@/lib/donnees';
import { Chargement, Feuille, Ico, correspond, initiales, messageErreur, nomDe, useAdmin, type R } from './outils';
import { confirmer } from '@/components/Confirmer';

export const POSTES_BUREAU: [string, string, string][] = [
  ['president', 'Président', 'Représente la maison, anime le gouvernement.'],
  ['vice_president', 'Vice-président', 'Remplace le président, porte la voix des aînés.'],
  ['secretaire', 'Secrétaire', 'Convocations, comptes rendus, registre.'],
  ['secretaire_adjoint', 'Secrétaire adjoint', 'Épaule le secrétaire.'],
  ['tresorier', 'Trésorier', 'Tient les comptes, la caisse et les dépôts.'],
  ['tresorier_adjoint', 'Trésorier adjoint', 'Épaule le trésorier.'],
];
const ORDRE_FONCTIONS = ['responsable', 'adjoint', 'charge_mission', 'jeune_releve'] as const;

// (bureau_releve, P10-1, P01b-12) chaque choix passe par un récapitulatif à confirmer ; `pole` : l'aperçu vient de la base (apercu_nomination)
type Choix = { titre: string; aide?: string; fonction?: boolean; fonctionDefaut?: string; option?: string; pole?: string; action?: string; valider: (m: R, fonction?: string, option?: boolean) => Promise<void> } | null;
const posteBureau = (k?: string | null) => (k ? POSTES_BUREAU.find(([c]) => c === k)?.[1] ?? k.replace(/_/g, ' ') : null);
const FONCTION_F: Record<string, string> = { responsable: 'responsable', adjoint: 'adjoint·e', charge_mission: 'chargé·e de mission', jeune_releve: 'jeune de la relève' };
const indices = (m: R) => [m.mineur ? null : m.age ? `${m.age} ans` : null, m.numero_membre, m.ville,
  ...((m.poles as R[] | undefined) ?? []).map((p) => `${p.pole} (${FONCTION_F[p.fonction] ?? p.fonction})`)].filter(Boolean).join(' · ');

function Personne({ p, retirer, note }: { p: R; retirer?: () => void; note?: string }) {
  return (
    <li className="eq-pers">
      <span className="eq-init" aria-hidden="true">{initiales(p)}</span>
      <span className="eq-nom"><b>{nomDe(p)}</b>{note && <em>{note}</em>}</span>
      {retirer && <button className="eq-x" onClick={retirer} aria-label={`Retirer ${nomDe(p)}`}><Ico n="fermer" taille={20} /></button>}
    </li>
  );
}

export default function Equipe() {
  const sb = createClient();
  const { admin, gouv, membres, rechargerMembres, moi } = useAdmin();
  const [eq, setEq] = useState<R | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [choix, setChoix] = useState<Choix>(null);
  // Un responsable de pôle ne lit pas la liste complète des membres (réservée au gouvernement) :
  // il choisit parmi les membres visibles dans le répertoire (porteurs de la carte qui l'ont accepté).
  const [repertoire, setRepertoire] = useState<R[]>([]);
  // (bureau_releve) candidats_nomination : âge, « mineur » et pôles actuels pour distinguer les homonymes ; repli : l'ancienne liste
  const [enrichis, setEnrichis] = useState<R[] | null>(null);
  useEffect(() => {
    sb.rpc('candidats_nomination').then(({ data, error }) => { if (!error && Array.isArray(data)) setEnrichis(data as R[]); });
    if (gouv) return;
    sb.rpc('repertoire', { p_limite: 100 }).then(({ data }) => setRepertoire((data ?? []) as R[]));
  }, [sb, gouv]);
  const candidats = enrichis ?? (gouv ? membres.filter((m: R) => !!m.numero_membre) : repertoire); // le répertoire ne liste déjà que les signataires
  // Nomination annulable 10 minutes (annuler_nomination)
  const [annulable, setAnnulable] = useState<{ id: string; texte: string; jusqu: number } | null>(null);
  useEffect(() => { if (!annulable) return; const t = setTimeout(() => setAnnulable(null), Math.max(0, annulable.jusqu - Date.now())); return () => clearTimeout(t); }, [annulable]);

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('equipe');
    if (error) setErr(messageErreur(error)); else { setEq(data as R); setErr(''); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const faire = async (promesse: PromiseLike<{ data?: any; error: any }>, ok: string) => {
    setMsg(''); setErr('');
    const { data, error } = await promesse;
    if (error) { setErr(messageErreur(error)); return false; }
    await Promise.all([charger(), rechargerMembres(), sb.rpc('candidats_nomination').then(({ data, error: e2 }) => { if (!e2 && Array.isArray(data)) setEnrichis(data as R[]); })]);
    const n = data?.nb_postes;
    setMsg(n > 2 ? `${ok} Attention : cette personne a maintenant ${n} postes dans les pôles (la règle est 2 au maximum).` : ok);
    return true;
  };

  const nommerPole = async (m: R, pole: R, fx: string, ok: string) => {
    let r = await sb.rpc('nommer_au_pole_confirme', { p_profil: m.id, p_pole: pole.id, p_fonction: fx });
    if (r.error && (r.error.code === 'PGRST202' || r.error.code === '42883')) r = await sb.rpc('nommer_au_pole', { p_profil: m.id, p_pole: pole.id, p_fonction: fx });
    const fait = await faire(Promise.resolve(r), ok);
    if (fait && (r.data as R)?.annulation) setAnnulable({ id: (r.data as R).annulation, texte: ok, jusqu: Date.now() + 10 * 60e3 });
    return fait;
  };
  const annuler = async () => {
    if (!annulable) return;
    const { error } = await sb.rpc('annuler_nomination', { p_id: annulable.id });
    if (error) { setErr(messageErreur(error)); return; }
    setAnnulable(null);
    await faire(Promise.resolve({ error: null }), 'Nomination annulée : le pôle est revenu comme avant.');
  };
  const confirmerPuis = async (question: string, detail: string, oui: string, p: () => PromiseLike<{ data?: any; error: any }>, ok: string) => {
    if (await confirmer({ question, detail, oui, danger: true })) await faire(p(), ok);
  };
  const titulaire = (poste: string) => (eq?.bureau ?? []).find((b: R) => b.fonction_bureau === poste);
  const accesBO = useMemo(() => (eq?.bureau ?? []).filter((b: R) => b.role === 'gouvernement' || b.role === 'admin'), [eq]);

  if (!eq) return <div className="ad-page">{err ? <p className="erreur" role="alert">{err}</p> : <Chargement texte="Chargement de l’équipe…" />}</div>;

  const poles: R[] = eq.poles ?? [];
  const ouverts = poles.filter((p) => p.membres.some((m: R) => m.fonction === 'responsable') && p.membres.some((m: R) => m.fonction === 'adjoint')).length;

  return (
    <div className="ad-page">
      <header className="ad-titre">
        <div>
          <p className="lab">Le gouvernement de la maison</p>
          <h1>Équipe et rôles</h1>
          <p className="ad-sous">Nommez les postes du bureau, composez chaque pôle et choisissez qui accède au back-office. Chaque changement est inscrit au journal.</p>
        </div>
      </header>

      <div className="eq-messages" aria-live="polite">
        {err && <p className="erreur" role="alert">{err}</p>}
        {msg && <p className="succes" role="status">{msg}</p>}
        {annulable && <p className="succes" role="status">Une erreur de personne ? <button className="btn sm o" onClick={annuler}>Annuler cette nomination</button> <span className="small">(possible pendant 10 minutes)</span></p>}
      </div>

      <div className="ad-chiffres grands">
        <div className="ad-chiffre"><b>{POSTES_BUREAU.filter(([k]) => titulaire(k)).length}/{POSTES_BUREAU.length}</b><span>postes du bureau pourvus</span></div>
        <div className="ad-chiffre"><b>{ouverts}/{poles.length}</b><span>pôles ouverts (responsable et adjoint)</span></div>
        <div className="ad-chiffre"><b>{(eq.benevoles ?? []).length}</b><span>bénévoles</span></div>
        <div className="ad-chiffre"><b>{(eq.intervenants ?? []).length}</b><span>intervenants</span></div>
      </div>

      {/* ---------------- Bureau */}
      <section aria-labelledby="t-bureau">
        <h2 id="t-bureau" className="ad-h2">Le bureau</h2>
        {!admin && <p className="muted">Seul un administrateur nomme aux postes du bureau.</p>}
        <ul className="eq-bureau">
          {POSTES_BUREAU.map(([k, l, d]) => {
            const t = titulaire(k);
            return (
              <li key={k} className={`eq-poste${t ? '' : ' vide'}`}>
                <span className="eq-poste-l">{l}</span>
                {t ? <b className="eq-poste-nom">{nomDe(t)}</b> : <b className="eq-poste-nom muted">À pourvoir</b>}
                <span className="eq-poste-d">{d}</span>
                {admin && (
                  <div className="eq-poste-act">
                    <button className="btn sm o" onClick={() => setChoix({ action: t ? `Passation : ${nomDe(t)} transmet le poste de ${l.toLowerCase()}` : `Nommer ${l.toLowerCase()}`, titre: t ? `Passation : ${l.toLowerCase()}` : `${l} : choisir la personne`,
                      aide: t ? `${nomDe(t)} transmet le poste. ${t.role === 'admin' || t.role === 'gouvernement' ? 'Son accès au back-office lui est retiré, sauf si vous cochez la case.' : ''} Les deux personnes sont prévenues ; la passation est inscrite au journal.` : 'La personne doit être majeure et avoir signé la charte.',
                      option: t && (t.role === 'admin' || t.role === 'gouvernement') ? `Laisser à ${nomDe(t)} son accès au back-office (déconseillé)` : undefined,
                      valider: async (m, _f, garder) => {
                        const r = await sb.rpc('passation_bureau', { p_fonction: k, p_nouveau: m.id, p_ancien_garde_acces: !!garder });
                        // Repli tant que la base n'a pas passation_bureau : l'ancienne nomination
                        const appel = r.error && (r.error.code === 'PGRST202' || r.error.code === '42883') ? sb.rpc('definir_acces', { p_profil: m.id, p_fonction_bureau: k }) : Promise.resolve(r);
                        if (await faire(appel, t ? `Passation faite : ${nomDe(m)} est ${l.toLowerCase()}.` : `${nomDe(m)} est nommé(e) ${l.toLowerCase()}.`)) setChoix(null);
                      } })}>
                      {t ? 'Passation' : 'Nommer'}</button>
                    {t && <button className="lien" onClick={() => confirmerPuis(`Libérer le poste de ${l.toLowerCase()} ?`, `${nomDe(t)} n’occupera plus ce poste. Prévenez-le·la vous-même : la base ne lui écrit pas.`, 'Libérer le poste', () => sb.rpc('definir_acces', { p_profil: t.id, p_retirer_fonction: true }), `Le poste de ${l.toLowerCase()} est libéré.`)}>Libérer</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* ---------------- Accès au back-office */}
      <section aria-labelledby="t-acces">
        <h2 id="t-acces" className="ad-h2">Accès au back-office</h2>
        <p className="muted">Le <b>gouvernement</b> voit tout le back-office. L’<b>administrateur</b> peut en plus nommer et changer les accès. Les membres d’un pôle voient seulement leur pôle.</p>
        <ul className="eq-liste">
          {accesBO.map((b: R) => (
            <li key={b.id} className="eq-acces">
              <span className="eq-init" aria-hidden="true">{initiales(b)}</span>
              <span className="eq-nom"><b>{nomDe(b)}</b><em>{b.role === 'admin' ? 'Administrateur' : 'Gouvernement'}</em></span>
              {admin && b.id !== moi.id && (
                <span className="eq-acces-act">
                  {b.role === 'gouvernement'
                    ? <button className="btn sm o" onClick={() => confirmerPuis(`${nomDe(b)} devient administrateur ?`, 'Un administrateur nomme, change les accès et les postes du bureau.', 'Passer administrateur', () => sb.rpc('definir_acces', { p_profil: b.id, p_role: 'admin' }), `${nomDe(b)} est administrateur.`)}>Passer administrateur</button>
                    : <button className="btn sm o" onClick={() => confirmerPuis(`Retirer les droits d’administrateur à ${nomDe(b)} ?`, 'Il ou elle reste au gouvernement.', 'Retirer', () => sb.rpc('definir_acces', { p_profil: b.id, p_role: 'gouvernement' }), `${nomDe(b)} reste au gouvernement, sans droits d’administrateur.`)}>Retirer administrateur</button>}
                  <button className="lien" onClick={() => confirmerPuis(`Retirer l’accès au back-office à ${nomDe(b)} ?`, 'Ses accès liés à une fonction (pôle, bureau) restent.', 'Retirer l’accès', () => sb.rpc('definir_acces', { p_profil: b.id, p_role: 'membre' }), `${nomDe(b)} n’a plus accès au back-office.`)}>Retirer l’accès</button>
                </span>
              )}
            </li>
          ))}
        </ul>
        {admin && <button className="btn o" onClick={() => setChoix({ action: 'Donner l’accès au back-office (gouvernement : tout le back-office)', titre: 'Donner l’accès au back-office', aide: 'La personne rejoint le gouvernement : elle verra tout le back-office.',
          valider: async (m) => { if (await faire(sb.rpc('definir_acces', { p_profil: m.id, p_role: 'gouvernement' }), `${nomDe(m)} a maintenant accès au back-office.`)) setChoix(null); } })}>
          <Ico n="ajout" taille={22} />Donner l’accès</button>}
      </section>

      {/* ---------------- Pôles */}
      <section aria-labelledby="t-poles">
        <h2 id="t-poles" className="ad-h2">Les pôles</h2>
        <p className="muted">Un pôle ouvre quand il a un responsable et un adjoint. Le gouvernement nomme les responsables et les adjoints ; le responsable et l’adjoint ajoutent leurs chargés de mission et leurs jeunes de la relève. Deux postes au maximum par personne.</p>
        <div className="eq-poles">
          {poles.map((p) => {
            const resp = p.membres.some((m: R) => m.fonction === 'responsable');
            const adj = p.membres.some((m: R) => m.fonction === 'adjoint');
            const peutTout = gouv;
            return (
              <article key={p.id} className="eq-pole" style={{ ['--pc' as any]: p.couleur || 'var(--navy)' }}>
                <header>
                  <h3>{p.nom}</h3>
                  <span className={`pastille ${resp && adj ? 'ok' : 'att'}`}>{resp && adj ? 'Ouvert' : resp || adj ? 'À compléter' : 'À constituer'}</span>
                </header>
                {ORDRE_FONCTIONS.map((f) => {
                  const liste = p.membres.filter((m: R) => m.fonction === f);
                  if (!liste.length && (f === 'charge_mission' || f === 'jeune_releve')) return null;
                  return (
                    <div key={f} className="eq-fonction">
                      <span className="eq-fonction-l">{FONCTIONS[f]}{liste.length > 1 ? 's' : ''}</span>
                      {liste.length ? (
                        <ul className="eq-liste">
                          {liste.map((m: R) => <Personne key={m.id} p={m}
                            retirer={peutTout || f === 'charge_mission' || f === 'jeune_releve' ? () => confirmerPuis(`Retirer ${nomDe(m)} du pôle ${p.nom} ?`, `Fonction actuelle : ${FONCTION_F[f] ?? f}. Les demandes qu’il ou elle suivait reviennent au pôle.`, 'Retirer du pôle', () => sb.rpc('retirer_du_pole', { p_profil: m.id, p_pole: p.id }), `${nomDe(m)} est retiré(e) du pôle ${p.nom}.`) : undefined} />)}
                        </ul>
                      ) : (peutTout && (f === 'responsable' || f === 'adjoint')
                        ? <button className="btn sm eq-nommer" onClick={() => setChoix({ titre: `${p.nom} : nommer ${f === 'responsable' ? 'le responsable' : 'l’adjoint'}`, fonction: true, fonctionDefaut: f, pole: p.id,
                            valider: async (m, fx) => { if (await nommerPole(m, p, fx!, `${nomDe(m)} est nommé(e) ${FONCTIONS[fx!].toLowerCase()} du pôle ${p.nom}.`)) setChoix(null); } })}>
                            <Ico n="ajout" taille={18} />Nommer {f === 'responsable' ? 'le responsable' : 'l’adjoint'}</button>
                        : <p className="eq-manque">À nommer</p>)}
                    </div>
                  );
                })}
                <button className="btn sm o eq-ajout" onClick={() => setChoix({ titre: `${p.nom} : ajouter quelqu’un`, fonction: true, pole: p.id,
                  valider: async (m, f) => { if (await nommerPole(m, p, f!, `${nomDe(m)} rejoint ${p.nom} (${FONCTIONS[f!].toLowerCase()}).`)) setChoix(null); } })}>
                  <Ico n="ajout" taille={20} />Ajouter quelqu’un</button>
              </article>
            );
          })}
        </div>
      </section>

      {/* ---------------- Bénévoles et intervenants */}
      {gouv && (
        <section aria-labelledby="t-benev" className="eq-deux">
          {([['benevoles', 'Bénévoles', 'Accueillent et scannent les cartes aux événements.', 'p_benevole'],
            ['intervenants', 'Intervenants', 'Animent un cours, un atelier, une permanence.', 'p_intervenant']] as const).map(([cle, titre, d, param]) => (
            <div key={cle} className="eq-bloc">
              <h2 id={cle === 'benevoles' ? 't-benev' : undefined} className="ad-h2">{titre} <span className="ad-compte">{(eq[cle] ?? []).length}</span></h2>
              <p className="muted">{d}</p>
              <ul className="eq-liste">
                {(eq[cle] ?? []).map((m: R) => <Personne key={m.id} p={m}
                  retirer={() => confirmerPuis(`${nomDe(m)} n’est plus ${titre.toLowerCase().slice(0, -1)}(e) ?`, 'Ses créneaux et ses accès liés à ce rôle s’arrêtent.', 'Retirer', () => sb.rpc('definir_acces', { p_profil: m.id, [param]: false }), `${nomDe(m)} n’est plus ${titre.toLowerCase().slice(0, -1)}(e).`)} />)}
              </ul>
              <button className="btn sm o" onClick={() => setChoix({ action: `Ajouter aux ${titre.toLowerCase()}`, titre: `Ajouter aux ${titre.toLowerCase()}`,
                valider: async (m) => { if (await faire(sb.rpc('definir_acces', { p_profil: m.id, [param]: true }), `${nomDe(m)} est ${titre.toLowerCase().slice(0, -1)}(e).`)) setChoix(null); } })}>
                <Ico n="ajout" taille={20} />Ajouter</button>
            </div>
          ))}
        </section>
      )}

      {(gouv || admin) && <AccesDeLaMaison admin={admin} recharger={() => Promise.all([charger(), rechargerMembres()]).then(() => undefined)} />}

      <ChoisirMembre choix={choix} membres={candidats} fermer={() => setChoix(null)} erreur={err} fonctions={gouv ? [...ORDRE_FONCTIONS] : ['charge_mission', 'jeune_releve']}
        note={gouv ? undefined : 'Seuls les membres visibles dans le répertoire apparaissent ici. Pour une autre personne, demandez au gouvernement.'} />
    </div>
  );
}

function ChoisirMembre({ choix, membres, fermer, erreur, note, fonctions }: { choix: Choix; membres: R[]; fermer: () => void; erreur: string; note?: string; fonctions: string[] }) {
  const sb = useMemo(() => createClient(), []);
  const [q, setQ] = useState('');
  const [fonction, setFonction] = useState<string>('');
  const [envoi, setEnvoi] = useState(false);
  const [option, setOption] = useState(false);
  // (bureau_releve) étape 2 : la personne retenue et le récapitulatif (apercu_nomination pour un pôle)
  const [retenu, setRetenu] = useState<R | null>(null);
  const [apercu, setApercu] = useState<R | null>(null);
  useEffect(() => { if (choix) { setQ(''); setFonction(choix.fonctionDefaut ?? ''); setEnvoi(false); setOption(false); setRetenu(null); setApercu(null); } }, [choix]);
  useEffect(() => {
    setApercu(null);
    if (!retenu || !choix?.pole || !fonction) return;
    sb.rpc('apercu_nomination', { p_profil: retenu.id, p_pole: choix.pole, p_fonction: fonction }).then(({ data, error }) => setApercu(error ? { refus: messageErreur(error) } : data as R));
  }, [sb, retenu, choix?.pole, fonction]);
  const manqueFonction = !!choix?.fonction && !fonction;
  const direction = fonction === 'responsable' || fonction === 'adjoint';
  const liste = useMemo(() => membres.filter((m) => correspond(q, m.prenom, m.nom, m.numero_membre, m.email)).slice(0, 40), [membres, q]);
  const homonymes = (m: R) => membres.filter((x) => x.id !== m.id && `${x.prenom}`.toLowerCase() === `${m.prenom}`.toLowerCase() && `${x.nom}`.toLowerCase() === `${m.nom}`.toLowerCase()).length;
  const confirmerChoix = async () => { if (!retenu) return; setEnvoi(true); await choix?.valider(retenu, fonction, option); setEnvoi(false); };
  return (
    <Feuille titre={choix?.titre ?? ''} ouverte={!!choix} fermer={fermer} pied={erreur ? <p className="erreur" role="alert">{erreur}</p> : undefined}>
      <div className="ad-pile">
        {choix?.aide && <p className="small">{choix.aide}</p>}
        {choix?.option && <label className="case"><input type="checkbox" checked={option} onChange={(e) => setOption(e.target.checked)} /><span>{choix.option}</span></label>}
        {note && <p className="small muted">{note}</p>}
        {choix?.fonction && (
          <fieldset className="ad-fs"><legend className="lab">Fonction dans le pôle</legend>
            <div className="puces">
              {fonctions.map((f) => <button key={f} type="button" className="puce-choix" aria-pressed={fonction === f} onClick={() => setFonction(f)}
                disabled={!!retenu?.mineur && (f === 'responsable' || f === 'adjoint')}>{FONCTIONS[f]}</button>)}
            </div>
            {manqueFonction && <p className="small muted" style={{ margin: '8px 0 0' }}>Choisissez d’abord la fonction, puis la personne.</p>}
          </fieldset>
        )}
        {!retenu ? (<>
          <p className="small muted">Seuls les membres qui ont signé la charte apparaissent ici. L’âge, la ville et les pôles actuels aident à distinguer les homonymes. Rien ne change avant votre confirmation.</p>
          <label className="champ"><span>Chercher un membre</span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Prénom, nom ou numéro" /></label>
          <ul className="eq-choix">
            {liste.map((m) => {
              const interdit = !!m.mineur && direction;
              return (
                <li key={m.id}>
                  <button disabled={manqueFonction || interdit} onClick={() => setRetenu(m)} aria-describedby={interdit ? `min-${m.id}` : undefined}>
                    <span className="eq-init" aria-hidden="true">{initiales(m)}</span>
                    <span className="eq-nom"><b>{nomDe(m)}{m.mineur && <span className="pastille att" style={{ marginLeft: 8 }}>Mineur</span>}</b>
                      <em>{indices(m)}{homonymes(m) ? ` · ${homonymes(m)} homonyme${homonymes(m) > 1 ? 's' : ''}` : ''}</em>
                      {interdit && <em id={`min-${m.id}`}>Un mineur ne peut pas être responsable ni adjoint.</em>}</span>
                    <Ico n="suite" taille={20} />
                  </button>
                </li>);
            })}
            {!liste.length && <li className="muted">Aucun membre ne correspond.</li>}
          </ul>
        </>) : (
          <div className="panneau eq-recap" role="group" aria-labelledby="eq-recap-t">
            <p className="lab" id="eq-recap-t" style={{ margin: 0 }}>À confirmer</p>
            <p style={{ margin: 0, fontSize: 20 }}><b>{nomDe(retenu)}</b>{retenu.mineur && <span className="pastille att" style={{ marginLeft: 8 }}>Mineur</span>}</p>
            <p className="small" style={{ margin: 0 }}>{[retenu.mineur ? 'mineur' : retenu.age ? `${retenu.age} ans` : null, retenu.numero_membre, retenu.ville].filter(Boolean).join(' · ')}</p>
            <p className="small" style={{ margin: 0 }}>Pôles actuels : {((retenu.poles as R[] | undefined) ?? []).length ? (retenu.poles as R[]).map((p) => `${p.pole} (${FONCTION_F[p.fonction] ?? p.fonction})`).join(', ') : 'aucun'}{retenu.bureau ? ` · bureau : ${posteBureau(retenu.bureau)}` : ''}</p>
            {choix?.pole
              ? (!apercu ? <p className="small muted" style={{ margin: 0 }}>Vérification…</p> : apercu.refus
                ? <p className="erreur" role="alert" style={{ margin: 0 }}>{apercu.refus}</p>
                : <>
                  <p style={{ margin: 0 }}>Devient <b>{FONCTION_F[fonction] ?? fonction}</b> du pôle <b>{apercu.pole}</b>{apercu.fonction_actuelle ? ` (aujourd’hui : ${FONCTION_F[apercu.fonction_actuelle] ?? apercu.fonction_actuelle})` : ''}.</p>
                  {apercu.ancien && <p style={{ margin: 0 }}><b>{apercu.ancien.nom}</b>, {FONCTION_F[fonction]} aujourd’hui, deviendra chargé·e de mission.</p>}
                  {Number(apercu.nb_postes_apres) > 2 && <p className="small" style={{ margin: 0 }}>Attention : {Number(apercu.nb_postes_apres)} postes dans les pôles (la règle est 2 au maximum).</p>}
                  <p className="small muted" style={{ margin: 0 }}>La personne est prévenue après votre confirmation. Vous pourrez annuler pendant 10 minutes.</p>
                </>)
              : <p style={{ margin: 0 }}>{choix?.action ?? choix?.titre}.</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <button className="btn" disabled={envoi || (!!choix?.pole && (!apercu || !!apercu.refus))} onClick={confirmerChoix}>{envoi ? 'Enregistrement…' : 'Confirmer'}</button>
              <button className="lien" onClick={() => setRetenu(null)}>Choisir une autre personne</button>
            </div>
          </div>
        )}
      </div>
    </Feuille>
  );
}

/** (bureau_releve, P01-b) « Remettre chacun à son rôle » : qui accède à quoi aujourd'hui, le rôle prévu d'après la fonction,
 *  et « Appliquer les rôles prévus » en une fois (avec confirmation ; chaque changement est au journal). */
const ROLE_L: Record<string, string> = { admin: 'Administrateur', gouvernement: 'Gouvernement', membre: 'Membre' };
function AccesDeLaMaison({ admin, recharger }: { admin: boolean; recharger: () => Promise<void> }) {
  const sb = useMemo(() => createClient(), []);
  const [l, setL] = useState<R[] | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('acces_de_la_maison');
    if (error) { if (!(error.code === 'PGRST202' || error.code === '42883')) setErr(messageErreur(error)); setL([]); return; }
    setL((data as R[]) ?? []);
  }, [sb]);
  useEffect(() => { if (ouvert && !l) charger(); }, [ouvert, l, charger]);
  const ecarts = (l ?? []).filter((x) => x.ecart);
  const appliquer = async () => {
    const ok = await confirmer({ question: `Appliquer les rôles prévus à ${ecarts.length} personne${ecarts.length > 1 ? 's' : ''} ?`,
      detail: ecarts.map((x) => `${x.nom} : ${ROLE_L[x.role]} → ${ROLE_L[x.prevu]}`).join('\n') + '\n\nChaque changement est inscrit au journal. Votre propre accès ne change pas ici.', oui: 'Appliquer', danger: true });
    if (!ok) return;
    setErr(''); setMsg('');
    const { data, error } = await sb.rpc('appliquer_roles_prevus', { p_ids: ecarts.map((x) => x.id) });
    if (error) return setErr(messageErreur(error));
    const r = data as R;
    setMsg(`${r.faits} rôle${r.faits > 1 ? 's' : ''} remis selon la fonction.${(r.refus as R[]).length ? ` Non changés : ${(r.refus as R[]).map((x) => `${x.nom} (${x.raison})`).join(' ; ')}.` : ''}`);
    await Promise.all([charger(), recharger()]);
  };
  return (
    <section aria-labelledby="t-qui-quoi">
      <h2 id="t-qui-quoi" className="ad-h2">Remettre chacun à son rôle</h2>
      <p className="muted">Tous les comptes qui ont un accès (rôle, fonction au bureau, pôle, bénévole, intervenant) et le rôle prévu à l’ouverture d’après la fonction : président → administrateur ; vice-président, secrétaire, trésorier, responsables de pôle → gouvernement ; les autres → membre (leur accès vient de leur fonction).</p>
      {!ouvert ? <button className="btn o" onClick={() => setOuvert(true)}>Voir qui accède à quoi</button> : !l ? <Chargement texte="Chargement des accès…" /> : (<>
        <div aria-live="polite">{err && <p className="erreur" role="alert">{err}</p>}{msg && <p className="succes" role="status">{msg}</p>}</div>
        <p><b>{ecarts.length}</b> écart{ecarts.length > 1 ? 's' : ''} avec le rôle prévu.{' '}
          {admin && ecarts.length > 0 && <button className="btn sm" onClick={appliquer}>Appliquer les rôles prévus</button>}</p>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Personne</th><th>Fonction</th><th>Rôle actuel</th><th>Rôle prévu</th></tr></thead>
            <tbody>{l.map((x) => (
              <tr key={x.id} className={x.ecart ? 'eq-ecart' : undefined}>
                <td>{x.nom}{x.mineur ? ' · mineur' : ''}</td>
                <td>{[posteBureau(x.fonction_bureau), ...((x.poles as R[]) ?? []).map((p) => `${p.pole} (${FONCTION_F[p.fonction] ?? p.fonction})`), x.benevole ? 'bénévole' : null, x.intervenant ? 'intervenant·e' : null].filter(Boolean).join(', ')}</td>
                <td>{ROLE_L[x.role] ?? x.role}</td>
                <td>{x.ecart ? <b>{ROLE_L[x.prevu]} · à vérifier</b> : ROLE_L[x.prevu]}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </>)}
    </section>
  );
}
