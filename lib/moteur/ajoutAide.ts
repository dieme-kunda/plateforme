// « Ajouter une aide » côté équipe (essai du 31/12, G2) : seulement les aides réellement disponibles, c'est-à-dire présentes dans le
// catalogue servi par la base (catalogue_depot : une tuile qui mène à la fiche, ou un choix de son tri). Une fiche que la base n'a
// pas publiée n'est jamais proposée. Quand plusieurs réponses au tri mènent à la même fiche (ou que la tuile demande un tri),
// l'écran pose la question du tri au lieu d'envoyer un choix vide. Règles pures (testées par ajoutAide.test.ts).
import type { CatalogueDepot } from './types';

/** Une façon d'ajouter la fiche : la tuile et, s'il y en a un, le choix de son tri (index envoyé à ajouter_aide). */
export type VoieAjout = { tuile: string; choix: number | null; texte: string | null };
/** Ce qu'il faut pour ajouter une fiche : rien (absente du catalogue), une voie directe, ou une question de tri à poser. */
export type Ajout = { cle: string; voies: VoieAjout[]; question: string | null };

export function voiesVers(cat: CatalogueDepot | null | undefined, cle: string): Ajout {
  const voies: VoieAjout[] = []; let question: string | null = null;
  for (const p of cat?.poles ?? []) for (const t of p.tuiles ?? []) {
    const choix = t.tri?.choix ?? [];
    const index = (c: (typeof choix)[number], i: number) => (typeof c.index === 'number' ? c.index : i);
    if (t.fiche === cle && !choix.length) voies.push({ tuile: t.id, choix: null, texte: null });
    else if (t.fiche === cle) {
      // la tuile mène à la fiche mais demande un tri : toutes ses réponses sont proposées
      choix.forEach((c, i) => voies.push({ tuile: t.id, choix: index(c, i), texte: c.texte }));
      question = t.tri?.question ?? question;
    } else choix.forEach((c, i) => {
      if (c.fiche === cle) { voies.push({ tuile: t.id, choix: index(c, i), texte: c.texte }); question = t.tri?.question ?? question; }
    });
  }
  return { cle, voies, question: voies.length > 1 ? question : null };
}

/** La fiche est-elle proposée ? Une suite (même aide, étape d'entrée lue par la base) ne passe pas par le catalogue. */
export const disponible = (cat: CatalogueDepot | null | undefined, cle: string, suite = false) => suite || voiesVers(cat, cle).voies.length > 0;
