'use client';
/**
 * « Allô Cousin » (ex « Les talents de la famille », coups_de_main.sql) : rubrique à part du menu, au niveau du répertoire.
 * En haut « Ma fiche Allô Cousin » (mes savoir-faire) ; plus de « gratuitement » (décision du 31/12).
 * Chercher par talent et par ville → des cartes (prénom, lien de famille, talents, zone) → « Solliciter » : un message relu,
 * envoyé dans la messagerie de la maison (jamais le numéro). Sous Solliciter, la ligne du petit don ; puis une seule carte
 * « Merci ! » par mise en relation (à « C'est fait » ou 3 jours après), jamais relancée. Aucun paiement entre membres.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { messageErreur } from '@/components/famille/commun';
import { ChampSuggestions, chercherVilles } from '@/components/saisie/Suggestions';
import { toast } from '@/components/Toast';
import { AvatarV9 } from '@/components/espace/ui';
import { Picto, type R } from '@/components/espace/base';
import { fmtDate } from '@/lib/donnees';
import MesTalents from './MesTalents';
import { type CarteTalent, GROUPES_TALENTS, LIGNE_DON, MANIERE_TEXTE, MENTION_ACCORD, MENTION_GARDE, messagePrerempli, MOTIFS_SIGNALEMENT, type RefTalent, TALENTS, zoneTexte } from '@/lib/talents';
import './talents.css';

const PAGE = 30;
type Merci = { relation: string; prenom: string; libelle: string };

export default function Talents({ p }: { p: R }) {
  const sb = createClient();
  const [refs, setRefs] = useState<RefTalent[]>([]);
  const [code, setCode] = useState('');
  const [groupe, setGroupe] = useState('');
  const [ville, setVille] = useState('');
  const [texte, setTexte] = useState('');
  const [liste, setListe] = useState<CarteTalent[]>([]);
  const [fin, setFin] = useState(true);
  const [chargement, setChargement] = useState(false);
  const [err, setErr] = useState('');
  const [moi, setMoi] = useState(false);
  const [merci, setMerci] = useState<Merci | null>(null);
  const [relations, setRelations] = useState<R[]>([]);
  const tour = useRef(0);

  useEffect(() => {
    sb.from('talents_ref').select('code, groupe, libelle, phrase, ordre, interdit_mineur').eq('actif', true).order('ordre').then(({ data }) => setRefs((data ?? []) as RefTalent[]));
    // Une seule carte « Merci » par mise en relation : la base la marque montrée en la donnant
    sb.rpc('talents_merci_a_montrer').then(({ data }) => { if (data) setMerci(data as Merci); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const chargerRelations = useCallback(() => { sb.rpc('mes_mises_en_relation').then(({ data }) => setRelations((data ?? []) as R[])); }, [sb]);
  useEffect(() => { chargerRelations(); }, [chargerRelations]);

  const chercher = useCallback(async (decalage: number) => {
    const n = ++tour.current;
    setChargement(true); setErr('');
    const { data, error } = await sb.rpc('talents_chercher', { p_code: code || null, p_ville: ville.trim() || null, p_texte: texte.trim() || null, p_limite: PAGE, p_decalage: decalage });
    if (n !== tour.current) return;
    setChargement(false);
    if (error) { setErr(messageErreur(error)); return; }
    const r = (data ?? []) as CarteTalent[];
    setListe((l) => (decalage ? [...l, ...r] : r)); setFin(r.length < PAGE);
  }, [sb, code, ville, texte]);
  useEffect(() => { const t = setTimeout(() => chercher(0), 300); return () => clearTimeout(t); }, [chercher]);

  const fait = async (id: string) => {
    const { data, error } = await sb.rpc('talents_c_est_fait', { p_relation: id });
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    chargerRelations();
    if (data) { setMerci(data as Merci); window.scrollTo({ top: 0, behavior: 'smooth' }); } else toast('C’est noté. Merci !');
  };
  const ouvrirConversation = (canal: string, avec?: string) => window.dispatchEvent(new CustomEvent('dk:conversation', { detail: { canal, avec } }));

  const libelleCode = code ? refs.find((r) => r.code === code)?.libelle ?? '' : '';
  const compte = chargement && !liste.length ? 'Recherche…'
    : `${liste.length}${fin ? '' : ' ou plus'} personne${liste.length > 1 ? 's' : ''}${libelleCode ? ` pour « ${libelleCode} »` : ''}${ville.trim() ? ` à ${ville.trim()} ou à distance` : ''}`;
  const gardeVue = code === 'garde_enfants' || liste.some((c) => c.talents.some((t) => t.code === 'garde_enfants'));

  return (
    <div className="es-pile tal">
      <header className="tal-tete">
        <h2>{TALENTS.titre}</h2>
        <p>Trouvez un cousin qui sait faire. Choisissez un savoir-faire, puis touchez « Solliciter » : vous écrivez à la personne dans la messagerie de la maison.</p>
        <button type="button" className={`btn ${moi ? '' : 'o'}`} aria-expanded={moi} onClick={() => setMoi(!moi)}><Picto n="crayon" />{TALENTS.moi}</button>
      </header>

      {merci && <CarteMerci merci={merci} fermer={() => setMerci(null)} />}

      {moi && <div className="panneau"><MesTalents /></div>}

      {/* Mes mises en relation d'abord : « C'est fait » et l'état du don se trouvent sans faire défiler toute la rubrique */}
      {relations.length > 0 && (
        <section aria-labelledby="tal-rel"><p className="es-lab" id="tal-rel">Mes mises en relation</p>
          <ul className="tal-relations">
            {relations.map((x) => (
              <li key={x.id} className="panneau">
                <span><b>{x.prenom}</b> · {x.libelle}{x.via_parent ? ' (par son parent)' : ''}<small>Le {fmtDate(x.le, { day: 'numeric', month: 'long' })}{x.fait_le ? ' · c’est fait' : ''}</small>
                  {x.don_montant != null && <small className={`tal-don-etat${x.don_recu ? ' recu' : ''}`}>{x.don_recu ? `Don de ${x.don_montant} € reçu : merci !` : x.don_voie === 'tresorerie' ? `Don de ${x.don_montant} € à remettre à la trésorerie (dites « pour Allô Cousin »)` : `Don de ${x.don_montant} € en ligne : pas encore reçu`}</small>}</span>
                <span className="tal-rel-actions">
                  {x.canal && <button type="button" className="btn o" onClick={() => ouvrirConversation(x.canal, x.prenom)}>La conversation</button>}
                  {!x.fait_le && <button type="button" className="btn" onClick={() => fait(x.id)}>C’est fait</button>}
                </span>
              </li>))}
          </ul>
        </section>)}

      <section className="panneau tal-recherche" aria-label="Chercher un savoir-faire">
        <p className="es-lab">De quoi avez-vous besoin ?</p>
        <div className="puces" role="group" aria-label="Familles de savoir-faire">
          {GROUPES_TALENTS.map(([g, l]) => <button key={g} type="button" className="puce-choix" aria-pressed={groupe === g} onClick={() => setGroupe(groupe === g ? '' : g)}>{l}</button>)}
          {code && <button type="button" className="filtre" aria-pressed="true" onClick={() => setCode('')} aria-label={`Retirer le savoir-faire ${libelleCode}`}>{libelleCode}<Picto n="croix" /></button>}
        </div>
        {groupe && (
          <div className="puces tal-sous" role="group" aria-label="Savoir-faire">
            {refs.filter((r) => r.groupe === groupe).map((r) => <button key={r.code} type="button" className="puce-choix" aria-pressed={code === r.code} onClick={() => { setCode(code === r.code ? '' : r.code); setGroupe(''); }}>{r.libelle}</button>)}
          </div>)}
        <div className="tal-champs">
          <label className="champ"><span>Ville</span>
            <ChampSuggestions id="tal-ville" valeur={ville} onChange={setVille} chercher={chercherVilles} placeholder="Par exemple : Bobigny" label="Ville" /></label>
          <label className="champ"><span>Ou un mot</span>
            <input className="input" type="search" value={texte} maxLength={60} placeholder="Par exemple : plombier, kora, couscous" onChange={(e) => setTexte(e.target.value)} /></label>
        </div>
      </section>

      <p className="tal-compte" aria-live="polite">{compte}</p>
      {err && <p className="erreur" role="alert">{err}</p>}
      {!chargement && !err && !liste.length && (
        <div className="panneau tal-vide"><p style={{ margin: 0 }}>Personne pour l’instant{libelleCode ? ` pour « ${libelleCode} »` : ''}{ville.trim() ? ` à ${ville.trim()}` : ''}. Essayez sans la ville, ou un autre savoir-faire.</p>
          <p className="small" style={{ margin: 0 }}>Et vous, que savez-vous faire ? <button type="button" className="lien" onClick={() => setMoi(true)}>Je le dis à la famille</button></p></div>)}
      <ul className="tal-cartes">
        {liste.map((c) => <CarteMembre key={c.id} c={c} code={code} monPrenom={p.prenom} apres={chargerRelations} ouvrirConversation={ouvrirConversation} />)}
      </ul>
      {!fin && <button type="button" className="btn o" style={{ justifySelf: 'center' }} disabled={chargement} onClick={() => chercher(liste.length)}>{chargement ? 'Chargement…' : 'Voir plus'}</button>}


      <p className="small muted tal-mention">{MENTION_ACCORD}{gardeVue ? ` ${MENTION_GARDE}` : ''}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- Une carte de la rubrique */
