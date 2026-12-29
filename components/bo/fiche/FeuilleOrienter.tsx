'use client';
// « Orienter vers l'extérieur » (maquettes 07b et 07c) : le geste central de la maison. Le bon service (carnet vérifié),
// la fiche, la marche à suivre, la carte « À montrer au guichet » que la famille reçoit dans son espace, et toujours une date
// pour faire le point. La famille fait ses démarches ; la maison oriente. Sans retour daté, ce n'est pas une aide, c'est un renvoi.
import { telLisible } from '@/lib/telephone';
import { useEffect, useMemo, useState } from 'react';
import type { NiveauOrientation, Uuid } from '@/lib/bo/types';
import { annulerAccompagnement, orienter } from '@/lib/bo/api';
import { NIVEAUX_ORIENTATION } from '@/lib/bo/lexique';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import Etiquette from '@/components/bo/commun/Etiquette';
import { useFiche } from './contexte';
import { Erreur, Pilules, Zone } from './champs';
import { erreur, jourMots, jourParis, quandMots } from './outils';

type Service = { id: Uuid; code: string; nom: string; pour_qui: string | null; telephone: string | null; telephone_note: string | null; site: string | null;
  adresse: string | null; horaires: string | null; a_apporter: string[]; limites: string | null; pole_id: string; verifie_le: string; statut: string; source_url: string };
type Fiche = { cle: string; titre: string; lien_officiel: string; pole_id: string; a_garder: string | null };
type Etape = { libelle: string; guichet: string };

const vieux = (j: string) => (Date.now() - new Date(`${j}T12:00:00Z`).getTime()) / 86400000 > 183;

