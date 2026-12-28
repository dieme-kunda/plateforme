/**
 * Quelle « urgence » Web Push donner à une notification (notifications_activation, 28/12, constat de 18 h 21).
 * UNE SEULE RÈGLE, utilisée par /api/notifier (envoi toutes les 2 minutes) et /api/notifier/essai (essai immédiat).
 *
 * Pourquoi : chez Apple, urgency 'normal' devient apns-priority 5 = livraison « économe » : la notification arrive, mais souvent
 * sans son ni bannière, ou rangée dans le résumé programmé. Le président a reçu un essai sur son iPhone (iOS 18.7) sans sonnerie.
 * Sur Android (FCM), 'high' réveille le téléphone tout de suite ; 'normal' peut attendre que le téléphone sorte de veille.
 *
 *   'high'   = ce qui doit SONNER :
 *              - deuil, urgence, décès, et tout ce que la base marque urgent ou priorité 2 ;
 *              - la notification de test (test.notification, compte.essai) : la personne veut savoir si ça sonne ;
 *              - les messages privés et de groupe (catégorie messages) ;
 *              - les réponses et suites d'une demande, le compte (demandes), la famille, le pôle et le bureau (equipe),
 *                l'engagement bénévole ;
 *              - les rappels (tout type qui contient « rappel » : rappel du jour même, visite, demande) ;
 *              - les activités qui changent pour la personne (annulée, inscription, accompagnement).
 *   'normal' = ce qui peut attendre (résumés) :
 *              - le résumé de nuit et tout résumé (catégorie resume, type resume.*) ;
 *              - les annonces générales et « Pour vous » (annonces, ressources) ;
 *              - une nouvelle activité publiée, un nouveau membre (ce sont des nouvelles, pas des alertes).
 *   Dans le doute : 'normal' (une sonnerie inutile fait couper les notifications).
 * Les heures calmes, le plafond du jour et les catégories coupées sont décidés AVANT, par la base (_notif_trier) : cette règle ne
 * change jamais QUI reçoit ni QUAND, seulement la façon dont le téléphone présente ce qui part.
 */
export type UrgencePush = 'high' | 'normal';

type Notif = { type?: string | null; categorie?: string | null; priorite?: number | null; urgente?: boolean | null };

const SONNE = new Set(['messages', 'demandes', 'famille', 'equipe', 'engagement', 'activites']);
const RESUME = new Set(['resume', 'annonces', 'ressources']);
const NOUVELLES = new Set(['activite.publiee', 'membre.nouveau', 'publication.nouvelle']);

export function urgencePush(n: Notif): UrgencePush {
  const type = n.type ?? '';
  const cat = n.categorie ?? '';
  if (n.urgente || n.priorite === 2) return 'high';
  if (/^(deuil|urgence|deces)\./.test(type)) return 'high';
  if (type === 'test.notification' || type === 'compte.essai') return 'high';
  if (cat === 'resume' || type.startsWith('resume.')) return 'normal';
  if (RESUME.has(cat)) return 'normal';
  if (NOUVELLES.has(type)) return 'normal';
  if (type.includes('rappel')) return 'high';
  if (SONNE.has(cat)) return 'high';
  return 'normal';
}
