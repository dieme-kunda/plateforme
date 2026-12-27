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

export const POSTES_BUREAU: [string, string, string][] = [
  ['president', 'Président', 'Représente la maison, anime le gouvernement.'],
  ['vice_president', 'Vice-président', 'Remplace le président, porte la voix des aînés.'],
  ['secretaire', 'Secrétaire', 'Convocations, comptes rendus, registre.'],
  ['secretaire_adjoint', 'Secrétaire adjoint', 'Épaule le secrétaire.'],
  ['tresorier', 'Trésorier', 'Tient les comptes, la caisse et les dépôts.'],
  ['tresorier_adjoint', 'Trésorier adjoint', 'Épaule le trésorier.'],
];
const ORDRE_FONCTIONS = ['responsable', 'adjoint', 'charge_mission', 'jeune_releve'] as const;

type Choix = { titre: string; aide?: string; fonction?: boolean; fonctionDefaut?: string; option?: string; valider: (m: R, fonction?: string, option?: boolean) => Promise<void> } | null;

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
  useEffect(() => {
    if (gouv) return;
    sb.rpc('repertoire', { p_limite: 100 }).then(({ data }) => setRepertoire((data ?? []) as R[]));
  }, [sb, gouv]);
  const candidats = gouv ? membres.filter((m: R) => !!m.numero_membre) : repertoire; // le répertoire ne liste déjà que les signataires

  const charger = useCallback(async () => {
    const { data, error } = await sb.rpc('equipe');
    if (error) setErr(messageErreur(error)); else { setEq(data as R); setErr(''); }
  }, [sb]);
  useEffect(() => { charger(); }, [charger]);

  const faire = async (promesse: PromiseLike<{ data?: any; error: any }>, ok: string) => {
    setMsg(''); setErr('');
    const { data, error } = await promesse;
    if (error) { setErr(messageErreur(error)); return false; }
    await Promise.all([charger(), rechargerMembres()]);
    const n = data?.nb_postes;
    setMsg(n > 2 ? `${ok} Attention : cette personne a maintenant ${n} postes dans les pôles (la règle est 2 au maximum).` : ok);
    return true;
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
                    <button className="btn sm o" onClick={() => setChoix({ titre: t ? `Passation : ${l.toLowerCase()}` : `${l} : choisir la personne`,
                      aide: t ? `${nomDe(t)} transmet le poste. ${t.role === 'admin' || t.role === 'gouvernement' ? 'Son accès au back-office lui est retiré, sauf si vous cochez la case.' : ''} Les deux personnes sont prévenues ; la passation est inscrite au journal.` : 'La personne doit être majeure et avoir signé la charte.',
                      option: t && (t.role === 'admin' || t.role === 'gouvernement') ? `Laisser à ${nomDe(t)} son accès au back-office (déconseillé)` : undefined,
                      valider: async (m, _f, garder) => {
                        const r = await sb.rpc('passation_bureau', { p_fonction: k, p_nouveau: m.id, p_ancien_garde_acces: !!garder });
                        // Repli tant que la base n'a pas passation_bureau : l'ancienne nomination
                        const appel = r.error && (r.error.code === 'PGRST202' || r.error.code === '42883') ? sb.rpc('definir_acces', { p_profil: m.id, p_fonction_bureau: k }) : Promise.resolve(r);
                        if (await faire(appel, t ? `Passation faite : ${nomDe(m)} est ${l.toLowerCase()}.` : `${nomDe(m)} est nommé(e) ${l.toLowerCase()}.`)) setChoix(null);
                      } })}>
                      {t ? 'Passation' : 'Nommer'}</button>
                    {t && <button className="lien" onClick={() => faire(sb.rpc('definir_acces', { p_profil: t.id, p_retirer_fonction: true }), `Le poste de ${l.toLowerCase()} est libéré.`)}>Libérer</button>}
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
                    ? <button className="btn sm o" onClick={() => faire(sb.rpc('definir_acces', { p_profil: b.id, p_role: 'admin' }), `${nomDe(b)} est administrateur.`)}>Passer administrateur</button>
                    : <button className="btn sm o" onClick={() => faire(sb.rpc('definir_acces', { p_profil: b.id, p_role: 'gouvernement' }), `${nomDe(b)} reste au gouvernement, sans droits d’administrateur.`)}>Retirer administrateur</button>}
                  <button className="lien" onClick={() => faire(sb.rpc('definir_acces', { p_profil: b.id, p_role: 'membre' }), `${nomDe(b)} n’a plus accès au back-office.`)}>Retirer l’accès</button>
                </span>
              )}
            </li>
          ))}
        </ul>
        {admin && <button className="btn o" onClick={() => setChoix({ titre: 'Donner l’accès au back-office', aide: 'La personne rejoint le gouvernement : elle verra tout le back-office.',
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
                            retirer={peutTout || f === 'charge_mission' || f === 'jeune_releve' ? () => faire(sb.rpc('retirer_du_pole', { p_profil: m.id, p_pole: p.id }), `${nomDe(m)} est retiré(e) du pôle ${p.nom}.`) : undefined} />)}
                        </ul>
                      ) : (peutTout && (f === 'responsable' || f === 'adjoint')
                        ? <button className="btn sm eq-nommer" onClick={() => setChoix({ titre: `${p.nom} : nommer ${f === 'responsable' ? 'le responsable' : 'l’adjoint'}`, fonction: true, fonctionDefaut: f,
                            valider: async (m, fx) => { if (await faire(sb.rpc('nommer_au_pole', { p_profil: m.id, p_pole: p.id, p_fonction: fx }), `${nomDe(m)} est nommé(e) ${FONCTIONS[fx!].toLowerCase()} du pôle ${p.nom}.`)) setChoix(null); } })}>
                            <Ico n="ajout" taille={18} />Nommer {f === 'responsable' ? 'le responsable' : 'l’adjoint'}</button>
                        : <p className="eq-manque">À nommer</p>)}
                    </div>
                  );
                })}
                <button className="btn sm o eq-ajout" onClick={() => setChoix({ titre: `${p.nom} : ajouter quelqu’un`, fonction: true,
                  valider: async (m, f) => { if (await faire(sb.rpc('nommer_au_pole', { p_profil: m.id, p_pole: p.id, p_fonction: f }), `${nomDe(m)} rejoint ${p.nom} (${FONCTIONS[f!].toLowerCase()}).`)) setChoix(null); } })}>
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
                  retirer={() => faire(sb.rpc('definir_acces', { p_profil: m.id, [param]: false }), `${nomDe(m)} n’est plus ${titre.toLowerCase().slice(0, -1)}(e).`)} />)}
              </ul>
              <button className="btn sm o" onClick={() => setChoix({ titre: `Ajouter aux ${titre.toLowerCase()}`,
                valider: async (m) => { if (await faire(sb.rpc('definir_acces', { p_profil: m.id, [param]: true }), `${nomDe(m)} est ${titre.toLowerCase().slice(0, -1)}(e).`)) setChoix(null); } })}>
                <Ico n="ajout" taille={20} />Ajouter</button>
            </div>
          ))}
        </section>
      )}

      <ChoisirMembre choix={choix} membres={candidats} fermer={() => setChoix(null)} erreur={err} fonctions={gouv ? [...ORDRE_FONCTIONS] : ['charge_mission', 'jeune_releve']}
        note={gouv ? undefined : 'Seuls les membres visibles dans le répertoire apparaissent ici. Pour une autre personne, demandez au gouvernement.'} />
    </div>
  );
}

