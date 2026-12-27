// HelloAsso Checkout (API v5), côté serveur uniquement.
// Variables Vercel : HELLOASSO_CLIENT_ID, HELLOASSO_CLIENT_SECRET, HELLOASSO_ORG_SLUG,
// HELLOASSO_SANDBOX=1 pour l'environnement de test, HELLOASSO_RAPPROCHEMENT_SECRET (même valeur que dans la base).
// Tant que les identifiants ne sont pas posés, le paiement en ligne reste masqué.
// HELLOASSO_PAUSE=1 (ou true, oui) : paiement en ligne en pause même avec les identifiants (compte sans RIB,
// HelloAsso répond « échec ») ; les écrans disent « bientôt ouvert, payez au forum » et rien n'est appelé chez HelloAsso.

const prod = process.env.HELLOASSO_SANDBOX !== '1';
const API = prod ? 'https://api.helloasso.com' : 'https://api.helloasso-sandbox.com';

/** Identifiants posés : de quoi vérifier auprès de HelloAsso un paiement déjà fait (retour, notification). */
export const helloassoConfigure = () =>
  !!(process.env.HELLOASSO_CLIENT_ID && process.env.HELLOASSO_CLIENT_SECRET && process.env.HELLOASSO_ORG_SLUG && process.env.HELLOASSO_RAPPROCHEMENT_SECRET);
export const helloassoEnPause = () => /^(1|true|oui|yes)$/i.test((process.env.HELLOASSO_PAUSE ?? '').trim());
/** Paiement en ligne proposé aux familles : identifiants posés et pas de pause. */
export const helloassoActif = () => !helloassoEnPause() && helloassoConfigure();
export const jetonRapprochement = () => process.env.HELLOASSO_RAPPROCHEMENT_SECRET ?? '';
export const modeTest = () => !prod;

let cache: { jeton: string; fin: number } | null = null;

async function jetonAcces(): Promise<string> {
  if (cache && cache.fin > Date.now() + 60_000) return cache.jeton;
  const r = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.HELLOASSO_CLIENT_ID!, client_secret: process.env.HELLOASSO_CLIENT_SECRET! }),
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`HelloAsso refuse la connexion (${r.status}) ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  cache = { jeton: j.access_token, fin: Date.now() + Number(j.expires_in ?? 1800) * 1000 };
  return cache.jeton;
}

const org = () => encodeURIComponent(process.env.HELLOASSO_ORG_SLUG!);

export type Intention = { id: number; redirectUrl: string };

/** Dates des mensualités suivantes (AAAA-MM-JJ), au même jour du mois, plafonné au 28 pour exister chaque mois. */
export function datesMensuelles(k: number, depuis = new Date()): string[] {
  const j = Math.min(28, depuis.getDate());
  return Array.from({ length: k }, (_, i) => {
    const d = new Date(Date.UTC(depuis.getFullYear(), depuis.getMonth() + i + 1, j));
    return d.toISOString().slice(0, 10);
  });
}

export async function creerCheckout(p: {
  montantCents: number; libelle: string; don: boolean; ref: string;
  /** Nombre de mensualités (1 = paiement simple). La 1re est débitée tout de suite, les suivantes le même jour des mois suivants. */
  echeances?: number;
  retour: string; erreur: string; abandon: string;
  payeur?: { prenom?: string | null; nom?: string | null; email?: string | null };
}): Promise<Intention> {
  const n = Math.min(12, Math.max(1, Math.round(p.echeances ?? 1)));
  const payer: Record<string, string> = {};
  if (p.payeur?.prenom) payer.firstName = p.payeur.prenom;
  if (p.payeur?.nom) payer.lastName = p.payeur.nom;
  if (p.payeur?.email) payer.email = p.payeur.email;
  const r = await fetch(`${API}/v5/organizations/${org()}/checkout-intents`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await jetonAcces()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      totalAmount: p.montantCents * n, initialAmount: p.montantCents, itemName: p.libelle.slice(0, 250),
      ...(n > 1 ? { terms: datesMensuelles(n - 1).map((date) => ({ amount: p.montantCents, date })) } : {}),
      backUrl: p.abandon, errorUrl: p.erreur, returnUrl: p.retour, containsDonation: p.don,
      ...(Object.keys(payer).length ? { payer } : {}),
      metadata: { ref: p.ref },
    }),
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`HelloAsso n’a pas ouvert le paiement (${r.status}) ${(await r.text()).slice(0, 500)}`);
  return r.json();
}

// L'état fait foi seulement s'il vient de HelloAsso : une commande (order) existe quand le paiement est autorisé
export type Checkout = {
  id: number; totalAmount?: number; metadata?: Record<string, unknown>;
  order?: { id: number; payments?: { id?: number; amount?: number; state?: string }[] } | null;
};

/** Écrit le reçu (paiement simple) ou ouvre l'échéancier puis un reçu par mensualité encaissée. Rejouable sans doublon. */
export async function confirmerTout(sb: { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }, intent: number, c: Checkout) {
  const { data, error } = await sb.rpc('confirmer_paiement_en_ligne', argumentsConfirmation(intent, c));
  if (error) throw new Error(error.message);
  let recu = (data as string | null) ?? null;
  for (const x of c.order?.payments ?? []) {
    if (!x.id || !(x.state === 'Authorized' || x.state === 'Registered')) continue;
    const e = await sb.rpc('confirmer_echeance', { p_intent: intent, p_payment: x.id, p_montant_cents: x.amount ?? 0, p_jeton: jetonRapprochement() });
    if (e.error && !/confirmer_echeance|PGRST202/.test(e.error.message)) throw new Error(e.error.message);
    if (!recu && e.data) recu = e.data as string;
  }
  return recu;
}

// Payé = une commande existe ET un paiement est autorisé (un prélèvement SEPA en attente ne compte pas)
export const paiementAutorise = (c: Checkout) => !!c.order?.id && !!c.order.payments?.some((x) => x.state === 'Authorized' || x.state === 'Registered');

// Confirmation : le montant comparé est celui de l'intention créée par notre serveur ; la référence doit être la nôtre
export const argumentsConfirmation = (intent: number, c: Checkout) => ({
  p_intent: intent, p_order: c.order!.id, p_montant_cents: c.totalAmount ?? 0,
  p_ref: typeof c.metadata?.ref === 'string' ? c.metadata.ref : null, p_jeton: jetonRapprochement(),
});

export async function lireCheckout(id: number | string): Promise<Checkout> {
  const r = await fetch(`${API}/v5/organizations/${org()}/checkout-intents/${encodeURIComponent(String(id))}`, {
    headers: { Authorization: `Bearer ${await jetonAcces()}` }, cache: 'no-store',
  });
  if (!r.ok) throw new Error(`HelloAsso ne répond pas (${r.status}) ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

