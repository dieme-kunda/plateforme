'use client';
/** Feuilles et blocs partagés de l'espace : menu « Toutes les rubriques », feuille d'un service sans carte, bloc d'urgence. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { POLES } from '@/lib/donnees';
import { type Aller, GROUPES, MOTIFS, Picto, pictoService, type R, URGENCE, URGENCE_TEL } from './base';
import { CommentPayer } from './Paiements';
import { avisCarte, useEtatCarte } from '@/lib/carte';

/* ---------------------------------------------------------------- Feuille « Toutes les rubriques » */
export function Feuille({ onglet, aller, fermer, gouv, backOffice, sortir }: { onglet: string; aller: Aller; fermer: () => void; gouv: boolean; backOffice: boolean; sortir: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    const avant = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = avant; };
  }, [fermer]);
  return (
    <>
      <div className="es-voile" onClick={fermer} />
      <div className="es-feuille" role="dialog" aria-modal="true" aria-label="Toutes les rubriques" ref={ref}>
        <div className="poignee" />
        <div className="es-feuille-tete"><h2>Mon espace</h2><button className="es-fermer" onClick={fermer} aria-label="Fermer">×</button></div>
        <ul>
          <li><a href="/carte"><Picto n="qr" /><span>Présenter ma carte<small>En plein écran, même sans réseau</small></span></a></li>
          {GROUPES.map((g) => (
            <li key={g.k}><button aria-current={onglet === g.k ? 'page' : undefined} onClick={() => aller(g.k)}>
              <Picto n={g.k} /><span>{g.l}<small>{g.d}</small></span></button></li>))}
          <li><a href="/"><Picto n="accueil" /><span>Le site de la maison<small>Ce que voient les visiteurs : les pôles, le forum, l’agenda</small></span></a></li>
          {backOffice && <li><a href="/admin"><Picto n="fiche" /><span>Espace équipe<small>{gouv ? 'Espace du gouvernement' : 'Mon pôle, l’accueil des événements'}</small></span></a></li>}
        </ul>
        <a className="es-urgence compact" href={URGENCE_TEL} style={{ textDecoration: 'none', color: 'inherit', display: 'block', marginBottom: 16 }}>
          <b>En cas de décès ou d’hospitalisation</b>Appelez le {URGENCE}</a>
        <button className="btn o plein" onClick={sortir}>Se déconnecter</button>
      </div>
    </>
  );
}

/** Feuille qui explique un service à quelqu'un sans carte valable : jamais un toucher qui ne fait rien.
 *  « Adhésion & carte » reste ouvert sans carte (P59-5) : la feuille propose alors d'écrire ou d'être rappelé. */
export function FeuilleService({ s, aller, fermer, ecrire, rappelCarte }: { s: R; aller: Aller; fermer: () => void; ecrire?: () => void; rappelCarte?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const c = useEtatCarte();
  const ouvert = !!s.ouvert_sans_carte || s.id === 'adhesion';
  const [payer, setPayer] = useState(false);
  const fermerRef = useRef(fermer); fermerRef.current = fermer;
  useEffect(() => {
    const fermer = () => fermerRef.current();
    const avantFocus = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('.es-fermer')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    addEventListener('keydown', esc);
    const avant = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', esc); document.body.style.overflow = avant; avantFocus?.focus?.({ preventScroll: true }); };
  }, []);
  const exemples = (MOTIFS[s.id] ?? []).filter((m) => m !== 'Autre chose');
  const pole = POLES.find((x) => x.id === s.pole_id)?.nom;
  // Rendue dans <body> : la vue animée (transform) ne doit pas la piéger sous la barre du bas
  return createPortal(
    <>
      <div className="es-voile" onClick={fermer} />
      <div className="es-feuille es-feuille-service" role="dialog" aria-modal="true" aria-labelledby="fs-titre" ref={ref}>
        <div className="poignee" />
        <div className="es-feuille-tete">
          <span className="es-fs-picto"><Picto n={pictoService(s.id)} /></span>
          <button type="button" className="es-fermer" onClick={fermer} aria-label="Fermer">×</button>
        </div>
        <h2 id="fs-titre">{s.nom}</h2>
        {pole && <p className="es-lab" style={{ margin: 0 }}>Pôle {pole}</p>}
        <p style={{ margin: 0 }}>{s.description}.</p>
        {exemples.length > 0 && (<>
          <p className="es-fs-sous">Par exemple</p>
          <p style={{ margin: 0 }}>{exemples.join(' · ')}</p>
        </>)}
        <p style={{ margin: 0 }}>Vous expliquez votre besoin en quelques mots ; une personne du pôle vous recontacte et vous accompagne. {(s.confidentiel || s.id === 'sante') ? 'Cette demande reste confidentielle.' : ''}</p>
        {ouvert ? (
          <div className="es-fs-carte">
            <span className="pastille ok">Ouvert à tous</span>
            <p style={{ margin: 0 }}>Ce service reste ouvert même sans carte valable : c’est justement pour l’activer, la renouveler ou poser une question sur votre cotisation.</p>
          </div>
        ) : (
          <div className="es-fs-carte">
            <span className="pastille att">Carte obligatoire</span>
            <p style={{ margin: 0 }}>{c ? avisCarte(c, 'service') : 'Ce service s’ouvre avec une carte valable : 30 € par an.'}</p>
          </div>
        )}
        <div className="es-actions">
          {c?.etat !== 'suspendue' && <button type="button" className="btn" onClick={() => { fermer(); aller('paiements'); }}>{c?.bouton ?? 'Ma carte · 30 €'}</button>}
          {ouvert && rappelCarte && <button type="button" className="btn o" onClick={() => { fermer(); rappelCarte(); }}>Être rappelé pour ma carte</button>}
          {ouvert && ecrire && <button type="button" className="btn o" onClick={() => { fermer(); ecrire(); }}>Écrire à la trésorerie</button>}
          <button type="button" className="btn o" aria-expanded={payer} onClick={() => setPayer((v) => !v)}>Comment payer ?</button>
        </div>
        {payer && <CommentPayer />}
        <a className="es-urgence compact" href={URGENCE_TEL} style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
          <b>En cas de décès ou d’hospitalisation</b>Appelez le {URGENCE}, de jour comme de nuit</a>
      </div>
    </>,
    document.body,
  );
}

export function Urgence({ compact }: { compact?: boolean }) {
  return (
    <div className={`es-urgence${compact ? ' compact' : ''}`} role="note">
      <div><b>En cas de décès ou d’hospitalisation</b>
        <p>N’attendez pas : appelez directement la cellule de la maison, de jour comme de nuit.</p></div>
      <a className="btn xl" href={URGENCE_TEL}><Picto n="tel" style={{ width: 24, height: 24, stroke: 'currentColor', fill: 'none', strokeWidth: 1.9 }} />{URGENCE}</a>
    </div>
  );
}
