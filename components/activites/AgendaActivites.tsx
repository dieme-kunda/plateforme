'use client';
// Agenda de l'espace membre : activités des pôles et événements, filtres par pôle et par type,
// inscription en un écran (inscrire_activite), billet QR, paiement, infos pratiques, messages de l'organisateur, désinscription.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import QR from '@/components/QR';
import { ecrireCarte, telechargerIcs, type BilletCache } from '@/app/carte/cache';
import { fmtDate, carteValable } from '@/lib/donnees';
import { COLS_EV, CarteActivite, Picto, TYPES, aVenir, euros, infosActivite, nomCourt, prixDe, prochaineDate, usePlacesRestantes, usePolesCouleurs, type R } from './commun';
import { prixCotisantDe, useReglagesTarifs } from '@/lib/remise';

type Aller = (k: string, extra?: R) => void;
type Vue = 'toutes' | 'miennes';

const messageErreur = (e: any) => {
  const m = String(e?.message ?? e ?? '');
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'Pas de réseau pour le moment. Réessayez dans un instant.';
  return m || 'Une erreur est survenue.';
};

export default function AgendaActivites({ p, aller }: { p: R; aller: Aller }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [evs, setEvs] = useState<R[] | null>(null);
  const [ins, setIns] = useState<Record<string, R>>({});
  const [urgence, setUrgence] = useState<{ nom: string; tel: string }>({ nom: '', tel: '' });
  const [msgs, setMsgs] = useState<Record<string, R[]>>({});
  // Lien visio et infos pratiques : seulement pour les activités où je suis inscrit (rpc infos_activite)
  const [infos, setInfos] = useState<Record<string, { infos_participants: string | null; lien_visio: string | null }>>({});
  const [cotisant, setCotisant] = useState(false);
  const { pct, ageSenior } = useReglagesTarifs();
  const [vue, setVue] = useState<Vue>('toutes');
  const [filtrePole, setFiltrePole] = useState('tous');
  const [filtreType, setFiltreType] = useState('tous');
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [form, setForm] = useState({ nb: 1, nom: '', tel: '', remarque: '' });
  const [quitter, setQuitter] = useState<string | null>(null);
  const [err, setErr] = useState<{ id: string; m: string } | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [cible, setCible] = useState<string | null>(null);
  const valide = carteValable(p);

  const charger = useCallback(async () => {
    const [{ data: e }, { data: i }, { data: t }] = await Promise.all([
      sb.from('evenements').select(COLS_EV).in('statut', ['publie', 'annule']).gte('debut', new Date(Date.now() - 200 * 864e5).toISOString()).order('debut'),
      sb.from('inscriptions').select('evenement_id,code,nb_personnes,prix_applique,paye_le,pointe_le,annulee_le,contact_urgence_nom,contact_urgence_tel,created_at').eq('profil_id', p.id),
      sb.from('tarifs').select('*').eq('actif', true).order('ordre'),
    ]);
    const liste = ((e ?? []) as R[]).filter((x) => aVenir(x)).sort((a, b) => +new Date(prochaineDate(a)) - +new Date(prochaineDate(b)));
    setEvs(liste);
    const m: Record<string, R> = {};
    const toutes = ((i ?? []) as R[]).sort((a, b) => +new Date(b.created_at ?? 0) - +new Date(a.created_at ?? 0));
    toutes.forEach((x) => { if (!x.annulee_le) m[x.evenement_id] = x; });
    setIns(m);
    const u = toutes.find((x) => x.contact_urgence_nom || x.contact_urgence_tel);
    if (u) setUrgence({ nom: u.contact_urgence_nom ?? '', tel: u.contact_urgence_tel ?? '' });
    // Messages des organisateurs (lisibles seulement des inscrits)
    const ids = Object.keys(m);
    if (ids.length) {
      const { data: ms } = await sb.from('evenement_messages').select('*').in('evenement_id', ids).order('created_at', { ascending: false });
      const g: Record<string, R[]> = {};
      ((ms ?? []) as R[]).forEach((x) => { (g[x.evenement_id] ??= []).push(x); });
      setMsgs(g);
    } else setMsgs({});
    const inf = await Promise.all(ids.map(async (id) => [id, await infosActivite(id)] as const));
    setInfos(Object.fromEntries(inf.filter(([, v]) => v)) as Record<string, { infos_participants: string | null; lien_visio: string | null }>);
    // Prix selon ma formule : la base décide (rpc mon_prix), comme pour les tarifs
    const lignes = await Promise.all(((t ?? []) as R[]).slice(0, 1).map(async (x) => { // une ligne suffit pour connaître ma formule
      const { data } = await sb.rpc('mon_prix', { p_tarif: x.id });
      const r = Array.isArray(data) ? data[0] : data;
      return { ...x, prix: r?.prix ?? x.prix_carte, economie: r?.economie ?? 0, formule: r?.formule };
    }));
    // Cotisant ou senior à jour (paie_prix_cotisant en base) ; à défaut de tarif, la fiche suffit pour l'affichage
    const ajour = ['cotisant', 'senior'].includes(p.formule) && p.statut === 'active' && !!p.cotisation_a_jour_jusquau
      && String(p.cotisation_a_jour_jusquau) >= new Date().toISOString().slice(0, 10);
    setCotisant(lignes.length ? lignes.some((l) => l.formule === 'cotisant') : ajour);
    // Billets à venir gardés sur le téléphone (carte hors ligne)
    const billets: BilletCache[] = liste.filter((x) => m[x.id] && x.statut !== 'annule').slice(0, 3)
      .map((x) => ({ slug: x.slug, titre: x.titre, debut: prochaineDate(x), lieu: x.lieu, code: m[x.id].code }));
    ecrireCarte({ billets });
  }, [sb, p.id, p.formule, p.statut, p.cotisation_a_jour_jusquau]);
  useEffect(() => { charger(); }, [charger]);
  const [places, rechargerPlaces] = usePlacesRestantes(evs);

  // Lien d'invitation : /espace?activite=<slug> ouvre l'agenda sur l'activité
  useEffect(() => {
    if (!evs) return;
    const slug = new URLSearchParams(location.search).get('activite');
    if (!slug) return;
    const e = evs.find((x) => x.slug === slug);
    history.replaceState(null, '', '/espace#agenda');
    if (!e) return;
    setCible(e.id);
    requestAnimationFrame(() => document.getElementById(`act-${e.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [evs]);

  const pole = useCallback((id?: string | null) => poles.find((x) => x.id === id) ?? null, [poles]);
  const mesIds = useMemo(() => new Set(Object.keys(ins)), [ins]);
  const polesPresents = useMemo(() => Array.from(new Set((evs ?? []).map((e) => e.pole_id).filter(Boolean))) as string[], [evs]);
  const typesPresents = useMemo(() => Array.from(new Set((evs ?? []).map((e) => e.type || 'evenement'))), [evs]);
  const importants = (evs ?? []).filter((e) => mesIds.has(e.id) && (msgs[e.id] ?? []).some((m) => m.important && +new Date(m.created_at) > Date.now() - 10 * 864e5));
  const vus = (evs ?? []).filter((e) => (vue === 'toutes' || mesIds.has(e.id))
    && (filtrePole === 'tous' || e.pole_id === filtrePole) && (filtreType === 'tous' || (e.type || 'evenement') === filtreType));

  const ouvrir = (e: R) => { setOuvert(e.id); setErr(null); setFait(null); setForm({ nb: 1, nom: urgence.nom, tel: urgence.tel, remarque: '' }); };
  const inscrire = async (e: R) => {
    setEnvoi(true); setErr(null);
    const { error } = await sb.rpc('inscrire_activite', {
      p_evenement: e.id, p_nb: form.nb, p_urgence_nom: form.nom.trim() || null, p_urgence_tel: form.tel.trim() || null, p_remarque: form.remarque.trim() || null,
    });
    setEnvoi(false);
    if (error) { setErr({ id: e.id, m: messageErreur(error) }); return; }
    setOuvert(null); setFait(e.id); await charger(); rechargerPlaces();
  };
  const desinscrire = async (e: R) => {
    setEnvoi(true); setErr(null);
    const { error } = await sb.rpc('annuler_inscription', { p_evenement: e.id });
    setEnvoi(false); setQuitter(null);
    if (error) { setErr({ id: e.id, m: messageErreur(error) }); return; }
    await charger(); rechargerPlaces();
  };
  const calendrier = (e: R) => telechargerIcs({ slug: e.slug, titre: e.titre, debut: prochaineDate(e), fin: prochaineDate(e) === e.debut ? e.fin : null, lieu: e.lieu, adresse: e.adresse, description: e.accroche });

  return (
    <div className="es-pile">
      <div className="es-titre"><h2>Agenda</h2><p>Les sorties, cours et rendez-vous des pôles. Vos prix s’affichent selon votre formule ; l’inscription se fait en un toucher.</p></div>

      {importants.length > 0 && vue === 'toutes' && (
        <div className="act-message important" role="status">
          <div className="act-message-tete"><b style={{ font: '600 19px var(--cond)', letterSpacing: '.03em' }}>Message important de l’organisateur</b></div>
          <p>{importants.map((e) => e.titre).join(', ')}</p>
          <div><button className="btn sm" onClick={() => setVue('miennes')}>Lire dans « Mes activités »</button></div>
        </div>
      )}

      <div className="act-filtres">
        <div className="puces" role="group" aria-label="Afficher">
          <button type="button" className="puce-choix" aria-pressed={vue === 'toutes'} onClick={() => setVue('toutes')}>Tout l’agenda</button>
          <button type="button" className="puce-choix" aria-pressed={vue === 'miennes'} onClick={() => setVue('miennes')}>Mes activités{mesIds.size ? ` (${(evs ?? []).filter((e) => mesIds.has(e.id)).length})` : ''}</button>
        </div>
        {polesPresents.length > 1 && (
          <div className="puces" role="group" aria-label="Filtrer par pôle">
            <button type="button" className="puce-choix" aria-pressed={filtrePole === 'tous'} onClick={() => setFiltrePole('tous')}>Tous les pôles</button>
            {polesPresents.map((id) => { const x = pole(id); return (
              <button key={id} type="button" className="puce-choix pole" style={{ ['--pc' as any]: x?.couleur }} aria-pressed={filtrePole === id} onClick={() => setFiltrePole(filtrePole === id ? 'tous' : id)}>
                <i aria-hidden="true" />{nomCourt(x?.nom ?? id)}</button>); })}
          </div>
        )}
        {typesPresents.length > 1 && (
          <div className="puces" role="group" aria-label="Filtrer par type">
            <button type="button" className="puce-choix" aria-pressed={filtreType === 'tous'} onClick={() => setFiltreType('tous')}>Tous les types</button>
            {TYPES.filter(([k]) => typesPresents.includes(k)).map(([k, l]) => (
              <button key={k} type="button" className="puce-choix" aria-pressed={filtreType === k} onClick={() => setFiltreType(filtreType === k ? 'tous' : k)}>{l}</button>))}
          </div>
        )}
      </div>

      {evs === null ? <p className="muted" role="status">Chargement de l’agenda…</p> : !vus.length ? (
        <div className="es-vide"><p>{vue === 'miennes' ? 'Vous n’êtes inscrit à aucune activité à venir. Touchez « Tout l’agenda » pour choisir.' : filtrePole !== 'tous' || filtreType !== 'tous' ? 'Rien pour ce choix en ce moment. Essayez un autre pôle ou un autre type.' : 'Aucune activité à venir pour l’instant. Les prochains rendez-vous apparaîtront ici.'}</p></div>
      ) : vus.map((e) => {
        const b = ins[e.id];
        const px = prixDe(e, cotisant);
        const reserve = (e.reserve_porteurs || !e.public) && !valide;
        const annulee = e.statut === 'annule';
        const erreur = err && err.id === e.id ? err.m : '';
        const prixInscrit = b ? Number(b.prix_applique ?? 0) : 0;
        const ms = msgs[e.id] ?? [];
        const inf = infos[e.id];
        const reste = e.capacite ? places[e.id] : null;
        const complet = reste === 0;
        return (
          <div key={e.id} className={cible === e.id ? 'act-cible' : undefined}>
            <CarteActivite e={e} pole={pole(e.pole_id)} cotisant={cotisant} id={`act-${e.id}`} restantes={reste}>
              {erreur && <p className="erreur" role="alert">{erreur}</p>}
              {b ? (
                <div style={{ display: 'grid', gap: 14 }}>
                  {fait === e.id && <p className="succes" role="status">C’est fait ! Votre billet est prêt.</p>}
                  <div className="act-billet">
                    <span className="pastille ok">Vous êtes inscrit{b.nb_personnes > 1 ? ` · ${b.nb_personnes} personnes` : ''}</span>
                    {annulee ? <p>Cette activité est annulée. {prixInscrit > 0 && b.paye_le ? 'L’organisateur vous contactera pour le remboursement.' : ''}</p> : (<>
                      <div className="qr-blanc"><QR valeur={b.code} taille={280} alt={`QR du billet ${b.code}`} /></div>
                      <div className="code">{b.code}</div>
                      {prixInscrit > 0 && (b.paye_le ? <span className="pastille ok">Paiement reçu</span>
                        : <p>À régler : <b>{euros(prixInscrit * (b.nb_personnes || 1))}</b>{b.nb_personnes > 1 ? ` (${euros(prixInscrit)} × ${b.nb_personnes})` : ''}{e.lien_paiement ? '' : ', sur place'}.</p>)}
                      <div className="es-actions" style={{ justifyContent: 'center' }}>
                        {prixInscrit > 0 && !b.paye_le && e.lien_paiement && <a className="btn act-payer" href={e.lien_paiement} target="_blank" rel="noopener noreferrer"><Picto n="euro" taille={22} /> Payer maintenant</a>}
                        {inf?.lien_visio && <a className="btn" href={inf.lien_visio} target="_blank" rel="noopener noreferrer"><Picto n="visio" taille={22} /> Rejoindre le cours en ligne</a>}
                        <a className="btn" href={`/carte?billet=${encodeURIComponent(e.slug)}`}>Présenter mon billet</a>
                        <button className="btn o" onClick={() => calendrier(e)}>Ajouter à mon calendrier</button>
                      </div>
                    </>)}
                  </div>
                  {!annulee && (e.rendez_vous || e.a_apporter || inf?.infos_participants) && (
                    <div className="act-pratique">
                      {e.rendez_vous && <div><Picto n="lieu" taille={24} /><div><b>Rendez-vous</b><p>{e.rendez_vous}</p></div></div>}
                      {e.a_apporter && <div><Picto n="sac" taille={24} /><div><b>À apporter</b><p>{e.a_apporter}</p></div></div>}
                      {inf?.infos_participants && <div><Picto n="info" taille={24} /><div><b>Infos pratiques</b><p>{inf.infos_participants}</p></div></div>}
                    </div>
                  )}
                  {ms.length > 0 && (
                    <section aria-label="Messages de l’organisateur">
                      <p className="es-lab">Messages de l’organisateur</p>
                      <ul className="act-messages">
                        {[...ms].sort((x, y) => Number(y.important) - Number(x.important) || +new Date(y.created_at) - +new Date(x.created_at)).map((m) => (
                          <li key={m.id} className={`act-message${m.important ? ' important' : ''}`}>
                            <small>{m.important ? 'Important · ' : ''}{fmtDate(m.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</small>
                            <p>{m.texte}</p>
                          </li>))}
                      </ul>
                    </section>
                  )}
                  {!annulee && !b.pointe_le && (quitter === e.id ? (
                    <div className="act-inscrire">
                      <b>Vous ne pouvez plus venir ?</b>
                      <p style={{ margin: 0 }}>Votre place sera libérée pour quelqu’un d’autre.{prixInscrit > 0 && b.paye_le ? ' Pour un remboursement, contactez l’organisateur.' : ''}</p>
                      <div className="es-actions">
                        <button className="btn danger" disabled={envoi} onClick={() => desinscrire(e)}>{envoi ? '…' : 'Oui, me désinscrire'}</button>
                        <button className="btn o" onClick={() => setQuitter(null)}>Je garde ma place</button>
                      </div>
                    </div>
                  ) : <div><button className="lien" onClick={() => setQuitter(e.id)}>Me désinscrire</button></div>)}
                </div>
              ) : annulee ? null : reserve ? (
                <div className="es-actions"><span className="pastille att">Réservé aux porteurs de la carte</span><button className="btn o sm" onClick={() => aller('carte')}>Activer ma carte</button></div>
              ) : complet && ouvert !== e.id ? (
                <div className="es-actions"><span className="pastille att">Complet</span><button className="btn o sm" onClick={() => calendrier(e)}>Ajouter à mon calendrier</button></div>
              ) : !e.inscriptions_ouvertes ? (
                <div className="es-actions"><span className="pastille">Inscriptions closes</span><button className="btn o sm" onClick={() => calendrier(e)}>Ajouter à mon calendrier</button></div>
              ) : ouvert === e.id ? (
                <div className="act-inscrire">
                  <b>Je m’inscris</b>
                  <div className="champ"><span>Combien serez-vous ?</span>
                    <div className="puces" role="group" aria-label="Nombre de personnes">
                      {[1, 2, 3, 4, 5, 6].filter((n) => n === 1 || reste == null || n <= reste).map((n) => <button key={n} type="button" className="puce-choix" aria-pressed={form.nb === n} onClick={() => setForm((f) => ({ ...f, nb: n }))}>{n === 1 ? 'Moi seul' : `${n} personnes`}</button>)}
                    </div>
                  </div>
                  <div className="grille2">
                    <label className="champ"><span>Contact en cas d’urgence</span><input className="input" value={form.nom} maxLength={80} autoComplete="off" onChange={(x) => setForm((f) => ({ ...f, nom: x.target.value }))} placeholder="Prénom et nom" /></label>
                    <label className="champ"><span>Son téléphone</span><input className="input" type="tel" inputMode="tel" value={form.tel} maxLength={30} onChange={(x) => setForm((f) => ({ ...f, tel: x.target.value }))} placeholder="06…" /></label>
                  </div>
                  <small className="aide">{urgence.nom || urgence.tel ? 'Repris de votre dernière inscription. ' : ''}Seul l’organisateur le voit, pour vous joindre ou joindre vos proches si besoin.</small>
                  <label className="champ"><span>Une remarque ? (facultatif)</span><input className="input" value={form.remarque} maxLength={300} onChange={(x) => setForm((f) => ({ ...f, remarque: x.target.value }))} placeholder="Allergie, poussette, besoin d’aide…" /></label>
                  {px && <p style={{ margin: 0 }}>Prix pour vous : <b>{euros(px.mien)}</b> par personne{form.nb > 1 ? `, soit ${euros(px.mien * form.nb)}` : ''}.{e.lien_paiement ? ' Vous pourrez payer en ligne juste après.' : ''}</p>}
                  {erreur && <p className="erreur" role="alert">{erreur}</p>}
                  <div className="es-actions">
                    <button className="btn act-p" disabled={envoi} onClick={() => inscrire(e)}>{envoi ? 'Inscription…' : 'Confirmer mon inscription'}</button>
                    <button className="btn o" onClick={() => setOuvert(null)}>Annuler</button>
                  </div>
                </div>
              ) : (
                <div className="es-actions">
                  <button className="btn act-p" onClick={() => ouvrir(e)}>Je m’inscris</button>
                  <button className="btn o" onClick={() => calendrier(e)}>Ajouter à mon calendrier</button>
                </div>
              )}
            </CarteActivite>
          </div>
        );
      })}

      <section aria-labelledby="t-tarifs">
        <p className="es-lab" id="t-tarifs">Mes prix pour les activités</p>
        <div className="es-tarifs">
          {cotisant ? (
            <div className="es-info"><span>Cotisant ou senior à jour</span><b>Jusqu’à −{pct} %</b>
              <p>Sur les sorties, cours et ateliers, pour vous et vos enfants mineurs. Les prix varient selon l’activité : votre prix est affiché sur chaque activité.</p></div>
          ) : (
            <div className="es-info"><span>Avec la cotisation</span><b>Jusqu’à −{pct} %</b>
              <p>Avec la carte (30 € par an), vous accédez à toutes les activités. Avec la cotisation (30 €/mois), jusqu’à −{pct} % sur les sorties, cours et ateliers ; seniors (à partir de {ageSenior} ans) : 10 €/mois, même remise que les cotisants. Exemple : une sortie à 20 € → {euros(prixCotisantDe(20, pct))} pour un cotisant.</p></div>
          )}
        </div>
      </section>
    </div>
  );
}
