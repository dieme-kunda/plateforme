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
 *              - les activités (nouvelle activité, annulée, inscription, accompagnement), les annonces de la maison et
 *                « Pour vous » : décision du président du 28/12 (« Tout sonne tout de suite ») — si elles partent tout de suite,
 *                elles doivent aussi sonner sur iPhone (en 'normal', l'iPhone les range sans son).
 *   'normal' = ce qui peut attendre :
 *              - le résumé de nuit et tout résumé (catégorie resume, type resume.*) ;
 *              - un nouveau membre (une nouvelle pour l'équipe, pas une alerte ; par défaut au résumé).
 *   Dans le doute : 'normal' (une sonnerie inutile fait couper les notifications).
 * Les heures calmes, le plafond du jour et les catégories coupées sont décidés AVANT, par la base (_notif_trier) : cette règle ne
 * change jamais QUI reçoit ni QUAND, seulement la façon dont le téléphone présente ce qui part.
 */
export type UrgencePush = 'high' | 'normal';

type Notif = { type?: string | null; categorie?: string | null; priorite?: number | null; urgente?: boolean | null };

const SONNE = new Set(['messages', 'demandes', 'famille', 'equipe', 'engagement', 'activites', 'annonces', 'ressources']);
const RESUME = new Set(['resume']);
const NOUVELLES = new Set(['membre.nouveau']);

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
