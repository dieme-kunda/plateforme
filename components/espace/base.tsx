/** Socle de l'espace membre : types communs, pictogrammes, rubriques et menus, constantes partagées.
 * Aucun composant d'écran ici : tout module de components/espace/ peut l'importer sans créer de cycle. */
import { createClient } from '@/lib/supabase/client';
import { REGLAGES_DEFAUT } from '@/lib/donnees';
import { TALENTS } from '@/lib/talents';

export type R = Record<string, any>;

/**
 * « Mes demandes » : celles que j'ai faites, plus celles faites pour un proche dont je suis co-référent
 * (la base le permet, sauf la santé : r_demandes). On ne retire pas simplement le filtre auteur_id,
 * car un membre de pôle ou du bureau verrait alors toutes les demandes qu'il traite.
 * Chaque demande pour un proche reçoit `pour_prenom` (mention « pour [prénom] »).
 */
export async function lireMesDemandes(sb: ReturnType<typeof createClient>, moi: string, colonnes: string, statuts?: string[]): Promise<R[]> {
  const { data: refs } = await sb.from('suivi_referents').select('personne_id').eq('profil_id', moi);
  const proches = [...new Set(((refs as R[]) ?? []).map((r) => r.personne_id as string).filter(Boolean))];
  const cols = colonnes.includes('auteur_id') ? colonnes : `${colonnes},auteur_id`;
  const cols2 = /(^|,)sante(,|$)/.test(cols) ? cols : `${cols},sante`;
  const cols3 = cols2.includes('pour_personne_id') ? cols2 : `${cols2},pour_personne_id`;
  let q = sb.from('demandes').select(cols3);
  q = proches.length ? q.or(`auteur_id.eq.${moi},pour_personne_id.in.(${proches.join(',')})`) : q.eq('auteur_id', moi);
  if (statuts?.length) q = q.in('statut', statuts);
  const { data } = await q.order('created_at', { ascending: false });
  // Pour un proche : jamais une demande de santé (même si l'appelant la voit par ailleurs comme membre de l'équipe)
  const liste = (((data as unknown) as R[]) ?? []).filter((d) => d.auteur_id === moi || (!d.sante && proches.includes(d.pour_personne_id)));
  const ids = [...new Set(liste.filter((d) => d.auteur_id !== moi).map((d) => d.pour_personne_id as string))];
  if (ids.length) {
    const { data: pers } = await sb.from('personnes').select('id,prenom').in('id', ids);
    const prenoms = new Map(((pers as R[]) ?? []).map((x) => [x.id, x.prenom]));
    liste.forEach((d) => { if (d.auteur_id !== moi) d.pour_prenom = prenoms.get(d.pour_personne_id) || 'un proche'; });
  }
  return liste;
}
export type Aller = (k: string, extra?: R) => void;

export const URGENCE = '06 52 35 89 60';
export const URGENCE_TEL = 'tel:+33652358960';
export const CONTACT = REGLAGES_DEFAUT.email_contact;
export const auj = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());

