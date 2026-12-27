// Classes et niveaux (France), libellés stables : guides/connus.ts sait les retrouver dans les options des guides.
export const CYCLES: { cle: string; titre: string; classes: string[] }[] = [
  { cle: 'petite', titre: 'Crèche, maternelle', classes: ['Crèche', 'Maternelle petite section', 'Maternelle moyenne section', 'Maternelle grande section'] },
  { cle: 'primaire', titre: 'École primaire', classes: ['CP', 'CE1', 'CE2', 'CM1', 'CM2'] },
  { cle: 'college', titre: 'Collège', classes: ['6e', '5e', '4e', '3e'] },
  { cle: 'lycee', titre: 'Lycée', classes: ['2nde', '1re générale', '1re technologique', '1re professionnelle', 'Terminale générale', 'Terminale technologique', 'Terminale professionnelle', 'CAP'] },
  { cle: 'sup', titre: 'Après le bac', classes: ['BTS', 'BUT', 'Licence 1', 'Licence 2', 'Licence 3', 'Master', 'Doctorat', 'École (ingénieur, commerce…)', 'Formation professionnelle'] },
];
export const TOUTES_CLASSES = CYCLES.flatMap((c) => c.classes);

const cle = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Le cycle d'une classe connue (pour ouvrir le bon groupe), sinon ''. */
export function cycleDe(classe?: string | null): string {
  const k = cle(classe ?? '');
  if (!k) return '';
  return CYCLES.find((c) => c.classes.some((x) => cle(x) === k))?.cle ?? '';
}

/** Recherche libre dans les classes : « term pro » → Terminale professionnelle. */
export function chercherClassesListe(q: string): string[] {
  const mots = cle(q).split(' ').filter(Boolean);
  if (!mots.length) return [];
  return TOUTES_CLASSES.filter((c) => { const k = cle(c); return mots.every((m) => k.split(' ').some((w) => w.startsWith(m))); }).slice(0, 8);
}
