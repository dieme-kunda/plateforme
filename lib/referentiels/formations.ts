// Études, filières et diplômes (France). Liste de départ écrite ici, à faire relire par le pôle Éducation & Jeunesse :
// types de diplômes, spécialités de BUT (24), mentions de licence courantes, BTS, bacs pro et CAP les plus demandés,
// diplômes d'État du soin et du social, classes prépa. La route serveur y ajoute les formations exactes de Parcoursup
// (MESR, Licence Ouverte). Rien n'est imposé : la saisie libre reste possible et elle est proposée au bureau.
// @ts-ignore — extension .ts demandée par Node pour les tests (node --test) ; Next la résout aussi
import { jetons, motsRecherche, noter, sansAccent, type Jeton, type Suggestion } from './texte.ts';

export type Niveau = 'CAP' | 'Bac pro' | 'Bac techno' | 'Bac général' | 'BTS' | 'BUT' | 'Licence' | 'Licence pro' | 'Master' | 'Doctorat'
  | 'Diplôme d’État' | 'Prépa' | 'Santé' | 'École' | 'Titre pro' | 'Diplôme';

const L = (niveau: Niveau, noms: string[]) => noms.map((n) => [n, niveau] as [string, Niveau]);

/** [libellé de la spécialité, niveau]. Le libellé gardé dans la fiche est « Niveau · spécialité ». */
export const FORMATIONS: [string, Niveau][] = [
  ...L('Diplôme', ['CAP', 'BEP', 'Brevet des collèges', 'Bac général', 'Bac technologique', 'Bac professionnel', 'BTS', 'BUT',
    'Licence', 'Licence professionnelle', 'Master', 'Doctorat', 'DEUST', 'DUT (ancien diplôme)', 'Bachelor', 'MBA', 'DCG (comptabilité et gestion)', 'DSCG',
    'DN MADE (métiers d’art et du design)', 'BPJEPS (animation, sport)', 'BAFA', 'Titre professionnel', 'CQP (certificat de qualification professionnelle)',
    'Capacité en droit', 'DAEU (diplôme d’accès aux études universitaires)']),
  ...L('Bac général', ['Mathématiques', 'Physique-chimie', 'Sciences de la vie et de la Terre (SVT)', 'Sciences économiques et sociales (SES)',
    'Histoire-géographie, géopolitique et sciences politiques (HGGSP)', 'Humanités, littérature et philosophie (HLP)', 'Langues, littératures et cultures étrangères (LLCER)',
    'Numérique et sciences informatiques (NSI)', 'Sciences de l’ingénieur (SI)', 'Arts']),
  ...L('Bac techno', ['STMG (management et gestion)', 'STI2D (industrie et développement durable)', 'ST2S (santé et social)', 'STL (laboratoire)',
    'STD2A (design et arts appliqués)', 'STHR (hôtellerie et restauration)', 'STAV (agronomie et vivant)', 'S2TMD (théâtre, musique, danse)']),
  ...L('BUT', ['Carrières juridiques', 'Carrières sociales', 'Chimie', 'Génie biologique', 'Génie chimique, génie des procédés', 'Génie civil, construction durable',
    'Génie électrique et informatique industrielle (GEII)', 'Génie industriel et maintenance (GIM)', 'Génie mécanique et productique (GMP)',
    'Gestion administrative et commerciale des organisations (GACO)', 'Gestion des entreprises et des administrations (GEA)', 'Hygiène, sécurité, environnement (HSE)',
    'Informatique', 'Information-communication', 'Management de la logistique et des transports (MLT)', 'Mesures physiques',
    'Métiers de la transition et de l’efficacité énergétiques (MT2E)', 'Métiers du multimédia et de l’internet (MMI)', 'Packaging, emballage et conditionnement',
    'Qualité, logistique industrielle et organisation (QLIO)', 'Réseaux et télécommunications', 'Science des données', 'Science et génie des matériaux',
    'Techniques de commercialisation (TC)']),
  ...L('Licence', ['Administration économique et sociale (AES)', 'Administration publique', 'Arts plastiques', 'Arts du spectacle', 'Biologie', 'Chimie', 'Droit',
    'Économie', 'Économie et gestion', 'Électronique, énergie électrique, automatique', 'Géographie et aménagement', 'Gestion', 'Histoire', 'Histoire de l’art et archéologie',
    'Informatique', 'Information et communication', 'Langues étrangères appliquées (LEA)', 'Langues, littératures et civilisations étrangères et régionales (LLCER)',
    'Lettres', 'Mathématiques', 'Mathématiques et informatique appliquées aux sciences humaines et sociales (MIASHS)', 'Mécanique', 'Musicologie', 'Philosophie',
    'Physique', 'Physique, chimie', 'Psychologie', 'Sciences de l’éducation', 'Sciences de la vie', 'Sciences de la vie et de la Terre', 'Sciences pour l’ingénieur',
    'Sciences sanitaires et sociales', 'Sciences sociales', 'Science politique', 'Sociologie', 'Sciences du langage', 'Génie civil',
    'Sciences et techniques des activités physiques et sportives (STAPS)']),
  ...L('Santé', ['PASS (parcours d’accès spécifique santé)', 'L.AS (licence accès santé)', 'Médecine', 'Pharmacie', 'Odontologie (dentaire)', 'Maïeutique (sage-femme)',
    'Masso-kinésithérapie', 'Ergothérapie', 'Psychomotricité', 'Orthophonie', 'Manipulateur en électroradiologie médicale']),
  ...L('Diplôme d’État', ['Infirmier (IFSI)', 'Aide-soignant (DEAS)', 'Auxiliaire de puériculture (DEAP)', 'Accompagnant éducatif et social (DEAES)',
    'Éducateur spécialisé (DEES)', 'Éducateur de jeunes enfants (DEEJE)', 'Assistant de service social (DEASS)', 'Moniteur-éducateur (DEME)', 'Ambulancier (DEA)',
    'Technicien de l’intervention sociale et familiale (DETISF)', 'Conseiller en économie sociale familiale (DECESF)']),
  ...L('BTS', ['Management commercial opérationnel (MCO)', 'Négociation et digitalisation de la relation client (NDRC)', 'Services informatiques aux organisations (SIO)',
    'Comptabilité et gestion (CG)', 'Gestion de la PME (GPME)', 'Support à l’action managériale (SAM)', 'Commerce international', 'Communication', 'Tourisme',
    'Banque, conseiller de clientèle', 'Assurance', 'Professions immobilières', 'Gestion des transports et logistique associée (GTLA)',
    'Management en hôtellerie-restauration (MHR)', 'Économie sociale familiale (ESF)', 'Services et prestations des secteurs sanitaire et social (SP3S)',
    'Opticien-lunetier', 'Métiers de l’esthétique-cosmétique-parfumerie (MECP)', 'Métiers de la coiffure', 'Analyses de biologie médicale', 'Bioanalyses et contrôles',
    'Électrotechnique', 'Systèmes numériques', 'Conception et réalisation de systèmes automatiques (CRSA)', 'Maintenance des systèmes (MS)',
    'Fluides, énergies, domotique (FED)', 'Bâtiment', 'Travaux publics', 'Management économique de la construction', 'Maintenance des véhicules',
    'Conception des produits industriels', 'Assistance technique d’ingénieur', 'Collaborateur juriste notarial', 'Métiers de l’audiovisuel',
    'Management opérationnel de la sécurité', 'Pilotage de procédés', 'Métiers de la chimie']),
  ...L('Bac pro', ['Métiers du commerce et de la vente', 'Métiers de l’accueil', 'Assistance à la gestion des organisations et de leurs activités (AGORA)', 'Logistique',
    'Organisation de transport de marchandises', 'Accompagnement, soins et services à la personne (ASSP)', 'Animation enfance et personnes âgées (AEPA)',
    'Métiers de l’électricité et de ses environnements connectés (MELEC)', 'Maintenance des systèmes de production connectés (MSPC)', 'Maintenance des véhicules',
    'Technicien d’études du bâtiment', 'Technicien du bâtiment : organisation et réalisation du gros œuvre', 'Aménagement et finition du bâtiment',
    'Installateur en chauffage, climatisation et énergies renouvelables', 'Technicien menuisier agenceur', 'Travaux publics', 'Cuisine',
    'Commercialisation et services en restauration', 'Métiers de la sécurité', 'Cybersécurité, informatique et réseaux, électronique (CIEL)',
    'Hygiène, propreté, stérilisation', 'Esthétique cosmétique parfumerie', 'Métiers de la coiffure', 'Conducteur transport routier marchandises',
    'Boulanger-pâtissier', 'Boucher-charcutier-traiteur', 'Métiers de la mode – vêtements', 'Réparation des carrosseries',
    'Conduite et gestion de l’entreprise agricole (CGEA)']),
  ...L('CAP', ['Accompagnant éducatif petite enfance (AEPE)', 'Cuisine', 'Commercialisation et services en hôtel-café-restaurant', 'Production et service en restaurations',
    'Boulanger', 'Pâtissier', 'Boucher', 'Métiers de la coiffure', 'Esthétique, cosmétique, parfumerie', 'Électricien', 'Maçon', 'Plâtrier-plaquiste',
    'Peintre applicateur de revêtements', 'Carreleur mosaïste', 'Menuisier fabricant', 'Menuisier installateur', 'Monteur en installations sanitaires',
    'Monteur en installations thermiques', 'Couvreur', 'Charpentier bois', 'Serrurier métallier', 'Maintenance des véhicules', 'Équipier polyvalent du commerce',
    'Opérateur / opératrice logistique', 'Agent de sécurité', 'Conducteur livreur de marchandises', 'Agent accompagnant au grand âge', 'Fleuriste',
    'Jardinier paysagiste', 'Agent de propreté et d’hygiène', 'Réparation des carrosseries', 'Métiers de la mode – vêtement flou']),
  ...L('Prépa', ['MPSI', 'PCSI', 'PTSI', 'MP2I', 'BCPST', 'TSI', 'ECG (économique et commerciale générale)', 'ECT (économique et commerciale technologique)',
    'Hypokhâgne, khâgne (lettres)', 'ATS']),
  ...L('École', ['École d’ingénieurs', 'École de commerce', 'Sciences Po (IEP)', 'École d’architecture', 'École des beaux-arts', 'École de journalisme',
    'École du paramédical', 'École de travail social', 'Institut de formation en soins infirmiers (IFSI)']),
  ...L('Titre pro', ['Assistant de vie aux familles (ADVF)', 'Secrétaire assistant', 'Agent de propreté et d’hygiène', 'Préparateur de commandes en entrepôt',
    'Cariste d’entrepôt', 'Vendeur conseil en magasin', 'Employé commercial en magasin', 'Gestionnaire de paie', 'Comptable assistant', 'Développeur web et web mobile',
    'Conseiller en insertion professionnelle', 'Agent de restauration', 'Cuisinier', 'Serveur en restauration', 'Électricien d’équipement du bâtiment',
    'Conducteur du transport routier de marchandises sur porteur', 'Agent de sûreté et de sécurité privée']),
];