/* ---------------------------------------------------------------- Pictogrammes V9 (trait, aucun personnage) : la couleur suit le texte */
const I: Record<string, string> = {
  accueil: '<path d="M3.5 10.5 12 4l8.5 6.5V19.5a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z"/>',
  famille: '<path d="M3.5 9.2C3.5 6.6 7.3 4.5 12 4.5s8.5 2.1 8.5 4.7c0 1-.9 1.6-2.4 1.6H5.9c-1.5 0-2.4-.6-2.4-1.6z"/><path d="M12 10.8v7"/><path d="M8.8 10.8 12 13.6l3.2-2.8"/><path d="M12 17.8c-1.6 1.6-3.6 2.6-6.5 3.2M12 17.8c1.6 1.6 3.6 2.6 6.5 3.2M12 17.8V21"/>',
  carte: '<rect x="2.75" y="5.75" width="18.5" height="12.5" rx="2"/><path d="M6.5 10h5M6.5 13.5h3.5"/><rect x="14.5" y="9.25" width="3.5" height="3.5" rx=".5"/>',
  agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M8 14h3"/>',
  // Dossier coché (maquettes V9) : la bulle est réservée à Messages, dans l'en-tête
  demandes: '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2H19A1.5 1.5 0 0 1 20.5 9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"/><path d="m9 13.5 2.1 2.1L15.2 11.5"/>',
  messages: '<path d="M20.5 11.5c0 4.1-3.8 7.5-8.5 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6c-1.1-1.4-1.8-3.1-1.8-4.9C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.5z"/>',
  repertoire: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 8h7M9 12h7M9 16h4M3 7h3M3 12h3M3 17h3"/>',
  fiche: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  accompagne: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  accompagner: '<circle cx="8" cy="6" r="2.5"/><circle cx="16.5" cy="8.5" r="2"/><path d="M4 21v-5a4 4 0 0 1 8 0v5M13.5 21v-3.5a3 3 0 0 1 6 0V21"/><path d="M11.5 12.5l2.5 1.5"/>',
  ressources: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  suivi: '<path d="M12 21s-7-4.4-7-9.6A4.1 4.1 0 0 1 12 8.6a4.1 4.1 0 0 1 7 2.8c0 5.2-7 9.6-7 9.6z"/><path d="M8 13h2.2l1.2-2 1.8 4 1.2-2H16"/>',
  aide: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01"/>',
  tel: '<path d="M7.5 3.5 10 8l-2 1.8a11 11 0 0 0 6.2 6.2L16 14l4.5 2.5-.8 3a2 2 0 0 1-2.1 1.4C10.4 20.3 3.7 13.6 3.1 6.4A2 2 0 0 1 4.5 4.3z"/>',
  qr: '<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1"/><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 20.5h1M20.5 14v1.5"/>',
  partager: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  oncles: '<path d="M12 21V10"/><path d="M12 14c-3.5 0-6-2-7-5.5M12 12c3.5 0 6-2 7-5.5"/><path d="M5 8.5c-1.2-.4-2-1.4-2-2.6 1.3 0 2.3.7 2.7 1.8M19 6.5c1.2-.4 2-1.4 2-2.6-1.3 0-2.3.7-2.7 1.8"/><path d="M8 21h8"/>',
  cadenas: '<rect x="5.5" y="10.5" width="13" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  benevole: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M3 21h18"/>',
  // Les neuf services
  demarches: '<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  sante: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M12 9v5M9.5 11.5h5"/>',
  emploi: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18M11 12v2h2v-2"/>',
  projet: '<path d="M4 20h16"/><path d="M6 16l4-4 3 3 5-6"/><path d="M14 9h4v4"/>',
  jeunesse: '<path d="M3 6c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1z"/><path d="M12 7v13"/>',
  'famille-s': '<path d="M3 11l9-7 9 7v9H3z"/><path d="M12 17.5s-3-1.8-3-4a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2.2-3 4-3 4z"/>',
  culture: '<path d="M6 4h12l-2.5 7h-7z"/><path d="M8.5 11l1 9h5l1-9M6 4c2 1.2 10 1.2 12 0M9.5 15h5"/>',
  village: '<path d="M2.5 11.5C6 9.3 9 6.8 12 3.5c3 3.3 6 5.8 9.5 8"/><path d="M5.5 10.5v9.5h13v-9.5"/><path d="M10.5 20v-4.5h3V20"/>',
  joola: '<path d="M4 5.5h9a3 3 0 0 1 3 3V15H8l-4 3.5z"/><path d="M16 9.5h2.5A1.5 1.5 0 0 1 20 11v8l-3-2.5h-5.5A1.5 1.5 0 0 1 10 15v-.2"/><path d="M7.5 9.2h5M7.5 12h3"/>',
  moi: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-3.6 4-5.5 7.5-5.5s6.5 1.9 7.5 5.5"/>',
  paiements: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.6a4.2 4.2 0 1 0 0 6.8M7 10.8h6.5M7 13.4h6.5"/>',
  adhesion: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M7 15h4"/>',
  // Sprite V9 (trait 1,75, grille 24, bouts ronds) : mêmes dessins que les maquettes validées
  'ajout-personne': '<circle cx="10" cy="8" r="3.8"/><path d="M3 20c.9-3.4 3.7-5.2 7-5.2 1.4 0 2.7.3 3.8.9M18 13.5v6M15 16.5h6"/>',
  alerte: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/>',
  annonce: '<path d="M4 10v4a1 1 0 0 0 1 1h2.5l7.5 4.5v-15L7.5 9H5a1 1 0 0 0-1 1z"/><path d="M18.5 9.5a3.5 3.5 0 0 1 0 5"/><path d="M8 15l1.2 4.5"/>',
  balance: '<path d="M12 4v16M7.5 20h9M5 7.5h14"/><path d="M5 7.5 2.8 13a2.3 2.3 0 0 0 4.4 0zM19 7.5 16.8 13a2.3 2.3 0 0 0 4.4 0z"/>',
  bas: '<path d="m6 9 6 6 6-6"/>',
  bulle: '<path d="M20.5 11.5c0 4.1-3.8 7.5-8.5 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6c-1.1-1.4-1.8-3.1-1.8-4.9C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.5z"/>',
  caisse: '<rect x="3.5" y="6.5" width="17" height="11" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5v.1M17.5 14.5v.1"/>',
  calendrier: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  carnet: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><circle cx="12" cy="10" r="2.6"/><path d="M8.5 16.5c.6-1.8 2-2.8 3.5-2.8s2.9 1 3.5 2.8M3 8h2M3 12h2M3 16h2"/>',
  case: '<path d="M2.5 11.5C6 9.3 9 6.8 12 3.5c3 3.3 6 5.8 9.5 8"/><path d="M5.5 10.5v9.5h13v-9.5"/><path d="M10.5 20v-4.5h3V20"/>',
  chemin: '<circle cx="12" cy="5.5" r="2"/><path d="M12 8.5v5l-3 6.5M12 13.5l3 6.5M8.5 11.5h7"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  cible: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
  cloche: '<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  coche: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  'coche2': '<path d="m2.5 12.5 4.5 4.5L16.5 7.5"/><path d="m11.5 16.5.5.5 9.5-9.5"/>',
  copier: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  couple: '<circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/>',
  crayon: '<path d="M4 20h4L19.2 8.8a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16z"/><path d="m13.5 6.5 4 4"/>',
  croix: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  doc: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9 12.5h6M9 16h6"/>',
  envoyer: '<path d="M20.5 3.5 10.5 13.5"/><path d="M20.5 3.5 14 20.5l-3.5-7-7-3.5z"/>',
  epingle: '<path d="M9 4h6l-1 5.5 3 2.5H7l3-2.5z"/><path d="M12 12v8"/>',
  feuille: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19 13 11"/>',
  fromager: '<path d="M3.5 9.2C3.5 6.6 7.3 4.5 12 4.5s8.5 2.1 8.5 4.7c0 1-.9 1.6-2.4 1.6H5.9c-1.5 0-2.4-.6-2.4-1.6z"/><path d="M12 10.8v7"/><path d="M8.8 10.8 12 13.6l3.2-2.8"/><path d="M12 17.8c-1.6 1.6-3.6 2.6-6.5 3.2M12 17.8c1.6 1.6 3.6 2.6 6.5 3.2M12 17.8V21"/>',
  garder: '<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/><path d="m9.5 9.5 1.8 1.8 3.4-3.6"/>',
  groupe: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.7-3 3-4.6 6-4.6s5.3 1.6 6 4.6"/><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.5 14.9c1.8.5 3 1.9 3.5 4.1"/>',
  hautparleur: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  horloge: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  'lien-ext': '<path d="M14 4.5h5.5V10M19.5 4.5l-8 8"/><path d="M17.5 13.5v5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h5"/>',
  lieu: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>',
  lire: '<path d="M7 4.5v15l12-7.5z"/>',
  liste: '<path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12"/><path d="M4 6.5h.1M4 12h.1M4 17.5h.1"/>',
  loupe: '<circle cx="10.75" cy="10.75" r="6.5"/><path d="m15.6 15.6 4.9 4.9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  micro: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3"/>',
  photo: '<path d="M4 8.5a1.5 1.5 0 0 1 1.5-1.5h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><circle cx="12" cy="13" r="3.2"/>',
  points: '<circle cx="12" cy="5.5" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="12" cy="18.5" r="1.1"/>',
  pole: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  reglages: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  relance: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/><path d="M12 8.5V12l2.5 1.5"/>',
  retour: '<path d="M15 5l-7 7 7 7"/>',
  scan: '<path d="M3.5 8V5.5a2 2 0 0 1 2-2H8M16 3.5h2.5a2 2 0 0 1 2 2V8M20.5 16v2.5a2 2 0 0 1-2 2H16M8 20.5H5.5a2 2 0 0 1-2-2V16"/><path d="M7 12h10"/>',
  silence: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="m16 10 4 4M20 10l-4 4"/>',
  soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  sortie: '<path d="M10 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h4"/><path d="M14.5 8l4 4-4 4M18.5 12H9.5"/>',
  tableau: '<rect x="3.5" y="3.5" width="7" height="8" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/>',
  taches: '<path d="m4 6.5 1.6 1.6L8.5 5M4 12.5l1.6 1.6 2.9-3.1M4 18.5l1.6 1.6 2.9-3.1"/><path d="M11.5 7h9M11.5 13h9M11.5 19h6"/>',
  // Lot L5 : coutumes (le vase de culture) et avis de deuil (la feuille)
  coutumes: '<path d="M6 4h12l-2.5 7h-7z"/><path d="M8.5 11l1 9h5l1-9M6 4c2 1.2 10 1.2 12 0M9.5 15h5"/>',
  deuil: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19 13 11"/>',
  // coups_de_main : les talents de la famille (une main tendue)
  talents: '<path d="M7.5 12V6.8a1.4 1.4 0 0 1 2.8 0V11M10.3 10.5V5.4a1.4 1.4 0 0 1 2.8 0v5.1M13.1 10.5V6.4a1.4 1.4 0 0 1 2.8 0v5.6M15.9 11.2a1.4 1.4 0 0 1 2.8 0v3.3a6.5 6.5 0 0 1-6.5 6.5h-.6a6 6 0 0 1-5.1-2.9l-2.3-3.8a1.4 1.4 0 0 1 2.3-1.6l1 1.3"/>',
  // Lot L12 : organigramme (étages reliés)
  organigramme: '<rect x="8.5" y="3" width="7" height="5" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/><rect x="14" y="16" width="7" height="5" rx="1.5"/><path d="M12 8v4M6.5 16v-4h11v4"/>',
};
export const Picto = ({ n, className, ...r }: { n: string } & React.SVGProps<SVGSVGElement>) =>
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className ? `ic ${className}` : 'ic'} dangerouslySetInnerHTML={{ __html: I[n] ?? I.aide }} {...r} />;
/** Teinte d'avatar (0-5) : empreinte stable de l'identifiant, la même sur tous les écrans (V9, comme l'organigramme). */
export const teinteDe = (cle?: string | null) => { const c = cle ?? ''; let h = 0; for (let i = 0; i < c.length; i++) h = (h * 31 + c.charCodeAt(i)) >>> 0; return h % 6; };
export const pictoService = (id: string) => (id === 'famille' ? 'famille-s' : id);

