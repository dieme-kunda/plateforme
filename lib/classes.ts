// Classes et niveaux : France, parcours particuliers, Sénégal, Belgique. Libellés stables : guides/connus.ts sait les
// retrouver dans les options des guides. Ne jamais renommer un libellé déjà en service : le déplacer dans `anciennes`
// (reconnu, ouvre le bon groupe, mais n'est plus proposé), pour ne pas casser les valeurs déjà enregistrées.
// Sénégal et Belgique : libellés suivis du pays, pour que le pôle Éducation sache de quel système il s'agit.
export type Cycle = { cle: string; titre: string; classes: string[]; anciennes?: string[]; note?: string };
export const CYCLES: Cycle[] = [
  { cle: 'petite', titre: 'Crèche, maternelle', classes: ['Crèche', 'Maternelle petite section', 'Maternelle moyenne section', 'Maternelle grande section'] },
  { cle: 'primaire', titre: 'École primaire', classes: ['CP', 'CE1', 'CE2', 'CM1', 'CM2'] },
  { cle: 'college', titre: 'Collège', classes: ['6e', '5e', '4e', '3e', '3e prépa-métiers'] },
  { cle: 'lycee', titre: 'Lycée, CAP', classes: ['2nde générale et technologique', '2nde professionnelle', '1re générale', '1re technologique', '1re professionnelle',
    'Terminale générale', 'Terminale technologique', 'Terminale professionnelle', 'CAP 1re année', 'CAP 2e année'], anciennes: ['2nde', 'CAP'] },
  { cle: 'sup', titre: 'Après le bac', classes: ['BTS 1re année', 'BTS 2e année', 'BUT 1', 'BUT 2', 'BUT 3', 'Licence 1', 'Licence 2', 'Licence 3', 'Licence professionnelle',
    'Master 1', 'Master 2', 'Doctorat', 'Prépa (CPGE)', 'PASS (santé)', 'L.AS (licence accès santé)', 'École d’infirmiers (IFSI)',
    'École (ingénieur, commerce…)', 'Formation professionnelle'], anciennes: ['BTS', 'BUT', 'Master'] },
  { cle: 'adapte', titre: 'Parcours adapté', classes: ['ULIS école', 'ULIS collège', 'ULIS lycée', 'SEGPA', 'UPE2A (arrivée en France)'],
    note: 'Ces classes disent quelque chose des besoins de l’enfant. La classe est vue par le pôle Éducation pour l’aider ; vous pouvez aussi choisir seulement la classe (par exemple « 5e »).' },
  { cle: 'situation', titre: 'Apprentissage, autres situations', classes: ['Apprentissage (CFA)', 'Instruction en famille', 'Non scolarisé(e)'] },
  { cle: 'senegal', titre: 'Au Sénégal', classes: ['CI (Sénégal)', 'CP (Sénégal)', 'CE1 (Sénégal)', 'CE2 (Sénégal)', 'CM1 (Sénégal)', 'CM2 (Sénégal)',
    '6e (Sénégal)', '5e (Sénégal)', '4e (Sénégal)', '3e (Sénégal, année du BFEM)', 'Seconde (Sénégal)', 'Première (Sénégal)', 'Terminale (Sénégal, année du bac)'] },
  { cle: 'belgique', titre: 'En Belgique', classes: ['1re primaire (Belgique)', '2e primaire (Belgique)', '3e primaire (Belgique)', '4e primaire (Belgique)',
    '5e primaire (Belgique)', '6e primaire (Belgique)', '1re secondaire (Belgique)', '2e secondaire (Belgique)', '3e secondaire (Belgique)',
    '4e secondaire (Belgique)', '5e secondaire (Belgique)', '6e secondaire (Belgique)'] },
];
/** Toutes les classes reconnues (proposées et anciennes). */
export const TOUTES_CLASSES = CYCLES.flatMap((c) => [...c.classes, ...(c.anciennes ?? [])]);
/** Classes proposées aujourd'hui (sans les anciennes). */
export const CLASSES_PROPOSEES = CYCLES.flatMap((c) => c.classes);

const cle = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** « BTS · Management commercial opérationnel » → « BTS » (la classe) et « Management commercial opérationnel » (la spécialité). */
export const classeDe = (v?: string | null) => (v ?? '').split(' · ')[0].trim();
export const specialiteDe = (v?: string | null) => (v ?? '').split(' · ').slice(1).join(' · ').trim();

/** Le cycle d'une classe connue (pour ouvrir le bon groupe), sinon ''. */
export function cycleDe(classe?: string | null): string {
  const k = cle(classeDe(classe));
  if (!k) return '';
  return CYCLES.find((c) => [...c.classes, ...(c.anciennes ?? [])].some((x) => cle(x) === k))?.cle ?? '';
}

/** Recherche libre dans les classes : « term pro » → Terminale professionnelle. */
export function chercherClassesListe(q: string): string[] {
  const mots = cle(q).split(' ').filter(Boolean);
  if (!mots.length) return [];
  return CLASSES_PROPOSEES.filter((c) => { const k = cle(c); return mots.every((m) => k.split(' ').some((w) => w.startsWith(m))); }).slice(0, 8);
}

/** « Licence 2 » + « Langues, littératures… (LLCER) » → « Licence 2 · LLCER » si le libellé complet dépasse 60 caractères
 *  (personnes.classe : 60 au plus). Sans spécialité : la classe seule. */
export function composerClasse(classe: string, specialite: string, max = 60): string {
  const s = specialite.trim();
  if (!s) return classe;
  const complet = `${classe} · ${s}`;
  if (complet.length <= max) return complet;
  const sigle = s.match(/\(([^()]{2,12})\)\s*$/)?.[1];
  if (sigle && `${classe} · ${sigle}`.length <= max) return `${classe} · ${sigle}`;
  return `${complet.slice(0, max - 1).trimEnd()}…`;
}
