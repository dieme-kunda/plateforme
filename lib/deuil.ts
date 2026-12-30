/**
 * Lot L5 « Deuil » : libellés communs et textes du récit du président (27/12/2026), à relire avec les anciens.
 * Rien n'est inventé : le récit « Accompagner un deuil chez nous » et le guide « Préparer le voyage au pays »
 * reprennent mot pour mot /home/claude/acteurs/COUTUMES-DECES.md (sections 1 à 10).
 */
export type R = Record<string, any>;

export const ETAPES: { k: string; titre: string; court: string; aide: string }[] = [
  { k: 'joindre', titre: 'Les premières personnes à joindre', court: 'Joindre', aide: 'La famille directe, puis les oncles proches et le village ; un référent si la famille le souhaite.' },
  { k: 'decisions', titre: 'Les premières décisions', court: 'Décisions', aide: 'Le lieu du recueillement, le capitaine, le conseil de famille, ici ou au pays.' },
  { k: 'argent', titre: 'L’argent, tout de suite et sans tabou', court: 'Argent', aide: 'Le panier, les enveloppes, les listes par nom de famille, les caisses.' },
  { k: 'foyer', titre: 'Le foyer du recueillement', court: 'Foyer', aide: 'Qui reçoit, qui cuisine, qui organise, quand on se réunit.' },
  { k: 'diffusion', titre: 'Ce qu’on diffuse', court: 'Diffusion', aide: 'L’avis, ce que la famille accepte d’y mettre, le site public.' },
  { k: 'priere', titre: 'La prière et l’inhumation', court: 'Prière', aide: 'Selon le rite de la famille ; le conseil des anciens dit qui peut encadrer.' },
  { k: 'rapatriement', titre: 'Le rapatriement et le séjour au pays', court: 'Au pays', aide: 'Deux équipes en même temps, ici et au Sénégal ; préparer ceux qui partent.' },
  { k: 'quarante', titre: 'Les 40 jours', court: '40 jours', aide: 'La salle, la cérémonie, la charité : la fin du deuil.' },
  { k: 'apres', titre: 'Après : rester reliés', court: 'Après', aide: 'Rembourser ou soulager la famille, remercier, rester reliés.' },
];

export const NATURES: [string, string][] = [
  ['recueillement', 'Le recueillement'], ['priere', 'La prière'], ['inhumation', 'L’inhumation'],
  ['depart_corps', 'Le départ du corps'], ['arrivee_pays', 'L’arrivée au pays'], ['quarante', 'Les 40 jours'],
];
export const libNature = (n: string) => NATURES.find(([k]) => k === n)?.[1] ?? n;

export const ROLES_ANNUAIRE: [string, string][] = [
  ['oncle', 'Oncle'], ['ancien', 'Ancien'], ['religieux', 'Imam ou responsable religieux'], ['referent_pays', 'Référent au pays'],
  ['pompes_funebres', 'Pompes funèbres'], ['rapatriement', 'Service de rapatriement'], ['assurance', 'Assurance'], ['salle', 'Salle'], ['autre', 'Autre'],
];
export const ROLES_APPEL: [string, string][] = [
  ['famille', 'Famille directe'], ['oncle', 'Oncle'], ['village', 'Proche du village'], ['ancien', 'Ancien'],
  ['referent', 'Référent (imam, ancien, personne de confiance)'], ['pays', 'Référent au pays'], ['pompes_funebres', 'Pompes funèbres'],
  ['rapatriement', 'Service de rapatriement'], ['assurance', 'Assurance'], ['salle', 'Salle'], ['autre', 'Autre'],
];
export const libRole = (r: string, liste = ROLES_APPEL) => liste.find(([k]) => k === r)?.[1] ?? r;
/** Seuls ces contacts se transmettent à la famille et au capitaine (jamais un oncle ou un référent). */
export const TRANSMISSIBLES = ['pompes_funebres', 'rapatriement', 'assurance', 'salle', 'pays'];

export const ETATS_APPEL: [string, string][] = [['a_appeler', 'À appeler'], ['appele', 'Appelé, pas joint'], ['joint', 'Joint']];
export const STATUTS_AVIS: Record<string, [string, 'ok' | 'att' | 'err' | '']> = {
  brouillon: ['Brouillon', ''], a_valider: ['Chez la famille, à relire', 'att'], a_corriger: ['Correction demandée', 'err'],
  valide: ['Validé par la famille', 'ok'], diffuse: ['Diffusé', 'ok'], retire: ['Retiré', ''],
};
export const NATURES_ARGENT: Record<string, string> = {
  panier: 'Panier', enveloppe: 'Enveloppe', don: 'Don', depense: 'Dépense', remboursement: 'Remboursement à la famille', soulagement: 'Soulagement de la famille',
};
export const GENRES_TRACE: Record<string, string> = {
  action: 'Action', appel: 'Appel', reponse: 'Réponse notée', tache: 'Tâche', papier: 'Papier', orientation: 'Orientation', diffusion: 'Diffusion', argent: 'Argent', note: 'Note',
};