function CarteMembre({ c, code, monPrenom, apres, ouvrirConversation }: { c: CarteTalent; code: string; monPrenom?: string | null; apres: () => void; ouvrirConversation: (canal: string, avec?: string) => void }) {
  const sb = createClient();
  const [ouvert, setOuvert] = useState(false);
  const [choisi, setChoisi] = useState(c.talents.find((t) => t.code === code)?.id ?? c.talents[0]?.id ?? '');
  const [msg, setMsg] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [signaler, setSignaler] = useState(false);
  // Le talent cherché passe devant : la carte reste la même quand on change de recherche (même clé), le choix doit suivre
  useEffect(() => { const x = c.talents.find((y) => y.code === code); if (x && !ouvert) setChoisi(x.id); }, [code, c.talents]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = c.talents.find((x) => x.id === choisi) ?? c.talents[0];
  const nom = `${c.prenom}${c.initiale ? ` ${c.initiale}.` : ''}`;
  const ouvrir = () => {
    const x = c.talents.find((y) => y.code === code) ?? t;
    if (x) setChoisi(x.id);
    setOuvert(true); setErr(''); setMsg(messagePrerempli(c, x?.libelle ?? '', monPrenom));
  };
  const envoyer = async () => {
    if (!t) return;
    setEnvoi(true); setErr('');
    const { data, error } = await sb.rpc('talents_solliciter', { p_talent: t.id, p_message: msg });
    setEnvoi(false);
    // Décision du 30/12 : Solliciter exige la carte de membre (la base le dit, avec le chemin vers « Ma carte »)
    if (error) { setErr(/carte/i.test(error.message) ? error.message : messageErreur(error)); return; }
    setOuvert(false); apres();
    toast(`Message envoyé à ${c.via_parent ? 'son parent' : c.prenom}. Retrouvez la conversation dans vos messages.`, { type: 'ok', duree: 6000 });
    ouvrirConversation((data as R).canal, (data as R).avec);
  };
  return (
    <li className="panneau tal-carte">
      <div className="tal-carte-tete">
        <AvatarV9 id={c.id} prenom={c.prenom} nom={c.initiale} taille="l" />
        <span><b>{nom}</b><small>{c.lien}</small></span>
      </div>
      <ul className="tal-liste">
        {c.talents.map((x) => (
          <li key={x.id} className={x.cherche ? 'cherche' : ''}>
            <b>{x.libelle}{x.precision ? ` (${x.precision})` : ''}</b>
            <small>{c.mineur ? '' : `${MANIERE_TEXTE} · `}{zoneTexte(x.zone, c.ville)}</small>
          </li>))}
      </ul>
      {c.mon_enfant ? <p className="small muted" style={{ margin: 0 }}>Votre enfant : vous le voyez parce que vous êtes son parent.</p> : !ouvert ? (<>
        <button type="button" className="btn plein tal-solliciter" onClick={ouvrir}>Solliciter {c.via_parent ? 'par son parent' : c.prenom}</button>
        <p className="small tal-don">{LIGNE_DON}</p>
      </>) : (
        <div className="tal-ecrire">
          {c.talents.length > 1 && (
            <div className="puces" role="group" aria-label="Pour quel savoir-faire ?">
              {c.talents.map((x) => <button key={x.id} type="button" className="puce-choix" aria-pressed={x.id === choisi} onClick={() => { setChoisi(x.id); setMsg(messagePrerempli(c, x.libelle, monPrenom)); }}>{x.libelle}</button>)}
            </div>)}
          {c.via_parent && <p className="small" style={{ margin: 0 }}>{c.prenom} a moins de 18 ans : votre message va à son parent.</p>}
          <label className="champ"><span>Votre message (vous pouvez le changer)</span>
            <textarea className="input" rows={5} maxLength={1500} value={msg} onChange={(e) => setMsg(e.target.value)} /></label>
          <div className="tal-ecrire-b">
            <button type="button" className="btn" disabled={envoi || msg.trim().length < 5} onClick={envoyer}><Picto n="envoyer" />{envoi ? 'Envoi…' : 'Envoyer'}</button>
            <button type="button" className="btn o" onClick={() => setOuvert(false)}>Annuler</button>
          </div>
          <p className="small tal-don">{LIGNE_DON}</p>
          {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
        </div>)}
      {!c.mon_enfant && (signaler ? <Signaler talents={c.talents} fermer={() => setSignaler(false)} />
        : <button type="button" className="lien small tal-signaler" onClick={() => setSignaler(true)}>Signaler</button>)}
    </li>
  );
}

function Signaler({ talents, fermer }: { talents: CarteTalent['talents']; fermer: () => void }) {
  const sb = createClient();
  const [talent, setTalent] = useState(talents[0]?.id ?? '');
  const [motif, setMotif] = useState('');
  const [precision, setPrecision] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const envoyer = async () => {
    setEnvoi(true);
    const { data, error } = await sb.rpc('talents_signaler', { p_talent: talent, p_motif: motif, p_precision: precision.trim() || null });
    setEnvoi(false);
    if (error) { toast(messageErreur(error), { type: 'err' }); return; }
    toast(data === 'deja' ? 'Vous l’aviez déjà signalé : le bureau regarde.' : 'Merci : le bureau regarde. La personne ne sait pas qui a signalé.', { type: 'ok' });
    fermer();
  };
  return (
    <div className="tal-signalement">
      {talents.length > 1 && <div className="puces" role="group" aria-label="Quel savoir-faire ?">{talents.map((x) => <button key={x.id} type="button" className="puce-choix" aria-pressed={talent === x.id} onClick={() => setTalent(x.id)}>{x.libelle}</button>)}</div>}
      <div className="puces" role="group" aria-label="Pourquoi ?">{MOTIFS_SIGNALEMENT.map(([v, l]) => <button key={v} type="button" className="puce-choix" aria-pressed={motif === v} onClick={() => setMotif(v)}>{l}</button>)}</div>
      {motif === 'autre' && <input className="input" maxLength={300} placeholder="En quelques mots" value={precision} onChange={(e) => setPrecision(e.target.value)} />}
      <div className="tal-ecrire-b">
        <button type="button" className="btn sm" disabled={!motif || envoi} onClick={envoyer}>Envoyer au bureau</button>
        <button type="button" className="btn o sm" onClick={fermer}>Annuler</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- « Merci ! » : une seule fois, rien d'obligatoire */
function CarteMerci({ merci, fermer }: { merci: Merci; fermer: () => void }) {
  const sb = createClient();
  const [autre, setAutre] = useState(false);
  const [montant, setMontant] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [fini, setFini] = useState('');
  const [err, setErr] = useState('');
  const repondre = async (choix: 'don' | 'plus_tard', m?: number) => {
    setEnvoi(true); setErr('');
    let enLigne = false;
    if (choix === 'don') { try { enLigne = !!(await (await fetch('/api/paiement')).json()).actif; } catch { enLigne = false; } }
    const { error } = await sb.rpc('talents_merci_repondre', { p_relation: merci.relation, p_choix: choix, p_montant: m ?? null, p_voie: choix === 'don' ? (enLigne ? 'en_ligne' : 'tresorerie') : null });
    if (error) { setEnvoi(false); setErr(messageErreur(error)); return; }
    if (choix === 'plus_tard') { setEnvoi(false); setFini('Merci. Bonne continuation avec la famille !'); return; }
    if (!enLigne) { setEnvoi(false); setFini(`Merci ! Le don en ligne n’est pas encore ouvert : vous pourrez remettre vos ${m} € à la trésorerie de la maison, quand vous voulez, en disant « pour Allô Cousin ».`); return; }
    try {
      const r = await fetch('/api/paiement/talents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ relation: merci.relation }) });
      const j = await r.json();
      if (!r.ok || !j.url) { setEnvoi(false); setFini(`Merci ! ${j.erreur ?? 'Le paiement en ligne n’a pas pu s’ouvrir.'} Vous pourrez aussi remettre vos ${m} € à la trésorerie.`); return; }
      location.href = j.url;
    } catch { setEnvoi(false); setFini(`Merci ! Pas de réseau pour le moment : vous pourrez remettre vos ${m} € à la trésorerie.`); }
  };
  const m = Number(montant.replace(',', '.'));
  return (
    <section className="panneau tal-merci" aria-labelledby="tal-merci-t">
      <h3 id="tal-merci-t">Merci !</h3>
      {fini ? (<>
        <p style={{ margin: 0 }}>{fini}</p>
        <button type="button" className="btn o sm" style={{ justifySelf: 'start' }} onClick={fermer}>Fermer</button>
      </>) : (<>
        <p style={{ margin: 0 }}>La maison vous a mis en relation avec {merci.prenom} ({merci.libelle}). Faire un petit don à la maison, du montant que vous voulez ?</p>
        <div className="puces tal-merci-choix" role="group" aria-label="Montant du don">
          {[1, 2, 3].map((v) => <button key={v} type="button" className="puce-choix" disabled={envoi} onClick={() => repondre('don', v)}>{v} €</button>)}
          <button type="button" className="puce-choix" aria-expanded={autre} disabled={envoi} onClick={() => setAutre(!autre)}>Autre</button>
          <button type="button" className="puce-choix" disabled={envoi} onClick={() => repondre('plus_tard')}>Plus tard</button>
        </div>
        {autre && (
          <div className="tal-ecrire-b">
            <label className="tal-montant"><span className="sr">Montant en euros</span><input className="input" inputMode="decimal" maxLength={6} value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d,.]/g, ''))} /> €</label>
            <button type="button" className="btn sm" disabled={envoi || !(m >= 1 && m <= 500)} onClick={() => repondre('don', m)}>Donner</button>
          </div>)}
        <p className="small muted" style={{ margin: 0 }}>Rien d’obligatoire : cette question ne vous sera pas reposée pour cette mise en relation.</p>
        {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      </>)}
    </section>
  );
}