function ChoisirMembre({ choix, membres, fermer, erreur, note, fonctions }: { choix: Choix; membres: R[]; fermer: () => void; erreur: string; note?: string; fonctions: string[] }) {
  const [q, setQ] = useState('');
  const [fonction, setFonction] = useState<string>('');
  const [envoi, setEnvoi] = useState('');
  const [option, setOption] = useState(false);
  useEffect(() => { if (choix) { setQ(''); setFonction(choix.fonctionDefaut ?? ''); setEnvoi(''); setOption(false); } }, [choix]);
  const manqueFonction = !!choix?.fonction && !fonction;
  const liste = useMemo(() => membres.filter((m) => correspond(q, m.prenom, m.nom, m.numero_membre, m.email)).slice(0, 40), [membres, q]);
  return (
    <Feuille titre={choix?.titre ?? ''} ouverte={!!choix} fermer={fermer} pied={erreur ? <p className="erreur" role="alert">{erreur}</p> : undefined}>
      <div className="ad-pile">
        {choix?.aide && <p className="small">{choix.aide}</p>}
        {choix?.option && <label className="case"><input type="checkbox" checked={option} onChange={(e) => setOption(e.target.checked)} /><span>{choix.option}</span></label>}
        {note && <p className="small muted">{note}</p>}
        <p className="small muted">Seuls les membres qui ont signé la charte apparaissent ici. Nommer un nouveau responsable ou adjoint fait passer l’ancien en chargé de mission.</p>
        {choix?.fonction && (
          <fieldset className="ad-fs"><legend className="lab">Fonction dans le pôle</legend>
            <div className="puces">
              {fonctions.map((f) => <button key={f} type="button" className="puce-choix" aria-pressed={fonction === f} onClick={() => setFonction(f)}>{FONCTIONS[f]}</button>)}
            </div>
            {manqueFonction && <p className="small muted" style={{ margin: '8px 0 0' }}>Choisissez d’abord la fonction, puis touchez le nom de la personne.</p>}
          </fieldset>
        )}
        <label className="champ"><span>Chercher un membre</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Prénom, nom ou numéro" /></label>
        <ul className="eq-choix">
          {liste.map((m) => (
            <li key={m.id}>
              <button disabled={!!envoi || manqueFonction} onClick={async () => { setEnvoi(m.id); await choix?.valider(m, fonction, option); setEnvoi(''); }}>
                <span className="eq-init" aria-hidden="true">{initiales(m)}</span>
                <span className="eq-nom"><b>{nomDe(m)}</b><em>{[m.numero_membre, m.ville].filter(Boolean).join(' · ')}</em></span>
                {envoi === m.id ? <span className="small">…</span> : <Ico n="suite" taille={20} />}
              </button>
            </li>
          ))}
          {!liste.length && <li className="muted">Aucun membre ne correspond.</li>}
        </ul>
      </div>
    </Feuille>
  );
}