export const eurD = (n: any) => {
  const x = Math.round(Number(n ?? 0) * 100) / 100;
  return `${x.toLocaleString('fr-FR', Number.isInteger(x) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`;
};
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « lundi 28 décembre » à partir de « 2026-12-28 » (sans décalage de fuseau). */
export const jourFr = (iso?: string | null) => {
  if (!iso) return '';
  const [a, m, j] = iso.slice(0, 10).split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return `${JOURS[d.getUTCDay()]} ${j === 1 ? '1er' : j} ${MOIS[m - 1]}`;
};
export const quandFr = (x: R) => x.quand || [x.jour ? (x.jour_fin && x.jour_fin > x.jour ? `du ${jourFr(x.jour)} au ${jourFr(x.jour_fin)}` : `le ${jourFr(x.jour)}`) : '', x.heure ? `à ${String(x.heure).replace(':00', ' h').replace(':', ' h ')}` : '', x.horaires].filter(Boolean).join(', ');

/* ------------------------------------------------------------------ Heures (lot « deuil ») */
/** Fuseaux proposés pour une date de deuil saisie à l'heure du lieu (la base refuse un fuseau inconnu). */
export const FUSEAUX: [string, string][] = [
  ['Europe/Paris', 'Heure de Paris'], ['Africa/Dakar', 'Heure du Sénégal (Dakar, Ziguinchor)'], ['Africa/Banjul', 'Heure de Gambie'],
  ['Africa/Bissau', 'Heure de Guinée-Bissau'], ['Africa/Bamako', 'Heure du Mali'], ['Africa/Conakry', 'Heure de Guinée'],
];
const tzSur = (tz?: string | null) => { try { Intl.DateTimeFormat('fr-FR', { timeZone: tz || 'Europe/Paris' }); return tz || 'Europe/Paris'; } catch { return 'Europe/Paris'; } };
/** « 21 h » ou « 21 h 05 » à l'heure du fuseau donné. */
export const heureFr = (iso: string | Date, tz?: string | null) => {
  const [h, m] = new Date(iso).toLocaleTimeString('fr-FR', { timeZone: tzSur(tz), hour: '2-digit', minute: '2-digit', hour12: false }).split(':');
  return `${Number(h)} h${m === '00' ? '' : ` ${m}`}`;
};
/** « jeudi 31 décembre à 21 h (20 h chez la famille) » : toujours la date en toutes lettres, l'heure de Paris, et l'heure du lieu de la famille si elle est ailleurs. */
export const momentFr = (iso?: string | null, tzAutre?: string | null, chez = 'chez la famille') => {
  if (!iso) return '';
  const jour = new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).replace(/^(\S+) 1 /, '$1 1er ');
  const p = heureFr(iso, 'Europe/Paris');
  const z = tzSur(tzAutre);
  const a = z !== 'Europe/Paris' ? heureFr(iso, z) : p;
  return `${jour} à ${p}${a !== p ? ` (heure de Paris, ${a} ${chez})` : ''}`;
};

/* ------------------------------------------------------------------ Textes du récit */
export type Bloc = { p?: string; liste?: [string, string][]; numerote?: boolean };
export type Section = { k: string; titre: string; blocs: Bloc[] };

export const MENTION_ANCIENS = 'Récit dicté par le président de Diémé Kunda le 27 décembre 2026. À relire avec les anciens : leur parole passe avant ce texte.';

