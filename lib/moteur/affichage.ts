// Règles d'affichage du moteur (fonctions pures, sans texte d'aide). La base calcule l'état, la barre, la prochaine étape ;
// l'écran choisit seulement quoi montrer et dans quel ordre : une carte par aide, une seule carte à boutons visible, le dossier
// rangé en quatre groupes, la frise en trois mots.
import type { Aide, Carte, EspaceMoteur, EtatAide, FicheEquipe, LigneDossier, QuestionDepot, BlocFiche, CartePremierRetour } from './types';
// @ts-ignore — extension .ts demandée par Node pour les tests (types effacés) ; Next la résout aussi
import { dateMots } from './composer.ts';

/* ---------------------------------------------------------------- Frise : Reçue → En cours → Terminée */
const FRISE: [EtatAide, string][] = [['recue', 'Reçue'], ['en_cours', 'En cours'], ['terminee', 'Terminée']];
export function etatsFrise(etat: EtatAide): { nom: string; etat: 'ok' | 'la' | 'avenir' }[] {
  const i = FRISE.findIndex(([e]) => e === etat);
  return FRISE.map(([, nom], j) => ({ nom, etat: etat === 'terminee' || j < i ? 'ok' : j === i ? 'la' : 'avenir' }));
}

/* ---------------------------------------------------------------- Aides : actives (une carte chacune) et historique */
/** Ordre d'une aide : celui de la première aide de sa chaîne (J2 ouverte depuis J1 prend la place de J1). */
function racine(a: Aide, toutes: Aide[]): Aide {
  let r = a; const vues = new Set<string>();
  while (r.suite_de && !vues.has(r.id)) { vues.add(r.id); const p = toutes.find((x) => x.id === r.suite_de); if (!p) break; r = p; }
  return r;
}
const parOrdre = (toutes: Aide[]) => (a: Aide, b: Aide) => {
  const ra = racine(a, toutes).ajoutee_le, rb = racine(b, toutes).ajoutee_le;
  return ra < rb ? -1 : ra > rb ? 1 : a.ajoutee_le < b.ajoutee_le ? -1 : 1;
};
export function aidesActives(aides: Aide[]): Aide[] { return aides.filter((a) => a.etat !== 'terminee').sort(parOrdre(aides)); }
export function aidesHistorique(aides: Aide[]): Aide[] {
  return aides.filter((a) => a.etat === 'terminee').sort((a, b) => ((a.terminee_le ?? a.ajoutee_le) < (b.terminee_le ?? b.ajoutee_le) ? -1 : 1));
}
/** Une aide terminée avec l'issue « suite » continue dans une autre : elle ne se montre pas comme une fin. */
export const aideContinuee = (a: Aide, aides: Aide[]) => a.issue === 'suite' && aides.some((x) => x.suite_de === a.id);

/** Contrôle du passage d'une aide à sa suite (J1 → J2) : pour chaque place, la barre visible ne descend pas. Rend les chutes. */
export function barreSansChute(avant: Aide[], apres: Aide[]): { place: string; de: number; a: number }[] {
  const chutes: { place: string; de: number; a: number }[] = [];
  for (const a of aidesActives(avant)) {
    if (a.pct == null) continue;
    const r = racine(a, avant).id;
    const suite = aidesActives(apres).find((x) => racine(x, apres).id === r);
    if (suite && suite.pct != null && suite.pct < a.pct) chutes.push({ place: r, de: a.pct, a: suite.pct });
  }
  return chutes;
}

export function aideAffichee(a: Aide): { barre: boolean } { return { barre: a.pct != null && Array.isArray(a.segments) && a.segments.length > 0 }; }

/* ---------------------------------------------------------------- Une seule carte à boutons visible */
export function carteVisible(cartes: Carte[]): Carte | null {
  return [...cartes].sort((a, b) => (a.ordre ?? 1) - (b.ordre ?? 1) || (a.creee_le < b.creee_le ? -1 : 1)).find((c) => c.visible && !c.repondue_le) ?? null;
}

