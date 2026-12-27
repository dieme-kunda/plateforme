'use client';
// Journal lisible : chaque ligne devient une phrase (« Awa a encaissé une carte d'adhésion (30 €) pour Lamine Diémé »).
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { OBJETS_PAIEMENT, POLES, STATUTS_CARTE, STATUTS_DEMANDE, fmtDate } from '@/lib/donnees';
import { Chargement, Puces, Vide, eur, nomDe, useAdmin, type R } from './outils';

type Noms = { profils: Map<string, R>; paiements: Map<string, R>; inscriptions: Map<string, R>; publications: Map<string, R>; evenements: Map<string, R>; demandes: Map<string, R> };

const TABLES: (keyof Noms)[] = ['paiements', 'inscriptions', 'publications', 'evenements', 'demandes'];
const COLS: Record<string, string> = {
  paiements: 'id,objet,montant,payeur_nom,numero_recu', inscriptions: 'id,nom,nb_personnes,evenements(titre)',
  publications: 'id,titre', evenements: 'id,titre', demandes: 'id,sante,services(nom)',
};

// Charge les objets cités par les lignes du journal (paiements, inscriptions…) pour écrire des phrases
export function useNomsJournal(lignes: R[]): Noms {
  const sb = createClient();
  const { membres } = useAdmin();
  const [maps, setMaps] = useState<Omit<Noms, 'profils'>>({ paiements: new Map(), inscriptions: new Map(), publications: new Map(), evenements: new Map(), demandes: new Map() });
  const cle = lignes.map((l) => l.id).join(',');
  useEffect(() => {
    if (!lignes.length) return;
    (async () => {
      const res: R = {};
      await Promise.all(TABLES.map(async (t) => {
        const ids = [...new Set(lignes.filter((l) => l.objet === t && /^[0-9a-f-]{36}$/i.test(l.objet_id ?? '')).map((l) => l.objet_id))];
        if (!ids.length) { res[t] = new Map(); return; }
        const { data } = await sb.from(t).select(COLS[t]).in('id', ids.slice(0, 300));
        res[t] = new Map(((data as R[] | null) ?? []).map((x) => [x.id, x]));
      }));
      setMaps(res as any);
    })();
  }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps
  const profils = useMemo(() => new Map(membres.map((m) => [m.id, m])), [membres]);
  return { profils, ...maps };
}

const CHAMPS: Record<string, string> = {
  prenom: 'prénom', nom: 'nom', telephone: 'téléphone', email: 'e-mail', ville: 'ville', village: 'village', village_id: 'village',
  date_naissance: 'date de naissance', formule_souhaitee: 'formule souhaitée', visible_annuaire: 'répertoire', consentement_image: 'droit à l’image',
  langues_codes: 'langues', competences_codes: 'compétences', metier: 'métier', departement: 'département', fiche_complete: 'fiche',
};

export function phraseJournal(j: R, n: Noms): string {
  const qui = j.acteur_nom || 'Quelqu’un';
  const d: R = j.details ?? {};
  const cle = Object.keys(d);
  const surProfil = () => nomDe(n.profils.get(j.objet_id));
  switch (j.objet) {
    case 'paiements': {
      const p = n.paiements.get(j.objet_id);
      if (j.action === 'création') return p ? `${qui} a encaissé ${(OBJETS_PAIEMENT[p.objet] ?? 'un paiement').toLowerCase()} (${eur(p.montant)}) pour ${p.payeur_nom ?? '—'} · reçu ${p.numero_recu}` : `${qui} a enregistré un paiement`;
      if ('depose_en_banque_le' in d) return `${qui} a marqué en banque les espèces${p ? ` du reçu ${p.numero_recu} (${eur(p.montant)})` : ''}`;
      return `${qui} a modifié un paiement`;
    }
    case 'profils': {
      const cible = surProfil();
      const soi = j.acteur_id && j.acteur_id === j.objet_id;
      if (j.action === 'a signé la charte') return `${qui} a signé la charte`;
      if (j.action === 'création') return `Un compte a été créé${cible !== '—' ? ` pour ${cible}` : ''}`;
      if (j.action === 'suppression') return `${qui} a supprimé un compte`;
      if ('statut' in d && !('carte_valide_jusquau' in d)) return `${qui} a passé la carte de ${cible} à « ${STATUTS_CARTE[d.statut] ?? d.statut} »${d.motif ? `. Motif : « ${d.motif} »` : ''}`;
      if ('carte_valide_jusquau' in d) return `La carte de ${cible} est active jusqu’au ${fmtDate(d.carte_valide_jusquau, { dateStyle: 'long' })}`;
      // V5 (B1) : le journal ne garde plus les valeurs financières ni le lien d'alliance (noms des champs seulement, et
      // 'finances_modifiees' n'arrive qu'au trésorier, à son adjoint et à la présidence)
      if (Array.isArray(d.finances_modifiees)) return (d.finances_modifiees as string[]).includes('cotisation_a_jour_jusquau')
        ? `La cotisation de ${cible} a été mise à jour` : `${qui} a modifié la formule ou le paiement de ${cible}`;
      if (d.famille_modifiee) return soi ? `${qui} a mis à jour sa famille` : `${qui} a mis à jour la famille de ${cible}`;
      if (d.nouveau_qr) return `La carte de ${cible} a un nouveau QR code`;
      if ('role' in d) return `${qui} a donné à ${cible} l’accès « ${d.role === 'admin' ? 'Administrateur' : d.role === 'gouvernement' ? 'Gouvernement' : 'Membre'} »`;
      if ('benevole' in d || 'intervenant' in d) {
        const oui = [] as string[], non = [] as string[];
        if ('benevole' in d) (d.benevole ? oui : non).push('bénévole');
        if ('intervenant' in d) (d.intervenant ? oui : non).push('intervenant');
        const etat = [oui.length ? `est ${oui.join(' et ')}` : '', non.length ? `n’est plus ${non.join(' ni ')}` : ''].filter(Boolean).join(' et ');
        return `${qui} a indiqué que ${cible} ${etat}`;
      }
      if ('numero_membre' in d) return `${cible} a reçu le numéro ${d.numero_membre}`;
      const champs = cle.map((k) => CHAMPS[k]).filter(Boolean);
      return soi ? `${qui} a mis à jour sa fiche${champs.length ? ` (${[...new Set(champs)].join(', ')})` : ''}` : `${qui} a modifié la fiche de ${cible}${champs.length ? ` (${[...new Set(champs)].join(', ')})` : ''}`;
    }
    case 'demandes': {
      const x = n.demandes.get(j.objet_id);
      const sv = x?.services?.nom ? ` « ${x.services.nom} »` : '';
      const num = d.numero ? ` ${d.numero}` : '';
      const pole = (id?: string) => (id ? POLES.find((o) => o.id === id)?.nom ?? id : '?');
      // backoffice_dossier.sql §8 : reprise par le gouvernement (tracée) et réorientation vers un autre pôle
      if (j.action === 'attribution_referent') return d.soi_meme ? `${qui} (direction du pôle ${pole(d.pole_id)}) s’est nommé référent de la demande${num}`
        : `${qui} (direction du pôle ${pole(d.pole_id)}) a nommé le référent de la demande${num}`;
      if (j.action === 'reprise_demande') return `${qui} s’est nommé référent de la demande${num} (pôle ${pole(d.pole_id)}) : il lit désormais l’échange comme référent`;
      if (j.action === 'reorientation') return `${qui} a réorienté la demande${num} du pôle ${pole(d.de)} vers le pôle ${pole(d.vers)}`;
      if (j.action === 'création') return `${qui} a déposé une demande${sv}`;
      if ('referent_id' in d) return d.referent_id ? `${qui} a confié une demande${sv} à ${nomDe(n.profils.get(d.referent_id))}` : `${qui} a retiré le référent d’une demande${sv}`;
      if ('statut' in d) return `${qui} a passé une demande${sv} à « ${STATUTS_DEMANDE[d.statut] ?? d.statut} »`;
      return `${qui} a modifié une demande${sv}`;
    }
    case 'inscriptions': {
      const i = n.inscriptions.get(j.objet_id);
      const ev = i?.evenements?.titre ? ` à « ${i.evenements.titre} »` : '';
      if (j.action === 'création') return `${i?.nom ?? 'Une personne'} a été inscrit(e)${ev}${(i?.nb_personnes ?? 1) > 1 ? ` (${i?.nb_personnes} personnes)` : ''}`;
      if ('pointe_le' in d) return `${qui} a fait entrer ${i?.nom ?? 'une personne'}${ev}`;
      if (j.action === 'suppression') return `${qui} a supprimé une inscription`;
      return `${qui} a modifié l’inscription de ${i?.nom ?? 'une personne'}`;
    }
    case 'publications': {
      const t = n.publications.get(j.objet_id)?.titre;
      const titre = t ? ` « ${t} »` : '';
      if (j.action === 'création') return `${qui} a écrit l’annonce${titre}`;
      if (j.action === 'suppression') return `${qui} a supprimé une annonce`;
      if ('publie' in d) return d.publie ? `${qui} a publié l’annonce${titre}` : `${qui} a retiré l’annonce${titre}`;
      return `${qui} a modifié l’annonce${titre}`;
    }
    case 'evenements': {
      const t = n.evenements.get(j.objet_id)?.titre;
      const titre = t ? ` « ${t} »` : '';
      if (j.action === 'création') return `${qui} a créé l’événement${titre}`;
      if (j.action === 'suppression') return `${qui} a supprimé un événement`;
      if ('inscriptions_ouvertes' in d) return `${qui} a ${d.inscriptions_ouvertes ? 'ouvert' : 'fermé'} les inscriptions de${titre || ' l’événement'}`;
      return `${qui} a modifié l’événement${titre}`;
    }
    case 'pole_membres': return `${qui} a ${j.action === 'suppression' ? 'retiré quelqu’un d’un pôle' : j.action === 'création' ? 'ajouté quelqu’un à un pôle' : 'changé une fonction dans un pôle'}`;
    case 'personnes': return `${qui} a ${j.action === 'création' ? 'ajouté une personne au' : j.action === 'suppression' ? 'retiré une personne du' : 'mis à jour une fiche du'} registre des familles`;
    case 'liens': return `${qui} a ${j.action === 'suppression' ? 'retiré' : 'ajouté'} un lien de parenté${d.type === 'conjoint' ? ' (conjoint)' : d.type === 'parent' ? ' (parent et enfant)' : ''}`;
    case 'foyers': case 'foyer_membres': return `${qui} a ${j.action === 'suppression' ? 'retiré quelqu’un d’un' : 'mis à jour un'} foyer`;
    case 'demandes_rattachement': return `${qui} a ${j.action === 'création' ? 'demandé un rattachement familial' : `répondu à une demande de rattachement${d.statut ? ` (${d.statut === 'acceptee' ? 'acceptée' : d.statut === 'refusee' ? 'refusée' : d.statut})` : ''}`}`;
    case 'villages': return `${qui} a ${j.action === 'création' ? 'proposé' : 'mis à jour'} un village`;
    case 'tarifs': return `${qui} a ${j.action === 'création' ? 'ajouté' : 'modifié'} un tarif`;
    case 'reglages': return `${qui} a modifié un réglage du site`;
    case 'canaux': return `${qui} a ${j.action === 'création' ? 'ouvert' : 'modifié'} un canal de discussion`;
    case 'poles': case 'services': return `${qui} a modifié l’organisation des pôles et services`;
    default: return `${qui} — ${j.action ?? ''} ${j.objet ?? ''}`.trim();
  }
}

type Famille = 'tout' | 'paiements' | 'membres' | 'demandes' | 'communication' | 'familles';
const FAMILLES: Record<Famille, string[] | null> = {
  tout: null, paiements: ['paiements'], membres: ['profils', 'pole_membres'], demandes: ['demandes'],
  communication: ['publications', 'evenements', 'inscriptions'], familles: ['personnes', 'liens', 'foyers', 'foyer_membres', 'demandes_rattachement', 'villages'],
};

export default function Journal() {
  const sb = createClient();
  const [l, setL] = useState<R[] | null>(null);
  const [fam, setFam] = useState<Famille>('tout');
  const [acteur, setActeur] = useState('');
  const [jour, setJour] = useState('');
  const [limite, setLimite] = useState(300);
  useEffect(() => {
    let req = sb.from('journal').select('*').order('le', { ascending: false }).limit(limite);
    const t = FAMILLES[fam]; if (t) req = req.in('objet', t);
    if (acteur) req = req.eq('acteur_id', acteur);
    if (jour) req = req.gte('le', `${jour}T00:00:00`).lte('le', `${jour}T23:59:59`);
    setL(null);
    req.then(({ data }) => setL(data ?? []));
  }, [sb, fam, acteur, jour, limite]);
  const noms = useNomsJournal(l ?? []);
  const { membres } = useAdmin();
  const acteurs = membres.filter((m) => m.role === 'gouvernement' || m.role === 'admin' || m.benevole);
  // Regroupement par jour
  const parJour = useMemo(() => {
    const g: [string, R[]][] = [];
    for (const j of l ?? []) {
      const k = fmtDate(j.le, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      const last = g[g.length - 1];
      if (last && last[0] === k) last[1].push(j); else g.push([k, [j]]);
    }
    return g;
  }, [l]);
  return (
    <div className="ad-page">
      <header className="ad-titre"><div><p className="lab">Transparence</p><h1>Journal</h1></div></header>
      <p className="muted">Chaque action laisse une trace : qui, quoi, quand. Le contenu des demandes n’y figure jamais.</p>
      <Puces<Famille> label="Type d’action" valeur={fam} changer={setFam} options={[['tout', 'Tout'], ['paiements', 'Paiements'], ['membres', 'Membres'], ['demandes', 'Demandes'], ['communication', 'Annonces et événements'], ['familles', 'Registre des familles']]} />
      <div className="ad-barre">
        <label className="champ"><span>Qui</span>
          <select className="input" value={acteur} onChange={(e) => setActeur(e.target.value)}>
            <option value="">Tout le monde</option>
            {acteurs.map((m) => <option key={m.id} value={m.id}>{nomDe(m)}</option>)}
          </select></label>
        <label className="champ"><span>Jour</span><input className="input" type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></label>
        {(acteur || jour) && <button className="lien" onClick={() => { setActeur(''); setJour(''); }}>Effacer les filtres</button>}
      </div>
      {!l ? <Chargement /> : !l.length ? <Vide titre="Rien au journal avec ces filtres." /> : (
        <div className="ad-pile">
          {parJour.map(([k, lignes]) => (
            <section key={k}>
              <h2 className="ad-h2 ad-jour">{k}</h2>
              <ul className="ad-journal">
                {lignes.map((j) => <li key={j.id}><time>{fmtDate(j.le, { timeStyle: 'short' })}</time><p>{phraseJournal(j, noms)}</p></li>)}
              </ul>
            </section>
          ))}
          {l.length >= limite && <button className="btn o" onClick={() => setLimite(limite + 300)}>Afficher plus ancien</button>}
        </div>
      )}
    </div>
  );
}