/** Le niveau proposé d'après la classe choisie (ChoixClasse) : « BTS » → BTS, « Licence 2 » → Licence… */
export function niveauDeClasse(classe?: string | null): Niveau | null {
  const k = sansAccent(classe ?? '');
  if (!k || /\((senegal|belgique)/.test(k)) return null; // autres systèmes : pas de liste de spécialités ici
  if (k.startsWith('bts')) return 'BTS';
  if (k.startsWith('but')) return 'BUT';
  if (k.startsWith('licence')) return 'Licence';
  if (k.startsWith('master') || k.startsWith('doctorat')) return 'Master';
  if (k.startsWith('cap')) return 'CAP';
  if (k.startsWith('prepa')) return 'Prépa';
  if (k.startsWith('pass') || k.startsWith('l.as')) return 'Santé';
  if (k.startsWith('ecole d') && /infirmier|ifsi/.test(k)) return 'Diplôme d’État';
  if (k.startsWith('ecole')) return 'École';
  if (k.startsWith('formation') || k.startsWith('apprentissage')) return 'Titre pro';
  if (/professionnelle/.test(k)) return 'Bac pro';
  if (/technologique/.test(k)) return 'Bac techno';
  if (/generale/.test(k)) return 'Bac général';
  return null;
}

type Entree = { nom: string; niveau: Niveau; js: Jeton[] };
let index: Entree[] | null = null;

/** Recherche locale. `niveau` : la liste du niveau d'abord (puis les autres, moins haut). */
export function chercherFormationsLocales(q: string, niveau?: Niveau | null, n = 8): Suggestion[] {
  const mots = motsRecherche(q);
  if (!mots.length) return [];
  if (!index) index = FORMATIONS.map(([nom, niv]) => ({ nom, niveau: niv, js: jetons(`${nom} ${niv}`) }));
  return index
    // le bonus du niveau ne s'ajoute qu'à une formation qui correspond (sinon « xyz » ressortait tous les BTS)
    .map((e) => ({ e, note: noter(`${e.nom} ${e.niveau}`, mots, e.js) }))
    .filter((x) => x.note >= 0)
    .map((x) => ({ ...x, note: x.note + (niveau && x.e.niveau === niveau ? 30 : 0) }))
    .sort((a, b) => b.note - a.note)
    .slice(0, n)
    .map(({ e }) => ({
      cle: `f-${e.niveau}-${e.nom}`, titre: e.niveau === 'Diplôme' ? e.nom : `${e.niveau} · ${e.nom}`,
      detail: e.niveau === 'Diplôme' ? 'Diplôme' : undefined,
      valeur: e.niveau === 'Diplôme' ? e.nom : `${e.niveau} · ${e.nom}`, donnees: { niveau: e.niveau, specialite: e.nom },
    }));
}
