// Ce que la maison sait déjà, pour ne pas le redemander dans le formulaire de demande (attribut « prerempli » des questions,
// BACKOFFICE_CONTRAT §6.1). Sources : le profil (pour moi), la fiche du proche choisi dans « Pour qui ? », les enfants du foyer
// (mes_enfants) et les proches suivis (mes_proches_suivis). Une valeur absente = la question est posée normalement.
import { sansAccent, type Guide, type Question } from './guides';

type R = Record<string, any>;

export type ContexteConnu = {
  p: R;                 // profil de la personne connectée
  proche?: R;           // personne choisie dans « Pour qui ? » (proche suivi ou enfant), absente = pour moi
  autre?: boolean;      // « un autre proche (précisez) » : on ne sait rien de lui
  enfants: R[];         // mes_enfants (âge, classe)
};

const LANGUES: Record<string, string> = {
  joola: 'Joola', francais: 'Français', wolof: 'Wolof', mandinka: 'Mandinka', manjak: 'Manjak', mancagne: 'Mancagne', balante: 'Balante',
  pulaar: 'Pulaar', serere: 'Sérère', creole: 'Créole', anglais: 'Anglais', portugais: 'Portugais', espagnol: 'Espagnol',
};
const ACTIVITES: Record<string, string> = {
  retraite: 'Retraité(e)', en_activite: 'En activité', recherche_emploi: 'En recherche d’emploi', etudiant: 'Étudiant(e)', au_foyer: 'Au foyer',
};

const ageDe = (d?: string | null) => {
  if (!d) return null;
  const n = new Date(d); if (Number.isNaN(+n)) return null;
  const a = new Date(); let x = a.getFullYear() - n.getFullYear();
  if (a.getMonth() < n.getMonth() || (a.getMonth() === n.getMonth() && a.getDate() < n.getDate())) x--;
  return x >= 0 && x < 120 ? x : null;
};
/** Options de la question (oui_non : Oui / Non). */
const optionsDe = (q: Question) => (q.type === 'oui_non' ? ['Oui', 'Non'] : q.options);
/** La première option qui vérifie le test, sinon `repli` (texte libre accepté pour les questions texte). */
function option(q: Question, test: (o: string) => boolean, repli = ''): string {
  if (q.type === 'texte' || q.type === 'nombre') return repli;
  return optionsDe(q).find((o) => test(sansAccent(o))) ?? repli;
}
/** Tranche d'âge (« 11-14 ans ») contenant l'âge. */
function tranche(q: Question, age: number) {
  return q.options.find((o) => { const m = /(\d+)\s*-\s*(\d+)/.exec(o); return !!m && age >= Number(m[1]) && age <= Number(m[2]); });
}

/** Valeur connue pour UNE question (vide = inconnue). */
function valeur(q: Question, c: ContexteConnu): string {
  const { p, proche, autre, enfants } = c;
  const moi = !proche && !autre;
  const enfant = proche ? enfants.find((e) => e.id === proche.personne_id || e.personne_id === proche.personne_id) ?? (proche.enfant ? proche : undefined) : undefined;
  switch (q.prerempli) {
    case 'activite':
      if (proche || autre) return option(q, (o) => /pour un parent|pour un proche/.test(o), '');
      if (p.activite === 'retraite') return option(q, (o) => /deja a la retraite|retraite/.test(o), ACTIVITES.retraite);
      return q.type === 'texte' ? ACTIVITES[p.activite] ?? '' : '';
    case 'annee_naissance':
      return moi && p.date_naissance ? String(p.date_naissance).slice(0, 4) : '';
    case 'age': {
      const a = moi ? ageDe(p.date_naissance) : (enfant?.age ?? proche?.age ?? null);
      if (a == null) return '';
      if (q.type === 'multi' || q.type === 'choix') return tranche(q, Number(a)) ?? '';
      return `${a} ans`;
    }
    case 'logement':
      if (!moi) return '';
      if (p.logement === 'proprietaire') return option(q, (o) => /proprietaire$|^proprietaire/.test(o), 'Propriétaire');
      if (p.logement === 'heberge') return option(q, (o) => /heberge/.test(o), 'Hébergé(e)');
      return ''; // locataire : HLM ou privé, on ne le sait pas
    case 'departement': {
      const dep = String((moi ? p.departement : proche?.departement) ?? '').trim();
      if (!dep) return '';
      return option(q, (o) => o.includes(`(${sansAccent(dep)})`), q.type === 'texte' ? dep : '')
        || (/^\d{2,3}$/.test(dep) && !['75', '77', '78', '91', '92', '93', '94', '95'].includes(dep) ? option(q, (o) => /hors/.test(o)) : '');
    }
    case 'metier': return moi ? String(p.metier ?? '').trim() : '';
    case 'classe': {
      const cl = String(enfant?.classe ?? proche?.classe ?? '').trim();
      if (!cl) return '';
      // « BTS 1re année · MCO » → « bts 1re annee » ; « CM2 (Sénégal) » → « cm2 » pour retrouver l'option « CM2 » ou « BTS »
      const s = sansAccent(cl.split(' · ')[0].replace(/\s*\([^)]*\)\s*$/, '').trim());
      return option(q, (o) => o === s || o.startsWith(`${s} `) || o.includes(s) || s.startsWith(`${o} `), cl);
    }
    case 'ville': return String((moi ? p.ville : proche?.ville) ?? '').trim();
    case 'village': return moi ? String(p.village ?? '').trim() : '';
    case 'langue': {
      if (!moi) return '';
      const codes: string[] = Array.isArray(p.langues_codes) ? p.langues_codes : [];
      if (!codes.length) return '';
      // Parlers rattachés (joola_fogny, creole_bissau… : saisie_listes_v2.sql) comptés comme leur langue mère
      const libs = [...new Set(codes.map((k) => LANGUES[k] ?? LANGUES[k.split('_')[0]] ?? 'Autre'))];
      if (q.type === 'multi' || q.type === 'choix') {
        const ok = [...new Set(libs.map((l) => optionsDe(q).find((o) => sansAccent(o) === sansAccent(l)) ?? optionsDe(q).find((o) => /^autre/.test(sansAccent(o))) ?? ''))].filter(Boolean);
        return q.type === 'choix' ? ok[0] ?? '' : ok.join(', ');
      }
      return libs.join(', ');
    }
    case 'pour_qui':
      if (moi) return option(q, (o) => /pour moi|^moi/.test(o), 'Pour moi');
      if (enfant) return option(q, (o) => /enfant/.test(o), 'Pour mon enfant');
      return '';
    case 'formule':
      if (!moi) return '';
      if (p.formule === 'senior' || p.declare_senior) return option(q, (o) => /senior/.test(o));
      if (p.formule === 'cotisant') return option(q, (o) => !/senior/.test(o));
      return '';
    case 'enfants_du_foyer':
      return moi && enfants.length ? option(q, (o) => o === 'non', 'Non') : '';
    case 'proche_suivi':
      // Le proche a des référents : les rapports arrivent seuls dans « Suivi de mes proches »
      return proche && (proche.referent || (Array.isArray(proche.referents) && proche.referents.length)) ? option(q, (o) => o === 'oui', 'Oui') : '';
    default: return '';
  }
}

/** Valeurs connues pour les questions du guide, indexées par la clé « prerempli ». */
export function valeursConnues(guide: Guide | undefined, c: ContexteConnu): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of guide?.questions ?? []) {
    if (!q.prerempli || out[q.prerempli]) continue;
    const v = valeur(q, c).trim();
    if (v) out[q.prerempli] = v.slice(0, 200);
  }
  return out;
}
