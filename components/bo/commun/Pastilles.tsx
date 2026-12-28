// Pastilles d'état : démarches de la famille (à faire, en cours, fait, bloqué, plus tard), état d'une demande
// (Reçue, Suivie par…, Réglée / Fermée : …) et « C'est à ». Toujours une icône + un mot ; les mots viennent de lib/bo/lexique.ts.
import type { CestA, EtatDemande, EtatDemarche } from '@/lib/bo/types';
import { C_EST_A, ETATS, ETATS_DEMARCHE } from '@/lib/bo/lexique';
import Icone from './Icone';

const ICONE_DEMARCHE: Record<EtatDemarche, string> = { a_faire: 'liste', en_cours: 'horloge', fait: 'coche', bloque: 'alerte', plus_tard: 'calendrier' };

/** `cote="famille"` donne les mots de la famille (« J'y travaille », « Je bloque »). `motif` s'ajoute pour « Bloqué ». */
export function PastilleDemarche({ etat, cote = 'equipe', motif }: { etat: EtatDemarche; cote?: 'equipe' | 'famille'; motif?: string }) {
  return <span className={`bo-pastille d-${etat}`}><Icone n={ICONE_DEMARCHE[etat]} />{ETATS_DEMARCHE[etat][cote]}{motif ? ` : ${motif}` : ''}</span>;
}

/** État d'une demande. Passez `mot` = `etat_mot` de la base (« Suivie par Kady », « Fermée : sans nouvelles ») : il l'emporte. */
export function PastilleEtat({ etat, mot }: { etat: EtatDemande; mot?: string | null }) {
  const texte = mot || ETATS[etat];
  const fermee = etat === 'terminee' && /^ferm/i.test(texte);
  const icone = etat === 'recue' ? 'demandes' : etat === 'suivie' ? 'moi' : fermee ? 'cadenas' : 'coche';
  return <span className={`bo-pastille e-${fermee ? 'fermee' : etat}`}><Icone n={icone} />{texte}</span>;
}

/** « C'est à » : `mot` = `c_est_a_mot` de la base (« nous, aujourd'hui », « Consulat général… ») ; sinon le lexique. */
export function PastilleCestA({ a, mot, cote = 'equipe', prefixe = true }: { a: CestA; mot?: string | null; cote?: 'equipe' | 'famille'; prefixe?: boolean }) {
  const icone = a === 'nous' ? 'accueil' : a === 'famille' ? 'moi' : a === 'pole' ? 'pole' : 'lien-ext';
  const debut = a === 'organisme' ? 'On attend : ' : 'C’est à '; // « C'est à nous, aujourd'hui », « On attend : Consulat général… »
  const texte = mot ? `${prefixe && cote === 'equipe' ? debut : ''}${mot}` : C_EST_A[a][cote];
  return <span className={`bo-pastille c-${a}`}><Icone n={icone} />{texte}</span>;
}

/** Pastille libre d'alerte : « Urgent », « En retard de 2 j », « Bloquée depuis 3 jours » (icône alerte + mot). */
export function PastilleAlerte({ mot, forte }: { mot: string; forte?: boolean }) {
  return <span className={`bo-pastille ${forte ? 'urgent' : 'retard'}`}><Icone n="alerte" />{mot}</span>;
}
