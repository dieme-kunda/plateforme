// Composants communs du nouveau back-office (développeur B). Importer aussi une fois '@/components/bo/commun/commun.css'
// (la coquille de app/admin/page.tsx le fait déjà).
export { default as Icone, ICONE_TYPE } from './Icone';
export { default as Etiquette, TuileType } from './Etiquette';
export { default as Legende } from './Legende';
export { default as Avatar, QuiFait, type TailleAvatar } from './Avatar';
export { BandeauFait, FournisseurBandeau, useBandeau } from './Bandeau';
export { default as EnTetePage } from './EnTetePage';
export { default as CarteAction, BoutonAction, type ActionCarte } from './CarteAction';
export { PastilleDemarche, PastilleEtat, PastilleCestA, PastilleAlerte } from './Pastilles';
export { default as Avancement, compter, phraseAvancement, type Compte } from './Avancement';
export { default as Feuille } from './Feuille';
export { default as Bientot } from './Bientot';
