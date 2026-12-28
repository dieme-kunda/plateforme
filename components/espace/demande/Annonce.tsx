'use client';
// Les bonnes nouvelles, côté famille (maquettes 11 et 12) : à chaque étape importante, une case « Annoncer cette bonne nouvelle
// aux membres », JAMAIS cochée d'avance. La famille choisit « Prénoms seulement » ou « Prénoms et village », voit l'aperçu de
// l'annonce (Actualités) et de l'événement (Agenda), puis valide : « J'ai relu : l'annoncer ». La direction du pôle ou la
// Communication publie. Membres connectés seulement, jamais le site public ; ni téléphone, ni adresse exacte.
// FormAnnonce et ApercuAnnonce servent aussi à l'équipe (components/bo/annonces/AnnoncesBo.tsx).
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { demanderAnnonce, preparerAnnonce, retirerAnnonce, validerAnnonce, messageBase } from '@/lib/bo/api';
import type { BonneNouvelle, Demarche, EspaceDemande, EtatAnnonce, PreparationAnnonce } from '@/lib/bo/types';
import { BONNES_NOUVELLES, BOUTONS, ETATS_ANNONCE, NIVEAUX_ANNONCE } from '@/lib/bo/lexique';
import { I, JourAgenda, jourMots } from './commun';

export type AnnonceEspace = EspaceDemande['annonces'][number];
type Niveau = 'prenoms' | 'prenoms_village';
/** Les natures qui ont une date (et donc un événement dans l'Agenda). */
const AVEC_DATE: BonneNouvelle[] = ['date_mariage', 'mariage', 'naissance', 'bapteme'];

/** L'aperçu, tel que les membres le verront : la carte des Actualités, puis l'événement de l'Agenda (s'il y a une date). */
export function ApercuAnnonce({ titre, texte, date, heure, lieu }: { titre?: string | null; texte?: string | null; date?: string | null; heure?: string | null; lieu?: string | null }) {
  if (!texte) return null;
  return (
    <div className="ed-form" aria-label="Aperçu de l’annonce">
      <p className="ed-lab">Aperçu dans les Actualités</p>
      <div className="ed-actu">
        <div className="ed-actu-visuel"><span className="ed-mono" aria-hidden="true">DK</span><b>Une bonne nouvelle</b></div>
        <div className="ed-actu-corps">{titre && <h3>{titre}</h3>}<p>{texte}</p></div>
      </div>
      {date && (<>
        <p className="ed-lab">Aperçu dans l’Agenda</p>
        <div className="ed-agenda">
          <JourAgenda date={date} />
          <div>
            <div className="ed-t">{titre}</div>
            <div className="ed-d">{[lieu, heure ? `à partir de ${heure}` : 'à partir de 15 h'].filter(Boolean).join(', ')}</div>
            <div className="ed-d">{jourMots(date, true)}</div>
            <div className="ed-faux" aria-hidden="true"><span>Je serai présent</span><span>Ajouter à mon agenda</span></div>
          </div>
        </div>
      </>)}
    </div>
  );
}

