'use client';
// « Mise en service du courrier » (lot L13) : la liste exacte de ce que le président fait lui-même (Brevo, Vercel, DNS,
// webhook, secret), avec la valeur de chaque enregistrement. Aucune clé n'est affichée ni gardée : la page dit seulement
// si chaque variable est posée (oui / non) et compte les e-mails envoyés et reçus.
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate } from '@/lib/donnees';
import { Ico, copier } from '@/components/admin/outils';
import { toast } from '@/components/Toast';
import { absente } from './commun';
import './courrier.css';

type Etat = { domaine_reponses: string; domaine_envoi: string; pole_defaut: string; poles: { id: string; pole_nom: string; nom: string; email: string; a_trier: string }[];
  envoyes_7j: number; recus_7j: number; a_trier: number; brouillons_en_attente: number; dernier_recu_le?: string | null; dernier_envoye_le?: string | null };
type Serveur = { brevo: boolean; secret: boolean; service: boolean; pause: boolean; webhook: string };

function Copie({ t }: { t: string }) {
  return <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><code>{t}</code>
    <button type="button" className="cr-lien" style={{ minHeight: 32 }} onClick={async () => { if (await copier(t)) toast('Copié.'); }} aria-label={`Copier ${t}`}>Copier</button></span>;
}
const Oui = ({ ok, oui, non }: { ok?: boolean; oui: string; non: string }) => <span className={`cr-pastille ${ok ? 'ok' : 'att'}`}><Ico n={ok ? 'ok' : 'alerte'} taille={18} />{ok ? oui : non}</span>;