/* ---------------------------------------------------------------- Ligne « à qui », datée */
export function ligneTour(a: Aide): { genre: 'vous' | 'nous' | 'organisme' | 'fini'; texte: string } {
  if (a.etat === 'terminee') return { genre: 'fini', texte: a.phrase_fin ?? 'Terminée' };
  if (a.tour === 'organisme' && a.tour_texte) return { genre: 'organisme', texte: a.tour_texte };
  // La base rédige la ligne (contrat v1 : « C'est à nous · avant le lundi 4 janvier ») : on l'affiche telle quelle
  if ((a.tour === 'vous' || a.tour === 'nous') && a.tour_texte) return { genre: a.tour, texte: a.tour_texte };
  const genre = a.prochaine_qui === 'vous' ? 'vous' : 'nous';
  const quoi = a.prochaine_action ?? a.tour_texte ?? '';
  const quand = a.prochaine_le ? `, avant le ${dateMots(a.prochaine_le)}` : '';
  return { genre, texte: `C’est à ${genre} : ${quoi}${quand}`.replace(/ : $/, '') };
}

/* ---------------------------------------------------------------- Dossier : À envoyer, À faire chez vous, Reçu, À refaire */
export function groupesDossier(lignes: LigneDossier[]) {
  const fait = (l: LigneDossier) => l.etat === 'recue' || l.etat === 'faite_famille' || l.etat === 'notee';
  const vues = lignes.filter((l) => l.etat !== 'sans_objet' && (l.demandee || fait(l)));
  return {
    aEnvoyer: vues.filter((l) => l.va === 'M' && l.etat === 'attendue'),
    chezVous: vues.filter((l) => l.va === 'S' && l.etat === 'attendue'),
    recu: vues.filter(fait),
    aRefaire: vues.filter((l) => l.etat === 'a_refaire'),
  };
}
/** « C'est pour : » : les lignes demandées, non reçues, en M, des aides ouvertes de la demande (§ 2.5). */
export function lignesPourPiece(e: Pick<EspaceMoteur, 'aides' | 'dossier'>): (LigneDossier & { aide_titre: string })[] {
  const ouvertes = new Map(e.aides.filter((a) => a.etat !== 'terminee').map((a) => [a.id, a.titre] as const));
  return e.dossier.filter((l) => ouvertes.has(l.aide_id) && l.demandee && l.va === 'M' && (l.etat === 'attendue' || l.etat === 'a_refaire'))
    .map((l) => ({ ...l, aide_titre: ouvertes.get(l.aide_id) ?? '' }));
}

/* ---------------------------------------------------------------- Dépôt : questions une par une */
export function questionVisible(q: QuestionDepot, reponses: Record<string, string>): boolean {
  if (!q.si) return true;
  return q.si.valeurs.includes(reponses[q.si.question] ?? '');
}

/* ---------------------------------------------------------------- Équipe : réponses prêtes et premier retour */
const enRelecture = (x: { attente_relecture?: string | null }) => !!x.attente_relecture;
export function blocsPrets(f: Pick<FicheEquipe, 'blocs'>): { cochables: BlocFiche[]; grises: BlocFiche[]; prochaine: BlocFiche | null } {
  const blocs = f.blocs ?? [];
  const prochaine = blocs.find((b) => b.famille === 'prochaine' && !enRelecture(b)) ?? null;
  return {
    // le premier contact part par « Premier retour », la fin par « Terminer »
    cochables: blocs.filter((b) => !['prochaine', 'fin', 'premier_contact'].includes(b.famille) && !enRelecture(b) && !!b.texte),
    grises: blocs.filter((b) => enRelecture(b)),
    prochaine,
  };
}
export function cartesPremierRetour(f: Pick<FicheEquipe, 'premier_retour'>): { cartes: CartePremierRetour[]; grises: CartePremierRetour[]; max: number } {
  const toutes = f.premier_retour?.cartes ?? [];
  return { cartes: toutes.filter((c) => !enRelecture(c)), grises: toutes.filter(enRelecture), max: 3 };
}
