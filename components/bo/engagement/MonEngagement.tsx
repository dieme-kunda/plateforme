'use client';
// « Mon engagement » (maquette 13), ouvert par #engagement (menu de la personne, carte « Vous avez donné » de Ma journée).
// #engagement/AAAA-MM ouvre un autre mois. Chacun ne voit que ce qu'il a donné : pas de classement entre bénévoles.
// Tout vient de mon_engagement() : temps du mois et de l'exercice, valeur au SMIC du jour de chaque heure, compteurs,
// pointage, frais. On ajoute des heures (bureau, permanence, forum, autre) à faire valider, on déclare un frais, on
// télécharge son attestation. Sans le socle en base (fonctionManquante), l'écran reste « bientôt ».
import { useCallback, useEffect, useId, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { monEngagement, ajouterHeures, retirerHeures, attestationBenevolat, joindreJustificatif, fonctionManquante, messageBase } from '@/lib/bo/api';
import { NATURES_TEMPS, NATURES_A_AJOUTER, DUREES_POINTAGE, MESSAGES, heures } from '@/lib/bo/lexique';
import type { MonEngagement as Donnees, NatureTemps } from '@/lib/bo/types';
import { Avatar, Bientot, Icone, useBandeau } from '@/components/bo/commun';
import FeuilleFrais, { deposerTicket } from './FeuilleFrais';
import { StatutHeure, StatutFraisP } from './Statut';
import { pageAttestation } from './documents';
import {
  aujourdhui, debutMois, autreMois, jourLong, nomMois, moisAnnee, deMois, eurosRonds, eurosCentimes, ouvrirDocument, ecrireDocument, fermerDocument,
} from './outils';
import { useAdmin } from '@/components/admin/outils';
import './engagement.css';

export const ACCROCHE = false;

const AIDE_VALIDATION: Partial<Record<NatureTemps, string>> = {
  bureau: 'Le temps du bureau est validé par la trésorerie ou la présidence.',
  forum: 'Le temps du forum est validé par la trésorerie ou la présidence.',
  cours: 'Les séances dont vous faites l’appel s’ajoutent toutes seules ici. Ajoutez seulement la préparation.',
};

/** bo2 : joindre le ticket à un frais déjà déclaré (photo ou PDF ; la trésorerie est prévenue). */
function JoindreTicket({ frais, le, libelle, fait }: { frais: string; le: string; libelle: string; fait: (texte: string) => void }) {
  const sb = createClient();
  const champ = useId();
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const choisir = async (f: File | undefined) => {
    if (!f) return;
    setErr(''); setEnvoi(true);
    try {
      const chemin = await deposerTicket(sb, f, le);
      const { error } = await joindreJustificatif(sb, frais, chemin);
      if (error) { setErr(fonctionManquante(error) ? 'Remettez le ticket à la trésorerie.' : messageBase(error)); return; }
      fait('Ticket joint. La trésorerie est prévenue.');
    } catch (e) { setErr((e as Error).message); } finally { setEnvoi(false); }
  };
  return (
    <span className="eg-joindre">
      <input id={champ} type="file" accept="image/*,application/pdf" capture="environment" className="bo-sr"
        onChange={(e) => { void choisir(e.target.files?.[0]); e.target.value = ''; }} disabled={envoi} />
      <label htmlFor={champ} className="bo-btn petit contour"><Icone n="photo" />{envoi ? 'Envoi…' : 'Joindre le ticket'}<span className="bo-sr"> : {libelle}</span></label>
      {err && <span className="cg-erreur" role="alert">{err}</span>}
    </span>
  );
}

export default function MonEngagement({ param }: { param?: string }) {
  const sb = createClient();
  const { montrer } = useBandeau();
  const id = useId();
  const ceMois = debutMois(aujourdhui());
  const [mois, setMois] = useState<string>(() => (/^\d{4}-\d{2}$/.test(param ?? '') && `${param}-01` <= ceMois ? `${param}-01` : ceMois));
  const [d, setD] = useState<Donnees | null>(null);
  const { moi } = useAdmin();
  const intervenant = !!(moi as { intervenant?: boolean } | null)?.intervenant;
  // activites : la phrase juste (le responsable du pôle, sinon la trésorerie ou la présidence)
  const [quiValide, setQuiValide] = useState('');
  useEffect(() => {
    sb.rpc('qui_valide_mes_heures').then(({ data, error }) => { if (!error && typeof data === 'string') setQuiValide(data); }, () => undefined);
  }, [sb]);
  const [etat, setEtat] = useState<'charge' | 'ok' | 'absent' | 'erreur'>('charge');
  const [erreur, setErreur] = useState('');
  const [frais, setFrais] = useState(false);
  const [doc, setDoc] = useState('');

  // ajout d'heures
  const [nature, setNature] = useState<NatureTemps | null>(null);
  const [duree, setDuree] = useState<number | null>(null);
  const [autreDate, setAutreDate] = useState(false);
  const [le, setLe] = useState(aujourdhui());
  const [libelle, setLibelle] = useState('');
  const [ajout, setAjout] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async (m: string) => {
    const { data, error } = await monEngagement(sb, m === ceMois ? undefined : m);
    if (fonctionManquante(error)) { setEtat('absent'); return; }
    if (error || !data) { setErreur(messageBase(error)); setEtat('erreur'); return; }
    setD(data); setEtat('ok');
  }, [sb, ceMois]);

  useEffect(() => { charger(mois); }, [charger, mois]);

  const changerMois = (n: number) => {
    const m = autreMois(mois, n);
    if (m > ceMois) return;
    setMois(m);
    history.replaceState(null, '', m === ceMois ? '#engagement' : `#engagement/${m.slice(0, 7)}`);
  };

  async function ajouterAuPointage() {
    if (!nature || !duree) { setAjout('Choisissez ce que vous avez fait, puis combien de temps.'); return; }
    setAjout(''); setEnvoi(true);
    const { data: nouveau, error } = await ajouterHeures(sb, nature, duree, autreDate ? le : undefined, nature === 'autre' ? libelle.trim() || undefined : undefined);
    setEnvoi(false);
    if (error) { setAjout(messageBase(error)); return; }
    const texte = `Ajouté : ${heures(duree)}, ${NATURES_TEMPS[nature].toLowerCase()}. À valider.`;
    setNature(null); setDuree(null); setLibelle(''); setAutreDate(false); setLe(aujourdhui());
    await charger(mois);
    montrer(texte, nouveau ? async () => {
      const { error: e } = await retirerHeures(sb, nouveau);
      if (e) montrer(messageBase(e)); else await charger(mois);
    } : undefined);
  }

  async function retirer(ligne: string) {
    const { error } = await retirerHeures(sb, ligne);
    if (error) { montrer(messageBase(error)); return; }
    await charger(mois);
    montrer('Heures retirées de votre pointage.');
  }

  async function attestation() {
    setDoc('');
    const f = ouvrirDocument();
    const { data, error } = await attestationBenevolat(sb);
    if (error || !data) { fermerDocument(f); setDoc(messageBase(error, 'L’attestation n’a pas pu être préparée. Réessayez.')); return; }
    ecrireDocument(f, `Attestation de bénévolat, ${data.nom}`, pageAttestation(data));
  }

  if (etat === 'absent') return <div className="ad-page"><h1 className="bo-sr">Mon engagement</h1><Bientot titre="Mon engagement" texte="Votre temps donné, vos frais et votre attestation arrivent bientôt ici." /></div>;
  if (etat === 'charge' && !d) return <div className="ad-page"><h1 className="eg-h1">Mon engagement</h1><p className="bo-meta" role="status">Chargement de ce que vous avez donné…</p></div>;
  if (etat === 'erreur' && !d) return (
    <div className="ad-page"><h1 className="eg-h1">Mon engagement</h1>
      <p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{erreur}</p>
      <button type="button" className="bo-btn contour" onClick={() => { setEtat('charge'); charger(mois); }}>Réessayer</button></div>);
  if (!d) return null;

  const estCeMois = mois === ceMois;
  const debutEx = d.exercice.debut;
  const pointes = d.pointage;
  const enAttente = pointes.filter((p) => p.statut === 'a_valider').reduce((s, p) => s + p.minutes, 0);
  const autoAValider = pointes.some((p) => p.source === 'auto' && p.statut === 'a_valider');
  const prenom = d.prenom ?? '';

  return (
    <div className="ad-page eg">
      <header className="eg-tete">
        <h1 className="eg-h1">Mon engagement</h1>
        <div className="eg-qui"><Avatar prenom={prenom} taille="m" /><div><b>{prenom || 'Vous'}</b>{d.role && <span className="eg-role">{d.role}</span>}<span className="bo-meta">Ce que vous avez donné à la maison depuis {moisAnnee(d.compteurs.depuis || debutEx)}.</span></div></div>
      </header>

      <div className="eg-grille">
        <div className="eg-col">
          <section className="eg-heros" aria-labelledby={`${id}-heros`}>
            <h2 id={`${id}-heros`} className="bo-sr">Le temps donné</h2>
            <div className="eg-deux">
              <div><p className="eg-lab">{estCeMois ? 'Ce mois-ci' : `En ${nomMois(mois)}`}</p><b>{heures(d.mois.minutes)}</b>
                {d.mois.valeur > 0 && <p className="eg-val">soit environ {eurosRonds(d.mois.valeur)} de temps offert</p>}</div>
              <div><p className="eg-lab">Cette année d’exercice</p><b>{heures(d.exercice.minutes)}</b>
                <p className="eg-val">depuis {moisAnnee(debutEx)}{d.exercice.valeur > 0 ? `, environ ${eurosRonds(d.exercice.valeur)} de temps offert` : ''}</p></div>
            </div>
            <p className="eg-compte"><Icone n="coche" taille={20} /><span>{MESSAGES.valorisation(d.taux)}</span></p>
          </section>

          <div className="eg-trois">
            <div><b>{d.compteurs.familles}</b><span>{d.compteurs.familles > 1 ? 'familles aidées' : 'famille aidée'}</span></div>
            <div><b>{d.compteurs.appels}</b><span>{d.compteurs.appels > 1 ? 'appels' : 'appel'}</span></div>
            <div><b>{d.compteurs.points_suivi}</b><span>{d.compteurs.points_suivi > 1 ? 'points de suivi' : 'point de suivi'}</span></div>
          </div>
          <p className="bo-meta eg-depuis">Depuis {moisAnnee(d.compteurs.depuis || debutEx)}. Compté tout seul, à chaque geste noté.</p>

          <section className="eg-sec" aria-labelledby={`${id}-pt`}>
            <div className="eg-sec-tete">
              <h2 id={`${id}-pt`}>Mon pointage</h2>
              <div className="eg-mois" role="group" aria-label="Changer de mois">
                <button type="button" className="eg-fleche" onClick={() => changerMois(-1)} disabled={autreMois(mois, -1) < debutMois('2026-10-04')}
                  aria-label={`Mois précédent : ${moisAnnee(autreMois(mois, -1))}`}><Icone n="retour" /></button>
                <span aria-live="polite">{nomMois(mois, mois.slice(0, 4) !== ceMois.slice(0, 4))}</span>
                <button type="button" className="eg-fleche" onClick={() => changerMois(1)} disabled={estCeMois}
                  aria-label={estCeMois ? 'Mois suivant (pas encore)' : `Mois suivant : ${moisAnnee(autreMois(mois, 1))}`}><Icone n="chevron" /></button>
              </div>
            </div>
            <div className="eg-liste">
              {pointes.length === 0 && <p className="eg-vide">Rien de noté en {nomMois(mois)} pour l’instant. Chaque point de suivi, chaque réponse écrite s’ajoute ici tout seul.</p>}
              {pointes.map((p, i) => (
                <div className="eg-pt" key={p.id ?? `${p.nature}-${p.libelle}-${p.statut}-${i}`}>
                  <span className="t">{p.libelle || NATURES_TEMPS[p.nature]}</span>
                  <b>{heures(p.minutes)}</b>
                  <span className="d">{p.source === 'auto'
                    ? `${(p.lignes ?? 1) > 1 ? `${p.lignes} fois, jusqu’au ` : ''}${jourLong(p.le)}, noté tout seul`
                    : `${jourLong(p.le)}, ajouté par vous`}</span>
                  <span className="etq"><StatutHeure s={p.statut} /></span>
                  {p.source === 'manuel' && p.statut === 'a_valider' && p.id &&
                    <button type="button" className="bo-lien eg-retirer" onClick={() => retirer(p.id!)}>Retirer<span className="bo-sr"> {p.libelle}, {heures(p.minutes)}</span></button>}
                </div>))}
              <div className="eg-total"><span>Total compté {deMois(mois)}</span><span>{heures(d.mois.minutes)}</span></div>
              {enAttente > 0 && <p className="bo-meta eg-attente">Et {heures(enAttente)} en attente de validation.</p>}
              {autoAValider && <p className="bo-meta eg-attente">{MESSAGES.heures_a_valider}</p>}
            </div>

            {estCeMois && (
              <div className="eg-ajout">
                <fieldset>
                  <legend className="eg-ajout-lab">Ajouter des heures</legend>
                  <div className="cg-pilules">
                    {NATURES_A_AJOUTER.map((n) => (
                      <button key={n} type="button" className="cg-pil" aria-pressed={nature === n} onClick={() => setNature(n)}>
                        {nature === n && <Icone n="coche" taille={18} />}{NATURES_TEMPS[n]}
                      </button>))}
                  </div>
                </fieldset>
                {nature === 'autre' && (
                  <label className="cg-champ eg-libelle" htmlFor={`${id}-lib`}>
                    <span className="eg-ajout-lab">En quelques mots</span>
                    <input id={`${id}-lib`} maxLength={120} placeholder="Préparation de la sortie des jeunes" value={libelle} onChange={(e) => setLibelle(e.target.value)} />
                  </label>)}
                <fieldset>
                  <legend className="eg-ajout-lab">Combien de temps</legend>
                  <div className="cg-pilules">
                    {DUREES_POINTAGE.map(([m, mot]) => (
                      <button key={m} type="button" className="cg-pil" aria-pressed={duree === m} onClick={() => setDuree(m)}>
                        {duree === m && <Icone n="coche" taille={18} />}{mot}
                      </button>))}
                  </div>
                </fieldset>
                <div className="eg-quand">
                  {autreDate
                    ? <label className="cg-champ" htmlFor={`${id}-le`}><span className="eg-ajout-lab">Le</span>
                        <input id={`${id}-le`} type="date" value={le} max={aujourdhui()} min="2026-10-04" onChange={(e) => setLe(e.target.value || aujourdhui())} /></label>
                    : <p className="bo-meta">Aujourd’hui, {jourLong(aujourdhui())}. <button type="button" className="bo-lien" onClick={() => setAutreDate(true)}>Une autre date</button></p>}
                </div>
                {ajout && <p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{ajout}</p>}
                <button type="button" className="bo-btn large" onClick={ajouterAuPointage} disabled={envoi}><Icone n="plus" />{envoi ? 'Ajout…' : 'Ajouter au pointage'}</button>
                <p className="cg-prive"><Icone n="coche" taille={18} /><span>{[nature && AIDE_VALIDATION[nature], quiValide || 'Le référent de votre pôle, ou la trésorerie, valide en un geste.'].filter(Boolean).join(' ')}</span></p>
              </div>)}
          </section>
        </div>

        <div className="eg-col">
          <section className="eg-sec" aria-labelledby={`${id}-fr`}>
            <div className="eg-sec-tete"><h2 id={`${id}-fr`}>Mes frais avancés</h2></div>
            <div className="eg-liste">
              {d.frais.length === 0 && <p className="eg-vide">Aucun frais déclaré cette année. Si vous payez quelque chose pour la maison, gardez le ticket et déclarez-le ici.</p>}
              {d.frais.map((f) => (
                <div className="eg-pt" key={f.id}>
                  <span className="t">{f.libelle}</span>
                  <b>{eurosCentimes(f.montant)}</b>
                  <span className="d">{f.statut === 'rembourse' && f.rembourse_le ? `remboursé le ${jourLong(f.rembourse_le)}`
                    : `${jourLong(f.le)}, ${f.justificatif ? 'ticket joint' : 'sans ticket'}`}
                    {f.statut === 'ticket_demande' && <><br />La trésorerie demande le ticket.</>}
                    {f.statut === 'refuse' && f.motif && <><br />{f.motif}</>}</span>
                  <span className="etq"><StatutFraisP s={f.statut} /></span>
                  {!f.justificatif && f.statut !== 'rembourse' && f.statut !== 'refuse' && (
                    <JoindreTicket frais={f.id} le={f.le} libelle={f.libelle} fait={(texte) => { montrer(texte); charger(mois); }} />)}
                </div>))}
              {d.frais.length > 0 && <div className="eg-doit"><span>Ce que la maison vous doit</span><b>{eurosCentimes(d.du)}</b></div>}
            </div>
            <button type="button" className="bo-btn contour large eg-declarer" onClick={() => setFrais(true)}><Icone n="photo" />Déclarer un frais</button>
            <p className="cg-prive"><Icone n="cadenas" taille={18} /><span>Une photo du ticket suffit. Seuls vous et la trésorerie voyez ces montants.</span></p>
          </section>

          <section className="eg-sec" aria-labelledby={`${id}-at`}>
            <div className="eg-sec-tete"><h2 id={`${id}-at`}>Mon attestation</h2></div>
            <div className="eg-attest">
              <span className="ic" aria-hidden="true"><Icone n="doc" /></span>
              {intervenant
                ? <div><b>Attestation de vos heures bénévoles</b><p className="bo-meta">Seulement le temps donné sans être payé. Si vos séances sont rémunérées (contrat d’intervention), elles n’y figurent pas : la trésorerie tient leur relevé.</p></div>
                : <div><b>Attestation de bénévolat</b><p className="bo-meta">Vos heures, vos missions et la période, signée par la présidence.</p></div>}
              <button type="button" className="bo-btn large" onClick={attestation}><Icone n="doc" />Télécharger le PDF</button>
            </div>
            {doc && <p className="cg-erreur" role="alert"><Icone n="alerte" taille={20} />{doc}</p>}
          </section>

          <div className="eg-merci">
            <p className="q">Merci{prenom ? `, ${prenom}` : ''}. Chaque heure compte. Si chacun donne un peu, personne ne s’épuise.</p>
            <p className="bo-meta">La maison. Ici, pas de classement entre bénévoles : chacun voit seulement ce qu’il a donné. {MESSAGES.pas_de_recu}</p>
          </div>
        </div>
      </div>

      <FeuilleFrais ouverte={frais} fermer={() => setFrais(false)} fait={(t) => { montrer(t); charger(mois); }} />
    </div>
  );
}
