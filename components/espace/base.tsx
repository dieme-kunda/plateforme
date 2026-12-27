/** Socle de l'espace membre : types communs, pictogrammes, rubriques et menus, constantes partagées.
 * Aucun composant d'écran ici : tout module de components/espace/ peut l'importer sans créer de cycle. */
import { createClient } from '@/lib/supabase/client';
import { REGLAGES_DEFAUT } from '@/lib/donnees';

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

/* ---------------------------------------------------------------- Pictogrammes (trait bronze, aucun personnage) */
const I: Record<string, string> = {
  accueil: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  famille: '<circle cx="12" cy="8.5" r="5"/><path d="M12 13.5V21M8 21h8M12 17l-3-2M12 16l3-2"/>',
  carte: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><rect x="13.5" y="9" width="5" height="5" rx="1"/><path d="M6 10h4.5M6 14h3"/>',
  agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M8 14h3"/>',
  // Dossier coché (maquettes V9) : la bulle est réservée à Messages, dans l'en-tête
  demandes: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8.5 13.5l2.5 2.5 4.5-4.5"/>',
  messages: '<path d="M3 5h12v8H7l-4 3z"/><path d="M9 16h8l4 3v-9h-3"/>',
  repertoire: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 8h7M9 12h7M9 16h4M3 7h3M3 12h3M3 17h3"/>',
  fiche: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  accompagne: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  accompagner: '<circle cx="8" cy="6" r="2.5"/><circle cx="16.5" cy="8.5" r="2"/><path d="M4 21v-5a4 4 0 0 1 8 0v5M13.5 21v-3.5a3 3 0 0 1 6 0V21"/><path d="M11.5 12.5l2.5 1.5"/>',
  ressources: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  suivi: '<path d="M12 21s-7-4.4-7-9.6A4.1 4.1 0 0 1 12 8.6a4.1 4.1 0 0 1 7 2.8c0 5.2-7 9.6-7 9.6z"/><path d="M8 13h2.2l1.2-2 1.8 4 1.2-2H16"/>',
  aide: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01"/>',
  tel: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v.01M17 21h4v-4M14 18v3"/>',
  partager: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  oncles: '<path d="M12 21V10"/><path d="M12 14c-3.5 0-6-2-7-5.5M12 12c3.5 0 6-2 7-5.5"/><path d="M5 8.5c-1.2-.4-2-1.4-2-2.6 1.3 0 2.3.7 2.7 1.8M19 6.5c1.2-.4 2-1.4 2-2.6-1.3 0-2.3.7-2.7 1.8"/><path d="M8 21h8"/>',
  cadenas: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  benevole: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M3 21h18"/>',
  // Les neuf services
  demarches: '<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  sante: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M12 9v5M9.5 11.5h5"/>',
  emploi: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18M11 12v2h2v-2"/>',
  projet: '<path d="M4 20h16"/><path d="M6 16l4-4 3 3 5-6"/><path d="M14 9h4v4"/>',
  jeunesse: '<path d="M3 6c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1z"/><path d="M12 7v13"/>',
  'famille-s': '<path d="M3 11l9-7 9 7v9H3z"/><path d="M12 17.5s-3-1.8-3-4a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2.2-3 4-3 4z"/>',
  culture: '<path d="M6 4h12l-2.5 7h-7z"/><path d="M8.5 11l1 9h5l1-9M6 4c2 1.2 10 1.2 12 0M9.5 15h5"/>',
  village: '<path d="M2.5 12L12 4l9.5 8"/><path d="M5 10.5V20h14v-9.5M10 20v-5h4v5"/>',
  joola: '<path d="M4 5.5h9a3 3 0 0 1 3 3V15H8l-4 3.5z"/><path d="M16 9.5h2.5A1.5 1.5 0 0 1 20 11v8l-3-2.5h-5.5A1.5 1.5 0 0 1 10 15v-.2"/><path d="M7.5 9.2h5M7.5 12h3"/>',
  moi: '<circle cx="12" cy="8.2" r="3.8"/><path d="M4.5 20c.8-3.8 3.9-6 7.5-6s6.7 2.2 7.5 6"/>',
  paiements: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.6a4.2 4.2 0 1 0 0 6.8M7 10.8h6.5M7 13.4h6.5"/>',
  adhesion: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M7 15h4"/>',
  // Lot L12 : organigramme (étages reliés)
  organigramme: '<rect x="8.5" y="3" width="7" height="5" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/><rect x="14" y="16" width="7" height="5" rx="1.5"/><path d="M12 8v4M6.5 16v-4h11v4"/>',
};
export const Picto = ({ n, ...r }: { n: string } & React.SVGProps<SVGSVGElement>) =>
  <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: I[n] ?? I.aide }} {...r} />;