export const RECIT: Section[] = [
  { k: 'veut', titre: 'Ce qu’on veut', blocs: [
    { p: 'Accompagner le défunt le plus rapidement possible, sans rien précipiter. Des gens viennent de partout : il faut leur laisser le temps de venir se recueillir, et il faut que tout soit organisé.' },
    { p: 'La communauté repose sur un principe : on donne, on reçoit, on donne.' },
  ] },
  { k: 'joindre', titre: '1. Les premières personnes à joindre', blocs: [
    { numerote: true, liste: [
      ['La famille directe', 'les enfants, l’épouse ou le mari. On prend des nouvelles et on comprend la situation.'],
      ['Les oncles proches', 'puis les proches du village du défunt.'],
      ['Les anciens, et l’imam ou le responsable religieux', 'si la famille le souhaite. Selon la famille, le rite est musulman ou chrétien : on regarde avec elle et on respecte ses coutumes.'],
    ] },
  ] },
  { k: 'decisions', titre: '2. Les premières décisions', blocs: [
    { liste: [
      ['Le lieu du recueillement', 'On choisit où les gens viendront présenter leurs condoléances : la maison (on précise laquelle) ou une salle (on donne son nom et son adresse).'],
      ['Le capitaine', 'Une personne de la famille est mandatée pour faire toutes les démarches : certificat de décès à l’hôpital et à la mairie, pompes funèbres, assurances, organisation générale.'],
      ['Le conseil de famille', 'Il se réunit pour savoir ce qui est prévu : y a-t-il une assurance décès ou une garantie de rapatriement ? Le défunt sera-t-il enterré ici ou au pays (Casamance, Dakar) ? Qui part ?'],
      ['Les contacts utiles', 'sont donnés à la famille : pompes funèbres, service de rapatriement, assurances.'],
    ] },
  ] },
  { k: 'argent', titre: '3. L’argent, tout de suite et sans tabou', blocs: [
    { p: 'On l’organise dès le départ, avant l’arrivée des gens. C’est souvent mal fait parce qu’on n’ose pas en parler.' },
    { liste: [
      ['Les enveloppes', 'Chaque village, chaque nom de famille apporte une enveloppe. On la remet généralement avant le départ de la famille.'],
      ['Le panier', 'Dans la coutume, chacun y dépose 10 ou 20 €. Cet argent paie les dépenses de tous les jours tant que les gens sont là.'],
      ['Plusieurs caisses, chacune avec son but', 'la réception au foyer du recueillement (les courses, les repas, de quoi recevoir dignement) ; le rapatriement et l’accompagnement au Sénégal (le transport du corps, les trajets, la réception là-bas) ; le voyage de ceux qui accompagnent (on décide ensemble qui part et comment on finance) ; les 40 jours (la location de la salle et la charité).'],
      ['Si l’argent arrive trop tard', 'on aide la famille à son retour, pour qu’elle rembourse ce qu’elle a avancé, et on la soulage si on le décide.'],
    ] },
  ] },
  { k: 'foyer', titre: '4. Le foyer du recueillement', blocs: [
    { liste: [
      ['La maman', 'reste dans la chambre et reçoit.'],
      ['Les nièces', 'qu’on appelle les assompoul, et les mamans proches font la cuisine pour recevoir les invités. Les enfants y participent aussi.'],
      ['Les oncles', 'donnent les bonnes paroles et aident à organiser.'],
      ['Les réunions', 'on se réunit régulièrement pour décider ensemble.'],
    ] },
  ] },
  { k: 'diffuse', titre: '5. Ce qu’on diffuse à la communauté', blocs: [
    { liste: [
      ['L’avis de décès', 'le lieu du rassemblement avec son adresse (salle ou maison), les dates et les horaires.'],
      ['Un rappel de respect', 'le deuil se respecte. On évite le bruit et les rires, on reste concentré et on garde son énergie pour les rappels et les prières.'],
      ['Un rappel de soutien', 'quand on vient, on n’oublie pas d’apporter quelque chose, un billet, à déposer dans l’urne pour soutenir la famille.'],
      ['Les listes par nom de famille', 'chaque village, chaque nom de famille a sa liste, par exemple la liste Diémé Kunda. On y écrit son nom et on apporte sa participation. Le but n’est pas de savoir qui a donné ou non : la liste permet à la famille de remercier chacun et de citer les noms dans les prières.'],
      ['Les mises à jour', 'la prière, le départ, les 40 jours.'],
    ] },
  ] },
  { k: 'priere', titre: '6. La prière et l’inhumation', blocs: [
    { liste: [
      ['La prière', 'selon le rite de la famille : la salat janaza pour les musulmans, ou la célébration à l’église.'],
      ['Le conseil des anciens', 'dit qui peut encadrer. On parle toujours aux pompes funèbres, à l’imam ou aux anciens.'],
      ['Si l’inhumation a lieu ici', 'on organise avec le cimetière.'],
      ['Si elle a lieu au pays', 'on organise le départ du corps.'],
    ] },
  ] },
  { k: 'pays', titre: '7. Le rapatriement et le séjour au pays', blocs: [
    { p: 'Deux équipes travaillent en même temps, l’une ici, l’autre au Sénégal. On appelle tout de suite le pays pour préparer la réception : l’ambulance ; la morgue si besoin ; la famille prête à recevoir ; un référent sur place qui accueille, accompagne et sait faire les choses ; l’hébergement (où les gens vont dormir, et combien ils seront) ; le transport ; la réception : on sacrifie un bœuf ou un mouton pour recevoir.' },
    { p: 'On prépare ceux qui partent. La plupart sont nés ici. Un ancien leur explique avant le départ comment cela va se passer au village : l’arrivée, les nuits, la toilette du défunt, les gestes spirituels, qui peuvent surprendre ou sembler mal vus au regard de la religion.' },
    { p: 'On s’assoit avec les parents pour savoir ce qu’on peut faire et ce qu’on ne peut pas faire. C’est le meilleur moyen d’éviter le choc entre les générations, les incompréhensions et les conflits. Il ne faut frustrer personne.' },
  ] },
  { k: 'quarante', titre: '8. Les 40 jours', blocs: [
    { p: 'Le 40e jour marque la fin du deuil.' },
    { liste: [
      ['Le rassemblement', 'a lieu dans une salle ou un foyer, souvent à Aulnay. On donne le nom et l’adresse de la salle. La salle se loue : il faut prévoir son prix.'],
      ['La cérémonie', 'les hommes et les femmes se réunissent autour de l’imam. On fait des rappels sur le défunt, on témoigne de ce qu’il était et on prie pour lui.'],
      ['La charité', 'est faite ce jour-là.'],
    ] },
  ] },
  { k: 'apres', titre: '9. Après : rester reliés', blocs: [
    { liste: [
      ['La famille', 'reste connectée à la communauté qui l’a soutenue.'],
      ['Quand un autre deuil touche la communauté', 'on rappelle à ceux qui ont reçu de l’aide qu’il est important d’aller visiter et soutenir à leur tour.'],
    ] },
  ] },
  { k: 'jeunes', titre: '10. Ce que l’on transmet aux jeunes', blocs: [
    { p: 'Au Sénégal, dans la tradition, la mort n’est pas une fin : c’est le début d’un voyage. On le dit simplement aux jeunes avant le départ. Pour tout le reste, ce sont les anciens qui expliquent.' },
  ] },
];

