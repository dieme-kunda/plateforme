'use client';
// Encaissement en 2 gestes : (1) choisir le membre, (2) confirmer dans la feuille → reçu en grand.
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { FORMULES, OBJETS_PAIEMENT, fmtDate } from '@/lib/donnees';
import { libMoyen } from './finances/commun';
import { ageDe, peutEtreSenior, useAgeSenior } from '@/lib/remise';
import { Feuille, Ico, correspond, etatCarte, eur, initiales, messageErreur, nomDe, copier, vibrer, useAdmin, type R } from './outils';

type Ligne = { objet: 'carte' | 'cotisation_mensuelle' | 'cotisation_senior' | 'don'; montant: number; numero?: string };
type Recu = { nom: string; lignes: Ligne[]; moyen: string; le: string; telephone?: string; parSansCompte?: boolean };

// Recherche d'un membre (nom, téléphone, numéro, ville, village)
export function RechercheMembre({ choisir, autoFocus = true, limite = 8 }: { choisir: (m: R) => void; autoFocus?: boolean; limite?: number }) {
  const { membres } = useAdmin();
  const [q, setQ] = useState('');
  const vus = useMemo(() => {
    if (!q.trim()) return [];
    return membres.filter((m) => correspond(q, m.prenom, m.nom, m.telephone, m.numero_membre, m.email, m.ville, m.village)).slice(0, limite);
  }, [q, membres, limite]);
  return (
    <div className="ad-recherche">
      <label className="champ">
        <span>Chercher le membre</span>
        <input className="input" type="search" autoFocus={autoFocus} placeholder="Nom, téléphone ou numéro DK-…" value={q}
          onChange={(e) => setQ(e.target.value)} autoComplete="off" enterKeyHint="search" />
      </label>
      {q.trim() && !vus.length && <p className="muted">Personne ne correspond. Vérifiez l’orthographe ou cherchez par téléphone.</p>}
      <ul className="ad-resultats">
        {vus.map((m) => {
          const c = etatCarte(m);
          return (
            <li key={m.id}>
              <button type="button" className="ad-ligne-membre" onClick={() => choisir(m)}>
                <span className="ad-init" aria-hidden="true">{initiales(m)}</span>
                <span className="ad-lm-txt"><b>{nomDe(m)}</b><span>{[m.numero_membre, m.telephone, m.ville].filter(Boolean).join(' · ')}</span></span>
                <span className={`pastille ${c.ton}`}>{c.libelle}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Situation → objets proposés d'office
function preRemplir(m: R | null): Set<Ligne['objet']> {
  const s = new Set<Ligne['objet']>();
  if (!m) { s.add('don'); return s; }
  const c = etatCarte(m);
  if (c.cle !== 'active') s.add('carte');
  const f = m.formule_souhaitee ?? m.formule;
  // la cotisation souhaitée est proposée avec la carte ; une carte déjà active sans cotisation : rien d'office
  if (f === 'senior') s.add('cotisation_senior');
  else if (f === 'cotisant') s.add('cotisation_mensuelle');
  return s;
}

export function FeuilleEncaissement({ ouverte, membreDepart, fermer }: { ouverte: boolean; membreDepart: R | null; fermer: () => void }) {
  const sb = createClient();
  const { rechargerMembres, tresorerie, moi } = useAdmin();
  const [membre, setMembre] = useState<R | null>(membreDepart);
  const [sansCompte, setSansCompte] = useState(false);
  const [payeur, setPayeur] = useState('');
  const [objets, setObjets] = useState<Set<Ligne['objet']>>(new Set());
  const [mois, setMois] = useState(1);
  const [don, setDon] = useState('');
  const [moyen, setMoyen] = useState<'especes' | 'cheque' | 'virement' | 'carte_bancaire'>('especes');
  const [reference, setReference] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [recu, setRecu] = useState<Recu | null>(null);
  const ageSenior = useAgeSenior();
  const [confirmeSenior, setConfirmeSenior] = useState(false);

  useEffect(() => {
    if (!ouverte) return;
    rechargerMembres(); // liste des membres à jour à chaque ouverture (inscrits du jour, cartes activées)
    setMembre(membreDepart); setSansCompte(false); setPayeur(''); setObjets(preRemplir(membreDepart));
    setMois(1); setDon(''); setMoyen('especes'); setReference(''); setErr(''); setRecu(null); setEnvoi(false);
  }, [ouverte, membreDepart, rechargerMembres]);

  const choisirMembre = (m: R) => { setMembre(m); setObjets(preRemplir(m)); setErr(''); };
  const basculer = (o: Ligne['objet']) => setObjets((s) => {
    const n = new Set(s);
    if (n.has(o)) n.delete(o); else {
      n.add(o);
      if (o === 'cotisation_mensuelle') n.delete('cotisation_senior');
      if (o === 'cotisation_senior') n.delete('cotisation_mensuelle');
    }
    return n;
  });

  const lignes: Ligne[] = [];
  if (!sansCompte && objets.has('carte')) lignes.push({ objet: 'carte', montant: 30 });
  if (!sansCompte && objets.has('cotisation_mensuelle')) for (let i = 0; i < mois; i++) lignes.push({ objet: 'cotisation_mensuelle', montant: 30 });
  if (!sansCompte && objets.has('cotisation_senior')) for (let i = 0; i < mois; i++) lignes.push({ objet: 'cotisation_senior', montant: 10 });
  const montantDon = Math.round(Number(String(don).replace(',', '.')) * 100) / 100;
  if ((sansCompte || objets.has('don')) && montantDon > 0) lignes.push({ objet: 'don', montant: montantDon });
  const total = lignes.reduce((s, l) => s + l.montant, 0);
  const cotis = objets.has('cotisation_mensuelle') || objets.has('cotisation_senior');
  // Cotisation senior pour un membre plus jeune que l'âge senior, ou sans date de naissance : confirmation demandée
  const seniorDouteux = !sansCompte && !!membre && objets.has('cotisation_senior') && !peutEtreSenior(membre.date_naissance, ageSenior);
  const ageMembre = ageDe(membre?.date_naissance);
  useEffect(() => { setConfirmeSenior(false); }, [membre?.id, seniorDouteux]);
  const pret = tresorerie && lignes.length > 0 && (sansCompte ? payeur.trim().length > 1 : !!membre) && (!seniorDouteux || confirmeSenior) && !envoi;

  const valider = async () => {
    if (!pret) return;
    setEnvoi(true); setErr('');
    const faits: Ligne[] = [];
    try {
      for (const l of lignes) {
        // Sans compte, la note porte le nom du donateur. La référence (n° de chèque, de transaction) a sa propre colonne.
        const ref = moyen !== 'especes' ? reference.trim() : '';
        const args = { p_profil: sansCompte ? null : membre!.id, p_objet: l.objet, p_montant: l.montant, p_moyen: moyen, p_note: sansCompte ? payeur.trim() : null };
        let { data, error } = await sb.rpc('encaisser', { ...args, p_reference: ref || null });
        // Base pas encore à jour (encaisser sans p_reference) : la référence passe dans la note
        if (error && (error.code === 'PGRST202' || /p_reference/.test(error.message ?? ''))) {
          ({ data, error } = await sb.rpc('encaisser', { ...args, p_note: args.p_note ?? (ref ? `Réf. ${ref}` : null) }));
        }
        if (error) throw error;
        faits.push({ ...l, numero: String(data) });
      }
    } catch (e) {
      setEnvoi(false);
      if (faits.length) {
        setRecu({ nom: sansCompte ? payeur.trim() : nomDe(membre), lignes: faits, moyen, le: new Date().toISOString(), telephone: membre?.telephone });
        setErr(`Attention : seuls ${faits.length} encaissement(s) sur ${lignes.length} ont été enregistrés. ${messageErreur(e)}`);
      } else setErr(messageErreur(e));
      rechargerMembres();
      return;
    }
    vibrer(60);
    setRecu({ nom: sansCompte ? payeur.trim() : nomDe(membre), lignes: faits, moyen, le: new Date().toISOString(), telephone: membre?.telephone, parSansCompte: sansCompte });
    setEnvoi(false);
    rechargerMembres();
  };

  if (recu && ouverte) return <EcranRecu recu={recu} avertissement={err} parQui={nomDe(moi)} fermer={fermer} />;

  const libelleMoyen = moyen === 'especes' ? 'en espèces' : moyen === 'cheque' ? 'par chèque' : moyen === 'carte_bancaire' ? 'par carte bancaire' : 'par virement';
  return (
    <Feuille titre={membre && !sansCompte ? `Encaisser pour ${nomDe(membre)}` : 'Encaisser'} ouverte={ouverte} fermer={fermer}
      pied={(membre || sansCompte) ? (
        <>
          <p className="erreur" role="alert">{err}</p>
          <button className="btn xl plein" disabled={!pret} onClick={valider}>
            {envoi ? 'Enregistrement…' : lignes.length ? `Encaisser ${eur(total)} ${libelleMoyen}` : 'Choisissez ce qui est payé'}
          </button>
        </>
      ) : null}>
      {!tresorerie && <p className="erreur">L’encaissement est réservé à la trésorerie et au gouvernement.</p>}
      {!membre && !sansCompte ? (
        <div className="ad-pile">
          <RechercheMembre choisir={choisirMembre} />
          <button type="button" className="lien" onClick={() => { setSansCompte(true); setObjets(new Set(['don'])); }}>
            Don d’une personne sans compte
          </button>
        </div>
      ) : (
        <div className="ad-pile">
          {membre && !sansCompte && (
            <div className="ad-qui">
              <span className="ad-init" aria-hidden="true">{initiales(membre)}</span>
              <div><b>{nomDe(membre)}</b><span>{membre.numero_membre} · {etatCarte(membre).libelle}{membre.formule_souhaitee ? ` · souhaite : ${FORMULES[membre.formule_souhaitee]}` : ''}</span></div>
              {!membreDepart && <button type="button" className="lien" onClick={() => setMembre(null)}>Changer</button>}
            </div>
          )}
          {sansCompte && (
            <label className="champ"><span>Nom de la personne qui donne</span>
              <input className="input" value={payeur} onChange={(e) => setPayeur(e.target.value)} placeholder="Prénom et nom" autoComplete="off" />
              <small>Un don n’ouvre aucun droit. Le reçu porte ce nom.</small>
            </label>
          )}
          {!sansCompte && (
            <fieldset className="ad-fs">
              <legend className="lab">Ce qui est payé</legend>
              <div className="tuiles petites">
                <button type="button" className="tuile" aria-pressed={objets.has('carte')} onClick={() => basculer('carte')}>
                  <b>Carte · 30 €</b><span>Pour l’année. Obligatoire pour les services.</span></button>
                <button type="button" className="tuile" aria-pressed={objets.has('cotisation_mensuelle')} onClick={() => basculer('cotisation_mensuelle')}>
                  <b>Mensuelle · 30 €</b><span>Par mois, facultative.</span></button>
                <button type="button" className="tuile" aria-pressed={objets.has('cotisation_senior')} onClick={() => basculer('cotisation_senior')}>
                  <b>Senior · 10 €</b><span>Par mois, à partir de {ageSenior} ans.</span></button>
                <button type="button" className="tuile" aria-pressed={objets.has('don')} onClick={() => basculer('don')}>
                  <b>Don</b><span>Montant libre.</span></button>
              </div>
            </fieldset>
          )}
          {seniorDouteux && (
            <div className="panneau ad-avert-senior" role="alert">
              <p style={{ margin: 0 }}><b>Attention :</b> {ageMembre === null
                ? `la date de naissance de ce membre n’est pas renseignée. La cotisation senior est réservée aux membres de ${ageSenior} ans et plus.`
                : `ce membre a ${ageMembre} ans. La cotisation senior est réservée aux membres de ${ageSenior} ans et plus.`}</p>
              <label className="coche"><input type="checkbox" checked={confirmeSenior} onChange={(e) => setConfirmeSenior(e.target.checked)} />
                <span>Je confirme la cotisation senior pour ce membre (cas vu avec le bureau).</span></label>
            </div>
          )}
          {cotis && !sansCompte && (
            <div className="ad-mois" role="group" aria-label="Nombre de mois">
              <span className="lab">Nombre de mois</span>
              <button type="button" className="btn o sm" aria-label="Un mois de moins" onClick={() => setMois((x) => Math.max(1, x - 1))}>−</button>
              <b aria-live="polite">{mois} mois</b>
              <button type="button" className="btn o sm" aria-label="Un mois de plus" onClick={() => setMois((x) => Math.min(12, x + 1))}>+</button>
            </div>
          )}
          {(sansCompte || objets.has('don')) && (
            <label className="champ"><span>Montant du don (€)</span>
              <input className="input" inputMode="decimal" value={don} onChange={(e) => setDon(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Par exemple 20" />
            </label>
          )}
          <fieldset className="ad-fs">
            <legend className="lab">Moyen de paiement</legend>
            <div className="puces">
              {(['especes', 'cheque', 'virement', 'carte_bancaire'] as const).map((k) => (
                <button key={k} type="button" className="puce-choix" aria-pressed={moyen === k} onClick={() => setMoyen(k)}>{libMoyen(k)}</button>
              ))}
            </div>
          </fieldset>
          {moyen !== 'especes' && (
            <label className="champ"><span>Référence (facultatif)</span>
              <input className="input" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} placeholder={moyen === 'cheque' ? 'N° du chèque' : 'N° de transaction'} autoComplete="off" />
              <small>Elle figure sur le reçu, pour retrouver le paiement sur le relevé.</small>
            </label>
          )}
          {lignes.length > 0 && (
            <ul className="ad-detail-total">
              {groupe(lignes).map(([o, n, m]) => <li key={o}><span>{OBJETS_PAIEMENT[o]}{n > 1 ? ` × ${n}` : ''}</span><b>{eur(m)}</b></li>)}
              <li className="total"><span>Total</span><b>{eur(total)}</b></li>
            </ul>
          )}
          {cotis && mois > 1 && <p className="small">Un reçu par mois est établi ({mois} reçus).</p>}
        </div>
      )}
    </Feuille>
  );
}

function groupe(lignes: Ligne[]): [string, number, number][] {
  const m = new Map<string, [number, number]>();
  for (const l of lignes) { const x = m.get(l.objet) ?? [0, 0]; m.set(l.objet, [x[0] + 1, x[1] + l.montant]); }
  return [...m.entries()].map(([o, [n, t]]) => [o, n, t]);
}

export function EcranRecu({ recu, avertissement, parQui, fermer }: { recu: Recu; avertissement?: string; parQui: string; fermer: () => void }) {
  const [copie, setCopie] = useState(false);
  const total = recu.lignes.reduce((s, l) => s + l.montant, 0);
  const numeros = recu.lignes.map((l) => l.numero).filter(Boolean) as string[];
  const texte = `Diémé Kunda — reçu ${numeros.join(', ')}\n${recu.nom}\n${groupe(recu.lignes).map(([o, n, m]) => `${OBJETS_PAIEMENT[o]}${n > 1 ? ` × ${n}` : ''} : ${eur(m)}`).join('\n')}\nTotal : ${eur(total)} (${libMoyen(recu.moyen)})\nLe ${fmtDate(recu.le, { dateStyle: 'long', timeStyle: 'short' })}. Merci !`;
  const sms = recu.telephone ? `sms:${recu.telephone.replace(/\s/g, '')}?&body=${encodeURIComponent(texte)}` : null;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, [fermer]);
  return (
    <div className="recu-fond" role="dialog" aria-modal="true" aria-label="Reçu">
      <div className="recu">
        <div className="recu-coche" aria-hidden="true"><Ico n="ok" taille={44} /></div>
        <p className="lab">Reçu</p>
        <p className="recu-num">{numeros.length === 1 ? numeros[0] : `${numeros[0]} … ${numeros[numeros.length - 1]}`}</p>
        <p className="recu-montant">{eur(total)}</p>
        <p className="recu-nom">{recu.nom}</p>
        <ul className="ad-detail-total">
          {groupe(recu.lignes).map(([o, n, m]) => <li key={o}><span>{OBJETS_PAIEMENT[o]}{n > 1 ? ` × ${n}` : ''}</span><b>{eur(m)}</b></li>)}
          <li><span>Moyen</span><b>{libMoyen(recu.moyen)}</b></li>
          <li><span>Encaissé par</span><b>{parQui}</b></li>
          <li><span>Le</span><b>{fmtDate(recu.le, { dateStyle: 'medium', timeStyle: 'short' })}</b></li>
        </ul>
        {numeros.length > 1 && <p className="small">Reçus : {numeros.join(', ')}</p>}
        {avertissement && <p className="erreur" role="alert">{avertissement}</p>}
        <p className="small">Montrez ce reçu au membre. Il le retrouve aussi dans son espace.</p>
        <div className="recu-actions">
          <button className="btn o sm" onClick={async () => setCopie(await copier(texte))}>{copie ? 'Texte copié' : 'Copier le reçu'}</button>
          {sms && <a className="btn o sm" href={sms}>Envoyer par SMS</a>}
          <button className="btn o sm" onClick={() => window.print()}>Imprimer</button>
          <button className="btn xl plein" onClick={fermer}>Terminé</button>
        </div>
      </div>
    </div>
  );
}