/* ---------------------------------------------------------------- Rubriques */
export const RUB: { k: string; l: string; court?: string; d: string }[] = [
  { k: 'accueil', l: 'Aujourd’hui', court: 'Accueil', d: 'Ce qui me concerne aujourd’hui' },
  { k: 'actualites', l: 'Nouvelles', d: 'Tout ce que la maison publie, le plus récent en haut' },
  { k: 'famille', l: 'Mon foyer', court: 'Famille', d: 'Mon foyer, mes racines, mon fromager' },
  { k: 'oncles', l: 'Côté mère', d: 'La famille de ma mère' },
  { k: 'repertoire', l: 'Répertoire', d: 'Les membres de la famille : leur fiche, leur famille, leur écrire' },
  { k: 'talents', l: TALENTS.titre, court: TALENTS.menu, d: TALENTS.description },
  { k: 'suivi', l: 'Suivi de mes proches', court: 'Suivi', d: 'Rapports sur mes parents, présence de mes enfants' },
  { k: 'carte', l: 'Ma carte', court: 'Carte', d: 'Ma carte, prête à présenter' },
  { k: 'paiements', l: 'Mes paiements', court: 'Paiements', d: 'Cotisation, reçus, ce qui reste à régler' },
  { k: 'demandes', l: 'Mes demandes', court: 'Demandes', d: 'Demander de l’aide à la maison' },
  { k: 'projet', l: 'Fonds d’avenir', d: 'Permis, études, logement : se faire aider sur dossier' },
  { k: 'ressources', l: 'Aides et bons plans', d: 'Aides, sorties, formations, organismes utiles' },
  { k: 'accompagne', l: 'Comment ça marche', d: 'Ce qui se passe après une demande' },
  { k: 'agenda', l: 'Agenda', d: 'Événements, inscriptions, billets' },
  { k: 'accompagner', l: 'Accompagner des sorties', d: 'Me positionner sur les sorties qui cherchent des adultes' },
  { k: 'messages', l: 'Messages', d: 'Mes conversations et les salons de la maison' },
  { k: 'organigramme', l: 'Organigramme', d: 'Qui fait vivre la maison : le bureau, les pôles, les bénévoles' },
  { k: 'joola', l: 'Apprendre le joola', d: 'Mots, dialogues et phrases du diola fogny' },
  { k: 'coutumes', l: 'Coutumes', d: 'Accompagner un deuil chez nous, préparer le voyage au pays' },
  { k: 'deuil', l: 'Avis de deuil', court: 'Deuils', d: 'Les avis de décès, « Je serai présent », les listes par nom de famille' },
  { k: 'moi', l: 'Moi', d: 'Mon profil, mes réglages' },
  { k: 'fiche', l: 'Mes informations', d: 'Ce que la maison sait de moi' },
  { k: 'benevole', l: 'Espace bénévole', d: 'Mon rôle, mes disponibilités, mes pôles' },
  { k: 'aide', l: 'Aide', d: 'Questions fréquentes, installer l’application' },
];
/** Les entrées du menu ; chacune regroupe des rubriques (sous-onglets). */
export const GROUPES: { k: string; l: string; court: string; d: string; sous: string[] }[] = [
  // Refonte de l'accueil (28/12, validée) : trois onglets Aujourd'hui · Nouvelles · Agenda ; « Accompagner des sorties » s'ouvre depuis l'Agenda
  { k: 'accueil', l: 'Accueil', court: 'Accueil', d: 'Aujourd’hui, les nouvelles de la maison, l’agenda', sous: ['accueil', 'actualites', 'agenda', 'accompagner'] },
  { k: 'famille', l: 'Ma famille', court: 'Famille', d: 'Mon foyer, mon fromager, côté mère, le suivi de mes proches', sous: ['famille', 'oncles', 'suivi'] },
  { k: 'repertoire', l: 'Répertoire', court: 'Répertoire', d: 'Retrouver un membre : sa fiche, sa famille, lui écrire', sous: ['repertoire'] },
  // coups_de_main (30/12) : rubrique à part, hors répertoire ; le nom vient de lib/talents.ts
  { k: 'talents', l: TALENTS.menu, court: TALENTS.menu, d: TALENTS.description, sous: ['talents'] },
  { k: 'carte', l: 'Ma carte', court: 'Carte', d: 'Ma carte et mes paiements', sous: ['carte', 'paiements'] },
  { k: 'demandes', l: 'Demandes', court: 'Demandes', d: 'Demander de l’aide, fonds d’avenir, bons plans', sous: ['demandes', 'projet', 'ressources', 'accompagne'] },
  { k: 'messages', l: 'Messages', court: 'Messages', d: 'Mes conversations et les salons de la maison', sous: ['messages'] },
  { k: 'organigramme', l: 'Organigramme', court: 'Organigramme', d: 'Qui fait vivre la maison : le bureau, les pôles, les bénévoles', sous: ['organigramme'] },
  { k: 'joola', l: 'Apprendre le joola', court: 'Joola', d: 'Mots, dialogues et phrases du diola fogny', sous: ['joola'] },
  { k: 'coutumes', l: 'Culture et coutumes', court: 'Coutumes', d: 'Les avis de deuil, accompagner un deuil chez nous', sous: ['deuil', 'coutumes'] },
  { k: 'moi', l: 'Moi', court: 'Moi', d: 'Mon profil, mes réglages, l’aide', sous: ['moi', 'fiche', 'benevole', 'aide'] },
];
/** Les trois onglets du haut de l'accueil (téléphone et ordinateur). */
export const SEGMENTS_ACCUEIL: [string, string][] = [['accueil', 'Aujourd’hui'], ['actualites', 'Nouvelles'], ['agenda', 'Agenda']];
export const groupeDe = (k: string) => GROUPES.find((g) => g.sous.includes(k)) ?? GROUPES[0];
/** Barre du bas (téléphone), arbitrage du président (27/12, maquettes V9 validées) : Accueil · Famille · Ma carte · Demandes · Moi.
 *  Messages s'ouvre depuis l'en-tête (bulle avec les non-lus, à côté de la cloche), comme une messagerie. */