/** Guide « Préparer le voyage au pays » : les passages du récit qui concernent le départ (sections 2, 3, 6, 7, 10). */
export const GUIDE_VOYAGE: Section[] = [
  { k: 'decider', titre: 'Décider ensemble', blocs: [
    { p: 'Le conseil de famille se réunit pour savoir ce qui est prévu : y a-t-il une assurance décès ou une garantie de rapatriement ? Le défunt sera-t-il enterré ici ou au pays (Casamance, Dakar) ? Qui part ?' },
    { p: 'Le voyage de ceux qui accompagnent a sa caisse : on décide ensemble qui part et comment on finance.' },
  ] },
  { k: 'depart', titre: 'Le départ du corps', blocs: [
    { p: 'Si l’inhumation a lieu au pays, on organise le départ du corps. On parle toujours aux pompes funèbres, à l’imam ou aux anciens.' },
  ] },
  { k: 'la-bas', titre: 'Préparer la réception là-bas', blocs: [
    { p: 'Deux équipes travaillent en même temps, l’une ici, l’autre au Sénégal. On appelle tout de suite le pays.' },
    { liste: [
      ['L’ambulance', 'et la morgue si besoin.'],
      ['La famille', 'prête à recevoir.'],
      ['Un référent sur place', 'qui accueille, accompagne et sait faire les choses.'],
      ['L’hébergement', 'où les gens vont dormir, et combien ils seront.'],
      ['Le transport', 'sur place.'],
      ['La réception', 'on sacrifie un bœuf ou un mouton pour recevoir.'],
    ] },
  ] },
  { k: 'partent', titre: 'Préparer ceux qui partent', blocs: [
    { p: 'La plupart sont nés ici. Un ancien leur explique avant le départ comment cela va se passer au village :' },
    { liste: [['L’arrivée', ''], ['Les nuits', ''], ['La toilette du défunt', ''], ['Les gestes spirituels', 'qui peuvent surprendre ou sembler mal vus au regard de la religion.']] },
    { p: 'On s’assoit avec les parents pour savoir ce qu’on peut faire et ce qu’on ne peut pas faire. C’est le meilleur moyen d’éviter le choc entre les générations, les incompréhensions et les conflits. Il ne faut frustrer personne.' },
  ] },
  { k: 'jeunes', titre: 'Ce que l’on transmet aux jeunes', blocs: [
    { p: 'Au Sénégal, dans la tradition, la mort n’est pas une fin : c’est le début d’un voyage. On le dit simplement aux jeunes avant le départ. Pour tout le reste, ce sont les anciens qui expliquent.' },
  ] },
];
