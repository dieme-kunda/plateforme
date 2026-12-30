'use client';
/**
 * Espace membre, rubrique « Deuils » (#deuil, #deuil/<dossier>) :
 *  - membres : les avis diffusés, « Je serai présent » par date, les listes par nom de famille, les mises à jour ;
 *  - famille et capitaine : relire et valider l'avis (en décochant ce qu'elle veut), les tâches du capitaine,
 *    les contacts utiles transmis, les totaux des caisses, qui sera présent, le bilan.
 */
import { telHref, telLisible } from '@/lib/telephone';
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/Toast';
import { Picto, type Aller } from '@/components/espace/base';
import { eurD, libRole, quandFr } from '@/lib/deuil';
import { Bascule, msg, TexteAvis, useLecture, type R } from './commun';
import { Bilan } from './Trace';
import './deuil.css';

export default function EspaceDeuil({ id, aller }: { id?: string | null; aller: Aller }) {
  if (id) return <AvisDeuil id={id} retour={() => aller('deuil')} />;
  return <ListeAvis ouvrir={(x) => { history.pushState(null, '', `#deuil/${x}`); dispatchEvent(new HashChangeEvent('hashchange')); }} aller={aller} />;
}

function ListeAvis({ ouvrir, aller }: { ouvrir: (id: string) => void; aller: Aller }) {
  const { data, indispo } = useLecture<R[]>('deuils_espace', {});
  const liste = (data ?? []) as R[];
  return (
    <div className="dl-espace">
      <p className="dl-intro">Quand un deuil touche la famille, l’avis arrive ici. Dites à la famille si vous serez présent, et inscrivez-vous sur la liste de votre famille ou de votre village.</p>
      {indispo ? <p className="muted">Les avis de deuil arrivent avec la mise à jour de l’application.</p> : data === undefined ? <p className="muted" role="status">Chargement…</p> : !liste.length ? (
        <div className="vide"><Picto n="feuille" /><b>Aucun avis de deuil en ce moment.</b><p>Pour signaler un décès, touchez « Un décès dans la famille » dans Demandes.</p>
          <button type="button" className="btn o" onClick={() => aller('demandes', { deces: true })}>Signaler un décès</button></div>
      ) : (
        <ul className="dl-avis-liste">
          {liste.map((x) => (
            <li key={x.id}>
              <button type="button" className="carte-blanche dl-avis-carte" onClick={() => ouvrir(x.id)}>
                <span className="dl-avis-lab">{x.role === 'membre' ? 'Avis de décès' : x.role === 'capitaine' ? 'Vous êtes le capitaine' : 'Votre famille'}{x.a_relire ? ' · à relire' : ''}</span>
                <b>{x.defunt_nom || 'Le deuil de votre famille'}</b>
                <span>{[x.defunt_village, x.resume].filter(Boolean).join(' · ')}</span>
                <Picto n="chevron" className="dl-chev" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="lien" onClick={() => aller('coutumes')}>Lire « Accompagner un deuil chez nous »</button>
    </div>
  );
}

function AvisDeuil({ id, retour }: { id: string; retour: () => void }) {
  const sb = createClient();
  const { data, err, charger } = useLecture<R>('deuil_espace', { p_dossier: id });
  if (data === undefined) return <p className="muted" role="status">Chargement…</p>;
  if (!data) return <div className="vide"><b>Avis introuvable.</b><p>{err || 'Il a peut-être été retiré, ou il est réservé à la famille.'}</p><button className="btn o" onClick={retour}>Tous les avis</button></div>;
  const presence = async (date: string, oui: boolean) => {
    const { error } = await sb.rpc('deuil_presence', { p_date: date, p_present: oui });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast(oui ? 'La famille saura que vous serez présent.' : 'C’est noté : vous ne viendrez pas ce jour-là.'); charger();
  };
  const dates = ((data.dates as R[]) ?? []).filter((x) => x.jour);
  return (
    <div className="dl-espace">
      <button type="button" className="lien dl-retour" onClick={retour}><Picto n="retour" /> Tous les avis</button>
      <header className="dl-espace-tete">
        <p className="dl-avis-lab">{data.famille ? (data.capitaine ? 'Vous êtes le capitaine de la famille' : 'Votre famille') : 'Avis de décès'}</p>
        <h2>{data.defunt_nom || 'Le deuil de votre famille'}</h2>
      </header>
      {data.famille && <Famille d={data} recharger={charger} />}
      {data.diffuse ? <section className="carte-blanche dl-bloc" aria-label="L’avis"><TexteAvis texte={data.texte} /></section>
        : data.famille && <p className="dl-bandeau">L’avis n’est pas encore envoyé aux membres. Rien ne part sans votre accord.</p>}
      {dates.length > 0 && (
        <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-dates">
          <h3 id="dl-e-dates">Les dates</h3>
          <ul className="dl-e-dates">
            {dates.map((x) => (
              <li key={x.id}>
                <div><b>{x.libelle}</b><span>{quandFr(x)}</span>{x.heures && /\(/.test(x.heures) && <small>Soit {x.heures}</small>}{(x.lieu || x.adresse) && <span>{[x.lieu, x.adresse].filter(Boolean).join(', ')}</span>}
                  <small>{x.presents ? `${x.presents} personne${x.presents > 1 ? 's' : ''} ${x.presents > 1 ? 'ont' : 'a'} dit venir` : 'Personne n’a encore répondu'}</small>
                  {Array.isArray(x.noms) && x.noms.length > 0 && <small>Seront présents : {x.noms.join(', ')}</small>}</div>
                {data.peut_repondre && (x.moi_present
                  ? <button type="button" className="btn o sm" onClick={() => presence(x.id, false)} aria-label={`Je ne viendrai pas : ${x.libelle}`}><Picto n="coche" /> Je serai présent</button>
                  : <button type="button" className="btn sm" onClick={() => presence(x.id, true)} aria-label={`Je serai présent : ${x.libelle}`}>Je serai présent</button>)}
              </li>
            ))}
          </ul>
          {data.mineur && <p className="small">Un parent répond pour la famille.</p>}
        </section>
      )}
      {(data.listes as R[])?.length > 0 && <ListesMembre d={data} recharger={charger} />}
      {(data.maj as R[])?.length > 0 && (
        <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-maj">
          <h3 id="dl-e-maj">Les mises à jour</h3>
          <ul className="dl-majs">{(data.maj as R[]).map((m, i) => <li key={i}><small>{new Date(m.le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</small> {m.texte.replace(/^Mise à jour : /, '')}</li>)}</ul>
        </section>
      )}
      {!data.famille && <RappelVisite actif={!!data.rappel_visite} recu={!!data.rappel_recu} />}
    </div>
  );
}

/** « Je m'inscris sur la liste de ma famille » : nom et participation (facultative, vue seulement de la famille et de la trésorerie). */
function ListesMembre({ d, recharger }: { d: R; recharger: () => void }) {
  const sb = createClient();
  const [montants, setMontants] = useState<Record<string, string>>({});
  const listes = d.listes as R[];
  if (d.famille) return null; // la famille voit les listes complètes dans son bloc
  const inscrire = async (l: R) => {
    const m = montants[l.id];
    const { error } = await sb.rpc('deuil_liste_inscrire', { p_liste: l.id, p_nom: null, p_montant: m ? Number(m.replace(',', '.')) : null });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast('Vous êtes inscrit sur la liste. Merci pour la famille.'); recharger();
  };
  const retirer = async (l: R) => {
    const { error } = await sb.rpc('deuil_liste_retirer', { p_nom: l.moi.id });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  return (
    <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-listes">
      <h3 id="dl-e-listes">Les listes par nom de famille</h3>
      <p className="small">Chaque famille ou village a sa liste. Inscrivez votre nom : la famille pourra vous remercier et citer les noms dans les prières. La participation est facultative ; seules la famille et la trésorerie la voient. Le billet se dépose dans l’urne, sur place.</p>
      <ul className="dl-e-listes">
        {listes.map((l) => (
          <li key={l.id}>
            <b>{l.nom}</b>
            {l.moi ? <span className="dl-ok"><Picto n="coche" /> Vous êtes inscrit{l.moi.montant != null ? ` (${eurD(l.moi.montant)})` : ''} <button type="button" className="lien" onClick={() => retirer(l)}>Retirer mon nom</button></span>
              : d.peut_repondre ? (
                <form className="dl-liste-ajout" onSubmit={(e) => { e.preventDefault(); inscrire(l); }}>
                  <label className="champ court"><span>Participation (facultatif, en €)</span><input className="input" inputMode="decimal" value={montants[l.id] ?? ''} onChange={(e) => setMontants({ ...montants, [l.id]: e.target.value })} /></label>
                  <button className="btn sm">M’inscrire</button>
                </form>) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RappelVisite({ actif, recu }: { actif: boolean; recu: boolean }) {
  const sb = createClient();
  const [oui, setOui] = useState(actif);
  const changer = async (v: boolean) => {
    const { error } = await sb.rpc('regler_rappel_visite', { p_oui: v });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    setOui(v); toast(v ? 'Vous recevrez de nouveau le rappel « On donne, on reçoit ».' : 'Vous ne recevrez plus ce rappel.');
  };
  if (!recu && actif) return null;
  return (
    <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-rappel">
      <h3 id="dl-e-rappel">On donne, on reçoit</h3>
      <p className="small">Votre famille a été soutenue lors d’un deuil. Quand un nouveau deuil touche la communauté, un rappel doux vous invite à rendre visite. Une seule fois par deuil, jamais la nuit.</p>
      <Bascule coche={oui} changer={changer}>Recevoir ce rappel</Bascule>
    </section>
  );
}

/** Le bloc de la famille et du capitaine. */
function Famille({ d, recharger }: { d: R; recharger: () => void }) {
  const sb = createClient();
  const a = d.avis as R;
  const [opts, setOpts] = useState<R>(a.options ?? {});
  const [apercu, setApercu] = useState<R>(a.textes ?? {});
  const [correction, setCorrection] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const cle = useMemo(() => JSON.stringify(opts), [opts]);
  useEffect(() => {
    if (!a.a_moi_de_relire) return;
    let fini = false;
    sb.rpc('deuil_apercu', { p_dossier: d.id, p: opts }).then(({ data }) => { if (!fini && data) setApercu(data as R); });
    return () => { fini = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle, a.a_moi_de_relire, d.id]);
  const repondre = async (ok: boolean) => {
    setEnvoi(true);
    const { error } = await sb.rpc('deuil_avis_repondre', { p_dossier: d.id, p_ok: ok, p_options: opts, p_message: ok ? null : correction });
    setEnvoi(false);
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast(ok ? 'Merci. L’avis est validé : l’accompagnant va le diffuser.' : 'Votre demande de correction est envoyée.'); recharger();
  };
  const cocher = async (t: R) => {
    const { error } = await sb.rpc('deuil_tache_cocher', { p_tache: t.id, p_fait: !t.fait_le });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  const retirerSite = async () => {
    const { error } = await sb.rpc('deuil_retirer_avis', { p_dossier: d.id, p_site_seulement: true });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    toast('L’avis n’est plus sur le site public.'); recharger();
  };
  const papiers = async (oui: boolean) => {
    const { error } = await sb.rpc('deuil_accord_papiers', { p_dossier: d.id, p_oui: oui });
    if (error) { toast(msg(error), { type: 'err' }); return; }
    recharger();
  };
  const restantes = ((d.taches as R[]) ?? []).filter((t) => !t.fait_le).length;
  return (
    <>
      {a.a_moi_de_relire && (
        <section className="carte-blanche dl-bloc dl-relire" aria-labelledby="dl-e-relire">
          <h3 id="dl-e-relire">L’avis à relire</h3>
          <p>Rien n’est envoyé sans votre accord. Le nom complet, le village et la ville sont toujours écrits ; vous choisissez le reste.</p>
          {a.statut === 'a_corriger' && a.message && <p className="dl-bandeau">Votre demande : {a.message}</p>}
          <div className="puces" role="group" aria-label="Ce que vous voulez dans l’avis">
            <button type="button" className="puce-choix" aria-pressed={opts.niveau_avis === 'maximum'} onClick={() => setOpts({ ...opts, niveau_avis: 'maximum' })}>Le maximum d’informations</button>
            <button type="button" className="puce-choix" aria-pressed={opts.niveau_avis === 'essentiel'} onClick={() => setOpts({ ...opts, niveau_avis: 'essentiel' })}>Seulement le nom et le village</button>
          </div>
          {opts.niveau_avis === 'maximum' && <>
            {a.a_conjoint && <Bascule coche={!!opts.montrer_conjoint} changer={(v) => setOpts({ ...opts, montrer_conjoint: v })}>« Époux de » ou « épouse de »</Bascule>}
            {a.a_enfants && <Bascule coche={!!opts.montrer_enfants} changer={(v) => setOpts({ ...opts, montrer_enfants: v })}>Les enfants</Bascule>}
            {a.a_mineurs && <Bascule coche={!!opts.montrer_mineurs} changer={(v) => setOpts({ ...opts, montrer_mineurs: v })} aide="Leur prénom seulement.">Les prénoms des enfants mineurs</Bascule>}
          </>}
          <Bascule coche={!!opts.site_public} changer={(v) => setOpts({ ...opts, site_public: v })} aide="Ceux qui ne sont pas inscrits pourront l’apprendre et venir vous rendre visite. Jamais de numéro de téléphone.">Publier aussi sur le site public</Bascule>
          {opts.site_public && <p className="small">Sur le site public, seule la ville du recueillement apparaît, jamais l’adresse. Les membres reçoivent l’adresse complète.</p>}
          <div className="dl-apercus">
            <div><p className="lab">Ce que liront les membres</p><TexteAvis titre={apercu.titre} texte={apercu.membres} /></div>
            {opts.site_public && <div><p className="lab">Ce que lira le site public</p><TexteAvis titre={apercu.titre} texte={apercu.site} /></div>}
          </div>
          <button type="button" className="btn xl plein" disabled={envoi} onClick={() => repondre(true)}><Picto n="coche" /> Je valide l’avis</button>
          <form className="dl-oral" onSubmit={(e) => { e.preventDefault(); repondre(false); }}>
            <label className="champ"><span>Quelque chose à corriger ?</span><input className="input" value={correction} maxLength={500} onChange={(e) => setCorrection(e.target.value)} /></label>
            <button className="btn o sm" disabled={envoi || correction.trim().length < 3}>Demander une correction</button>
          </form>
        </section>
      )}
      {(d.taches as R[])?.length > 0 && (
        <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-taches">
          <h3 id="dl-e-taches">{d.capitaine ? 'Vos tâches de capitaine' : 'Les tâches du capitaine'} <small>{restantes} à faire</small></h3>
          <ul className="dl-taches">
            {(d.taches as R[]).map((t) => (
              <li key={t.id} className={t.fait_le ? 'faite' : ''}>
                {d.capitaine ? <label><input type="checkbox" checked={!!t.fait_le} onChange={() => cocher(t)} /><span>{t.titre}{t.fait_le && <small>Fait</small>}</span></label>
                  : <span className="dl-tache-lue">{t.fait_le ? <Picto n="coche" /> : <span className="dl-puce" aria-hidden="true" />}<span>{t.titre}{t.fait_le ? <small>Fait</small> : null}</span></span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {(d.contacts as R[])?.length > 0 || d.accompagnant ? (
        <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-contacts">
          <h3 id="dl-e-contacts">Les contacts utiles</h3>
          <ul className="dl-e-contacts">
            {d.accompagnant && <li><div><b>{d.accompagnant.nom}</b><span>Votre accompagnant, pôle Solidarité</span></div>{d.accompagnant.telephone && <a className="btn o sm" href={telHref(String(d.accompagnant.telephone))}><Picto n="tel" /> Appeler</a>}</li>}
            {(d.contacts as R[]).map((c, i) => <li key={i}><div><b>{c.nom}</b><span>{libRole(c.role)}{c.village_zone ? ` · ${c.village_zone}` : ''}</span></div>{c.telephone && <a className="btn o sm" href={telHref(String(c.telephone))}><Picto n="tel" /> {telLisible(String(c.telephone))}</a>}</li>)}
          </ul>
        </section>
      ) : null}
      {(d.caisses as R[])?.length > 0 && (
        <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-caisses">
          <h3 id="dl-e-caisses">Les caisses</h3>
          <p className="small">Tenues par la trésorerie de la maison, en toute transparence pour vous. Aucun reçu fiscal.</p>
          <ul className="dl-e-caisses">
            {(d.caisses as R[]).map((c) => (
              <li key={c.id}><div><b>{c.libelle}</b><span>{eurD(c.entrees)} reçus{Number(c.remis_famille) ? `, dont ${eurD(c.remis_famille)} déjà remis à la famille` : ''} · {eurD(c.sorties)} sortis</span>
                {(c.origines as R[])?.length > 0 && <small>Enveloppes : {(c.origines as R[]).map((o) => `${o.origine}${o.montant != null ? ` (${eurD(o.montant)})` : ''}`).join(', ')}</small>}</div>
                {/* Vérif. intégration V9 (2) : même règle que la base et que la trésorerie (Argent) : l'argent remis directement à la famille n'est plus dans la caisse */}
                <b className="dl-e-solde">{eurD(Number(c.entrees) - Number(c.remis_famille ?? 0) - Number(c.sorties))}</b></li>
            ))}
          </ul>
        </section>
      )}
      {(d.listes as R[])?.length > 0 && (
        <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-flistes">
          <h3 id="dl-e-flistes">Les listes : pour remercier</h3>
          {(d.listes as R[]).map((l) => <div key={l.id} className="dl-liste"><b>{l.nom}</b>{(l.noms as R[])?.length ? <ul className="dl-liste-noms">{(l.noms as R[]).map((n) => <li key={n.id}><span>{n.nom}{n.montant != null ? <small> · {eurD(n.montant)}</small> : null}</span></li>)}</ul> : <p className="muted">Personne encore.</p>}</div>)}
        </section>
      )}
      <section className="carte-blanche dl-bloc" aria-labelledby="dl-e-papiers">
        <h3 id="dl-e-papiers">Vos papiers</h3>
        <p className="small">Vos papiers sont gardés en sécurité par la maison. Acceptez-vous qu’ils soient transmis aux services utiles (mairie, pompes funèbres, assurance, rapatriement) quand c’est nécessaire ?</p>
        <div className="puces" role="group" aria-label="Transmission des papiers">
          <button type="button" className="puce-choix" aria-pressed={d.accord_papiers === true} onClick={() => papiers(true)}>Oui, j’accepte</button>
          <button type="button" className="puce-choix" aria-pressed={d.accord_papiers === false} onClick={() => papiers(false)}>Non</button>
        </div>
        {a.site_en_ligne && <button type="button" className="lien" onClick={retirerSite}>Retirer l’avis du site public</button>}
      </section>
      {d.bilan && <Bilan b={d.bilan} />}
    </>
  );
}