export default function FeuilleOrienter({ besoinId: besoinDepart, remplace, fermer }: { besoinId?: Uuid | null; remplace?: Uuid | null; fermer: () => void }) {
  const { sb, id, fiche, prenom, recharger, montrer, ouvrir, numero } = useFiche();
  const [services, setServices] = useState<Service[] | null>(null);
  const [fiches, setFiches] = useState<Fiche[]>([]);
  const [cherche, setCherche] = useState('');
  useEffect(() => {
    void sb.from('services_exterieurs').select('id, code, nom, pour_qui, telephone, telephone_note, site, adresse, horaires, a_apporter, limites, pole_id, verifie_le, statut, source_url')
      .eq('actif', true).order('nom').then(({ data }) => setServices((data ?? []) as Service[]));
    void sb.from('fiches_demarches').select('cle, titre, lien_officiel, pole_id, a_garder').eq('actif', true).order('titre').then(({ data }) => setFiches((data ?? []) as Fiche[]));
  }, [sb]);

  const [besoin, setBesoin] = useState<string | null>(besoinDepart ?? fiche.besoins.find((b) => (b.demarches ?? []).some((d) => d.etat === 'bloque'))?.id ?? fiche.besoins[0]?.id ?? null);
  const [service, setService] = useState<Service | null>(null);
  const [ficheCle, setFicheCle] = useState<string | null>(null);
  const [etapes, setEtapes] = useState<Etape[]>([{ libelle: '', guichet: '' }]);
  const [niveau, setNiveau] = useState<NiveauOrientation>('informer');
  const [question, setQuestion] = useState('');
  const [retour, setRetour] = useState<'15' | '30' | 'autre'>('15');
  const [jour, setJour] = useState(jourParis(15));
  const [enCours, setEnCours] = useState(false);
  const [fait, setFait] = useState<{ service?: Uuid } | null>(null);
  const [msg, setMsg] = useState('');

  const b = fiche.besoins.find((x) => x.id === besoin);
  const bloquee = (b?.demarches ?? []).find((d) => d.etat === 'bloque');
  // le carnet : les services du pôle qui suit en premier, puis les autres ; filtre par mot
  const liste = useMemo(() => {
    const q = cherche.trim().toLowerCase();
    // pertinence : les mots du besoin et de ses démarches (« mairie », « consulat »…) retrouvés dans le nom du service
    const mots = `${b?.libelle ?? ''} ${b?.sous_titre ?? ''} ${(b?.demarches ?? []).map((d) => d.libelle).join(' ')}`.toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter((m) => m.length > 4);
    const score = (s: Service) => { const n = `${s.nom} ${s.pour_qui ?? ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return mots.filter((m) => n.includes(m)).length * 10 + Number(s.pole_id === fiche.demande.pole_id); };
    return (services ?? []).filter((s) => !q || `${s.nom} ${s.pour_qui ?? ''}`.toLowerCase().includes(q)).sort((a, c) => score(c) - score(a));
  }, [services, cherche, fiche.demande.pole_id, b]);
  const fichesProposees = useMemo(() => {
    const q = (service?.nom ?? cherche).toLowerCase();
    const mots = q.split(/\W+/).filter((m) => m.length > 4);
    const lies = fiches.filter((f) => mots.some((m) => f.titre.toLowerCase().includes(m)));
    return (lies.length ? lies : fiches.filter((f) => f.pole_id === fiche.demande.pole_id)).slice(0, 6);
  }, [fiches, service, cherche, fiche.demande.pole_id]);

  const choisirService = (s: Service) => {
    setService(s);
    if (!question) setQuestion(`A-t-elle pu faire sa démarche auprès de ${s.nom.split(' (')[0]} ?`);
    if (!etapes[0].libelle) setEtapes([{ libelle: `Contacter ${s.nom.split(' (')[0]}`, guichet: '' }]);
  };
  const changerEtape = (i: number, e: Partial<Etape>) => setEtapes((l) => l.map((x, k) => (k === i ? { ...x, ...e } : x)));
  const retourJour = retour === 'autre' ? jour : jourParis(Number(retour));
  const etapesOk = etapes.filter((e) => e.libelle.trim());

  const envoyer = async () => {
    setMsg('');
    if (!besoin && etapesOk.length) { setMsg('Choisissez le besoin concerné.'); return; }
    if (!service && !ficheCle) { setMsg('Choisissez un service du carnet, ou au moins une fiche.'); return; }
    setEnCours(true);
    const r = await orienter(sb, id, {
      besoin_id: besoin ?? undefined, service_id: service?.id, fiche_cle: ficheCle ?? undefined, niveau,
      libelle: service ? `Orienter vers ${service.nom.split(' (')[0]}` : undefined,
      libelle_famille: service ? `Où aller : ${service.nom.split(' (')[0]}` : undefined,
      retour_le: retourJour, question_retour: question.trim() || undefined,
      demarches: etapesOk.map((e) => ({ libelle: e.libelle.trim(), libelle_famille: e.libelle.trim(), guichet: e.guichet.trim() || undefined,
        lien: service?.site ?? undefined, fiche_cle: ficheCle ?? undefined })),
    });
    setEnCours(false);
    if (r.error) { setMsg(erreur(r.error)); return; }
    // la ligne « Orienter » prévue au plan est remplacée par l'orientation faite
    if (remplace) await annulerAccompagnement(sb, remplace);
    await recharger();
    montrer(`Orientation envoyée dans l’espace de ${prenom}. Point de retour ${quandMots(`${retourJour}T17:00:00Z`)}.`);
    setFait({ service: service?.id });
  };

  if (fait) return (
    <Feuille titre="C’est dans son espace" ouverte fermer={fermer}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Plus tard</button>,
        <button key="b" type="button" className="bo-btn" onClick={() => ouvrir(`repondre/orientation${fait.service ? `/${fait.service}` : ''}`)}><Icone n="bulle" />Lui écrire</button>]}>
      <p className="fd-recap riz"><Icone n="coche" /><span>{prenom} voit maintenant où aller, quoi apporter et ses {etapesOk.length || ''} étape{etapesOk.length > 1 ? 's' : ''} à cocher. Le point de retour est dans votre journée, {quandMots(`${retourJour}T17:00:00Z`)}.</span></p>
      <p>Prévenez-la avec un message court, écrit à l’avance par la maison : vous le relisez avant qu’il parte.</p>
    </Feuille>
  );

  return (
    <Feuille titre="Orienter vers l’extérieur" ouverte fermer={fermer} large
      sousTitre={<>{b ? `Pour le besoin « ${b.libelle} ». ` : ''}Le bon service, la marche à suivre, la carte à montrer, et une date pour faire le point.</>}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" disabled={enCours} onClick={envoyer}><Icone n="envoyer" />{enCours ? 'Envoi…' : `Envoyer à ${prenom}`}</button>]}>
      {bloquee && <p className="fd-note mil"><Icone n="alerte" />Elle bloque sur « {bloquee.libelle} »{bloquee.bloque_motif ? ` : ${bloquee.bloque_motif}` : ''}.
        <button type="button" className="bo-lien" onClick={() => location.replace(`#demande/${numero}/aide/${bloquee.id}`)}>Une autre aide : un relais, une fiche, les anciens</button></p>}
      <div className="fd-zone fd-roles">
        <div className="fam"><b><Icone n="moi" />La famille fait</b>Elle contacte le service, prépare ses papiers, coche ses étapes.</div>
        <div className="nous"><b><Icone n="lien-ext" />La maison oriente</b>La fiche, la carte « À montrer au guichet », un point de suivi daté.</div>
      </div>
      {fiche.besoins.length > 0 && (
        <Zone titre="Pour quel besoin" id="fo-besoin">
          <Pilules etiquette="Pour quel besoin" valeur={besoin} changer={setBesoin} choix={fiche.besoins.map((x) => ({ v: x.id, mot: x.libelle }))} />
        </Zone>
      )}
      <Zone titre="Carnet des services" aide="vérifiés par la maison" id="fo-carnet">
        <label className="fd-cherche"><Icone n="loupe" /><span className="bo-sr">Chercher un service</span>
          <input className="fd-input" type="search" value={cherche} onChange={(e) => setCherche(e.target.value)} placeholder="Mairie, consulat, CAF, MDPH…" /></label>
        {services === null ? <p className="bo-meta">Chargement du carnet…</p> : (
          <ul className="fd-carnet">
            {liste.slice(0, cherche ? 12 : 6).map((s) => (
              <li key={s.id}>
                <button type="button" aria-pressed={service?.id === s.id} onClick={() => choisirService(s)}>
                  <span className="av-p" aria-hidden="true"><Icone n="case" /></span>
                  <span className="txt"><b>{s.nom}</b>{s.pour_qui && <small>{s.pour_qui}</small>}</span>
                  {service?.id === s.id && <Icone n="coche" />}
                </button>
              </li>
            ))}
            {!liste.length && <li className="bo-meta">Aucun service ne correspond. Essayez un autre mot.</li>}
          </ul>
        )}
      </Zone>

      {service && (
        <div className="fd-zone">
          <div className="fd-fiche-serv">
            <h3>{service.nom}</h3>
            {service.pour_qui && <p className="bo-meta">{service.pour_qui}</p>}
            {service.limites && <p className="fd-limite">{service.limites}</p>}
            {(service.adresse || service.horaires || service.telephone) && (
              <div className="ligne"><div className="lab">Où et quand</div>
                <p>{[service.adresse, service.horaires, service.telephone && `Téléphone : ${telLisible(service.telephone)}${service.telephone_note ? ` (${service.telephone_note})` : ''}`].filter(Boolean).join('. ')}</p></div>
            )}
            {service.a_apporter.length > 0 && (
              <div className="ligne"><div className="lab">Ce que la famille apporte</div><ul>{service.a_apporter.map((x) => <li key={x}>{x}</li>)}</ul></div>
            )}
            {service.site && (
              <div className="ligne"><div className="lab">Lien direct</div>
                <div className="fd-lien-direct"><span>La bonne page du service, pas l’accueil du site</span>
                  <a className="bo-btn contour petit" href={service.site} target="_blank" rel="noreferrer"><Icone n="lien-ext" />Ouvrir</a></div></div>
            )}
            <p className={vieux(service.verifie_le) ? 'fd-verifie mil' : 'fd-verifie'}><Icone n={vieux(service.verifie_le) ? 'alerte' : 'coche'} />
              {vieux(service.verifie_le) ? `À vérifier : relu le ${jourMots(`${service.verifie_le}T12:00:00Z`)}` : `Page relue le ${jourMots(`${service.verifie_le}T12:00:00Z`)}`}</p>
          </div>
        </div>
      )}

      {fichesProposees.length > 0 && (
        <Zone titre="La fiche à lui envoyer" aide="facultatif" id="fo-fiche">
          <Pilules etiquette="Fiche" valeur={ficheCle} changer={(c) => setFicheCle((x) => (x === c ? null : c))} choix={fichesProposees.map((f) => ({ v: f.cle, mot: f.titre, icone: 'doc' }))} />
        </Zone>
      )}

      <Zone titre={`Ses étapes, qu’elle coche elle-même`} id="fo-etapes">
        {etapes.map((e, i) => (
          <div key={i} className="fd-etape-saisie">
            <label className="fd-ligne-champ bloc"><span>Étape {i + 1}</span>
              <input className="fd-input" maxLength={140} value={e.libelle} onChange={(ev) => changerEtape(i, { libelle: ev.target.value })} placeholder="Par exemple : demander deux copies intégrales à la mairie" /></label>
            {i === 0 && <label className="fd-ligne-champ bloc"><span>À montrer au guichet <span className="bo-meta">la phrase qu’elle dira</span></span>
              <textarea className="fd-texte" rows={2} maxLength={300} value={e.guichet} onChange={(ev) => changerEtape(i, { guichet: ev.target.value })}
                placeholder="« Bonjour, je viens demander… Je suis accompagnée par l’organisation familiale Diémé Kunda. »" /></label>}
            {etapes.length > 1 && <button type="button" className="bo-lien" onClick={() => setEtapes((l) => l.filter((_, k) => k !== i))}>Retirer cette étape</button>}
          </div>
        ))}
        {etapes.length < 4 && <button type="button" className="fd-pil" onClick={() => setEtapes((l) => [...l, { libelle: '', guichet: '' }])}><Icone n="plus" />Une étape</button>}
      </Zone>

      <Zone titre={`Ce que ${prenom} reçoit dans son espace`} id="fo-apercu">
        {etapesOk[0]?.guichet.trim() && (
          <div className="fd-guichet"><div className="lab"><Icone n="groupe" />À montrer au guichet</div><p className="dire">« {etapesOk[0].guichet.trim().replace(/^«\s*|\s*»$/g, '')} »</p></div>
        )}
        {etapesOk.length > 0
          ? <ul className="fd-etapes-r">{etapesOk.map((e, i) => <li key={i}><span className="fd-case" aria-hidden="true" />{e.libelle}</li>)}</ul>
          : <p className="bo-meta">Ajoutez au moins une étape : elle s’affiche à cocher dans ses démarches.</p>}
        {service?.a_apporter.length ? <p className="bo-meta">Avec la liste à apporter, et le lien direct du service.</p> : null}
        <p className="bo-meta">Ces étapes s’ajoutent à ses démarches. Les papiers vont au service, jamais à la maison.</p>
      </Zone>

      <Zone titre="Notre façon d’aider" id="fo-niveau">
        <Pilules etiquette="Notre façon d’aider" valeur={niveau} changer={setNiveau}
          choix={(Object.keys(NIVEAUX_ORIENTATION) as NiveauOrientation[]).map((n) => ({ v: n, mot: NIVEAUX_ORIENTATION[n] }))} />
        {niveau === 'faire_avec' && <p className="bo-meta mil-t">Avec son accord seulement. La démarche reste la sienne : on l’aide à écrire, on n’écrit pas à sa place.</p>}
      </Zone>

      <Zone titre={<>Le point de suivi <Etiquette type="point_suivi" /></>} id="fo-retour">
        <label className="fd-ligne-champ bloc"><span>La question à lui poser</span>
          <input className="fd-input" maxLength={200} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="A-t-elle envoyé le dossier ?" /></label>
        <Pilules etiquette="Date du point de retour" valeur={retour} changer={setRetour}
          choix={[{ v: '15', mot: 'Dans 15 jours' }, { v: '30', mot: 'Dans 1 mois' }, { v: 'autre', mot: 'Autre date', icone: 'calendrier' }] as { v: '15' | '30' | 'autre'; mot: string; icone?: string }[]} />
        {retour === 'autre' && <label className="fd-ligne-champ"><span>Jour</span><input type="date" className="fd-input" min={jourParis(1)} value={jour} onChange={(e) => setJour(e.target.value)} /></label>}
        <p className="bo-meta">Retour prévu le {jourMots(`${retourJour}T12:00:00Z`)}, dans votre journée. Une orientation crée toujours sa date de retour.</p>
      </Zone>
      <Erreur texte={msg} />
    </Feuille>
  );
}