export const BAS = ['accueil', 'famille', 'carte', 'demandes', 'moi'];
export const lib = (k: string) => RUB.find((r) => r.k === k)!;
/** mes_acces() : niveau d'accès de la personne connectée (bénévole, pôles, gouvernement). */
export type Acces = { role?: string; gouvernement?: boolean; admin?: boolean; benevole?: boolean; intervenant?: boolean; consentement_poles?: boolean;
  poles?: { id: string; nom: string; fonction: string; dirige: boolean }[] };
export const FONCTION_POLE: Record<string, string> = { responsable: 'Responsable du pôle', adjoint: 'Adjoint', charge_mission: 'Chargé de mission', jeune_releve: 'Jeune de la relève' };
/** ma_lignee() → « Diémé Kunda · Assempoul Badji » (seulement si la personne l'accepte). */
export type Lignee = { kunda?: string; cote_mere?: string | null; afficher_cote_mere?: boolean; village?: string | null; village2?: string | null; village2_type?: string | null };
export const initialesDe = (a?: string | null, b?: string | null) => `${(a ?? '').trim().charAt(0)}${(b ?? '').trim().charAt(0)}`.toUpperCase() || '·';
export const texteLignee = (l?: Lignee | null) => (l?.cote_mere && l.afficher_cote_mere !== false ? `${l.kunda || 'Diémé Kunda'} · Assempoul ${l.cote_mere}` : null);

