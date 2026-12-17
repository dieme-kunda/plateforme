'use client';
// Fiche d'une activité (sortie, cours, atelier, rendez-vous) : tout ce qu'il faut savoir et l'inscription sur la même page.
// Membre connecté : inscription en un toucher (son nom est déjà connu). Visiteur : nom, téléphone ou e-mail, si l'activité est ouverte à tous.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { COLS_EV, datesDe, dateLongue, euros, libType, prixDe, publicDe, textePlaces, usePolesCouleurs, type R } from '@/components/activites/commun';
import QR from '@/components/QR';
import { nomFormat } from '@/lib/rubriques';
import Accompagnants, { ChoixLien, pourLaBase, type Personne } from './Accompagnants';

export default function FicheActivite({ slug }: { slug: string }) {
  const sb = createClient();
  const poles = usePolesCouleurs();
  const [e, setE] = useState<R | null | undefined>(undefined);
  const [moi, setMoi] = useState<R | null>(null);
  const [cotisant, setCotisant] = useState(false);
  const [restantes, setRestantes] = useState<number | null | undefined>(undefined);
  const [deja, setDeja] = useState<R | null>(null);
  const [v, setV] = useState({ nom: '', tel: '', email: '', lien: '', urgenceNom: '', urgenceTel: '', accord: true });
  const [avec, setAvec] = useState<Personne[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [err, setErr] = useState('');
  const [billet, setBillet] = useState<{ code: string; prix?: number | null; nb: number } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: s } = await sb.auth.getSession();
      const uid = s.session?.user.id;
      const { data } = await sb.from('evenements').select(COLS_EV).eq('slug', slug).eq('statut', 'publie').maybeSingle();
      setE(data ?? null);
      if (!data) return;
      if (data.capacite) sb.rpc('places_restantes', { p_evenement: data.id }).then(({ data: n, error }) => setRestantes(error ? undefined : (n as number | null)));
      if (uid) {
        const [{ data: p }, { data: c }, { data: i }] = await Promise.all([
          sb.from('profils').select('id,prenom,nom,charte_signee_le').eq('id', uid).maybeSingle(),
          sb.rpc('paie_prix_cotisant', { p: uid }),
          sb.from('inscriptions').select('code,prix_applique,paye_le,nb_personnes').eq('evenement_id', data.id).eq('profil_id', uid).is('annulee_le', null).maybeSingle(),
        ]);
        setMoi(p ?? null); setCotisant(!!c); setDeja(i ?? null);
      }
    })();
  }, [sb, slug]);

  if (e === undefined) return <p className="muted">Chargement…</p>;
  if (e === null) return (
    <div className="panneau" style={{ display: 'grid', gap: 12 }}>
      <h1 style={{ fontSize: 34 }}>Activité introuvable</h1>
      <p style={{ margin: 0 }}>Elle est peut-être réservée aux membres, ou elle n’est plus à l’agenda.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Link className="btn" href={`/connexion?suite=${encodeURIComponent(`/activites/${slug}`)}`}>Me connecter</Link>
        <Link className="btn o" href="/actualites?rubrique=evenement">Tout l’agenda</Link>
      </div>
    </div>
  );

  const pole = poles.find((p) => p.id === e.pole_id);
  const dates = datesDe(e);
  const prix = prixDe(e, cotisant);
  const ouvertATous = e.public && !e.reserve_porteurs;
  const complet = restantes !== undefined && restantes !== null && restantes <= 0;
  const passe = dates.length && +new Date(dates[dates.length - 1]) < Date.now() - 12 * 3600e3;

  const sInscrireMembre = async () => {
    setEnvoi(true); setErr('');
    if (avec.some((x) => !x.prenom.trim() && (x.nom.trim() || x.telephone.trim()))) { setEnvoi(false); setErr('Indiquez le prénom de chaque personne qui vient avec vous.'); return; }
    const { data, error } = await sb.rpc('inscrire_activite_complet', { p_evenement: e.id, p_personnes: pourLaBase(avec), p_contact_ok: v.accord, p_urgence_nom: v.urgenceNom || null, p_urgence_tel: v.urgenceTel || null });
    setEnvoi(false);
    if (error) { setErr(error.message); return; }
    const d = data as R; setBillet({ code: d.code, prix: d.prix, nb: 1 + pourLaBase(avec).length });
  };
  const sInscrireVisiteur = async (x: React.FormEvent) => {
    x.preventDefault(); setErr('');
    if (v.nom.trim().length < 2) { setErr('Indiquez votre nom et prénom.'); return; }
    if (!v.tel.trim() && !v.email.trim()) { setErr('Indiquez un téléphone ou un e-mail pour vous retrouver.'); return; }
    if (avec.some((x) => !x.prenom.trim() && (x.nom.trim() || x.telephone.trim()))) { setErr('Indiquez le prénom de chaque personne qui vient avec vous.'); return; }
    setEnvoi(true);
    const { data, error } = await sb.rpc('inscrire_evenement_complet', { ev_slug: e.slug, p_nom: v.nom.trim(), p_tel: v.tel.trim() || null, p_email: v.email.trim() || null,
      p_lien: v.lien || null, p_contact_ok: v.accord, p_personnes: pourLaBase(avec) });
    setEnvoi(false);
    if (error) { setErr(error.message); return; }
    setBillet({ code: String(data), prix: prix?.plein ?? null, nb: 1 + pourLaBase(avec).length });
  };

  const code = billet?.code ?? deja?.code;
  return (
    <article className="fa">
      <p className="fa-meta"><span className={`fa-rub r-${e.type === 'cours' || e.type === 'atelier' ? 'cours' : 'evenement'}`}>{libType(e.type)}</span>
        <span className="fa-format">{nomFormat(e.format)}</span>
        {pole && <span>{pole.nom}</span>}{!e.public && <span>Membres</span>}</p>
      <h1>{e.titre}</h1>
      {e.accroche && <p className="fa-resume">{e.accroche}</p>}
      {e.photo_url && <img className="fa-image" src={e.photo_url} alt="" />}

      <dl className="act-infos">
        <div><dt>Quand</dt><dd>{dates.length > 1 ? <>{dates.length} séances<ul>{dates.map((d) => <li key={d}>{dateLongue(d)}</li>)}</ul></> : dates[0] ? dateLongue(dates[0]) : '—'}</dd></div>
        <div><dt>Comment</dt><dd>{nomFormat(e.format)}{e.format !== 'sur_place' ? ' · le lien de la visio est donné aux inscrits' : ''}</dd></div>
        {(e.lieu || e.adresse) && <div><dt>Où</dt><dd>{[e.lieu, e.adresse].filter(Boolean).join(', ')}{e.adresse && <> · <a className="lien" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([e.lieu, e.adresse].filter(Boolean).join(' '))}`} target="_blank" rel="noopener">Itinéraire</a></>}</dd></div>}
        {publicDe(e) && <div><dt>Pour qui</dt><dd>{publicDe(e)}</dd></div>}
        <div><dt>Prix</dt><dd>{prix ? (prix.plein === prix.reduit ? euros(prix.plein) : <>{euros(prix.plein)} avec la carte · <b>{euros(prix.reduit)}</b> pour les cotisants et les seniors</>) : (e.tarif || 'Gratuit')}{prix && dates.length > 1 ? ' (pour l’ensemble des séances)' : ''}</dd></div>
        {e.capacite && <div><dt>Places</dt><dd>{textePlaces(e, restantes)}</dd></div>}
        {e.rendez_vous && <div><dt>Rendez-vous</dt><dd>{e.rendez_vous}</dd></div>}
        {e.a_apporter && <div><dt>À apporter</dt><dd>{e.a_apporter}</dd></div>}
      </dl>
      {e.description && <div className="fa-texte">{String(e.description).split(/\n{2,}/).map((p: string, k: number) => <p key={k}>{p}</p>)}</div>}

      <section className="panneau act-inscr" aria-labelledby="t-inscr">
        <h2 id="t-inscr">{code ? 'Vous êtes inscrit' : 'Je m’inscris'}</h2>
        {code ? (<>
          <div className="billet"><span className="lab" style={{ color: 'var(--sable)' }}>{e.titre}</span><QR valeur={code} taille={190} /><div className="code">{code}</div></div>
          {(billet?.prix ?? deja?.prix_applique) ? <p style={{ margin: 0 }}>À régler : <b>{euros(Number(billet?.prix ?? deja?.prix_applique) * (billet?.nb ?? deja?.nb_personnes ?? 1))}</b>{(billet?.nb ?? deja?.nb_personnes ?? 1) > 1 ? ` (${billet?.nb ?? deja?.nb_personnes} personnes × ${euros(Number(billet?.prix ?? deja?.prix_applique))})` : ''}{deja?.paye_le ? ' · déjà payé ✓' : ', sur place ou auprès de la trésorerie, avec ce billet. Le paiement en ligne arrive bientôt.'}</p> : null}
          <p className="small muted" style={{ margin: 0 }}>Montrez ce billet à l’entrée.{moi ? ' Il reste aussi dans votre espace.' : ' Faites une capture d’écran pour le garder.'}</p>
        </>) : passe ? <p style={{ margin: 0 }}>Cette activité est terminée.</p>
          : !e.inscriptions_ouvertes ? <p style={{ margin: 0 }}>Les inscriptions sont closes.</p>
          : complet ? <p style={{ margin: 0 }}>C’est complet. Écrivez au pôle pour être prévenu si une place se libère.</p>
          : moi ? (<>
            <p style={{ margin: 0 }}>Vous vous inscrivez au nom de <b>{moi.prenom} {moi.nom}</b>.{prix ? ` Votre prix : ${euros(prix.mien)}${cotisant ? ' (prix cotisant)' : ''}.` : ''}</p>
            <div className="act-inscr-champs">
              <Accompagnants liste={avec} changer={setAvec} />
              {e.type === 'sortie' && <><label className="champ"><span>Personne à prévenir (facultatif)</span><input className="input" value={v.urgenceNom} onChange={(x) => setV({ ...v, urgenceNom: x.target.value })} /></label>
                <label className="champ"><span>Son téléphone</span><input className="input" type="tel" value={v.urgenceTel} onChange={(x) => setV({ ...v, urgenceTel: x.target.value })} /></label></>}
            </div>
            <label className="coche"><input type="checkbox" checked={v.accord} onChange={(x) => setV({ ...v, accord: x.target.checked })} /><span>{avec.length ? 'Ces personnes sont d’accord pour' : 'J’accepte de'} recevoir les nouvelles de la maison (activités, rendez-vous).</span></label>
            <button className="btn xl" style={{ justifySelf: 'start' }} disabled={envoi} onClick={sInscrireMembre}>{envoi ? 'Un instant…' : 'Je m’inscris'}</button>
          </>) : ouvertATous ? (
            <form className="act-inscr-champs" onSubmit={sInscrireVisiteur} noValidate>
              <label className="champ"><span>Nom et prénom</span><input className="input" autoComplete="name" value={v.nom} onChange={(x) => setV({ ...v, nom: x.target.value })} /></label>
              <label className="champ"><span>Téléphone</span><input className="input" type="tel" autoComplete="tel" value={v.tel} onChange={(x) => setV({ ...v, tel: x.target.value })} /></label>
              <label className="champ"><span>E-mail</span><input className="input" type="email" autoComplete="email" value={v.email} onChange={(x) => setV({ ...v, email: x.target.value })} /></label>
              <ChoixLien id="lien-moi" valeur={v.lien} changer={(x) => setV({ ...v, lien: x })} />
              <Accompagnants liste={avec} changer={setAvec} />
              <label className="coche" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={v.accord} onChange={(x) => setV({ ...v, accord: x.target.checked })} /><span>{avec.length ? 'Ces personnes et moi acceptons' : 'J’accepte'} de recevoir les nouvelles de la maison (activités, rendez-vous). Vos coordonnées ne sont ni vendues ni transmises.</span></label>
              <button className="btn xl" disabled={envoi}>{envoi ? 'Un instant…' : 'Recevoir mon billet'}</button>
              <p className="small muted" style={{ margin: 0, gridColumn: '1 / -1' }}>{prix && prix.plein !== prix.reduit ? `Membre cotisant ? Connectez-vous pour payer ${euros(prix.reduit)} au lieu de ${euros(prix.plein)}. ` : ''}<Link className="lien" href={`/connexion?suite=${encodeURIComponent(`/activites/${e.slug}`)}`}>Me connecter</Link></p>
            </form>
          ) : (<>
            <p style={{ margin: 0 }}>Cette activité est réservée aux membres qui ont leur carte.</p>
            <Link className="btn" style={{ justifySelf: 'start' }} href={`/connexion?suite=${encodeURIComponent(`/activites/${e.slug}`)}`}>Me connecter pour m’inscrire</Link>
          </>)}
        {err && <p className="erreur" role="alert" style={{ margin: 0 }}>{err}</p>}
      </section>

      <div className="cg-partage">
        <a className="btn o sm" href={`https://wa.me/?text=${encodeURIComponent(`${e.titre} — https://diemekunda.com/activites/${e.slug}`)}`} target="_blank" rel="noopener">Partager sur WhatsApp</a>
        <Link className="btn o sm" href="/actualites?rubrique=evenement">Les autres activités</Link>
      </div>
    </article>
  );
}
