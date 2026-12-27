'use client';
import { useRef } from 'react';
import QR from './QR';

export type CarteInfos = {
  prenom?: string | null; nom?: string | null; numero?: string | null; formule?: string | null;
  statut?: string | null; valide_jusquau?: string | null; jeton?: string | null; exemple?: boolean;
  /** « Diémé Kunda · Assempoul Badji » : « Assempoul Badji » s'écrit sous « Diémé Kunda » en tête de carte (la carte a un format fixe). */
  lignee?: string | null;
  /** Format « pass » (V9.1) : identifiant de la personne (teinte des initiales), photo du profil déjà signée, foyer, mineur. */
  id?: string | null; photoUrl?: string | null; foyer?: string | null;
};

const LIB: Record<string, string> = { carte_seule: 'Carte d’adhérent', cotisant: 'Cotisant', senior: 'Cotisant senior' };
const teinte = (c: string) => { let h = 0; for (let i = 0; i < c.length; i++) h = (h * 31 + c.charCodeAt(i)) >>> 0; return h % 6; };
const AV = ['riziere', 'laterite', 'indigo', 'mangrove', 'mil', 'karite'];
export const initialesCarte = (c: CarteInfos) => `${(c.prenom ?? '').trim().charAt(0)}${(c.nom ?? '').trim().charAt(0)}`.toUpperCase() || '·';
/** Photo du profil en rond (halo kapok puis bronze) ; à défaut, les initiales dans la teinte de la personne. */
export function PhotoCarte({ c, taille = 96 }: { c: CarteInfos; taille?: number }) {
  const t = AV[teinte(c.id ?? `${c.prenom} ${c.nom}`)];
  return (
    <span className="pass-photo" style={{ width: taille, height: taille, fontSize: Math.round(taille * .37), background: `var(--av-${t}-f)`, color: `var(--av-${t}-t)` }}
      role={c.photoUrl ? 'img' : undefined} aria-label={c.photoUrl ? `Photo de ${[c.prenom, c.nom].filter(Boolean).join(' ')}` : undefined} aria-hidden={c.photoUrl ? undefined : true}>
      {c.photoUrl ? <img src={c.photoUrl} alt="" /> : initialesCarte(c)}
    </span>);
}

/** Carte de membre au format « pass », vertical (onglet Ma carte de l'espace, décision du président 27/12).
 *  Le format paysage ci-dessous reste pour le PDF à imprimer, le site et l'entrée guidée. */
export function CartePass({ c, onPresenter }: { c: CarteInfos; onPresenter?: () => void }) {
  const active = c.statut === 'active' || c.exemple;
  const nom = [c.prenom, c.nom].filter(Boolean).join(' ') || 'Votre nom';
  const annee = c.valide_jusquau ? c.valide_jusquau.slice(0, 4) : '';
  const valable = c.valide_jusquau ? new Date(c.valide_jusquau).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }) : '';
  const url = c.jeton ? `https://diemekunda.com/verif/${c.jeton}` : '';
  return (
    <article className={`pass${active ? '' : ' attente'}`} aria-label={`Carte de membre de ${nom}${c.numero ? `, numéro ${c.numero}` : ''}${active && annee ? `, valable en ${annee}` : ''}`}>
      <div className="pass-tete"><img src="/img/monogramme-96.webp" alt="" width={36} height={36} /><div><b>Diémé Kunda</b><span>Carte de membre</span></div>{annee && active && <span className="annee">{annee}</span>}</div>
      <div className="pass-qui">
        <PhotoCarte c={c} />
        <div><h2>{nom}</h2><span className={`formule${active ? '' : ' att'}`}>{active ? LIB[c.formule || 'carte_seule'] : 'En attente de paiement'}</span></div>
      </div>
      <div className="pass-fil" aria-hidden="true" />
      <dl className="pass-infos">
        <div><dt>Numéro</dt><dd className="num">{c.numero || '—'}</dd></div>
        {c.foyer && <div><dt>Foyer</dt><dd>{c.foyer}</dd></div>}
        {c.lignee && <div className="large"><dt>Lignée</dt><dd>{c.lignee}</dd></div>}
        {active && valable && <div className="large"><dt>Valable</dt><dd>jusqu’au {valable}</dd></div>}
      </dl>
      {url && active ? (
        <div className="pass-qr">
          <button type="button" onClick={onPresenter} disabled={!onPresenter} aria-label="Agrandir le code QR : présenter ma carte">
            <QR valeur={url} taille={132} alt="Code QR de vérification de la carte" />
          </button>
          {onPresenter && <small>Touchez le code pour l’agrandir</small>}
        </div>
      ) : (
        <div className="pass-sans-qr" role="note">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
          <div><b>Votre code arrive avec le paiement</b>Au forum, à l’accueil, ou auprès de la trésorerie : la carte s’active tout de suite.</div>
        </div>
      )}
    </article>
  );
}

