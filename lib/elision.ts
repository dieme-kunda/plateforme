/**
 * Élisions et accords (vague 6, P70-6, P72-9, P79-5) : « d’Idrissa », « Ce qu’Abdoulaye partage », « connectée ».
 * La même règle que la base (_de) : élision devant une voyelle (accents compris) ; le h est laissé (« de Habib »).
 */
const VOYELLE = /^[aeiouyàâäéèêëîïôöùûüœæ]/i;

/** « d’Alassane », « de Fatimata » */
export const de = (nom?: string | null) => { const n = (nom ?? '').trim(); return VOYELLE.test(n) ? `d’${n}` : `de ${n}`; };
/** « qu’Abdoulaye », « que Fatimata » */
export const que = (nom?: string | null) => { const n = (nom ?? '').trim(); return VOYELLE.test(n) ? `qu’${n}` : `que ${n}`; };
/** « connecté » / « connectée » selon la personne (F = féminin ; inconnu : masculin, comme le reste de l'appli) */
export const accord = (mot: string, feminin?: boolean | null) => (feminin ? `${mot}e` : mot);
