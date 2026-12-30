'use client';
import { useRef } from 'react';
import QR from './QR';
import { FORMULES } from '@/lib/donnees';

export type CarteInfos = {
  prenom?: string | null; nom?: string | null; numero?: string | null; formule?: string | null;
  statut?: string | null; valide_jusquau?: string | null; jeton?: string | null; exemple?: boolean;
  /** « Diémé Kunda · Assempoul Badji » : « Assempoul Badji » s'écrit sous « Diémé Kunda » en tête de carte (la carte a un format fixe). */
  lignee?: string | null;
  /** Identifiant de la personne (teinte des initiales), photo du profil déjà signée, foyer. */
  id?: string | null; photoUrl?: string | null; foyer?: string | null;
};

const teinte = (c: string) => { let h = 0; for (let i = 0; i < c.length; i++) h = (h * 31 + c.charCodeAt(i)) >>> 0; return h % 6; };
const AV = ['riziere', 'laterite', 'indigo', 'mangrove', 'mil', 'karite'];
export const initialesCarte = (c: CarteInfos) => `${(c.prenom ?? '').trim().charAt(0)}${(c.nom ?? '').trim().charAt(0)}`.toUpperCase() || '·';

/** Photo du profil en médaillon (cerclé or et bronze) ; à défaut, les initiales dans la teinte de la personne.
 *  Carte d'exemple (site) : une silhouette plutôt que des initiales inventées. */
export function PhotoCarte({ c, taille }: { c: CarteInfos; taille?: number }) {
  const t = AV[teinte(c.id ?? `${c.prenom} ${c.nom}`)];
  const dim = taille ? { width: taille, height: taille, fontSize: Math.round(taille * .38) } : {};
  const nom = [c.prenom, c.nom].filter(Boolean).join(' ');
  return (
    <span className="cm-photo" style={{ ...dim, background: `var(--av-${t}-f)`, color: `var(--av-${t}-t)` }}
      role={c.photoUrl ? 'img' : undefined} aria-label={c.photoUrl ? `Photo de ${nom}` : undefined} aria-hidden={c.photoUrl ? undefined : true}>
      {c.photoUrl ? <img src={c.photoUrl} alt="" />
        : c.exemple ? <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="18" r="8" /><path d="M9 42c1.5-8 7.6-12 15-12s13.5 4 15 12" /></svg>
          : initialesCarte(c)}
    </span>);
}

/** Carte de membre, format carte bancaire (ISO 85,6 × 54 mm), métal nuit et bronze.
 *  Le QR mène à /verif/{jeton} : l'équipe y lit « valide » ou « non valide ».
 *  `sansQr` : la carte affichée au-dessus du grand QR (Présenter ma carte) ; l'année prend la place du code. */
export default function CarteMembre({ c, onPresenter, sansQr }: { c: CarteInfos; onPresenter?: () => void; sansQr?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const bouge = (e: React.PointerEvent) => {
    const el = ref.current; if (!el || e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const r = el.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    el.style.transform = `rotateY(${x * 12}deg) rotateX(${-y * 9}deg)`; el.style.setProperty('--sh', `${x * 120}%`);
  };
  const repos = () => { const el = ref.current; if (el) { el.style.transform = ''; el.style.setProperty('--sh', '-60%'); } };
  // P59-4 : la date compte aussi (comme /carte et /verif) : au 1er janvier, une carte non renouvelée n'est plus « active »,
  // même avant que la base ait basculé son statut. Plus de QR sur une carte échue.
  const echue = !!c.valide_jusquau && String(c.valide_jusquau).slice(0, 10) < new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const active = (c.statut === 'active' && !echue) || !!c.exemple;
  const nom = [c.prenom, c.nom].filter(Boolean).join(' ') || 'Votre nom';
  const url = c.jeton ? `https://diemekunda.com/verif/${c.jeton}` : c.exemple ? 'https://diemekunda.com' : '';
  const annee = c.valide_jusquau ? String(c.valide_jusquau).slice(0, 4) : '';
  const jusquau = c.valide_jusquau ? new Date(c.valide_jusquau).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Paris' }) : '';
  const expiree = !c.exemple && (c.statut === 'expiree' || (c.statut === 'active' && echue));
  // Un seul vocabulaire (conseil produit 30/12) : l'objet est la « carte de membre », le badge dit la formule (Carte seule / Cotisant / Senior),
  // comme Mes paiements et le back-office (FORMULES).
  const formule = active ? FORMULES[c.formule || 'carte_seule'] ?? FORMULES.carte_seule : expiree ? 'Expirée' : 'En attente';
  const lignee = c.lignee ? c.lignee.replace(/^.*·\s*/, '') : 'Carte de membre';
  return (
    <div className="carte-3d" onPointerMove={bouge} onPointerLeave={repos}>
      <article ref={ref} className={`cm${active ? '' : ' inactive'}`}
        aria-label={`Carte de membre Diémé Kunda de ${nom}${c.numero ? `, numéro ${c.numero}` : ''}${active && jusquau ? `, valable jusqu’au ${jusquau}` : active ? '' : expiree ? `, expirée${jusquau ? ` le ${jusquau}` : ''}` : ', en attente de paiement'}`}>
        <span className="cm-lisere" aria-hidden="true" />
        {/* En-tête : le monogramme a sa place réservée (cadre fixe, même avant le chargement de l'image) et le titre toute la largeur
            restante ; le badge de formule a sa propre ligne, sous le nom (il ne coupe plus « Diémé Kunda », même à 360). */}
        <div className="cm-haut">
          <span className="cm-mono" aria-hidden="true"><img src="/img/monogramme-96.webp" alt="" width={46} height={46} /></span>
          <div className="cm-maison"><b>Diémé Kunda</b><span>{lignee}</span></div>
        </div>
        <div className="cm-bas">
          <PhotoCarte c={c} />
          <div className="cm-nom">
            <b>{nom}</b>
            <em className="cm-formule">{formule}</em>
            <span className="cm-num">{c.numero || (c.exemple ? 'DK-2027-0001' : '—')}</span>
            {active && jusquau && <span>valable jusqu’au <span className="cm-date">{jusquau}</span></span>}
            {!active && <span>{expiree ? (jusquau ? <>expirée le <span className="cm-date">{jusquau}</span></> : 'à renouveler') : 'activée au paiement'}</span>}
          </div>
          {sansQr ? (annee && active ? <span className="cm-annee" aria-hidden="true">{annee}</span> : null)
            : url && active ? (
              <button type="button" className="cm-qr" onClick={onPresenter} disabled={!onPresenter}
                aria-label={onPresenter ? 'Agrandir le code QR : présenter ma carte' : undefined} tabIndex={onPresenter ? 0 : -1}>
                <QR valeur={url} taille={124} alt="Code QR de vérification de la carte" />
              </button>
            ) : (
              <span className="cm-sans-qr" role="note">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
                <span aria-hidden="true">{expiree ? 'Code inactif' : 'Code en attente'}</span>
                <span className="sr-only">{expiree ? 'Le code revient avec le renouvellement.' : 'Le code arrive avec le paiement.'}</span>
              </span>
            )}
        </div>
      </article>
    </div>
  );
}