/** Carte de membre. Le QR mène à /verif/{jeton} : l'équipe y lit « valide » ou « non valide ». */
export default function CarteMembre({ c, onPresenter }: { c: CarteInfos; onPresenter?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const bouge = (e: React.PointerEvent) => {
    const el = ref.current; if (!el || e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const r = el.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    el.style.transform = `rotateY(${x * 12}deg) rotateX(${-y * 9}deg)`; el.style.setProperty('--sh', `${x * 120}%`);
  };
  const repos = () => { const el = ref.current; if (el) { el.style.transform = ''; el.style.setProperty('--sh', '-60%'); } };
  const active = c.statut === 'active' || c.exemple;
  const url = c.jeton ? `https://diemekunda.com/verif/${c.jeton}` : 'https://diemekunda.com';
  const annee = c.valide_jusquau ? new Date(c.valide_jusquau).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : '';
  // QR agrandi : 30 % de la largeur de la carte, entre 104 et 140 px, toujours sur fond blanc
  const qrTaille = 'clamp(104px, 30cqw, 140px)';
  return (
    <div className="carte-3d" onPointerMove={bouge} onPointerLeave={repos} style={{ width: '100%' }}>
      <div className={`cm ${active ? '' : 'inactive'}`} ref={ref} style={{ containerType: 'inline-size' }}>
        <div className="cm-haut"><img src="/img/monogramme-192.webp" alt="" /><div><b>Diémé Kunda</b><span>{c.lignee ? c.lignee.replace(/^.*·\s*/, '') : 'Kunda · la maison'}</span></div>
          <em>{active ? LIB[c.formule || 'carte_seule'] : 'En attente de paiement'}</em></div>
        <div className="cm-bas">
          <div className="cm-nom"><b>{[c.prenom, c.nom].filter(Boolean).join(' ') || 'Votre nom'}</b>
            <span style={{ display: 'block' }}>{c.numero || 'DK-2027-0001'}</span>
            {annee && <span style={{ display: 'block' }}>valable jusqu’en {annee}</span>}</div>
          <button type="button" className="cm-qr" onClick={onPresenter} disabled={!onPresenter}
            aria-label={onPresenter ? 'Agrandir le QR : présenter ma carte' : undefined}
            style={{ background: 'none', border: 0, padding: 0, cursor: onPresenter ? 'zoom-in' : 'default', flex: 'none' }}>
            <span style={{ display: 'block', background: '#fff', borderRadius: 12, padding: 6, width: qrTaille, height: qrTaille }}>
              <QR valeur={url} taille={140} alt="QR de vérification de la carte" className="cm-qr-img" />
            </span>
          </button>
        </div>
      </div>
      <style>{`.cm-qr .cm-qr-img{width:100%!important;height:100%!important;padding:0!important;border-radius:6px!important;display:block}.cm-qr:disabled{opacity:1}`}</style>
    </div>
  );
}