/** Préparer le texte : prénoms, ce qu'on dit, le village, la date, l'heure, le lieu large. Le texte vient d'un gabarit (aucune IA). */
export function FormAnnonce({ id, nature, actuelle, fini, annuler, equipe }: {
  id: string; nature: BonneNouvelle; fini: () => void; annuler?: () => void; equipe?: boolean;
  actuelle?: { niveau?: string | null; date_evenement?: string | null; heure?: string | null; lieu_large?: string | null; texte?: string | null };
}) {
  const sb = createClient();
  const [niveau, setNiveau] = useState<Niveau>((actuelle?.niveau as Niveau) ?? 'prenoms');
  const [prenoms, setPrenoms] = useState('');
  const [village, setVillage] = useState('');
  const [date, setDate] = useState(actuelle?.date_evenement ?? '');
  const [heure, setHeure] = useState(actuelle?.heure ?? '');
  const [lieu, setLieu] = useState(actuelle?.lieu_large ?? '');
  const [texte, setTexte] = useState(actuelle?.texte ?? '');
  const [texteTouche, setTexteTouche] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const avecDate = AVEC_DATE.includes(nature);
  const deja = !!actuelle?.texte;
  const envoyer = async () => {
    setEnvoi(true); setErr('');
    const p: PreparationAnnonce = { niveau };
    if (prenoms.trim()) p.prenoms = prenoms.trim();
    if (niveau === 'prenoms_village' && village.trim()) p.village = village.trim();
    if (avecDate && date) p.date_evenement = date;
    if (avecDate && heure.trim()) p.heure = heure.trim();
    if (avecDate && lieu.trim()) p.lieu_large = lieu.trim();
    if (texteTouche && texte.trim()) p.texte = texte.trim();
    const { error } = await preparerAnnonce(sb, id, p);
    setEnvoi(false);
    if (error) { setErr(messageBase(error)); return; }
    fini();
  };
  return (
    <div className="ed-form">
      <div>
        <p className="ed-lab" id={`ed-niv-${id}`}>Ce qu’on dit</p>
        <div className="ed-pilules" role="group" aria-labelledby={`ed-niv-${id}`} style={{ marginTop: 6 }}>
          {(Object.keys(NIVEAUX_ANNONCE) as Niveau[]).map((n) => (
            <button key={n} type="button" className="ed-pil" aria-pressed={niveau === n} onClick={() => setNiveau(n)}>{niveau === n && <I n="coche" />}{NIVEAUX_ANNONCE[n]}</button>))}
        </div>
      </div>
      <div className="ed-deux">
        <label>Les prénoms à annoncer <small>{deja ? 'Laissez vide pour garder ceux d’avant.' : 'Par exemple : Moussa et Fatoumata'}</small>
          <input className="ed-champ" value={prenoms} maxLength={120} onChange={(e) => setPrenoms(e.target.value)} autoComplete="off" /></label>
        {niveau === 'prenoms_village' && (
          <label>Le village <small>Par exemple : Thionck-Essyl</small>
            <input className="ed-champ" value={village} maxLength={80} onChange={(e) => setVillage(e.target.value)} autoComplete="off" /></label>)}
      </div>
      {avecDate && (
        <div className="ed-deux">
          <label>La date <small>Si elle est fixée.</small>
            <input className="ed-champ" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label>L’heure <small>Par exemple : 15 h</small>
            <input className="ed-champ" value={heure} maxLength={20} onChange={(e) => setHeure(e.target.value)} /></label>
          <label style={{ gridColumn: '1 / -1' }}>La ville ou le département <small>Jamais l’adresse : la famille donne le lieu exact à ceux qui viennent.</small>
            <input className="ed-champ" value={lieu} maxLength={80} onChange={(e) => setLieu(e.target.value)} placeholder="Seine-Saint-Denis" /></label>
        </div>)}
      {deja && (
        <label>Le texte <small>Vous pouvez le changer. Ni téléphone, ni adresse.</small>
          <textarea className="ed-champ" value={texte} maxLength={600} onChange={(e) => { setTexte(e.target.value); setTexteTouche(true); }} /></label>)}
      {err && <p className="ed-erreur" role="alert">{err}</p>}
      <div className="ed-pilules">
        <button type="button" className="ed-btn petit" disabled={envoi} onClick={envoyer}>{envoi ? 'Un instant…' : deja ? 'Mettre à jour l’aperçu' : 'Voir l’aperçu'}</button>
        {annuler && <button type="button" className="ed-btn contour petit" disabled={envoi} onClick={annuler}>Annuler</button>}
      </div>
      {equipe && <p className="ed-meta">La famille relit ensuite le texte dans son espace : c’est elle qui valide.</p>}
    </div>
  );
}

