// L'action d'une ligne (liste des demandes, Ma journée) : un seul bouton, celui de la prochaine chose que la BASE a choisie
// (prochaine_chose : regle, type, bouton). L'écran ne décide rien : il traduit la règle en geste.
//  - « Je m'en occupe » (personne ne suit) se fait sur place : prendre_demande, puis le bandeau « Fait ».
//  - Tout le reste ouvre la fiche à la bonne place : #demande/DOS-…/<geste>[/<cible>] (`sous` de la fiche, développeur A).
//    Gestes : point (faire le point), lire (sa réponse ou ce qu'elle a coché), repondre, plan (valider le plan),
//    orienter (une démarche bloquée), tache (une tâche de l'équipe), bilan (terminer), relais (relancer le pôle).
import type { LigneDemande, RegleProchaine, TypeChose } from '@/lib/bo/types';

export type Geste = 'prendre' | 'point' | 'planifier' | 'lire' | 'repondre' | 'plan' | 'orienter' | 'tache' | 'bilan' | 'relais' | 'fiche';

const GESTE: Partial<Record<RegleProchaine, Geste>> = {
  urgence_sans_contact: 'point', sans_referent: 'prendre', plan_a_valider: 'plan', famille_a_repondu: 'lire', prefere_appel: 'point',
  premiere_reponse: 'repondre', famille_bloquee: 'orienter', point_du_jour: 'point', famille_a_avance: 'lire', tache_due: 'tache',
  tout_regle: 'bilan', attente_relais: 'relais', attente_organisme: 'point', tache_a_venir: 'tache', attente_famille: 'point',
  // qui_fait_quoi : rien de prévu → planifier un appel (jour et heure), pas noter un appel
  sans_date: 'planifier',
  // demandes_defauts : un message programmé la nuit : on ouvre la fiche sur « Nos échanges » (le message, Modifier, Ne pas l'envoyer)
  message_programme: 'lire',
};

/** Pictogramme du bouton selon le geste (le mot vient de la base). */
const ICONE: Partial<Record<Geste, string>> = {
  point: 'tel', planifier: 'calendrier', lire: 'bulle', repondre: 'bulle', orienter: 'lien-ext', plan: 'taches', tache: 'coche', bilan: 'coche', relais: 'pole', prendre: 'moi',
};

export const gesteDe = (regle: RegleProchaine): Geste => GESTE[regle] ?? 'fiche';
export const iconeDe = (g: Geste) => ICONE[g];

/** L'adresse de la fiche, avec le geste et sa cible : #demande/DOS-2026-0001/point/<accompagnement>. */
export function adresseFiche(numero: string, geste?: Geste, cible?: string | null) {
  const s = geste && geste !== 'fiche' && geste !== 'prendre' ? `/${geste}${cible ? `/${cible}` : ''}` : '';
  return `#demande/${numero}${s}`;
}

/** Ce qui se passe « plus tard » n'a pas de bouton : la base dit « Rien à faire avant la date ».
 *  presidence_prendre : « Je m'en occupe » seulement si la base dit qu'on peut la prendre (l'équipe du pôle, la présidence) ;
 *  sinon pas de bouton (le nom ouvre la fiche, où l'on voit ce que l'on peut faire). */
export const prendreInterdit = (l: Pick<LigneDemande, 'prochaine'>) => gesteDe(l.prochaine.regle) === 'prendre' && l.prochaine.peut_prendre === false;
export const sansBouton = (l: Pick<LigneDemande, 'groupe' | 'prochaine'>) => l.groupe === 'plus_tard' || l.groupe === 'terminees' || prendreInterdit(l);

/** Le mot de l'étiquette quand celui du type ne suffit pas : « Deuil », « À prendre ». */
export function motEtiquette(l: Pick<LigneDemande, 'prochaine' | 'motif' | 'groupe'> & { deuil?: boolean }, type: TypeChose): string | undefined {
  // bo2 : la base dit si c'est un deuil (ligne.deuil) ; sans bo2, on lit le motif
  if (type === 'urgence') return (l.deuil ?? /d[ée]c[èe]s|deuil|fun[ée]ra/i.test(l.motif)) ? 'Deuil' : 'Urgent';
  if (l.prochaine.regle === 'sans_referent') return 'À prendre';
  return undefined;
}

/** « aujourd'hui à 18 h », « jeudi 14 janvier », « hier » : une échéance en mots (fuseau de Paris). */
export function quandMots(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const jour = (x: Date) => x.toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const auj = new Date();
  const dem = new Date(Date.now() + 864e5); const hier = new Date(Date.now() - 864e5);
  const h = d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit' }).replace(':', ' h ').replace(/ h 00$/, ' h');
  const avecHeure = !/^0 h$/.test(h) && !(d.getUTCHours() === 23 && d.getUTCMinutes() >= 59);
  if (jour(d) === jour(auj)) return avecHeure ? `aujourd’hui à ${h}` : 'aujourd’hui';
  if (jour(d) === jour(dem)) return avecHeure ? `demain à ${h}` : 'demain';
  if (jour(d) === jour(hier)) return 'hier';
  return d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' });
}

/** « En retard de 2 j » (la base donne le nombre). */
export const retardMots = (j?: number | null) => (j && j > 0 ? `En retard de ${j} j` : '');