export default function MiseEnService() {
  const sb = createClient();
  const [e, setE] = useState<Etat | null>(null);
  const [s, setS] = useState<Serveur | null>(null);
  const [err, setErr] = useState('');
  const [secret, setSecret] = useState('');
  useEffect(() => {
    sb.rpc('courrier_etat').then(({ data, error }) => {
      if (error) setErr(absente(error) ? 'Le courrier extérieur n’est pas encore installé dans la base (fichier v8_L13_courrier.sql).' : 'Cette page est réservée à la présidence.');
      else setE(data as Etat);
    });
    fetch('/api/courrier/etat').then((r) => (r.ok ? r.json() : null)).then((j) => setS(j)).catch(() => setS(null));
  }, [sb]);
  const generer = () => {
    const b = new Uint8Array(32); crypto.getRandomValues(b);
    setSecret(Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''));
  };

  if (err) return <div className="ad-page cr"><h2 className="cr-titre" style={{ fontSize: 29 }}>Mise en service du courrier</h2><div className="cr-carte"><p>{err}</p></div></div>;
  if (!e) return <div className="ad-page cr"><h2 className="cr-titre" style={{ fontSize: 29 }}>Mise en service du courrier</h2><div className="cr-squelette" /></div>;
  const dom = e.domaine_envoi, rep = e.domaine_reponses;
  const sousDomaine = rep.endsWith(`.${dom}`) ? rep.slice(0, -dom.length - 1) : rep;
  const webhook = s?.webhook ?? `https://${dom}/api/courrier/entrant`;
  const jsonWebhook = JSON.stringify({ type: 'inbound', events: ['inboundEmailProcessed'], url: webhook, domain: rep, description: 'Courrier Diémé Kunda', auth: { type: 'bearer', token: 'VOTRE_SECRET' } }, null, 2);
  const curl = `curl -X POST https://api.brevo.com/v3/webhooks \\\n  -H "api-key: VOTRE_CLE_BREVO" -H "content-type: application/json" \\\n  -d '${JSON.stringify({ type: 'inbound', events: ['inboundEmailProcessed'], url: webhook, domain: rep, description: 'Courrier Diémé Kunda', auth: { type: 'bearer', token: 'VOTRE_SECRET' } })}'`;
  const pret = !!s && s.brevo && s.secret && s.service && !s.pause;

  return (
    <div className="ad-page cr">
      <div className="cr-tete"><div><h2 className="cr-titre" style={{ fontSize: 29 }}>Mise en service du courrier</h2>
        <p className="cr-meta">Ce que vous faites vous-même, une fois, pour que les pôles écrivent aux services et reçoivent leurs réponses dans les dossiers. Aucune clé n’apparaît ici : la page dit seulement si chaque réglage est posé.</p></div></div>

      <section className="cr-carte" aria-labelledby="cr-t-etat">
        <h3 id="cr-t-etat">Où en est-on ?</h3>
        <div className="cr-actions">
          <Oui ok={s?.brevo} oui="Clé Brevo posée" non="Clé Brevo absente" />
          <Oui ok={s?.service} oui="Clé de service posée" non="Clé de service absente" />
          <Oui ok={s?.secret} oui="Secret du webhook posé" non="Secret du webhook absent" />
          {s?.pause && <span className="cr-pastille att">Envoi en pause (COURRIER_PAUSE)</span>}
        </div>
        <p>{pret ? 'Tout est posé côté Vercel. Il reste à vérifier les DNS et le webhook chez Brevo (étapes 2 à 5), puis à faire l’essai (étape 6).' : 'Tant que la clé Brevo manque, un message écrit à un service reste en brouillon, avec le message « L’envoi d’e-mails n’est pas encore branché ». Rien ne casse.'}</p>
        <p className="cr-meta">7 derniers jours : {e.envoyes_7j} envoyé{e.envoyes_7j > 1 ? 's' : ''}, {e.recus_7j} reçu{e.recus_7j > 1 ? 's' : ''} · {e.a_trier} à trier · {e.brouillons_en_attente} brouillon{e.brouillons_en_attente > 1 ? 's' : ''} en attente de la clé
          {e.dernier_recu_le ? ` · dernier e-mail reçu le ${fmtDate(e.dernier_recu_le, { dateStyle: 'medium', timeStyle: 'short' })}` : ' · aucun e-mail reçu pour l’instant'}.</p>
      </section>

      <ol className="cr-etapes cr-carte" style={{ paddingTop: 22 }}>
        <li className={s?.brevo ? 'fait' : ''}>
          <h3>Brevo : la clé d’envoi</h3>
          <p>Brevo (compte de la maison) › menu du compte › <b>SMTP et API</b> › onglet <b>Clés API</b> › « Générer une nouvelle clé API ». Nommez-la « Courrier Diémé Kunda ».</p>
          <p>Vercel › projet dieme-kunda › Settings › <b>Environment Variables</b> (Production) : ajoutez <Copie t="BREVO_API_KEY" /> avec la clé, cochée « Sensitive ». C’est la même clé que pour les notifications par e-mail : si elle est déjà posée, rien à faire.</p>
        </li>
        <li>
          <h3>Brevo : authentifier {dom} pour l’envoi</h3>
          <p>Brevo › <b>Expéditeurs, domaines et IP dédiées</b> › Domaines › « Ajouter un domaine » › <Copie t={dom} /> › authentification manuelle. Brevo affiche des valeurs propres à votre compte : recopiez-les telles quelles.</p>
          <p>Vercel › <b>Domains</b> › {dom} › <b>DNS Records</b> › « Add » pour chaque ligne :</p>
          <div className="cr-tableau"><table className="cr-dns">
            <thead><tr><th>Type</th><th>Nom</th><th>Valeur</th><th>Pourquoi</th></tr></thead>
            <tbody>
              <tr><td data-l="Type">TXT</td><td data-l="Nom"><code>@</code> (vide)</td><td data-l="Valeur"><code>brevo-code:…</code> (à copier depuis Brevo)</td><td data-l="Pourquoi">Prouve que le domaine est à vous</td></tr>
              <tr><td data-l="Type">CNAME</td><td data-l="Nom"><code>brevo1._domainkey</code></td><td data-l="Valeur"><code>b1.{dom.replace(/\./g, '-')}.dkim.brevo.com</code> (forme habituelle ; copier la valeur exacte depuis Brevo)</td><td data-l="Pourquoi">Signature DKIM</td></tr>
              <tr><td data-l="Type">CNAME</td><td data-l="Nom"><code>brevo2._domainkey</code></td><td data-l="Valeur"><code>b2.{dom.replace(/\./g, '-')}.dkim.brevo.com</code> (idem)</td><td data-l="Pourquoi">Signature DKIM (seconde clé)</td></tr>
              <tr><td data-l="Type">TXT</td><td data-l="Nom"><Copie t="_dmarc" /></td><td data-l="Valeur"><Copie t="v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com" /></td><td data-l="Pourquoi">DMARC : dit aux boîtes quoi faire d’un faux</td></tr>
              <tr><td data-l="Type">TXT</td><td data-l="Nom"><code>@</code> (vide)</td><td data-l="Valeur"><Copie t="v=spf1 include:spf.brevo.com ~all" /></td><td data-l="Pourquoi">SPF (facultatif pour Brevo). S’il existe déjà une ligne « v=spf1 », n’en créez pas une seconde : ajoutez-y « include:spf.brevo.com ».</td></tr>
            </tbody></table></div>
          <p className="cr-meta">Revenez sur Brevo et touchez « Authentifier ce domaine » : comptez de quelques minutes à quelques heures.</p>
        </li>
        <li>
          <h3>DNS : le sous-domaine des réponses</h3>
          <p>Toujours dans Vercel › Domains › {dom} › DNS Records, ajoutez ces deux lignes (elles ne touchent pas aux autres adresses de {dom}) :</p>
          <div className="cr-tableau"><table className="cr-dns">
            <thead><tr><th>Type</th><th>Nom</th><th>Valeur</th><th>Priorité</th></tr></thead>
            <tbody>
              <tr><td data-l="Type">MX</td><td data-l="Nom"><Copie t={sousDomaine} /></td><td data-l="Valeur"><Copie t="inbound1.sendinblue.com." /></td><td data-l="Priorité">10</td></tr>
              <tr><td data-l="Type">MX</td><td data-l="Nom"><Copie t={sousDomaine} /></td><td data-l="Valeur"><Copie t="inbound2.sendinblue.com." /></td><td data-l="Priorité">20</td></tr>
            </tbody></table></div>
          <p className="cr-meta">Si Brevo demande aussi de vérifier {rep}, ajoutez-le dans Brevo › Domaines comme à l’étape 2 (une ligne TXT « brevo-code » de nom <code>{sousDomaine}</code>).</p>
        </li>
        <li className={s?.secret && s?.service ? 'fait' : ''}>
          <h3>Vercel : le secret du webhook et la clé de service</h3>
          <p>Le secret protège l’adresse qui reçoit les e-mails. Générez-le ici (il n’est gardé nulle part : copiez-le tout de suite).</p>
          <div className="cr-actions"><button type="button" className="cr-btn sm doux" onClick={generer}>Générer un secret</button>
            {secret && <Copie t={secret} />}</div>
          <p>Vercel › Environment Variables (Production), deux variables « Sensitive » :</p>
          <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
            <li><Copie t="COURRIER_WEBHOOK_SECRET" /> : le secret ci-dessus.</li>
            <li><Copie t="SUPABASE_SERVICE_ROLE_KEY" /> : Supabase › projet dieme-kunda › Project Settings › API keys › clé « service_role » (ou « secret »). Déjà prévue pour le ménage des données (lot L3) : si elle est posée, rien à faire.</li>
          </ul>
          <p className="cr-meta">Puis Vercel › Deployments › « Redeploy » pour que les variables soient prises en compte.</p>
        </li>
        <li>
          <h3>Brevo : créer le webhook de réception</h3>
          <p>Brevo envoie chaque e-mail reçu sur <b>*@{rep}</b> à l’adresse de la plateforme. Le webhook « inbound » se crée par l’API de Brevo : copiez cette commande dans un terminal, en remplaçant <code>VOTRE_CLE_BREVO</code> (étape 1) et <code>VOTRE_SECRET</code> (étape 4) :</p>
          <pre className="cr-carte doux" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 14, margin: 0 }}>{curl}</pre>
          <div className="cr-actions"><button type="button" className="cr-btn sm contour" onClick={async () => { if (await copier(curl)) toast('Commande copiée.'); }}>Copier la commande</button>
            <button type="button" className="cr-lien" onClick={async () => { if (await copier(jsonWebhook)) toast('Contenu copié.'); }}>Copier seulement le contenu (JSON)</button></div>
          <p className="cr-meta">Adresse du webhook : <Copie t={webhook} />. Si Brevo répond que la réception n’est pas activée sur le compte, demandez au support Brevo d’activer l’« Inbound parsing ».</p>
        </li>
        <li>
          <h3>Essai</h3>
          <p>Depuis votre téléphone, envoyez un e-mail à <Copie t={e.poles.find((p) => p.id === e.pole_defaut)?.a_trier ?? `juridique@${rep}`} /> avec un numéro DOS- existant dans l’objet. Il doit apparaître en moins d’une minute dans « Courrier à trier », avec ce dossier déjà proposé (un numéro DOS ne range jamais tout seul : il peut être imité). Puis, depuis un dossier, « Écrire à un service » vers votre propre adresse : vous devez le recevoir, et votre réponse (envoyée à l’adresse propre au dossier) doit se ranger toute seule dans le dossier. Un dossier de santé passe toujours par « Courrier à trier » de Solidarité.</p>
        </li>
      </ol>

      <section className="cr-carte" aria-labelledby="cr-t-adresses">
        <h3 id="cr-t-adresses">Les adresses des pôles</h3>
        <p className="cr-meta">Expéditeur des messages, et adresse où transférer un e-mail reçu ailleurs (avec le numéro DOS- dans l’objet : il arrive dans « Courrier à trier », dossier proposé, un clic pour le ranger).</p>
        <div className="cr-tableau"><table className="cr-dns">
          <thead><tr><th>Pôle</th><th>Expéditeur</th><th>Transférer à</th></tr></thead>
          <tbody>{e.poles.map((p) => <tr key={p.id}><td data-l="Pôle">{p.pole_nom}</td><td data-l="Expéditeur">{p.nom}<br /><code>{p.email}</code></td><td data-l="Transférer à"><Copie t={p.a_trier} /></td></tr>)}</tbody>
        </table></div>
        <p className="cr-meta">Pas de connexion de boîte Gmail personnelle : cela demanderait une vérification lourde de Google et mélangerait le courrier personnel avec celui des familles. Un transfert suffit.</p>
      </section>
    </div>);
}