/** Un moment à annoncer (une étape qui porte une bonne nouvelle) : la case, puis la préparation et l'aperçu. */
function Moment({ demande, d, a, recharger }: { demande: string; d: Demarche & { bonne_nouvelle: BonneNouvelle }; a?: AnnonceEspace; recharger: () => Promise<void> }) {
  const sb = createClient();
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [edition, setEdition] = useState(false);
  const [retrait, setRetrait] = useState(false);
  const etat: EtatAnnonce | null = a && a.etat !== 'retiree' ? a.etat : null;
  const coche = !!etat;
  const basculer = async () => {
    setErr('');
    if (coche) { if (etat === 'publiee' || etat === 'validee') { setRetrait(true); return; } await retirer(); return; }
    setEnvoi(true);
    const { error } = await demanderAnnonce(sb, demande, d.bonne_nouvelle, d.id);
    if (error) setErr(messageBase(error)); else { setEdition(true); await recharger(); }
    setEnvoi(false);
  };
  const retirer = async () => {
    if (!a) return;
    setEnvoi(true); setErr('');
    const { error } = await retirerAnnonce(sb, a.id);
    if (error) setErr(messageBase(error)); else { setRetrait(false); setEdition(false); await recharger(); }
    setEnvoi(false);
  };
  const valider = async () => {
    if (!a) return;
    setEnvoi(true); setErr('');
    const { error } = await validerAnnonce(sb, a.id);
    if (error) setErr(messageBase(error)); else await recharger();
    setEnvoi(false);
  };
  const idCase = `ed-an-${d.id}`;
  const sous = !etat ? 'Pas annoncé' : etat === 'publiee' && a?.publiee_le ? `Annoncé aux membres le ${jourMots(a.publiee_le)}` : ETATS_ANNONCE[etat];
  const libelle = BONNES_NOUVELLES[d.bonne_nouvelle] ?? d.libelle;
  return (
    <div className="ed-mom">
      <span className="ed-mom-case">
        <input id={idCase} type="checkbox" checked={coche} disabled={envoi} onChange={basculer} aria-describedby={`${idCase}-s`} />
        <span aria-hidden="true">{coche && <I n="coche" />}</span>
      </span>
      <div style={{ minWidth: 0 }}>
        <label className="ed-mom-t" htmlFor={idCase}>
          {libelle}<span className="bo-sr"> : {BOUTONS.annoncer}</span>
          <small id={`${idCase}-s`}>{sous}</small>
        </label>
        {err && <p className="ed-erreur" role="alert">{err}</p>}
        {retrait && (
          <div className="ed-mom-corps">
            <p className="ed-info"><I n="alerte" /><span>L’annonce {etat === 'publiee' ? 'et l’événement disparaîtront' : 'ne partira pas'} pour les membres. Vous pourrez la refaire plus tard.</span></p>
            <div className="ed-pilules">
              <button type="button" className="ed-btn petit" disabled={envoi} onClick={retirer}>Oui, retirer l’annonce</button>
              <button type="button" className="ed-btn contour petit" disabled={envoi} onClick={() => setRetrait(false)}>Non, la garder</button>
            </div>
          </div>)}
        {etat && a && !retrait && (
          <div className="ed-mom-corps">
            {(etat === 'demandee' || edition) && etat !== 'publiee' && etat !== 'validee' ? (
              <FormAnnonce id={a.id} nature={d.bonne_nouvelle} actuelle={a} fini={async () => { setEdition(false); await recharger(); }}
                annuler={etat === 'a_relire' ? () => setEdition(false) : undefined} />
            ) : (<>
              {a.niveau && <p className="ed-meta">Ce qu’on dit : {NIVEAUX_ANNONCE[a.niveau]}.</p>}
              <ApercuAnnonce titre={a.titre} texte={a.texte} date={a.date_evenement} heure={a.heure} lieu={a.lieu_large} />
              {etat === 'a_relire' && (
                <div className="ed-form">
                  <button type="button" className="ed-btn contour large" disabled={envoi} onClick={valider}><I n="coche" />J’ai relu : l’annoncer</button>
                  <button type="button" className="ed-lien" style={{ justifySelf: 'center' }} onClick={() => setEdition(true)}>Modifier le texte</button>
                </div>)}
              {etat === 'validee' && <p className="ed-ok"><I n="coche" /><span>Vous avez relu le texte. La maison l’annonce aux membres très bientôt.</span></p>}
              {etat === 'publiee' && <p className="ed-ok"><I n="coche" /><span>C’est annoncé. Les membres le voient dans les Actualités{a.date_evenement ? ' et dans l’Agenda' : ''}.</span></p>}
            </>)}
          </div>)}
      </div>
    </div>
  );
}

/** La section « Annoncer aux membres » : un moment par étape qui porte une bonne nouvelle. */
export default function SectionAnnonces({ demande, demarches, annonces, mineur, recharger }: {
  demande: string; demarches: Demarche[]; annonces: AnnonceEspace[]; mineur?: boolean; recharger: () => Promise<void>;
}) {
  const moments = demarches.filter((d): d is Demarche & { bonne_nouvelle: BonneNouvelle } => !!d.bonne_nouvelle)
    .filter((d, i, l) => l.findIndex((x) => x.bonne_nouvelle === d.bonne_nouvelle) === i);
  if (!moments.length) return null;
  return (
    <section className="ed-sec" aria-labelledby="ed-annoncer">
      <div>
        <h2 className="ed-h" id="ed-annoncer">Annoncer aux membres</h2>
        <p className="ed-chapo">Pour chaque grand moment, une case « {BOUTONS.annoncer} ». Rien n’est coché d’avance. Rien ne part sans vous.</p>
      </div>
      <div className="ed-annonces">
        {mineur
          ? <p className="ed-meta" style={{ paddingTop: 12 }}>Un adulte de votre famille peut annoncer ces bonnes nouvelles aux membres, depuis son espace.</p>
          : moments.map((d) => <Moment key={d.id} demande={demande} d={d} a={annonces.find((x) => x.nature === d.bonne_nouvelle)} recharger={recharger} />)}
        <p className="ed-regle"><I n="cadenas" /><span>Seulement pour les membres connectés, jamais sur le site public. Ni téléphone, ni adresse exacte, ni photo sans votre accord.</span></p>
      </div>
    </section>
  );
}