export const pictoService = (id: string) => (id === 'famille' ? 'famille-s' : id);

/* ---------------------------------------------------------------- Rubriques */
export const RUB: { k: string; l: string; court?: string; d: string }[] = [
  { k: 'accueil', l: 'Accueil', d: 'Où j’en suis, ce qui se passe' },
  { k: 'actualites', l: 'Actualités', d: 'Les nouvelles de la maison, ce que les pôles vous envoient' },
  { k: 'famille', l: 'Mon foyer', court: 'Famille', d: 'Mon foyer, mes racines, mon fromager' },
  { k: 'oncles', l: 'Côté mère', d: 'La famille de ma mère' },
  { k: 'repertoire', l: 'Répertoire', d: 'Les membres de la famille : leur fiche, leur famille, leur écrire' },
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
  { k: 'moi', l: 'Moi', d: 'Mon profil, mes réglages' },
  { k: 'fiche', l: 'Mes informations', d: 'Ce que la maison sait de moi' },
  { k: 'benevole', l: 'Espace bénévole', d: 'Mon rôle, mes disponibilités, mes pôles' },
  { k: 'aide', l: 'Aide', d: 'Questions fréquentes, installer l’application' },
];
/** Les entrées du menu ; chacune regroupe des rubriques (sous-onglets). */
export const GROUPES: { k: string; l: string; court: string; d: string; sous: string[] }[] = [
  { k: 'accueil', l: 'Accueil', court: 'Accueil', d: 'Où j’en suis, les nouvelles de la maison', sous: ['accueil', 'actualites'] },
  { k: 'famille', l: 'Ma famille', court: 'Famille', d: 'Mon foyer, mon fromager, côté mère, le suivi de mes proches', sous: ['famille', 'oncles', 'suivi'] },
  { k: 'repertoire', l: 'Répertoire', court: 'Répertoire', d: 'Retrouver un membre : sa fiche, sa famille, lui écrire', sous: ['repertoire'] },
  { k: 'carte', l: 'Ma carte', court: 'Carte', d: 'Ma carte et mes paiements', sous: ['carte', 'paiements'] },
  { k: 'demandes', l: 'Demandes', court: 'Demandes', d: 'Demander de l’aide, fonds d’avenir, bons plans', sous: ['demandes', 'projet', 'ressources', 'accompagne'] },
  { k: 'agenda', l: 'Agenda', court: 'Agenda', d: 'Événements, billets, sorties à accompagner', sous: ['agenda', 'accompagner'] },
  { k: 'messages', l: 'Messages', court: 'Messages', d: 'Mes conversations et les salons de la maison', sous: ['messages'] },
  { k: 'organigramme', l: 'Organigramme', court: 'Organigramme', d: 'Qui fait vivre la maison : le bureau, les pôles, les bénévoles', sous: ['organigramme'] },
  { k: 'joola', l: 'Apprendre le joola', court: 'Joola', d: 'Mots, dialogues et phrases du diola fogny', sous: ['joola'] },
  { k: 'moi', l: 'Moi', court: 'Moi', d: 'Mon profil, mes réglages, l’aide', sous: ['moi', 'fiche', 'benevole', 'aide'] },
];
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
  demarches: ['Retraite', 'CAF', 'Logement', 'Impôts', 'Banque', 'Assurance', 'Courrier à comprendre', 'Papiers français', 'Papiers sénégalais', 'Biens au Sénégal', 'Autre chose'],
  sante: ['Hospitalisation', 'Maladie', 'Deuil', 'Besoin de présence', 'Visite à un parent', 'Autre chose'],
  emploi: ['Trouver un stage', 'Trouver un emploi', 'Préparer un entretien', 'Faire mon CV', 'Autre chose'],
  projet: ['Créer mon entreprise', 'Choisir un statut', 'Monter un dossier de financement', 'Autre chose'],
  jeunesse: ['Orientation', 'Programme citoyen', 'Voyage Sénégal 2027', 'Cours du soir', 'Autre chose'],
  famille: ['Fonder un foyer', 'Naissance', 'Baptême', 'Mariage', 'Célébration', 'Autre chose'],
  culture: ['Apprendre le joola', 'Histoire de ma famille', 'Récits des anciens', 'Autre chose'],
  village: ['Séjour au pays', 'Projet au village', 'Autre chose'],
  adhesion: ['Ma carte', 'Ma cotisation', 'Payer pour un parent', 'Une question', 'Autre chose'],
};