/* ---------------------------------------------------------------- Les quatre étapes de l'accompagnement (Demandes, Comment ça marche) */
export const ETAPES_ACCOMP: [string, string][] = [
  ['Vous nous dites ce qui se passe.', 'Depuis votre espace, vous touchez le sujet qui vous concerne parmi nos neuf services. Quelques questions suffisent. Vous ne savez pas écrire votre demande ? Appelez-nous, ou demandez à un proche ou à un intervenant de la faire avec vous.'],
  ['Une personne de la maison vous recontacte.', 'Votre demande arrive au pôle concerné. Un référent la prend en charge et vous recontacte comme vous l’avez choisi : appel, message ou e-mail. Vous voyez l’avancement dans votre espace.'],
  ['Nous cherchons la solution avec vous.', 'Nous vous expliquons vos droits, nous vous aidons à remplir un dossier, nous vous orientons vers le bon organisme ou nous vous mettons en relation avec un professionnel de confiance, comme l’avocate de l’organisation. Nous ne faisons pas à votre place ce que seuls les professionnels peuvent faire.'],
  ['Nous faisons le point ensemble.', 'Quand la demande est terminée, nous vous demandons si cette aide vous a servi. Votre réponse nous aide à mieux accompagner la famille suivante.'],
];

/* ---------------------------------------------------------------- Motifs proposés pour chaque service (Demandes, FeuilleService) */
export const MOTIFS: Record<string, string[]> = {
  demarches: ['Retraite', 'CAF', 'Logement', 'Impôts', 'Banque', 'Assurance', 'Courrier à comprendre', 'Papiers sénégalais', 'Biens au Sénégal', 'Autre chose'],
  sante: ['Hospitalisation', 'Maladie', 'Deuil', 'Besoin de présence', 'Visite à un parent', 'Autre chose'],
  emploi: ['Trouver un stage', 'Trouver un emploi', 'Préparer un entretien', 'Faire mon CV', 'Autre chose'],
  projet: ['Créer mon entreprise', 'Choisir un statut', 'Monter un dossier de financement', 'Autre chose'],
  jeunesse: ['Orientation', 'Programme citoyen', 'Voyage Sénégal 2027', 'Cours du soir', 'Autre chose'],
  famille: ['Naissance', 'Baptême', 'Mariage', 'Célébration', 'Autre chose'],
  culture: ['Apprendre le joola', 'Histoire de ma famille', 'Récits des anciens', 'Autre chose'],
  village: ['Séjour au pays', 'Projet au village', 'Autre chose'],
  adhesion: ['Ma carte', 'Ma cotisation', 'Payer pour un parent', 'Une question', 'Autre chose'],
};
