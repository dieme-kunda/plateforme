'use client';
// Affiche d'une activité, au format 4:5 (partage WhatsApp, Instagram, impression A4 recadrée).
// Cinq modèles très différents les uns des autres, une couleur franche, la vraie photo du lieu (libre de droits, créditée).
// Tout est dessiné en HTML/CSS avec des unités « cqw » : l'affiche garde ses proportions à toutes les tailles.
// Barlow Condensed : police propre aux affiches (comme les kakémonos imprimés), chargée seulement ici.
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import './affiches.css';

export type AfficheData = { modele: string; couleur: number; photo?: string | null; credit?: string | null; titre?: string | null; accroche?: string | null };
export type EvAffiche = { titre: string; debut: string; lieu?: string | null; tarif?: string | null; prix_carte?: number | null; age_min?: number | null; age_max?: number | null; type?: string | null };

export const MODELES: [string, string][] = [['plein', 'Carte postale'], ['bandeau', 'Bandeau'], ['duotone', 'Duotone'], ['billet', 'Billet'], ['typo', 'Grande date']];
export const COULEURS = ['#E4572E', '#0F7B6C', '#2440B3', '#F2B134', '#B8336A', '#1B283B'];
const SOMBRE = [true, true, true, false, true, true]; // texte blanc sur la couleur ?

const MOIS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

function infos(e: EvAffiche) {
  const d = new Date(e.debut);
  const paris = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const heure = `${paris.getHours()} h${paris.getMinutes() ? String(paris.getMinutes()).padStart(2, '0') : ''}`;
  const age = e.age_min != null && e.age_max != null ? `${e.age_min} à ${e.age_max} ans` : e.age_min != null ? `dès ${e.age_min} ans` : e.age_max != null ? `jusqu’à ${e.age_max} ans` : '';
  const prix = e.tarif?.trim() || (e.prix_carte != null ? (Number(e.prix_carte) === 0 ? 'Gratuit' : `${Number(e.prix_carte).toLocaleString('fr-FR')}\u00a0€`) : '');
  return { jour: paris.getDate(), mois: MOIS[paris.getMonth()], jourSem: JOURS[paris.getDay()], heure, age, prix };
}

export default function Affiche({ a, e, id }: { a: AfficheData; e: EvAffiche; id?: string }) {
  const i = infos(e);
  const c = COULEURS[a.couleur % COULEURS.length];
  const clair = !SOMBRE[a.couleur % COULEURS.length];
  const titre = (a.titre || e.titre).trim();
  // Titres longs : on réduit le corps pour qu'il tienne sans couper les mots
  const k = titre.length <= 18 ? 1 : titre.length <= 28 ? 0.82 : titre.length <= 40 ? 0.68 : 0.56;
  const style = { ['--af' as any]: c, ['--af-txt' as any]: clair ? '#1B1B1B' : '#fff', ['--k' as any]: k };
  const lieu = e.lieu?.split(',')[0];
  const credit = a.photo && a.credit ? <span className="af-credit">Photo : {a.credit}</span> : null;
  const signe = <img className="af-logo" src="/img/monogramme.png" alt="" />;
  const ligne = [lieu, i.age, i.prix].filter(Boolean).join(' · ');
  const modele = a.photo ? a.modele : 'typo';
  return (
    <div className={`af af-${modele}`} style={style} id={id} lang="fr" role="img" aria-label={`Affiche : ${titre}, ${i.jourSem} ${i.jour} ${i.mois} à ${i.heure}${lieu ? `, ${lieu}` : ''}`}>
      {modele === 'plein' && (<>
        <img className="af-photo" src={a.photo!} alt="" crossOrigin="anonymous" />
        <div className="af-voile" />
        <div className="af-date"><b>{i.jour}</b><span>{i.mois}</span></div>
        <div className="af-bas">
          {a.accroche && <p className="af-accroche">{a.accroche}</p>}
          <h3 className="af-titre">{titre}</h3>
          <p className="af-ligne">{i.jourSem} · {i.heure}{ligne ? ` · ${ligne}` : ''}</p>
        </div>
        {signe}{credit}
      </>)}
      {modele === 'bandeau' && (<>
        <div className="af-haut"><img className="af-photo" src={a.photo!} alt="" crossOrigin="anonymous" /></div>
        <div className="af-pastille"><b>{i.jour}</b><span>{i.mois}</span></div>
        <div className="af-bloc">
          <h3 className="af-titre">{titre}</h3>
          {a.accroche && <p className="af-accroche">{a.accroche}</p>}
          <p className="af-ligne">{i.jourSem} {i.jour} {i.mois} · {i.heure}{ligne ? ` · ${ligne}` : ''}</p>
          {signe}
        </div>
        {credit}
      </>)}
      {modele === 'duotone' && (<>
        <div className="af-duo"><img className="af-photo" src={a.photo!} alt="" crossOrigin="anonymous" /></div>
        <h3 className="af-titre">{titre}</h3>
        <div className="af-barre">
          <span className="af-gros">{i.jour} {i.mois}</span>
          <span>{i.jourSem} · {i.heure}</span>
          {ligne && <span>{ligne}</span>}
        </div>
        {signe}{credit}
      </>)}
      {modele === 'billet' && (<div className="af-billet-in">
        <p className="af-sur">Diémé Kunda vous invite</p>
        <div className="af-arche"><img className="af-photo" src={a.photo!} alt="" crossOrigin="anonymous" /></div>
        <h3 className="af-titre">{titre}</h3>
        {a.accroche && <p className="af-accroche">{a.accroche}</p>}
        <div className="af-talon">
          <div><b>{i.jour} {i.mois}</b><span>{i.jourSem}, {i.heure}</span></div>
          <div><b>{lieu || 'Lieu à venir'}</b><span>{[i.age, i.prix].filter(Boolean).join(' · ') || 'Toute la famille'}</span></div>
        </div>
        {credit}
      </div>)}
      {modele === 'typo' && (<>
        <div className="af-rayures" />
        <span className="af-fond-date">{i.jour}</span>
        <div className="af-typo-corps">
          <p className="af-mois">{i.jourSem} {i.jour} {i.mois} · {i.heure}</p>
          <h3 className="af-titre">{titre}</h3>
          {a.accroche && <p className="af-accroche">{a.accroche}</p>}
          {ligne && <p className="af-ligne">{ligne}</p>}
        </div>
        {signe}
      </>)}
    </div>
  );
}

/** Dans une carte d'activité : l'affiche validée, centrée sur sa couleur ; sinon rien (la carte garde sa photo). */
export function AfficheCadre({ e }: { e: EvAffiche & { affiche?: AfficheData | null; affiche_statut?: string | null } }) {
  if (!e.affiche || e.affiche_statut !== 'validee') return null;
  return <div className="af-cadre" style={{ ['--af' as any]: COULEURS[e.affiche.couleur % COULEURS.length] }}><Affiche a={e.affiche} e={e} /></div>;
}
export const afficheValidee = (e: { affiche?: unknown; affiche_statut?: string | null }) => !!e.affiche && e.affiche_statut === 'validee';