// ---------- Lecture pour le back-office (paiements, versements, campagnes) ----------
async function lire(chemin: string): Promise<any> {
  const r = await fetch(`${API}/v5/organizations/${org()}${chemin}`, { headers: { Authorization: `Bearer ${await jetonAcces()}` }, cache: 'no-store' });
  if (!r.ok) throw new Error(`HelloAsso (${r.status}) ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

export type PaiementHA = {
  id: number; montant: number; date: string; etat: string; versement: string; dateVersement: string | null;
  payeur: string; email: string | null; campagne: string | null; typeCampagne: string | null;
  commande: number | null; recu: string | null; moyen: string | null;
};
export type CampagneHA = { slug: string; type: string; titre: string; etat: string; url: string | null; debut: string | null; fin: string | null };

/** Jusqu'à `max` paiements, du plus récent au plus ancien. */
export async function lirePaiements(max = 500): Promise<{ paiements: PaiementHA[]; complet: boolean }> {
  const res: PaiementHA[] = [];
  let suite: string | undefined;
  for (let i = 0; i < Math.ceil(max / 100); i++) {
    const q = new URLSearchParams({ pageSize: '100', sortOrder: 'Desc' });
    if (suite) q.set('continuationToken', suite);
    const j = await lire(`/payments?${q}`);
    const lot: any[] = j.data ?? [];
    for (const p of lot) {
      const payeur = [p.payer?.firstName, p.payer?.lastName].filter(Boolean).join(' ') || p.payer?.company || '—';
      res.push({
        id: p.id, montant: (p.amount ?? 0) / 100, date: p.date, etat: p.state ?? 'Unknown',
        versement: p.cashOutState ?? 'Unknown', dateVersement: p.cashOutDate ?? null,
        payeur, email: p.payer?.email ?? null,
        campagne: p.order?.formName ?? p.order?.formSlug ?? null, typeCampagne: p.order?.formType ?? null,
        commande: p.order?.id ?? null, recu: p.paymentReceiptUrl ?? null, moyen: p.paymentMeans ?? null,
      });
    }
    suite = j.pagination?.continuationToken;
    if (lot.length < 100 || !suite) return { paiements: res, complet: true };
  }
  return { paiements: res, complet: false };
}

export async function lireCampagnes(): Promise<CampagneHA[]> {
  const j = await lire('/forms?pageSize=100');
  return (j.data ?? []).map((f: any) => ({
    slug: f.formSlug, type: f.formType, titre: f.title ?? f.formSlug, etat: f.state ?? '',
    url: f.url ?? null, debut: f.startDate ?? null, fin: f.endDate ?? null,
  }));
}
